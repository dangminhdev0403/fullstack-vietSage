import { NextResponse } from "next/server";
import type { Session } from "next-auth";

import { auth } from "@/auth";
import { runtimeConsole } from "@/core/logging/runtime-console";
import { HttpError } from "@/core/http/http-error";
import { recordBffErrorTelemetry } from "@/core/http/bff-error-telemetry.server";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/core/http/request-id";
import { refreshAndSaveSessionTokens } from "@/libs/auth-session-refresh";
import { readServerSessionTokens } from "@/libs/server-session-tokens";
import { resolveWorkspacePersona } from "@/features/workspace/config/workspace-registry";

type SessionTokenMetadata = {
  accessToken: string | null;
  refreshToken: string | null;
  accessTokenExpiresAt: number | null;
};

type AuthTokens = { accessToken: string; refreshToken: string | null };
type BackendRequest<T> = (accessToken: string) => Promise<T>;

export type BffErrorContext = {
  requestId?: string | null;
  operation?: string;
  method?: string;
  rawUrl?: string;
  errorCode?: string;
};

const REFRESH_EARLY_MS = 30_000;

function shouldRefresh(tokens: SessionTokenMetadata, session: Session | null): boolean {
  if (!tokens.refreshToken) return false;
  if (!tokens.accessToken || session?.authError) return true;
  return typeof tokens.accessTokenExpiresAt === "number"
    ? Date.now() >= tokens.accessTokenExpiresAt - REFRESH_EARLY_MS
    : false;
}

async function getHotelOpsAuthTokens(): Promise<AuthTokens | NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { status: 401, message: "UNAUTHORIZED", data: { detail: "Access token is required" } },
      { status: 401 },
    );
  }

  const persona = session.activeRoleCode
    ? resolveWorkspacePersona(session.activeRoleCode)
    : null;
  if (!persona) {
    return NextResponse.json(
      { status: 403, message: "FORBIDDEN", data: { detail: "Không có quyền truy cập." } },
      { status: 403 },
    );
  }

  const tokens = await readServerSessionTokens();
  if (shouldRefresh(tokens, session)) {
    try {
      const refreshed = await refreshAndSaveSessionTokens(tokens.refreshToken!);
      return { accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken };
    } catch (error) {
      console.warn("[API_AUTH] hotel_ops_initial_refresh_failed", {
        errorMessage: error instanceof Error ? error.message : "Unknown refresh error",
      });
    }
  }

  if (!tokens.accessToken || session.authError) {
    return NextResponse.json(
      { status: 401, message: "UNAUTHORIZED", data: { detail: "Access token is required" } },
      { status: 401 },
    );
  }

  return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
}

export async function executeHotelOpsBackendRequest<T>(
  operationName: string,
  request: BackendRequest<T>,
): Promise<T | NextResponse> {
  const sessionTokens = await getHotelOpsAuthTokens();
  if (sessionTokens instanceof NextResponse) return sessionTokens;

  try {
    return await request(sessionTokens.accessToken);
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 401 || !sessionTokens.refreshToken) {
      throw error;
    }

    runtimeConsole.info("[API_AUTH] 401_hotel_ops_refresh_retry", { operationName });
    const refreshed = await refreshAndSaveSessionTokens(sessionTokens.refreshToken).catch((refreshError: unknown) => {
      if (refreshError instanceof HttpError) throw refreshError;
      console.warn("[API_AUTH] 401_hotel_ops_refresh_failed", {
        operationName,
        errorMessage: refreshError instanceof Error ? refreshError.message : "Unknown refresh error",
      });
      throw error;
    });
    return request(refreshed.accessToken);
  }
}

export function validationErrorResponse(detail: string, context?: BffErrorContext) {
  const requestId = resolveRequestId(
    context?.requestId ? { [REQUEST_ID_HEADER]: context.requestId } : undefined,
  );
  recordBffErrorTelemetry({
    requestId,
    origin: "bff_validation",
    operation: context?.operation ?? "bff_validation",
    method: context?.method,
    rawUrl: context?.rawUrl,
    status: 400,
    errorCode: context?.errorCode ?? "VALIDATION_ERROR",
  });
  return NextResponse.json(
    { status: 400, message: "VALIDATION_ERROR", data: { detail, requestId } },
    { status: 400, headers: { [REQUEST_ID_HEADER]: requestId } },
  );
}

export function successResponse<T>(
  data: T,
  status = 200,
  message = "OK",
  requestId?: string | null,
) {
  const headers = new Headers();
  if (requestId) {
    headers.set(REQUEST_ID_HEADER, resolveRequestId({ [REQUEST_ID_HEADER]: requestId }));
  }
  return NextResponse.json({ status, error: null, message, data }, { status, headers });
}

export function hotelOpsHttpErrorResponse(error: HttpError, context?: BffErrorContext) {
  const headers = new Headers();
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 502;
  const retryAfter = error.headers?.get("retry-after");
  if (retryAfter) headers.set("Retry-After", retryAfter);
  const requestId = resolveRequestId({ [REQUEST_ID_HEADER]: context?.requestId ?? error.requestId });
  headers.set(REQUEST_ID_HEADER, requestId);

  recordBffErrorTelemetry({
    requestId,
    origin: "bff_upstream",
    operation: context?.operation ?? "hotel_ops_proxy",
    method: context?.method,
    rawUrl: context?.rawUrl ?? error.requestUrl,
    status,
  });

  if (error.status === 403) {
    return NextResponse.json(
      {
        status: 403,
        message: "FORBIDDEN",
        data: { detail: "Không có quyền thực hiện thao tác này.", requestId },
      },
      { status: 403, headers },
    );
  }

  if (error.status === 404) {
    return NextResponse.json(
      {
        status: 404,
        message: "NOT_FOUND",
        data: { detail: "Không tìm thấy dữ liệu trong phạm vi khách sạn.", requestId },
      },
      { status: 404, headers },
    );
  }

  return NextResponse.json(
    error.data ?? {
      status,
      message: error.message,
      data: { detail: "Không thể xử lý yêu cầu lúc này. Vui lòng thử lại sau.", requestId },
    },
    { status, headers },
  );
}

export function unknownServerErrorResponse(_error?: unknown, context?: BffErrorContext) {
  const requestId = resolveRequestId(
    context?.requestId ? { [REQUEST_ID_HEADER]: context.requestId } : undefined,
  );
  recordBffErrorTelemetry({
    requestId,
    origin: "bff_unhandled",
    operation: context?.operation ?? "hotel_ops_unhandled",
    method: context?.method,
    rawUrl: context?.rawUrl,
    status: 500,
    errorCode: "INTERNAL_SERVER_ERROR",
  });
  return NextResponse.json(
    { status: 500, message: "INTERNAL_SERVER_ERROR", data: { requestId } },
    { status: 500, headers: { [REQUEST_ID_HEADER]: requestId } },
  );
}
