/**
 * Quy chuẩn kiểm tra số CCCD 12 số (Số định danh cá nhân) theo Đề án 06 / Nghị định 137/2015/NĐ-CP
 * và Thông tư 07/2016/TT-BCA:
 * - 3 số đầu: Mã tỉnh/TP trực thuộc trung ương (001–096) hoặc mã quốc gia nơi đăng ký khai sinh.
 * - Số thứ 4: Mã thế kỷ sinh & giới tính (0-1: TK20, 2-3: TK21, 4-5: TK22, 6-7: TK23, 8-9: TK24; chẵn=Nam, lẻ=Nữ).
 * - 2 số tiếp theo (vị trí 5-6): 2 chữ số cuối của năm sinh dương lịch.
 * - 6 số cuối (vị trí 7-12): Khoảng số ngẫu nhiên (000001–999999, không thể là 000000).
 */

export const CCCD_PROVINCE_NAMES: Record<string, string> = {
  "001": "Thành phố Hà Nội",
  "002": "Tỉnh Hà Giang",
  "004": "Tỉnh Cao Bằng",
  "006": "Tỉnh Bắc Kạn",
  "008": "Tỉnh Tuyên Quang",
  "010": "Tỉnh Lào Cai",
  "011": "Tỉnh Điện Biên",
  "012": "Tỉnh Lai Châu",
  "014": "Tỉnh Sơn La",
  "015": "Tỉnh Yên Bái",
  "017": "Tỉnh Hòa Bình",
  "019": "Tỉnh Thái Nguyên",
  "020": "Tỉnh Lạng Sơn",
  "022": "Tỉnh Quảng Ninh",
  "024": "Tỉnh Bắc Giang",
  "025": "Tỉnh Phú Thọ",
  "026": "Tỉnh Vĩnh Phúc",
  "027": "Tỉnh Bắc Ninh",
  "030": "Tỉnh Hải Dương",
  "031": "Thành phố Hải Phòng",
  "033": "Tỉnh Hưng Yên",
  "034": "Tỉnh Thái Bình",
  "035": "Tỉnh Hà Nam",
  "036": "Tỉnh Nam Định",
  "037": "Tỉnh Ninh Bình",
  "038": "Tỉnh Thanh Hóa",
  "040": "Tỉnh Nghệ An",
  "042": "Tỉnh Hà Tĩnh",
  "044": "Tỉnh Quảng Bình",
  "045": "Tỉnh Quảng Trị",
  "046": "Tỉnh Thừa Thiên Huế",
  "048": "Thành phố Đà Nẵng",
  "049": "Tỉnh Quảng Nam",
  "051": "Tỉnh Quảng Ngãi",
  "052": "Tỉnh Bình Định",
  "054": "Tỉnh Phú Yên",
  "056": "Tỉnh Khánh Hòa",
  "058": "Tỉnh Ninh Thuận",
  "060": "Tỉnh Bình Thuận",
  "062": "Tỉnh Kon Tum",
  "064": "Tỉnh Gia Lai",
  "066": "Tỉnh Đắk Lắk",
  "067": "Tỉnh Đắk Nông",
  "068": "Tỉnh Lâm Đồng",
  "070": "Tỉnh Bình Phước",
  "072": "Tỉnh Tây Ninh",
  "074": "Tỉnh Bình Dương",
  "075": "Tỉnh Đồng Nai",
  "077": "Tỉnh Bà Rịa - Vũng Tàu",
  "079": "Thành phố Hồ Chí Minh",
  "080": "Tỉnh Long An",
  "082": "Tỉnh Tiền Giang",
  "083": "Tỉnh Bến Tre",
  "084": "Tỉnh Trà Vinh",
  "086": "Tỉnh Vĩnh Long",
  "087": "Tỉnh Đồng Tháp",
  "089": "Tỉnh An Giang",
  "091": "Tỉnh Kiên Giang",
  "092": "Thành phố Cần Thơ",
  "093": "Tỉnh Hậu Giang",
  "094": "Tỉnh Sóc Trăng",
  "095": "Tỉnh Bạc Liêu",
  "096": "Tỉnh Cà Mau",
};

