import { z } from "zod";
import { HttpError } from "@/core/http/http-error";
import { billingService } from "@/features/billing/service/billing-service-instance";
import { findRoomFolio } from "@/features/hotel-ops/utils/find-room-folio";
import { executeHotelOpsBackendRequest, hotelOpsHttpErrorResponse, successResponse, unknownServerErrorResponse, validationErrorResponse } from "@/app/api/hotel-ops/_utils";

export async function GET(request: Request, context: { params: Promise<{ hotelId: string }> }) {
  const { hotelId } = await context.params;
  const searchParams = new URL(request.url).searchParams;
  const group = z.object({
    groupId: z.string().trim().min(1).optional(),
    groupCode: z.string().trim().min(1).optional(),
    page: z.coerce.number().int().positive(),
  }).safeParse({
    groupId: searchParams.get("groupId") ?? undefined,
    groupCode: searchParams.get("groupCode") ?? undefined,
    page: searchParams.get("page") ?? "1",
  });
  const hasGroup = searchParams.has("groupId") || searchParams.has("groupCode");
  const room = z.string().trim().min(1).safeParse(searchParams.get("roomId"));
  if (!hotelId || (hasGroup ? !group.success : !room.success)) {
    return validationErrorResponse("Vui lòng chọn phòng hoặc đoàn cần xem thanh toán.");
  }
  try {
    if (hasGroup && group.success) {
      const data = await executeHotelOpsBackendRequest("list group checkout folios", (accessToken) =>
        billingService.listFolios(hotelId, {
          query: { ...group.data, limit: 100, includeSummary: "false" },
          accessToken,
        }),
      );
      return data instanceof Response ? data : successResponse(data);
    }
    if (!room.success) return validationErrorResponse("Vui lòng chọn phòng cần xem thanh toán.");
    const data = await executeHotelOpsBackendRequest("find room checkout folio", (accessToken) =>
      findRoomFolio(room.data, (page) => billingService.listFolios(hotelId, {
        query: { page, limit: 100, includeSummary: "false" }, accessToken,
      })),
    );
    return data instanceof Response ? data : successResponse(data);
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}
