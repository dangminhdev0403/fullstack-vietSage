import { BadRequestException, ConflictException } from "@nestjs/common";
import { z } from "zod";
export { hotelIdParamSchema } from "../../../property/property-public";

export const kbttCredentialsSchema = z
  .object({
    username: z
      .string()
      .trim()
      .transform((value) => value.replace(/\s+/g, ""))
      .pipe(
        z
          .string()
          .min(1)
          .max(120)
          .refine(
            (value) =>
              ![...value].some((character) => {
                const code = character.charCodeAt(0);
                return code < 32 || code === 127;
              }),
          ),
      ),
    password: z.string().min(1).max(256),
  })
  .strict();

const providerId = z.string().regex(/^\d{1,32}$/);

export const kbttSessionSchema = z.object({
  AccessToken: z.string().min(1).max(8192),
  RefreshToken: z.string().min(1).max(8192),
  Exp: z
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER / 1000),
  Authorities: z
    .array(z.string().max(120))
    .max(100)
    .refine((authorities) => authorities.includes("kbtt:create-3th")),
  CsltId: providerId,
});

export type KbttCredentials = z.infer<typeof kbttCredentialsSchema>;
export type KbttSession = z.infer<typeof kbttSessionSchema>;

export function kbttMetadata(session: KbttSession) {
  return {
    csltId: session.CsltId,
  };
}

export const occupantIdParamSchema = z.string().trim().min(1).max(128);
export const stayIdParamSchema = z.string().trim().min(1).max(128);

export const kbttClearDeclarationSchema = z.object({
  action: z.enum(["MARK_SUBMITTED", "DISMISS", "DELETE"]).default("MARK_SUBMITTED"),
});
export type KbttClearDeclarationInput = z.infer<typeof kbttClearDeclarationSchema>;

export const kbttPaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  q: z.string().trim().max(200).optional(),
  stayIds: z
    .preprocess(
      (value) => (typeof value === "string" ? value.split(",") : value),
      z.array(z.string().trim().min(1).max(128)).min(1).max(20),
    )
    .optional(),
  status: z
    .enum(["UNSENT", "SUBMITTED", "LOCAL_ERROR", "REJECTED", "UNKNOWN", "CANCELLED"])
    .optional(),
  nationality: z.enum(["VNM", "FOREIGN"]).optional(),
  checkInDate: z.string().refine(isValidCalendarDate, "Ngày nhận phòng không hợp lệ.").optional(),
  skipMissingIdentity: z
    .preprocess((v) => v === true || v === "true" || v === "1", z.boolean())
    .optional(),
});
export type KbttPaginationQuery = z.infer<typeof kbttPaginationQuerySchema>;

const CCCD_PROVINCE_CODES = new Set<string>([
  "001",
  "002",
  "004",
  "006",
  "008",
  "010",
  "011",
  "012",
  "014",
  "015",
  "017",
  "019",
  "020",
  "022",
  "024",
  "025",
  "026",
  "027",
  "030",
  "031",
  "033",
  "034",
  "035",
  "036",
  "037",
  "038",
  "040",
  "042",
  "044",
  "045",
  "046",
  "048",
  "049",
  "051",
  "052",
  "054",
  "056",
  "058",
  "060",
  "062",
  "064",
  "066",
  "067",
  "068",
  "070",
  "072",
  "074",
  "075",
  "077",
  "079",
  "080",
  "082",
  "083",
  "084",
  "086",
  "087",
  "089",
  "091",
  "092",
  "093",
  "094",
  "095",
  "096",
]);

const CCCD_COUNTRY_CODES = new Set<string>([
  "100",
  "104",
  "108",
  "112",
  "116",
  "120",
  "124",
  "132",
  "136",
  "140",
  "144",
  "148",
  "152",
  "156",
  "158",
  "170",
  "174",
  "178",
  "180",
  "184",
  "188",
  "191",
  "192",
  "196",
  "203",
  "204",
  "208",
  "212",
  "214",
  "218",
  "222",
  "226",
  "231",
  "232",
  "233",
  "234",
  "238",
  "242",
  "246",
  "250",
  "254",
  "258",
  "262",
  "266",
  "268",
  "270",
  "275",
  "276",
  "288",
  "292",
  "296",
  "300",
  "304",
  "308",
  "312",
  "316",
  "320",
  "324",
  "328",
  "332",
  "336",
  "340",
  "344",
  "348",
  "352",
  "356",
  "360",
  "364",
  "368",
  "372",
  "376",
  "380",
  "384",
  "388",
  "392",
  "398",
  "400",
  "404",
  "408",
  "410",
  "414",
  "417",
  "418",
  "422",
  "426",
  "428",
  "430",
  "434",
  "438",
  "440",
  "442",
  "446",
  "450",
  "454",
  "458",
  "462",
  "466",
  "470",
  "474",
  "478",
  "480",
  "484",
  "492",
  "496",
  "498",
  "499",
  "500",
  "504",
  "508",
  "512",
  "516",
  "520",
  "524",
  "528",
  "531",
  "533",
  "540",
  "548",
  "554",
  "558",
  "562",
  "566",
  "570",
  "578",
  "580",
  "583",
  "584",
  "585",
  "586",
  "591",
  "598",
  "600",
  "604",
  "608",
  "616",
  "620",
  "624",
  "626",
  "630",
  "634",
  "642",
  "643",
  "646",
  "659",
  "662",
  "670",
  "674",
  "678",
  "682",
  "686",
  "688",
  "690",
  "694",
  "702",
  "703",
  "705",
  "706",
  "710",
  "716",
  "724",
  "728",
  "729",
  "740",
  "748",
  "752",
  "756",
  "760",
  "762",
  "764",
  "768",
  "776",
  "780",
  "784",
  "788",
  "792",
  "795",
  "798",
  "800",
  "804",
  "807",
  "818",
  "826",
  "834",
  "840",
  "854",
  "858",
  "860",
  "862",
  "882",
  "887",
  "894",
]);

