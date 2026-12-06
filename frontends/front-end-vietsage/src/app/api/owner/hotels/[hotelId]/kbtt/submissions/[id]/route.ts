import { z } from "zod";
import {
  proxyOwnerKbttRequest,
  validationErrorResponse,
  type KbttRecordRouteContext,
} from "../../_utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: KbttRecordRouteContext) {
  const { hotelId, id } = await context.params;
  if (!z.string().trim().min(1).max(128).safeParse(id).success) {
    return validationErrorResponse("Mã hồ sơ không hợp lệ.");
  }
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "GET",
    backendSubPath: `submissions/${encodeURIComponent(id)}`,
    label: "kbtt submission detail GET",
    defaultErrorMessage: "Không thể tải chi tiết hồ sơ gửi BCA.",
  });
}
