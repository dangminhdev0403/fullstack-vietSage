#!/usr/bin/env python3
"""Regression tests for Case #1: Nginx 413 upload ceilings, X-Request-ID on 413/502/504,
and structured allowlist ingress telemetry invariants (no raw $uri, no query, no IP, no raw stderr ingestion).
"""

from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("verify_production_nginx", ROOT / "scripts/verify-production-nginx.py")
assert SPEC and SPEC.loader
MOD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MOD)


class ProductionNginxReliabilityTest(unittest.TestCase):
    def test_current_production_nginx_configs_pass(self) -> None:
        self.assertEqual(MOD.main(), 0)

    def test_catches_413_upload_ceiling_regression_below_app_limit(self) -> None:
        config = (ROOT / "deploy/nginx/docker-vietsage-tls.conf").read_text(encoding="utf-8")
        regressed = config.replace("client_max_body_size 25m;", "client_max_body_size 1m;", 1)
        failures: list[str] = []
        MOD.verify_request_id_and_upload_limits("Regressed TLS", regressed, failures, min_api_body_mb=22)
        self.assertTrue(
            any("413" in item and ">= 22m" in item for item in failures),
            f"Expected 413 ceiling regression failure, got: {failures}",
        )

    def test_catches_missing_always_request_id_echo_for_413_502_504(self) -> None:
        config = (ROOT / "deploy/nginx/docker-vietsage-tls.conf").read_text(encoding="utf-8")
        regressed = config.replace(
            "add_header X-Request-ID $vietsage_request_id always;",
            "add_header X-Request-ID $vietsage_request_id;",
        )
        failures: list[str] = []
        MOD.verify_request_id_and_upload_limits("Missing Always", regressed, failures)
        self.assertTrue(
            any("413/502/504" in item for item in failures),
            f"Expected always-header regression failure, got: {failures}",
        )

    def test_catches_raw_uri_or_query_leakage_in_structured_ingress_log(self) -> None:
        config = (ROOT / "deploy/nginx/docker-vietsage-tls.conf").read_text(encoding="utf-8")
        for forbidden_var in ("$uri", "$request_uri", "$args"):
            regressed = config.replace(
                '"route_group":"$vietsage_route_group"',
                f'"route_group":"{forbidden_var}"',
            )
            failures: list[str] = []
            MOD.verify_request_id_and_upload_limits("Raw URI/Query Leakage", regressed, failures)
            self.assertTrue(
                any(forbidden_var in item for item in failures),
                f"Expected failure for {forbidden_var}, got: {failures}",
            )

    def test_catches_client_ip_leakage_in_structured_ingress_log(self) -> None:
        config = (ROOT / "deploy/nginx/docker-vietsage-tls.conf").read_text(encoding="utf-8")
        for ip_var in ("$remote_addr", "$http_x_forwarded_for"):
            regressed = config.replace(
                '"host":"$server_name"',
                f'"host":"$server_name","ip":"{ip_var}"',
            )
            failures: list[str] = []
            MOD.verify_request_id_and_upload_limits("IP Leakage", regressed, failures)
            self.assertTrue(
                any(ip_var in item for item in failures),
                f"Expected failure for {ip_var}, got: {failures}",
            )

    def test_documents_raw_error_log_restriction_invariant(self) -> None:
        # Raw Nginx error_log/stderr writes full request URI on 413 and must remain
        # access-restricted break-glass diagnostics, never an automated telemetry source.
        for path in (
            ROOT / "deploy/nginx/docker-vietsage.conf",
            ROOT / "deploy/nginx/docker-vietsage-tls.conf",
            ROOT / "deploy/nginx/vietsage.conf",
        ):
            content = path.read_text(encoding="utf-8")
            self.assertIn("map $uri $vietsage_route_group {", content)
            self.assertIn("log_format vietsage_ingress escape=json", content)
            self.assertIn("error_log/stderr", content)


if __name__ == "__main__":
    unittest.main()