/**
 * Mã quốc gia 3 chữ số (>= 100, theo ISO 3166-1 numeric / Phụ lục II Thông tư 07/2016/TT-BCA)
 * cho công dân Việt Nam đăng ký khai sinh ở nước ngoài.
 */
export const CCCD_COUNTRY_CODES = new Set<string>([
  "100", "104", "108", "112", "116", "120", "124", "132", "136", "140",
  "144", "148", "152", "156", "158", "170", "174", "178", "180", "184",
  "188", "191", "192", "196", "203", "204", "208", "212", "214", "218",
  "222", "226", "231", "232", "233", "234", "238", "242", "246", "250",
  "254", "258", "262", "266", "268", "270", "275", "276", "288", "292",
  "296", "300", "304", "308", "312", "316", "320", "324", "328", "332",
  "336", "340", "344", "348", "352", "356", "360", "364", "368", "372",
  "376", "380", "384", "388", "392", "398", "400", "404", "408", "410",
  "414", "417", "418", "422", "426", "428", "430", "434", "438", "440",
  "442", "446", "450", "454", "458", "462", "466", "470", "474", "478",
  "480", "484", "492", "496", "498", "499", "500", "504", "508", "512",
  "516", "520", "524", "528", "531", "533", "540", "548", "554", "558",
  "562", "566", "570", "578", "580", "583", "584", "585", "586", "591",
  "598", "600", "604", "608", "616", "620", "624", "626", "630", "634",
  "642", "643", "646", "659", "662", "670", "674", "678", "682", "686",
  "688", "690", "694", "702", "703", "705", "706", "710", "716", "724",
  "728", "729", "740", "748", "752", "756", "760", "762", "764", "768",
  "776", "780", "784", "788", "792", "795", "798", "800", "804", "807",
  "818", "826", "834", "840", "854", "858", "860", "862", "882", "887",
  "894",
]);

export type CccdValidationResult =
  | {
      valid: true;
      originCode: string;
      provinceName: string | null;
      isCountryCode: boolean;
      gender: "M" | "F";
      birthYear: number;
    }
  | {
      valid: false;
      reason: string;
    };

function extractBirthYear(dateOfBirth?: string | null): number | null {
  if (!dateOfBirth) return null;
  const trimmed = dateOfBirth.trim();
  const iso = /^(\d{4})-\d{2}-\d{2}$/.exec(trimmed);
  if (iso) return Number(iso[1]);
  const dmy = /^\d{1,2}[/-]\d{1,2}[/-](\d{4})$/.exec(trimmed);
  if (dmy) return Number(dmy[1]);
  return null;
}

function normalizeGenderFlag(gender?: string | null): "M" | "F" | null {
  if (!gender) return null;
  const normalized = gender
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  if (normalized === "M" || normalized === "NAM" || normalized === "MALE") return "M";
  if (normalized === "F" || normalized === "NU" || normalized === "FEMALE") return "F";
  return null;
}

/**
 * Kiểm tra số CCCD 12 số theo cấu trúc chuẩn của Bộ Công an.
 */
