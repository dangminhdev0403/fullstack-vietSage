import { z } from "zod";

export function breakfastBody(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { target: "openapi-3.0", io: "input" });
}

export const breakfastCutoffModeValues = ["PREVIOUS_DAY", "SAME_DAY"] as const;
export const breakfastMenuCategoryValues = ["COMBO", "MAIN", "DRINK", "SIDE", "DESSERT"] as const;
export const breakfastDeliveryModeValues = ["RESTAURANT", "ROOM_DELIVERY"] as const;
export const breakfastOrderStatusValues = [
  "SUBMITTED",
  "CONFIRMED",
  "SERVED",
  "CANCELLED",
  "NO_SHOW",
] as const;
export const breakfastTranslationLocaleValues = ["en", "zh", "ko", "ru", "hi"] as const;

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const timeSlotRegex = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

export const hotelIdParamSchema = z.string().trim().min(1, "hotelId là bắt buộc");
export const menuItemIdParamSchema = z.string().trim().min(1, "itemId là bắt buộc");
export const orderIdParamSchema = z.string().trim().min(1, "orderId là bắt buộc");

export const updateBreakfastConfigSchema = z
  .object({
    isActive: z.boolean(),
    serviceStartTime: z.string().trim().regex(hhmmRegex, "Giờ bắt đầu phải theo định dạng HH:mm"),
    serviceEndTime: z.string().trim().regex(hhmmRegex, "Giờ kết thúc phải theo định dạng HH:mm"),
    timeSlots: z
      .array(z.string().trim().regex(timeSlotRegex, "Khung giờ phải theo định dạng HH:mm-HH:mm"))
      .min(1, "Cần ít nhất 1 khung giờ phục vụ")
      .max(12, "Tối đa 12 khung giờ phục vụ"),
    preparationMinutes: z.number().int().min(0).max(240).default(30),
    includePerGuest: z.boolean().default(false),
    includedValue: z.number().int().min(0).max(100_000_000).default(0),
    cutoffMode: z.enum(breakfastCutoffModeValues),
    cutoffTime: z.string().trim().regex(hhmmRegex, "Giờ chốt đơn phải theo định dạng HH:mm"),
    allowRestaurantDineIn: z.boolean(),
    allowRoomDelivery: z.boolean(),
    defaultNotice: z.string().trim().max(500).optional().nullable(),
  })
  .refine(
    ({ timeSlots, serviceStartTime, serviceEndTime }) => {
      let previousEnd = serviceStartTime;
      for (const slot of [...timeSlots].sort()) {
        const [start, end] = slot.split("-");
        if (start < previousEnd || start >= end || end > serviceEndTime) return false;
        previousEnd = end;
      }
      return true;
    },
    {
      message: "Các ca phải nằm trong giờ phục vụ, không trùng hoặc chồng lấn.",
      path: ["timeSlots"],
    },
  )
  .refine((val) => val.allowRestaurantDineIn || val.allowRoomDelivery, {
    message: "Phải bật ít nhất một hình thức phục vụ (Nhà hàng hoặc Giao phòng)",
    path: ["allowRestaurantDineIn"],
  });

export const breakfastMenuTranslationInputSchema = z.object({
  locale: z.enum(breakfastTranslationLocaleValues),
  name: z.string().trim().min(1, "Tên bản dịch là bắt buộc").max(160),
  description: z.string().trim().max(600).optional().nullable(),
});

export const createBreakfastMenuItemSchema = z.object({
  categoryType: z.enum(breakfastMenuCategoryValues).default("MAIN"),
  name: z.string().trim().min(1, "Tên món ăn là bắt buộc").max(160),
  description: z.string().trim().max(600).optional().nullable(),
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => !v || v.startsWith("/") || v.startsWith("https://") || v.startsWith("http://"),
      "URL ảnh không hợp lệ",
    )
    .optional()
    .nullable(),
  price: z.coerce.number().int().min(0, "Giá không được âm").max(100_000_000).default(0),
  currency: z.literal("VND").default("VND"),
  dietaryTags: z.array(z.string().trim().min(1).max(40)).max(8).optional().default([]),
  maxQuantityPerOrder: z.coerce.number().int().min(1).max(50).default(10),
  sortOrder: z.coerce.number().int().min(0).max(10000).default(0),
  isAvailableToday: z.boolean().default(true),
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
  translations: z.array(breakfastMenuTranslationInputSchema).max(5).optional().default([]),
});

export const updateBreakfastMenuItemSchema = createBreakfastMenuItemSchema.partial();

export const toggleBreakfastMenuAvailabilitySchema = z.object({
  isAvailableToday: z.boolean(),
});

export const listBreakfastMenuQuerySchema = z.object({
  categoryType: z.enum(breakfastMenuCategoryValues).optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  q: z.string().trim().max(120).optional(),
});

export const listBreakfastScheduleQuerySchema = z.object({
  serviceDate: z.iso.date().optional(),
  status: z.enum([...breakfastOrderStatusValues, "UNORDERED"]).optional(),
  servingSlot: z.string().trim().max(32).optional(),
  deliveryMode: z.enum(breakfastDeliveryModeValues).optional(),
  q: z.string().trim().max(120).optional(),
});

