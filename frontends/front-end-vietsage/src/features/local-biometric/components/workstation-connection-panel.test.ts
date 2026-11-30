import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { workstationRepository } from "../repositories/workstation-repository.ts";

const source = readFileSync(new URL("./workstation-connection-panel.tsx", import.meta.url), "utf8");
const hookSource = readFileSync(new URL("../hooks/use-workstation-scan.ts", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../../../app/(vietsage)/hotels/[hotelId]/dashboard/page.tsx", import.meta.url), "utf8");
const rooms = readFileSync(new URL("../../../app/(vietsage)/hotels/[hotelId]/rooms/page.tsx", import.meta.url), "utf8");
const biometric = readFileSync(new URL("./biometric-owner-tabs.tsx", import.meta.url), "utf8");
const route = readFileSync(new URL("../../../app/api/biometric-workstations/hotels/[hotelId]/pairing/route.ts", import.meta.url), "utf8");

test("workstation and phone controls are both available in biometric setup", () => {
  assert.doesNotMatch(dashboard, /WorkstationConnectionPanel/);
  assert.doesNotMatch(rooms, /WorkstationConnectionPanel/);
  assert.match(biometric, /WorkstationConnectionPanel/);
  assert.match(biometric, /WorkstationTestScanPanel/);
  assert.match(biometric, /MobileCccdConnectionPanel/);
});

test("legacy manual scanner pairing UI and logic are removed", () => {
  assert.doesNotMatch(source, /Dùng ứng dụng máy quét phiên bản cũ|Tạo mã ghép nối|createPairing|pairCode/);
  assert.doesNotMatch(hookSource, /createPairing|pairCode/);
  assert.match(source, /VietSage Trạm lễ tân/);
});

test("connected workstation can be disconnected safely before pairing again", () => {
  assert.match(source, /Hủy kết nối/);
  assert.match(source, /Dữ liệu thiết bị và dữ liệu đã quét không bị xóa/);
  assert.match(source, /disconnect/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /disconnectPersistentWorkstations/);
  assert.match(source, /catch \(error\)/);
  assert.match(source, /role="alert"/);
  assert.doesNotMatch(source, /void disconnect\(\)/);
});

test("workstation errors retain HTTP status and use the action message for operators", async (context) => {
  const message = "Hãy ngắt kết nối trạm hiện tại";
  context.mock.method(globalThis, "fetch", async () => Response.json({ error: message }, { status: 409 }));
  await assert.rejects(workstationRepository.disconnect("hotel-fixture"), {
    message,
    status: 409,
  });
});

test("disconnect route does not disguise runtime failures as permission errors", () => {
  assert.match(route, /const denied\s*=\s*await authorizeHotelWorkstation/);
  assert.doesNotMatch(route, /catch\{return NextResponse\.json\(\{error:"Không có quyền hủy kết nối máy quét"/);
});
