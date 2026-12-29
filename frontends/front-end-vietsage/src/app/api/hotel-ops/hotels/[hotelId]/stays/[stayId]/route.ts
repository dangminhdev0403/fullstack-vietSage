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

type Params = { params: Promise<{ hotelId: string; stayId: string }> };

const updateSchema = z
  .object({
    plannedCheckOutAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Ngày trả phòng dự kiến không hợp lệ")
      .optional(),
    guestDisplayName: z.string().trim().min(2, "Tên khách hàng phải từ 2 ký tự").max(120, "Tên khách hàng tối đa 120 ký tự").optional(),
    guestPhone: z.string().trim().max(40, "Số điện thoại tối đa 40 ký tự").optional(),
    nightlyRateSnapshot: z.coerce
      .number()
      .finite()
      .nonnegative("Giá phòng không được là số âm")
      .max(9_999_999_999.99, "Giá phòng vượt quá giới hạn cho phép")
      .optional(),
    roomId: z.string().trim().min(1, "Mã phòng đích không hợp lệ").max(64).optional(),
    previousRoomStatus: z.enum(["PROCESSING", "AVAILABLE", "BLOCKED"]).optional(),
    roomMovePricingMode: z.enum(["KEEP_CURRENT", "APPLY_FROM_TODAY"]).optional(),
    newNightlyRate: z.coerce
      .number()
      .finite()
      .nonnegative("Giá phòng không được là số âm")
      .max(9_999_999_999.99, "Giá phòng vượt quá giới hạn cho phép")
      .optional(),
    expectedUpdatedAt: z.string().trim().min(1).optional(),
  })
  .strict();

export async function PATCH(request: Request, context: Params) {
  const { hotelId, stayId } = await context.params;
  if (!hotelId || !stayId) return validationErrorResponse("hotelId and stayId are required");
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse("Dữ liệu cập nhật lượt lưu trú không hợp lệ");

  try {
    const data = await executeHotelOpsBackendRequest("update stay", (accessToken) =>
      hotelOpsService.updateStay(hotelId, stayId, parsed.data, accessToken),
    );
    if (data instanceof Response) return data;
    const message = parsed.data.roomId
      ? "Đã đổi phòng cho khách thành công"
      : parsed.data.plannedCheckOutAt
        ? "Đã gia hạn lượt lưu trú thành công"
        : "Đã cập nhật lượt lưu trú thành công";
    return successResponse(data, 200, message);
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}
