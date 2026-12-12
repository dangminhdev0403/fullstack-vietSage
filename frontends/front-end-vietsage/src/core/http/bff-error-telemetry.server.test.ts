import assert from "node:assert/strict";
import test from "node:test";

import { createBffTrace, traceBffResponse } from "./bff-error-telemetry.server";

test("shares the request ID with the BFF response and sends only sanitized app failures to intake", async (t) => {
  const prevToken = process.env.OPS_TELEMETRY_INGEST_TOKEN;
  process.env.OPS_TELEMETRY_INGEST_TOKEN = "unit-test-token";
  t.after(() => {
    if (prevToken === undefined) delete process.env.OPS_TELEMETRY_INGEST_TOKEN;
    else process.env.OPS_TELEMETRY_INGEST_TOKEN = prevToken;
  });

  const reports: { url: string; init?: RequestInit }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    reports.push({ url, init });
    return new Response(null, { status: 202 });
  });

  const trace = createBffTrace(new Request("https://example.test/api/guest/requests?private=1", {
    method: "POST",
    headers: { "x-request-id": "test-trace-00001" },
  }), "guest_service_request");
  const response = traceBffResponse(new Response(null, { status: 500 }), trace, "bff_unhandled");
  traceBffResponse(new Response(null, { status: 500 }), trace, "bff_upstream");
  traceBffResponse(new Response(null, { status: 400 }), trace, "bff_validation");

  assert.equal(response.headers.get("x-request-id"), "test-trace-00001");
  assert.equal(reports.length, 1);
  assert.match(reports[0].url, /\/internal\/ops\/telemetry\/bff$/);
  assert.equal(new Headers(reports[0].init?.headers).get("X-Ops-Telemetry-Token"), "unit-test-token");
  assert.deepEqual(JSON.parse(String(reports[0].init?.body)), {
    requestId: "test-trace-00001",
    origin: "bff_unhandled",
    operation: "guest_service_request",
    method: "POST",
    routeTemplate: "/api/guest/requests",
    status: 500,
    errorCode: "INTERNAL_SERVER_ERROR",
  });
  assert.equal(reports[0].init?.redirect, "error");
  assert.ok(reports[0].init?.signal);

  delete process.env.OPS_TELEMETRY_INGEST_TOKEN;
  traceBffResponse(new Response(null, { status: 500 }), trace, "bff_unhandled");
  assert.equal(reports.length, 1);
});
