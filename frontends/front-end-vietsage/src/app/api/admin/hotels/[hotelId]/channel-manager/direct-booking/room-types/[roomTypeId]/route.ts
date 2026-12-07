import {
  channelManagerBackendPath,
  proxyAdminChannelManagerRequest,
  readJsonBody,
  validationErrorResponse,
} from "../../../_backend";

type Params = {
  params: Promise<{ hotelId: string; roomTypeId: string }>;
};

export async function PATCH(request: Request, context: Params) {
  const { hotelId, roomTypeId } = await context.params;
  if (!hotelId || !roomTypeId) {
    return validationErrorResponse("hotelId and roomTypeId are required");
  }

  const body = await readJsonBody(request);
  if (body instanceof Response) return body;

  return proxyAdminChannelManagerRequest({
    operation: "admin update direct booking room type",
    method: "PATCH",
    path: channelManagerBackendPath(
      hotelId,
      `direct-booking/room-types/${encodeURIComponent(roomTypeId)}`,
    ),
    body,
  });
}
