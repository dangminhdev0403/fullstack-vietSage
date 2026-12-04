import {
  channelManagerBackendPath,
  proxyAdminChannelManagerRequest,
  validationErrorResponse,
} from "../../_backend";

type Params = {
  params: Promise<{ hotelId: string }>;
};

export async function GET(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  return proxyAdminChannelManagerRequest({
    operation: "admin list OTA bookings",
    method: "GET",
    path: channelManagerBackendPath(hotelId, "channex/ota-bookings"),
    query: Object.fromEntries(new URL(request.url).searchParams),
  });
}
