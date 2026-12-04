import { HttpError } from "@/core/http/http-error";
import { hotelOpsService } from "@/features/hotel-ops/service/hotel-ops-service-instance";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = { params: Promise<{ hotelId: string; receivableId: string }> };

export async function GET(_: Request, context: Params) {
  const { hotelId, receivableId } = await context.params;
  try {
    const result = await executeHotelOpsBackendRequest(
      "get receivable",
      (accessToken) => hotelOpsService.getReceivable(hotelId, receivableId, { accessToken }),
    );
    if (result instanceof Response) return result;
    return successResponse(result);
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse(error);
  }
}
