import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("../../../", import.meta.url));

test("super admin operational reset contract: backend and frontend integration", () => {
  // 1. Check frontend AdminService method
  const adminServicePath = path.join(
    rootDir,
    "frontends/front-end-vietsage/src/features/admin/service/admin-service.ts",
  );
  const adminServiceContent = fs.readFileSync(adminServicePath, "utf-8");
  assert.match(adminServiceContent, /resetHotelOperationalData/);
  assert.match(adminServiceContent, /\/hotels\/\$\{encodeURIComponent\(hotelId\)\}\/operational-reset/);

  // 2. Check BFF Route
  const bffRoutePath = path.join(
    rootDir,
    "frontends/front-end-vietsage/src/app/api/admin/hotels/[hotelId]/operational-reset/route.ts",
  );
  assert.ok(fs.existsSync(bffRoutePath), "BFF route must exist");
  const bffRouteContent = fs.readFileSync(bffRoutePath, "utf-8");
  assert.match(bffRouteContent, /export async function POST/);
  assert.match(bffRouteContent, /resetHotelOperationalData/);

  assert.equal(fs.existsSync(bffRoutePath.replace(`${path.sep}admin${path.sep}`, `${path.sep}owner${path.sep}`)), false);

  // Only the super admin may see the reset action.
  const clientPath = path.join(
    rootDir,
    "frontends/front-end-vietsage/src/app/(vietsage)/admin/hotels/hotels-admin-client.tsx",
  );
  const clientContent = fs.readFileSync(clientPath, "utf-8");
  assert.match(clientContent, /handleOperationalReset/);
  assert.match(clientContent, /canResetHotel && formMode === "edit" && editingHotel/);
  assert.match(clientContent, /focusCancel: true/);
  assert.match(fs.readFileSync(path.join(path.dirname(clientPath), "page.tsx"), "utf8"),
    /canResetHotel=\{context.activeRole.code === "SUPER_ADMIN"\}/);
  assert.match(clientContent, /reverseButtons: false/);

  // 4. Check Backend HotelsController and HotelsService
  const controllerPath = path.join(
    rootDir,
    "services/auth-service/src/modules/property/api/hotels.controller.ts",
  );
  const controllerContent = fs.readFileSync(controllerPath, "utf-8");
  assert.match(controllerContent, /@Post\(":hotelId\/operational-reset"\)/);
  assert.match(controllerContent, /resetOperationalData/);

  const servicePath = path.join(
    rootDir,
    "services/auth-service/src/modules/property/application/hotels.service.ts",
  );
  const serviceContent = fs.readFileSync(servicePath, "utf-8");
  assert.match(serviceContent, /resetOperationalData/);
  assert.match(serviceContent, /unlimited: true/);
  assert.match(controllerContent, /@RequireActiveRole\(\["SUPER_ADMIN"\]\)[\s\S]*?resetOperationalData/);

  const repositoryPath = path.join(
    rootDir,
    "services/auth-service/src/modules/property/infrastructure/repositories/hotel-core.repository.ts",
  );
  const repositoryContent = fs.readFileSync(repositoryPath, "utf-8");
  assert.match(repositoryContent, /resetHotelOperationalData/);
  assert.match(repositoryContent, /FOR UPDATE/);
  assert.match(repositoryContent, /RoomStatus\.AVAILABLE/);
  assert.match(repositoryContent, /marketplaceRevenueEntry\.deleteMany/);
  assert.match(repositoryContent, /serviceVoucher\.deleteMany/);
  assert.match(repositoryContent, /marketplaceSettlement\.deleteMany/);
  assert.match(repositoryContent, /emergencyNotification\.deleteMany/);
  assert.match(repositoryContent, /emergencyCallEvent\.deleteMany/);
  assert.match(repositoryContent, /emergencyIncident\.deleteMany/);
  assert.doesNotMatch(repositoryContent, /biometricWorkstationPairing\.deleteMany/);
  assert.doesNotMatch(repositoryContent, /hotelRoomStaffAssignment\.deleteMany/);
  assert.doesNotMatch(repositoryContent, /hotelStaffAssignment\.deleteMany/);
  assert.doesNotMatch(repositoryContent, /user\.deleteMany/);
  assert.match(repositoryContent, /domainEvent\.deleteMany/);

  for (const file of ["owner-hotel-detail-client.tsx", "room-management/owner-rooms-client.tsx"]) {
    const owner = path.join(rootDir, "frontends/front-end-vietsage/src/app/(vietsage)/owner/(hotel)/hotels/[hotelId]", file);
    assert.doesNotMatch(fs.readFileSync(owner, "utf8"), /handleOperationalReset|operational-reset|Khởi động lại dữ liệu vận hành/);
  }
});

test("reset backup client scopes list, restore and permanent deletion to one hotel", async () => {
  const { default: ts } = await import("typescript");
  const frontend = path.join(rootDir, "frontends/front-end-vietsage/src");
  const source = fs.readFileSync(path.join(frontend, "features/admin/repositories/hotel-reset-repository.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const calls = [];
  const exports = {};
  const mockHttp = {
    requestInternalApiEnvelope: async (url, { method }) => {
      calls.push([method, url]);
      return { data: [{ id: "b" }] };
    },
  };
  new Function("exports", "require", outputText)(exports, () => mockHttp);
  const repository = exports.hotelResetRepository;
  assert.deepEqual(await repository.list("h/1"), [{ id: "b" }]);
  await repository.execute("h/1", { action: "reset" });
  await repository.execute("h/1", { action: "restore", backupId: "a/b" });
  await repository.execute("h/1", { action: "delete", backupId: "a/b" });
  const base = "/api/admin/hotels/h%2F1/operational-reset";
  assert.deepEqual(calls, [
    ["GET", base + "/backups"],
    ["POST", base],
    ["POST", base + "/backups/a%2Fb/restore"],
    ["DELETE", base + "/backups/a%2Fb"],
  ]);
  for (const [method, segment] of [["GET", ""], ["POST", "[backupId]/restore"], ["DELETE", "[backupId]"]]) {
    const route = path.join(frontend, "app/api/admin/hotels/[hotelId]/operational-reset/backups", segment, "route.ts");
    assert.ok(fs.readFileSync(route, "utf8").includes("export async function " + method));
  }
});
