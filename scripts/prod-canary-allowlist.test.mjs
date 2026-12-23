import assert from "node:assert/strict";
import test from "node:test";
import {
  PROD_CANARY_ALLOWLIST,
  PROD_CANARY_POLICY,
  runExplicitReadOnlyCanary,
  validateCanaryCheckDefinition,
} from "./prod-canary-allowlist.mjs";

test("production canary policy explicitly forbids auto-running the full safeInProd catalog group", () => {
  assert.equal(PROD_CANARY_POLICY.readOnlyOnly, true);
  assert.equal(PROD_CANARY_POLICY.autoRunCatalogSafeInProd, false);
  assert.equal(PROD_CANARY_POLICY.requiresExplicitAllowlist, true);
  assert.ok(PROD_CANARY_ALLOWLIST.length > 0);
  for (const check of PROD_CANARY_ALLOWLIST) {
    assert.deepEqual(validateCanaryCheckDefinition(check), { valid: true, reason: null });
  }
});

test("validateCanaryCheckDefinition rejects mutating methods and query-bearing paths", () => {
  assert.equal(
    validateCanaryCheckDefinition({ id: "BAD-1", method: "POST", path: "/api/health", readOnly: true }).valid,
    false,
  );
  assert.equal(
    validateCanaryCheckDefinition({ id: "BAD-2", method: "GET", path: "/api/health?token=abc", readOnly: true }).valid,
    false,
  );
  assert.equal(
    validateCanaryCheckDefinition({ id: "BAD-3", method: "GET", path: "/api/health", readOnly: false }).valid,
    false,
  );
});

test("runExplicitReadOnlyCanary verifies status and x-request-id echo using mocked fetch", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    const reqId = init?.headers?.get?.("x-request-id") || "generated-nginx-req-id-001";
    calls.push({ url, method: init?.method, reqId });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json", "x-request-id": reqId },
    });
  };

  const report = await runExplicitReadOnlyCanary({
    baseUrl: "https://vietsage.example.test",
    fetchImpl: mockFetch,
  });

  assert.equal(report.ok, true);
  assert.equal(calls.length, PROD_CANARY_ALLOWLIST.length);
  assert.equal(calls.every((c) => c.method === "GET"), true);
  assert.equal(report.results[2].echoedRequestId, "canary-trace-check-0001");
});

test("rejects a changed allowlist entry before any canary call", async () => {
  const [approved] = PROD_CANARY_ALLOWLIST;
  for (const changes of [
    { path: "//other.example.test/api/health" },
    { path: "/api/other-read-endpoint" },
    { path: "/nginx-health#fragment" },
    { path: "/nested/../nginx-health" },
    { method: "HEAD" },
    { id: "HAND-PICKED-CHECK" },
    { expectedStatus: 302 },
    { sendRequestId: "changed-trace" },
  ]) {
    const changed = { ...approved, ...changes };
    assert.equal(validateCanaryCheckDefinition(changed).valid, false);
    await assert.rejects(runExplicitReadOnlyCanary({
      baseUrl: "https://vietsage.example.test",
      checks: [approved, changed],
      fetchImpl: () => assert.fail("invalid batch must make no requests"),
    }), /non-allowlisted canary check/);
  }
});

test("requests reject redirects and an HTTP redirect never passes", async () => {
  const calls = [];
  const report = await runExplicitReadOnlyCanary({
    baseUrl: "https://vietsage.example.test",
    checks: [{ ...PROD_CANARY_ALLOWLIST[0] }],
    fetchImpl: async (url, init) => {
      calls.push(url);
      assert.equal(init.redirect, "error");
      return new Response(null, { status: 302, headers: { Location: "https://other.example.test" } });
    },
  });
  assert.equal(report.ok, false);
  assert.deepEqual(calls, ["https://vietsage.example.test/nginx-health"]);
});
