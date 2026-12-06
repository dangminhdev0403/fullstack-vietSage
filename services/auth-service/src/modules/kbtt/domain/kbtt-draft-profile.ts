import { isValidCalendarDate, isValidCalendarDateTime, normalizeDateStringToIso } from './schemas/kbtt.schema';
import { formatLocalDateTime, VIETNAM_TIME_ZONE } from '../../../common/time/vietnam-temporal';

export interface KbttDraftOccupant {
  fullName: string; dateOfBirth?: string | null; gender?: string | null; identityNumber?: string | null; nationality?: string | null;
  roomNumber?: string; checkedInAt?: Date | null; plannedCheckInAt?: Date; plannedCheckOutAt?: Date;
  stay?: { room?: { roomNumber: string }; checkedInAt?: Date | null; plannedCheckInAt?: Date; plannedCheckOutAt?: Date };
}

const DATE_OVERRIDES = '__kbttDeclarationDates';
const DECLARATION_DATE_FIELDS = ['ngayDenCsltStr', 'ngayDiDuKienStr'] as const;

export function hasExplicitDeclarationDate(
  draftPayloadJson: unknown,
  key: 'ngayDenCsltStr' | 'ngayDiDuKienStr',
): boolean {
  if (!draftPayloadJson || typeof draftPayloadJson !== 'object' || Array.isArray(draftPayloadJson)) {
    return false;
  }
  const dates = (draftPayloadJson as Record<string, unknown>)[DATE_OVERRIDES];
  if (!dates || typeof dates !== 'object' || Array.isArray(dates)) {
    return false;
  }
  const val = (dates as Record<string, unknown>)[key];
  return typeof val === 'string' && isValidCalendarDateTime(val);
}

/** Internal provenance distinguishes explicit edits from legacy duplicated PMS timestamps. */
export function markKbttDeclarationDates(data: Record<string, unknown>, edits: Record<string, unknown>): Record<string, unknown> {
  const raw = data[DATE_OVERRIDES];
  const dates: Record<string, unknown> = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
  if (DECLARATION_DATE_FIELDS.some((key) => Object.hasOwn(edits, key))) {
    delete dates.baseDeparture;
    delete dates.baseArrival;
  }
  for (const key of DECLARATION_DATE_FIELDS) if (Object.hasOwn(edits, key)) dates[key] = edits[key];
  return { ...data, [DATE_OVERRIDES]: dates };
}

export function compactKbttDeclarationDraft(kind: 'VIETNAMESE' | 'FOREIGN', data: Record<string, unknown>, occupant: KbttDraftOccupant): Record<string, unknown> {
  const compact = compactKbttDraft(kind, data, occupant);
  const defaults = composeKbttDraft(kind, {}, occupant);
  const dates = Object.fromEntries(DECLARATION_DATE_FIELDS.filter((key) => typeof data[key] === 'string' && isValidCalendarDateTime(data[key] as string) && data[key] !== defaults[key]).map((key) => [key, data[key]]));
  if (Object.keys(dates).length) compact[DATE_OVERRIDES] = { ...dates, baseArrival: defaults.ngayDenCsltStr ?? null, baseDeparture: defaults.ngayDiDuKienStr ?? null };
  return compact;
}

function formatVietnamDateTime(date: Date | string): string {
  const value = typeof date === 'string' ? new Date(date) : date;
  return Number.isNaN(value.getTime()) ? '' : formatLocalDateTime(value, VIETNAM_TIME_ZONE);
}

export interface KbttNationalityCatalogOption {
  code: string;
  nameVi: string;
  nameEn?: string | null;
}

const VIETNAMESE_NATIONALITY_TOKENS = new Set([
  "VN",
  "VNM",
  "VIET NAM",
  "VIETNAM",
  "CHXHCN VIET NAM",
  "CONG HOA XA HOI CHU NGHIA VIET NAM",
  "SOCIALIST REPUBLIC OF VIETNAM",
  "VIETNAMESE",
]);

function normalizeCountryLookupText(raw: string): string {
  return raw
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toUpperCase();
}

export function isVietnameseNationalityValue(raw: string | null | undefined): boolean {
  if (!raw || !raw.trim()) return false;
  const normalized = normalizeCountryLookupText(raw);
  return VIETNAMESE_NATIONALITY_TOKENS.has(normalized);
}

