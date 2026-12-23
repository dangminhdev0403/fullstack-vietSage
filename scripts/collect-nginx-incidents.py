#!/usr/bin/env python3
"""Relay bounded, structured Nginx gateway incidents into the local auth service."""

import datetime as dt
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

MAX_LOG_LINES = 25_000
MAX_ALERTS = 15
MAX_RECORD_BYTES = 8_192
MAX_BACKLOG_SECONDS = 30 * 60
TIMESTAMP = re.compile(rb"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{9}Z$")
REQUEST_ID = re.compile(r"^[A-Za-z0-9._:-]{8,128}$")
EVENT_ID = re.compile(r"^[a-f0-9]{32}$")
ROUTE_GROUPS = {
    "/other",
    "/api/health",
    "/webhooks/stripe",
    "/payments/webhook/stripe",
    "/api/v1/channel-manager/channex/webhook",
    "/api/auth/:route",
    "/api/cccd-mobile/:route",
    "/api/v1/channel-manager/hotels/:hotelId/direct-booking/media",
    "/api/hotels/:hotelId/channel-manager/direct-booking/media",
    "/api/v1/channel-manager/:route",
    "/api/v1/public/booking/:route",
    "/api/v1/hotels/:hotelId/reports/:route",
    "/api/v1/hotels/:hotelId/stays",
    "/api/v1/hotels/:hotelId/reservations",
    "/api/v1/hotels/:hotelId/billing",
    "/api/v1/hotels/:hotelId/requests",
    "/api/v1/hotels/:hotelId/rooms",
    "/api/v1/hotels/:hotelId/:route",
    "/api/hotel-ops/:route",
    "/api/:route",
    "/socket.io/",
}
FIELDS = {
    "ts", "request_id", "host", "method", "route_group", "status",
    "bytes_sent", "request_time", "upstream_status", "upstream_time",
    "upstream_headers", "ingress_id",
}
# The shared ingest key stays inside auth-service. Docker exec uses stdin only for safe events.
DELIVER = """
(async () => {
  const fs = require("node:fs");
  const token = process.env.OPS_TELEMETRY_INGEST_TOKEN;
  if (!token) throw new Error("Ops telemetry key is missing");
  let acknowledged = 0;
  let rejected = 0;
  for (const event of JSON.parse(fs.readFileSync(0, "utf8"))) {
    try {
      const response = await fetch("http://127.0.0.1:8080/internal/ops/telemetry/nginx", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(1500),
        headers: { "Content-Type": "application/json", "X-Ops-Telemetry-Token": token },
        body: JSON.stringify(event),
      });
      if (response.status === 400) rejected++;
      else if (response.status !== 204) break;
      acknowledged++;
    } catch { break; }
  }
  process.stdout.write(JSON.stringify({ acknowledged, rejected }));
})().catch(() => { process.exitCode = 1; });
"""


def utc_timestamp(epoch):
    value = dt.datetime.fromtimestamp(epoch, dt.timezone.utc)
    return value.strftime("%Y-%m-%dT%H:%M:%S") + ".000000000Z"


def ingress_event(payload):
    if len(payload) > MAX_RECORD_BYTES:
        return None
    try:
        data = json.loads(payload)
    except (ValueError, UnicodeDecodeError, RecursionError):
        return None
    if not isinstance(data, dict) or data.keys() != FIELDS:
        return None
    status = data["status"]
    if type(status) is not int or status not in (502, 504):
        return None
    # Actual HTTP gateway responses from Next/Nest already have an upstream header.
    # Nginx logs "-" when connect/read times out before any response header.
    upstream_headers = data["upstream_headers"]
    if not isinstance(upstream_headers, str) or not re.fullmatch(r"-(?:\s*[:,]\s*-)*", upstream_headers):
        return None
    upstream_status = data["upstream_status"]
    if not isinstance(upstream_status, str) or re.split(r"\s*[:,]\s*", upstream_status)[-1] not in (str(status), "-"):
        return None
    event_id, request_id, route = (data[k] for k in ("ingress_id", "request_id", "route_group"))
    if not all(isinstance(value, str) for value in (event_id, request_id, route)):
        return None
    if not EVENT_ID.fullmatch(event_id) or not REQUEST_ID.fullmatch(request_id):
        return None
    if route not in ROUTE_GROUPS:
        return None
    return {"eventId": event_id, "requestId": request_id, "routeTemplate": route, "status": status}


