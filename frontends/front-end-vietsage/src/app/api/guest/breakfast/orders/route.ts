import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import type { GuestUpsertBreakfastOrderInput } from "@/features/breakfast/types/breakfast-contract";
import {
  getBearerToken,
  getGuestLocaleCode,
  guestHttpErrorResponse,
  guestSuccessResponse,
  guestUnknownErrorResponse,
  guestValidationErrorResponse,
  readJsonBody,
} from "../../_utils";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  const sessionToken = getBearerToken(request);
  if (!sessionToken) {
    return guestValidationErrorResponse("sessionToken is required");
  }

  const body = (await readJsonBody(request)) as GuestUpsertBreakfastOrderInput | null;
  if (!body || typeof body !== "object") {
    return guestValidationErrorResponse("Invalid request payload");
  }

  try {
    const data = await breakfastBackendService.guestUpsertOrder(
      sessionToken,
      body,
      getGuestLocaleCode(request),
    );
    return guestSuccessResponse({ status: 200, error: null, message: "OK", data });
  } catch (error) {
    if (error instanceof HttpError) {
      return guestHttpErrorResponse(error);
    }
    return guestUnknownErrorResponse();
  }
}
