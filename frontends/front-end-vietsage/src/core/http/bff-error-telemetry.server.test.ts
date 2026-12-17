import assert from "node:assert/strict";
import test from "node:test";

import { handleCreateAndCheckInStay } from "@/app/api/hotel-ops/hotels/[hotelId]/stays/_check-in-handler";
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

test("does not forward unknown check-in input fields as an incident", async (t) => {
  const previousToken = process.env.OPS_TELEMETRY_INGEST_TOKEN;
  process.env.OPS_TELEMETRY_INGEST_TOKEN = "unit-test-token";
  t.after(() => {
    if (previousToken === undefined) delete process.env.OPS_TELEMETRY_INGEST_TOKEN;
    else process.env.OPS_TELEMETRY_INGEST_TOKEN = previousToken;
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const requestId = "check-in-validation-0001";
  const response = await handleCreateAndCheckInStay(
    new Request("https://example.test/api/hotel-ops/hotels/qa-hotel/stays", {
      method: "POST",
      headers: { "x-request-id": requestId },
      body: JSON.stringify({
        roomId: "qa-room",
        guestDisplayName: "Synthetic Guest",
        plannedCheckInAt: "2026-01-01T10:00:00Z",
        plannedCheckOutAt: "2026-01-02T10:00:00Z",
        extraField: true,
      }),
    }),
    { params: Promise.resolve({ hotelId: "qa-hotel" }) },
  );

  assert.equal(response.status, 400);
  assert.equal(response.headers.get("x-request-id"), requestId);
  assert.equal((await response.json()).message, "VALIDATION_ERROR");
  assert.equal(fetch.mock.callCount(), 0);
});
