import { NextResponse } from "next/server";
import type { Session } from "next-auth";

import { auth } from "@/auth";
import { runtimeConsole } from "@/core/logging/runtime-console";
import { HttpError } from "@/core/http/http-error";
import { refreshAndSaveSessionTokens } from "@/libs/auth-session-refresh";
import type { UserRole } from "@/libs/auth";
import { hasAppRole } from "@/libs/rbac";
import { readServerSessionTokens } from "@/libs/server-session-tokens";

type OwnerAuthTokens = {
  accessToken: string;
  refreshToken: string | null;
};

type OwnerSessionTokenMetadata = {
  accessToken: string | null;
  refreshToken: string | null;
  accessTokenExpiresAt: number | null;
};

type OwnerBackendRequest<T> = (accessToken: string) => Promise<T>;

const OWNER_API_REFRESH_EARLY_MS = 30_000;

function shouldRefreshOwnerSession(tokens: OwnerSessionTokenMetadata, session: Session | null): boolean {
  if (!tokens.refreshToken) {
    return false;
  }

  if (!tokens.accessToken || session?.authError) {
    return true;
  }

  if (typeof tokens.accessTokenExpiresAt !== "number") {
    return false;
  }

  return Date.now() >= tokens.accessTokenExpiresAt - OWNER_API_REFRESH_EARLY_MS;
}

export async function getOwnerAuthTokens(
  allowedRoles: readonly UserRole[] = ["tenant_owner", "admin"],
): Promise<OwnerAuthTokens | NextResponse> {
  const session = await auth();

  if (!session?.user) {
    return NextResponse.json(
      { status: 401, message: "UNAUTHORIZED", data: { detail: "Access token is required" } },
      { status: 401 },
    );
  }

  const hasAllowedRole =
    Boolean(session.activeRoleCode) &&
    allowedRoles.some((role) => hasAppRole([session.activeRoleCode!], role));

  if (!hasAllowedRole) {
    return NextResponse.json(
      { status: 403, message: "FORBIDDEN", data: { detail: "Không có quyền truy cập." } },
      { status: 403 },
    );
  }

  const tokens = await readServerSessionTokens();

  if (shouldRefreshOwnerSession(tokens, session)) {
    try {
      const refreshedTokens = await refreshAndSaveSessionTokens(tokens.refreshToken!);
      return {
        accessToken: refreshedTokens.accessToken,
        refreshToken: refreshedTokens.refreshToken,
      };
    } catch (error) {
      console.warn("[API_AUTH] owner_initial_refresh_failed", {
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

export async function getOwnerAccessToken(
  allowedRoles: readonly UserRole[] = ["tenant_owner", "admin"],
): Promise<string | NextResponse> {
  const ownerAuth = await getOwnerAuthTokens(allowedRoles);
  if (ownerAuth instanceof NextResponse) return ownerAuth;

  return ownerAuth.accessToken;
}

export async function executeOwnerBackendRequest<T>(
  _operationName: string,
  request: OwnerBackendRequest<T>,
  allowedRoles: readonly UserRole[] = ["tenant_owner", "admin"],
): Promise<T | NextResponse> {
  const ownerAuth = await getOwnerAuthTokens(allowedRoles);
  if (ownerAuth instanceof NextResponse) return ownerAuth;

  try {
    return await request(ownerAuth.accessToken);
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 401 || !ownerAuth.refreshToken) {
      throw error;
    }

    runtimeConsole.info("[API_AUTH] 401_owner_refresh_retry", { operationName: _operationName });

    try {
      const refreshedTokens = await refreshAndSaveSessionTokens(ownerAuth.refreshToken);
      return await request(refreshedTokens.accessToken);
    } catch (refreshError) {
      if (refreshError instanceof HttpError) {
        throw refreshError;
      }

      console.warn("[API_AUTH] 401_owner_refresh_failed", {
        operationName: _operationName,
        errorMessage: refreshError instanceof Error ? refreshError.message : "Unknown refresh error",
      });

      throw error;
    }
  }
}

export function validationErrorResponse(detail: string) {
  return NextResponse.json(
    { status: 400, message: "VALIDATION_ERROR", data: { detail } },
    { status: 400 },
  );
}

export function successResponse<TData>(data: TData, status = 200, message = "OK") {
  return NextResponse.json({ status, error: null, message, data }, { status });
}

export function ownerHttpErrorResponse(error: HttpError) {
  if (error.status === 403) {
    return NextResponse.json(
      { status: 403, message: "FORBIDDEN", data: { detail: "Không có quyền truy cập." } },
      { status: 403 },
    );
  }

  if (error.status === 404) {
    return NextResponse.json(
      {
        status: 404,
        message: "NOT_FOUND",
        data: { detail: "Không tìm thấy khách sạn hoặc bạn không có quyền truy cập." },
      },
      { status: 404 },
    );
  }

  return NextResponse.json(
    error.data ?? {
      status: error.status,
      message: error.message,
      data: { detail: "Không thể xử lý yêu cầu lúc này. Vui lòng thử lại sau." },
    },
    { status: error.status },
  );
}

export function unknownServerErrorResponse() {
  return NextResponse.json(
    {
      status: 500,
      message: "INTERNAL_SERVER_ERROR",
      data: { detail: "Hệ thống đang gặp sự cố tạm thời. Vui lòng thử lại sau." },
    },
    { status: 500 },
  );
}
