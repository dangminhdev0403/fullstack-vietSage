import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpClient } from "@/core/http/http-client";
import { HttpError } from "@/core/http/http-error";
import type {
  AuthProfileData,
  AuthAccessibleHotel,
  AuthActiveRole,
  AuthTenant,
  AuthTokensData,
  AuthLoginRequest,
  AuthRefreshRequest,
  ScannerExchangeRequest,
  ScannerRefreshRequest,
  ScannerTokenData,
  ScannerWebTicketData,
  ScannerRestoreData,
  ScannerRestoreRequest,
} from "@/features/auth/types/auth-contract";
import { computeTokenExpiryEpochMs } from "@/features/auth/utils/token-ttl";

import type {
  AuthLoginResponseEnvelope,
  AuthMeResponseEnvelope,
  AuthLogoutResponseEnvelope,
  AuthRefreshResponseEnvelope,
} from "@/features/auth/types/auth-contract";

export type AuthServiceOptions = {
  baseUrl: string;
  timeoutMs?: number;
};

export type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
  tokenType: string;
  accessTtl: string;
  refreshTtl: string;
};

export type AuthIdentity = {
  id: string;
  email: string;
  fullName: string;
  status: string;
  roles: string[];
  activeRole: AuthActiveRole;
  menus: string[];
  permissions: string[];
  tenants: AuthTenant[];
  accessibleHotels: AuthAccessibleHotel[];
};

export type AuthLoginResult = {
  identity: AuthIdentity;
  tokens: AuthTokens;
};

type ScannerRestoreResult = {
  identity: AuthIdentity;
  tokens: Pick<AuthTokens, "accessToken" | "refreshToken" | "accessTokenExpiresAt">;
};

export type AuthMeResult = {
  identity: AuthIdentity;
  tokens: AuthTokens;
};

export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "UNAUTHORIZED"
  | "NETWORK_ERROR"
  | "UNKNOWN";

export class AuthServiceError extends Error {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode, message: string) {
    super(message);
    this.name = "AuthServiceError";
    this.code = code;
  }
}

function toAuthTokens(payload: AuthTokensData): AuthTokens {
  return {
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken,
    accessTokenExpiresAt: computeTokenExpiryEpochMs(payload.accessTtl),
    tokenType: payload.tokenType,
    accessTtl: payload.accessTtl,
    refreshTtl: payload.refreshTtl,
  };
}

function toAuthIdentity(payload: AuthProfileData): AuthIdentity {
  const roles = payload.roles ?? [];

  return {
    id: payload.id,
    email: payload.email,
    fullName: payload.fullName,
    status: payload.status,
    roles,
    activeRole: payload.activeRole,
    menus: payload.menus ?? [],
    permissions: payload.permissions ?? [],
    tenants: payload.tenants ?? [],
    accessibleHotels: payload.accessibleHotels ?? [],
  };
}

function toAuthServiceError(error: unknown): AuthServiceError {
  if (error instanceof AuthServiceError) {
    return error;
  }

  if (error instanceof HttpError) {
    if (error.status === 400 || error.status === 401) {
      return new AuthServiceError("INVALID_CREDENTIALS", "Invalid credentials");
    }

    if (error.status === 403) {
      return new AuthServiceError("UNAUTHORIZED", "Unauthorized request");
    }

    if (error.status === 0 || error.status === 408) {
      return new AuthServiceError("NETWORK_ERROR", "Network request failed");
    }
  }

  if (error instanceof Error) {
    return new AuthServiceError("UNKNOWN", error.message);
  }

  return new AuthServiceError("UNKNOWN", "Unexpected auth service error");
}

export type ScannerContextHotel = {
  id: string;
  code: string;
  name: string;
  enabledFeatures: string[];
  canUseScanner: boolean;
  canUseCamera: boolean;
  bound: boolean;
  online: boolean;
  boundByCurrentSession: boolean;
  boundByEmail: string | null;
  boundByRoleName: string | null;
};

export type ScannerAccountContextData = {
  userId: string;
  sessionId: string;
  email: string;
  fullName: string;
  roleCode: string;
  roleName: string;
  trustedWebHandoff: boolean;
  hotels: ScannerContextHotel[];
};

export type ScannerLoginData = ScannerTokenData & ScannerAccountContextData;

export type ScannerBindWorkstationData = {
  token: string;
  hotelId: string;
  hotelName: string;
  workstationId: string;
  enabledFeatures: string[];
};