/**
 * Deterministically infers VIETNAMESE vs FOREIGN from explicit declarationKind,
 * occupant.citizenshipKind, occupant.nationality, or occupant.identityNumber so
 * valid checked-in stays never fail with "chưa xác định khách Việt Nam hay người nước ngoài".
 */
export function inferKbttCitizenshipKind(
  occupant: Pick<KbttDraftOccupant, "nationality" | "identityNumber"> & {
    citizenshipKind?: "VIETNAMESE" | "FOREIGN" | null;
  },
  existingKind?: "VIETNAMESE" | "FOREIGN" | null,
): "VIETNAMESE" | "FOREIGN" {
  if (existingKind) return existingKind;
  if (occupant.citizenshipKind) return occupant.citizenshipKind;
  const rawNat = occupant.nationality?.trim();
  if (rawNat) {
    return isVietnameseNationalityValue(rawNat) ? "VIETNAMESE" : "FOREIGN";
  }
  const cleanId = occupant.identityNumber?.trim().replace(/[\s.-]+/g, "").toUpperCase() ?? "";
  if (/^\d{9}$|^\d{12}$/.test(cleanId)) {
    return "VIETNAMESE";
  }
  if (/^(?=.*[A-Za-z])[A-Za-z0-9]{4,32}$/.test(cleanId)) {
    return "FOREIGN";
  }
  return "VIETNAMESE";
}

