import { z } from "zod";

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_REGEX = /^[a-z0-9-]+$/;
const SAFE_MEDIA_PATH_PREFIX = "/api/v1/public/booking/media/";

export const safeMediaUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => {
    if (value.startsWith(SAFE_MEDIA_PATH_PREFIX)) {
      return !value.includes("..") && !value.includes("\\");
    }
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  }, "Đường dẫn hình ảnh không hợp lệ");
const PHONE_INPUT_REGEX = /^[0-9+\s().-]{8,24}$/;

export const publicQuoteRoomItemSchema = z.object({
  roomTypeId: z.string().trim().min(1).max(80),
  roomsCount: z.coerce.number().int().min(1).max(20),
});

export type PublicQuoteRoomItemDto = z.infer<typeof publicQuoteRoomItemSchema>;

export const publicHotelsQuerySchema = z.object({
  city: z.string().trim().max(120).optional(),
  keyword: z.string().trim().max(120).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  starRating: z.coerce.number().min(1).max(5).optional(),
  guests: z.coerce.number().int().min(1).max(20).optional(),
  sortBy: z.enum(["price_asc", "price_desc", "rating_desc", "newest"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export type PublicHotelsQueryDto = z.infer<typeof publicHotelsQuerySchema>;

export const publicHotelSlugParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(SLUG_REGEX, "Slug khách sạn không hợp lệ");

export const publicHotelDetailQuerySchema = z.object({
  checkInDate: z.string().regex(YMD_REGEX, "checkInDate phải có định dạng YYYY-MM-DD").optional(),
  checkOutDate: z.string().regex(YMD_REGEX, "checkOutDate phải có định dạng YYYY-MM-DD").optional(),
  guests: z.coerce.number().int().min(1).max(30).optional(),
});

export type PublicHotelDetailQueryDto = z.infer<typeof publicHotelDetailQuerySchema>;

export const publicDepositPercentSchema = z.union([z.literal(30), z.literal(50), z.literal(100)]);

export const publicQuoteBodySchema = z
  .object({
    slug: z.string().trim().min(1).max(120).regex(SLUG_REGEX),
    roomTypeId: z.string().trim().min(1).max(80).optional(),
    checkInDate: z.string().regex(YMD_REGEX, "checkInDate phải có định dạng YYYY-MM-DD"),
    checkOutDate: z.string().regex(YMD_REGEX, "checkOutDate phải có định dạng YYYY-MM-DD"),
    roomsCount: z.coerce.number().int().min(1).max(20).optional(),
    items: z.array(publicQuoteRoomItemSchema).min(1).max(20).optional(),
    depositPercent: publicDepositPercentSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if ((!data.items || data.items.length === 0) && !data.roomTypeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "Vui lòng chọn ít nhất 1 hạng phòng.",
      });
    }
  });

export type PublicQuoteBodyDto = z.infer<typeof publicQuoteBodySchema>;

export const publicCreateReservationBodySchema = z
  .object({
    slug: z.string().trim().min(1).max(120).regex(SLUG_REGEX),
    roomTypeId: z.string().trim().min(1).max(80).optional(),
    checkInDate: z.string().regex(YMD_REGEX, "checkInDate phải có định dạng YYYY-MM-DD"),
    checkOutDate: z.string().regex(YMD_REGEX, "checkOutDate phải có định dạng YYYY-MM-DD"),
    roomsCount: z.coerce.number().int().min(1).max(20).optional(),
    items: z.array(publicQuoteRoomItemSchema).min(1).max(20).optional(),
    guestName: z.string().trim().min(2, "Họ tên tối thiểu 2 ký tự").max(120),
    guestPhone: z
      .string()
      .trim()
      .regex(PHONE_INPUT_REGEX, "Số điện thoại không hợp lệ")
      .refine((val) => {
        const digits = val.replace(/\D/g, "");
        return digits.length >= 8 && digits.length <= 15;
      }, "Số điện thoại phải gồm 8–15 chữ số"),
    guestEmail: z
      .union([z.string().trim().email("Email không hợp lệ").max(160), z.literal("")])
      .optional(),
    guestCount: z.coerce.number().int().min(1).max(60).default(2),
    notes: z.string().trim().max(500).optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    depositPercent: publicDepositPercentSchema.optional(),
    expectedPaymentMode: z.enum(["BANK_DEPOSIT", "PAY_AT_HOTEL", "ONLINE_FULL"]).optional(),
    expectedTotalAmount: z.number().int().positive().optional(),
    expectedDepositAmount: z.number().int().nonnegative().optional(),
    website: z.string().max(0).optional(),
  })
  .superRefine((data, ctx) => {
    if ((!data.items || data.items.length === 0) && !data.roomTypeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "Vui lòng chọn ít nhất 1 hạng phòng.",
      });
    }
  });

