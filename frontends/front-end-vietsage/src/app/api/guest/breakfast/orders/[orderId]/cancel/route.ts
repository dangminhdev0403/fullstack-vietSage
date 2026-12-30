import { HttpError } from "@/core/http/http-error";
import { breakfastBackendService } from "@/features/breakfast/service/breakfast-backend-service";
import {
  getBearerToken,
  getGuestLocaleCode,
  guestHttpErrorResponse,
  guestSuccessResponse,
  guestUnknownErrorResponse,
  guestValidationErrorResponse,
  readJsonBody,
} from "../../../../_utils";

type Params = { params: Promise<{ orderId: string }> };

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: Params) {
  const sessionToken = getBearerToken(request);
  if (!sessionToken) {
    return guestValidationErrorResponse("sessionToken is required");
  }

  const { orderId } = await context.params;
  if (!orderId?.trim()) {
    return guestValidationErrorResponse("orderId is required");
  }

  const body = (await readJsonBody(request)) as { expectedUpdatedAt?: string; reason?: string } | null;
  if (!body?.expectedUpdatedAt) return guestValidationErrorResponse("Vui lòng tải lại đơn.");

  try {
    const data = await breakfastBackendService.guestCancelOrder(
      sessionToken,
      orderId.trim(),
      body.expectedUpdatedAt,
      body.reason,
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
