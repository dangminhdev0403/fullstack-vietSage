import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import type { BreakfastGoogleSheetMode } from "@/features/breakfast/types/breakfast-contract";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = { params: Promise<{ hotelId: string }> };

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId?.trim()) return validationErrorResponse("hotelId is required");

  const body = (await request.json().catch(() => null)) as {
    spreadsheetUrl?: string;
    expectedHash?: string;
    mode?: BreakfastGoogleSheetMode;
  } | null;

  if (!body?.expectedHash?.trim()) {
    return validationErrorResponse("expectedHash is required");
  }

  try {
    const data = await executeHotelOpsBackendRequest(
      "commit breakfast google sheets",
      (accessToken) =>
        breakfastBackendService.commitGoogleSheet(
          hotelId.trim(),
          {
            spreadsheetUrl: body.spreadsheetUrl,
            expectedHash: body.expectedHash!,
            mode: body.mode,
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
