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
    .regex(/^[0-9+\s().-]{8,24}$/, "Số điện thoại chưa hợp lệ (8–15 chữ số).")
    .refine((val) => {
      const digits = val.replace(/\D/g, "");
      return digits.length >= 8 && digits.length <= 15;
    }, "Số điện thoại phải gồm 8–15 chữ số."),
});

export const lookupBookingFormSchema = z.object({
  contact: z
    .string()
    .trim()
    .min(8, "Vui lòng nhập số điện thoại đã dùng khi đặt phòng.")
    .max(160, "Thông tin liên hệ quá dài.")
    .refine((val) => {
      if (val.includes("@")) {
        return z.string().email().safeParse(val).success;
      }
      const digits = val.replace(/\D/g, "");
      return digits.length >= 8 && digits.length <= 15;
    }, "Vui lòng nhập đúng số điện thoại (8–15 chữ số)."),
  bookingCode: z
    .string()
    .trim()
    .max(80, "Mã đặt phòng tối đa 80 ký tự.")
    .optional()
    .refine((val) => !val || val.length >= 3, "Mã đặt phòng tối thiểu 3 ký tự."),
});
