import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workspace = readFileSync(
  new URL("./check-in-workspace.tsx", import.meta.url),
  "utf8",
);
const preview = readFileSync(
  new URL("./cccd-preview.tsx", import.meta.url),
  "utf8",
);

test("check-in workspace presents a guided identity-document flow", () => {
  assert.match(workspace, /data-ui="check-in-progress"/);
  assert.match(workspace, /Quét giấy tờ/);
  assert.match(workspace, /Kiểm tra/);
  assert.match(workspace, /Hoàn tất/);
  assert.match(workspace, /data-ui="room-summary"/);
  assert.match(workspace, /data-ui="stay-form"/);
});

test("check-in workspace keeps content reachable and actions responsive", () => {
  assert.match(workspace, /max-h-\[calc\(100dvh-48px\)\]/);
  assert.match(workspace, /md:max-w-\[1400px\]/);
  assert.doesNotMatch(workspace, /max-w-\[880px\]/);
  assert.match(workspace, /min-h-0 flex-1 overflow-y-auto/);
  assert.match(workspace, /flex-col-reverse[^\"]*sm:flex-row/);
  assert.match(
    workspace,
    /lg:grid-cols-\[minmax\(0,3fr\)_minmax\(340px,2\.2fr\)\]/,
  );
  assert.match(workspace, /data-ui="sticky-actions"/);
});

test("successful capture uses passive mobile app intake without legacy phone option tab", () => {
  assert.match(workspace, /useMobileIntake/);
  assert.doesNotMatch(workspace, /Quét bằng điện thoại/);
  assert.doesNotMatch(workspace, /<MobileCccdScan/);
  assert.doesNotMatch(workspace, /<CccdPreview|buildCccdPreviewModel/);
  assert.match(workspace, /Dữ liệu giấy tờ chỉ xử lý tạm thời/);
});

test("CCCD preview gives portrait and long identity values safe geometry", () => {
  assert.match(
    preview,
    /sm:grid-cols-\[minmax\(140px,180px\)_minmax\(0,1fr\)\]/,
  );
  assert.match(preview, /object-contain/);
  assert.match(preview, /break-words/);
  assert.match(preview, /sm:col-span-2/);
});

test("volatile portrait is previewed but never added to stay fields", () => {
  assert.match(
    workspace,
    /guestIdentityNumber:\s*(?:identityNumberToInsert|nextCapture\.guestIdentityNumber)/,
  );
  assert.doesNotMatch(workspace, /portraitDataUrl:\s*nextCapture/);
});

test("check-in workspace renders manual input fields for nationality and residence place", () => {
  assert.match(workspace, /Quốc tịch/);
  assert.match(workspace, /Quê quán/);
  assert.match(workspace, /ciw-nationality/);
  assert.match(workspace, /ciw-residence/);
  assert.match(workspace, /occ-nationality-/);
  assert.match(workspace, /occ-residence-/);
});

test("nationality fields use BCA catalog selects", () => {
  assert.match(workspace, /kbttResource\.bind/);
  assert.match(workspace, /kind: "NATIONALITY"/);
  assert.match(workspace, /<select[\s\S]*id="ciw-nationality"/);
  assert.match(workspace, /matchBcaNationalityCode/);
  assert.match(workspace, /Quốc tịch BCA/i);
});

test("scan capture merges non-empty nationality/residencePlace and preserves existing manual values", () => {
  assert.match(
    workspace,
    /nextCapture\.guestNationality\?\.\s*trim\(\)\s*\|\|\s*(?:current|nextFields)\.guestNationality/,
  );
  assert.match(
    workspace,
    /nextCapture\.guestResidencePlace\?\.\s*trim\(\)\s*\|\|\s*(?:current|nextFields)\.guestResidencePlace/,
  );
});

test("workspace runs unified zero-switch intake across HN-212, mobile app, upload, drag-drop, and clipboard paste", () => {
  assert.match(workspace, /useMobileIntake\(/);
  assert.match(workspace, /<CccdCheckInPanel/);
  assert.match(workspace, /continuous/);
  assert.match(workspace, /useIdentityDocumentUpload\(/);
  assert.match(workspace, /handleClipboardPaste:\s*handleDocClipboardPaste/);
  assert.match(workspace, /onDrop=/);
  assert.match(workspace, /validateGuestForBca\(/);
  assert.doesNotMatch(workspace, /setIntakeMethod/);
  assert.match(workspace, /while \(nextOccupants\.length <= occupantIdx\)/);
});

test("workspace retains CCCD / hộ chiếu heading for unified intake section", () => {
  assert.match(workspace, /CCCD \/ [hH]ộ chiếu/);
});

test("workspace renders editable DOB and sex fields for primary guest and occupants", () => {
  assert.match(workspace, /ciw-dob/);
  assert.match(workspace, /ciw-gender/);
  assert.match(workspace, /occ-dob-/);
  assert.match(workspace, /occ-gender-/);
  assert.match(workspace, /type="date"/);
});

test("applyCapturesBatch preserves existing manual fields when incoming scan values are blank or undefined", () => {
  assert.match(
    workspace,
    /guestDisplayName:\s*nextCapture\.guestDisplayName\?\.trim\(\)\s*\|\|\s*(?:current|nextFields)\.guestDisplayName/,
  );
  assert.match(
    workspace,
    /guestIdentityNumber:\s*identityNumberToInsert\s*\|\|\s*(?:current|nextFields)\.guestIdentityNumber/,
  );
  assert.match(
    workspace,
    /guestDateOfBirth:\s*nextCapture\.guestDateOfBirth\?\.trim\(\)\s*\|\|\s*(?:current|nextFields)\.guestDateOfBirth/,
  );
  assert.match(
    workspace,
    /guestGender:\s*nextCapture\.guestGender\?\.trim\(\)\s*\|\|\s*(?:current|nextFields)\.guestGender/,
  );
  assert.match(
    workspace,
    /fullName:\s*nextCapture\.guestDisplayName\?\.trim\(\)\s*\|\|\s*existing\.fullName/,
  );
  assert.match(
    workspace,
    /identityNumber:\s*identityNumberToInsert\s*\|\|\s*existing\.identityNumber/,
  );
  assert.match(
    workspace,
    /dateOfBirth:\s*nextCapture\.guestDateOfBirth\?\.trim\(\)\s*\|\|\s*existing\.dateOfBirth/,
  );
  assert.match(
    workspace,
    /gender:\s*nextCapture\.guestGender\?\.trim\(\)\s*\|\|\s*existing\.gender/,
  );
});

test("handleClose dirty detection checks changed nationality, residencePlace, and non-empty occupants", () => {
  assert.match(
    workspace,
    /fields\.guestNationality !== \(initialStayFields\?\.guestNationality \|\| ""\)/,
  );
  assert.match(
    workspace,
    /fields\.guestResidencePlace !==\s+\(initialStayFields\?\.guestResidencePlace \|\| ""\)/,
  );
  assert.match(
    workspace,
    /occupants\.some\(\(occ\)\s*=>[\s\S]*occ\.fullName\?\.trim\(\)[\s\S]*occ\.identityNumber\?\.trim\(\)/,
  );
  assert.match(workspace, /hasNonEmptyOccupant/);
});

test("owner room QR modal does not display raw QR URL text below QR image", () => {
  const ownerRoomsClient = readFileSync(
    new URL(
      "../../../app/(vietsage)/owner/(hotel)/hotels/[hotelId]/room-management/owner-rooms-client.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(ownerRoomsClient, /BrandedRoomQr/);
  assert.doesNotMatch(
    ownerRoomsClient,
    /<p[^>]*>\s*\{getGuestQrUrl\(selectedQrRoom,\s*clientOrigin\)\}\s*<\/p>/,
  );
});

test("guest slot selector tabs provide clear button affordances and green verified checkmarks", () => {
  assert.match(workspace, /Vị trí quét:/);
  assert.match(workspace, /Khách 1/);
  assert.match(workspace, /Khách \{slotIdx \+ 1\}/);
  assert.match(workspace, /text-emerald-600/);
  assert.match(workspace, /text-emerald-700/);
  assert.match(workspace, /Thêm khách/);
  assert.match(workspace, /border-dashed/);
});

test("first capture deduplicates primary guest and never duplicates primary into occupants", () => {
  assert.match(workspace, /matchesPrimary/);
  assert.match(
    workspace,
    /isSameGuestIdentity\(nextCapture,\s*\{\s*identityNumber:\s*nextFields\.guestIdentityNumber/,
  );
});
