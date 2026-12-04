import { z } from "zod";
import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import {
  executeHotelOpsBackendRequest, hotelOpsHttpErrorResponse,
  successResponse, unknownServerErrorResponse, validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

const querySchema = z.object({
  date: z.iso.date(),
  q: z.string().trim().max(120).optional(),
  status: z.enum(["due_today", "overdue", "checked_out"]).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function GET(request: Request, { params }: { params: Promise<{ hotelId: string }> }) {
  const { hotelId } = await params;
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return validationErrorResponse("Ngày hoặc bộ lọc trả phòng không hợp lệ");
  try {
    const data = await executeHotelOpsBackendRequest("list stay departures", (accessToken) =>
      hotelOpsService.listDepartures(hotelId, { query: query.data, accessToken }),
    );
    return data instanceof Response ? data : successResponse(data);
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}
