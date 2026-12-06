import { proxyOwnerKbttRequest, type KbttRouteContext } from "../_utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: KbttRouteContext) {
  const { hotelId } = await context.params;
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "GET",
    backendSubPath: "submissions",
    forwardQuery: true,
    label: "kbtt submissions GET",
    defaultErrorMessage: "Không thể tải lịch sử gửi BCA.",
  });
}