export const breakfastOrderItemInputSchema = z.object({
  menuItemId: z.string().trim().min(1, "menuItemId là bắt buộc"),
  quantity: z.coerce.number().int().min(1, "Số lượng tối thiểu là 1").max(50),
  itemNote: z.string().trim().max(300).optional().nullable(),
});

const orderVersion = {
  expectedUpdatedAt: z.iso.datetime().nullable(),
  expectedTotalAmount: z.number().nonnegative().max(9_999_999_999.99),
};

export const staffUpsertBreakfastOrderSchema = z.object({
  ...orderVersion,
  overrideReason: z.string().trim().min(1).max(500).optional(),
  confirm: z.boolean().optional(),
  stayId: z.string().trim().min(1, "stayId là bắt buộc"),
  serviceDate: z.iso.date(),
  servingSlot: z.string().trim().min(1, "Vui lòng chọn khung giờ phục vụ").max(32),
  deliveryMode: z.enum(breakfastDeliveryModeValues),
  guestNote: z.string().trim().max(500).optional().nullable(),
  staffNote: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(breakfastOrderItemInputSchema)
    .min(1, "Vui lòng chọn ít nhất 1 món ăn")
    .max(30, "Tối đa 30 món trong một đơn"),
});

export const updateBreakfastOrderStatusSchema = z
  .object({
    expectedUpdatedAt: z.iso.datetime(),
    status: z.enum(["CONFIRMED", "SERVED", "CANCELLED", "NO_SHOW"]),
    staffNote: z.string().trim().max(500).optional().nullable(),
    cancelReason: z.string().trim().max(500).optional().nullable(),
  })
  .refine(
    ({ status, cancelReason }) => !["NO_SHOW", "CANCELLED"].includes(status) || !!cancelReason,
    { message: "Vui lòng chọn lý do.", path: ["cancelReason"] },
  );

export const guestBreakfastMenuQuerySchema = z.object({
  serviceDate: z.iso.date().optional(),
});

export const guestUpsertBreakfastOrderSchema = z.object({
  ...orderVersion,
  serviceDate: z.iso.date(),
  servingSlot: z.string().trim().min(1, "Vui lòng chọn khung giờ phục vụ").max(32),
  deliveryMode: z.enum(breakfastDeliveryModeValues),
  guestNote: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(breakfastOrderItemInputSchema)
    .min(1, "Vui lòng chọn ít nhất 1 món ăn")
    .max(30, "Tối đa 30 món trong một đơn"),
});

export const guestCancelBreakfastOrderSchema = z.object({
  expectedUpdatedAt: z.iso.datetime(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const uploadBreakfastMediaSchema = z.object({
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  dataBase64: z.string().trim().min(1, "Dữ liệu ảnh là bắt buộc"),
});

export const breakfastGoogleSheetModeValues = ["upsert", "replace"] as const;

export const previewBreakfastGoogleSheetSchema = z.object({
  spreadsheetUrl: z.string().trim().max(500).optional(),
  mode: z.enum(breakfastGoogleSheetModeValues).default("upsert"),
});

export const commitBreakfastGoogleSheetSchema = z.object({
  spreadsheetUrl: z.string().trim().max(500).optional(),
  expectedHash: z.string().trim().min(1, "expectedHash là bắt buộc"),
  mode: z.enum(breakfastGoogleSheetModeValues).default("upsert"),
});

export type UploadBreakfastMediaInput = z.infer<typeof uploadBreakfastMediaSchema>;
export type PreviewBreakfastGoogleSheetInput = z.infer<typeof previewBreakfastGoogleSheetSchema>;
export type CommitBreakfastGoogleSheetInput = z.infer<typeof commitBreakfastGoogleSheetSchema>;
export type UpdateBreakfastConfigInput = z.infer<typeof updateBreakfastConfigSchema>;
export type CreateBreakfastMenuItemInput = z.infer<typeof createBreakfastMenuItemSchema>;
export type UpdateBreakfastMenuItemInput = z.infer<typeof updateBreakfastMenuItemSchema>;
export type ToggleBreakfastMenuAvailabilityInput = z.infer<
  typeof toggleBreakfastMenuAvailabilitySchema
>;
export type ListBreakfastMenuQueryInput = z.infer<typeof listBreakfastMenuQuerySchema>;
export type ListBreakfastScheduleQueryInput = z.infer<typeof listBreakfastScheduleQuerySchema>;
export type StaffUpsertBreakfastOrderInput = z.infer<typeof staffUpsertBreakfastOrderSchema>;
export type UpdateBreakfastOrderStatusInput = z.infer<typeof updateBreakfastOrderStatusSchema>;
export type GuestBreakfastMenuQueryInput = z.infer<typeof guestBreakfastMenuQuerySchema>;
export type GuestUpsertBreakfastOrderInput = z.infer<typeof guestUpsertBreakfastOrderSchema>;
export type GuestCancelBreakfastOrderInput = z.infer<typeof guestCancelBreakfastOrderSchema>;
