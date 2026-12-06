import { proxyOwnerKbttRequest, type KbttRouteContext } from "../_utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: KbttRouteContext) {
  const { hotelId } = await context.params;
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "GET",
    backendSubPath: "cccd-exceptions",
    forwardQuery: true,
    label: "kbtt cccd-exceptions GET",
    defaultErrorMessage: "Không thể tải danh sách ngoại lệ CCCD.",
  });
}

export async function POST(request: Request, context: KbttRouteContext) {
  const { hotelId } = await context.params;
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "POST",
    backendSubPath: "cccd-exceptions",
    includeBody: true,
    label: "kbtt cccd-exceptions POST",
    defaultErrorMessage: "Không thể thêm ngoại lệ CCCD.",
  });
}
