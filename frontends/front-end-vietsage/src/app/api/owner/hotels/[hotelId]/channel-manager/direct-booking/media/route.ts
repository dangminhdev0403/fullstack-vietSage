import { createBffTrace, traceBffResponse } from "@/core/http/bff-error-telemetry.server";
import type { ApiEnvelope } from "@/core/http/api-envelope";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpError } from "@/core/http/http-error";
import { httpServer } from "@/core/http/http-server";
import { parseDirectBookingMediaUploadRequest } from "@/features/channel-manager/utils/parse-direct-booking-media-upload";
import {
  executeOwnerBackendRequest,
  ownerHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "../../../../../_utils";
import { channelManagerBackendPath, readJsonBody } from "../../_backend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = {
  params: Promise<{ hotelId: string }>;
};

export async function POST(request: Request, context: Params) {
  const trace = createBffTrace(request, "upload_booking_media");
  const { hotelId } = await context.params;
  if (!hotelId) return traceBffResponse(validationErrorResponse("hotelId is required"), trace, "bff_validation");

  const parsed = await parseDirectBookingMediaUploadRequest(request);
  if ("error" in parsed) {
    return traceBffResponse(validationErrorResponse(parsed.error), trace, "bff_validation");
  }

  try {
    const result = await executeOwnerBackendRequest(
      "upload direct booking media",
      (accessToken) =>
        httpServer.request<ApiEnvelope<unknown>, unknown>(
          "POST",
          channelManagerBackendPath(hotelId, "direct-booking/media"),
          parsed.payload,
          { accessToken, timeoutMs: 60_000, requestId: trace.requestId },
        ),
      ["tenant_owner", "admin", "staff"],
    );
    if (result instanceof Response) return traceBffResponse(result, trace);
    const envelope = unwrapApiEnvelope(result);
    return traceBffResponse(successResponse(envelope.data, envelope.status, envelope.message), trace);
  } catch (error) {
    if (error instanceof HttpError) return traceBffResponse(ownerHttpErrorResponse(error), trace, "bff_upstream");
    return traceBffResponse(unknownServerErrorResponse(), trace, "bff_unhandled");
  }
}

export async function DELETE(request: Request, context: Params) {
  const trace = createBffTrace(request, "upload_booking_media");
  const { hotelId } = await context.params;
  if (!hotelId) return traceBffResponse(validationErrorResponse("hotelId is required"), trace, "bff_validation");

  const body = await readJsonBody(request);
  if (body instanceof Response) return traceBffResponse(body, trace, "bff_validation");

  try {
    const result = await executeOwnerBackendRequest(
      "delete direct booking media",
      (accessToken) =>
        httpServer.request<ApiEnvelope<unknown>, unknown>(
          "DELETE",
          channelManagerBackendPath(hotelId, "direct-booking/media"),
          body,
          { accessToken, timeoutMs: 30_000, requestId: trace.requestId },
        ),
      ["tenant_owner", "admin", "staff"],
    );
    if (result instanceof Response) return traceBffResponse(result, trace);
    const envelope = unwrapApiEnvelope(result);
    return traceBffResponse(successResponse(envelope.data, envelope.status, envelope.message), trace);
  } catch (error) {
    if (error instanceof HttpError) return traceBffResponse(ownerHttpErrorResponse(error), trace, "bff_upstream");
    return traceBffResponse(unknownServerErrorResponse(), trace, "bff_unhandled");
  }
}
