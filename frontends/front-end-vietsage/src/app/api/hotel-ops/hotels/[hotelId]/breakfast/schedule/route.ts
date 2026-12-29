import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import type {
  BreakfastDeliveryMode,
  BreakfastOrderStatus,
} from "@/features/breakfast/types/breakfast-contract";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = { params: Promise<{ hotelId: string }> };

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId?.trim()) return validationErrorResponse("hotelId is required");

  const params = new URL(request.url).searchParams;
  try {
    const data = await executeHotelOpsBackendRequest("get breakfast schedule", (accessToken) =>
      breakfastBackendService.getSchedule(
        hotelId.trim(),
        {
          serviceDate: params.get("serviceDate") ?? undefined,
          status: (params.get("status") as BreakfastOrderStatus | "UNORDERED" | null) ?? undefined,
          servingSlot: params.get("servingSlot") ?? undefined,
          deliveryMode: (params.get("deliveryMode") as BreakfastDeliveryMode | null) ?? undefined,
          q: params.get("q") ?? undefined,
        },
        accessToken,
      ),
    );
    if (data instanceof Response) return data;
    return successResponse(data);
  } catch (error) {
    return error instanceof HttpError
      ? hotelOpsHttpErrorResponse(error)
      : unknownServerErrorResponse();
  }
}
