/**
 * Explicit Read-Only Production Canary Allowlist.
 *
 * Policy:
 * - Production canary runs ONLY the explicitly allowlisted read-only checks below.
 * - It MUST NEVER auto-import or execute the entire `safeInProd` set from
 *   `docs/testing/regression-catalog.json`.
 * - Every check is strictly HTTP GET/HEAD read-only, verifies `x-request-id`
 *   echoing where applicable, and never writes data or touches external providers.
 */

export const PROD_CANARY_POLICY = Object.freeze({
  readOnlyOnly: true,
  autoRunCatalogSafeInProd: false,
  allowedMethods: Object.freeze(["GET", "HEAD"]),
  requiresExplicitAllowlist: true,
  isolationRuleDoc: ".agents/rules/zero-waste-validation.md#ui-browser-testing-and-hot-reload",
});

export const PROD_CANARY_ALLOWLIST = Object.freeze([
  Object.freeze({
    id: "CANARY-NGINX-HEALTH",
    method: "GET",
    path: "/nginx-health",
    expectedStatus: 200,
    expectRequestIdHeader: true,
    readOnly: true,
    description: "Nginx ingress liveness and X-Request-ID response header echo.",
  }),
  Object.freeze({
    id: "CANARY-API-HEALTH",
    method: "GET",
    path: "/api/health",
    expectedStatus: 200,
    expectRequestIdHeader: true,
    readOnly: true,
    description: "Backend auth-service health envelope routed through Nginx ingress.",
  }),
  Object.freeze({
    id: "CANARY-TRACE-ECHO",
    method: "GET",
    path: "/api/health",
    expectedStatus: 200,
    sendRequestId: "canary-trace-check-0001",
    expectExactRequestIdEcho: true,
    expectRequestIdHeader: true,
    readOnly: true,
    description: "End-to-end x-request-id correlation preservation across Nginx and API.",
  }),
]);

function canonicalCanaryCheck(check) {
  return PROD_CANARY_ALLOWLIST.find((allowed) => allowed.id === check.id);
}

export function validateCanaryCheckDefinition(check) {
  if (!check || typeof check !== "object") {
    return { valid: false, reason: "check_not_object" };
  }
  if (check.readOnly !== true) {
    return { valid: false, reason: "must_be_read_only" };
  }
  if (!PROD_CANARY_POLICY.allowedMethods.includes(String(check.method || "").toUpperCase())) {
    return { valid: false, reason: "method_not_allowed" };
  }
  if (typeof check.path !== "string" || !check.path.startsWith("/") || check.path.includes("?")) {
    return { valid: false, reason: "invalid_path_or_query_not_allowed" };
  }
  const canonical = canonicalCanaryCheck(check);
  if (!canonical || Object.keys(check).length !== Object.keys(canonical).length ||
      Object.entries(canonical).some(([key, value]) => !Object.hasOwn(check, key) || check[key] !== value)) {
    return { valid: false, reason: "not_canonical_allowlist_entry" };
  }
  return { valid: true, reason: null };
}

/**
 * Executes the explicit allowlisted read-only canary against a provided fetch function.
 * Never performs mutations and never reads the regression catalog's `safeInProd` list.
 */
export async function runExplicitReadOnlyCanary({ baseUrl, fetchImpl = fetch, checks = PROD_CANARY_ALLOWLIST }) {
  const origin = new URL(baseUrl);
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password) {
    throw new Error("Canary requires an HTTP(S) origin without credentials.");
  }
  if (!Array.isArray(checks) || checks.length === 0) {
    throw new Error("Canary requires at least one canonical allowlist entry.");
  }
  const allowedChecks = checks.map((check) => {
    const validation = validateCanaryCheckDefinition(check);
    if (!validation.valid) {
      throw new Error(`Refusing non-allowlisted canary check: ${validation.reason}`);
    }
    return canonicalCanaryCheck(check);
  });
  const results = [];
  for (const check of allowedChecks) {
    const url = new URL(check.path, origin.origin).toString();
    const headers = new Headers({ Accept: "application/json" });
    if (check.sendRequestId) {
      headers.set("x-request-id", check.sendRequestId);
    }

    const startedAt = Date.now();
    const res = await fetchImpl(url, {
      method: check.method,
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    const echoedRequestId = res.headers.get("x-request-id");
    const statusOk = !res.redirected && res.status === check.expectedStatus;
    const requestIdOk = check.expectRequestIdHeader
      ? Boolean(echoedRequestId && echoedRequestId.trim().length >= 8)
      : true;
    const exactEchoOk = check.expectExactRequestIdEcho
      ? echoedRequestId === check.sendRequestId
      : true;

    results.push({
      id: check.id,
      ok: statusOk && requestIdOk && exactEchoOk,
      status: res.status,
      echoedRequestId,
      durationMs: Date.now() - startedAt,
    });
  }

  return {
    ok: results.every((r) => r.ok),
    policy: PROD_CANARY_POLICY,
    results,
  };
}
