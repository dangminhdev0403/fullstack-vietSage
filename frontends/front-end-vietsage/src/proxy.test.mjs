import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { NextRequest, NextResponse } from "next/server.js";

const proxyUrl = new URL("./proxy.ts", import.meta.url).href;
const fixtureKey = Symbol.for("vietsage.proxy.cookie-test");
const fixture = { session: null, rollingCookie: "__Secure-authjs.session-token" };
globalThis[fixtureKey] = fixture;

const stub = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const authStub = stub(`
  export const auth = (handler) => async (request) => {
    const fixture = globalThis[Symbol.for("vietsage.proxy.cookie-test")];
    request.auth = fixture.session;
    const response = await handler(request);
    const final = new Response(response.body, response);
    if (fixture.session) {
      final.headers.append("set-cookie", fixture.rollingCookie + "=rolled-old-session; Path=/; HttpOnly; Secure; SameSite=Lax");
    }
    return final;
  };
`);
const srcRootUrl = new URL("./", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === proxyUrl) {
      if (specifier === "./auth") return { url: authStub, shortCircuit: true };
      if (specifier === "next/server") return nextResolve("next/server.js", context);
      if (specifier.endsWith("/api-mutation-origin")) {
        return { url: stub("export const isAllowedApiMutationRequest = () => true;"), shortCircuit: true };
      }
      if (specifier.endsWith("/runtime-console")) {
        return { url: stub("export const runtimeConsole = {info() {}};"), shortCircuit: true };
      }
    }
    if (specifier.startsWith("@/")) {
      const target = new URL(specifier.slice(2), srcRootUrl).href;
      try {
        return nextResolve(target, context);
      } catch {
        return nextResolve(`${target}.ts`, context);
      }
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[a-z0-9]+$/i.test(specifier)
    ) {
      try {
        return nextResolve(specifier, context);
      } catch {
        return nextResolve(`${specifier}.ts`, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
const { proxy } = await import(proxyUrl);

const session = (patch = {}) => ({
  user: { id: "qa-user", roles: ["TENANT_OWNER"] },
  activeRoleCode: "TENANT_OWNER",
  canRefresh: true,
  accessTokenExpiresAt: Date.now() + 60_000,
  ...patch,
});

async function request(path, authSession, cookieNames = [fixture.rollingCookie]) {
  fixture.session = authSession;
  const req = new NextRequest(`https://vietsage.localhost${path}`, {
    headers: {
      cookie: cookieNames.map((name) => `${name}=old-session`).join("; "),
      "x-forwarded-proto": "https",
      "x-forwarded-host": "vietsage.localhost",
    },
  });
  return proxy(req, {});
}

function assertExpiredCookies(response, names) {
  const cookies = new NextResponse(null, response).cookies;
  for (const name of names) {
    const cookie = cookies.get(name);
    assert.ok(cookie, `missing reset cookie: ${name}`);
    assert.equal(cookie.value ?? "", "", `session was renewed after clearing ${name}`);
    const wire = response.headers.getSetCookie().filter((entry) => entry.startsWith(`${name}=`)).at(-1);
    assert.match(wire, /;\s*Max-Age=0(?:;|$)/i);
    assert.equal(cookie.expires?.getTime(), 0);
    assert.equal(cookie.path, "/");
    if (name.startsWith("__Secure-") || name.startsWith("__Host-")) {
      assert.equal(cookie.secure, true);
    }
  }
}

test("expired/unrefreshable session cannot be resurrected by Auth.js rolling cookies", async () => {
  const response = await request("/owner/dashboard?callbackUrl=%2Fowner%2Fdashboard", session({ canRefresh: false }));
  const target = new URL(response.headers.get("location"));
  assert.equal(target.pathname, "/dangnhap");
  assert.equal(target.searchParams.get("reauth"), "1");
  assert.equal(target.searchParams.get("callbackUrl"), "/owner/dashboard");
  assertExpiredCookies(response, [fixture.rollingCookie]);
});

test("forced reauth renders login and clears cookies after the Auth.js wrapper", async () => {
  const response = await request("/dangnhap?reauth=1&callbackUrl=%2Fowner%2Fdashboard", session());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("location"), null);
  assertExpiredCookies(response, [fixture.rollingCookie]);
});

test("reauth clears secure/plain legacy and chunked auth cookies while preserving unrelated cookies", async () => {
  const names = ["authjs.session-token.0", "authjs.session-token.1", "__Secure-authjs.session-token.0", "next-auth.session-token", "__Host-authjs.csrf-token"];
  const response = await request("/dangnhap?reauth=1", session(), [...names, "hotel-preference"]);
  assertExpiredCookies(response, [...names, fixture.rollingCookie]);
  assert.equal(new NextResponse(null, response).cookies.has("hotel-preference"), false);
});

test("VietRadar retains batch links at login and isolates the active sales role", async () => {
  const path = "/sales/radar?batchId=batch-1";
  const signIn = new URL((await request(path, null)).headers.get("location"));
  assert.equal(signIn.pathname, "/dangnhap");
  assert.equal(signIn.searchParams.get("callbackUrl"), path);
  const sales = session({ activeRoleCode: "PLATFORM_SALES", user: { roles: ["SUPER_ADMIN"] } });
  assert.equal((await request(path, sales)).headers.get("location"), null);
  assert.equal((await request(path, session({ activeRoleCode: "SUPER_ADMIN" }))).headers.get("location"), null);
  for (const denied of ["/admin/dashboard", "/finance/billing", "/owner/dashboard", "/staff"]) {
    const location = (await request(denied, sales)).headers.get("location");
    assert.equal(new URL(location).pathname, "/sales/radar");
  }
  const { resolveSafeRedirectByRoles } = await import("./libs/rbac.ts");
  assert.equal(resolveSafeRedirectByRoles(["PLATFORM_SALES"], path), path);
  assert.equal(resolveSafeRedirectByRoles(["PLATFORM_SALES"], "/admin/dashboard"), "/sales/radar");
  assert.equal(resolveSafeRedirectByRoles(["TENANT_OWNER", "SUPER_ADMIN"], path), "/owner/dashboard");
  assert.equal(resolveSafeRedirectByRoles(["PLATFORM_FINANCE"], path), "/finance/billing");
});

test("valid session keeps its rolling cookie and accesses its workspace", async () => {
  const response = await request("/owner/dashboard", session());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("location"), null);
  assert.equal(new NextResponse(null, response).cookies.get(fixture.rollingCookie)?.value, "rolled-old-session");
});

test("expired access token with refresh authority still uses the refresh gate", async () => {
  const response = await request("/owner/dashboard", session({ accessTokenExpiresAt: Date.now() - 1 }));
  assert.equal(new URL(response.headers.get("location")).pathname, "/api/auth/refresh-session");
  assert.equal(new NextResponse(null, response).cookies.get(fixture.rollingCookie)?.value, "rolled-old-session");
});

async function bookingRequest(path, host = "booking.vietsage.com", authSession = session()) {
  fixture.session = authSession;
  const req = new NextRequest(`https://${host}${path}`, {
    headers: {
      cookie: `${fixture.rollingCookie}=old-session`,
      "x-forwarded-proto": "https",
      "x-forwarded-host": host,
    },
  });
  return proxy(req, {});
}

test("booking subdomain rewrites storefront routes internally without invoking Auth.js", async () => {
  for (const [input, expectedPath] of [
    ["/", "/booking-site"],
    ["/hotels?city=Da+Nang", "/booking-site/hotels"],
    ["/hotels/a21-hotel", "/booking-site/hotels/a21-hotel"],
    ["/properties/123", "/booking-site/properties/123"],
    ["/booking/lookup?code=VS-1", "/booking-site/booking/lookup"],
    ["/booking/payment?code=VS-1", "/booking-site/booking/payment"],
    ["/booking/confirmation?code=VS-1", "/booking-site/booking/confirmation"],
  ]) {
    const response = await bookingRequest(input);
    assert.equal(response.status, 200);
    const rewriteTarget = response.headers.get("x-middleware-rewrite");
    assert.ok(rewriteTarget, `expected rewrite header for ${input}`);
    const parsed = new URL(rewriteTarget);
    assert.equal(parsed.pathname, expectedPath);
    assert.equal(response.headers.getSetCookie().length, 0, "booking subdomain must remain stateless");
  }
});

test("booking subdomain works on booking.localhost with port and redirects internal prefix", async () => {
  const localResp = await bookingRequest("/hotels", "booking.localhost:3000");
  assert.equal(new URL(localResp.headers.get("x-middleware-rewrite")).pathname, "/booking-site/hotels");

  const prefixResp = await bookingRequest("/booking-site/hotels?city=Hanoi");
  assert.equal(prefixResp.status, 308);
  const location = new URL(prefixResp.headers.get("location"));
  assert.equal(location.pathname, "/hotels");
  assert.equal(location.searchParams.get("city"), "Hanoi");
});

test("booking subdomain blocks PMS/auth routes and main host hides internal booking-site prefix", async () => {
  for (const pmsPath of ["/owner/dashboard", "/admin", "/dangnhap", "/login", "/api/auth/scanner/account/authorize"]) {
    const response = await bookingRequest(pmsPath);
    assert.equal(response.status, 404, `expected 404 on booking subdomain for ${pmsPath}`);
  }

  for (const internalPath of ["/booking-site", "/booking-site/hotels"]) {
    const response = await request(internalPath, session());
    assert.equal(response.status, 404, `expected 404 on main host for ${internalPath}`);
  }
});