export function validateVietnameseCccdStructure(
  rawCccd: string,
  options?: { dateOfBirth?: string; gender?: "M" | "F"; currentYear?: number },
): { valid: true } | { valid: false; reason: string } {
  const cccd = rawCccd.trim();
  if (!/^\d{12}$/.test(cccd)) {
    return {
      valid: false,
      reason: "CCCD / Căn Cước phải có đúng 12 chữ số (VD: 034205005951).",
    };
  }
  const originCode = cccd.slice(0, 3);
  if (!CCCD_PROVINCE_CODES.has(originCode) && !CCCD_COUNTRY_CODES.has(originCode)) {
    return {
      valid: false,
      reason: `3 số đầu CCCD (${originCode}) không phải mã tỉnh/thành phố (001–096) hoặc mã quốc gia hợp lệ.`,
    };
  }
  const centuryGenderDigit = Number(cccd[3]);
  const derivedGender: "M" | "F" = centuryGenderDigit % 2 === 0 ? "M" : "F";
  const centuryBase = 1900 + Math.floor(centuryGenderDigit / 2) * 100;
  const birthYear = centuryBase + Number(cccd.slice(4, 6));
  const currentYear = options?.currentYear ?? new Date().getFullYear();
  if (birthYear > currentYear) {
    return {
      valid: false,
      reason: `Mã thế kỷ/năm sinh trên CCCD (${cccd.slice(3, 6)} → năm ${birthYear}) không hợp lệ.`,
    };
  }
  if (cccd.slice(6, 12) === "000000") {
    return {
      valid: false,
      reason: "6 số cuối của CCCD không được là 000000.",
    };
  }
  if (options?.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(options.dateOfBirth)) {
    const dobYear = Number(options.dateOfBirth.slice(0, 4));
    if (dobYear !== birthYear) {
      return {
        valid: false,
        reason: `Năm sinh trên CCCD (${birthYear}) không khớp ngày sinh (${dobYear}).`,
      };
    }
  }
  if (options?.gender && options.gender !== derivedGender) {
    return {
      valid: false,
      reason: `Mã giới tính trên CCCD (số thứ 4 là ${centuryGenderDigit}) không khớp giới tính đã chọn.`,
    };
  }
  return { valid: true };
}

export function normalizeFlexibleDateTimeStr(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim().replace(/\s+/g, " ");
  if (!s) return undefined;
  if (isValidCalendarDateTime(s)) return s;

  // YYYY-MM-DD HH:mm -> append :00
  const isoShort = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (isoShort) {
    const [, y, m, d, hh, mm, ss = "00"] = isoShort;
    const candidate = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")} ${hh.padStart(2, "0")}:${mm}:${ss}`;
    if (isValidCalendarDateTime(candidate)) return candidate;
  }

  // HH:mm[:ss] DD/MM/YYYY or DD-MM-YYYY
  const hmsDmy = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (hmsDmy) {
    const [, hh, mm, ss = "00", d, m, y] = hmsDmy;
    const candidate = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")} ${hh.padStart(2, "0")}:${mm}:${ss}`;
    if (isValidCalendarDateTime(candidate)) return candidate;
  }

  // DD/MM/YYYY HH:mm[:ss]
  const dmyHms = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (dmyHms) {
    const [, d, m, y, hh, mm, ss = "00"] = dmyHms;
    const candidate = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")} ${hh.padStart(2, "0")}:${mm}:${ss}`;
    if (isValidCalendarDateTime(candidate)) return candidate;
  }

  return undefined;
}

export function sanitizeKbttDraftPayload(
  kind: "VIETNAMESE" | "FOREIGN",
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...raw };
  if (typeof clean.hoTen === "string") {
    clean.hoTen = clean.hoTen
      .trim()
      .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")
      .replace(/\s+/g, " ")
      .slice(0, 160);
  }
  if (typeof clean.soGiayTo === "string") {
    clean.soGiayTo = clean.soGiayTo
      .trim()
      .replace(/[\s.-]+/g, "")
      .toUpperCase();
  }
  if (typeof clean.soHoChieu === "string") {
    clean.soHoChieu = clean.soHoChieu
      .trim()
      .replace(/[\s.-]+/g, "")
      .toUpperCase();
  }
  if (typeof clean.soPhong === "string") {
    clean.soPhong = clean.soPhong.trim().slice(0, 32);
  }
  if (typeof clean.diaChi === "string") {
    clean.diaChi = clean.diaChi.trim().slice(0, 255) || null;
  }
  if (typeof clean.soDienThoai === "string") {
    const cleanedPhone = clean.soDienThoai.trim().replace(/[\s.-]+/g, "");
    clean.soDienThoai = cleanedPhone || null;
  }
  if (typeof clean.ngayThangNamSinhStr === "string") {
    const iso = normalizeDateStringToIso(clean.ngayThangNamSinhStr);
    if (iso) {
      clean.ngayThangNamSinhStr =
        kind === "FOREIGN" && clean.loaiNgayThangNamSinh === "Y" ? `${iso.slice(0, 4)}-01-01` : iso;
    }
  }
  for (const field of ["ngayDenCsltStr", "ngayDiDuKienStr", "thoiHanTamTruStr"] as const) {
    if (typeof clean[field] === "string") {
      const normalized = normalizeFlexibleDateTimeStr(clean[field]);
      if (normalized) clean[field] = normalized;
    }
  }
  if (kind === "VIETNAMESE" && clean.lyDoCuTru !== 20 && clean.lyDoChiTiet) {
    clean.lyDoChiTiet = null;
  }
  return clean;
}

export function isValidCalendarDate(str: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function normalizeDateStringToIso(str?: string | null): string | undefined {
  if (!str) return undefined;
  const t = str.trim();
  if (!t) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t) && isValidCalendarDate(t)) return t;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/.exec(t);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const formatted = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    if (isValidCalendarDate(formatted)) return formatted;
  }

  const cleaned = t.replace(/[.-]/g, "/").replace(/\/+/g, "/");
  const dmyMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cleaned);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const formatted = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    if (isValidCalendarDate(formatted)) return formatted;
  }

  const digits = t.replace(/\D/g, "");
  if (digits.length === 8) {
    const d = digits.slice(0, 2);
    const m = digits.slice(2, 4);
    const y = digits.slice(4, 8);
    const formatted = `${y}-${m}-${d}`;
    if (isValidCalendarDate(formatted)) return formatted;

    const y2 = digits.slice(0, 4);
    const m2 = digits.slice(4, 6);
    const d2 = digits.slice(6, 8);
    const formatted2 = `${y2}-${m2}-${d2}`;
    if (isValidCalendarDate(formatted2)) return formatted2;
  }

  if (/^\d{4}$/.test(digits)) {
    const y = Number(digits);
    if (y >= 1900 && y <= new Date().getFullYear()) {
      return `${y}-01-01`;
    }
  }

  return undefined;
}