export type PublicCreateReservationBodyDto = z.infer<typeof publicCreateReservationBodySchema>;

export const publicLookupBodySchema = z
  .object({
    bookingCode: z.string().trim().max(80).optional(),
    contact: z.string().trim().max(160).optional(),
    lookupToken: z.string().trim().min(16).max(256).optional(),
  })
  .superRefine((data, ctx) => {
    const code = data.bookingCode?.trim() ?? "";
    const contact = data.contact?.trim() ?? "";
    if (code.length > 0 && code.length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bookingCode"],
        message: "Mã đặt phòng tối thiểu 3 ký tự.",
      });
    }
    if (!contact && !(code && data.lookupToken)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["contact"],
        message: "Vui lòng nhập số điện thoại đã dùng khi đặt phòng.",
      });
    }
  });

export type PublicLookupBodyDto = z.infer<typeof publicLookupBodySchema>;

export const bookingCodeParamSchema = z.string().trim().min(3).max(80);

export const publicCancelBodySchema = z.object({
  contact: z.string().trim().min(4).max(160).optional(),
  lookupToken: z.string().trim().min(16).max(256).optional(),
  reason: z.string().trim().max(300).optional(),
});

export type PublicCancelBodyDto = z.infer<typeof publicCancelBodySchema>;

export const directBookingHotelIdParamSchema = z.string().trim().min(1).max(80);
export const directBookingRoomTypeIdParamSchema = z.string().trim().min(1).max(80);

export const confirmationTemplateInputSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  subtitle: z.string().trim().max(255).nullable().optional(),
  contactInfo: z.string().trim().max(500).nullable().optional(),
  checkInPolicy: z.string().trim().max(1000).nullable().optional(),
  checkOutPolicy: z.string().trim().max(1000).nullable().optional(),
  paymentTerms: z.string().trim().max(1000).nullable().optional(),
  footerNotes: z.string().trim().max(1000).nullable().optional(),
  showLogo: z.boolean().optional(),
  showPriceBreakdown: z.boolean().optional(),
});

export const updateDirectBookingConfigSchema = z.object({
  isPublished: z.boolean().optional(),
  thumbnailUrl: safeMediaUrlSchema.nullable().optional(),
  galleryImages: z.array(safeMediaUrlSchema).max(20).optional(),
  autoAssignRoom: z.boolean().optional(),
  paymentMode: z.enum(["PAY_AT_HOTEL", "BANK_DEPOSIT", "ONLINE_FULL"]).optional(),
});

export type UpdateDirectBookingConfigDto = z.infer<typeof updateDirectBookingConfigSchema>;

export const updateDirectBookingRoomTypeSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  isListedOnline: z.boolean().optional(),
  description: z.string().trim().max(3000).nullable().optional(),
  areaSqm: z.coerce.number().min(1).max(1000).nullable().optional(),
  bedType: z.string().trim().max(120).nullable().optional(),
  bedCount: z.coerce.number().int().min(1).max(20).nullable().optional(),
  hasSeaView: z.boolean().optional(),
  amenities: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  images: z.array(safeMediaUrlSchema).max(20).optional(),
  basePrice: z.coerce.number().min(0).max(1_000_000_000).nullable().optional(),
  maxOccupancy: z.coerce.number().int().min(1).max(20).nullable().optional(),
});

