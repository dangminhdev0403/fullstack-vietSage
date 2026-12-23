import {
  channelManagerBackendPath,
  proxyChannelManagerRequest,
  validationErrorResponse,
} from "../../../../_backend";

type Params = {
  params: Promise<{ hotelId: string; batchId: string }>;
};

export async function POST(request: Request, context: Params) {
  const { hotelId, batchId } = await context.params;
  if (!hotelId || !batchId) {
    return validationErrorResponse("hotelId and batchId are required");
  }

  const body = await request.json().catch(() => ({}));

  return proxyChannelManagerRequest({
    operation: "cancel hotel payout batch",
    method: "POST",
    path: channelManagerBackendPath(
      hotelId,
      `direct-booking/payout-batches/${encodeURIComponent(batchId)}/cancel`,
    ),
    body: body && typeof body === "object" ? body : {},
  });
}
