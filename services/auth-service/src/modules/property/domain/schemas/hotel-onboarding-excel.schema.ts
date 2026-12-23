import { z } from "zod";
import { excelImportFileSchema } from "../report-excel-utils";

export const ONBOARDING_PROPERTY_TYPES = [
  "Khách sạn",
  "Homestay",
  "Resort",
  "Nhà nghỉ",
  "Căn hộ dịch vụ",
  "Villa",
  "Khác",
] as const;

export const onboardingAccountRoleSchema = z.enum(["TENANT_OWNER", "HOTEL_FRONTDESK"]);
export type OnboardingAccountRole = z.infer<typeof onboardingAccountRoleSchema>;

export const onboardingHotelInfoSchema = z.object({
  name: z.string().trim().max(160).default(""),
  propertyType: z.string().trim().max(80).default(""),
  province: z.string().trim().max(80).default(""),
  area: z.string().trim().max(120).default(""),
  address: z.string().trim().max(300).default(""),
  hotlinePhone: z.string().trim().max(40).default(""),
  expectedRoomCount: z.number().int().min(0).max(5000).nullable().default(null),
  expectedFloorCount: z.number().int().min(0).max(200).nullable().default(null),
  salesRep: z.string().trim().max(120).default(""),
});

export const onboardingAccountRowSchema = z.object({
  rowNumber: z.number().int().min(1),
  role: onboardingAccountRoleSchema,
  fullName: z.string().trim().max(120).default(""),
  phone: z.string().trim().max(40).default(""),
  email: z.string().trim().max(320).default(""),
});

export const onboardingRoomRowSchema = z.object({
  rowNumber: z.number().int().min(1),
  roomTypeName: z.string().trim().max(80).default(""),
  floor: z.string().trim().max(40).default(""),
  roomNumbersRaw: z.string().trim().max(2000).default(""),
  statedQuantity: z.number().int().min(0).max(5000).nullable().default(null),
  pricePerNight: z.number().min(0).max(1_000_000_000).nullable().default(null),
  maxOccupancy: z.number().int().min(1).max(50).nullable().default(null),
});

export const onboardingBookingRowSchema = z.object({
  rowNumber: z.number().int().positive(),
  roomNumber: z.string().trim().max(80),
  guestDisplayName: z.string().trim().max(120),
  guestPhone: z.string().trim().max(40),
  checkIn: z.string().trim().max(40),
  checkOut: z.string().trim().max(40),
  guestCount: z.number().int().min(1).max(50).nullable(),
  nightlyRate: z.number().min(0).max(1_000_000_000).nullable(),
  notes: z.string().trim().max(500),
});
export type OnboardingBookingRow = z.infer<typeof onboardingBookingRowSchema>;

export const onboardingEditablePayloadSchema = z.object({
  hotel: onboardingHotelInfoSchema,
  accounts: z.array(onboardingAccountRowSchema).max(50),
  roomRows: z.array(onboardingRoomRowSchema).max(500),
  bookingRows: z.array(onboardingBookingRowSchema).max(500).optional(),
});

export type OnboardingHotelInfo = z.infer<typeof onboardingHotelInfoSchema>;
export type OnboardingAccountRow = z.infer<typeof onboardingAccountRowSchema>;
export type OnboardingRoomRow = z.infer<typeof onboardingRoomRowSchema>;
export type OnboardingEditablePayload = z.infer<typeof onboardingEditablePayloadSchema>;

export const onboardingExcelPreviewBodySchema = z.union([
  excelImportFileSchema,
  z
    .object({
      payload: onboardingEditablePayloadSchema,
    })
    .strict(),
]);

export type OnboardingExcelPreviewBodyInput = z.infer<typeof onboardingExcelPreviewBodySchema>;

export const onboardingExcelCommitBodySchema = z
  .object({
    fileName: z.string().trim().min(1).max(200).optional(),
    fileBase64: z.string().trim().min(1).max(8_000_000).optional(),
    payload: onboardingEditablePayloadSchema.optional(),
    skipInvalidRoomRows: z.boolean().optional().default(false),
  })
  .strict()
  .refine(
    (data) => Boolean(data.payload) || Boolean(data.fileName && data.fileBase64),
    "Cần cung cấp dữ liệu xem trước hoặc file Excel (.xlsx)",
  );

export type OnboardingExcelCommitBodyInput = z.infer<typeof onboardingExcelCommitBodySchema>;

export interface OnboardingValidationIssue {
  severity: "error" | "warning";
  sheet: string;
  row?: number;
  column?: string;
  field?: string;
  code: string;
  message: string;
}

export interface OnboardingExpandedRoomPreview {
  rowNumber: number;
  roomTypeName: string;
  floor: string | null;
  roomNumber: string;
  pricePerNight: number | null;
  maxOccupancy: number | null;
}

export interface OnboardingPreviewSummary {
  hotelReady: boolean;
  ownerCount: number;
  receptionistCount: number;
  roomTypeCount: number;
  totalRooms: number;
  validRoomRowCount: number;
  invalidRoomRowCount: number;
  errorCount: number;
  warningCount: number;
  canCommitAll: boolean;
  canCommitPartial: boolean;
}

export interface OnboardingExcelPreviewResponse {
  fileName: string;
  payload: OnboardingEditablePayload;
  expandedRooms: OnboardingExpandedRoomPreview[];
  issues: OnboardingValidationIssue[];
  summary: OnboardingPreviewSummary;
}

export interface OnboardingCreatedAccountCredential {
  userId: string;
  role: OnboardingAccountRole;
  roleLabel: string;
  fullName: string;
  phone: string | null;
  email: string;
  temporaryPassword: string;
}

export interface OnboardingSkippedRoomRow {
  rowNumber: number;
  roomTypeName: string;
  floor: string;
  roomNumbersRaw: string;
  reasons: string[];
}

export interface OnboardingExcelCommitResponse {
  createdBookingCount: number;
  tenant: {
    id: string;
    code: string;
    name: string;
  };
  hotel: {
    id: string;
    code: string;
    name: string;
    province: string | null;
    area: string | null;
    hotlinePhone: string | null;
  };
  createdAccounts: OnboardingCreatedAccountCredential[];
  summary: {
    accountsCreated: number;
    roomTypesCreated: number;
    roomsCreated: number;
    skippedRoomRowsCount: number;
    warningCount: number;
  };
  skippedRoomRows: OnboardingSkippedRoomRow[];
  warnings: OnboardingValidationIssue[];
}
