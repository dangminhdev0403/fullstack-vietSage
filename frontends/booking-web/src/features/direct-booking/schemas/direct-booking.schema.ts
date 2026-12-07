import { z } from "zod";

export const guestBookingFormSchema = z.object({
  guestName: z
    .string()
    .trim()
    .min(2, "Vui lòng nhập họ tên đầy đủ (tối thiểu 2 ký tự).")
    .max(120, "Họ tên không vượt quá 120 ký tự."),
  guestPhone: z
    .string()
    .trim()
    .regex(/^[0-9+\s()-]{8,20}$/, "Số điện thoại chưa hợp lệ (8–20 chữ số)."),
  guestEmail: z
    .string()
    .trim()
    .email("Vui lòng nhập địa chỉ email hợp lệ.")
    .max(160, "Email không vượt quá 160 ký tự."),
  guestCount: z.number().int().min(1, "Tối thiểu 1 khách.").max(30, "Tối đa 30 khách."),
  notes: z.string().trim().max(500, "Ghi chú tối đa 500 ký tự.").optional(),
});

export const lookupBookingFormSchema = z.object({
  bookingCode: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập mã đặt phòng.")
    .max(80, "Mã đặt phòng tối đa 80 ký tự."),
  contact: z
    .string()
    .trim()
    .min(4, "Vui lòng nhập số điện thoại hoặc email đã dùng khi đặt phòng.")
    .max(160, "Thông tin liên hệ quá dài."),
});
