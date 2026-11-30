import type { ApiEnvelope } from "@/core/http/api-envelope";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpError } from "@/core/http/http-error";
import { httpServer } from "@/core/http/http-server";
import {
  executeOwnerBackendRequest,
  ownerHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
} from "../../../../../../_utils";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ hotelId: string; eventId: string }> };

export async function POST(_request: Request, context: Context) {
  try {
    const { hotelId, eventId } = await context.params;

    const result = await executeOwnerBackendRequest(
      "owner.camera.events.photo_ticket",
      (accessToken: string) =>
        httpServer.request<ApiEnvelope<{ ticket: string }>, undefined>(
          "POST",
          `/hotels/${encodeURIComponent(hotelId)}/camera/events/${encodeURIComponent(eventId)}/photo-ticket`,
          undefined,
          { accessToken },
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
