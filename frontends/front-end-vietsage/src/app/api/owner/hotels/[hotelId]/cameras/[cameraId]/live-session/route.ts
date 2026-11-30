import type { ApiEnvelope } from "@/core/http/api-envelope";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpError } from "@/core/http/http-error";
import { httpServer } from "@/core/http/http-server";
import {
  executeOwnerBackendRequest,
  ownerHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "../../../../../_utils";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ hotelId: string; cameraId: string }> };

export async function POST(request: Request, context: Context) {
  try {
    const { hotelId, cameraId } = await context.params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return validationErrorResponse("Dữ liệu yêu cầu SDP offer không hợp lệ");
    }

    const result = await executeOwnerBackendRequest(
      "owner.camera.live.create",
      (accessToken: string) =>
        httpServer.request<ApiEnvelope<unknown>, unknown>(
          "POST",
          `/hotels/${encodeURIComponent(hotelId)}/cameras/${encodeURIComponent(cameraId)}/live-sessions`,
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

export async function GET(request: Request, context: Context) {
  try {
    const { hotelId, cameraId } = await context.params;
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId");
    if (!sessionId) {
      return validationErrorResponse("Thiếu sessionId");
    }

    const result = await executeOwnerBackendRequest(
      "owner.camera.live.status",
      (accessToken: string) =>
        httpServer.request<ApiEnvelope<unknown>, undefined>(
          "GET",
          `/hotels/${encodeURIComponent(hotelId)}/cameras/${encodeURIComponent(cameraId)}/live-sessions/${encodeURIComponent(sessionId)}`,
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

export async function PATCH(request: Request, context: Context) {
  try {
    const { hotelId, cameraId } = await context.params;
    let body: { sessionId?: string } | null = null;
    try {
      body = await request.json();
    } catch {
      return validationErrorResponse("Dữ liệu gia hạn phiên không hợp lệ");
    }

    const sessionId = body?.sessionId;
    if (!sessionId) {
      return validationErrorResponse("Thiếu sessionId để gia hạn");
    }

    const result = await executeOwnerBackendRequest(
      "owner.camera.live.renew",
      (accessToken: string) =>
        httpServer.request<ApiEnvelope<unknown>, undefined>(
          "POST",
          `/hotels/${encodeURIComponent(hotelId)}/cameras/${encodeURIComponent(cameraId)}/live-sessions/${encodeURIComponent(sessionId)}/renew`,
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

export async function DELETE(request: Request, context: Context) {
  try {
    const { hotelId, cameraId } = await context.params;
    const url = new URL(request.url);
    let sessionId = url.searchParams.get("sessionId");

    if (!sessionId) {
      try {
        const body = (await request.json()) as { sessionId?: string };
        sessionId = body?.sessionId ?? null;
      } catch {
        // Ignored if sent via query param
      }
    }

    if (!sessionId) {
      return validationErrorResponse("Thiếu sessionId để đóng phiên");
    }

    const result = await executeOwnerBackendRequest(
      "owner.camera.live.close",
      (accessToken: string) =>
        httpServer.request<ApiEnvelope<unknown>, undefined>(
          "DELETE",
          `/hotels/${encodeURIComponent(hotelId)}/cameras/${encodeURIComponent(cameraId)}/live-sessions/${encodeURIComponent(sessionId)}`,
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
