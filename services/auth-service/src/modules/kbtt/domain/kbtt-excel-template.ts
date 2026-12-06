export type BcaProvinceRef = {
  code: string;
  name: string;
  display: string;
};

export type BcaCatalogPair = {
  code: string;
  label: string;
  display: string;
};

export const BCA_VN_SHEET_NAME = "DS_KHACH_VIET_NAM_LUU_TRU";
export const BCA_FOREIGN_LOOKUP_SHEET_NAME = "Lookup";
export const BCA_FOREIGN_SHEET_NAME = "KBTT";

export const BCA_VN_TITLE =
  "DANH SÁCH THÔNG BÁO LƯU TRÚ CHO CÔNG DÂN VIỆT NAM\n(*Lưu ý: Người khai báo chịu trách nhiệm trước pháp luật về các nội dung thông tin cung cấp)";

export const BCA_FOREIGN_TITLE =
  "DANH SÁCH HỒ SƠ KBTT\n(*Lưu ý: Người khai báo chịu trách nhiệm trước pháp luật về các nội dung thông tin cung cấp)";

export const BCA_VN_HEADERS = [
  "STT",
  "HỌ TÊN (*)",
  "NGÀY SINH (*)",
  "GIỚI TÍNH (*)",
  "QUỐC TỊCH (*)",
  "LOẠI GIẤY TỜ (*)",
  "TÊN GIẤY TỜ",
  "SỐ GIẤY TỜ (*)",
  "SỐ ĐIỆN THOẠI",
  "NƠI CƯ TRÚ HIỆN NAY",
  "TỈNH/ THÀNH PHỐ ",
  "PHƯỜNG/ XÃ/ ĐẶC KHU ",
  "ĐỊA CHỈ CHI TIẾT",
  "NGÀY ĐẾN (*)",
  "NGÀY ĐI DỰ KIẾN (*)",
  "SỐ PHÒNG/ KHOA",
  " LÝ DO CƯ TRÚ (*)",
  "NHẬP LÝ DO",
  "GHI CHÚ",
] as const;

export const BCA_VN_INSTRUCTION_ROW = [
  "Mẫu dữ liệu",
  "<Họ và tên gồm chữ cái và ký tự>",
  "<Giá trị: dd/mm/yyyy>",
  "<Giá trị: F - Nữ, M - Nam>",
  "<Chọn Quốc tịch theo  Sheet [DANH_MUC]>",
  "<Chọn Loại Giấy Tờ theo  Sheet [DANH_MUC]>",
  "<Bắt buộc nhập với Giấy tờ khác >",
  "<Bắt buộc nhập: Số giấy tờ>",
  "<Không bắt buộc>",
  "<Chọn Nơi cư trú  Sheet [DANH_MUC]>",
  "<Chọn Tỉnh/Thành phố  Sheet [TINH_THANH]>",
  "<Chọn Phường/Xã/Đặc khu  Sheet [PHUONG_XA]>",
  "<Nhập thông tin địa chỉ chi tiết>",
  "<dd/MM/yyyy>",
  "<dd/MM/yyyy>",
  "< Nhập tên Phòng/Khoa>",
  "<Chọn Lý do cư trú theo  Sheet [DANH_MUC]>",
  "<Bắt buộc nhập với Lý do cư\ntrú là Mục đích khác >",
  "",
] as const;

export const BCA_VN_EXAMPLE_ROW = [
  "[EXAMPLE]",
  "[TEST] NGUYỄN QUANG MINH",
  "10/02/1999",
  "M - Nam",
  "VNM - Viet Nam",
  "1 - Thẻ CCCD",
  "",
  "034099009984",
  "03669541874",
  "1 - Thường trú",
  "101 - TP. Hà Nội",
  "101900565 - Xã Gia Lâm",
  "Ngõ 3/6A",
  "20/03/2026",
  "30/04/2026",
  "205A0",
  "3 - Học tập",
  "",
  "",
] as const;

export const BCA_FOREIGN_SAMPLE_ROW = [
  1,
  "[TEST] SAMPLE",
  "01/01/1990",
  "D - Ngày",
  "F - Nữ",
  "VNM - Viet Nam",
  "[TEST] AVAD123",
  "P134",
  "20/10/2026",
  "22/10/2026",
  "22/10/2026",
  "30/10/2026",
] as const;

