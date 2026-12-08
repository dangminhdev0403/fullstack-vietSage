import { z } from "zod";

export const DOCUMENT_KIND_VALUES = ["cccd", "cmnd", "passport", "visa", "other"] as const;
export type MobileIntakeDocumentKind = (typeof DOCUMENT_KIND_VALUES)[number];

const optionalTrimmedString = (maxLength: number) =>
  z.preprocess((value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }
    return value;
  }, z.string().max(maxLength).optional());

const optionalDocumentKindSchema = z.preprocess((value) => {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "string") return value;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if ((DOCUMENT_KIND_VALUES as readonly string[]).includes(normalized)) {
    return normalized;
  }
  if (normalized.length > 64) {
    return normalized;
  }
  if (
    normalized.includes("passport") ||
    normalized.includes("ho chieu") ||
    normalized.includes("hộ chiếu") ||
    normalized === "hc"
  ) {
    return "passport";
  }
  if (
    normalized.includes("cccd") ||
    normalized.includes("can cuoc") ||
    normalized.includes("căn cước") ||
    normalized === "id_card"
  ) {
    return "cccd";
  }
  if (
    normalized.includes("cmnd") ||
    normalized.includes("chung minh") ||
    normalized.includes("chứng minh")
  ) {
    return "cmnd";
  }
  if (
    normalized.includes("visa") ||
    normalized.includes("thi thuc") ||
    normalized.includes("thị thực")
  ) {
    return "visa";
  }
  return "other";
}, z.enum(DOCUMENT_KIND_VALUES).optional());

export const hotelIdParamSchema = z
  .string()
  .trim()
  .min(1, "Mã khách sạn không được để trống")
  .max(128);

export const mobileIntakeScopeSchema = z.enum(["SELF", "HOTEL_DESK"]);
export type MobileIntakeScope = z.infer<typeof mobileIntakeScopeSchema>;

export const mobileIntakeGuestInputSchema = z.object({
  displayName: optionalTrimmedString(200),
  identityNumber: optionalTrimmedString(128),
  dateOfBirth: optionalTrimmedString(64),
  gender: optionalTrimmedString(64),
  nationality: optionalTrimmedString(120),
  residencePlace: optionalTrimmedString(512),
  identityIssueDate: optionalTrimmedString(64),
  identityExpiryDate: optionalTrimmedString(64),
  race: optionalTrimmedString(120),
  documentKind: optionalDocumentKindSchema,
});

export type MobileIntakeGuestInput = z.infer<typeof mobileIntakeGuestInputSchema>;

export const mobileIntakePushItemSchema = z.object({
  rawQr: optionalTrimmedString(4096),
  guest: z.preprocess(
    (value) => (value === null ? undefined : value),
    mobileIntakeGuestInputSchema.optional(),
  ),
});

export type MobileIntakePushItemInput = z.infer<typeof mobileIntakePushItemSchema>;

export const mobileIntakePushBodySchema = z.object({
  transferId: optionalTrimmedString(128),
  scope: z.preprocess(
    (value) => (value === null || value === undefined || value === "" ? undefined : value),
    mobileIntakeScopeSchema.optional().default("SELF"),
  ),
  deviceName: optionalTrimmedString(120),
  capturedAt: optionalTrimmedString(64),
  rawQr: optionalTrimmedString(4096),
  guest: z.preprocess(
    (value) => (value === null ? undefined : value),
    mobileIntakeGuestInputSchema.optional(),
  ),
  items: z.preprocess(
    (value) => (value === null ? undefined : value),
    z.array(mobileIntakePushItemSchema).max(20, "Tối đa 20 giấy tờ mỗi lần gửi").optional(),
  ),
});

export type MobileIntakePushBodyInput = z.infer<typeof mobileIntakePushBodySchema>;
