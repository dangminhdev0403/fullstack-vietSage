import { proxyOwnerKbttRequest, type KbttRouteContext } from "../_utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: KbttRouteContext) {
  const { hotelId } = await context.params;
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "GET",
    backendSubPath: "submission-config",
    label: "kbtt submission-config GET",
    defaultErrorMessage: "Không thể tải cấu hình gửi BCA.",
  });
}

export async function PATCH(request: Request, context: KbttRouteContext) {
  const { hotelId } = await context.params;
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "PATCH",
    backendSubPath: "submission-config",
    includeBody: true,
    label: "kbtt submission-config PATCH",
    defaultErrorMessage: "Không thể lưu cấu hình gửi BCA.",
  });
}