def read_cursor(path, cutoff):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return cutoff, 0
    timestamp, count = value["timestamp"], value["count"]
    if not TIMESTAMP.fullmatch(timestamp.encode("ascii")) or type(count) is not int or count < 0:
        raise ValueError("Invalid Nginx ingress cursor")
    return timestamp, count


def read_log(cursor, cutoff):
    """Read Docker stdout; stderr can contain raw requests and never enters the collector."""
    start, offset = cursor
    marker = start.encode("ascii")
    current = cursor
    events = []
    line_count = 0
    with subprocess.Popen(
        ["docker", "logs", "--timestamps", "--since", start, "--until", cutoff, "vietsage-nginx"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    ) as docker:
        for line in iter(lambda: docker.stdout.readline(MAX_RECORD_BYTES + 128), b""):
            if not line.endswith(b"\n"):
                while line and not line.endswith(b"\n"):
                    line = docker.stdout.readline(MAX_RECORD_BYTES + 128)
                continue
            timestamp, _, payload = line.partition(b" ")
            if not TIMESTAMP.fullmatch(timestamp) or timestamp < marker:
                continue
            if timestamp == marker and offset:
                offset -= 1
                continue
            time_text = timestamp.decode("ascii")
            current = (time_text, current[1] + 1 if time_text == current[0] else 1)
            event = ingress_event(payload)
            if event:
                events.append((current, event))
            line_count += 1
            if len(events) == MAX_ALERTS or line_count == MAX_LOG_LINES:
                docker.terminate()
                return current, events
        if docker.wait() != 0:
            raise RuntimeError("Docker log read failed")
    return (cutoff, current[1] if current[0] == cutoff else 0), events


def write_cursor(path, cursor):
    temporary = None
    try:
        with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False, encoding="utf-8") as outfile:
            temporary = Path(outfile.name)
            json.dump({"timestamp": cursor[0], "count": cursor[1]}, outfile)
            outfile.flush()
            os.fsync(outfile.fileno())
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def forward(events):
    result = subprocess.run(
        ["docker", "exec", "-i", "vietsage-auth-service", "node", "-e", DELIVER],
        input=json.dumps(events), text=True, capture_output=True, timeout=30, check=False,
    )
    if result.returncode:
        raise RuntimeError("Local Nginx ingest unavailable")
    counts = json.loads(result.stdout)
    acknowledged, rejected = counts["acknowledged"], counts["rejected"]
    if not all(type(value) is int for value in (acknowledged, rejected)) or not 0 <= rejected <= acknowledged <= len(events):
        raise RuntimeError("Invalid local Nginx ingest acknowledgement")
    return acknowledged, rejected


def collect(path, now):
    cutoff = utc_timestamp(int(now) - 2)
    cursor = read_cursor(path, cutoff)
    floor = utc_timestamp(int(now) - MAX_BACKLOG_SECONDS)
    if cursor[0] < floor:
        print("Nginx ingress cursor exceeded the retained replay window; resumed at floor", flush=True)
        cursor = floor, 0
    if cursor[0] >= cutoff:
        if not path.exists():
            write_cursor(path, cursor)
        return
    end, batch = read_log(cursor, cutoff)
    if not batch:
        write_cursor(path, end)
        return
    acknowledged, rejected = forward([event for _, event in batch])
    if acknowledged:
        write_cursor(path, end if acknowledged == len(batch) else batch[acknowledged - 1][0])
        print(f"Nginx ingress events acknowledged={acknowledged} rejected={rejected}", flush=True)
    if acknowledged != len(batch):
        raise RuntimeError("Local Nginx ingest delayed; remaining events retained for retry")


if __name__ == "__main__":
    try:
        collect(Path(os.environ["STATE_DIRECTORY"]) / "cursor.json", time.time())
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, RuntimeError) as error:
        # Log only the error class to avoid exposing data or subprocess diagnostics.
        raise SystemExit(f"Nginx ingress cycle failed: {type(error).__name__}")