export function isValidCalendarDateTime(str: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(str)) return false;
  const [datePart, timePart] = str.split(" ");
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm, ss] = timePart.split(":").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return false;
  const date = new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d &&
    date.getUTCHours() === hh &&
    date.getUTCMinutes() === mm &&
    date.getUTCSeconds() === ss
  );
}

export function getVietnamTodayStartStr(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  return `${map.year}-${map.month}-${map.day} 00:00:00`;
}

export interface KbttSubmissionDateContext {
  todayYmd: string;
  yesterdayYmd: string;
}

export function getKbttSubmissionDateContext(
  nowOrTodayYmd: Date | string = new Date(),
): KbttSubmissionDateContext {
  const formatVnYmd = (instant: Date): string => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(instant);
    const map: Record<string, string> = {};
    for (const part of parts) map[part.type] = part.value;
    return `${map.year}-${map.month}-${map.day}`;
  };
  let todayYmd: string;
  if (typeof nowOrTodayYmd === "string" && /^\d{4}-\d{2}-\d{2}$/.test(nowOrTodayYmd)) {
    todayYmd = nowOrTodayYmd;
  } else {
    const d = nowOrTodayYmd instanceof Date ? nowOrTodayYmd : new Date(nowOrTodayYmd);
    todayYmd = formatVnYmd(Number.isNaN(d.getTime()) ? new Date() : d);
  }
  const [y, m, d] = todayYmd.split("-").map(Number);
  const prevUtc = new Date(Date.UTC(y, m - 1, d - 1));
  const yesterdayYmd = `${prevUtc.getUTCFullYear()}-${String(prevUtc.getUTCMonth() + 1).padStart(2, "0")}-${String(prevUtc.getUTCDate()).padStart(2, "0")}`;
  return { todayYmd, yesterdayYmd };
}

/** Round only the outbound declaration; persisted stay/draft dates remain unchanged. */
export function normalizeKbttSubmissionDates(
  kind: "VIETNAMESE" | "FOREIGN",
  payload: Record<string, unknown>,
  nowOrContext: Date | string | KbttSubmissionDateContext = new Date(),
): Record<string, unknown> {
  const normalized = { ...payload };
  const context =
    typeof nowOrContext === "object" &&
    nowOrContext !== null &&
    !(nowOrContext instanceof Date) &&
    "todayYmd" in nowOrContext
      ? nowOrContext
      : getKbttSubmissionDateContext(nowOrContext);
  // Never repair malformed values: the strict validator must still reject them.
  const validDateTime = (value: unknown): value is string =>
    typeof value === "string" && isValidCalendarDateTime(value);
  const arrival = normalized.ngayDenCsltStr;
  if (validDateTime(arrival) && arrival.slice(0, 10) < context.yesterdayYmd) {
    normalized.ngayDenCsltStr = `${context.yesterdayYmd}${arrival.slice(10)}`;
  }
  const normalizedArrival = normalized.ngayDenCsltStr;
  const raiseDate = (field: string, minimumDay: string) => {
    const value = normalized[field];
    if (!validDateTime(value)) return;
    let raised = value.slice(0, 10) < minimumDay ? `${minimumDay}${value.slice(10)}` : value;
    if (validDateTime(normalizedArrival) && raised < normalizedArrival) raised = normalizedArrival;
    normalized[field] = raised;
  };
  raiseDate("ngayDiDuKienStr", context.yesterdayYmd);
  if (kind === "FOREIGN") raiseDate("thoiHanTamTruStr", context.todayYmd);
  return normalized;
}

/**
 * Normalizes recoverable outbound departure/residence dates WITHOUT falsifying arrival dates.
 * - Preserves `ngayDenCsltStr` truthfully so D-2+ ("ngày kia") arrivals are cleanly rejected
 *   with OUT_OF_DATE_WINDOW rather than silently shifted.
 * - Raises outbound `ngayDiDuKienStr` (>= yesterday and >= arrival) and Foreign `thoiHanTamTruStr`
 *   (defaulting to departure, >= today and >= arrival) so valid check-ins within [yesterday, today]
 *   never fail BCA on checkout/residence timestamp edge cases.
 */
export function normalizeKbttOutboundPayloadDates(
  kind: "VIETNAMESE" | "FOREIGN",
  payload: Record<string, unknown>,
  nowOrContext: Date | string | KbttSubmissionDateContext = new Date(),
): Record<string, unknown> {
  const normalized = { ...payload };
  const context =
    typeof nowOrContext === "object" &&
    nowOrContext !== null &&
    !(nowOrContext instanceof Date) &&
    "todayYmd" in nowOrContext
      ? nowOrContext
      : getKbttSubmissionDateContext(nowOrContext);
  const validDateTime = (value: unknown): value is string =>
    typeof value === "string" && isValidCalendarDateTime(value);
  const arrival = normalized.ngayDenCsltStr;

  if (validDateTime(arrival)) {
    const arrivalDay = arrival.slice(0, 10);
    normalized.ngayDenCsltStr = `${arrivalDay} 00:00:00`;

    const rawDeparture = normalized.ngayDiDuKienStr;
    let departureDay: string;
    if (!validDateTime(rawDeparture)) {
      const [y, m, d] = arrivalDay.split("-").map(Number);
      const nextDay = new Date(Date.UTC(y, m - 1, d + 1));
      departureDay = `${nextDay.getUTCFullYear()}-${String(nextDay.getUTCMonth() + 1).padStart(2, "0")}-${String(nextDay.getUTCDate()).padStart(2, "0")}`;
    } else {
      departureDay = rawDeparture.slice(0, 10);
      if (departureDay < context.yesterdayYmd) {
        departureDay = context.yesterdayYmd;
      }
      if (departureDay < arrivalDay) {
        departureDay = arrivalDay;
      }
    }
    normalized.ngayDiDuKienStr = `${departureDay} 23:59:59`;

    if (kind === "FOREIGN") {
      const rawResidence = normalized.thoiHanTamTruStr;
      let residenceDay = validDateTime(rawResidence) ? rawResidence.slice(0, 10) : departureDay;
      if (residenceDay < context.todayYmd) {
        residenceDay = context.todayYmd;
      }
      if (residenceDay < arrivalDay) {
        residenceDay = arrivalDay;
      }
      if (residenceDay < departureDay) {
        residenceDay = departureDay;
      }
      normalized.thoiHanTamTruStr = `${residenceDay} 23:59:59`;
    }
  }
  return normalized;
}