export const BCA_FOREIGN_HEADERS = [
  "STT",
  "HỌ TÊN ",
  "NGÀY SINH",
  "NGÀY SINH ĐÚNG ĐẾN",
  "GIỚI TÍNH",
  "MÃ QUỐC TỊCH",
  "SỐ HỘ CHIẾU",
  "SỐ PHÒNG",
  "NGÀY ĐẾN ",
  "THỜI GIAN DỰ KIẾN TẠM TRÚ TẠI CSLT",
  "NGÀY TRẢ PHÒNG",
  "THỜI HẠN ĐƯỢC PHÉP TẠM TRÚ TẠI VIỆT NAM",
] as const;

export const BCA_DOCUMENT_TYPES: BcaCatalogPair[] = [
  { code: "1", label: "Thẻ CCCD", display: "1 - Thẻ CCCD" },
  { code: "2", label: "Thẻ CMND", display: "2 - Thẻ CMND" },
  { code: "3", label: "Giấy phép lái xe", display: "3 - Giấy phép lái xe" },
  { code: "4", label: "Hộ chiếu", display: "4 - Hộ chiếu" },
  { code: "5", label: "Giấy khai sinh", display: "5 - Giấy khai sinh" },
  { code: "6", label: "Thẻ BHYT", display: "6 - Thẻ BHYT" },
  {
    code: "7",
    label: "Thông báo số định danh cá nhân",
    display: "7 - Thông báo số định danh cá nhân",
  },
  { code: "8", label: "Thẻ Căn Cước", display: "8 - Thẻ Căn Cước" },
  { code: "9", label: "Giấy Tờ Khác", display: "9 - Giấy Tờ Khác" },
];

export const BCA_RESIDENCE_TYPES: BcaCatalogPair[] = [
  { code: "1", label: "Thường trú", display: "1 - Thường trú" },
  { code: "2", label: "Tạm trú", display: "2 - Tạm trú" },
  { code: "3", label: "Khác", display: "3 - Khác" },
];

export const BCA_STAY_REASONS: BcaCatalogPair[] = [
  { code: "1", label: "Du lịch", display: "1 - Du lịch" },
  { code: "2", label: "Công tác", display: "2 - Công tác" },
  { code: "3", label: "Học tập", display: "3 - Học tập" },
  { code: "4", label: "Thăm viếng", display: "4 - Thăm viếng" },
  { code: "5", label: "Hội nghị", display: "5 - Hội nghị" },
  { code: "6", label: "Thăm thân", display: "6 - Thăm thân" },
  { code: "7", label: "Từ thiện", display: "7 - Từ thiện" },
  { code: "8", label: "Tổ chức quốc tế", display: "8 - Tổ chức quốc tế" },
  { code: "9", label: "Kết hôn", display: "9 - Kết hôn" },
  { code: "10", label: "Lãnh sự quán", display: "10 - Lãnh sự quán" },
  { code: "11", label: "Viện trợ", display: "11 - Viện trợ" },
  { code: "12", label: "Đại sứ quán", display: "12 - Đại sứ quán" },
  { code: "13", label: "Định cư", display: "13 - Định cư" },
  { code: "14", label: "Tiếp thị", display: "14 - Tiếp thị" },
  { code: "15", label: "Báo chí, phóng viên", display: "15 - Báo chí, phóng viên" },
  { code: "16", label: "Thương mại", display: "16 - Thương mại" },
  { code: "17", label: "Gia hạn thị thực", display: "17 - Gia hạn thị thực" },
  { code: "18", label: "Chữa bệnh", display: "18 - Chữa bệnh" },
  { code: "19", label: "Lao động", display: "19 - Lao động" },
  { code: "20", label: "Mục đích khác", display: "20 - Mục đích khác" },
];

export const BCA_GENDERS: BcaCatalogPair[] = [
  { code: "F", label: "Nữ", display: "F - Nữ" },
  { code: "M", label: "Nam", display: "M - Nam" },
];

