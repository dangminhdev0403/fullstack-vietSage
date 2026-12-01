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

export async function GET(_request: Request, context: Context) {
  try {
    const { hotelId } = await context.params;
    const result = await executeOwnerBackendRequest(
      "owner.camera.telegramRoute.get",
      (accessToken) =>
        httpServer.request<ApiEnvelope<unknown>, undefined>(
          "GET",
          `/hotels/${encodeURIComponent(hotelId)}/camera/telegram-route`,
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

export async function PUT(request: Request, context: Context) {
  try {
    const { hotelId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const result = await executeOwnerBackendRequest(
      "owner.camera.telegramRoute.upsert",
      (accessToken) =>
        httpServer.request<ApiEnvelope<unknown>, unknown>(
          "PUT",
          `/hotels/${encodeURIComponent(hotelId)}/camera/telegram-route`,
          body,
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
