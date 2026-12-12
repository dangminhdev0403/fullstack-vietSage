import { z } from "zod";
import { HttpError } from "@/core/http/http-error";
import { createBffTrace, traceBffResponse } from "@/core/http/bff-error-telemetry.server";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

export type CheckInStayRouteParams = { params: Promise<{ hotelId: string }> };

const optionalIdentityNumberSchema = z.preprocess(
  (v) => (typeof v === "string" && !v.trim() ? undefined : v),
  z.string().trim().max(32, "Số CCCD/Hộ chiếu tối đa 32 ký tự").optional(),
);

const optionalBirthDateSchema = z.preprocess(
  (v) => (typeof v === "string" && !v.trim() ? undefined : v),
  z.string().trim().max(20, "Ngày sinh tối đa 20 ký tự").optional(),
);

const occupantSchema = z.object({
  fullName: z
    .string({ message: "Tên khách đi cùng là bắt buộc" })
    .trim()
    .min(2, "Tên khách đi cùng phải từ 2 ký tự")
    .max(120, "Tên khách đi cùng tối đa 120 ký tự"),
  phone: z.string().trim().max(40, "Số điện thoại tối đa 40 ký tự").optional(),
  identityNumber: optionalIdentityNumberSchema,
  dateOfBirth: optionalBirthDateSchema,
  gender: z.string().trim().max(20, "Giới tính tối đa 20 ký tự").optional(),
  nationality: z.string().trim().max(80, "Quốc tịch tối đa 80 ký tự").optional(),
  residencePlace: z.string().trim().max(500, "Địa chỉ tối đa 500 ký tự").optional(),
  isPrimary: z.boolean().optional(),
});

const createAndCheckInStaySchema = z
  .object({
    roomId: z.string({ message: "Mã phòng là bắt buộc" }).trim().min(1, "Mã phòng không được để trống"),
    guestDisplayName: z
      .string({ message: "Tên khách hàng là bắt buộc" })
      .trim()
      .min(2, "Tên khách hàng phải từ 2 ký tự")
      .max(120, "Tên khách hàng tối đa 120 ký tự"),
    groupCode: z.string().trim().max(80, "Mã đoàn tối đa 80 ký tự").optional(),
    groupLeadGuestName: z.string().trim().max(120, "Tên trưởng đoàn tối đa 120 ký tự").optional(),
    groupLeadGuestPhone: z.string().trim().max(40, "SĐT trưởng đoàn tối đa 40 ký tự").optional(),
    guestPhone: z.string().trim().max(40, "Số điện thoại tối đa 40 ký tự").optional(),
    guestIdentityNumber: optionalIdentityNumberSchema,
    guestDateOfBirth: optionalBirthDateSchema,
    guestGender: z.string().trim().max(20, "Giới tính tối đa 20 ký tự").optional(),
    guestNationality: z.string().trim().max(80, "Quốc tịch tối đa 80 ký tự").optional(),
    guestResidencePlace: z.string().trim().max(500, "Địa chỉ tối đa 500 ký tự").optional(),
    plannedCheckInAt: z
      .string({ message: "Thời gian nhận phòng là bắt buộc" })
      .trim()
      .min(1, "Thời gian nhận phòng không được để trống"),
    plannedCheckOutAt: z
      .string({ message: "Thời gian trả phòng là bắt buộc" })
      .trim()
      .min(1, "Vui lòng chọn thời gian trả phòng dự kiến"),
    billingMode: z.enum(["NIGHTLY", "HOURLY"]).optional(),
    hourlyDurationHours: z.coerce
      .number()
      .int("Số giờ lưu trú phải là số nguyên")
      .min(1, "Số giờ lưu trú tối thiểu là 1 giờ")
      .max(72, "Số giờ lưu trú tối đa là 72 giờ")
      .optional(),
    nightlyRateSnapshot: z
      .number({ message: "Giá phòng không hợp lệ" })
      .finite("Giá phòng không hợp lệ")
      .nonnegative("Giá phòng không được là số âm")
      .max(9_999_999_999.99, "Giá phòng vượt quá giới hạn cho phép")
      .optional(),
    occupants: z.array(occupantSchema).optional(),
    reservationCode: z.string().trim().max(80, "Mã đặt phòng tối đa 80 ký tự").optional(),
  })
  .strict()
  .refine(
    (data) => {
      const checkInMs = Date.parse(data.plannedCheckInAt);
      const checkOutMs = Date.parse(data.plannedCheckOutAt);
      return Number.isFinite(checkInMs) && Number.isFinite(checkOutMs) && checkInMs < checkOutMs;
    },
    {
      message: "Thời gian trả phòng phải sau thời gian nhận phòng",
      path: ["plannedCheckOutAt"],
    },
  );

export async function handleCreateAndCheckInStay(
  request: Request,
  context: CheckInStayRouteParams,
) {
  const errContext = createBffTrace(request, "create_and_check_in_stay");
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required", errContext);
  const parsed = createAndCheckInStaySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return validationErrorResponse(
      firstIssue?.message || "Thông tin check-in không hợp lệ",
      {
        ...errContext,
        errorCode:
          firstIssue?.code === "unrecognized_keys"
            ? "BFF_SCHEMA_UNRECOGNIZED_KEYS"
            : "VALIDATION_ERROR",
      },
    );
  }
  try {
    const data = await executeHotelOpsBackendRequest("create and check in stay", (accessToken) =>
      hotelOpsService.createAndCheckInStay(hotelId, parsed.data, accessToken, undefined, errContext.requestId),
    );
    if (data instanceof Response) return traceBffResponse(data, errContext);
    return successResponse(data, 201, "Đã check-in và kích hoạt QR phòng", errContext.requestId);
  } catch (error) {
    return error instanceof HttpError
      ? hotelOpsHttpErrorResponse(error, errContext)
      : unknownServerErrorResponse(error, errContext);
  }
}
