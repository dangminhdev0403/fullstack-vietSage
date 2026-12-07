import {
  channelManagerBackendPath,
  proxyAdminChannelManagerRequest,
  readJsonBody,
  validationErrorResponse,
} from "../../_backend";

type Params = {
  params: Promise<{ hotelId: string }>;
};

export async function GET(_request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  return proxyAdminChannelManagerRequest({
    operation: "admin get direct booking config",
    method: "GET",
    path: channelManagerBackendPath(hotelId, "direct-booking/config"),
  });
}

export async function PUT(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  const body = await readJsonBody(request);
  if (body instanceof Response) return body;

  return proxyAdminChannelManagerRequest({
    operation: "admin update direct booking config",
    method: "PUT",
    path: channelManagerBackendPath(hotelId, "direct-booking/config"),
    body,
  });
}
