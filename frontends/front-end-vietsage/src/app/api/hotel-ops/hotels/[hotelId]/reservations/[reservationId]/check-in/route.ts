import { z } from "zod";
import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = { params: Promise<{ hotelId: string; reservationId: string }> };

const optionalTrimmedString = (max: number, message: string) =>
  z.preprocess(
    (v) => (typeof v === "string" && !v.trim() ? undefined : v),
    z.string().trim().max(max, message).optional(),
  );

const occupantSchema = z
  .object({
    fullName: z
      .string({ message: "Tên khách đi cùng là bắt buộc" })
      .trim()
      .min(2, "Tên khách đi cùng phải từ 2 ký tự")
      .max(120, "Tên khách đi cùng tối đa 120 ký tự"),
    phone: z.string().trim().max(40, "Số điện thoại tối đa 40 ký tự").optional(),
    identityNumber: optionalTrimmedString(32, "Số CCCD/Hộ chiếu tối đa 32 ký tự"),
    dateOfBirth: optionalTrimmedString(20, "Ngày sinh tối đa 20 ký tự"),
    gender: z.string().trim().max(20, "Giới tính tối đa 20 ký tự").optional(),
    nationality: z.string().trim().max(80, "Quốc tịch tối đa 80 ký tự").optional(),
    residencePlace: z.string().trim().max(500, "Địa chỉ tối đa 500 ký tự").optional(),
    isPrimary: z.boolean().optional(),
  })
  .strict();

const checkInReservationSchema = z
  .object({
    guestDisplayName: z
      .string()
      .trim()
      .min(2, "Tên khách hàng phải từ 2 ký tự")
      .max(120, "Tên khách hàng tối đa 120 ký tự")
      .optional(),
    guestPhone: z.string().trim().max(40, "Số điện thoại tối đa 40 ký tự").optional(),
    guestIdentityNumber: optionalTrimmedString(32, "Số CCCD/Hộ chiếu tối đa 32 ký tự"),
    guestDateOfBirth: optionalTrimmedString(20, "Ngày sinh tối đa 20 ký tự"),
    guestGender: z.string().trim().max(20, "Giới tính tối đa 20 ký tự").optional(),
    guestNationality: z.string().trim().max(80, "Quốc tịch tối đa 80 ký tự").optional(),
    guestResidencePlace: z.string().trim().max(500, "Địa chỉ tối đa 500 ký tự").optional(),
    plannedCheckOutAt: z.preprocess(
      (v) => (typeof v === "string" && !v.trim() ? undefined : v),
      z
        .string()
        .trim()
        .refine((v) => !Number.isNaN(Date.parse(v)), "Ngày trả phòng dự kiến không hợp lệ")
        .optional(),
    ),
    nightlyRateSnapshot: z.coerce
      .number()
      .finite()
      .nonnegative("Giá phòng không được là số âm")
      .max(9_999_999_999.99, "Giá phòng vượt quá giới hạn cho phép")
      .optional(),
    occupants: z.array(occupantSchema).optional(),
    allowEarlyCheckIn: z.boolean().optional(),
    allowLateCheckIn: z.boolean().optional(),
    confirmEarlyCheckIn: z.boolean().optional(),
    confirmLateCheckIn: z.boolean().optional(),
    expectedUpdatedAt: z.preprocess(
      (v) => (v === null || (typeof v === "string" && !v.trim()) ? undefined : v),
      z.string().trim().min(1, "Thông tin phiên bản đặt phòng không hợp lệ").optional(),
    ),
    expectedRoomId: z.string().trim().min(1, "Mã phòng không hợp lệ").nullable().optional(),
  })
  .strict();

export async function POST(request: Request, context: Params) {
  const { hotelId, reservationId } = await context.params;
  if (!hotelId || !reservationId) return validationErrorResponse("hotelId and reservationId are required");

  const rawText = await request.text().catch(() => "");
  let rawBody: unknown = {};
  if (rawText.trim()) {
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return validationErrorResponse("Dữ liệu check-in không hợp lệ");
    }
  }
  const parsed = checkInReservationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return validationErrorResponse(
      parsed.error.issues[0]?.message || "Thông tin check-in đặt phòng không hợp lệ",
    );
  }

  try {
    const data = await executeHotelOpsBackendRequest("check in reservation", (accessToken) =>
      hotelOpsService.checkInReservation(hotelId, reservationId, parsed.data, accessToken),
    );
    if (data instanceof Response) return data;
    return successResponse(data, 200, "Đã check-in và kích hoạt QR phòng");
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}
