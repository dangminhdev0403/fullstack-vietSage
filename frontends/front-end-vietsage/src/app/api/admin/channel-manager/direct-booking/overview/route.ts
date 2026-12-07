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
} from "../../../_utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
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
            "Chỉ Super Admin / Quản trị viên nền tảng mới có quyền xem tổng quan Web Đặt Phòng.",
        },
      },
      { status: 403 },
    );
  }

  const tokens = await readServerSessionTokens();
  if (!tokens.accessToken) {
    return unauthorizedResponse();
  }

  try {
    const { searchParams } = new URL(request.url);
    const query: Record<string, string | number> = {};
    const q = searchParams.get("q")?.trim();
    const published = searchParams.get("published")?.trim();
    const page = searchParams.get("page");
    const limit = searchParams.get("limit");

    if (q) query.q = q;
    if (published && ["ALL", "PUBLISHED", "UNPUBLISHED"].includes(published)) {
      query.published = published;
    }
    if (page && Number.isFinite(Number(page))) query.page = Number(page);
    if (limit && Number.isFinite(Number(limit))) query.limit = Number(limit);

    const result = await httpServer.request<ApiEnvelope<unknown>, unknown>(
      "GET",
      "/api/v1/channel-manager/admin/direct-booking/overview",
      undefined,
      {
        accessToken: tokens.accessToken,
        query,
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
      {
        status: envelope.status,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    if (error instanceof HttpError) {
      return httpErrorResponse(error);
    }
    return unknownServerErrorResponse(error);
  }
}