const COMMON_COUNTRY_NAME_TO_CODE: Record<string, string> = {
  "VIET NAM": "VNM",
  "VIETNAM": "VNM",
  "VN": "VNM",
  "HAN QUOC": "KOR",
  "CH HAN QUOC": "KOR",
  "CONG HOA HAN QUOC": "KOR",
  "KOREA": "KOR",
  "SOUTH KOREA": "KOR",
  "REPUBLIC OF KOREA": "KOR",
  "KOREAN": "KOR",
  "KR": "KOR",
  "HOA KY": "USA",
  "MY": "USA",
  "UNITED STATES": "USA",
  "UNITED STATES OF AMERICA": "USA",
  "US": "USA",
  "TRUNG QUOC": "CHN",
  "CHINA": "CHN",
  "CN": "CHN",
  "NHAT BAN": "JPN",
  "JAPAN": "JPN",
  "JP": "JPN",
  "DAI LOAN": "TWN",
  "TAIWAN": "TWN",
  "TW": "TWN",
  "NGA": "RUS",
  "LIEN BANG NGA": "RUS",
  "RUSSIA": "RUS",
  "RUSSIAN FEDERATION": "RUS",
  "RU": "RUS",
  "VUONG QUOC ANH": "GBR",
  "ANH": "GBR",
  "UNITED KINGDOM": "GBR",
  "GREAT BRITAIN": "GBR",
  "UK": "GBR",
  "GB": "GBR",
  "PHAP": "FRA",
  "FRANCE": "FRA",
  "FR": "FRA",
  "DUC": "DEU",
  "CHLB DUC": "DEU",
  "GERMANY": "DEU",
  "DE": "DEU",
  "UC": "AUS",
  "AUSTRALIA": "AUS",
  "AU": "AUS",
  "CANADA": "CAN",
  "CA": "CAN",
  "SINGAPORE": "SGP",
  "XINGAPO": "SGP",
  "SG": "SGP",
  "THAI LAN": "THA",
  "THAILAND": "THA",
  "TH": "THA",
  "MALAYSIA": "MYS",
  "MA LAI XI A": "MYS",
  "MYS": "MYS",
  "INDONESIA": "IDN",
  "IN DO NE XI A": "IDN",
  "ID": "IDN",
  "PHILIPPINES": "PHL",
  "PHI LIP PIN": "PHL",
  "PH": "PHL",
  "AN DO": "IND",
  "INDIA": "IND",
  "IN": "IND",
  "CAMPUCHIA": "KHM",
  "CAMBODIA": "KHM",
  "KH": "KHM",
  "LAO": "LAO",
  "LAOS": "LAO",
  "LA": "LAO",
  "MYANMAR": "MMR",
  "MM": "MMR",
  "HONG KONG": "HKG",
  "HONG KONG TRUNG QUOC": "HKG",
  "HK": "HKG",
  "MACAO": "MAC",
  "MACAU": "MAC",
  "TRIEU TIEN": "PRK",
  "CHDCND TRIEU TIEN": "PRK",
  "NORTH KOREA": "PRK",
  "Y": "ITA",
  "ITALIA": "ITA",
  "ITALY": "ITA",
  "IT": "ITA",
  "TAY BAN NHA": "ESP",
  "SPAIN": "ESP",
  "ES": "ESP",
  "BO DAO NHA": "PRT",
  "PORTUGAL": "PRT",
  "HA LAN": "NLD",
  "NETHERLANDS": "NLD",
  "HOLLAND": "NLD",
  "NL": "NLD",
  "BI": "BEL",
  "BELGIUM": "BEL",
  "BE": "BEL",
  "THUY SI": "CHE",
  "THUY SY": "CHE",
  "SWITZERLAND": "CHE",
  "CH": "CHE",
  "THUY DIEN": "SWE",
  "SWEDEN": "SWE",
  "SE": "SWE",
  "NA UY": "NOR",
  "NORWAY": "NOR",
  "NO": "NOR",
  "DAN MACH": "DNK",
  "DENMARK": "DNK",
  "DK": "DNK",
  "PHAN LAN": "FIN",
  "FINLAND": "FIN",
  "FI": "FIN",
  "AO": "AUT",
  "AUSTRIA": "AUT",
  "AT": "AUT",
  "BA LAN": "POL",
  "POLAND": "POL",
  "PL": "POL",
  "SEC": "CZE",
  "CH SEC": "CZE",
  "CZECH": "CZE",
  "CZECH REPUBLIC": "CZE",
  "CZECHIA": "CZE",
  "NEW ZEALAND": "NZL",
  "NIU DI LAN": "NZL",
  "NZ": "NZL",
  "IRELAND": "IRL",
  "AI LEN": "IRL",
  "IE": "IRL",
  "HY LAP": "GRC",
  "GREECE": "GRC",
  "THO NHI KY": "TUR",
  "TURKEY": "TUR",
  "TURKIYE": "TUR",
  "ISRAEL": "ISR",
  "IXRAEN": "ISR",
  "UAE": "ARE",
  "CAC TIEU VUONG QUOC A RAP THONG NHAT": "ARE",
  "UNITED ARAB EMIRATES": "ARE",
  "A RAP XE UT": "SAU",
  "SAUDI ARABIA": "SAU",
  "BRUNEI": "BRN",
  "BRU NAY": "BRN",
  "BRAZIL": "BRA",
  "BRA XIN": "BRA",
  "MEXICO": "MEX",
  "ME HI CO": "MEX",
  "ARGENTINA": "ARG",
  "NAM PHI": "ZAF",
  "SOUTH AFRICA": "ZAF",
  "UKRAINE": "UKR",
  "U CRAI NA": "UKR",
  "BELARUS": "BLR",
  "KAZAKHSTAN": "KAZ",
  "MONG CO": "MNG",
  "MONGOLIA": "MNG",
  "PAKISTAN": "PAK",
  "BANGLADESH": "BGD",
  "SRI LANKA": "LKA",
  "NEPAL": "NPL",
  "HUNGARY": "HUN",
  "HUNG GA RI": "HUN",
  "ROMANIA": "ROU",
  "RU MA NI": "ROU",
  "BULGARIA": "BGR",
  "SLOVAKIA": "SVK",
};

