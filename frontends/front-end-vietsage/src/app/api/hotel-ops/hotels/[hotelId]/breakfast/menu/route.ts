import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import type { CreateBreakfastMenuItemInput } from "@/features/breakfast/types/breakfast-contract";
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
    const data = await executeHotelOpsBackendRequest("list breakfast menu", (accessToken) =>
      breakfastBackendService.listMenu(
        hotelId.trim(),
        {
          categoryType: params.get("categoryType") ?? undefined,
          status: params.get("status") ?? undefined,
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

export async function POST(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId?.trim()) return validationErrorResponse("hotelId is required");
  const body = (await request.json().catch(() => null)) as CreateBreakfastMenuItemInput | null;
  if (!body || typeof body !== "object") {
    return validationErrorResponse("Invalid request payload");
  }

  try {
    const data = await executeHotelOpsBackendRequest("create breakfast menu item", (accessToken) =>
      breakfastBackendService.createMenuItem(hotelId.trim(), body, accessToken),
    );
    if (data instanceof Response) return data;
    return successResponse(data, 201);
  } catch (error) {
    return error instanceof HttpError
      ? hotelOpsHttpErrorResponse(error)
      : unknownServerErrorResponse();
  }
}
