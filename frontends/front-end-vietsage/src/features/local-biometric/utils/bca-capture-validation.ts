import type { CccdCheckInCapture } from "../components/cccd-check-in-panel";
// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { shouldValidateAsCccd, validateCccdNumber, validateVietnameseFullName } from "./cccd-validator.ts";
// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { checkInBirthDateError, normalizeCheckInBirthDate } from "./check-in-validation.ts";
// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { matchBcaNationalityCode } from "./identity-document-ocr.ts";

export type BcaNationalityOption =
  | { code: string; nameVi: string; nameEn?: string | null; name?: string }
  | { code: string; name: string; nameVi?: string; nameEn?: string | null };

export type ValidateGuestForBcaInput = {
  fullName?: string;
  identityNumber?: string;
  dateOfBirth?: string;
  nationality?: string;
  gender?: string;
  documentKind?: "passport" | "visa";
  nationalities?: ReadonlyArray<BcaNationalityOption>;
  mode?: "check-in" | "draft";
  requireAllForBca?: boolean;
  now?: Date;
};

export type BcaGuestValidationResult = {
  nameError?: string;
  idError?: string;
  dobError?: string;
  hasErrors: boolean;
  missingSummary: string[];
};

const IDENTITY_NUMBER_V2_PATTERN = /^[A-Z0-9]{1,32}$/;
const FOREIGN_NAME_PATTERN = /^[\p{L}]+(?:[\s'-]+[\p{L}]+)*$/u;
const VN_IDENTITY_FALLBACK_PATTERN = /^\d{9}$|^\d{12}$|^[A-Za-z0-9]{1,20}$/;

function normalizeIdentityForCompare(value?: string): string {
  return (value ?? "").trim().replace(/[\s.-]+/g, "").toLowerCase();
}

function normalizeNameForCompare(value?: string): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function validateGuestForBca(
  input: ValidateGuestForBcaInput,
): BcaGuestValidationResult {
  const mode = input.mode ?? "check-in";
  const requireAll = input.requireAllForBca ?? mode !== "draft";

  const catalogItems = (input.nationalities ?? []).map((item) => ({
    code: item.code,
    nameVi: item.nameVi ?? item.name ?? item.code,
    nameEn: item.nameEn ?? null,
  }));

  const natCode = matchBcaNationalityCode(
    input.nationality || "Việt Nam",
    catalogItems,
  );
  const isForeign = Boolean(natCode && natCode !== "VNM");

  const cleanName = (input.fullName ?? "").trim().replace(/\s+/g, " ");
  let nameError: string | undefined;
  if (cleanName) {
    if (!isForeign) {
      const nameCheck = validateVietnameseFullName(cleanName);
      if (!nameCheck.valid) {
        nameError = `${nameCheck.reason} (VD: NGUYỄN VĂN AN)`;
      }
    } else if (!FOREIGN_NAME_PATTERN.test(cleanName)) {
      nameError =
        "Họ tên khách nước ngoài chỉ gồm chữ cái, khoảng trắng hoặc dấu gạch nối (VD: HAO JIAZHONG).";
    }
  } else if (requireAll) {
    nameError = "Họ và tên khách là bắt buộc để check-in và khai báo BCA.";
  }

  const number = input.identityNumber
    ?.trim()
    .replace(/[\s.-]+/g, "")
    .toUpperCase();
  let idError: string | undefined;
  if (requireAll && !number) {
    idError = isForeign
      ? "Khách nước ngoài bắt buộc nhập số hộ chiếu để khai báo BCA (VD: EG3688804)."
      : "Bắt buộc nhập số CCCD (12 số), CMND (9 số) hoặc hộ chiếu để khai báo BCA.";
  } else if (number && !IDENTITY_NUMBER_V2_PATTERN.test(number)) {
    idError = "Số giấy tờ chỉ gồm chữ và số, tối đa 32 ký tự.";
  } else if (
    !isForeign &&
    number &&
    shouldValidateAsCccd(number, input.nationality, input.documentKind)
  ) {
    const cccdCheck = validateCccdNumber(number, {
      dateOfBirth: input.dateOfBirth,
      gender: input.gender,
    });
    if (!cccdCheck.valid) {
      idError = cccdCheck.reason;
    }
  } else if (!isForeign && number && !VN_IDENTITY_FALLBACK_PATTERN.test(number)) {
    idError =
      "Số giấy tờ Việt Nam không đúng định dạng BCA (CCCD 12 số, CMND 9 số hoặc hộ chiếu tối đa 10 ký tự).";
  }

  const rawDob = input.dateOfBirth ?? "";
  const requireDob = Boolean(number) || requireAll;
  let dobError: string | undefined;
  if (!rawDob.trim()) {
    if (number) {
      dobError = checkInBirthDateError(rawDob, true, input.now);
    } else if (requireAll) {
      dobError = "Bắt buộc nhập ngày sinh để check-in và khai báo BCA.";
    }
  } else {
    dobError = checkInBirthDateError(rawDob, requireDob, input.now);
    if (
      !dobError &&
      !isForeign &&
      normalizeCheckInBirthDate(rawDob).length === 4
    ) {
      dobError =
        "Khách Việt Nam cần nhập đầy đủ ngày/tháng/năm sinh (VD: 15/01/1990).";
    }
  }

  const missingSummary: string[] = [];
  if (nameError) {
    missingSummary.push(cleanName ? "Họ và tên chưa hợp lệ" : "Họ và tên");
  }
  if (idError) {
    missingSummary.push(
      number
        ? isForeign
          ? "Số hộ chiếu chưa hợp lệ"
          : "Số CCCD/giấy tờ chưa hợp lệ"
        : isForeign
          ? "Số hộ chiếu"
          : "Số CCCD/giấy tờ",
    );
  }
  if (dobError) {
    missingSummary.push(rawDob.trim() ? "Ngày sinh chưa hợp lệ" : "Ngày sinh");
  }

  return {
    ...(nameError ? { nameError } : {}),
    ...(idError ? { idError } : {}),
    ...(dobError ? { dobError } : {}),
    hasErrors: Boolean(nameError || idError || dobError),
    missingSummary,
  };
}

export function normalizeIncomingCapture(
  raw: CccdCheckInCapture,
): CccdCheckInCapture {
  const guestDisplayName = (raw.guestDisplayName ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleUpperCase("vi");
  const guestIdentityNumber = (raw.guestIdentityNumber ?? "")
    .trim()
    .replace(/\s+/g, "")
    .toUpperCase();
  const guestDateOfBirth = raw.guestDateOfBirth?.trim() || undefined;
  const guestGender = raw.guestGender?.trim() || undefined;
  const guestNationality = raw.guestNationality?.trim() || undefined;
  const guestResidencePlace = raw.guestResidencePlace?.trim() || undefined;

  return {
    ...raw,
    guestDisplayName,
    guestIdentityNumber,
    guestDateOfBirth,
    guestGender,
    guestNationality,
    guestResidencePlace,
  };
}

export function isSameGuestIdentity(
  capture: Pick<
    CccdCheckInCapture,
    "guestIdentityNumber" | "guestDisplayName" | "guestDateOfBirth"
  >,
  target: {
    identityNumber?: string;
    fullName?: string;
    dateOfBirth?: string;
  },
): boolean {
  const capId = normalizeIdentityForCompare(capture.guestIdentityNumber);
  const tgtId = normalizeIdentityForCompare(target.identityNumber);
  if (capId && tgtId && capId === tgtId) return true;

  const capName = normalizeNameForCompare(capture.guestDisplayName);
  const tgtName = normalizeNameForCompare(target.fullName);
  if (capName && tgtName && capName === tgtName) {
    const capDob = capture.guestDateOfBirth?.trim()
      ? normalizeCheckInBirthDate(capture.guestDateOfBirth) ||
        capture.guestDateOfBirth.trim()
      : "";
    const tgtDob = target.dateOfBirth?.trim()
      ? normalizeCheckInBirthDate(target.dateOfBirth) ||
        target.dateOfBirth.trim()
      : "";
    if (capDob && tgtDob) {
      return capDob === tgtDob;
    }
    return true;
  }

  return false;
}
