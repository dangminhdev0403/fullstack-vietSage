import type { MobileIntakeGuestItem } from "../../../request-realtime.emitter";
import type {
  MobileIntakeDocumentKind,
  MobileIntakeGuestInput,
} from "../domain/schemas/mobile-intake.schema";

type PartialGuestFields = {
  displayName?: string;
  identityNumber?: string;
  dateOfBirth?: string;
  gender?: string;
  nationality?: string;
  residencePlace?: string;
  identityIssueDate?: string;
  identityExpiryDate?: string;
  race?: string;
  documentKind?: MobileIntakeDocumentKind;
};

export type SoftParseIdentityResult = {
  guest: MobileIntakeGuestItem | null;
  vneidDynamicDetected: boolean;
};

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1850 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function softNormalizeDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim();
  if (!cleaned) return undefined;

  // ISO timestamp -> extract YYYY-MM-DD
  const isoTimestampMatch = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if (isoTimestampMatch) {
    const y = Number(isoTimestampMatch[1]);
    const m = Number(isoTimestampMatch[2]);
    const d = Number(isoTimestampMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return formatIsoDate(y, m, d);
    }
    return cleaned;
  }

  // Year-only YYYY
  if (/^\d{4}$/.test(cleaned)) {
    const year = Number(cleaned);
    if (year >= 1850 && year <= 2150) {
      return cleaned;
    }
    return cleaned;
  }

  // YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
  const ymdMatch = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const m = Number(ymdMatch[2]);
    const d = Number(ymdMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return formatIsoDate(y, m, d);
    }
    return cleaned;
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (and 00/00/YYYY year-only legacy cards)
  const dmyMatch = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (d === 0 && m === 0 && y >= 1850 && y <= 2150) {
      return String(y);
    }
    if (isValidCalendarDate(y, m, d)) {
      return formatIsoDate(y, m, d);
    }
    return cleaned;
  }

  // 8 digits: DDMMYYYY (Vietnamese CCCD standard) or YYYYMMDD
  if (/^\d{8}$/.test(cleaned)) {
    const d1 = Number(cleaned.slice(0, 2));
    const m1 = Number(cleaned.slice(2, 4));
    const y1 = Number(cleaned.slice(4, 8));
    if (d1 === 0 && m1 === 0 && y1 >= 1850 && y1 <= 2150) {
      return String(y1);
    }
    if (isValidCalendarDate(y1, m1, d1)) {
      return formatIsoDate(y1, m1, d1);
    }

    const y2 = Number(cleaned.slice(0, 4));
    const m2 = Number(cleaned.slice(4, 6));
    const d2 = Number(cleaned.slice(6, 8));
    if (isValidCalendarDate(y2, m2, d2)) {
      return formatIsoDate(y2, m2, d2);
    }
    return cleaned;
  }

  // Unparseable -> preserve raw string so the Web UI can display and highlight it
  return cleaned;
}

function normalizeIdentityNumber(raw?: string): string | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().replace(/\s+/g, "").toUpperCase();
  return normalized.length > 0 ? normalized : undefined;
}

function normalizeText(raw?: string): string | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().replace(/\s+/g, " ");
  return normalized.length > 0 ? normalized : undefined;
}

function parseMrzSixDigitDate(raw: string, kind: "dob" | "expiry"): string | undefined {
  if (!/^\d{6}$/.test(raw)) return undefined;
  const yy = Number(raw.slice(0, 2));
  const mm = Number(raw.slice(2, 4));
  const dd = Number(raw.slice(4, 6));
  const currentTwoDigitYear = new Date().getUTCFullYear() % 100;
  const fullYear =
    kind === "dob"
      ? yy <= currentTwoDigitYear
        ? 2000 + yy
        : 1900 + yy
      : yy >= 80
        ? 1900 + yy
        : 2000 + yy;
  if (!isValidCalendarDate(fullYear, mm, dd)) return undefined;
  return formatIsoDate(fullYear, mm, dd);
}

function parseMrzGender(code: string): string | undefined {
  const ch = code.trim().toUpperCase();
  if (ch === "M") return "Nam";
  if (ch === "F") return "Nữ";
  return undefined;
}