export interface KbttSubmissionDateValidationIssue {
  field: "ngayDenCsltStr" | "ngayDiDuKienStr" | "thoiHanTamTruStr";
  code:
    | "ARRIVAL_OUT_OF_WINDOW"
    | "ARRIVAL_MISMATCH_STAY"
    | "DEPARTURE_BEFORE_YESTERDAY"
    | "DEPARTURE_BEFORE_ARRIVAL"
    | "RESIDENCE_BEFORE_TODAY"
    | "RESIDENCE_BEFORE_ARRIVAL"
    | "INVALID_DATE_FORMAT";
  message: string;
}

export function validateKbttSubmissionDates(
  kind: "VIETNAMESE" | "FOREIGN",
  payload: Record<string, unknown>,
  nowOrContext: Date | string | KbttSubmissionDateContext = new Date(),
  options?: {
    authoritativeArrivalYmd?: string | null;
    enforceArrivalWindow?: boolean;
  },
): {
  valid: boolean;
  outOfWindow: boolean;
  issues: KbttSubmissionDateValidationIssue[];
  message: string | null;
  context: KbttSubmissionDateContext;
} {
  const context =
    typeof nowOrContext === "object" &&
    nowOrContext !== null &&
    !(nowOrContext instanceof Date) &&
    "todayYmd" in nowOrContext
      ? nowOrContext
      : getKbttSubmissionDateContext(nowOrContext);

  const issues: KbttSubmissionDateValidationIssue[] = [];
  const enforceArrivalWindow = options?.enforceArrivalWindow ?? true;
  const arrivalRaw =
    typeof payload.ngayDenCsltStr === "string" ? payload.ngayDenCsltStr.trim() : "";
  const departureRaw =
    typeof payload.ngayDiDuKienStr === "string" ? payload.ngayDiDuKienStr.trim() : "";
  const residenceRaw =
    typeof payload.thoiHanTamTruStr === "string" ? payload.thoiHanTamTruStr.trim() : "";

  const arrivalValid = isValidCalendarDateTime(arrivalRaw);
  const departureValid = isValidCalendarDateTime(departureRaw);
  const arrivalDay = arrivalValid ? arrivalRaw.slice(0, 10) : null;
  const departureDay = departureValid ? departureRaw.slice(0, 10) : null;

  if (!arrivalValid) {
    issues.push({
      field: "ngayDenCsltStr",
      code: "INVALID_DATE_FORMAT",
      message: "Ngày đến chưa đúng định dạng giờ/ngày hợp lệ (VD: 14:00:00 05/12/2026).",
    });
  } else {
    if (options?.authoritativeArrivalYmd && options.authoritativeArrivalYmd !== arrivalDay) {
      issues.push({
        field: "ngayDenCsltStr",
        code: "ARRIVAL_MISMATCH_STAY",
        message: `Ngày check-in: Ngày đến khai báo (${arrivalDay}) không khớp ngày nhận phòng thực tế (${options.authoritativeArrivalYmd}); cần kiểm tra thủ công.`,
      });
    }
    const effectiveArrivalDay = options?.authoritativeArrivalYmd ?? arrivalDay!;
    if (
      enforceArrivalWindow &&
      effectiveArrivalDay !== context.todayYmd &&
      effectiveArrivalDay !== context.yesterdayYmd
    ) {
      issues.push({
        field: "ngayDenCsltStr",
        code: "ARRIVAL_OUT_OF_WINDOW",
        message: `Ngày check-in: Cổng BCA chỉ cho phép gửi khai báo cho ngày đến là hôm nay (${context.todayYmd}) hoặc hôm qua (${context.yesterdayYmd}); ngày nhận phòng (${effectiveArrivalDay}) đã ngoài khung cho phép.`,
      });
    } else if (
      enforceArrivalWindow &&
      arrivalDay !== context.todayYmd &&
      arrivalDay !== context.yesterdayYmd
    ) {
      issues.push({
        field: "ngayDenCsltStr",
        code: "ARRIVAL_OUT_OF_WINDOW",
        message: `Ngày check-in: Cổng BCA chỉ cho phép gửi khai báo cho ngày đến là hôm nay (${context.todayYmd}) hoặc hôm qua (${context.yesterdayYmd}); ngày đến (${arrivalDay}) đã ngoài khung cho phép.`,
      });
    }
  }

  if (!departureValid) {
    issues.push({
      field: "ngayDiDuKienStr",
      code: "INVALID_DATE_FORMAT",
      message: "Ngày đi dự kiến chưa đúng định dạng giờ/ngày hợp lệ (VD: 12:00:00 06/12/2026).",
    });
  } else {
    if (arrivalValid && departureRaw < arrivalRaw) {
      issues.push({
        field: "ngayDiDuKienStr",
        code: "DEPARTURE_BEFORE_ARRIVAL",
        message: "Ngày đi dự kiến phải từ thời điểm nhận phòng trở đi.",
      });
    }
    if (departureDay! < context.yesterdayYmd) {
      issues.push({
        field: "ngayDiDuKienStr",
        code: "DEPARTURE_BEFORE_YESTERDAY",
        message: `Ngày đi dự kiến (${departureDay}) phải từ ngày hôm qua (${context.yesterdayYmd}) trở đi.`,
      });
    }
  }

  if (kind === "FOREIGN") {
    const residenceValid = isValidCalendarDateTime(residenceRaw);
    const residenceDay = residenceValid ? residenceRaw.slice(0, 10) : null;
    if (!residenceValid) {
      issues.push({
        field: "thoiHanTamTruStr",
        code: "INVALID_DATE_FORMAT",
        message: "Thời hạn tạm trú chưa đúng định dạng giờ/ngày hợp lệ (VD: 12:00:00 06/12/2026).",
      });
    } else {
      if (arrivalValid && residenceRaw < arrivalRaw) {
        issues.push({
          field: "thoiHanTamTruStr",
          code: "RESIDENCE_BEFORE_ARRIVAL",
          message: "Thời hạn tạm trú không được trước thời điểm nhận phòng.",
        });
      }
      if (residenceDay! < context.todayYmd) {
        issues.push({
          field: "thoiHanTamTruStr",
          code: "RESIDENCE_BEFORE_TODAY",
          message: `Thời hạn tạm trú (${residenceDay}) không được trước ngày hôm nay (${context.todayYmd}).`,
        });
      }
    }
  }

  const outOfWindow = issues.some((i) => i.code === "ARRIVAL_OUT_OF_WINDOW");
  return {
    valid: issues.length === 0,
    outOfWindow,
    issues,
    message: issues.length > 0 ? issues.map((i) => i.message).join("; ") : null,
    context,
  };
}

