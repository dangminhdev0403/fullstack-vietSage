import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = { params: Promise<{ hotelId: string; itemId: string }> };

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: Params) {
  const { hotelId, itemId } = await context.params;
  if (!hotelId?.trim() || !itemId?.trim()) {
    return validationErrorResponse("hotelId and itemId are required");
  }
  const body = (await request.json().catch(() => null)) as { isAvailableToday?: boolean } | null;
  if (!body || typeof body.isAvailableToday !== "boolean") {
    return validationErrorResponse("isAvailableToday boolean is required");
  }

  try {
    const data = await executeHotelOpsBackendRequest(
      "toggle breakfast menu availability",
      (accessToken) =>
        breakfastBackendService.toggleMenuItemAvailability(
          hotelId.trim(),
          itemId.trim(),
          body.isAvailableToday!,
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
