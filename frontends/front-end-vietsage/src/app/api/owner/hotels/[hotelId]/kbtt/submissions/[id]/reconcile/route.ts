import { z } from "zod";
import {
  proxyOwnerKbttRequest,
  validationErrorResponse,
  type KbttRecordRouteContext,
} from "../../../_utils";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: KbttRecordRouteContext) {
  const { hotelId, id } = await context.params;
  if (!z.string().trim().min(1).max(128).safeParse(id).success) {
    return validationErrorResponse("Mã hồ sơ không hợp lệ.");
  }
  return proxyOwnerKbttRequest({
    request,
    hotelId,
    method: "POST",
    backendSubPath: `submissions/${encodeURIComponent(id)}/reconcile`,
    includeBody: true,
    label: "kbtt submission reconcile POST",
    defaultErrorMessage: "Không thể đối soát thủ công hồ sơ BCA.",
  });
}
