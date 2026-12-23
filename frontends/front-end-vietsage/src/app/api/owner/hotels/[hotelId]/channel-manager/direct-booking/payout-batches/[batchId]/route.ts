import {
  channelManagerBackendPath,
  proxyChannelManagerRequest,
  validationErrorResponse,
} from "../../../_backend";

type Params = {
  params: Promise<{ hotelId: string; batchId: string }>;
};

export async function GET(_request: Request, context: Params) {
  const { hotelId, batchId } = await context.params;
  if (!hotelId || !batchId) {
    return validationErrorResponse("hotelId and batchId are required");
  }

  return proxyChannelManagerRequest({
    operation: "get hotel payout batch detail",
    method: "GET",
    path: channelManagerBackendPath(
      hotelId,
      `direct-booking/payout-batches/${encodeURIComponent(batchId)}`,
    ),
  });
}
