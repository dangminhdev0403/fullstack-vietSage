import {
  channelManagerBackendPath,
  proxyChannelManagerRequest,
  validationErrorResponse,
} from "../../_backend";

type Params = {
  params: Promise<{ hotelId: string }>;
};

export async function PUT(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return validationErrorResponse("Request body must be a JSON object");
  }

  return proxyChannelManagerRequest({
    operation: "update hotel payout account",
    method: "PUT",
    path: channelManagerBackendPath(hotelId, "direct-booking/payout-account"),
    body,
  });
}
