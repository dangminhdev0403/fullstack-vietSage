import { z } from "zod";

export const cameraEventItemSchema = z
  .object({
    eventId: z.string().trim().min(1, "Mã sự kiện không được để trống").max(80),
    cameraId: z.string().trim().min(1, "Mã camera không được để trống").max(80),
    occurredAt: z
      .string()
      .datetime({ message: "occurredAt phải là chuỗi thời gian ISO 8601 hợp lệ" }),
    direction: z.enum(["IN", "OUT", "APPEARANCE", "UNKNOWN"]).optional().default("UNKNOWN"),
    type: z.string().trim().optional(),
    delta: z.number().int().positive().optional().default(1),
  })
  .strict();

export const ingestCameraEventsBatchSchema = z
  .object({
    events: z.array(cameraEventItemSchema).min(1, "Danh sách sự kiện không được để trống").max(500),
  })
  .strict();

export type CameraEventItem = z.infer<typeof cameraEventItemSchema>;
export type IngestCameraEventsBatchInput = z.infer<typeof ingestCameraEventsBatchSchema>;

export const registerHotelCameraSchema = z
  .object({
    code: z.string().trim().min(1, "Mã camera không được để trống").max(80),
    name: z.string().trim().min(1, "Tên camera không được để trống").max(120),
    zone: z.string().trim().max(80).optional(),
    roomId: z.string().trim().optional(),
  })
  .strict();

export type RegisterHotelCameraInput = z.infer<typeof registerHotelCameraSchema>;

export const cameraStreamStatuses = ["RUNNING", "CONNECTING", "STOPPED", "ERROR"] as const;
export const cameraAssignmentKinds = ["UNASSIGNED", "AREA", "ROOM"] as const;

const inventoryCameraSchema = z
  .object({
    cameraId: z.string().trim().min(1).max(80),
    name: z
      .string()
      .refine(
        (name) => name.trim().length > 0 && Array.from(name).length <= 120,
        "Tên camera phải có từ 1 đến 120 ký tự",
      ),
    status: z.enum(cameraStreamStatuses),
  })
  .strict();

const cameraAssignmentSchema = z
  .object({
    cameraId: z.string().trim().min(1).max(80),
    assignment: z.enum(cameraAssignmentKinds),
    roomId: z.string().trim().min(1).max(80).nullable(),
  })
  .strict()
  .refine(({ assignment, roomId }) => (assignment === "ROOM") === (roomId !== null), {
    path: ["roomId"],
    message: "Chọn phòng hợp lệ cho camera",
  });

function hasUniqueCameraIds(entries: readonly { cameraId: string }[]) {
  return new Set(entries.map(({ cameraId }) => cameraId)).size === entries.length;
}

export const syncCameraInventorySchema = z
  .object({
    cameras: z
      .array(inventoryCameraSchema)
      .max(500)
      .refine(hasUniqueCameraIds, "Mã camera bị trùng"),
  })
  .strict();

export const assignCameraRoomsSchema = z
  .object({
    assignments: z
      .array(cameraAssignmentSchema)
      .min(1)
      .max(500)
      .refine(hasUniqueCameraIds, "Mã camera bị trùng"),
  })
  .strict();

export type SyncCameraInventoryInput = z.infer<typeof syncCameraInventorySchema>;
export type AssignCameraRoomsInput = z.infer<typeof assignCameraRoomsSchema>;

export const cameraQuerySchema = z
  .object({
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    roomId: z.string().trim().optional(),
    occupancyAtEvent: z.enum(["CHECKED_IN", "NOT_CHECKED_IN", "AREA"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional().default(50),
    page: z.coerce.number().int().min(1).max(1_000_000).optional(),
    q: z.string().trim().max(120).optional(),
    vacantEntryOnly: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    eventOccupancy: z.enum(["CHECKED_IN", "NOT_CHECKED_IN", "AREA"]).optional(),
  })
  .strict();

export type CameraQueryInput = z.infer<typeof cameraQuerySchema>;

export const cameraLiveAnswerErrorCodes = ["SOURCE_UNAVAILABLE", "NEGOTIATION_FAILED"] as const;

export type CameraLiveAnswerErrorCode = (typeof cameraLiveAnswerErrorCodes)[number];

function normalizeSdp(raw: string): string {
  return `${raw.trim().replace(/\r?\n/g, "\r\n")}\r\n`;
}

export const createCameraLiveSessionSchema = z
  .object({
    offerSdp: z
      .string()
      .refine((v) => v.trim().length >= 10, "SDP offer không hợp lệ")
      .refine((v) => v.length <= 65536, "SDP offer vượt quá giới hạn 64KB")
      .transform(normalizeSdp),
  })
  .strict();

export type CreateCameraLiveSessionInput = z.infer<typeof createCameraLiveSessionSchema>;

export const submitCameraLiveAnswerSchema = z
  .object({
    answerSdp: z
      .string()
      .refine((v) => v.trim().length >= 10, "SDP answer không hợp lệ")
      .refine((v) => v.length <= 65536, "SDP answer vượt quá giới hạn 64KB")
      .transform(normalizeSdp)
      .optional(),
    errorCode: z.enum(cameraLiveAnswerErrorCodes).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.answerSdp) !== Boolean(data.errorCode), {
    message: "Phải cung cấp đúng một trong hai: answerSdp hoặc errorCode",
    path: ["answerSdp"],
  });

export type SubmitCameraLiveAnswerInput = z.infer<typeof submitCameraLiveAnswerSchema>;

export const redeemCameraPhotoTicketSchema = z
  .object({
    ticket: z.string().trim().min(1, "Mã vé xem ảnh không được để trống").max(256),
  })
  .strict();

export type RedeemCameraPhotoTicketInput = z.infer<typeof redeemCameraPhotoTicketSchema>;

export const cameraPhotoContextSchema = z
  .object({
    cameraCode: z.string().trim().min(1).max(80),
    cameraName: z.string().trim().min(1).max(120),
    room: z
      .object({
        id: z.string().trim().min(1),
        name: z.string().trim().min(1),
      })
      .nullable(),
    expiresAt: z.string().datetime(),
    localDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    recordedToday: z.boolean().optional(),
  })
  .strict();

export type CameraPhotoContext = z.infer<typeof cameraPhotoContextSchema>;

export const uploadCameraEventPhotoSchema = z
  .object({
    eventId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,80}$/, "Mã sự kiện ảnh không hợp lệ"),
    cameraId: z.string().trim().min(1, "Mã camera không được để trống").max(80),
    occurredAt: z
      .string()
      .datetime({ message: "occurredAt phải là chuỗi thời gian ISO 8601 hợp lệ" }),
    direction: z.enum(["IN", "OUT", "APPEARANCE", "UNKNOWN"]).optional().default("UNKNOWN"),
    photoBase64: z
      .string()
      .min(16, "Dữ liệu ảnh không hợp lệ")
      .max(8_000_000, "Ảnh vượt quá dung lượng cho phép"),
  })
  .strict();

export type UploadCameraEventPhotoInput = z.infer<typeof uploadCameraEventPhotoSchema>;

export const upsertCameraTelegramRouteSchema = z
  .object({
    telegramChatId: z
      .string()
      .trim()
      .min(1, "Vui lòng nhập Chat ID Telegram")
      .max(128)
      .regex(
        /^-?[0-9]{4,32}$|^@[A-Za-z0-9_]{5,64}$/,
        "Chat ID Telegram phải là ID số (ví dụ -1001234567890) hoặc @channel",
      ),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export type UpsertCameraTelegramRouteInput = z.infer<typeof upsertCameraTelegramRouteSchema>;