export function resolveKbttNationalityCode(
  raw: string | null | undefined,
  catalog?: readonly KbttNationalityCatalogOption[],
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const bracketMatch = trimmed.match(/\[([A-Za-z0-9_-]{1,32})\]\s*$/);
  if (bracketMatch) {
    const fromBracket = resolveKbttNationalityCode(bracketMatch[1], catalog);
    if (fromBracket) return fromBracket;
  }
  const upper = trimmed.toUpperCase();
  // Distinguish uppercase ISO-2 "MY" (Malaysia) from Vietnamese accented "Mỹ" (USA)
  if (upper === "MY" && !/[ỹýỳỷỵỸÝỲỶỴ]/.test(trimmed)) {
    if (catalog && catalog.length > 0) {
      const mys = catalog.find((item) => item.code.trim().toUpperCase() === "MYS");
      if (mys) return mys.code.trim();
    }
    return "MYS";
  }
  const normalized = normalizeCountryLookupText(trimmed);
  const stripped = normalized
    .replace(/^(CH|CHLB|CHDCND|CHXHCN|CONG HOA|LIEN BANG|VUONG QUOC)\s+/g, "")
    .trim();

  // 1. Prefer exact match from live cached BCA NATIONALITY catalog when provided
  if (catalog && catalog.length > 0) {
    const byCode = catalog.find((item) => item.code.trim().toUpperCase() === upper);
    if (byCode) return byCode.code.trim();

    const byName = catalog.find((item) => {
      const vi = normalizeCountryLookupText(item.nameVi);
      const viStripped = vi
        .replace(/^(CH|CHLB|CHDCND|CHXHCN|CONG HOA|LIEN BANG|VUONG QUOC)\s+/g, "")
        .trim();
      const en = item.nameEn ? normalizeCountryLookupText(item.nameEn) : "";
      return (
        vi === normalized ||
        viStripped === normalized ||
        vi === stripped ||
        viStripped === stripped ||
        (en && (en === normalized || en === stripped))
      );
    });
    if (byName) return byName.code.trim();

    // Map via ISO-2 / common alias to canonical ISO-3, then match against catalog code
    const mappedCode = COMMON_COUNTRY_NAME_TO_CODE[normalized] ?? COMMON_COUNTRY_NAME_TO_CODE[stripped];
    if (mappedCode) {
      const byMapped = catalog.find((item) => item.code.trim().toUpperCase() === mappedCode);
      if (byMapped) return byMapped.code.trim();
      // Special BCA quirk: e.g. Germany is sometimes "D" in BCA API 6 while ISO-3 is "DEU"
      if (mappedCode === "DEU") {
        const germanyBySingle = catalog.find((item) => item.code.trim().toUpperCase() === "D");
        if (germanyBySingle) return germanyBySingle.code.trim();
      }
      return mappedCode;
    }
  }

  // 2. Fallback to ISO/common map BEFORE accepting raw 2-letter aliases (e.g. "US" -> "USA", "KR" -> "KOR")
  if (COMMON_COUNTRY_NAME_TO_CODE[normalized]) return COMMON_COUNTRY_NAME_TO_CODE[normalized];
  if (COMMON_COUNTRY_NAME_TO_CODE[stripped]) return COMMON_COUNTRY_NAME_TO_CODE[stripped];

  // 3. Support raw BCA catalog codes (including 1-char codes like "D" = Đức from BCA API 6)
  if (/^[A-Z0-9_-]{1,32}$/.test(upper)) return upper;
  return null;
}

function sanitizeBcaGuestName(raw: string, citizenshipKind: "VIETNAMESE" | "FOREIGN"): string {
  const collapsed = raw
    .trim()
    .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")
    .replace(/\s+/g, " ");
  if (citizenshipKind === "VIETNAMESE") {
    return collapsed.slice(0, 160);
  }
  return collapsed.slice(0, 160);
}

