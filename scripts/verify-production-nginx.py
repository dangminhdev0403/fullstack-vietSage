#!/usr/bin/env python3
"""Static regression checks for Docker-managed production Nginx routing."""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COMPOSE_PATH = ROOT / "docker-compose.prod.yml"
NGINX_PATH = ROOT / "deploy/nginx/docker-vietsage.conf"
TLS_NGINX_PATH = ROOT / "deploy/nginx/docker-vietsage-tls.conf"
HOST_NGINX_PATH = ROOT / "deploy/nginx/vietsage.conf"
AUTH_MAIN_PATH = ROOT / "services/auth-service/src/main.ts"

RATE_LIMIT_GLOBALS = (
    "set_real_ip_from 172.16.0.0/12;",
    "real_ip_header X-Forwarded-For;",
    "real_ip_recursive on;",
    "limit_req_zone $binary_remote_addr zone=auth_rate:5m rate=10r/s;",
    "limit_req_zone $binary_remote_addr zone=api_rate:5m rate=60r/s;",
    "limit_req_zone $binary_remote_addr zone=upload_rate:5m rate=4r/s;",
    "limit_conn_zone $binary_remote_addr zone=per_ip_conn:5m;",
    "limit_conn_zone $server_name zone=global_conn:1m;",
    "limit_req_status 429;",
    "limit_conn_status 429;",
    "proxy_hide_header X-Powered-By;",
)

RATE_LIMITED_LOCATIONS = {
    "location /api/auth/ {": "limit_req zone=auth_rate burst=20 nodelay;",
    "location = /api/health {": "limit_req zone=api_rate burst=120 nodelay;",
    "location = /webhooks/stripe {": "limit_req zone=api_rate burst=120 nodelay;",
    "location = /payments/webhook/stripe {": "limit_req zone=api_rate burst=120 nodelay;",
    "location = /api/v1/channel-manager/channex/webhook {": "limit_req zone=api_rate burst=120 nodelay;",
    "location ^~ /api/cccd-mobile/ {": "limit_req zone=upload_rate burst=8 nodelay;",
    "location /api/ {": "limit_req zone=api_rate burst=120 nodelay;",
}


def fail(message: str, failures: list[str]) -> None:
    failures.append(message)


def location_blocks(config: str, signature: str) -> list[str]:
    blocks: list[str] = []
    offset = 0
    while True:
        start = config.find(signature, offset)
        if start < 0:
            return blocks
        depth = 0
        for index in range(start, len(config)):
            if config[index] == "{":
                depth += 1
            elif config[index] == "}":
                depth -= 1
                if depth == 0:
                    blocks.append(config[start : index + 1])
                    offset = index + 1
                    break
        else:
            return blocks


def verify_rate_limits(label: str, config: str, failures: list[str]) -> None:
    for directive in RATE_LIMIT_GLOBALS:
        if directive not in config:
            fail(f"{label} is missing rate-limit directive: {directive}", failures)
    for signature, rate_directive in RATE_LIMITED_LOCATIONS.items():
        blocks = location_blocks(config, signature)
        if len(blocks) != 2:
            fail(f"{label} must define {signature} for both public hosts", failures)
            continue
        for block in blocks:
            if rate_directive not in block:
                fail(f"{label} {signature} is missing: {rate_directive}", failures)
            if "limit_conn per_ip_conn 80;" not in block:
                fail(f"{label} {signature} is missing per-IP connection limit", failures)
    for inherited in (
        "limit_conn global_conn 400;",
        "proxy_connect_timeout 2s;",
        "proxy_send_timeout 125s;",
        "proxy_read_timeout 125s;",
    ):
        if config.count(inherited) != 2:
            fail(f"{label} must set {inherited} once for each public application host", failures)


def verify_stripe_webhooks(label: str, config: str, upstream: str, failures: list[str]) -> None:
    for route in ("/webhooks/stripe", "/payments/webhook/stripe"):
        blocks = location_blocks(config, f"location = {route} {{")
        if len(blocks) != 2:
            fail(f"{label} must route {route} for both public hosts", failures)
            continue
        for block in blocks:
            if f"proxy_pass {upstream}/webhooks/stripe;" not in block:
                fail(f"{label} {route} must reach the canonical backend Stripe handler", failures)
            if "proxy_set_body" in block or re.search(
                r"proxy_pass_request_(?:body|headers)\s+off\s*;", block
            ):
                fail(f"{label} {route} must preserve the signed request body and headers", failures)


