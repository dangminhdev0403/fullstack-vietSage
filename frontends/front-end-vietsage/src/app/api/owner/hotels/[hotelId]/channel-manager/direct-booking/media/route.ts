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
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  const parsed = await parseDirectBookingMediaUploadRequest(request);
  if ("error" in parsed) {
    return validationErrorResponse(parsed.error);
  }

  try {
    const result = await executeOwnerBackendRequest(
      "upload direct booking media",
      (accessToken) =>
        httpServer.request<ApiEnvelope<unknown>, unknown>(
          "POST",
          channelManagerBackendPath(hotelId, "direct-booking/media"),
          parsed.payload,
          { accessToken, timeoutMs: 60_000 },
        ),
      ["tenant_owner", "admin", "staff"],
    );
    if (result instanceof Response) return result;
    const envelope = unwrapApiEnvelope(result);
    return successResponse(envelope.data, envelope.status, envelope.message);
  } catch (error) {
    if (error instanceof HttpError) return ownerHttpErrorResponse(error);
    return unknownServerErrorResponse();
  }
}

export async function DELETE(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  const body = await readJsonBody(request);
  if (body instanceof Response) return body;

  try {
    const result = await executeOwnerBackendRequest(
      "delete direct booking media",
      (accessToken) =>
        httpServer.request<ApiEnvelope<unknown>, unknown>(
          "DELETE",
          channelManagerBackendPath(hotelId, "direct-booking/media"),
          body,
          { accessToken, timeoutMs: 30_000 },
        ),
      ["tenant_owner", "admin", "staff"],
    );
    if (result instanceof Response) return result;
    const envelope = unwrapApiEnvelope(result);
    return successResponse(envelope.data, envelope.status, envelope.message);
  } catch (error) {
    if (error instanceof HttpError) return ownerHttpErrorResponse(error);
    return unknownServerErrorResponse();
  }
}
