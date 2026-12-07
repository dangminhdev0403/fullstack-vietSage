import { z } from "zod";

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_REGEX = /^[a-z0-9-]+$/;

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

export const publicQuoteBodySchema = z.object({
  slug: z.string().trim().min(1).max(120).regex(SLUG_REGEX),
  roomTypeId: z.string().trim().min(1).max(80),
  checkInDate: z.string().regex(YMD_REGEX, "checkInDate phải có định dạng YYYY-MM-DD"),
  checkOutDate: z.string().regex(YMD_REGEX, "checkOutDate phải có định dạng YYYY-MM-DD"),
  roomsCount: z.coerce.number().int().min(1).max(10).default(1),
});

export type PublicQuoteBodyDto = z.infer<typeof publicQuoteBodySchema>;

export const publicCreateReservationBodySchema = z.object({
  slug: z.string().trim().min(1).max(120).regex(SLUG_REGEX),
  roomTypeId: z.string().trim().min(1).max(80),
  checkInDate: z.string().regex(YMD_REGEX, "checkInDate phải có định dạng YYYY-MM-DD"),
  checkOutDate: z.string().regex(YMD_REGEX, "checkOutDate phải có định dạng YYYY-MM-DD"),
  roomsCount: z.coerce.number().int().min(1).max(10).default(1),
  guestName: z.string().trim().min(2).max(120),
  guestPhone: z
    .string()
    .trim()
    .regex(/^[0-9+\s()-]{8,20}$/, "Số điện thoại không hợp lệ"),
  guestEmail: z.string().trim().email().max(160),
  guestCount: z.coerce.number().int().min(1).max(30).default(2),
  notes: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  website: z.string().max(0).optional(),
});

export type PublicCreateReservationBodyDto = z.infer<typeof publicCreateReservationBodySchema>;

export const publicLookupBodySchema = z.object({
  bookingCode: z.string().trim().min(3).max(80),
  contact: z.string().trim().min(4).max(160).optional(),
  lookupToken: z.string().trim().min(16).max(256).optional(),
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
  slug: z
    .string()
    .trim()
    .min(3)
    .max(120)
    .regex(SLUG_REGEX, "Slug chỉ được chứa chữ thường, số và dấu gạch ngang")
    .optional(),
  displayName: z.string().trim().min(1).max(160).optional(),
  city: z.string().trim().max(120).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  starRating: z.coerce.number().min(1).max(5).optional(),
  thumbnailUrl: z.string().trim().max(500).nullable().optional(),
  galleryImages: z.array(z.string().trim().max(500)).max(20).optional(),
  hotlinePhone: z.string().trim().max(40).nullable().optional(),
  cancellationPolicy: z.string().trim().max(2000).nullable().optional(),
  autoAssignRoom: z.boolean().optional(),
  paymentMode: z.enum(["PAY_AT_HOTEL", "ONLINE_FULL"]).optional(),
  maxRoomsPerBooking: z.coerce.number().int().min(1).max(10).optional(),
  confirmationTemplate: confirmationTemplateInputSchema.optional(),
});

export type UpdateDirectBookingConfigDto = z.infer<typeof updateDirectBookingConfigSchema>;

export const updateDirectBookingRoomTypeSchema = z.object({
  isListedOnline: z.boolean().optional(),
  description: z.string().trim().max(3000).nullable().optional(),
  areaSqm: z.coerce.number().min(1).max(1000).nullable().optional(),
  bedType: z.string().trim().max(120).nullable().optional(),
  bedCount: z.coerce.number().int().min(1).max(20).nullable().optional(),
  hasSeaView: z.boolean().optional(),
  amenities: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  images: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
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