export function scannerAuthError(error: unknown): {
  status: number;
  code: string;
  detailMessage?: string;
  extra?: Record<string, unknown>;
} {
  if (!(error instanceof HttpError) || error.status === 0 || error.status === 408 || error.status >= 500) {
    return {
      status: 503,
      code: "SCANNER_AUTH_UNAVAILABLE",
      detailMessage: "Máy chủ VietSage tạm thời bận hoặc chưa phản hồi. Vui lòng thử lại sau ít giây.",
    };
  }
  if (error.status === 429) {
    return {
      status: 429,
      code: "RATE_LIMITED",
      detailMessage: "Bạn thử quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.",
    };
  }
  const response = error.data as Record<string, unknown> | null | undefined;
  const inner =
    response && typeof response === "object" && "data" in response && response.data && typeof response.data === "object"
      ? (response.data as Record<string, unknown>)
      : response;
  const extractMessage = (obj: Record<string, unknown> | null | undefined): string | undefined => {
    if (!obj || typeof obj !== "object") return undefined;
    const raw = obj.message;
    const joined =
      typeof raw === "string"
        ? raw.trim()
        : Array.isArray(raw)
          ? raw
              .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
              .map((item) => item.trim())
              .join("; ")
          : undefined;
    if (!joined) return undefined;
    if (/^[A-Z0-9_]+$/.test(joined)) return undefined;
    const lower = joined.toLowerCase();
    if (
      lower === "unauthorized" ||
      lower === "forbidden" ||
      lower === "bad request" ||
      lower === "not found" ||
      lower === "internal server error" ||
      lower.includes("prisma") ||
      lower.includes("postgres") ||
      lower.includes("does not exist")
    ) {
      return undefined;
    }
    return joined;
  };
  const code =
    inner && typeof inner.code === "string"
      ? inner.code
      : response && typeof response.message === "string" && /^[A-Z0-9_]+$/.test(response.message)
        ? response.message
        : "SCANNER_AUTH_FAILED";
  const rawMessage = extractMessage(inner) ?? extractMessage(response);
  const extra: Record<string, unknown> = {};
  if (inner && typeof inner.boundByEmail === "string") extra.boundByEmail = inner.boundByEmail;
  if (inner && typeof inner.boundByRoleName === "string") extra.boundByRoleName = inner.boundByRoleName;
  return {
    status: error.status,
    code,
    ...(rawMessage ? { detailMessage: rawMessage } : {}),
    ...(Object.keys(extra).length ? { extra } : {}),
  };
}

export class AuthService {
  private readonly httpClient: HttpClient;

  constructor(options: AuthServiceOptions) {
    this.httpClient = new HttpClient({
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
    });
  }

  async login(credentials: AuthLoginRequest): Promise<AuthLoginResult> {
    try {
      const loginPayload = await this.httpClient.request<
        AuthLoginResponseEnvelope,
        AuthLoginRequest
      >({
        method: "POST",
        path: "/auth/login",
        body: credentials,
        isPublic: true,
      });

      const loginEnvelope = unwrapApiEnvelope<AuthTokensData>(loginPayload);
      const tokens = toAuthTokens(loginEnvelope.data);
      const identity = await this.me(tokens);

      return {
        identity: identity.identity,
        tokens: identity.tokens,
      };
    } catch (error) {
      throw toAuthServiceError(error);
    }
  }

  async refresh(refreshToken: string, idempotencyKey: string): Promise<AuthTokens> {
    return this.requestRefresh(refreshToken, idempotencyKey);
  }

  private async requestRefresh(
    refreshToken: string,
    idempotencyKey: string,
  ): Promise<AuthTokens> {
    try {
      const refreshPayload = await this.httpClient.request<
        AuthRefreshResponseEnvelope,
        AuthRefreshRequest
      >({
        method: "POST",
        path: "/auth/refresh",
        body: { refreshToken },
        headers: { "Idempotency-Key": idempotencyKey },
        isPublic: true,
      });
      const refreshEnvelope = unwrapApiEnvelope<AuthTokensData>(refreshPayload);
      const tokens = toAuthTokens(refreshEnvelope.data);
      return tokens;
    } catch (error) {
      throw toAuthServiceError(error);
    }
  }

  async logout(accessToken: string): Promise<boolean> {
    try {
      const logoutPayload = await this.httpClient.request<AuthLogoutResponseEnvelope>({
        method: "POST",
        path: "/auth/logout",
        accessToken,
      });

      const envelope = unwrapApiEnvelope<{ success?: boolean }>(logoutPayload);
      return envelope.data.success === true;
    } catch {
      return false;
    }
  }

  async me(tokens: AuthTokens): Promise<AuthMeResult> {
    const identity = await this.getProfile(tokens.accessToken);

    return {
      identity,
      tokens,
    };
  }

  async getProfile(accessToken: string): Promise<AuthIdentity> {
    try {
      const mePayload = await this.httpClient.request<AuthMeResponseEnvelope>({
        method: "GET",
        path: "/auth/me",
        accessToken,
      });

      const meEnvelope = unwrapApiEnvelope<AuthProfileData>(mePayload);
      return toAuthIdentity(meEnvelope.data);
    } catch (error) {
      throw toAuthServiceError(error);
    }
  }

  async exchangeScannerAccount(req: ScannerExchangeRequest): Promise<ScannerTokenData> {
    const payload = await this.httpClient.request<{ data: ScannerTokenData }, ScannerExchangeRequest>({
      method: "POST",
      path: "/auth/scanner/account/exchange",
      body: req,
      isPublic: true,
    });
    return unwrapApiEnvelope<ScannerTokenData>(payload).data;
  }

