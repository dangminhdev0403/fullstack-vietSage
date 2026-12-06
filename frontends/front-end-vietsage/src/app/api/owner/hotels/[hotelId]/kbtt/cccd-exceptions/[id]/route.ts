import { z } from "zod";
import {
  proxyOwnerKbttRequest,
  validationErrorResponse,
  type KbttRecordRouteContext,
} from "../../_utils";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: KbttRecordRouteContext) {
  const { hotelId, id } = await context.params;
  if (!z.string().trim().min(1).max(128).safeParse(id).success) {
    return validationErrorResponse("Mã ngoại lệ CCCD không hợp lệ.");
  }
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "PATCH",
    backendSubPath: `cccd-exceptions/${encodeURIComponent(id)}/approval`,
    includeBody: true,
    label: "kbtt cccd-exceptions approval PATCH",
    defaultErrorMessage: "Không thể cập nhật trạng thái duyệt ngoại lệ CCCD.",
  });
}

export async function DELETE(request: Request, context: KbttRecordRouteContext) {
  const { hotelId, id } = await context.params;
  if (!z.string().trim().min(1).max(128).safeParse(id).success) {
    return validationErrorResponse("Mã ngoại lệ CCCD không hợp lệ.");
  }
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "DELETE",
    backendSubPath: `cccd-exceptions/${encodeURIComponent(id)}`,
    includeBody: true,
    label: "kbtt cccd-exceptions DELETE",
    defaultErrorMessage: "Không thể thu hồi ngoại lệ CCCD.",
  });
}
