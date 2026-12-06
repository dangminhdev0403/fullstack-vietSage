import { proxyOwnerKbttRequest, type KbttRouteContext } from "../../_utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: KbttRouteContext) {
  const { hotelId } = await context.params;
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "GET",
    backendSubPath: "submissions/statistics",
    label: "kbtt submissions statistics GET",
    defaultErrorMessage: "Không thể tải thống kê gửi BCA.",
  });
}
