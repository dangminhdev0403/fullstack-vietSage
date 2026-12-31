import { z } from "zod";
import { HttpError } from "@/core/http/http-error";
import { billingService } from "@/features/billing/service/billing-service-instance";
import { findRoomFolio } from "@/features/hotel-ops/utils/find-room-folio";
import { executeHotelOpsBackendRequest, hotelOpsHttpErrorResponse, successResponse, unknownServerErrorResponse, validationErrorResponse } from "@/app/api/hotel-ops/_utils";

export async function GET(request: Request, context: { params: Promise<{ hotelId: string }> }) {
  const { hotelId } = await context.params;
  const searchParams = new URL(request.url).searchParams;
  const query = z.object({
    groupId: z.string().trim().min(1).optional(),
    groupCode: z.string().trim().min(1).optional(),
    roomId: z.string().trim().min(1).optional(),
    page: z.coerce.number().int().positive(),
    limit: z.coerce.number().int().positive().max(100),
    q: z.string().trim().max(120).optional(),
    exactStatus: z.enum(["OPEN", "CHECKOUT_PENDING", "CLOSED", "VOID"]).optional(),
  }).safeParse({
    groupId: searchParams.get("groupId") ?? undefined,
    groupCode: searchParams.get("groupCode") ?? undefined,
    roomId: searchParams.get("roomId") ?? undefined,
    page: searchParams.get("page") ?? "1",
    limit: searchParams.get("limit") ?? "25",
    q: searchParams.get("q") ?? undefined,
    exactStatus: searchParams.get("exactStatus") ?? undefined,
  });
  if (!hotelId || !query.success) return validationErrorResponse("Tham số danh sách hóa đơn không hợp lệ.");

  const { groupId, groupCode, roomId, page, limit, q, exactStatus } = query.data;
  try {
    if (groupId || groupCode) {
      const data = await executeHotelOpsBackendRequest("list group checkout folios", (accessToken) =>
        billingService.listFolios(hotelId, {
          query: {
            ...(groupId ? { groupId } : { groupCode }),
            page,
            limit: 100,
            includeSummary: "false",
          },
          accessToken,
        }),
      );
      return data instanceof Response ? data : successResponse(data);
    }
    if (roomId) {
      const data = await executeHotelOpsBackendRequest("find room checkout folio", (accessToken) =>
        findRoomFolio(roomId, (roomPage) => billingService.listFolios(hotelId, {
          query: { page: roomPage, limit: 100, includeSummary: "false" }, accessToken,
        })),
      );
      return data instanceof Response ? data : successResponse(data);
    }

    const data = await executeHotelOpsBackendRequest("list billing folios", (accessToken) =>
      billingService.listFolios(hotelId, {
        query: { page, limit, q, exactStatus, includeSummary: "false" },
        accessToken,
      }),
    );
    return data instanceof Response ? data : successResponse(data);
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}