export const citizenshipKindSchema = z.enum(["VIETNAMESE", "FOREIGN"]);
export type CitizenshipKind = z.infer<typeof citizenshipKindSchema>;

export const kbttDeclarationStatusSchema = z.enum([
  "DRAFT",
  "READY",
  "SUBMITTED",
  "FAILED",
  "UNKNOWN",
  "CANCELLED",
]);
export type KbttDeclarationStatus = z.infer<typeof kbttDeclarationStatusSchema>;

export function assertKbttDeclarationMutable(status: KbttDeclarationStatus | undefined) {
  if (status && ["UNKNOWN", "CANCELLED"].includes(status)) {
    throw new ConflictException({
      code: "KBTT_DECLARATION_LOCKED",
      message:
        status === "UNKNOWN"
          ? "Chưa xác định kết quả gửi BCA. Cần đối soát trước khi sửa hoặc gửi lại hồ sơ."
          : "Hồ sơ đã hủy; không thể sửa hoặc gửi lại.",
    });
  }
}

export const kbttDerivedStatusSchema = z.enum([
  "MISSING_PROFILE",
  "DRAFT",
  "READY",
  "SUBMITTED",
  "FAILED",
  "UNKNOWN",
  "CANCELLED",
]);
export type KbttDerivedStatus = z.infer<typeof kbttDerivedStatusSchema>;

export const kbttVietnameseDraftDataSchema = z
  .object({
    hoTen: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .regex(/^[\p{L}]+(?:\s+[\p{L}]+)*$/u, "Họ tên chỉ được chứa chữ cái và khoảng trắng")
      .optional(),
    gioiTinh: z.enum(["M", "F"]).optional(),
    soDienThoai: z.string().trim().max(40).optional().nullable(),
    ngayThangNamSinhStr: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Định dạng ngày sinh phải là YYYY-MM-DD")
      .optional(),
    ghiChu: z.string().trim().max(500).optional().nullable(),
    noiCuTru: z.number().int().nonnegative().optional().nullable(),
    maTT: z.string().trim().max(32).optional().nullable(),
    maPX: z.string().trim().max(32).optional().nullable(),
    diaChi: z.string().trim().max(255).optional().nullable(),
    ngayDenCsltStr: z
      .string()
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Định dạng ngày đến phải là YYYY-MM-DD HH:mm:ss",
      )
      .optional(),
    ngayDiDuKienStr: z
      .string()
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Định dạng ngày đi phải là YYYY-MM-DD HH:mm:ss",
      )
      .optional(),
    soPhong: z.string().trim().max(32).optional().nullable(),
    lyDoCuTru: z.number().int().positive().optional(),
    lyDoChiTiet: z.string().trim().max(255).optional().nullable(),
    loaiGiayTo: z.number().int().min(1).max(8).optional(),
    soGiayTo: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]+$/, "Số giấy tờ không được chứa khoảng trắng hoặc ký tự đặc biệt")
      .max(32)
      .optional(),
  })
  .strict();

export const kbttForeignDraftDataSchema = z
  .object({
    hoTen: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .regex(
        /^[\p{L}]+(?:[\s'-]+[\p{L}]+)*$/u,
        "Họ tên chỉ được chứa chữ cái, khoảng trắng hoặc dấu gạch nối",
      )
      .optional(),
    quocTich: z.string().trim().min(1).max(32).optional(),
    soHoChieu: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]+$/, "Số hộ chiếu không được chứa khoảng trắng hoặc ký tự đặc biệt")
      .max(32)
      .optional(),
    gioiTinh: z.enum(["M", "F"]).optional(),
    loaiNgayThangNamSinh: z.enum(["D", "Y"]).optional(),
    ngayThangNamSinhStr: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Định dạng ngày sinh phải là YYYY-MM-DD")
      .optional(),
    ngayDenCsltStr: z
      .string()
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Định dạng ngày đến phải là YYYY-MM-DD HH:mm:ss",
      )
      .optional(),
    ngayDiDuKienStr: z
      .string()
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Định dạng ngày đi phải là YYYY-MM-DD HH:mm:ss",
      )
      .optional(),
    soPhong: z.string().trim().max(32).optional().nullable(),
    thoiHanTamTruStr: z
      .string()
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Định dạng thời hạn tạm trú phải là YYYY-MM-DD HH:mm:ss",
      )
      .optional(),
  })
  .strict();