export function isDynamicVneidQr(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;

  if (/^(https?:\/\/|vneid:\/\/)/i.test(trimmed)) {
    return true;
  }

  if (trimmed.includes("|")) {
    return false;
  }

  // JWT (3 dot-separated base64url segments starting with eyJ)
  const jwtParts = trimmed.split(".");
  if (
    jwtParts.length === 3 &&
    jwtParts[0].startsWith("eyJ") &&
    jwtParts[1].startsWith("eyJ") &&
    jwtParts[2].length > 0
  ) {
    try {
      const decodeSegment = (segment: string) => {
        const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
        const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
        return JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as unknown;
      };
      const header = decodeSegment(jwtParts[0]);
      const payload = decodeSegment(jwtParts[1]);
      if (header && typeof header === "object" && payload && typeof payload === "object") {
        return true;
      }
    } catch {
      if (/^eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(trimmed)) {
        return true;
      }
    }
  }

  // JSON object payload without pipe-delimited CCCD
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

function parseSoftMrz(lines: string[]): PartialGuestFields | null {
  if (lines.length < 2) return null;
  const l1 = lines[0].trim();
  const l2 = lines[1].trim();

  // TD3 2-line Passport / Visa MRZ (normally 44 chars/line)
  const isTd3Candidate =
    (lines.length === 2 || (l1.length >= 36 && l2.length >= 36)) &&
    (l1.startsWith("P") || l1.startsWith("V") || l1.includes("<"));

  if (isTd3Candidate && !(lines.length >= 3 && l1.length <= 34)) {
    const docNum = normalizeIdentityNumber(l2.slice(0, 9).replace(/<+/g, ""));
    const namePart = normalizeText(l1.slice(5).replace(/<+/g, " "));
    const nationality = normalizeText(l2.slice(10, 13).replace(/<+/g, ""))?.toUpperCase();
    const dateOfBirth = parseMrzSixDigitDate(l2.slice(13, 19), "dob");
    const gender = parseMrzGender(l2.slice(20, 21));
    const identityExpiryDate = parseMrzSixDigitDate(l2.slice(21, 27), "expiry");
    const documentKind: MobileIntakeDocumentKind = l1.startsWith("V") ? "visa" : "passport";

    if (docNum || namePart || dateOfBirth) {
      return {
        identityNumber: docNum,
        displayName: namePart,
        dateOfBirth,
        gender,
        nationality,
        identityExpiryDate,
        documentKind,
      };
    }
  }

  // TD1 3-line ID Card MRZ (normally 30 chars/line)
  if (lines.length >= 3) {
    const l3 = lines[2].trim();
    if (!l1.includes("<") && !l2.includes("<") && !l3.includes("<")) {
      return null;
    }
    const optPart = l1
      .slice(15)
      .replace(/<+/g, "")
      .match(/\d{12}/);
    const docPart = l1.slice(5, 14).replace(/<+/g, "").trim();
    const identityNumber = normalizeIdentityNumber(
      optPart?.[0] || docPart || l1.match(/\d{9,12}/)?.[0],
    );
    const displayName = normalizeText(l3.replace(/<+/g, " "));
    const dateOfBirth = parseMrzSixDigitDate(l2.slice(0, 6), "dob");
    const gender = parseMrzGender(l2.slice(7, 8));
    const identityExpiryDate = parseMrzSixDigitDate(l2.slice(8, 14), "expiry");
    const nationality = normalizeText(l2.slice(15, 18).replace(/<+/g, ""))?.toUpperCase();
    const issuingState = l1.slice(2, 5).replace(/<+/g, "").toUpperCase();
    const documentKind: MobileIntakeDocumentKind =
      issuingState === "VNM" || nationality === "VNM" ? "cccd" : "other";

    if (identityNumber || displayName || dateOfBirth) {
      return {
        identityNumber,
        displayName,
        dateOfBirth,
        gender,
        nationality,
        identityExpiryDate,
        documentKind,
      };
    }
  }

  return null;
}

function parseSoftPipeCccd(raw: string): PartialGuestFields | null {
  if (!raw.includes("|")) return null;
  const tokens = raw.split("|").map((value) => value.trim());
  if (tokens.length < 2) return null;

  const identityNumber = normalizeIdentityNumber(tokens[0]);
  const secondToken = tokens[1] ?? "";
  // Standard 7-field CCCD has old CMND (digits or empty) in tokens[1] and displayName in tokens[2].
  // 6-field / compact CCCD has displayName directly in tokens[1] (contains non-digit letters).
  const isSecondTokenName = secondToken.length > 0 && /[^\d\s]/.test(secondToken);

  const displayNameRaw = isSecondTokenName ? tokens[1] : tokens[2];
  const dateOfBirthRaw = isSecondTokenName ? tokens[2] : tokens[3];
  const genderRaw = isSecondTokenName ? tokens[3] : tokens[4];
  const residencePlaceRaw = isSecondTokenName ? tokens[4] : tokens[5];
  const issueDateRaw = isSecondTokenName ? tokens[5] : tokens[6];

  const displayName = normalizeText(displayNameRaw);
  const dateOfBirth = softNormalizeDate(dateOfBirthRaw);
  const gender = normalizeText(genderRaw);
  const residencePlace = normalizeText(residencePlaceRaw);
  const identityIssueDate = softNormalizeDate(issueDateRaw);

  if (
    !identityNumber &&
    !displayName &&
    !dateOfBirth &&
    !gender &&
    !residencePlace &&
    !identityIssueDate
  ) {
    return null;
  }

  const documentKind: MobileIntakeDocumentKind =
    identityNumber && /^\d{9}$/.test(identityNumber) ? "cmnd" : "cccd";

  return {
    identityNumber,
    displayName,
    dateOfBirth,
    gender,
    residencePlace,
    identityIssueDate,
    documentKind,
  };
}

function hasAnyMeaningfulField(fields: PartialGuestFields): boolean {
  return Boolean(
    fields.displayName ||
    fields.identityNumber ||
    fields.dateOfBirth ||
    fields.gender ||
    fields.nationality ||
    fields.residencePlace ||
    fields.identityIssueDate ||
    fields.identityExpiryDate ||
    fields.race,
  );
}

export function parseSoftIdentityInput(input: {
  rawQr?: string;
  guest?: MobileIntakeGuestInput;
}): SoftParseIdentityResult {
  let vneidDynamicDetected = false;
  let parsedFromRaw: PartialGuestFields = {};

  const trimmedQr = input.rawQr?.trim();
  if (trimmedQr) {
    if (isDynamicVneidQr(trimmedQr)) {
      vneidDynamicDetected = true;
    } else {
      const lines = trimmedQr
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const mrzResult =
        lines.length >= 2 && (lines[0].includes("<") || lines[1].includes("<"))
          ? parseSoftMrz(lines)
          : null;

      if (mrzResult) {
        parsedFromRaw = mrzResult;
      } else {
        const pipeResult = parseSoftPipeCccd(trimmedQr);
        if (pipeResult) {
          parsedFromRaw = pipeResult;
        }
      }
    }
  }

  const explicit = input.guest ?? {};
  const merged: PartialGuestFields = {
    displayName: normalizeText(explicit.displayName) ?? parsedFromRaw.displayName,
    identityNumber:
      normalizeIdentityNumber(explicit.identityNumber) ?? parsedFromRaw.identityNumber,
    dateOfBirth: softNormalizeDate(explicit.dateOfBirth) ?? parsedFromRaw.dateOfBirth,
    gender: normalizeText(explicit.gender) ?? parsedFromRaw.gender,
    nationality: normalizeText(explicit.nationality) ?? parsedFromRaw.nationality,
    residencePlace: normalizeText(explicit.residencePlace) ?? parsedFromRaw.residencePlace,
    identityIssueDate:
      softNormalizeDate(explicit.identityIssueDate) ?? parsedFromRaw.identityIssueDate,
    identityExpiryDate:
      softNormalizeDate(explicit.identityExpiryDate) ?? parsedFromRaw.identityExpiryDate,
    race: normalizeText(explicit.race) ?? parsedFromRaw.race,
    documentKind: explicit.documentKind ?? parsedFromRaw.documentKind,
  };

  if (!hasAnyMeaningfulField(merged)) {
    return {
      guest: null,
      vneidDynamicDetected,
    };
  }

  const missingBcaFields: Array<"displayName" | "identityNumber" | "dateOfBirth"> = [];
  if (!merged.displayName) missingBcaFields.push("displayName");
  if (!merged.identityNumber) missingBcaFields.push("identityNumber");
  if (!merged.dateOfBirth) missingBcaFields.push("dateOfBirth");

  const guestItem: MobileIntakeGuestItem = {
    ...(merged.displayName !== undefined ? { displayName: merged.displayName } : {}),
    ...(merged.identityNumber !== undefined ? { identityNumber: merged.identityNumber } : {}),
    ...(merged.dateOfBirth !== undefined ? { dateOfBirth: merged.dateOfBirth } : {}),
    ...(merged.gender !== undefined ? { gender: merged.gender } : {}),
    ...(merged.nationality !== undefined ? { nationality: merged.nationality } : {}),
    ...(merged.residencePlace !== undefined ? { residencePlace: merged.residencePlace } : {}),
    ...(merged.identityIssueDate !== undefined
      ? { identityIssueDate: merged.identityIssueDate }
      : {}),
    ...(merged.identityExpiryDate !== undefined
      ? { identityExpiryDate: merged.identityExpiryDate }
      : {}),
    ...(merged.race !== undefined ? { race: merged.race } : {}),
    ...(merged.documentKind !== undefined ? { documentKind: merged.documentKind } : {}),
    missingBcaFields,
  };

  return {
    guest: guestItem,
    vneidDynamicDetected,
  };
}
