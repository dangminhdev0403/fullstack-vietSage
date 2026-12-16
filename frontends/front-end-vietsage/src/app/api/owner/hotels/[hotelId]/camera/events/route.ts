import type { ApiEnvelope } from "@/core/http/api-envelope";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpError } from "@/core/http/http-error";
import { httpServer } from "@/core/http/http-server";
import {
  executeOwnerBackendRequest,
  ownerHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
} from "../../../../_utils";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ hotelId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { hotelId } = await context.params;
    const { searchParams } = new URL(request.url);
    const query: Record<string, string> = {};
    for (const key of ["from", "to", "roomId", "occupancyAtEvent", "limit", "page", "q", "eventOccupancy", "vacantEntryOnly"] as const) {
      const value = searchParams.get(key)?.trim();
      if (value) query[key] = value;
    }

    const result = await executeOwnerBackendRequest(
      "owner.camera.events.list",
      (accessToken) =>
        httpServer.request<ApiEnvelope<unknown>, undefined>(
          "GET",
          `/hotels/${encodeURIComponent(hotelId)}/camera/events`,
          undefined,
          { accessToken, query },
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
