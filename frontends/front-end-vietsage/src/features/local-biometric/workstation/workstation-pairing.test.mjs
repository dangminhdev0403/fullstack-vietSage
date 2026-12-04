import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInThisContext } from "node:vm";
import ts from "typescript";

const sourceRoot = fileURLToPath(new URL("../../../", import.meta.url));
const guardPath = "@/features/local-biometric/workstation/authorize-hotel-workstation";
const routePath = "@/app/api/biometric-workstations/hotels/[hotelId]/pairing/route";
const camera = "frontdesk.camera_integration";
const scanner = "frontdesk.hn2n_cccd_scanner";

function pairingFixture({ features = [camera], permissions = ["hotel.stays.manage"], owner = false, signedIn = true } = {}) {
  const hotelId = "fixture-hotel";
  const session = { user: { id: "fixture-operator" }, activeRoleCode: owner ? "HOTEL_OWNER" : "RECEPTIONIST" };
  const workspace = { permissions, accessibleHotels: [{ id: hotelId, enabledFeatures: features }] };
  let issued = 0;
  let revoked = 0;
  const mocks = {
    "next/server": { NextResponse: Response },
    "@/auth": { auth: async () => signedIn ? session : null },
    "@/app/api/owner/_utils": {
      executeOwnerBackendRequest: (_action, execute) => execute("web-token"),
    },
    "@/features/hotel-ops/service/hotel-ops-service-instance": {
      hotelOpsService: {
        listRooms: async (target) => assert.equal(target, hotelId),
      },
    },
    "@/features/hotel-ops/utils/hotel-route-auth": {
      canUseHotelId: (_workspace, target) => target === hotelId,
    },
    "../intake/intake-authorization": {
      resolveIntakeAuthorizationMode: () => owner ? "owner-backend" : "hotel-ops",
    },
    "@/libs/server-api-auth": {
      createAuthorizedApiExecutor: () => (_action, execute) => execute("web-token"),
    },
    "@/libs/server-workspace-context": { loadServerWorkspaceContext: async () => workspace },
    "@/libs/server-session-tokens": {
      readServerSessionTokens: async () => ({ accessToken: "web-token" }),
    },
    "@/features/local-biometric/workstation/persistent-workstation-client": {
      issuePersistentPairing: async (target, token) => {
        assert.equal(target, hotelId);
        assert.equal(token, "web-token");
        issued += 1;
        return { code: "fixture-code", expiresAt: 100_000 };
      },
      persistentWorkstationStatus: async () => ({ bound: true, online: true }),
      disconnectPersistentWorkstations: async (target) => {
        assert.equal(target, hotelId);
        revoked += 1;
        return { disconnected: true };
      },
    },
  };
  const cache = new Map();
  function load(specifier, parent) {
    if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
    const file = specifier.startsWith("@/")
      ? path.join(sourceRoot, `${specifier.slice(2)}.ts`)
      : path.resolve(path.dirname(parent), `${specifier}.ts`);
    if (!cache.has(file)) {
      const loaded = { exports: {} };
      cache.set(file, loaded);
      const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      });
      const run = runInThisContext(`(function (require, module, exports) { ${outputText}\n})`, { filename: file });
      run((name) => load(name, file), loaded, loaded.exports);
    }
    return cache.get(file).exports;
  }
  const route = load(routePath);
  const { authorizeHotelWorkstation } = load(guardPath);
  return {
    request(method, { target = hotelId, challenge = "A".repeat(43) } = {}) {
      const request = new Request("https://vietsage.test/pairing", {
        method,
        body: method === "POST" ? JSON.stringify({ challenge }) : undefined,
      });
      return route[method](request, { params: Promise.resolve({ hotelId: target }) });
    },
    scanPermission: () => authorizeHotelWorkstation(session, hotelId, { requireFeature: true }),
    totals: () => ({ issued, revoked }),
  };
}

test("Camera-only and Scanner hotels can pair with authorized web roles", async () => {
  for (const features of [[camera], [scanner]]) {
    for (const owner of [false, true]) {
      const fixture = pairingFixture({ features, owner, permissions: ["hotel.stays.check-in"] });
      const paired = await fixture.request("POST");
      assert.equal(paired.status, 201);
      assert.match(paired.headers.get("cache-control"), /no-store/);
      assert.equal((await fixture.request("GET")).status, 200);
      const scanPermission = await fixture.scanPermission();
      assert.equal(scanPermission?.status ?? null, features.includes(scanner) ? null : 403);
    }
  }
});

test("pairing still requires a session, an authorized hotel and a station feature", async () => {
  const inactive = pairingFixture({ features: [] });
  const denied = pairingFixture({ permissions: ["hotel.stays.view"] });
  const anonymous = pairingFixture({ signedIn: false });
  assert.equal((await inactive.request("POST")).status, 403);
  assert.equal((await denied.request("POST")).status, 403);
  assert.equal((await anonymous.request("POST")).status, 401);
  assert.equal((await pairingFixture().request("POST", { target: "different-hotel" })).status, 403);
});

test("a pairing challenge is issued once and a revoked station can use a fresh challenge", async () => {
  const fixture = pairingFixture();
  const results = await Promise.all([fixture.request("POST"), fixture.request("POST")]);
  assert.deepEqual(results.map((response) => response.status).sort(), [201, 409]);
  assert.equal(fixture.totals().issued, 1);
  assert.equal((await fixture.request("DELETE")).status, 200);
  assert.equal((await fixture.request("POST", { challenge: "B".repeat(43) })).status, 201);
  assert.deepEqual(fixture.totals(), { issued: 2, revoked: 1 });
});
