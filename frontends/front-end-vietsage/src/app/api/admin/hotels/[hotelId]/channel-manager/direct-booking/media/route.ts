import { NextResponse } from "next/server";
import { auth } from "@/auth";
import type { ApiEnvelope } from "@/core/http/api-envelope";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpError } from "@/core/http/http-error";
import { httpServer } from "@/core/http/http-server";
import { parseDirectBookingMediaUploadRequest } from "@/features/channel-manager/utils/parse-direct-booking-media-upload";
import { hasAppRole } from "@/libs/rbac";
import { readServerSessionTokens } from "@/libs/server-session-tokens";
import {
  httpErrorResponse,
  successResponse,
  unauthorizedResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "../../../../../_utils";
import { channelManagerBackendPath, readJsonBody } from "../../_backend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = {
  params: Promise<{ hotelId: string }>;
};

async function authorizeAdminToken(): Promise<string | Response> {
  const session = await auth();
  if (!session?.user) {
    return unauthorizedResponse();
  }
  if (!session.activeRoleCode || !hasAppRole([session.activeRoleCode], "admin")) {
    return NextResponse.json(
      {
        status: 403,
        message: "FORBIDDEN",
        data: { detail: "Chỉ quản trị viên nền tảng mới có quyền thực hiện thao tác này." },
      },
      { status: 403 },
    );
  }
  const tokens = await readServerSessionTokens();
  if (!tokens.accessToken) {
    return unauthorizedResponse();
  }
  return tokens.accessToken;
}

export async function POST(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  const tokenOrResponse = await authorizeAdminToken();
  if (tokenOrResponse instanceof Response) return tokenOrResponse;

  const parsed = await parseDirectBookingMediaUploadRequest(request);
  if ("error" in parsed) {
    return validationErrorResponse(parsed.error);
  }

  try {
    const result = await httpServer.request<ApiEnvelope<unknown>, unknown>(
      "POST",
      channelManagerBackendPath(hotelId, "direct-booking/media"),
      parsed.payload,
      { accessToken: tokenOrResponse, timeoutMs: 60_000 },
    );
    const envelope = unwrapApiEnvelope(result);
    return successResponse(envelope.data, envelope.status, envelope.message);
  } catch (error) {
    if (error instanceof HttpError) return httpErrorResponse(error);
    return unknownServerErrorResponse(error);
  }
}

export async function DELETE(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId) return validationErrorResponse("hotelId is required");

  const tokenOrResponse = await authorizeAdminToken();
  if (tokenOrResponse instanceof Response) return tokenOrResponse;

  const body = await readJsonBody(request);
  if (body instanceof Response) return body;

  try {
    const result = await httpServer.request<ApiEnvelope<unknown>, unknown>(
      "DELETE",
      channelManagerBackendPath(hotelId, "direct-booking/media"),
      body,
      { accessToken: tokenOrResponse, timeoutMs: 30_000 },
    );
    const envelope = unwrapApiEnvelope(result);
    return successResponse(envelope.data, envelope.status, envelope.message);
  } catch (error) {
    if (error instanceof HttpError) return httpErrorResponse(error);
    return unknownServerErrorResponse(error);
  }
}