export const kbttVietnameseReadySchema = z
  .object({
    hoTen: z
      .string({ message: "Họ tên là bắt buộc" })
      .trim()
      .min(1, "Họ tên là bắt buộc")
      .regex(
        /^[\p{L}]+(?:\s+[\p{L}]+)+$/u,
        "Họ và tên công dân Việt Nam phải có đầy đủ họ và tên (ít nhất 2 từ, chỉ gồm chữ cái)",
      ),
    gioiTinh: z.enum(["M", "F"], { message: "Giới tính phải là M hoặc F" }),
    soDienThoai: z.string().trim().max(40).optional().nullable(),
    ngayThangNamSinhStr: z
      .string({ message: "Ngày sinh là bắt buộc" })
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày sinh phải đúng định dạng YYYY-MM-DD"),
    ghiChu: z.string().trim().max(500).optional().nullable(),
    noiCuTru: z.number().int().nonnegative().optional().nullable(),
    maTT: z.string().trim().max(32).optional().nullable(),
    maPX: z.string().trim().max(32).optional().nullable(),
    diaChi: z.string().trim().max(255).optional().nullable(),
    ngayDenCsltStr: z
      .string({ message: "Ngày đến là bắt buộc" })
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Ngày đến phải đúng định dạng YYYY-MM-DD HH:mm:ss",
      ),
    ngayDiDuKienStr: z
      .string({ message: "Ngày đi dự kiến là bắt buộc" })
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Ngày đi dự kiến phải đúng định dạng YYYY-MM-DD HH:mm:ss",
      ),
    soPhong: z
      .string({ message: "Số phòng là bắt buộc" })
      .trim()
      .min(1, "Số phòng là bắt buộc")
      .max(32),
    lyDoCuTru: z
      .number({ message: "Lý do cư trú là bắt buộc" })
      .int()
      .positive("Lý do cư trú là bắt buộc"),
    lyDoChiTiet: z.string().trim().max(255).optional().nullable(),
    loaiGiayTo: z
      .number({ message: "Loại giấy tờ là bắt buộc" })
      .int()
      .min(1)
      .max(8, "Loại giấy tờ phải từ 1 đến 8"),
    soGiayTo: z
      .string({ message: "Số giấy tờ là bắt buộc" })
      .trim()
      .regex(/^[A-Za-z0-9]+$/, "Số giấy tờ không hợp lệ"),
  })
  .superRefine((val, ctx) => {
    if (!isValidCalendarDate(val.ngayThangNamSinhStr)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày sinh không phải là ngày lịch hợp lệ",
        path: ["ngayThangNamSinhStr"],
      });
    }
    if (!isValidCalendarDateTime(val.ngayDenCsltStr)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày đến không phải là thời điểm lịch hợp lệ",
        path: ["ngayDenCsltStr"],
      });
    }
    if (!isValidCalendarDateTime(val.ngayDiDuKienStr)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày đi dự kiến không phải là thời điểm lịch hợp lệ",
        path: ["ngayDiDuKienStr"],
      });
    }
    if (
      isValidCalendarDateTime(val.ngayDenCsltStr) &&
      isValidCalendarDateTime(val.ngayDiDuKienStr) &&
      val.ngayDiDuKienStr < val.ngayDenCsltStr
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày đi dự kiến phải lớn hơn hoặc bằng ngày đến",
        path: ["ngayDiDuKienStr"],
      });
    }
    if (val.lyDoCuTru === 20 && (!val.lyDoChiTiet || !val.lyDoChiTiet.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Lý do chi tiết là bắt buộc khi lý do cư trú là 20",
        path: ["lyDoChiTiet"],
      });
    }
    if (val.loaiGiayTo === 1 || val.loaiGiayTo === 8) {
      const cccdCheck = validateVietnameseCccdStructure(val.soGiayTo, {
        dateOfBirth: val.ngayThangNamSinhStr,
        gender: val.gioiTinh,
      });
      if (!cccdCheck.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: cccdCheck.reason,
          path: ["soGiayTo"],
        });
      }
    } else if (val.loaiGiayTo === 2) {
      if (!/^(?:\d{9}|\d{12})$/.test(val.soGiayTo)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "CMND phải có đúng 9 hoặc 12 chữ số",
          path: ["soGiayTo"],
        });
      }
    } else if (val.loaiGiayTo === 3 || val.loaiGiayTo === 6) {
      if (val.soGiayTo.length > 20) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Số giấy tờ không được vượt quá 20 ký tự",
          path: ["soGiayTo"],
        });
      }
    } else if (val.loaiGiayTo === 4) {
      if (val.soGiayTo.length > 10) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Hộ chiếu không được vượt quá 10 ký tự",
          path: ["soGiayTo"],
        });
      }
    }
  });

export const kbttForeignReadySchema = z
  .object({
    hoTen: z
      .string({ message: "Họ tên là bắt buộc" })
      .trim()
      .min(1, "Họ tên là bắt buộc")
      .regex(
        /^[\p{L}]+(?:[\s'-]+[\p{L}]+)*$/u,
        "Họ tên chỉ được chứa chữ cái, khoảng trắng hoặc dấu gạch nối",
      ),
    quocTich: z
      .string({ message: "Quốc tịch là bắt buộc" })
      .trim()
      .min(1, "Quốc tịch là bắt buộc")
      .max(32),
    soHoChieu: z
      .string({ message: "Số hộ chiếu là bắt buộc" })
      .trim()
      .regex(/^[A-Za-z0-9]+$/, "Số hộ chiếu không hợp lệ")
      .min(1, "Số hộ chiếu là bắt buộc")
      .max(32),
    gioiTinh: z.enum(["M", "F"], { message: "Giới tính phải là M hoặc F" }),
    loaiNgayThangNamSinh: z.enum(["D", "Y"], { message: "Loại ngày sinh phải là D hoặc Y" }),
    ngayThangNamSinhStr: z
      .string({ message: "Ngày sinh là bắt buộc" })
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày sinh phải đúng định dạng YYYY-MM-DD"),
    ngayDenCsltStr: z
      .string({ message: "Ngày đến là bắt buộc" })
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Ngày đến phải đúng định dạng YYYY-MM-DD HH:mm:ss",
      ),
    ngayDiDuKienStr: z
      .string({ message: "Ngày đi dự kiến là bắt buộc" })
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Ngày đi dự kiến phải đúng định dạng YYYY-MM-DD HH:mm:ss",
      ),
    thoiHanTamTruStr: z
      .string({ message: "Thời hạn tạm trú là bắt buộc" })
      .trim()
      .regex(
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
        "Thời hạn tạm trú phải đúng định dạng YYYY-MM-DD HH:mm:ss",
      ),
    soPhong: z
      .string({ message: "Số phòng là bắt buộc" })
      .trim()
      .min(1, "Số phòng là bắt buộc")
      .max(32),
  })
  .superRefine((val, ctx) => {
    if (!isValidCalendarDate(val.ngayThangNamSinhStr)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày sinh không phải là ngày lịch hợp lệ",
        path: ["ngayThangNamSinhStr"],
      });
    } else if (val.loaiNgayThangNamSinh === "Y" && !val.ngayThangNamSinhStr.endsWith("-01-01")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Khi loại ngày sinh là Y, ngày sinh phải có định dạng YYYY-01-01",
        path: ["ngayThangNamSinhStr"],
      });
    }

    if (!isValidCalendarDateTime(val.ngayDenCsltStr)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày đến không phải là thời điểm lịch hợp lệ",
        path: ["ngayDenCsltStr"],
      });
    }

    if (!isValidCalendarDateTime(val.ngayDiDuKienStr)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày đi dự kiến không phải là thời điểm lịch hợp lệ",
        path: ["ngayDiDuKienStr"],
      });
    }

    if (
      isValidCalendarDateTime(val.ngayDenCsltStr) &&
      isValidCalendarDateTime(val.ngayDiDuKienStr) &&
      val.ngayDiDuKienStr < val.ngayDenCsltStr
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày đi dự kiến phải lớn hơn hoặc bằng ngày đến",
        path: ["ngayDiDuKienStr"],
      });
    }

    if (!isValidCalendarDateTime(val.thoiHanTamTruStr)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Thời hạn tạm trú không phải là thời điểm lịch hợp lệ",
        path: ["thoiHanTamTruStr"],
      });
    } else if (
      isValidCalendarDateTime(val.ngayDenCsltStr) &&
      val.thoiHanTamTruStr < val.ngayDenCsltStr
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Thời hạn tạm trú không được trước ngày đến",
        path: ["thoiHanTamTruStr"],
      });
    }
  });