export const BCA_DOB_PRECISIONS: BcaCatalogPair[] = [
  { code: "D", label: "Ngày", display: "D - Ngày" },
  { code: "M", label: "Tháng", display: "M - Tháng" },
  { code: "Y", label: "Năm", display: "Y - Năm" },
];

export const BCA_PROVINCES_DEFAULT: BcaProvinceRef[] = [
  { code: "101", name: "TP. Hà Nội", display: "101 - TP. Hà Nội" },
  { code: "103", name: "TP. Hải Phòng", display: "103 - TP. Hải Phòng" },
  { code: "109", name: "Hưng Yên", display: "109 - Hưng Yên" },
  { code: "117", name: "Ninh Bình", display: "117 - Ninh Bình" },
  { code: "203", name: "Cao Bằng", display: "203 - Cao Bằng" },
  { code: "205", name: "Lào Cai", display: "205 - Lào Cai" },
  { code: "209", name: "Lạng Sơn", display: "209 - Lạng Sơn" },
  { code: "211", name: "Tuyên Quang", display: "211 - Tuyên Quang" },
  { code: "215", name: "Thái Nguyên", display: "215 - Thái Nguyên" },
  { code: "217", name: "Phú Thọ", display: "217 - Phú Thọ" },
  { code: "223", name: "Bắc Ninh", display: "223 - Bắc Ninh" },
  { code: "225", name: "Quảng Ninh", display: "225 - Quảng Ninh" },
  { code: "301", name: "Lai Châu", display: "301 - Lai Châu" },
  { code: "302", name: "Điện Biên", display: "302 - Điện Biên" },
  { code: "303", name: "Sơn La", display: "303 - Sơn La" },
  { code: "401", name: "Thanh Hóa", display: "401 - Thanh Hóa" },
  { code: "403", name: "Nghệ An", display: "403 - Nghệ An" },
  { code: "405", name: "Hà Tĩnh", display: "405 - Hà Tĩnh" },
  { code: "409", name: "Quảng Trị", display: "409 - Quảng Trị" },
  { code: "411", name: "TP. Huế", display: "411 - TP. Huế" },
  { code: "501", name: "TP. Đà Nẵng", display: "501 - TP. Đà Nẵng" },
  { code: "505", name: "Quảng Ngãi", display: "505 - Quảng Ngãi" },
  { code: "511", name: "Khánh Hòa", display: "511 - Khánh Hòa" },
  { code: "603", name: "Gia Lai", display: "603 - Gia Lai" },
  { code: "605", name: "Đắk Lắk", display: "605 - Đắk Lắk" },
  { code: "701", name: "TP. Hồ Chí Minh", display: "701 - TP. Hồ Chí Minh" },
  { code: "703", name: "Lâm Đồng", display: "703 - Lâm Đồng" },
  { code: "709", name: "Tây Ninh", display: "709 - Tây Ninh" },
  { code: "713", name: "Đồng Nai", display: "713 - Đồng Nai" },
  { code: "803", name: "Đồng Tháp", display: "803 - Đồng Tháp" },
  { code: "805", name: "An Giang", display: "805 - An Giang" },
  { code: "809", name: "Vĩnh Long", display: "809 - Vĩnh Long" },
  { code: "815", name: "TP. Cần Thơ", display: "815 - TP. Cần Thơ" },
  { code: "823", name: "Cà Mau", display: "823 - Cà Mau" },
];

/**
 * Official BCA Excel nationality list (CODE - English Name) from template DANH_MUC.
 * Note special BCA codes: "D - Germany" (not DEU), "SC- - Scotland", "VNM - Viet Nam".
 */