export function composeKbttDraft(
  citizenshipKind: 'VIETNAMESE' | 'FOREIGN',
  data: Record<string, unknown>,
  occupant: KbttDraftOccupant,
  options?: { nationalityCatalog?: readonly KbttNationalityCatalogOption[] },
): Record<string, unknown> {
    const draft = { ...data };
    if (!draft.hoTen && occupant.fullName) draft.hoTen = occupant.fullName;
    if (typeof draft.hoTen === "string") {
      draft.hoTen = sanitizeBcaGuestName(draft.hoTen, citizenshipKind);
    }
    const stay = "stay" in occupant ? occupant.stay : null;
    const roomNumber = "roomNumber" in occupant ? occupant.roomNumber : stay?.room?.roomNumber;
    const checkedInAt = "checkedInAt" in occupant ? occupant.checkedInAt : stay?.checkedInAt;
    const plannedCheckInAt =
      "plannedCheckInAt" in occupant ? occupant.plannedCheckInAt : stay?.plannedCheckInAt;
    const plannedCheckOutAt =
      "plannedCheckOutAt" in occupant ? occupant.plannedCheckOutAt : stay?.plannedCheckOutAt;
    if (roomNumber) {
      draft.soPhong = roomNumber.trim().slice(0, 32);
    } else if (typeof draft.soPhong === "string") {
      draft.soPhong = draft.soPhong.trim().slice(0, 32);
    }
    if (checkedInAt || plannedCheckInAt) {
      draft.ngayDenCsltStr = formatVietnamDateTime(checkedInAt || plannedCheckInAt!);
    }
    if (plannedCheckOutAt) {
      draft.ngayDiDuKienStr = formatVietnamDateTime(plannedCheckOutAt);
    } else if (
      !draft.ngayDiDuKienStr &&
      typeof draft.ngayDenCsltStr === "string" &&
      isValidCalendarDateTime(draft.ngayDenCsltStr)
    ) {
      // Fallback ngày đi dự kiến = 12:00:00 ngày hôm sau cho khách walk-in chưa có plannedCheckOutAt
      const [y, m, d] = draft.ngayDenCsltStr.slice(0, 10).split("-").map(Number);
      const nextDay = new Date(Date.UTC(y, m - 1, d + 1));
      const nextYmd = `${nextDay.getUTCFullYear()}-${String(nextDay.getUTCMonth() + 1).padStart(2, "0")}-${String(nextDay.getUTCDate()).padStart(2, "0")}`;
      draft.ngayDiDuKienStr = `${nextYmd} 12:00:00`;
    }
    const dates = data[DATE_OVERRIDES];
    if (dates && typeof dates === 'object' && !Array.isArray(dates)) {
      const context = dates as Record<string, unknown>;
      const unchanged = (!Object.hasOwn(context, 'baseArrival') || context.baseArrival === draft.ngayDenCsltStr) &&
        (!Object.hasOwn(context, 'baseDeparture') || context.baseDeparture === draft.ngayDiDuKienStr);
      for (const key of DECLARATION_DATE_FIELDS) {
        const value = (dates as Record<string, unknown>)[key];
        if (unchanged && typeof value === 'string' && isValidCalendarDateTime(value)) draft[key] = value;
      }
    }
    delete draft[DATE_OVERRIDES];
    if (!draft.ngayThangNamSinhStr && occupant.dateOfBirth) {
      const birthDate = occupant.dateOfBirth.trim();
      if (/^\d{4}$/.test(birthDate)) {
        if (citizenshipKind === "FOREIGN" && (!draft.loaiNgayThangNamSinh || draft.loaiNgayThangNamSinh === "Y") &&
            isValidCalendarDate(birthDate + "-01-01")) {
          draft.ngayThangNamSinhStr = birthDate + "-01-01";
          draft.loaiNgayThangNamSinh = "Y";
        }
      } else {
        const isoPrefix = /^(\d{4}-\d{2}-\d{2})T/.exec(birthDate)?.[1] ?? birthDate;
        const normalizedDob = normalizeDateStringToIso(isoPrefix);
        if (normalizedDob && isValidCalendarDate(normalizedDob)) draft.ngayThangNamSinhStr = normalizedDob;
      }
    }
    if (!draft.gioiTinh && occupant.gender) {
      const gender = occupant.gender
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase();
      if (["M", "MALE", "NAM", "MALE [M]"].includes(gender)) draft.gioiTinh = "M";
      if (["F", "FEMALE", "NU", "FEMALE [F]"].includes(gender)) {
        draft.gioiTinh = "F";
      }
    }

    const rawIdentityNumber = occupant.identityNumber?.trim();
    const identityNumber = rawIdentityNumber
      ? rawIdentityNumber.replace(/[\s.-]+/g, "").toUpperCase()
      : undefined;
    if (citizenshipKind === "VIETNAMESE") {
      if (typeof draft.soGiayTo === "string") {
        draft.soGiayTo = draft.soGiayTo.trim().replace(/[\s.-]+/g, "").toUpperCase();
      }
      if (!draft.soGiayTo && identityNumber && /^[A-Za-z0-9]{1,32}$/.test(identityNumber)) {
        draft.soGiayTo = identityNumber;
      }
      if (typeof draft.soGiayTo === "string" && draft.soGiayTo.trim()) {
        const doc = draft.soGiayTo;
        const currentDocType = typeof draft.loaiGiayTo === "number" ? draft.loaiGiayTo : null;
        const incompatibleExisting =
          (currentDocType === 4 && /^\d{12}$/.test(doc)) ||
          ((currentDocType === 1 || currentDocType === 8) && !/^\d{12}$/.test(doc)) ||
          (currentDocType === 2 && !/^(?:\d{9}|\d{12})$/.test(doc));
        if (!currentDocType || incompatibleExisting) {
          if (/^\d{12}$/.test(doc)) draft.loaiGiayTo = 1;
          else if (/^\d{9}$/.test(doc)) draft.loaiGiayTo = 2;
          else if (/^(?=.*[A-Za-z])[A-Za-z0-9]{1,10}$/.test(doc)) {
            draft.loaiGiayTo = 4;
          } else if (/^[A-Za-z0-9]{1,20}$/.test(doc)) {
            draft.loaiGiayTo = 6;
          }
        }
      }
      if (!draft.gioiTinh && typeof draft.soGiayTo === "string" && /^\d{12}$/.test(draft.soGiayTo)) {
        draft.gioiTinh = Number(draft.soGiayTo[3]) % 2 === 0 ? "M" : "F";
      }
      if (typeof draft.soDienThoai === "string") {
        const cleanedPhone = draft.soDienThoai.trim().replace(/[\s.-]+/g, "").slice(0, 40);
        draft.soDienThoai = cleanedPhone || null;
      }
      if (typeof draft.diaChi === "string") {
        draft.diaChi = draft.diaChi.trim().slice(0, 255) || null;
      }
      if (typeof draft.ghiChu === "string") {
        draft.ghiChu = draft.ghiChu.trim().slice(0, 500) || null;
      }
      if (!draft.lyDoCuTru) {
        draft.lyDoCuTru = 1;
      }
      if (draft.lyDoCuTru !== 20 && draft.lyDoChiTiet) {
        delete draft.lyDoChiTiet;
      }
    } else {
      if (typeof draft.soHoChieu === "string") {
        draft.soHoChieu = draft.soHoChieu.trim().replace(/[\s.-]+/g, "").toUpperCase();
      }
      if (!draft.soHoChieu && identityNumber && /^[A-Za-z0-9]{1,32}$/.test(identityNumber)) {
        draft.soHoChieu = identityNumber;
      }
      if (!draft.loaiNgayThangNamSinh && draft.ngayThangNamSinhStr) {
        draft.loaiNgayThangNamSinh = "D";
      }
      if (
        draft.loaiNgayThangNamSinh === "Y" &&
        typeof draft.ngayThangNamSinhStr === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(draft.ngayThangNamSinhStr) &&
        !draft.ngayThangNamSinhStr.endsWith("-01-01")
      ) {
        draft.ngayThangNamSinhStr = `${draft.ngayThangNamSinhStr.slice(0, 4)}-01-01`;
      }
      if (
        (!draft.thoiHanTamTruStr ||
          (typeof draft.thoiHanTamTruStr === "string" && !draft.thoiHanTamTruStr.trim())) &&
        typeof draft.ngayDiDuKienStr === "string" &&
        draft.ngayDiDuKienStr.trim()
      ) {
        draft.thoiHanTamTruStr = draft.ngayDiDuKienStr;
      }
      const rawNat =
        typeof draft.quocTich === "string" && draft.quocTich.trim()
          ? draft.quocTich
          : occupant.nationality;
      if (rawNat) {
        const resolved = resolveKbttNationalityCode(rawNat, options?.nationalityCatalog);
        if (resolved) {
          draft.quocTich = resolved;
        }
      }
    }
    return draft;
}

export const KBTT_SHARED_DRAFT_KEYS = [
  'hoTen', 'gioiTinh', 'ngayThangNamSinhStr', 'loaiNgayThangNamSinh',
  'soGiayTo', 'loaiGiayTo', 'soHoChieu', 'quocTich',
  'soPhong', 'ngayDenCsltStr', 'ngayDiDuKienStr', 'thoiHanTamTruStr',
] as const;

/** Keep provider-specific fields and divergent legacy values; remove only exactly reconstructible copies. */
export function compactKbttDraft(
  kind: 'VIETNAMESE' | 'FOREIGN', data: Record<string, unknown>, occupant: KbttDraftOccupant,
): Record<string, unknown> {
  const compact = { ...data };
  for (const key of KBTT_SHARED_DRAFT_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(compact, key)) continue;
    const candidate = { ...compact };
    delete candidate[key];
    if (JSON.stringify(composeKbttDraft(kind, candidate, occupant)[key]) === JSON.stringify(compact[key])) delete compact[key];
  }
  return compact;
}
