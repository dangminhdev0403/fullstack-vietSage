import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tabs = readFileSync(new URL("./biometric-owner-tabs.tsx", import.meta.url), "utf8");
const connection = readFileSync(
  new URL("./mobile-cccd-connection-panel.tsx", import.meta.url),
  "utf8",
);
const testScan = readFileSync(
  new URL("./mobile-cccd-test-scan-panel.tsx", import.meta.url),
  "utf8",
);
const scan = readFileSync(new URL("./mobile-cccd-scan.tsx", import.meta.url), "utf8");
const deviceModal = readFileSync(
  new URL("./device-connection-modal.tsx", import.meta.url),
  "utf8",
);
const groupModal = readFileSync(
  new URL("../../hotel-ops/components/group-check-in-modal.tsx", import.meta.url),
  "utf8",
);

test("MobileCccdConnectionPanel replaces legacy QR browser pairing with VietSage Mobile guide", () => {
  assert.match(connection, /Ứng dụng điện thoại quét giấy tờ/);
  assert.match(connection, /VietSage Mobile/);
  assert.match(connection, /Đi tới Phòng & Check-in/);
  assert.doesNotMatch(connection, /Tạo QR kết nối điện thoại/);
  assert.doesNotMatch(connection, /Mã trùng/);
  assert.doesNotMatch(connection, /QRCodeSVG|qrcode\.react/);
  assert.doesNotMatch(connection, /\/cccd-mobile/);
  assert.doesNotMatch(connection, /useMobileCccdScan/);
  assert.doesNotMatch(connection, /Ngắt điện thoại/);
});

test("MobileCccdScan uses stateless useMobileIntake realtime sub-room without legacy mobile-shift pairing", () => {
  assert.match(scan, /useMobileIntake/);
  assert.match(scan, /Sẵn sàng nhận quét từ ứng dụng điện thoại/);
  assert.match(scan, /Đang kết nối kênh nhận/);
  assert.doesNotMatch(scan, /useMobileCccdScan/);
  assert.doesNotMatch(scan, /mobile-shift/);
  assert.doesNotMatch(scan, /Tạo QR kết nối điện thoại|Mã trùng|Ngắt điện thoại/);
});

test("MobileCccdTestScanPanel tests mobile app intake without creating a check-in", () => {
  assert.match(tabs, /MobileCccdConnectionPanel[\s\S]*MobileCccdTestScanPanel/);
  assert.match(testScan, /Kiểm tra quét từ ứng dụng điện thoại/);
  assert.match(testScan, /Kết quả chỉ hiển thị tạm thời/);
  assert.match(testScan, /không tạo check-in/);
  assert.match(testScan, /MobileCccdScan/);
  assert.match(testScan, /showSetupLink=\{false\}/);
  assert.match(testScan, /CccdPreview/);
  assert.match(testScan, /validateGuestForBca/);
  assert.match(testScan, /Mô phỏng dữ liệu thẻ mẫu/);
  assert.match(testScan, /Xóa kết quả quét thử/);
  assert.doesNotMatch(testScan, /CheckInWorkspace|onSubmit|localStorage/);
});

test("BiometricOwnerTabs and DeviceConnectionModal remove legacy useMobileCccdScan pairing", () => {
  assert.match(tabs, /MobileCccdConnectionPanel/);
  assert.match(tabs, /WorkstationConnectionPanel/);
  assert.match(tabs, /Ứng dụng điện thoại/);
  assert.doesNotMatch(tabs, /useMobileCccdScan/);

  assert.match(deviceModal, /Máy quét chuyên dụng HN-212/);
  assert.match(deviceModal, /Ứng dụng điện thoại/);
  assert.doesNotMatch(deviceModal, /useMobileCccdScan/);
});

test("GroupCheckInForm uses Unified Zero-Switch intake with useMobileIntake and red-border BCA validation", () => {
  assert.match(groupModal, /useMobileIntake/);
  assert.match(groupModal, /useIdentityDocumentUpload/);
  assert.match(groupModal, /handleClipboardPaste/);
  assert.match(groupModal, /onDrop=/);
  assert.match(groupModal, /continuous/);
  assert.match(groupModal, /variant="compact-bar"/);
  assert.match(groupModal, /validateGuestForBca/);
  assert.match(groupModal, /scanBcaErrors/);
  assert.match(groupModal, /border-red-500/);
  assert.match(groupModal, /Tải ảnh giấy tờ/);
  assert.doesNotMatch(groupModal, /Quét bằng điện thoại/);
  assert.doesNotMatch(groupModal, /MobileCccdScan/);
  assert.doesNotMatch(groupModal, /intakeMethod/);
});
