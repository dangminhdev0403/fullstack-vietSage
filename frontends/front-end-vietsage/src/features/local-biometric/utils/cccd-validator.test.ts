import assert from "node:assert/strict";
import test from "node:test";

// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { inferProvinceCodeFromCccd, resolveScannedIdentityForInsert, validateCccdNumber, validateVietnameseFullName } from "./cccd-validator.ts";

test("validateCccdNumber accepts valid 12-digit CCCD (20th & 21st century and country code)", () => {
  const res21 = validateCccdNumber("034205005951", {
    dateOfBirth: "2005-03-04",
    gender: "Nam",
    currentYear: 2026,
  });
  assert.equal(res21.valid, true);
  if (res21.valid) {
    assert.equal(res21.originCode, "034");
    assert.equal(res21.provinceName, "Tỉnh Thái Bình");
    assert.equal(res21.gender, "M");
    assert.equal(res21.birthYear, 2005);
  }

  const res20 = validateCccdNumber("001190123456", {
    dateOfBirth: "1990-01-15",
    gender: "Nữ",
    currentYear: 2026,
  });
  assert.equal(res20.valid, true);

  const resCountry = validateCccdNumber("840202000123", {
    dateOfBirth: "2002-05-10",
    gender: "M",
    currentYear: 2026,
  });
  assert.equal(resCountry.valid, true);
  if (resCountry.valid) {
    assert.equal(resCountry.isCountryCode, true);
  }
});

test("validateCccdNumber rejects nonsense/invalid CCCD numbers", () => {
  assert.equal(validateCccdNumber("000000000000").valid, false);
  assert.equal(validateCccdNumber("123456789012").valid, false);
  assert.equal(validateCccdNumber("099205005951").valid, false);
  assert.equal(validateCccdNumber("001450000001", { currentYear: 2026 }).valid, false);
  assert.equal(validateCccdNumber("001203000000", { currentYear: 2026 }).valid, false);
  assert.equal(
    validateCccdNumber("034205005951", { dateOfBirth: "1995-03-04", currentYear: 2026 }).valid,
    false,
  );
  assert.equal(
    validateCccdNumber("034205005951", { gender: "Nữ", currentYear: 2026 }).valid,
    false,
  );
});

test("resolveScannedIdentityForInsert blocks invalid CCCD but keeps other fields insertable", () => {
  const invalid = resolveScannedIdentityForInsert({
    guestIdentityNumber: "999999999999",
    guestDateOfBirth: "2000-01-01",
    guestGender: "Nam",
    guestNationality: "Việt Nam",
  });
  assert.equal(invalid.identityNumberToInsert, undefined);
  assert.ok(invalid.cccdError);

  const foreignPassport = resolveScannedIdentityForInsert({
    guestIdentityNumber: "M1234567",
    guestNationality: "KOR",
    documentKind: "passport",
  });
  assert.equal(foreignPassport.identityNumberToInsert, "M1234567");
  assert.equal(foreignPassport.cccdError, undefined);
});

test("inferProvinceCodeFromCccd matches both 2-digit and 3-digit BCA province catalogs", () => {
  const catalog2Digit = [
    { code: "01", nameVi: "Thành phố Hà Nội" },
    { code: "34", nameVi: "Tỉnh Thái Bình" },
    { code: "38", nameVi: "Tỉnh Thanh Hóa" },
    { code: "79", nameVi: "Thành phố Hồ Chí Minh" },
  ];
  assert.equal(inferProvinceCodeFromCccd("038205005951", catalog2Digit), "38");
  assert.equal(inferProvinceCodeFromCccd("079195001234", catalog2Digit), "79");
  assert.equal(inferProvinceCodeFromCccd("001", catalog2Digit), "01");
});

test("validateVietnameseFullName requires surname + given name (at least 2 words)", () => {
  assert.equal(validateVietnameseFullName("An").valid, false);
  assert.equal(validateVietnameseFullName("MINH").valid, false);
  assert.equal(validateVietnameseFullName("Nguyễn Văn 123").valid, false);
  assert.equal(validateVietnameseFullName("Nguyễn Văn An").valid, true);
  assert.equal(validateVietnameseFullName("ĐẶNG HOÀNG MINH").valid, true);
});