def verify_sepay_webhooks(label: str, config: str, upstream: str, failures: list[str], expected_hosts: int) -> None:
    blocks = location_blocks(config, "location ~ ^/webhooks/sepay/?$ {")
    if len(blocks) != expected_hosts:
        fail(f"{label} must route /webhooks/sepay for all {expected_hosts} public hosts", failures)
        return
    for block in blocks:
        canonical_proxy = (
            f"proxy_pass {upstream}/webhooks/sepay;" in block
            or (
                f"proxy_pass {upstream};" in block
                and "rewrite ^/webhooks/sepay/?$ /webhooks/sepay break;" in block
            )
        )
        if not canonical_proxy:
            fail(f"{label} /webhooks/sepay must reach the canonical backend SePay handler", failures)
        if "proxy_set_body" in block or re.search(
            r"proxy_pass_request_(?:body|headers)\s+off\s*;", block
        ):
            fail(f"{label} /webhooks/sepay must preserve the signed request body and headers", failures)


def parse_size_mb(raw: str) -> int | None:
    match = re.match(r"^\s*(\d+)\s*([mk])b?\s*$", raw, re.IGNORECASE)
    if not match:
        return None
    amount = int(match.group(1))
    unit = match.group(2).lower()
    return amount if unit == "m" else max(1, amount // 1024)


def verify_request_id_and_upload_limits(
    label: str,
    config: str,
    failures: list[str],
    *,
    require_log_format: bool = True,
    min_api_body_mb: int = 22,
    min_mobile_body_mb: int = 8,
) -> None:
    if "map $http_x_request_id $vietsage_request_id {" not in config:
        fail(f"{label} is missing $vietsage_request_id correlation map", failures)
    if "default $request_id;" not in config:
        fail(f"{label} must fall back to Nginx $request_id for missing/invalid x-request-id", failures)
    if "proxy_hide_header X-Request-ID;" not in config:
        fail(f"{label} must hide duplicate upstream X-Request-ID header before echoing canonical header", failures)

    echo_count = config.count("add_header X-Request-ID $vietsage_request_id always;")
    if echo_count < 3:
        fail(
            f"{label} must echo X-Request-ID with 'always' on all 3 public server blocks (covers 413/502/504); found {echo_count}",
            failures,
        )

    if "map $uri $vietsage_route_group {" not in config:
        fail(f"{label} is missing $vietsage_route_group allowlisted route-group map", failures)

    if require_log_format:
        if "log_format vietsage_ingress escape=json" not in config:
            fail(f"{label} is missing JSON-escaped structured vietsage_ingress log_format", failures)
        else:
            fmt_match = re.search(r"log_format vietsage_ingress .*?;", config, re.DOTALL)
            fmt_block = fmt_match.group(0) if fmt_match else ""
            if "$vietsage_request_id" not in fmt_block:
                fail(f"{label} vietsage_ingress log_format must log $vietsage_request_id", failures)
            if "$vietsage_route_group" not in fmt_block:
                fail(
                    f"{label} vietsage_ingress log_format must log normalized $vietsage_route_group instead of raw $uri",
                    failures,
                )
            for field in ('"upstream_headers":"$upstream_header_time"', '"ingress_id":"$request_id"'):
                if field not in fmt_block:
                    fail(f"{label} vietsage_ingress log_format is missing {field}", failures)
            forbidden_vars = re.findall(
                r"\$(?:uri|request_uri|args|query_string|request|remote_addr|binary_remote_addr|http_x_forwarded_for|realip_remote_addr|http_authorization|http_cookie)\b",
                fmt_block,
            )
            if forbidden_vars:
                uniq = ", ".join(sorted(set(forbidden_vars)))
                fail(
                    f"{label} vietsage_ingress log_format must exclude raw URI/query/IP/sensitive vars (found: {uniq})",
                    failures,
                )
            access_log_count = config.count("access_log /var/log/nginx/access.log vietsage_ingress;")
            if access_log_count < 3:
                fail(
                    f"{label} must attach structured vietsage_ingress access_log on all 3 public server blocks; found {access_log_count}",
                    failures,
                )

    # Every proxied location block must forward X-Request-ID upstream.
    for match in re.finditer(r"location\s+[^{]+\{", config):
        blocks = location_blocks(config[match.start() :], match.group(0))
        if not blocks:
            continue
        block = blocks[0]
        if "proxy_pass " in block and "proxy_set_header X-Request-ID $vietsage_request_id;" not in block:
            fail(f"{label} {match.group(0).strip()} must forward proxy_set_header X-Request-ID", failures)

    # Case #1 regression guard (Upload 413 via ingress): Nginx client_max_body_size must stay >= app ceiling.
    api_blocks = location_blocks(config, "location /api/ {")
    if api_blocks:
        for block in api_blocks:
            size_match = re.search(r"client_max_body_size\s+([^;\s]+);", block)
            size_mb = parse_size_mb(size_match.group(1)) if size_match else None
            if size_mb is None or size_mb < min_api_body_mb:
                fail(
                    f"{label} location /api/ client_max_body_size must be >= {min_api_body_mb}m to avoid false 413 on multi-image uploads",
                    failures,
                )

    mobile_blocks = location_blocks(config, "location ^~ /api/cccd-mobile/ {")
    for block in mobile_blocks:
        size_match = re.search(r"client_max_body_size\s+([^;\s]+);", block)
        size_mb = parse_size_mb(size_match.group(1)) if size_match else None
        if size_mb is None or size_mb < min_mobile_body_mb:
            fail(
                f"{label} location ^~ /api/cccd-mobile/ client_max_body_size must be >= {min_mobile_body_mb}m",
                failures,
            )


def detect_app_upload_ceilings() -> tuple[int, int]:
    if not AUTH_MAIN_PATH.is_file():
        return (22, 8)
    main_ts = AUTH_MAIN_PATH.read_text(encoding="utf-8")
    media_match = re.search(r"direct-booking\\?/media[\s\S]{0,120}limit:\s*\"(\d+mb)\"", main_ts)
    camera_match = re.search(r"/camera-events/photo[\s\S]{0,120}limit:\s*\"(\d+mb)\"", main_ts)
    media_mb = parse_size_mb(media_match.group(1)) if media_match else 22
    camera_mb = parse_size_mb(camera_match.group(1)) if camera_match else 8
    return (media_mb or 22, camera_mb or 8)


def main() -> int:
    compose = COMPOSE_PATH.read_text(encoding="utf-8")
    failures: list[str] = []
    min_api_body_mb, min_mobile_body_mb = detect_app_upload_ceilings()

    if not NGINX_PATH.is_file():
        fail(f"missing Docker Nginx config: {NGINX_PATH.relative_to(ROOT)}", failures)
        nginx = ""
    else:
        nginx = NGINX_PATH.read_text(encoding="utf-8")

    if not re.search(r"(?m)^  nginx:\n", compose):
        fail("production Compose is missing nginx service", failures)
    else:
        nginx_service = re.search(
            r"(?ms)^  nginx:\n(?P<body>.*?)(?=^  [a-zA-Z0-9_-]+:\n|^volumes:\n|^networks:\n|\Z)",
            compose,
        )
        block = nginx_service.group("body") if nginx_service else ""
        for required in (
            "${NGINX_CONFIG_FILE:-docker-vietsage.conf}",
            "condition: service_healthy",
            "healthcheck:",
            "- edge",
        ):
            if required not in block:
                fail(f"nginx service is missing: {required}", failures)
        if '"127.0.0.1:${NGINX_HTTP_PORT:-80}:8080"' not in block:
            fail(
                "nginx HTTP port must bind to loopback so untrusted clients cannot spoof forwarded IPs",
                failures,
            )
        if '"127.0.0.1:${NGINX_HTTPS_PORT:-443}:8443"' not in block:
            fail(
                "nginx HTTPS port must bind to loopback so untrusted clients cannot bypass the host edge",
                failures,
            )

    if nginx:
        verify_rate_limits("Docker HTTP Nginx", nginx, failures)
        verify_stripe_webhooks("Docker HTTP Nginx", nginx, "http://auth-service:8080", failures)
        verify_sepay_webhooks("Docker HTTP Nginx", nginx, "http://auth-service:8080", failures, 3)
        verify_request_id_and_upload_limits(
            "Docker HTTP Nginx",
            nginx,
            failures,
            min_api_body_mb=min_api_body_mb,
            min_mobile_body_mb=min_mobile_body_mb,
        )
        if "127.0.0.1:3000" in nginx or "127.0.0.1:8080" in nginx:
            fail("Docker Nginx config must not use host-loopback upstreams", failures)
        required_routes = {
            "frontend upstream": "http://frontend:3000",
            "backend upstream": "http://auth-service:8080",
            "Auth.js route": "location /api/auth/",
            "backend API route": "location /api/",
            "Socket.IO route": "location /socket.io/",
            "public API health route": "location = /api/health",
            "Channex webhook route": "location = /api/v1/channel-manager/channex/webhook",
            "Nginx health route": "location = /nginx-health",
            "apex domains": "server_name vietsage.com www.vietsage.com",
            "stay domain": "server_name stay.vietsage.com",
            "booking domain": "server_name booking.vietsage.com",
        }
        for label, required in required_routes.items():
            if required not in nginx:
                fail(f"Docker Nginx config is missing {label}: {required}", failures)
        for header in (
            "proxy_set_header Host $host",
            "proxy_set_header X-Real-IP $remote_addr",
            "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for",
            "proxy_set_header X-Forwarded-Proto $scheme",
            "proxy_set_header Upgrade $http_upgrade",
        ):
            if header not in nginx:
                fail(f"Docker Nginx config is missing proxy header: {header}", failures)
        if "geolocation=(self)" not in nginx or "geolocation=()" in nginx:
            fail("Docker Nginx must allow same-origin browser geolocation", failures)
        if "camera=(self)" not in nginx or "camera=()" in nginx:
            fail("Docker Nginx must allow same-origin camera access for biometric scanning", failures)
        mobile_blocks = location_blocks(nginx, "location ^~ /api/cccd-mobile/ {")
        if len(mobile_blocks) != 2 or any("access_log off;" not in block for block in mobile_blocks):
            fail("both public hosts must disable mobile relay access logs", failures)
        for required in ("client_max_body_size 16m", "proxy_request_buffering off", "proxy_buffering off"):
            if nginx.count(required) != 2:
                fail(f"both public hosts must stream bounded mobile document uploads: {required}", failures)

    tls_nginx = TLS_NGINX_PATH.read_text(encoding="utf-8") if TLS_NGINX_PATH.is_file() else ""
    if not tls_nginx:
        fail("missing Docker TLS Nginx config", failures)
    else:
        verify_rate_limits("Docker TLS Nginx", tls_nginx, failures)
        verify_stripe_webhooks("Docker TLS Nginx", tls_nginx, "http://auth-service:8080", failures)
        verify_sepay_webhooks("Docker TLS Nginx", tls_nginx, "http://auth-service:8080", failures, 3)
        verify_request_id_and_upload_limits(
            "Docker TLS Nginx",
            tls_nginx,
            failures,
            min_api_body_mb=min_api_body_mb,
            min_mobile_body_mb=min_mobile_body_mb,
        )

    host_nginx = HOST_NGINX_PATH.read_text(encoding="utf-8") if HOST_NGINX_PATH.is_file() else ""
    if not host_nginx:
        fail("missing host Nginx config", failures)
    else:
        verify_stripe_webhooks("Host Nginx", host_nginx, "http://127.0.0.1:8080", failures)
        verify_sepay_webhooks("Host Nginx", host_nginx, "http://127.0.0.1:8080", failures, 2)
        verify_request_id_and_upload_limits(
            "Host Nginx",
            host_nginx,
            failures,
            require_log_format=True,
            min_api_body_mb=min_api_body_mb,
            min_mobile_body_mb=min_mobile_body_mb,
        )
        webhook_blocks = location_blocks(
            host_nginx,
            "location = /api/v1/channel-manager/channex/webhook {",
        )
        if len(webhook_blocks) != 2 or any(
            "proxy_pass http://127.0.0.1:8080/api/v1/channel-manager/channex/webhook;" not in block
            for block in webhook_blocks
        ):
            fail("both host-Nginx public hosts must route the Channex webhook to auth-service", failures)
        if host_nginx.count("location ^~ /api/cccd-mobile/ {\n        access_log off;") != 2:
            fail("both host-Nginx public hosts must disable mobile relay access logs", failures)
        for required in ("client_max_body_size 16m", "proxy_request_buffering off", "proxy_buffering off"):
            if host_nginx.count(required) != 2:
                fail(f"both host-Nginx public hosts must stream bounded mobile document uploads: {required}", failures)

    if failures:
        print("Production Nginx verification FAILED:")
        for failure in failures:
            print(f"- {failure}")
        return 1

    print("Production Nginx verification passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
