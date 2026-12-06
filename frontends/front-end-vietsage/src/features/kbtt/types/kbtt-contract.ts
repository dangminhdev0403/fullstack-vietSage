import { z } from "zod";

export const kbttCredentialsSchema = z
  .object({
    username: z
      .string()
      .trim()
      .transform((value) => value.replace(/\s+/g, ""))
      .pipe(z.string().min(1).max(120)),
    password: z.string().min(1).max(256),
  })
  .strict();

export const kbttProviderProfileSchema = z.object({
  state: z.enum(["NOT_LOADED", "READY", "FAILED"]),
  accommodation: z.object({
    name: z.string().nullable(),
    address: z.string().nullable(),
    representative: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    managingUnit: z.string().nullable(),
  }).nullable(),
  fetchedAt: z.string().nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type KbttProviderProfile = z.infer<typeof kbttProviderProfileSchema>;

export const kbttConnectionSchema = z.object({
  configured: z.boolean(),
  status: z.enum(["CONNECTED", "AUTH_FAILED", "DISCONNECTED"]),
  username: z.string().nullable().default(null),
  maskedUsername: z.string().nullable(),
  csltId: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
  lastConnectedAt: z.string().nullable(),
  lastErrorCode: z.string().nullable(),
  lastErrorMessage: z.string().nullable(),
  cooldownUntil: z.string().nullable().optional(),
  nextCatchUpAt: z.string().nullable().optional(),
  providerProfile: kbttProviderProfileSchema.default({
    state: "NOT_LOADED", accommodation: null, fetchedAt: null, error: null,
  }),
});

export type KbttCredentials = z.infer<typeof kbttCredentialsSchema>;
export type KbttConnection = z.infer<typeof kbttConnectionSchema>;

export const kbttCatalogKindSchema = z.enum([
  "NATIONALITY",
  "PROVINCE",
  "WARD",
  "STAY_REASON",
  "DOCUMENT_TYPE",
  "RESIDENCE_PLACE",
]);
export type KbttCatalogKind = z.infer<typeof kbttCatalogKindSchema>;

export const kbttCatalogItemSchema = z.object({
  id: z.string(),
  kind: kbttCatalogKindSchema,
  code: z.string(),
  parentCode: z.string().nullable(),
  nameVi: z.string(),
  nameEn: z.string().nullable(),
  isActive: z.boolean(),
  fetchedAt: z.string(),
});
export const kbttCatalogListSchema = z.array(kbttCatalogItemSchema);
export type KbttCatalogItem = z.infer<typeof kbttCatalogItemSchema>;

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

export const kbttDerivedStatusSchema = z.enum([
  "MISSING_PROFILE",
  ...kbttDeclarationStatusSchema.options,
]);
export type KbttDerivedStatus = z.infer<typeof kbttDerivedStatusSchema>;

export const kbttPaginationQuerySchema = z.object({
  stayIds: z.string().trim().max(2579).refine((value) => {
    const ids = value.split(",");
    return ids.length <= 20 && ids.every((id) => id.length > 0 && id.length <= 128);
  }, "Phạm vi lượt lưu trú không hợp lệ.").optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  q: z.string().trim().max(200).optional(),
  status: z.enum(["UNSENT", "SUBMITTED", "LOCAL_ERROR", "REJECTED", "UNKNOWN", "CANCELLED"]).optional(),
  nationality: z.enum(["VNM", "FOREIGN"]).optional(),
  checkInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  skipMissingIdentity: z.preprocess((v) => v === true || v === "true" || v === "1", z.boolean()).optional(),
});
export type KbttPaginationQuery = z.infer<typeof kbttPaginationQuerySchema>;

export const kbttDeclarationEligibilityStateSchema = z.enum([
  "ELIGIBLE_SAME_DAY",
  "NEEDS_CORRECTION",
  "PRIOR_DAY_MANUAL",
  "OUT_OF_DATE_WINDOW",
  "RECONCILIATION_REQUIRED",
  "SUBMITTED",
]);
export type KbttDeclarationEligibilityState = z.infer<
  typeof kbttDeclarationEligibilityStateSchema
>;

export const kbttDeclarationSummarySchema = z.object({
  id: z.string(),
  revision: z.number(),
  status: kbttDeclarationStatusSchema,
  declarationKind: citizenshipKindSchema,
  providerCode: z.string().nullable(),
  providerMessage: z.string().nullable(),
  submittedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  nextCatchUpAt: z.string().nullable().optional(),
  eligibilityState: kbttDeclarationEligibilityStateSchema.nullable().optional(),
});
export type KbttDeclarationSummary = z.infer<
  typeof kbttDeclarationSummarySchema
>;

export const kbttDeclarationListItemSchema = z.object({
  occupantId: z.string(),
  stayId: z.string(),
  hotelId: z.string(),
  roomId: z.string().nullable(),
  roomNumber: z.string().nullable(),
  isPrimary: z.boolean(),
  fullName: z.string(),
  phone: z.string().nullable(),
  identityNumber: z.string().nullable(),
  dateOfBirth: z.string().nullable(),
  gender: z.string().nullable(),
  nationality: z.string().nullable(),
  documentType: z.number().nullable().optional(),
  residencePlace: z.string().nullable(),
  citizenshipKind: citizenshipKindSchema.nullable(),
  derivedStatus: kbttDerivedStatusSchema,
  stayStatus: z.string(),
  reservationCode: z.string().nullable(),
  checkedInAt: z.string().nullable(),
  plannedCheckInAt: z.string(),
  plannedCheckOutAt: z.string(),
  declaration: kbttDeclarationSummarySchema.nullable(),
});
export type KbttDeclarationListItem = z.infer<
  typeof kbttDeclarationListItemSchema
>;
export const kbttDeclarationListSchema = z.array(kbttDeclarationListItemSchema);

const KBTT_LOCAL_FAILURE_CODES = new Set(["LOCAL_VALIDATION","LOCAL_STATE_CHANGED","CONNECTION_SCOPE_CHANGED","DELIVERY_BUSY","RECONCILIATION_REQUIRED","LOCAL_PREPARATION","LOCAL_STAY_ENDED","DELIVERY_PAUSED","KBTT_NOT_CONFIGURED","KBTT_AUTH_FAILED","KBTT_PROVIDER_UNAVAILABLE","KBTT_TEMP_DISCONNECTED","KBTT_RETRY_PENDING","KBTT_SESSION_ENDED","PRIOR_DAY_MANUAL_REQUIRED","OUT_OF_DATE_WINDOW","KBTT_FACILITY_CONFLICT"]);

export function getKbttDeclarationDisplayStatus(
  row: Pick<KbttDeclarationListItem, "declaration" | "derivedStatus">,
): NonNullable<KbttPaginationQuery["status"]> {
  const declaration = row.declaration;
  const status = declaration?.status ?? row.derivedStatus;
  if (status === "READY" && declaration?.providerCode === "LOCAL_QUEUED") return "LOCAL_ERROR";
  if (status === "FAILED") return KBTT_LOCAL_FAILURE_CODES.has(declaration?.providerCode ?? "") ? "LOCAL_ERROR" : "REJECTED";
  if (status === "SUBMITTED" || status === "UNKNOWN" || status === "CANCELLED") return status;
  return "UNSENT";
}

export const kbttDeliverySchema = z.object({
  mode: z.literal("BACKGROUND"),
  state: z.enum(["RUNNING", "PAUSED", "NOT_CONFIGURED"]),
  lifecycleEnabled: z.boolean(),
  pendingCount: z.number().int().nonnegative(),
  reviewCount: z.number().int().nonnegative(),
  lastSucceededAt: z.string().nullable(),
  nextScheduledSlotAt: z.string().nullable().optional(),
  nextCatchUpAt: z.string().nullable().optional(),
  recentIssues: z.array(z.object({
    id: z.string(),
    kind: z.enum(["INITIAL", "EXTEND", "CHECKOUT", "RECOVER"]),
    status: z.enum(["FAILED", "REJECTED", "UNKNOWN", "BLOCKED"]),
    roomNumber: z.string(),
    fullName: z.string(),
    message: z.string().nullable(),
    updatedAt: z.string(),
  })).max(20),
});
export type KbttDelivery = z.infer<typeof kbttDeliverySchema>;

export const kbttOccupantDetailSchema = z.object({
  id: z.string(),
  stayId: z.string(),
  hotelId: z.string(),
  fullName: z.string(),
  phone: z.string().nullable(),
  identityNumber: z.string().nullable(),
  dateOfBirth: z.string().nullable(),
  gender: z.string().nullable(),
  nationality: z.string().nullable(),
  residencePlace: z.string().nullable(),
  isPrimary: z.boolean(),
  citizenshipKind: citizenshipKindSchema.nullable(),
});
export type KbttOccupantDetail = z.infer<typeof kbttOccupantDetailSchema>;

export const kbttDeclarationRecordSchema = z.object({
  id: z.string(),
  hotelId: z.string(),
  stayId: z.string(),
  occupantId: z.string(),
  declarationKind: citizenshipKindSchema,
  revision: z.number(),
  status: kbttDeclarationStatusSchema,
  draftPayload: z.record(z.string(), z.unknown()).nullable(),
  providerCode: z.string().nullable(),
  providerMessage: z.string().nullable(),
  submittedAt: z.string().nullable(),
  version: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KbttDeclarationRecord = z.infer<typeof kbttDeclarationRecordSchema>;

export const kbttOccupantDeclarationDetailSchema = z.object({
  occupant: kbttOccupantDetailSchema,
  declaration: kbttDeclarationRecordSchema.nullable(),
  derivedStatus: kbttDerivedStatusSchema,
});
export type KbttOccupantDeclarationDetail = z.infer<
  typeof kbttOccupantDeclarationDetailSchema
>;

export const KBTT_FORBIDDEN_KEYS = [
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
] as const;

export const kbttVietnameseDraftDataSchema = z
  .object({
    hoTen: z.string().trim().min(1).max(160).optional(),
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
      .regex(
        /^[A-Za-z0-9]+$/,
        "Số giấy tờ không được chứa khoảng trắng hoặc ký tự đặc biệt",
      )
      .max(32)
      .optional(),
  })
  .strict();
export type KbttVietnameseDraftData = z.infer<
  typeof kbttVietnameseDraftDataSchema
>;

export const kbttForeignDraftDataSchema = z
  .object({
    hoTen: z.string().trim().min(1).max(160).optional(),
    quocTich: z.string().trim().min(1).max(32).optional(),
    soHoChieu: z
      .string()
      .trim()
      .regex(
        /^[A-Za-z0-9]+$/,
        "Số hộ chiếu không được chứa khoảng trắng hoặc ký tự đặc biệt",
      )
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
export type KbttForeignDraftData = z.infer<typeof kbttForeignDraftDataSchema>;

export const saveKbttDraftPayloadSchema = z
  .object({
    citizenshipKind: citizenshipKindSchema,
    data: z.record(z.string(), z.unknown()),
    allowSubmittedEdit: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    for (const key of Object.keys(val.data)) {
      if ((KBTT_FORBIDDEN_KEYS as readonly string[]).includes(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Trường dữ liệu không hợp lệ: ${key}`,
          path: ["data", key],
        });
      }
    }
    if (val.citizenshipKind === "VIETNAMESE") {
      const parsed = kbttVietnameseDraftDataSchema.safeParse(val.data);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ["data", ...issue.path],
          });
        }
      }
    } else {
      const parsed = kbttForeignDraftDataSchema.safeParse(val.data);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ["data", ...issue.path],
          });
        }
      }
    }
  });
export type SaveKbttDraftPayload = z.infer<typeof saveKbttDraftPayloadSchema>;

const KBTT_DATE_FIELDS = ["ngayThangNamSinhStr"] as const;
const KBTT_DATE_TIME_FIELDS = [
  "ngayDenCsltStr",
  "ngayDiDuKienStr",
  "thoiHanTamTruStr",
] as const;

export function formatKbttDraftForDisplay(
  data: Record<string, unknown>,
  options?: { dateOnly?: boolean },
): Record<string, unknown> {
  const formatted = { ...data };
  for (const field of KBTT_DATE_FIELDS) {
    const match =
      typeof formatted[field] === "string"
        ? formatted[field].match(/^(\d{4})-(\d{2})-(\d{2})$/)
        : null;
    if (match) formatted[field] = `${match[3]}/${match[2]}/${match[1]}`;
  }
  for (const field of KBTT_DATE_TIME_FIELDS) {
    const match =
      typeof formatted[field] === "string"
        ? formatted[field].match(
            /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}:\d{2})$/,
          )
        : null;
    if (match) {
      formatted[field] = options?.dateOnly
        ? `${match[3]}/${match[2]}/${match[1]}`
        : `${match[4]} ${match[3]}/${match[2]}/${match[1]}`;
    }
  }
  return formatted;
}

function normalizeFlexibleDisplayDateToIso(raw: string, allowYearOnly = false): string | null {
  const s = raw.trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  if (allowYearOnly) {
    const yearOnly = /^(\d{4})$/.exec(s);
    if (yearOnly) {
      return `${yearOnly[1]}-01-01`;
    }
  }
  return null;
}

function normalizeFlexibleDisplayDateTimeToIso(
  raw: string,
  defaultTime = "00:00:00",
): string | null {
  const s = raw.trim().replace(/\s+/g, " ");
  if (!s) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (iso) {
    const [, y, m, d, hh, mm, ss = "00"] = iso;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")} ${hh.padStart(2, "0")}:${mm}:${ss}`;
  }
  const hmsDmy = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (hmsDmy) {
    const [, hh, mm, ss = "00", d, m, y] = hmsDmy;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")} ${hh.padStart(2, "0")}:${mm}:${ss}`;
  }
  const dmyHms = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (dmyHms) {
    const [, d, m, y, hh, mm, ss = "00"] = dmyHms;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")} ${hh.padStart(2, "0")}:${mm}:${ss}`;
  }
  const dateOnly = normalizeFlexibleDisplayDateToIso(s);
  if (dateOnly) {
    return `${dateOnly} ${defaultTime}`;
  }
  return null;
}

export function formatKbttDraftForProvider(
  data: Record<string, unknown>,
  citizenshipKind?: CitizenshipKind,
): Record<string, unknown> {
  const formatted = { ...data };
  const oppositeFields = citizenshipKind === "FOREIGN"
    ? ["soGiayTo", "loaiGiayTo", "lyDoCuTru", "lyDoChiTiet", "soDienThoai", "diaChi", "maTT", "maPX", "noiCuTru", "ghiChu"]
    : citizenshipKind === "VIETNAMESE"
      ? ["quocTich", "soHoChieu", "loaiNgayThangNamSinh", "thoiHanTamTruStr"]
      : [];
  for (const field of oppositeFields) delete formatted[field];

  if (typeof formatted.hoTen === "string") {
    formatted.hoTen = formatted.hoTen
      .trim()
      .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")
      .replace(/\s+/g, " ")
      .slice(0, 160)
      .toLocaleUpperCase("vi");
  }
  if (typeof formatted.soGiayTo === "string") {
    formatted.soGiayTo = formatted.soGiayTo.trim().replace(/[\s.-]+/g, "").toUpperCase();
  }
  if (typeof formatted.soHoChieu === "string") {
    formatted.soHoChieu = formatted.soHoChieu.trim().replace(/[\s.-]+/g, "").toUpperCase();
  }
  if (typeof formatted.soPhong === "string") {
    formatted.soPhong = formatted.soPhong.trim().slice(0, 32);
  }
  if (typeof formatted.diaChi === "string") {
    formatted.diaChi = formatted.diaChi.trim().slice(0, 255) || null;
  }
  if (typeof formatted.soDienThoai === "string") {
    const cleanedPhone = formatted.soDienThoai.trim().replace(/[\s.-]+/g, "");
    formatted.soDienThoai = cleanedPhone || null;
  }
  if (citizenshipKind === "VIETNAMESE" && Number(formatted.lyDoCuTru) !== 20 && formatted.lyDoChiTiet) {
    formatted.lyDoChiTiet = null;
  }

  for (const field of KBTT_DATE_FIELDS) {
    if (typeof formatted[field] === "string") {
      const iso = normalizeFlexibleDisplayDateToIso(
        formatted[field],
        citizenshipKind === "FOREIGN" && field === "ngayThangNamSinhStr",
      );
      if (iso) {
        formatted[field] =
          citizenshipKind === "FOREIGN" && formatted.loaiNgayThangNamSinh === "Y"
            ? `${iso.slice(0, 4)}-01-01`
            : iso;
      }
    }
  }
  for (const field of KBTT_DATE_TIME_FIELDS) {
    if (typeof formatted[field] === "string") {
      const defaultTime = field === "ngayDenCsltStr" ? "00:00:00" : "23:59:59";
      const iso = normalizeFlexibleDisplayDateTimeToIso(formatted[field], defaultTime);
      if (iso) formatted[field] = iso;
    }
  }
  if (
    citizenshipKind === "FOREIGN" &&
    (!formatted.thoiHanTamTruStr ||
      (typeof formatted.thoiHanTamTruStr === "string" && !formatted.thoiHanTamTruStr.trim())) &&
    typeof formatted.ngayDiDuKienStr === "string" &&
    formatted.ngayDiDuKienStr.trim()
  ) {
    formatted.thoiHanTamTruStr = formatted.ngayDiDuKienStr;
  }
  return formatted;
}

export type KbttFieldErrorDetail = {
  field?: string;
  message: string;
  guidance?: string;
  example?: string;
};

const KBTT_FIELD_EXAMPLES: Record<string, { guidance: string; example: string }> = {
  hoTen: {
    guidance: "Nhập đầy đủ họ và tên (người Việt Nam bắt buộc có ít nhất 2 từ, không chứa số hoặc ký tự đặc biệt).",
    example: "VD: NGUYỄN VĂN AN hoặc HAO JIAZHONG",
  },
  gioiTinh: {
    guidance: "Chọn giới tính Nam hoặc Nữ khớp với giấy tờ tùy thân.",
    example: "VD: Nam / Nữ",
  },
  ngayThangNamSinhStr: {
    guidance: "Nhập đúng ngày/tháng/năm sinh hợp lệ trên giấy tờ.",
    example: "VD: 15/01/1990",
  },
  loaiGiayTo: {
    guidance: "Chọn đúng loại giấy tờ (Thẻ CCCD 12 số, CMND 9/12 số, Hộ chiếu...).",
    example: "VD: Thẻ CCCD",
  },
  soGiayTo: {
    guidance: "Số CCCD phải đủ 12 chữ số hợp lệ (3 số đầu mã tỉnh + số thứ 4 giới tính/thế kỷ + 2 số năm sinh + 6 số cuối), không khoảng trắng.",
    example: "VD: 034205005951",
  },
  soHoChieu: {
    guidance: "Nhập số hộ chiếu chỉ gồm chữ cái và chữ số, không khoảng trắng hoặc ký tự đặc biệt.",
    example: "VD: EG3688804",
  },
  quocTich: {
    guidance: "Chọn đúng quốc tịch từ danh mục Bộ Công an.",
    example: "VD: Trung Quốc / Hoa Kỳ / Hàn Quốc",
  },
  soPhong: {
    guidance: "Nhập số phòng lưu trú thực tế (bắt buộc với khách sạn/nhà trọ).",
    example: "VD: 204",
  },
  ngayDenCsltStr: {
    guidance: "Ngày giờ đến chỉ được là hôm nay hoặc hôm qua và không sau ngày đi dự kiến.",
    example: "VD: 14:00:00 05/12/2026",
  },
  ngayDiDuKienStr: {
    guidance: "Ngày giờ đi dự kiến phải từ ngày hôm qua trở đi và từ thời điểm nhận phòng trở đi.",
    example: "VD: 12:00:00 06/12/2026",
  },
  thoiHanTamTruStr: {
    guidance: "Thời hạn tạm trú phải từ hôm nay trở đi và không được trước thời điểm nhận phòng.",
    example: "VD: 12:00:00 06/12/2026",
  },
  lyDoCuTru: {
    guidance: "Chọn lý do cư trú trong danh mục (mặc định Du lịch).",
    example: "VD: Du lịch",
  },
  lyDoChiTiet: {
    guidance: "Nhập lý do chi tiết khi chọn Lý do cư trú là Khác (mã 20).",
    example: "VD: Công tác ngắn ngày",
  },
};

function detectFieldFromKbttError(segment: string): string | undefined {
  const lower = segment.toLocaleLowerCase("vi");
  if (/thời hạn tạm trú|thoihantamtru/.test(lower)) return "thoiHanTamTruStr";
  if (/ngày đi dự kiến|check-out dự kiến|ngaydidukien/.test(lower)) return "ngayDiDuKienStr";
  if (/ngày đến|check-in|ngaydencslt/.test(lower)) return "ngayDenCsltStr";
  if (/ngày sinh|ngaythangnamsinh/.test(lower)) return "ngayThangNamSinhStr";
  if (/họ và tên|họ tên|hoten/.test(lower)) return "hoTen";
  if (/số hộ chiếu|sohochieu/.test(lower)) return "soHoChieu";
  if (/số giấy tờ|cccd|căn cước|cmnd|sogiayto/.test(lower)) return "soGiayTo";
  if (/loại giấy tờ|loaigiayto/.test(lower)) return "loaiGiayTo";
  if (/quốc tịch|quoctich/.test(lower)) return "quocTich";
  if (/giới tính|gioitinh/.test(lower)) return "gioiTinh";
  if (/số phòng|sophong/.test(lower)) return "soPhong";
  if (/lý do chi tiết|lydochitiet/.test(lower)) return "lyDoChiTiet";
  if (/lý do cư trú|lydocutru/.test(lower)) return "lyDoCuTru";
  return undefined;
}

function cleanKbttErrorText(segment: string): string {
  return segment
    .replace(/^Bản (?:khai báo|ghi)\s*\d+\s*:\s*/i, "")
    .replace(/\s*\(YYYY-MM-DD(?:\s+HH:mm:ss)?\)/gi, "")
    .replace(/^(Thời hạn tạm trú|Ngày check-in|Ngày check-out dự kiến|Ngày sinh|Họ và tên|Số giấy tờ):\s*\1\b/i, "$1")
    .trim();
}

export function parseKbttErrorDetails(rawMessage: string | null | undefined): {
  items: KbttFieldErrorDetail[];
  fieldErrors: Record<string, KbttFieldErrorDetail>;
} {
  if (!rawMessage || !rawMessage.trim()) {
    return { items: [], fieldErrors: {} };
  }
  const rawSegments = rawMessage
    .split(/[;\n]+/)
    .map((s) => cleanKbttErrorText(s))
    .filter(Boolean);

  const items: KbttFieldErrorDetail[] = [];
  const fieldErrors: Record<string, KbttFieldErrorDetail> = {};
  const seenFields = new Set<string>();
  const seenMessages = new Set<string>();

  for (const segment of rawSegments) {
    const field = detectFieldFromKbttError(segment);
    if (field && seenFields.has(field)) continue;
    const dedupKey = segment.toLocaleLowerCase("vi");
    if (seenMessages.has(dedupKey)) continue;
    seenMessages.add(dedupKey);
    if (field) seenFields.add(field);

    let guidance = field ? KBTT_FIELD_EXAMPLES[field]?.guidance : undefined;
    const example = field ? KBTT_FIELD_EXAMPLES[field]?.example : undefined;

    // Gợi ý chuyên biệt theo bảng lỗi nghiệp vụ BCA v1.5 (mục 5.6, 6.6, 14.6, 15.6)
    const lower = segment.toLocaleLowerCase("vi");
    if (/chưa checkout|đang tạm trú tại cslt/.test(lower)) {
      guidance = "Khách đang được ghi nhận tạm trú trên cổng BCA và chưa trả phòng. Hãy thực hiện Trả phòng (TS) hoặc đối soát lại trên BCA trước khi gửi mới.";
    } else if (/trùng thời gian tại cslt/.test(lower)) {
      guidance = "Đã có bản khai báo trùng khoảng thời gian cho cùng giấy tờ này trên BCA. Kiểm tra và đối soát lại lịch sử khai báo.";
    } else if (/vượt quá 30 ngày/.test(lower)) {
      guidance = "Cổng BCA chỉ cho phép gia hạn tối đa 30 ngày kể từ ngày đến. Hãy điều chỉnh lại ngày đi dự kiến.";
    }

    const detail: KbttFieldErrorDetail = {
      field,
      message: segment,
      guidance,
      example,
    };
    items.push(detail);
    if (field) fieldErrors[field] = detail;
  }

  return { items, fieldErrors };
}

export type KbttTabKey =
  "vietnamese" | "foreign" | "needs_completion" | "submitted_or_error";

export function canSelectKbttDeclaration(
  row: Pick<KbttDeclarationListItem, "derivedStatus"> &
    Partial<Pick<KbttDeclarationListItem, "declaration">>,
): boolean {
  return ["MISSING_PROFILE", "DRAFT", "READY", "FAILED"].includes(row.derivedStatus);
}

export function getKbttSubmissionIssue(
  declaration: Pick<KbttDeclarationSummary, "status" | "providerMessage">,
): string | null {
  if (declaration.status === "SUBMITTED") return null;
  if (declaration.providerMessage) return sanitizeErrorMessage(declaration.providerMessage);
  if (declaration.status === "UNKNOWN") return null;
  if (declaration.status === "FAILED") return "Chưa gửi được hồ sơ BCA. Vui lòng kiểm tra lý do trong hồ sơ.";
  if (declaration.status === "CANCELLED") return "Hồ sơ đã hủy, chưa gửi BCA.";
  return "Chưa thể bắt đầu gửi BCA. Vui lòng làm mới để kiểm tra.";
}

export function getKbttListState(
  rows: readonly Pick<KbttDeclarationListItem, "derivedStatus">[],
  queryStatus: "pending" | "error" | "success",
) {
  if (queryStatus === "pending") return "loading";
  if (queryStatus === "error") return "error";
  if (rows.length === 0) return "empty";
  return rows.every((row) => row.derivedStatus === "SUBMITTED")
    ? "submitted"
    : "pending";
}

export function getRowPartitionTab(
  row: Pick<KbttDeclarationListItem, "derivedStatus" | "citizenshipKind">,
): KbttTabKey {
  if (row.derivedStatus === "SUBMITTED") {
    return "submitted_or_error";
  }
  if (row.derivedStatus === "MISSING_PROFILE" || !row.citizenshipKind) {
    return "needs_completion";
  }
  if (row.citizenshipKind === "FOREIGN") {
    return "foreign";
  }
  return "vietnamese";
}

const errorMessages: Record<string, string> = {
  INTERNAL_SERVER_ERROR: "Không thể tải dữ liệu từ máy chủ. Vui lòng thử lại.",
  KBTT_NOT_CONFIGURED: "Chưa cấu hình tài khoản khai báo tạm trú.",
  KBTT_AUTH_FAILED:
    "Tài khoản hoặc mật khẩu không đúng. Vui lòng đăng nhập lại.",
  KBTT_MISSING_AUTHORITY: "Tài khoản chưa được cấp quyền khai báo tạm trú.",
  KBTT_PROVIDER_UNAVAILABLE:
    "Không thể kết nối hệ thống Bộ Công an. Vui lòng thử lại.",
  KBTT_PROVIDER_INVALID_RESPONSE:
    "Không thể kiểm tra kết nối. Vui lòng liên hệ hỗ trợ.",
  KBTT_CREDENTIAL_DECRYPT_FAILED:
    "Không thể kiểm tra kết nối. Vui lòng liên hệ hỗ trợ.",
  KBTT_UNAVAILABLE: "Không thể kết nối dịch vụ KBTT. Vui lòng thử lại sau.",
  KBTT_PAYLOAD_INVALID: "Dữ liệu khai báo không hợp lệ hoặc thiếu thông tin bắt buộc.",
  KBTT_ALREADY_SUBMITTED: "Hồ sơ của khách này đã được gửi lên Bộ Công an.",
  KBTT_DECLARATION_LOCKED: "Hồ sơ đang gửi, cần đối soát hoặc đã hủy; không thể sửa hay gửi lại lúc này.",
  KBTT_ACTIVE_IDENTITY_CONFLICT: "Số giấy tờ này đang có hồ sơ lưu trú khác tại khách sạn.",
  KBTT_RATE_LIMITED: "Yêu cầu gửi quá nhanh. Vui lòng chờ giây lát rồi thử lại.",
  BUSINESS_REJECTION: "Cổng dịch vụ công Bộ Công an từ chối tiếp nhận hồ sơ.",
  VALIDATION_ERROR: "Thông tin khai báo chưa hợp lệ.",
  BAD_REQUEST: "Dữ liệu khai báo không hợp lệ.",
};

export function kbttErrorMessage(codeOrMessage: string | null): string {
  if (!codeOrMessage) {
    return "Không thể xử lý yêu cầu khai báo. Vui lòng thử lại hoặc liên hệ hỗ trợ.";
  }
  const trimmed = codeOrMessage.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("token") ||
    lower.includes("password") ||
    lower.includes("secret") ||
    lower.includes("bearer")
  ) {
    return "Không thể xử lý yêu cầu khai báo. Vui lòng thử lại hoặc liên hệ hỗ trợ.";
  }
  if (Object.hasOwn(errorMessages, trimmed)) {
    return errorMessages[trimmed];
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      const detail = sanitizeProviderDetail(parsed);
      if (detail) return detail;
    } catch {
      // ignore json parse error
    }
  }
  // Fallback to generic message only if it looks like an unmapped raw error code (e.g. KBTT_XXX, HTTP_500)
  if (/^[A-Z0-9_]{3,}$/.test(trimmed)) {
    return "Không thể xử lý yêu cầu khai báo. Vui lòng thử lại hoặc liên hệ hỗ trợ.";
  }
  return trimmed;
}

export function kbttErrorCode(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  for (const candidate of [record.code, record.message, record.error]) {
    if (
      typeof candidate === "string" &&
      Object.hasOwn(errorMessages, candidate)
    )
      return candidate;
  }
  for (const candidate of [record.data, record.error]) {
    if (!candidate || typeof candidate !== "object") continue;
    const detail = candidate as Record<string, unknown>;
    for (const code of [detail.code, detail.message]) {
      if (typeof code === "string" && Object.hasOwn(errorMessages, code))
        return code;
    }
  }
  return null;
}

export function sanitizeErrorMessage(
  codeOrMessage: string | null | undefined,
): string {
  if (!codeOrMessage) return kbttErrorMessage(null);
  const lower = codeOrMessage.toLowerCase();
  if (
    lower.includes("token") ||
    lower.includes("password") ||
    lower.includes("secret") ||
    lower.includes("bearer")
  ) {
    return kbttErrorMessage(null);
  }
  return kbttErrorMessage(codeOrMessage);
}

const GENERIC_HTTP_STATUS_TITLES = new Set([
  "BAD_REQUEST",
  "Bad Request",
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "Unauthorized",
  "FORBIDDEN",
  "Forbidden",
  "NOT_FOUND",
  "Not Found",
  "CONFLICT",
  "Conflict",
  "INTERNAL_SERVER_ERROR",
  "Internal Server Error",
  "BUSINESS_REJECTION",
  "REQUEST_FAILED",
  "Request failed",
  "OK",
]);

function isNonDescriptiveErrorText(text: string): boolean {
  return /^\d+$/.test(text) || GENERIC_HTTP_STATUS_TITLES.has(text);
}

export function sanitizeProviderDetail(value: unknown): string | null {
  if (value === null || value === undefined) return null;

  if (Array.isArray(value)) {
    const details = value
      .map((item) => sanitizeProviderDetail(item))
      .filter((item): item is string => item !== null && !isNonDescriptiveErrorText(item));
    if (details.length > 0) {
      return details.join("; ");
    }
    return null;
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    let fallbackNonDescriptive: string | null = null;
    for (const candidate of [
      record.detail,
      record.data,
      record.errors,
      record.issues,
      record.message,
      record.msg,
      record.error,
      record.description,
    ]) {
      const detail = sanitizeProviderDetail(candidate);
      if (detail) {
        if (!isNonDescriptiveErrorText(detail)) {
          return detail;
        }
        if (!fallbackNonDescriptive) {
          fallbackNonDescriptive = detail;
        }
      }
    }
    return fallbackNonDescriptive;
  }

  if (typeof value !== "string") return null;
  const text = value.trim().slice(0, 5000);
  if (!text) return null;

  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text);
      const detail = sanitizeProviderDetail(parsed);
      if (detail) return detail;
    } catch {
      // not valid json
    }
  }

  const lower = text.toLowerCase();
  if (lower.includes("bearer ") || lower.includes("password=")) {
    return null;
  }
  return text;
}

export const KBTT_FIXED_SCHEDULE_SLOTS = ["12:00", "21:00"] as const;
export const KBTT_SCHEDULE_TIMEZONE = "Asia/Ho_Chi_Minh" as const;

export const kbttAutoSubmitEnabledSchema = z.object({
  autoSubmitEnabled: z.boolean(),
}).strict();
export type KbttAutoSubmitEnabled = z.infer<typeof kbttAutoSubmitEnabledSchema>;

export const kbttAutoSubmitConfigSchema = z.object({
  autoSubmitEnabled: z.boolean(),
  autoSubmitTime: z
    .null({
      message:
        "Khung giờ gửi tự động cố định lúc 12:00 và 21:00 (Asia/Ho_Chi_Minh), không hỗ trợ tự chọn giờ.",
    })
    .optional(),
}).strict();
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
  trigger: z.string().nullable().optional(),
});
export type KbttAutoSubmitRunSummary = z.infer<typeof kbttAutoSubmitRunSummarySchema>;

export const kbttAutoSubmitStateSchema = z.object({
  autoSubmitEnabled: z.boolean(),
  autoSubmitTime: z.string().nullable().optional(),
  scheduleSlots: z.array(z.string()).default(["12:00", "21:00"]),
  timezone: z.string().default("Asia/Ho_Chi_Minh"),
  nextScheduledSlotAt: z.string().nullable().optional(),
  nextCatchUpAt: z.string().nullable().optional(),
  lastAutoSubmittedAt: z.string().nullable().optional(),
  activeRun: kbttAutoSubmitRunSummarySchema.nullable().optional(),
  pendingSchedule: kbttAutoSubmitRunSummarySchema.nullable().optional(),
  recentRuns: z.array(kbttAutoSubmitRunSummarySchema).default([]),
});
export type KbttAutoSubmitState = z.infer<typeof kbttAutoSubmitStateSchema>;

export function computeNextVietnamDailySlot(now: Date = new Date()): {
  slot: "12:00" | "21:00";
  scheduledAt: string;
  dateStr: string;
  isTomorrow: boolean;
} {
  const vnOffsetMs = 7 * 3600_000;
  const vnDate = new Date(now.getTime() + vnOffsetMs);
  const year = vnDate.getUTCFullYear();
  const month = vnDate.getUTCMonth();
  const day = vnDate.getUTCDate();

  const slot12Today = new Date(Date.UTC(year, month, day, 12, 0, 0, 0) - vnOffsetMs);
  const slot21Today = new Date(Date.UTC(year, month, day, 21, 0, 0, 0) - vnOffsetMs);
  const slot12Tomorrow = new Date(Date.UTC(year, month, day + 1, 12, 0, 0, 0) - vnOffsetMs);

  const formatYmd = (instant: Date) => {
    const d = new Date(instant.getTime() + vnOffsetMs);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  };

  if (now.getTime() < slot12Today.getTime()) {
    return {
      slot: "12:00",
      scheduledAt: slot12Today.toISOString(),
      dateStr: formatYmd(slot12Today),
      isTomorrow: false,
    };
  }
  if (now.getTime() < slot21Today.getTime()) {
    return {
      slot: "21:00",
      scheduledAt: slot21Today.toISOString(),
      dateStr: formatYmd(slot21Today),
      isTomorrow: false,
    };
  }
  return {
    slot: "12:00",
    scheduledAt: slot12Tomorrow.toISOString(),
    dateStr: formatYmd(slot12Tomorrow),
    isTomorrow: true,
  };
}

export function computeNextVietnamTenMinuteCatchUp(now: Date = new Date()): {
  scheduledAt: string;
  timeStr: string;
  dateStr: string;
  isTomorrow: boolean;
} {
  const vnOffsetMs = 7 * 3600_000;
  const vnNow = new Date(now.getTime() + vnOffsetMs);
  const year = vnNow.getUTCFullYear();
  const month = vnNow.getUTCMonth();
  const day = vnNow.getUTCDate();
  const hour = vnNow.getUTCHours();
  const minute = vnNow.getUTCMinutes();

  const deltaMinutes = 10 - (minute % 10);
  const currentMinuteFloorUtc = Date.UTC(year, month, day, hour, minute, 0, 0) - vnOffsetMs;
  const boundary = new Date(currentMinuteFloorUtc + deltaMinutes * 60_000);
  const vnBoundary = new Date(boundary.getTime() + vnOffsetMs);

  const isTomorrow =
    vnBoundary.getUTCFullYear() !== year ||
    vnBoundary.getUTCMonth() !== month ||
    vnBoundary.getUTCDate() !== day;

  const hh = String(vnBoundary.getUTCHours()).padStart(2, "0");
  const mm = String(vnBoundary.getUTCMinutes()).padStart(2, "0");
  const dateStr = `${vnBoundary.getUTCFullYear()}-${String(vnBoundary.getUTCMonth() + 1).padStart(2, "0")}-${String(vnBoundary.getUTCDate()).padStart(2, "0")}`;

  return {
    scheduledAt: boundary.toISOString(),
    timeStr: `${hh}:${mm}`,
    dateStr,
    isTomorrow,
  };
}

export function isArrivalDayWithinBcaWindow(
  arrivalDateStr: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const ymd = getVietnamCalendarDate(arrivalDateStr);
  if (!ymd) return false;
  const todayStr = getVietnamCalendarDate(now);
  const yesterdayStr = getVietnamCalendarDate(new Date(now.getTime() - 24 * 3600_000));
  return ymd === todayStr || ymd === yesterdayStr;
}

export function getVietnamCalendarDate(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    const match = /^(\d{4}-\d{2}-\d{2})(?:[ T]|$)/.exec(trimmed);
    if (match && !trimmed.endsWith("Z") && !/[+-]\d{2}:?\d{2}$/.test(trimmed)) {
      return match[1];
    }
  }
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const vn = new Date(parsed.getTime() + 7 * 3600_000);
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, "0")}-${String(vn.getUTCDate()).padStart(2, "0")}`;
}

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
export type KbttDevOccupantUpdateItem = z.infer<
  typeof kbttDevOccupantUpdateItemSchema
>;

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

export const kbttMovementKindSchema = z.enum(["ARRIVAL", "DEPARTURE"]);
export type KbttMovementKind = z.infer<typeof kbttMovementKindSchema>;

export const kbttDailyMovementsQuerySchema = z.object({
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Định dạng ngày phải là YYYY-MM-DD"),
  kind: kbttMovementKindSchema,
  q: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type KbttDailyMovementsQuery = z.infer<
  typeof kbttDailyMovementsQuerySchema
>;

export const kbttDailyMovementItemSchema = z.object({
  kind: kbttMovementKindSchema,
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
export type KbttDailyMovementItem = z.infer<
  typeof kbttDailyMovementItemSchema
>;

export const kbttDailyMovementsResponseSchema = z.object({
  items: z.array(kbttDailyMovementItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  limit: z.number().int().min(1),
  totalPages: z.number().int().nonnegative(),
});
export type KbttDailyMovementsResponse = z.infer<
  typeof kbttDailyMovementsResponseSchema
>;

export function getVietnamTodayDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}




export const kbttReconciliationSourceSchema = z.object({
  state: z.enum(["PENDING", "COMPLETE", "FAILED", "NOT_CONNECTED", "NEEDS_LOGIN", "INCOMPLETE"]),
  checkedAt: z.string().nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export const kbttReconciliationRowSchema = z.object({
  id: z.string(), source: z.enum(["VIETSAGE", "BCA_ONLY"]),
  kind: citizenshipKindSchema.nullable(), occupantId: z.string().nullable(), stayId: z.string().nullable(), roomId: z.string().nullable(),
  roomNumber: z.string().nullable(), groupCode: z.string().nullable(), fullName: z.string(),
  identityNumber: z.string().nullable(), documentType: z.number().nullable(), nationality: z.string().nullable(),
  checkedInAt: z.string().nullable(), plannedCheckOutAt: z.string().nullable(), checkedOutAt: z.string().nullable().optional(),
  status: z.enum(["MATCHED", "NOT_FOUND", "REVIEW"]).nullable(), reason: z.string().nullable(), bcaRecordId: z.string().nullable(),
  declarationStatus: z.string().nullable(), providerMessage: z.string().nullable(), canRetry: z.boolean(),
  draftPayload: z.record(z.string(), z.unknown()).nullable().optional(),
}).superRefine((row, ctx) => {
  if (row.source === "BCA_ONLY" && (row.occupantId !== null || row.canRetry)) ctx.addIssue({ code: "custom", message: "BCA-only records must remain read-only" });
  if (row.canRetry && !(row.source === "VIETSAGE" && row.occupantId && row.status === "NOT_FOUND" && (row.declarationStatus === null || ["DRAFT", "READY", "FAILED"].includes(row.declarationStatus)))) ctx.addIssue({ code: "custom", message: "Unsafe reconciliation retry state" });
});
export const kbttReconciliationSchema = z.object({
  items: z.array(kbttReconciliationRowSchema), checkedAt: z.string().nullable(),
  range: z.object({ dateFrom: z.string(), dateTo: z.string() }),
  sources: z.object({ VIETNAMESE: kbttReconciliationSourceSchema, FOREIGN: kbttReconciliationSourceSchema }),
});
export type KbttReconciliationRow = z.infer<typeof kbttReconciliationRowSchema>;
export type KbttReconciliation = z.infer<typeof kbttReconciliationSchema>;
export function canRetryReconciledGuest(row: KbttReconciliationRow): boolean {
  return row.source === "VIETSAGE" && row.occupantId !== null && row.status === "NOT_FOUND" && (row.declarationStatus === null || ["DRAFT", "READY", "FAILED"].includes(row.declarationStatus)) && row.canRetry;
}

export const kbttExcelExportQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z
    .enum(["UNSENT", "SUBMITTED", "LOCAL_ERROR", "REJECTED", "UNKNOWN", "CANCELLED"])
    .optional(),
  nationality: z.enum(["VNM", "FOREIGN"]).optional(),
  checkInDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  includeSubmitted: z.boolean().optional(),
  rebaseOutOfWindowToToday: z.boolean().optional(),
});
export type KbttExcelExportQuery = z.infer<typeof kbttExcelExportQuerySchema>;

export const kbttExcelPreviewValidItemSchema = z.object({
  occupantId: z.string(),
  stayId: z.string(),
  roomNumber: z.string(),
  fullName: z.string(),
  citizenshipKind: citizenshipKindSchema,
  identityNumber: z.string(),
  nationalityDisplay: z.string(),
  arrivalDate: z.string(),
  departureDate: z.string(),
  residenceLimitDate: z.string().nullable(),
  rebasedToToday: z.boolean(),
  originalArrivalDate: z.string().nullable(),
  originalDepartureDate: z.string().nullable(),
});
export type KbttExcelPreviewValidItem = z.infer<typeof kbttExcelPreviewValidItemSchema>;

export const kbttExcelPreviewInvalidItemSchema = z.object({
  occupantId: z.string(),
  stayId: z.string(),
  roomNumber: z.string(),
  fullName: z.string(),
  citizenshipKind: citizenshipKindSchema,
  identityNumber: z.string().nullable(),
  arrivalDate: z.string().nullable(),
  outOfWindow: z.boolean(),
  reasons: z.array(z.string()),
});
export type KbttExcelPreviewInvalidItem = z.infer<typeof kbttExcelPreviewInvalidItemSchema>;

export const kbttExcelExportPreviewSchema = z.object({
  generatedAt: z.string(),
  todayYmd: z.string(),
  yesterdayYmd: z.string(),
  includeSubmitted: z.boolean(),
  rebaseOutOfWindowToToday: z.boolean(),
  summary: z.object({
    totalScanned: z.number().int().nonnegative(),
    skippedSubmittedCount: z.number().int().nonnegative(),
    vietnameseValidCount: z.number().int().nonnegative(),
    foreignValidCount: z.number().int().nonnegative(),
    invalidCount: z.number().int().nonnegative(),
    rebasedCount: z.number().int().nonnegative(),
    outOfWindowBlockedCount: z.number().int().nonnegative(),
  }),
  vietnameseValid: z.array(kbttExcelPreviewValidItemSchema),
  foreignValid: z.array(kbttExcelPreviewValidItemSchema),
  invalidItems: z.array(kbttExcelPreviewInvalidItemSchema),
});
export type KbttExcelExportPreview = z.infer<typeof kbttExcelExportPreviewSchema>;