export function validateCccdNumber(
  rawCccd: string | null | undefined,
  options?: {
    dateOfBirth?: string | null;
    gender?: string | null;
    currentYear?: number;
  },
): CccdValidationResult {
  const cccd = (rawCccd ?? "").trim();
  if (!/^\d{12}$/.test(cccd)) {
    return {
      valid: false,
      reason: "Số CCCD phải gồm đúng 12 chữ số theo chuẩn Bộ Công an.",
    };
  }

  const originCode = cccd.slice(0, 3);
  const provinceName = CCCD_PROVINCE_NAMES[originCode] ?? null;
  const isCountryCode = !provinceName && CCCD_COUNTRY_CODES.has(originCode);

  if (!provinceName && !isCountryCode) {
    return {
      valid: false,
      reason: `3 số đầu (${originCode}) không phải mã tỉnh/thành phố (001–096) hoặc mã quốc gia hợp lệ.`,
    };
  }

  const centuryGenderDigit = Number(cccd[3]);
  const gender: "M" | "F" = centuryGenderDigit % 2 === 0 ? "M" : "F";
  const centuryBase = 1900 + Math.floor(centuryGenderDigit / 2) * 100;
  const yy = Number(cccd.slice(4, 6));
  const birthYear = centuryBase + yy;
  const currentYear = options?.currentYear ?? new Date().getFullYear();

  if (birthYear > currentYear) {
    return {
      valid: false,
      reason: `Mã thế kỷ/năm sinh trên CCCD (${cccd.slice(3, 6)} → năm ${birthYear}) không hợp lệ.`,
    };
  }

  const randomSuffix = cccd.slice(6, 12);
  if (randomSuffix === "000000") {
    return {
      valid: false,
      reason: "6 số cuối của CCCD không được là 000000.",
    };
  }

  const expectedYear = extractBirthYear(options?.dateOfBirth);
  if (expectedYear !== null && expectedYear !== birthYear) {
    return {
      valid: false,
      reason: `Mã thế kỷ/năm sinh trên CCCD (${birthYear}) không khớp với ngày sinh (${expectedYear}).`,
    };
  }

  const expectedGender = normalizeGenderFlag(options?.gender);
  if (expectedGender !== null && expectedGender !== gender) {
    return {
      valid: false,
      reason: `Mã giới tính trên CCCD (số thứ 4 là ${centuryGenderDigit}) không khớp với giới tính đã chọn.`,
    };
  }

  return {
    valid: true,
    originCode,
    provinceName,
    isCountryCode,
    gender,
    birthYear,
  };
}

/**
 * Xác định xem một lượt quét/nhập giấy tờ có cần kiểm tra theo chuẩn CCCD 12 số hay không.
 * Hộ chiếu/visa nước ngoài không áp dụng chuẩn CCCD Việt Nam.
 */
export function shouldValidateAsCccd(
  identityNumber: string | null | undefined,
  nationality?: string | null,
  documentKind?: "passport" | "visa",
): boolean {
  const value = (identityNumber ?? "").trim();
  if (!value) return false;
  if (documentKind === "visa" || documentKind === "passport") return false;
  const nat = (nationality ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "D")
    .trim()
    .toUpperCase();
  const isVietnamese =
    !nat ||
    nat === "VNM" ||
    nat === "VN" ||
    nat === "VIET NAM" ||
    nat === "VIETNAM" ||
    nat === "VIETNAMESE" ||
    nat === "CHXHCN VIET NAM" ||
    nat === "CONG HOA XA HOI CHU NGHIA VIET NAM";
  if (!isVietnamese) return false;
  // Hộ chiếu Việt Nam có chữ cái đầu (ví dụ C1234567, P01234567, E01234567) không phải CCCD 12 số
  if (/^[A-Za-z]/.test(value)) return false;
  // CMND 9 số cũ không phải CCCD 12 số (trừ khi nhập sai định dạng khác)
  if (/^\d{9}$/.test(value)) return false;
  return true;
}

function normalizeProvinceText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toUpperCase();
}

function stripProvincePrefix(normalized: string): string {
  return normalized
    .replace(/^(THANH PHO|TINH|TP)\s+/g, "")
    .trim();
}

/**
 * Từ 3 số đầu của CCCD, tự động tìm mã Tỉnh/Thành phố tương ứng trong danh mục BCA (`maTT`).
 */
