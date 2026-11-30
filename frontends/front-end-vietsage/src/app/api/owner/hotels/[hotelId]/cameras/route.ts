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
} from "../../../_utils";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ hotelId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const { hotelId } = await context.params;
    const result = await executeOwnerBackendRequest(
      "owner.cameras.list",
      (accessToken) =>
        httpServer.request<ApiEnvelope<unknown>, undefined>(
          "GET",
          `/hotels/${encodeURIComponent(hotelId)}/cameras`,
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

export function POST(request: Request, context: Context) {
  return updateCameras("POST", request, context);
}

export function PATCH(request: Request, context: Context) {
  return updateCameras("PATCH", request, context);
}

async function updateCameras(method: "POST" | "PATCH", request: Request, context: Context) {
  try {
    const { hotelId } = await context.params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return validationErrorResponse("Dữ liệu cấu hình camera không hợp lệ");
    }

    const result = await executeOwnerBackendRequest(
      method === "PATCH" ? "owner.cameras.assign" : "owner.cameras.register",
      (accessToken) =>
        httpServer.request<ApiEnvelope<unknown>, unknown>(
          method,
          `/hotels/${encodeURIComponent(hotelId)}/cameras`,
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