export type UpdateDirectBookingRoomTypeDto = z.infer<typeof updateDirectBookingRoomTypeSchema>;

export const listDirectBookingOrdersQuerySchema = z.object({
  status: z.string().trim().max(40).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListDirectBookingOrdersQueryDto = z.infer<typeof listDirectBookingOrdersQuerySchema>;

export const listDirectBookingDepositsQuerySchema = z.object({
  status: z.enum(["ALL", "PENDING_PAYOUT", "IN_BATCH", "SETTLED"]).default("ALL"),
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListDirectBookingDepositsQueryDto = z.infer<
  typeof listDirectBookingDepositsQuerySchema
>;

export const updateHotelPayoutAccountSchema = z
  .object({
    bankCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9._-]{1,24}$/, "Mã ngân hàng không hợp lệ."),
    accountNumber: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{4,32}$/, "Số tài khoản từ 4–32 ký tự."),
    accountName: z.string().trim().min(2, "Vui lòng nhập tên chủ tài khoản.").max(120),
  })
  .strict();

export type UpdateHotelPayoutAccountDto = z.infer<typeof updateHotelPayoutAccountSchema>;

export const listHotelPayoutBatchesQuerySchema = z.object({
  status: z.enum(["ALL", "REQUESTED", "PAID", "CANCELLED"]).default("ALL"),
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type ListHotelPayoutBatchesQueryDto = z.infer<typeof listHotelPayoutBatchesQuerySchema>;

export const createHotelPayoutBatchSchema = z
  .object({
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export type CreateHotelPayoutBatchDto = z.infer<typeof createHotelPayoutBatchSchema>;

export const cancelHotelPayoutBatchSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export type CancelHotelPayoutBatchDto = z.infer<typeof cancelHotelPayoutBatchSchema>;

export const payoutBatchIdParamSchema = z.string().trim().min(1).max(80);

export const adminDirectBookingOverviewQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  published: z.enum(["ALL", "PUBLISHED", "UNPUBLISHED"]).default("ALL"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type AdminDirectBookingOverviewQueryDto = z.infer<
  typeof adminDirectBookingOverviewQuerySchema
>;

export const adminPublishHotelBodySchema = z.object({
  isPublished: z.boolean(),
});

export type AdminPublishHotelBodyDto = z.infer<typeof adminPublishHotelBodySchema>;

export const uploadDirectBookingMediaSchema = z
  .object({
    scope: z.enum(["hotel", "room-type"]),
    roomTypeId: z.string().trim().min(1).max(80).optional(),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    fileName: z.string().trim().min(1).max(200).optional(),
    dataBase64: z.string().trim().min(16).max(22_000_000),
  })
  .superRefine((val, ctx) => {
    if (val.scope === "room-type" && !val.roomTypeId) {
      ctx.addIssue({
        code: "custom",
        path: ["roomTypeId"],
        message: "roomTypeId là bắt buộc khi tải ảnh hạng phòng",
      });
    }
  });

export type UploadDirectBookingMediaDto = z.infer<typeof uploadDirectBookingMediaSchema>;

export const deleteDirectBookingMediaSchema = z.object({
  url: z.string().trim().min(1).max(500),
});

export type DeleteDirectBookingMediaDto = z.infer<typeof deleteDirectBookingMediaSchema>;

export const publicMediaHeroParamsSchema = z.object({
  hotelId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  filename: z.string().regex(/^[a-f0-9-]{8,64}\.(?:jpg|jpeg|png|webp)$/),
});

export const publicMediaRoomTypeParamsSchema = z.object({
  hotelId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  roomTypeId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  filename: z.string().regex(/^[a-f0-9-]{8,64}\.(?:jpg|jpeg|png|webp)$/),
});