export function inferProvinceCodeFromCccd(
  cccd: string | null | undefined,
  provinces: readonly { code: string; nameVi: string; nameEn?: string | null }[],
): string | undefined {
  const trimmed = (cccd ?? "").trim();
  if (!/^\d{3,12}$/.test(trimmed) || provinces.length === 0) return undefined;
  const prefix3 = trimmed.slice(0, 3);
  const provinceName = CCCD_PROVINCE_NAMES[prefix3];
  if (!provinceName) return undefined;

  const targetFull = normalizeProvinceText(provinceName);
  const targetShort = stripProvincePrefix(targetFull);

  // 1. Khớp tên chuẩn (ưu tiên khớp tên để tránh lệch mã 2 số / 3 số của cổng BCA)
  const byName = provinces.filter((item) => {
    const itemFull = normalizeProvinceText(item.nameVi);
    const itemShort = stripProvincePrefix(itemFull);
    return (
      itemFull === targetFull ||
      itemShort === targetShort ||
      (targetShort.length >= 4 && itemShort.includes(targetShort))
    );
  });
  if (byName.length === 1) return byName[0].code;

  // 2. Fallback khớp mã 3 số hoặc 2 số (ví dụ "001" hoặc "01")
  const prefix2 = prefix3.startsWith("0") ? prefix3.slice(1) : prefix3;
  const byCode = provinces.find(
    (item) => item.code.trim() === prefix3 || item.code.trim() === prefix2,
  );
  return byCode?.code;
}

/**
 * Kiểm tra họ tên công dân Việt Nam: bắt buộc có ít nhất 2 từ (Họ + Tên),
 * chỉ gồm chữ cái Unicode và khoảng trắng.
 */
export function validateVietnameseFullName(rawName: string | null | undefined): {
  valid: boolean;
  reason?: string;
} {
  const name = (rawName ?? "").trim().replace(/\s+/g, " ");
  if (!name) {
    return { valid: false, reason: "Họ và tên là bắt buộc." };
  }
  if (name.length > 120) {
    return { valid: false, reason: "Họ và tên tối đa 120 ký tự." };
  }
  if (!/^[\p{L}\s]+$/u.test(name)) {
    return {
      valid: false,
      reason: "Họ và tên chỉ được chứa chữ cái và khoảng trắng.",
    };
  }
  const words = name.split(" ").filter(Boolean);
  if (words.length < 2) {
    return {
      valid: false,
      reason:
        "Họ và tên người Việt Nam phải có đầy đủ họ và tên (ít nhất 2 từ, không được chỉ có một tên).",
    };
  }
  return { valid: true };
}

/**
 * Kiểm tra số CCCD vừa quét trước khi insert vào form.
 * Nếu là CCCD Việt Nam nhưng sai quy chuẩn 12 số:
 * - Không insert số CCCD (`identityNumberToInsert = undefined`)
 * - Trả về `cccdError` để báo ô đỏ trên giao diện, vẫn cho phép insert các trường khác.
 */
export function resolveScannedIdentityForInsert(capture: {
  guestIdentityNumber?: string | null;
  guestDateOfBirth?: string | null;
  guestGender?: string | null;
  guestNationality?: string | null;
  documentKind?: "passport" | "visa";
}): {
  identityNumberToInsert: string | undefined;
  cccdError: string | undefined;
} {
  const id = (capture.guestIdentityNumber ?? "").trim();
  if (!id) {
    return { identityNumberToInsert: undefined, cccdError: undefined };
  }
  if (
    shouldValidateAsCccd(
      id,
      capture.guestNationality,
      capture.documentKind,
    )
  ) {
    const result = validateCccdNumber(id, {
      dateOfBirth: capture.guestDateOfBirth,
      gender: capture.guestGender,
    });
    if (!result.valid) {
      return {
        identityNumberToInsert: undefined,
        cccdError: result.reason,
      };
    }
  }
  return { identityNumberToInsert: id, cccdError: undefined };
}
