import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import {
  executeHotelOpsBackendRequest, hotelOpsHttpErrorResponse,
  successResponse, unknownServerErrorResponse,
} from "@/app/api/hotel-ops/_utils";

export async function GET(_request: Request, { params }: { params: Promise<{ hotelId: string; stayId: string }> }) {
  const { hotelId, stayId } = await params;
  try {
    const data = await executeHotelOpsBackendRequest("get departure room", (accessToken) =>
      hotelOpsService.getDepartureRoom(hotelId, stayId, accessToken),
    );
    return data instanceof Response ? data : successResponse(data);
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}
