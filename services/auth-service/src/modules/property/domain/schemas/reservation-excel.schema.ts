import { z } from "zod";

export const RESERVATION_EXCEL_MAX_ROWS = 50;
export const RESERVATION_EXCEL_MAX_BYTES = 1024 * 1024;

export const reservationExcelFileSchema = z.object({
  fileBase64: z
    .string()
    .min(1)
    .max(Math.ceil(RESERVATION_EXCEL_MAX_BYTES / 3) * 4),
});

export const reservationExcelCommitSchema = reservationExcelFileSchema.extend({
  previewVersion: z.string().regex(/^[a-f0-9]{64}$/),
});

const reservationExcelActionSchema = z.enum(["create", "update"]);

export const reservationExcelResultSchema = z.object({
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  rows: z.array(
    z.object({
      row: z.number().int(),
      action: reservationExcelActionSchema,
      reservationCode: z.string(),
    }),
  ),
});

export const reservationExcelPreviewSchema = z.object({
  previewVersion: z.string().nullable(),
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  alreadyImported: reservationExcelResultSchema.nullable(),
  rows: z.array(
    z.object({
      row: z.number().int(),
      action: reservationExcelActionSchema,
      reservationCode: z.string().optional(),
      guestName: z.string().optional(),
      roomNumber: z.string().optional(),
      checkIn: z.string().optional(),
      checkOut: z.string().optional(),
      bookingSourceLabel: z.string().optional(),
      changes: z.array(z.object({ label: z.string(), value: z.string() })),
      error: z.string().optional(),
    }),
  ),
});

export const reservationExcelTemplateSchema = z.object({
  fileName: z.string(),
  mimeType: z.string(),
  base64: z.string(),
});

export type ReservationExcelFile = z.infer<typeof reservationExcelFileSchema>;
export type ReservationExcelCommit = z.infer<typeof reservationExcelCommitSchema>;
export type ReservationExcelPreview = z.infer<typeof reservationExcelPreviewSchema>;
export type ReservationExcelResult = z.infer<typeof reservationExcelResultSchema>;
