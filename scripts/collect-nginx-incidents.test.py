#!/usr/bin/env python3
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("collector", Path(__file__).with_name("collect-nginx-incidents.py"))
collector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector)


def payload(**changes):
    fields = dict(
        ts="2026-12-12T10:00:00Z", request_id="nginx-qa-request",
        host="stay.vietsage.com", method="GET", route_group="/api/:route",
        status=502, bytes_sent=123, request_time=10,
        upstream_status="502", upstream_time="10.000", upstream_headers="-",
        ingress_id="a" * 32,
    )
    return json.dumps({**fields, **changes})


class CollectorTest(unittest.TestCase):
    def test_only_gateway_failures_without_upstream_response_headers(self):
        event = collector.ingress_event(payload(status=504, upstream_status="502, 504", upstream_headers="-, -"))
        self.assertEqual(event, {
            "eventId": "a" * 32,
            "requestId": "nginx-qa-request",
            "routeTemplate": "/api/:route",
            "status": 504,
        })
        for invalid in (
            payload(status=413), payload(status=403), payload(upstream_headers="0.200"),
            payload(upstream_headers="-, 0.300"), payload(upstream_status="500"),
            payload(ingress_id="bad"), payload(route_group="/api/rooms?a=private"),
            payload(extra_pii="private"), '{"msg":"raw stderr"}',
        ):
            with self.subTest(invalid=invalid):
                self.assertIsNone(collector.ingress_event(invalid))

    def test_cursor_keeps_first_unacknowledged_record_for_retry(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "cursor.json"
            now = 1_786_000_000
            start = (collector.utc_timestamp(now - 60), 0)
            first = (collector.utc_timestamp(now - 40), 1)
            second = (collector.utc_timestamp(now - 40), 2)
            end = (collector.utc_timestamp(now - 2), 0)
            collector.write_cursor(path, start)
            event = collector.ingress_event(payload())
            with patch.object(collector, "read_log", return_value=(end, [(first, event), (second, event)])):
                with patch.object(collector, "forward", return_value=(1, 0)):
                    with self.assertRaises(RuntimeError):
                        collector.collect(path, now)
            self.assertEqual(collector.read_cursor(path, end[0]), first)

    def test_first_start_does_not_replay_existing_history(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "cursor.json"
            now = 1_786_000_000
            with patch.object(collector, "read_log") as read:
                collector.collect(path, now)
            read.assert_not_called()
            self.assertEqual(collector.read_cursor(path, ""), (collector.utc_timestamp(now - 2), 0))


if __name__ == "__main__":
    unittest.main()