const forbiddenKeys = new Set([
  "AccessToken",
  "RefreshToken",
  "TokenType",
  "token",
  "password",
  "providerResponseJson",
  "submittedPayloadJson",
  "submittedPayloadFingerprint",
  "providerCode",
  "providerMessage",
  "submittedAt",
  "status",
  "revision",
  "version",
  "createdAt",
  "updatedAt",
  "id",
]);

export function validateNoForbiddenFields(raw: Record<string, unknown>) {
  for (const key of Object.keys(raw)) {
    if (forbiddenKeys.has(key)) {
      throw new BadRequestException(`Trường dữ liệu không hợp lệ: ${key}`);
    }
  }
}

export const saveKbttDraftSchema = z
  .object({
    citizenshipKind: citizenshipKindSchema,
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export function parseDraftPayload(body: unknown): {
  citizenshipKind: CitizenshipKind;
  data: Record<string, unknown>;
  allowSubmittedEdit?: boolean;
} {
  if (!body || typeof body !== "object") {
    throw new BadRequestException("Dữ liệu bản nháp không hợp lệ");
  }
  const raw = body as Record<string, unknown>;
  validateNoForbiddenFields(raw);

  const citizenshipKindRaw = raw.citizenshipKind;
  if (citizenshipKindRaw !== "VIETNAMESE" && citizenshipKindRaw !== "FOREIGN") {
    throw new BadRequestException(
      "Loại quốc tịch (citizenshipKind) là bắt buộc và phải là VIETNAMESE hoặc FOREIGN",
    );
  }
  const citizenshipKind = citizenshipKindRaw;
  const allowSubmittedEdit = Boolean(raw.allowSubmittedEdit ?? raw.forceDevEdit);

  const {
    citizenshipKind: _,
    allowSubmittedEdit: __,
    forceDevEdit: ___,
    data: nestedData,
    ...flatData
  } = raw;
  const targetData: Record<string, unknown> =
    nestedData && typeof nestedData === "object"
      ? { ...flatData, ...(nestedData as Record<string, unknown>) }
      : flatData;

  validateNoForbiddenFields(targetData);
  const sanitizedData = sanitizeKbttDraftPayload(citizenshipKind, targetData);

  if (citizenshipKind === "VIETNAMESE") {
    const parsed = kbttVietnameseDraftDataSchema.safeParse(sanitizedData);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new BadRequestException(`Dữ liệu khai báo Việt Nam không hợp lệ: ${issues}`);
    }
    return { citizenshipKind, data: parsed.data, allowSubmittedEdit };
  } else {
    const parsed = kbttForeignDraftDataSchema.safeParse(sanitizedData);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new BadRequestException(`Dữ liệu khai báo người nước ngoài không hợp lệ: ${issues}`);
    }
    return { citizenshipKind, data: parsed.data, allowSubmittedEdit };
  }
}

export const kbttCatalogKindSchema = z.enum([
  "NATIONALITY",
  "PROVINCE",
  "WARD",
  "STAY_REASON",
  "DOCUMENT_TYPE",
  "RESIDENCE_PLACE",
]);
export type KbttCatalogKind = z.infer<typeof kbttCatalogKindSchema>;

export const kbttCatalogQuerySchema = z.object({
  parentCode: z.string().trim().optional(),
  includeInactive: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === "true" || v === "1"),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});
export type KbttCatalogQuery = z.infer<typeof kbttCatalogQuerySchema>;

export const kbttProviderCountrySchema = z.object({
  maQT: z.string().trim().min(1),
  tenQT: z.string().trim().min(1),
  tenQTEn: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => v || null),
});
export type KbttProviderCountry = z.infer<typeof kbttProviderCountrySchema>;

export const kbttProviderProvinceSchema = z.object({
  maTT: z.string().trim().min(1),
  tenTT: z.string().trim().min(1),
  tenTTEn: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => v || null),
  maTTChu: z.string().trim().optional().nullable(),
});
export type KbttProviderProvince = z.infer<typeof kbttProviderProvinceSchema>;

export const kbttProviderWardSchema = z.object({
  maPhuongXa: z.string().trim().min(1),
  tenPhuongXa: z.string().trim().min(1),
  tenPhuongXaEn: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => v || null),
  trucThuocTinh: z.string().trim().optional().nullable(),
});
export type KbttProviderWard = z.infer<typeof kbttProviderWardSchema>;

export const kbttProviderNamedItemSchema = z.object({
  id: z.union([z.number(), z.string()]).transform((v) => String(v)),
  name: z.string().trim().min(1),
});
export type KbttProviderNamedItem = z.infer<typeof kbttProviderNamedItemSchema>;

