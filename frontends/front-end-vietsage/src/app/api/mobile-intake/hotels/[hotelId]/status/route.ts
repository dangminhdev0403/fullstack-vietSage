import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpError } from "@/core/http/http-error";
import { httpServer } from "@/core/http/http-server";
import { readServerSessionTokens } from "@/libs/server-session-tokens";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ hotelId: string }> };

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

function jsonNoStore(data: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(data, {
    status,
    headers: { ...NO_STORE_HEADERS, ...(extraHeaders ?? {}) },
  });
}

async function resolveAccessToken(request: Request): Promise<string | null> {
  const bearer = /^Bearer\s+([^\s]+)$/i
    .exec(request.headers.get("authorization") ?? "")?.[1]
    ?.trim();
  if (bearer) return bearer;

  const session = await auth();
  if (!session?.user || session.authError) return null;

  const tokens = await readServerSessionTokens(request);
  if (!tokens.accessToken || tokens.authError) return null;
  return tokens.accessToken;
}

function unwrapBackendPayload(raw: unknown): unknown {
  if (
    raw &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    typeof (raw as Record<string, unknown>).status === "number" &&
    typeof (raw as Record<string, unknown>).message === "string" &&
    "data" in raw
  ) {
    return unwrapApiEnvelope<unknown>(raw).data;
  }
  return raw;
}

function extractCleanMessage(obj: Record<string, unknown> | null | undefined): string | undefined {
  if (!obj || typeof obj !== "object") return undefined;
  const candidate = obj.detail ?? obj.message;
  const text =
    typeof candidate === "string"
      ? candidate.trim()
      : Array.isArray(candidate)
        ? candidate
            .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            .map((item) => item.trim())
            .join("; ")
        : undefined;
  if (!text) return undefined;
  if (/^[A-Z0-9_]+$/.test(text)) return undefined;

  const lower = text.toLowerCase();
  if (
    lower === "unauthorized" ||
    lower === "forbidden" ||
    lower === "bad request" ||
    lower === "not found" ||
    lower === "unprocessable entity" ||
    lower === "internal server error" ||
    lower.includes("prisma") ||
    lower.includes("postgres") ||
    lower.includes("does not exist") ||
    lower.includes("exception")
  ) {
    return undefined;
  }
  return text;
}

function defaultMessageForStatus(status: number): string {
  switch (status) {
    case 401:
      return "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.";
    case 403:
      return "Tài khoản không có quyền kiểm tra trạng thái của khách sạn này.";
    case 404:
      return "Không tìm thấy khách sạn yêu cầu.";
    case 429:
      return "Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau ít giây.";
    default:
      return "Không thể kiểm tra trạng thái nhận dữ liệu tại quầy lễ tân.";
  }
}

function defaultCodeForStatus(status: number): string {
  switch (status) {
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 429:
      return "RATE_LIMITED";
    default:
      return "INVALID_REQUEST";
  }
}

function formatBackendError(error: unknown) {
  if (!(error instanceof HttpError) || error.status === 0 || error.status === 408 || error.status >= 500) {
    return jsonNoStore(
      {
        error: "MOBILE_INTAKE_UNAVAILABLE",
        message: "Máy chủ VietSage tạm thời bận hoặc chưa phản hồi. Vui lòng thử lại sau ít giây.",
      },
      503,
    );
  }

  const response =
    error.data && typeof error.data === "object" && !Array.isArray(error.data)
      ? (error.data as Record<string, unknown>)
      : null;
  const inner =
    response &&
    "data" in response &&
    response.data &&
    typeof response.data === "object" &&
    !Array.isArray(response.data)
      ? (response.data as Record<string, unknown>)
      : response;

  const code =
    (inner && typeof inner.code === "string" && inner.code.trim()) ||
    (inner && typeof inner.error === "string" && /^[A-Z0-9_]+$/.test(inner.error) && inner.error) ||
    (response && typeof response.error === "string" && /^[A-Z0-9_]+$/.test(response.error) && response.error) ||
    (response && typeof response.message === "string" && /^[A-Z0-9_]+$/.test(response.message) && response.message) ||
    defaultCodeForStatus(error.status);

  const message =
    extractCleanMessage(inner) ??
    extractCleanMessage(response) ??
    defaultMessageForStatus(error.status);

  const retryAfter = error.headers?.get("retry-after");
  return jsonNoStore(
    { error: code, message },
    error.status,
    retryAfter ? { "Retry-After": retryAfter } : undefined,
  );
}

export async function GET(request: Request, context: Context) {
  const accessToken = await resolveAccessToken(request);
  if (!accessToken) {
    return jsonNoStore(
      { error: "UNAUTHORIZED", message: "Yêu cầu đăng nhập để kiểm tra trạng thái nhận dữ liệu." },
      401,
    );
  }

  const { hotelId } = await context.params;
  const trimmedHotelId = hotelId?.trim();
  if (!trimmedHotelId) {
    return jsonNoStore(
      { error: "INVALID_REQUEST", message: "Thiếu mã khách sạn." },
      400,
    );
  }

  try {
    const raw = await httpServer.get<unknown>(
      `/mobile-intake/hotels/${encodeURIComponent(trimmedHotelId)}/status`,
      { accessToken },
    );
    return jsonNoStore(unwrapBackendPayload(raw), 200);
  } catch (error) {
    return formatBackendError(error);
  }
}
