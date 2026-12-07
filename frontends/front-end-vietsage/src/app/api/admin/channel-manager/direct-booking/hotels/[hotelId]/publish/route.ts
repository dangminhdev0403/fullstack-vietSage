import { NextResponse } from "next/server";
import { auth } from "@/auth";
import type { ApiEnvelope } from "@/core/http/api-envelope";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpError } from "@/core/http/http-error";
import { httpServer } from "@/core/http/http-server";
import { readServerSessionTokens } from "@/libs/server-session-tokens";
import { hasAppRole } from "@/libs/rbac";
import {
  httpErrorResponse,
  unauthorizedResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "../../../../../_utils";

type Params = {
  params: Promise<{ hotelId: string }>;
};

export async function PATCH(request: Request, context: Params) {
  const session = await auth();
  if (!session?.user) {
    return unauthorizedResponse();
  }

  if (
    !session.activeRoleCode ||
    !hasAppRole([session.activeRoleCode], "admin")
  ) {
    return NextResponse.json(
      {
        status: 403,
        message: "FORBIDDEN",
        data: {
          detail:
            "Chỉ Super Admin / Quản trị viên nền tảng mới có quyền bật/tắt trạng thái mở bán Web Đặt Phòng.",
        },
      },
      { status: 403 },
    );
  }

  const tokens = await readServerSessionTokens();
  if (!tokens.accessToken) {
    return unauthorizedResponse();
  }

  const { hotelId } = await context.params;
  if (!hotelId) {
    return validationErrorResponse("hotelId is required");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return validationErrorResponse("Invalid JSON payload");
  }

  try {
    const result = await httpServer.request<ApiEnvelope<unknown>, unknown>(
      "PATCH",
      `/api/v1/channel-manager/admin/direct-booking/hotels/${encodeURIComponent(hotelId)}/publish`,
      body,
      {
        accessToken: tokens.accessToken,
        timeoutMs: 60_000,
      },
    );

    const envelope = unwrapApiEnvelope(result);
    return NextResponse.json(
      {
        status: envelope.status,
        error: null,
        message: envelope.message,
        data: envelope.data,
      },
      { status: envelope.status },
    );
  } catch (error) {
    if (error instanceof HttpError) {
      return httpErrorResponse(error);
    }
    return unknownServerErrorResponse(error);
  }
}
