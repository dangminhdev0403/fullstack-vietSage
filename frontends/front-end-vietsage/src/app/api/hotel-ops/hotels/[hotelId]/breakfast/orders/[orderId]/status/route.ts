import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import type { UpdateBreakfastOrderStatusInput } from "@/features/breakfast/types/breakfast-contract";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = { params: Promise<{ hotelId: string; orderId: string }> };

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: Params) {
  const { hotelId, orderId } = await context.params;
  if (!hotelId?.trim() || !orderId?.trim()) {
    return validationErrorResponse("hotelId and orderId are required");
  }
  const body = (await request.json().catch(() => null)) as UpdateBreakfastOrderStatusInput | null;
  if (!body || typeof body !== "object") {
    return validationErrorResponse("Invalid request payload");
  }

  try {
    const data = await executeHotelOpsBackendRequest(
      "update breakfast order status",
      (accessToken) =>
        breakfastBackendService.updateOrderStatus(
          hotelId.trim(),
          orderId.trim(),
          body,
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
