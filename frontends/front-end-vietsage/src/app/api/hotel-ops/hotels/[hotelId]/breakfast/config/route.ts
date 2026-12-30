import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import type { UpdateBreakfastConfigInput } from "@/features/breakfast/types/breakfast-contract";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = { params: Promise<{ hotelId: string }> };

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId?.trim()) return validationErrorResponse("hotelId is required");

  try {
    const data = await executeHotelOpsBackendRequest("get breakfast config", (accessToken) =>
      breakfastBackendService.getConfig(hotelId.trim(), accessToken),
    );
    if (data instanceof Response) return data;
    return successResponse(data);
  } catch (error) {
    return error instanceof HttpError
      ? hotelOpsHttpErrorResponse(error)
      : unknownServerErrorResponse();
  }
}

export async function PUT(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId?.trim()) return validationErrorResponse("hotelId is required");
  const body = (await request.json().catch(() => null)) as UpdateBreakfastConfigInput | null;
  if (!body || typeof body !== "object") {
    return validationErrorResponse("Invalid request payload");
  }

  try {
    const data = await executeHotelOpsBackendRequest("update breakfast config", (accessToken) =>
      breakfastBackendService.updateConfig(hotelId.trim(), body, accessToken),
    );
    if (data instanceof Response) return data;
    return successResponse(data);
  } catch (error) {
    return error instanceof HttpError
      ? hotelOpsHttpErrorResponse(error)
      : unknownServerErrorResponse();
  }
}