  async refreshScannerAccount(
    req: ScannerRefreshRequest,
    idempotencyKey?: string,
  ): Promise<ScannerTokenData> {
    const payload = await this.httpClient.request<{ data: ScannerTokenData }, ScannerRefreshRequest>({
      method: "POST",
      path: "/auth/scanner/account/refresh",
      body: req,
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      isPublic: true,
    });
    return unwrapApiEnvelope<ScannerTokenData>(payload).data;
  }

  async logoutScannerAccount(accessToken: string): Promise<boolean> {
    const payload = await this.httpClient.request<{ data: { success: boolean } }>({
      method: "DELETE",
      path: "/auth/scanner/account",
      accessToken,
    });
    return unwrapApiEnvelope<{ success?: boolean }>(payload).data.success === true;
  }

  async createScannerWebTicket(accessToken: string): Promise<ScannerWebTicketData> {
    const payload = await this.httpClient.request<{ data: ScannerWebTicketData }>({
      method: "POST",
      path: "/auth/scanner/account/web-ticket",
      accessToken,
    });
    return unwrapApiEnvelope<ScannerWebTicketData>(payload).data;
  }

  async restoreScannerSession(ticket: string, consentProof: string): Promise<ScannerRestoreResult> {
    try {
      const payload = await this.httpClient.request<
        { data: ScannerRestoreData },
        ScannerRestoreRequest
      >({
        method: "POST",
        path: "/auth/scanner/account/restore",
        body: { ticket, consentProof },
        isPublic: true,
      });
      const { accessToken, refreshToken, accessTokenExpiresAt } = unwrapApiEnvelope<ScannerRestoreData>(payload).data;
      const identity = await this.getProfile(accessToken);
      return {
        identity,
        tokens: { accessToken, refreshToken, accessTokenExpiresAt },
      };
    } catch (error) {
      throw toAuthServiceError(error);
    }
  }

  async authorizeScannerAccount(
    payload: { port: number; state: string; challenge: string; trustedConsent: boolean },
    accessToken: string,
  ): Promise<{ code: string; redirectUrl: string; consentProof?: string }> {
    const res = await this.httpClient.request<
      { data: { code: string; redirectUrl: string; consentProof?: string } },
      typeof payload
    >({
      method: "POST",
      path: "/auth/scanner/account/authorize",
      body: payload,
      accessToken,
    });
    return unwrapApiEnvelope<{ code: string; redirectUrl: string; consentProof?: string }>(res).data;
  }

  async loginScannerAccount(req: {
    email: string;
    password: string;
    trustedConsent?: boolean;
  }): Promise<ScannerLoginData> {
    const payload = await this.httpClient.request<{ data: ScannerLoginData }, typeof req>({
      method: "POST",
      path: "/auth/scanner/account/login",
      body: req,
      isPublic: true,
    });
    return unwrapApiEnvelope<ScannerLoginData>(payload).data;
  }

  async previewScannerRestore(
    req: { ticket: string; consentProof?: string },
    accessToken?: string,
  ): Promise<{
    email: string;
    hasValidConsentProof: boolean;
    sameAccount: boolean;
    differentAccount: boolean;
    directAppLogin: boolean;
  }> {
    const payload = await this.httpClient.request<
      {
        data: {
          email: string;
          hasValidConsentProof: boolean;
          sameAccount: boolean;
          differentAccount: boolean;
          directAppLogin: boolean;
        };
      },
      typeof req
    >({
      method: "POST",
      path: "/auth/scanner/account/restore/preview",
      body: req,
      accessToken,
      isPublic: !accessToken,
    });
    return unwrapApiEnvelope<{
      email: string;
      hasValidConsentProof: boolean;
      sameAccount: boolean;
      differentAccount: boolean;
      directAppLogin: boolean;
    }>(payload).data;
  }

  async grantScannerRestoreConsent(
    req: { ticket: string },
    accessToken?: string,
  ): Promise<{ consentProof: string; email: string }> {
    const payload = await this.httpClient.request<
      { data: { consentProof: string; email: string } },
      typeof req
    >({
      method: "POST",
      path: "/auth/scanner/account/restore/consent",
      body: req,
      accessToken,
      isPublic: !accessToken,
    });
    return unwrapApiEnvelope<{ consentProof: string; email: string }>(payload).data;
  }

  async getScannerAccountContext(accessToken: string): Promise<ScannerAccountContextData> {
    const payload = await this.httpClient.request<{ data: ScannerAccountContextData }>({
      method: "GET",
      path: "/auth/scanner/account/context",
      accessToken,
    });
    return unwrapApiEnvelope<ScannerAccountContextData>(payload).data;
  }

  async bindScannerWorkstation(
    accessToken: string,
    req: { hotelId: string; replaceExisting?: boolean },
  ): Promise<ScannerBindWorkstationData> {
    const payload = await this.httpClient.request<{ data: ScannerBindWorkstationData }, typeof req>({
      method: "POST",
      path: "/auth/scanner/account/workstation/bind",
      body: req,
      accessToken,
    });
    return unwrapApiEnvelope<ScannerBindWorkstationData>(payload).data;
  }
}

export function createAuthService(options: AuthServiceOptions): AuthService {
  return new AuthService(options);
}