export interface KbttCatalogItemView {
  id: string;
  kind: KbttCatalogKind;
  code: string;
  parentCode: string | null;
  nameVi: string;
  nameEn: string | null;
  isActive: boolean;
  fetchedAt: string;
}

export const KBTT_DAILY_SCHEDULE_SLOTS = ["12:00", "21:00"] as const;
export const KBTT_SCHEDULE_TIMEZONE = "Asia/Ho_Chi_Minh" as const;

export const kbttAutoSubmitEnabledSchema = z
  .object({
    autoSubmitEnabled: z.boolean(),
  })
  .strict();

export const kbttAutoSubmitConfigSchema = z
  .object({
    autoSubmitEnabled: z.boolean(),
    autoSubmitTime: z
      .null({
        message:
          "Khung giờ gửi tự động cố định lúc 12:00 và 21:00 (Asia/Ho_Chi_Minh), không hỗ trợ tự chọn giờ.",
      })
      .optional(),
  })
  .strict();
export type KbttAutoSubmitConfig = z.infer<typeof kbttAutoSubmitConfigSchema>;

export const kbttAutoSubmitRunStatusSchema = z.enum([
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "SKIPPED",
]);
export type KbttAutoSubmitRunStatus = z.infer<typeof kbttAutoSubmitRunStatusSchema>;

export const kbttAutoSubmitRunSummarySchema = z.object({
  id: z.string(),
  hotelId: z.string(),
  scheduledFor: z.string(),
  startedAt: z.string().optional().nullable(),
  finishedAt: z.string().nullable().optional(),
  status: kbttAutoSubmitRunStatusSchema,
  dryRun: z.boolean().optional(),
  totalCount: z.number().int().nonnegative().optional(),
  totalEligible: z.number().int().nonnegative().optional(),
  successCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative().optional(),
  failureCount: z.number().int().nonnegative().optional(),
  unknownCount: z.number().int().nonnegative(),
  telegramSent: z.boolean().optional(),
  errorMessage: z.string().nullable().optional(),
  createdAt: z.string().optional(),
});
export type KbttAutoSubmitRunSummary = z.infer<typeof kbttAutoSubmitRunSummarySchema>;

export const kbttAutoSubmitTestQuerySchema = z
  .object({
    mode: z.enum(["dry-run", "live"]).default("dry-run"),
    dryRun: z
      .union([z.literal(true), z.literal("true"), z.literal("1")])
      .optional()
      .transform(() => true),
  })
  .transform(({ mode }) => ({ dryRun: mode !== "live" }));
export type KbttAutoSubmitTestQuery = z.infer<typeof kbttAutoSubmitTestQuerySchema>;

export const kbttAutoSubmitScheduleSchema = z.object({
  mode: z.enum(["dry-run", "live"]).default("dry-run"),
});
export type KbttAutoSubmitSchedule = z.infer<typeof kbttAutoSubmitScheduleSchema>;

export const kbttDevResetSchema = z.object({
  generateNewIdentityNumbers: z.boolean().optional().default(false),
});
export type KbttDevReset = z.infer<typeof kbttDevResetSchema>;

export const kbttDevOccupantUpdateItemSchema = z.object({
  occupantId: z.string().trim().min(1),
  identityNumber: z.string().trim().optional(),
  fullName: z.string().trim().optional(),
  nationality: z.string().trim().optional(),
  dateOfBirth: z.string().trim().optional(),
  gender: z.string().trim().optional(),
  resetToDraft: z.boolean().optional().default(true),
});
export type KbttDevOccupantUpdateItem = z.infer<typeof kbttDevOccupantUpdateItemSchema>;

export const kbttDevUpdateOccupantsSchema = z.object({
  occupants: z.array(kbttDevOccupantUpdateItemSchema).min(1),
});
export type KbttDevUpdateOccupants = z.infer<typeof kbttDevUpdateOccupantsSchema>;

export const kbttBatchSubmitSummarySchema = z.object({
  totalEligible: z.number().int().nonnegative(),
  successCount: z.number().int().nonnegative(),
  failureCount: z.number().int().nonnegative(),
  unknownCount: z.number().int().nonnegative().optional().default(0),
  isDryRun: z.boolean().optional().default(false),
  scheduledTime: z.string().optional(),
});
export type KbttBatchSubmitSummary = z.infer<typeof kbttBatchSubmitSummarySchema>;

export const kbttDailyMovementKindSchema = z.enum(["ARRIVAL", "DEPARTURE"]);
export type KbttDailyMovementKind = z.infer<typeof kbttDailyMovementKindSchema>;

export const kbttDailyMovementsQuerySchema = z.object({
  date: z
    .string()
    .trim()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val) && isValidCalendarDate(val), {
      message: "date must be a valid YYYY-MM-DD calendar date",
    }),
  kind: kbttDailyMovementKindSchema,
  q: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type KbttDailyMovementsQuery = z.infer<typeof kbttDailyMovementsQuerySchema>;

export const kbttDailyMovementItemSchema = z.object({
  kind: kbttDailyMovementKindSchema,
  reservationId: z.string().nullable().optional(),
  stayId: z.string().nullable().optional(),
  reservationCode: z.string().nullable().optional(),
  groupCode: z.string().nullable().optional(),
  roomId: z.string().nullable().optional(),
  roomNumber: z.string().nullable().optional(),
  guestDisplayName: z.string(),
  guestPhone: z.string().nullable().optional(),
  status: z.string(),
  plannedCheckInAt: z.string().nullable().optional(),
  plannedCheckOutAt: z.string().nullable().optional(),
  actualCheckInAt: z.string().nullable().optional(),
  actualCheckOutAt: z.string().nullable().optional(),
  occupantCount: z.number().int().nonnegative(),
  canCheckIn: z.boolean(),
  canCheckOut: z.boolean(),
});
export type KbttDailyMovementItem = z.infer<typeof kbttDailyMovementItemSchema>;

export const kbttDailyMovementsResponseSchema = z.object({
  items: z.array(kbttDailyMovementItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  totalPages: z.number().int().positive(),
});
export type KbttDailyMovementsResponse = z.infer<typeof kbttDailyMovementsResponseSchema>;
