import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import type { UpdateBreakfastMenuItemInput } from "@/features/breakfast/types/breakfast-contract";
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
  const body = (await request.json().catch(() => null)) as UpdateBreakfastMenuItemInput | null;
  if (!body || typeof body !== "object") {
    return validationErrorResponse("Invalid request payload");
  }

  try {
    const data = await executeHotelOpsBackendRequest("update breakfast menu item", (accessToken) =>
      breakfastBackendService.updateMenuItem(hotelId.trim(), itemId.trim(), body, accessToken),
    );
    if (data instanceof Response) return data;
    return successResponse(data);
  } catch (error) {
    return error instanceof HttpError
      ? hotelOpsHttpErrorResponse(error)
      : unknownServerErrorResponse();
  }
}

export async function DELETE(_request: Request, context: Params) {
  const { hotelId, itemId } = await context.params;
  if (!hotelId?.trim() || !itemId?.trim()) {
    return validationErrorResponse("hotelId and itemId are required");
  }

  try {
    const data = await executeHotelOpsBackendRequest("delete breakfast menu item", (accessToken) =>
      breakfastBackendService.deleteMenuItem(hotelId.trim(), itemId.trim(), accessToken),
    );
    if (data instanceof Response) return data;
    return successResponse(data);
  } catch (error) {
    return error instanceof HttpError
      ? hotelOpsHttpErrorResponse(error)
      : unknownServerErrorResponse();
  }
}