export const BCA_NATIONALITIES_DEFAULT: BcaCatalogPair[] = [
  ["AFG", "Afghanistan"],
  ["ALB", "Albania"],
  ["DZA", "Algeria"],
  ["AND", "Andorra"],
  ["AGO", "Angola"],
  ["ATG", "Antigua and Barbuda"],
  ["ARG", "Argentina"],
  ["ARM", "Armenia"],
  ["AUS", "Australia"],
  ["AUT", "Austria"],
  ["AZE", "Azerbaijan"],
  ["BHS", "Bahamas"],
  ["BHR", "Bahrain"],
  ["BGD", "Bangladesh"],
  ["BRB", "Barbados"],
  ["BLR", "Belarus"],
  ["BEL", "Belgium"],
  ["BLZ", "Belize"],
  ["BEN", "Benin"],
  ["BMU", "Bermuda"],
  ["BTN", "Bhutan"],
  ["BOL", "Bolivia"],
  ["BIH", "Bosnia and Herzegovina"],
  ["BWA", "Botswana"],
  ["BRA", "Brazil"],
  ["IOT", "British India Ocean Territory"],
  ["BRN", "Bruney"],
  ["BGR", "Bulgaria"],
  ["BFA", "Burkina Faso"],
  ["BDI", "Burundi"],
  ["KHM", "Cambodia"],
  ["CMR", "Cameroon"],
  ["CAN", "Canada"],
  ["CPV", "Cape Verde"],
  ["CAF", "Central African Republic"],
  ["TCD", "Chad"],
  ["CHL", "Chile"],
  ["CHN", "China"],
  ["COL", "Colombia"],
  ["COM", "Comoros"],
  ["COG", "Congo"],
  ["CRI", "Costa Rica"],
  ["CIV", "Cote d' Ivoire"],
  ["HRV", "Croatia"],
  ["CUB", "Cuba"],
  ["CYP", "Cyprus"],
  ["CZE", "Czech Republic"],
  ["COD", "Democratic Republic of the Congo"],
  ["DNK", "Denmark"],
  ["DJI", "Djibouti"],
  ["DMA", "Dominica"],
  ["DOM", "Dominican Republic"],
  ["ECU", "Ecuador"],
  ["EGY", "Egypt"],
  ["SLV", "El Salvado"],
  ["GNQ", "Equatorial Guinea"],
  ["ERI", "Eritrea"],
  ["EST", "Estonia"],
  ["ETH", "Ethiopia"],
  ["FJI", "Fiji"],
  ["FIN", "Finland"],
  ["FRA", "France"],
  ["GAB", "Gabon"],
  ["GMB", "Gambia"],
  ["GEO", "Georgia"],
  ["D", "Germany"],
  ["GHA", "Ghana"],
  ["GIB", "Gibraltar"],
  ["GRC", "Greece"],
  ["GRL", "Greenland"],
  ["GRD", "Grenada"],
  ["GTM", "Guatemala"],
  ["GIN", "Guinea"],
  ["GNB", "Guinea-Bissau"],
  ["GUY", "Guyana"],
  ["HTI", "Haiti"],
  ["VAT", "Holy See (Vatican City State )"],
  ["HND", "Honduras"],
  ["HUN", "Hungary"],
  ["ISL", "Iceland"],
  ["IND", "India"],
  ["IDN", "Indonesia"],
  ["IRN", "Iran Ilasmic Republic of"],
  ["IRQ", "Iraq"],
  ["IRL", "Ireland"],
  ["ISR", "Israel"],
  ["ITA", "Italy"],
  ["JAM", "Jamaica"],
  ["JPN", "Japan"],
  ["JOR", "Jordan"],
  ["KAZ", "Kazakhstan"],
  ["KEN", "Kenya"],
  ["KIR", "Kiribati"],
  ["KOR", "Korea (South)"],
  ["PRK", "Korea Democratic Peoples Republic of"],
  ["RKS", "Kosovo"],
  ["KWT", "Kuwait"],
  ["KGZ", "Kyrgyzstan"],
  ["LAO", "Lao Peoples Democratic Republic"],
  ["LVA", "Latvia"],
  ["LBN", "Lebanon"],
  ["LSO", "Lesotho"],
  ["LBR", "Liberia"],
  ["LBY", "Libyan Arab Jamahiriya"],
  ["LIE", "Liechtenstein"],
  ["LTU", "Lithuania"],
  ["LUX", "Luxembourg"],
  ["MKD", "Macedonia"],
  ["MDG", "Madagascar"],
  ["MWI", "Malawi"],
  ["MYS", "Malaysia"],
  ["MDV", "Maldives"],
  ["MLI", "Mali"],
  ["MLT", "Malta"],
  ["MHL", "Marshall Islands"],
  ["MRT", "Mauritania"],
  ["MUS", "Mauritius"],
  ["MEX", "Mexico"],
  ["FSM", "Micronesia"],
  ["MDA", "Moldova"],
  ["MCO", "Monaco"],
  ["MNG", "Mongolia"],
  ["MNE", "Montenegro"],
  ["MSR", "Montserrat"],
  ["MAR", "Morocco"],
  ["MOZ", "Mozambique"],
  ["MMR", "Myanmar"],
  ["NAM", "Namibia"],
  ["NRU", "Nauru"],
  ["NPL", "Nepal"],
  ["NLD", "Netherland"],
  ["NZL", "New Zealand"],
  ["NIC", "Nicaragua"],
  ["NER", "Niger"],
  ["NGA", "Nigeria"],
  ["NOR", "Norway"],
  ["OMN", "Oman"],
  ["PAK", "Pakistan"],
  ["PLW", "Palau"],
  ["PSE", "Palestine"],
  ["PAN", "Panama"],
  ["PNG", "Papua New Guinea"],
  ["PRY", "Paraguay"],
  ["PER", "Peru"],
  ["PHL", "Philippines"],
  ["POL", "Poland"],
  ["PRT", "Portugal"],
  ["QAT", "Qatar"],
  ["ROU", "Romania"],
  ["RUS", "Russia"],
  ["RWA", "Rwanda"],
  ["KNA", "Saint Kitts and Nevis"],
  ["LCA", "Saint Lucia"],
  ["VCT", "Saint Vincent and the Grenadines"],
  ["SMR", "San Marino"],
  ["STP", "Sao Tome and Principe"],
  ["SAU", "Saudi Arabia"],
  ["SC-", "Scotland"],
  ["SEN", "Senegal"],
  ["SRB", "Serbia"],
  ["SYC", "Seychelles"],
  ["SLE", "Sierra Leone"],
  ["SGP", "Singapore"],
  ["SVK", "Slovakia"],
  ["SVN", "Slovenia"],
  ["SLB", "Solomon Islands"],
  ["SOM", "Somalia"],
  ["ZAF", "South Africa"],
  ["SSD", "South Sudan"],
  ["ESP", "Spain"],
  ["LKA", "Sri Lanka"],
  ["SDN", "Sudan"],
  ["SUR", "Suriname"],
  ["SWZ", "Swaziland"],
  ["SWE", "Sweden"],
  ["CHE", "Switzerland"],
  ["SYR", "Syrian Arab Republic"],
  ["TWN", "Taiwan"],
  ["TJK", "Tajikistan"],
  ["TZA", "Tanzania United Republic of"],
  ["THA", "Thailand"],
  ["TLS", "Timor Leste"],
  ["TGO", "Togo"],
  ["TON", "Tonga"],
  ["TTO", "Trinidad and Tobago"],
  ["TUN", "Tunisia"],
  ["TUR", "Turkey"],
  ["TKM", "Turkmenistan"],
  ["TUV", "Tuvalu"],
  ["UGA", "Uganda"],
  ["UKR", "Ukraine"],
  ["ARE", "United Arab Emirates"],
  ["GBD", "United Kingdom British Territories Citizen"],
  ["GBR", "United Kingdom of Great Britain and Northern Ireland"],
  ["UNO", "United Nations Organization"],
  ["USA", "United States of America"],
  ["URY", "Uruguay"],
  ["UZB", "Uzbekistan"],
  ["VUT", "Vanuatu"],
  ["VEN", "Venezuela"],
  ["VNM", "Viet Nam"],
  ["WSM", "Western Samoa"],
  ["YEM", "Yemen"],
  ["ZMB", "Zambia"],
  ["ZWE", "Zimbabwe"],
].map(([code, label]) => ({
  code,
  label,
  display: `${code} - ${label}`,
}));

