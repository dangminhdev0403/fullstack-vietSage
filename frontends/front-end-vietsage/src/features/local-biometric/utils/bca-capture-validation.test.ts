import assert from "node:assert/strict";
import test from "node:test";

// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { isSameGuestIdentity, normalizeIncomingCapture, validateGuestForBca } from "./bca-capture-validation.ts";

const NATIONALITIES = [
  { code: "VNM", name: "Việt Nam" },
  { code: "CHN", name: "Trung Quốc" },
  { code: "KOR", name: "Hàn Quốc" },
  { code: "USA", name: "Hoa Kỳ" },
] as const;

const FIXED_NOW = new Date("2026-06-01T00:00:00Z");

test("validateGuestForBca passes complete Vietnamese CCCD with zero errors", () => {
  const result = validateGuestForBca({
    fullName: "NGUYỄN VĂN AN",
    identityNumber: "034205005951",
    dateOfBirth: "2005-03-04",
    gender: "Nam",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    now: FIXED_NOW,
  });

  assert.equal(result.hasErrors, false);
  assert.equal(result.nameError, undefined);
  assert.equal(result.idError, undefined);
  assert.equal(result.dobError, undefined);
  assert.deepEqual(result.missingSummary, []);
});

test("validateGuestForBca handles partial scan missing DOB and identityNumber without throwing", () => {
  const result = validateGuestForBca({
    fullName: "TRẦN THỊ BÌNH",
    identityNumber: "",
    dateOfBirth: "",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    now: FIXED_NOW,
  });

  assert.equal(result.hasErrors, true);
  assert.equal(result.nameError, undefined);
  assert.match(result.idError ?? "", /CCCD|CMND|hộ chiếu/);
  assert.match(result.dobError ?? "", /ngày sinh/i);
  assert.deepEqual(result.missingSummary, ["Số CCCD/giấy tờ", "Ngày sinh"]);
});

test("validateGuestForBca flags foreign passport with missing DOB", () => {
  const result = validateGuestForBca({
    fullName: "HAO JIAZHONG",
    identityNumber: "EG3688804",
    dateOfBirth: "",
    nationality: "Trung Quốc",
    nationalities: NATIONALITIES,
    now: FIXED_NOW,
  });

  assert.equal(result.hasErrors, true);
  assert.equal(result.nameError, undefined);
  assert.equal(result.idError, undefined);
  assert.equal(result.dobError, "Nhập ngày sinh khi có số giấy tờ.");
  assert.deepEqual(result.missingSummary, ["Ngày sinh"]);
});

test("validateGuestForBca accepts foreign passport with year-only DOB but rejects year-only DOB for Vietnamese citizen", () => {
  const foreignResult = validateGuestForBca({
    fullName: "KIM MIN-JUN",
    identityNumber: "M12345678",
    dateOfBirth: "1990",
    nationality: "Hàn Quốc",
    nationalities: NATIONALITIES,
    now: FIXED_NOW,
  });
  assert.equal(foreignResult.hasErrors, false);

  const vnResult = validateGuestForBca({
    fullName: "LÊ VĂN CƯỜNG",
    identityNumber: "123456789",
    dateOfBirth: "1990",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    now: FIXED_NOW,
  });
  assert.equal(vnResult.hasErrors, true);
  assert.match(vnResult.dobError ?? "", /đầy đủ ngày\/tháng\/năm sinh/);
});

test("validateGuestForBca rejects invalid CCCD province code, length, zero suffix, and birth-year mismatch", () => {
  const invalidProvince = validateGuestForBca({
    fullName: "NGUYỄN VĂN AN",
    identityNumber: "999205005951",
    dateOfBirth: "2005-03-04",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    now: FIXED_NOW,
  });
  assert.equal(invalidProvince.hasErrors, true);
  assert.match(invalidProvince.idError ?? "", /3 số đầu/);

  const shortDigits = validateGuestForBca({
    fullName: "NGUYỄN VĂN AN",
    identityNumber: "03420500",
    dateOfBirth: "2005-03-04",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    now: FIXED_NOW,
  });
  assert.equal(shortDigits.hasErrors, true);
  assert.match(shortDigits.idError ?? "", /12 chữ số/);

  const zeroSuffix = validateGuestForBca({
    fullName: "NGUYỄN VĂN AN",
    identityNumber: "034205000000",
    dateOfBirth: "2005-03-04",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    now: FIXED_NOW,
  });
  assert.equal(zeroSuffix.hasErrors, true);
  assert.match(zeroSuffix.idError ?? "", /000000/);

  const yearMismatch = validateGuestForBca({
    fullName: "NGUYỄN VĂN AN",
    identityNumber: "034205005951",
    dateOfBirth: "1998-03-04",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    now: FIXED_NOW,
  });
  assert.equal(yearMismatch.hasErrors, true);
  assert.match(yearMismatch.idError ?? "", /không khớp với ngày sinh/);
});

test("validateGuestForBca respects draft mode unless requireAllForBca is forced", () => {
  const emptyDraft = validateGuestForBca({
    fullName: "",
    identityNumber: "",
    dateOfBirth: "",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    mode: "draft",
    now: FIXED_NOW,
  });
  assert.equal(emptyDraft.hasErrors, false);
  assert.deepEqual(emptyDraft.missingSummary, []);

  const nameOnlyDraft = validateGuestForBca({
    fullName: "NGUYỄN VĂN AN",
    identityNumber: "",
    dateOfBirth: "",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    mode: "draft",
    now: FIXED_NOW,
  });
  assert.equal(nameOnlyDraft.hasErrors, false);

  const forcedBcaDraft = validateGuestForBca({
    fullName: "NGUYỄN VĂN AN",
    identityNumber: "",
    dateOfBirth: "",
    nationality: "Việt Nam",
    nationalities: NATIONALITIES,
    mode: "draft",
    requireAllForBca: true,
    now: FIXED_NOW,
  });
  assert.equal(forcedBcaDraft.hasErrors, true);
  assert.ok(forcedBcaDraft.idError);
  assert.ok(forcedBcaDraft.dobError);
});

test("normalizeIncomingCapture and isSameGuestIdentity normalize and deduplicate reliably", () => {
  const capture = normalizeIncomingCapture({
    guestDisplayName: "  nguyễn   văn an  ",
    guestIdentityNumber: " 034205005951 ",
    guestDateOfBirth: " 2005-03-04 ",
    guestNationality: " Việt Nam ",
  });

  assert.equal(capture.guestDisplayName, "NGUYỄN VĂN AN");
  assert.equal(capture.guestIdentityNumber, "034205005951");
  assert.equal(capture.guestDateOfBirth, "2005-03-04");

  assert.equal(
    isSameGuestIdentity(capture, {
      identityNumber: "034-205-005951",
      fullName: "KHÁC TÊN",
    }),
    true,
  );
  assert.equal(
    isSameGuestIdentity(
      { guestDisplayName: "NGUYỄN VĂN AN", guestIdentityNumber: "", guestDateOfBirth: "2005-03-04" },
      { fullName: "nguyễn văn an", dateOfBirth: "04/03/2005" },
    ),
    true,
  );
  assert.equal(
    isSameGuestIdentity(
      { guestDisplayName: "NGUYỄN VĂN AN", guestIdentityNumber: "", guestDateOfBirth: "2005-03-04" },
      { fullName: "nguyễn văn an", dateOfBirth: "1990-01-01" },
    ),
    false,
  );
});
