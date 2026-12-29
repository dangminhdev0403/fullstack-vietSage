import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import {
  getBearerToken,
  getGuestLocaleCode,
  guestHttpErrorResponse,
  guestSuccessResponse,
  guestUnknownErrorResponse,
  guestValidationErrorResponse,
} from "../../_utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const sessionToken = getBearerToken(request);
  if (!sessionToken) {
    return guestValidationErrorResponse("sessionToken is required");
  }

  const serviceDate = new URL(request.url).searchParams.get("serviceDate") ?? undefined;
  try {
    const data = await breakfastBackendService.getGuestMenu(
      sessionToken,
      serviceDate,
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