const BCA_NATIONALITY_ALIAS_MAP: Record<string, string> = {
  VN: "VNM",
  DEU: "D",
  DE: "D",
  GER: "D",
  UK: "GBR",
  GB: "GBR",
  US: "USA",
  KR: "KOR",
  JP: "JPN",
  CN: "CHN",
  RU: "RUS",
  FR: "FRA",
  AU: "AUS",
  SG: "SGP",
  TH: "THA",
  MY: "MYS",
  ID: "IDN",
  PH: "PHL",
  IN: "IND",
  KH: "KHM",
  LA: "LAO",
  MM: "MMR",
  TW: "TWN",
  HKG: "CHN",
  MAC: "CHN",
  IT: "ITA",
  ES: "ESP",
  NL: "NLD",
  BE: "BEL",
  CH: "CHE",
  SE: "SWE",
  NO: "NOR",
  DK: "DNK",
  FI: "FIN",
  PL: "POL",
  CZ: "CZE",
  AT: "AUT",
  NZ: "NZL",
  CA: "CAN",
};

const NATIONALITY_BY_CODE = new Map(
  BCA_NATIONALITIES_DEFAULT.map((item) => [item.code.toUpperCase(), item]),
);

const DOCUMENT_TYPE_BY_CODE = new Map(
  BCA_DOCUMENT_TYPES.map((item) => [item.code, item]),
);

