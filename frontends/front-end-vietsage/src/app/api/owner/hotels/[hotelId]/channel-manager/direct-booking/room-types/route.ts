import {
  channelManagerBackendPath,
  proxyChannelManagerRequest,
  validationErrorResponse,
} from "../../_backend";

type Params = {
  params: Promise<{ hotelId: string }>;
};

export async function GET(_request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  return proxyChannelManagerRequest({
    operation: "get direct booking room types",
    method: "GET",
    path: channelManagerBackendPath(hotelId, "direct-booking/room-types"),
  });
}