const RESIDENCE_TYPE_BY_CODE = new Map(
  BCA_RESIDENCE_TYPES.map((item) => [item.code, item]),
);

const STAY_REASON_BY_CODE = new Map(
  BCA_STAY_REASONS.map((item) => [item.code, item]),
);

const PROVINCE_BY_CODE = new Map(
  BCA_PROVINCES_DEFAULT.map((item) => [item.code, item]),
);

export function formatIsoYmdToBcaExcelDate(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd.trim());
  if (!match) return "";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatBcaGenderDisplay(gender: "M" | "F"): string {
  return gender === "M" ? "M - Nam" : "F - Nữ";
}

export function formatBcaDobPrecisionDisplay(kind: "D" | "M" | "Y"): string {
  if (kind === "Y") return "Y - Năm";
  if (kind === "M") return "M - Tháng";
  return "D - Ngày";
}

export function formatBcaDocumentTypeDisplay(code: number): string | null {
  return DOCUMENT_TYPE_BY_CODE.get(String(code))?.display ?? null;
}

export function formatBcaResidenceTypeDisplay(
  code: number | null | undefined,
): string {
  if (code == null) return "";
  return RESIDENCE_TYPE_BY_CODE.get(String(code))?.display ?? "";
}

export function formatBcaStayReasonDisplay(code: number): string | null {
  return STAY_REASON_BY_CODE.get(String(code))?.display ?? null;
}

export function resolveBcaNationalityDisplay(
  rawCode: string,
  catalogMap?: Map<string, string>,
): { code: string; display: string } | null {
  const upper = rawCode.trim().toUpperCase();
  if (!upper) return null;
  const canonical = BCA_NATIONALITY_ALIAS_MAP[upper] ?? upper;
  const fromDefault = NATIONALITY_BY_CODE.get(canonical);
  if (fromDefault) {
    return { code: fromDefault.code, display: fromDefault.display };
  }
  const fromCatalog = catalogMap?.get(canonical) ?? catalogMap?.get(upper);
  if (fromCatalog) {
    return { code: canonical, display: `${canonical} - ${fromCatalog}` };
  }
  return null;
}

export function resolveBcaProvinceDisplay(
  maTT: string | null | undefined,
  catalogMap?: Map<string, string>,
): string {
  const code = maTT?.trim();
  if (!code) return "";
  const fromCatalog = catalogMap?.get(code);
  if (fromCatalog) return `${code} - ${fromCatalog}`;
  return PROVINCE_BY_CODE.get(code)?.display ?? "";
}

export function resolveBcaWardDisplay(
  maPX: string | null | undefined,
  catalogMap?: Map<string, string>,
): string {
  const code = maPX?.trim();
  if (!code) return "";
  const fromCatalog = catalogMap?.get(code);
  if (fromCatalog) return `${code} - ${fromCatalog}`;
  return "";
}

export function diffCalendarDays(laterYmd: string, earlierYmd: string): number {
  const [y1, m1, d1] = laterYmd.split("-").map(Number);
  const [y2, m2, d2] = earlierYmd.split("-").map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utc1 - utc2) / 86_400_000);
}

export function addCalendarDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}
