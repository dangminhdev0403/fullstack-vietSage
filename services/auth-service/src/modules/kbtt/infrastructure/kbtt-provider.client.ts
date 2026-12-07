import { BadRequestException, HttpException, Injectable, Logger } from "@nestjs/common";
import {
  kbttSessionSchema,
  type KbttCatalogKind,
  type KbttCredentials,
} from "../domain/schemas/kbtt.schema";
import { kbttUnavailable, loadKbttConfig } from "./kbtt.config";
import {
  kbttDomesticDepartureChangeSchema,
  kbttForeignDepartureChangeSchema,
} from "../domain/schemas/kbtt-departure.schema";

export const KBTT_AUTH_FAILED_MESSAGE =
  "Không thể xác thực tài khoản KBTT. Kiểm tra tài khoản, quyền tích hợp hoặc thử lại sau.";

export type KbttSubmitOutcome =
  | { outcome: "SUCCESS"; code: string; message: string; data?: unknown }
  | {
      outcome: "BUSINESS_REJECTION";
      code: string;
      message: string;
      data?: unknown;
      retryAfterMs?: number;
    }
  | {
      outcome: "AMBIGUOUS";
      code: string;
      message: string;
      data?: unknown;
      retryAfterMs?: number;
    };

export function parseBoundedRetryAfterMs(
  retryAfterHeader: string | null | undefined,
  nowMs: number = Date.now(),
  maxMs = 60_000,
): number | undefined {
  if (!retryAfterHeader || typeof retryAfterHeader !== "string") return undefined;
  const trimmed = retryAfterHeader.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
    return Math.min(maxMs, Math.max(1_000, seconds * 1_000));
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isFinite(dateMs)) return undefined;
  const delta = dateMs - nowMs;
  if (delta <= 0) return undefined;
  return Math.min(maxMs, Math.max(1_000, delta));
}

export function kbttAuthFailed(customMessage?: string) {
  return new HttpException(
    { code: "KBTT_AUTH_FAILED", message: customMessage || KBTT_AUTH_FAILED_MESSAGE },
    422,
  );
}

export function kbttProviderError(
  code: "KBTT_MISSING_AUTHORITY" | "KBTT_PROVIDER_UNAVAILABLE" | "KBTT_PROVIDER_INVALID_RESPONSE",
) {
  const messages = {
    KBTT_MISSING_AUTHORITY: "Tài khoản chưa được cấp quyền khai báo tạm trú.",
    KBTT_PROVIDER_UNAVAILABLE: "Không thể kết nối hệ thống Bộ Công an. Vui lòng thử lại.",
    KBTT_PROVIDER_INVALID_RESPONSE: "Hệ thống Bộ Công an trả về dữ liệu không hợp lệ.",
  } as const;
  return new HttpException(
    { code, message: messages[code] },
    code === "KBTT_MISSING_AUTHORITY" ? 422 : 502,
  );
}

@Injectable()
export class KbttProviderClient {
  private readonly config = loadKbttConfig();

  getOrigin(): string {
    return (this.config.KBTT_BASE_URL ?? "").trim().replace(/\/+$/, "").toLowerCase();
  }

  async login(credentials: KbttCredentials, signal?: AbortSignal) {
    return this.session(
      await this.request(
        "token",
        "POST",
        new URLSearchParams({ ...credentials, "grant-type": "api_cslt" }),
        undefined,
        signal,
      ),
    );
  }

  async refresh(refreshToken: string) {
    return this.session(
      await this.request("refresh-token", "POST", undefined, { refresh_token: refreshToken }),
    );
  }

  async revoke(accessToken: string, signal?: AbortSignal): Promise<void> {
    for (let attempt = 1; attempt <= 3; attempt++) {
      signal?.throwIfAborted();
      try {
        await this.request("revoke", "DELETE", undefined, { access_token: accessToken }, signal);
        return;
      } catch (error) {
        signal?.throwIfAborted();
        // An HTTP authentication rejection is terminal, not proof of revocation.
        if (attempt === 3 || (error instanceof HttpException && error.getStatus() === 401))
          throw error;
      }
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
          reject(
            signal?.reason instanceof Error
              ? signal.reason
              : new Error(typeof signal?.reason === "string" ? signal.reason : "Aborted"),
          );
        };
        const timer = setTimeout(() => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        }, 10_000);
        signal?.addEventListener("abort", onAbort, { once: true });
        if (signal?.aborted) onAbort();
      });
    }
  }

  async fetchCatalog(kind: KbttCatalogKind, parentCode?: string): Promise<unknown> {
    const paths: Record<KbttCatalogKind, string> = {
      NATIONALITY: "/cms-backend/public/dm-qt/3th/get-all",
      PROVINCE: "/cms-backend/public/dm-tinh-tp/get-all",
      WARD: "/cms-backend/public/dm-phuong-xa",
      STAY_REASON: "/cms-backend/public/ly-do-cu-tru/get-all",
      DOCUMENT_TYPE: "/cms-backend/public/loai-giay-to/get-all",
      RESIDENCE_PLACE: "/cms-backend/public/noi-cu-tru/get-all",
    };
    const path = paths[kind];
    const query: Record<string, string> = {};
    if (kind === "WARD") {
      if (!parentCode || !parentCode.trim()) {
        throw new BadRequestException(
          "Mã tỉnh/thành phố (trucThuocTinh) là bắt buộc để tải danh mục phường xã.",
        );
      }
      query.trucThuocTinh = parentCode.trim();
    }
    return this.requestPublic(path, query);
  }

  async submitDeclaration(
    declarationKind: "VIETNAMESE" | "FOREIGN",
    payload: unknown[],
    accessToken: string,
  ): Promise<KbttSubmitOutcome> {
    const path =
      declarationKind === "FOREIGN"
        ? "/client-service/kbtt/kbtt-3th"
        : "/client-service/kbtt-vn/kbtt-3th";
    return this.submitPayload(path, payload, accessToken);
  }

  async changeDeparture(
    declarationKind: "VIETNAMESE" | "FOREIGN",
    payload: unknown[],
    accessToken: string,
  ): Promise<KbttSubmitOutcome> {
    const schema =
      declarationKind === "FOREIGN"
        ? kbttForeignDepartureChangeSchema
        : kbttDomesticDepartureChangeSchema;
    const parsed = schema.array().min(1).safeParse(payload);
    if (!parsed.success) {
      return {
        outcome: "BUSINESS_REJECTION",
        code: "LOCAL_VALIDATION",
        message: parsed.error.issues.map((issue) => issue.message).join("; "),
      };
    }
    const path =
      declarationKind === "FOREIGN"
        ? "/client-service/kbtt/kbtt-3th/doi-ngay-tra-phong"
        : "/client-service/kbtt-vn/kbtt-3th/doi-ngay-tra-phong";
    return this.submitPayload(path, parsed.data, accessToken);
  }

  private async submitPayload(
    path: string,
    payload: unknown[],
    accessToken: string,
  ): Promise<KbttSubmitOutcome> {
    if (!this.config.KBTT_BASE_URL) throw kbttUnavailable();
    const url = new URL(`${this.config.KBTT_BASE_URL}${path}`);
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + accessToken,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0",
        },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });
    } catch (_networkError: any) {
      return {
        outcome: "AMBIGUOUS",
        code: "NETWORK_ERROR",
        message: "Lỗi kết nối mạng khi gửi hồ sơ khai báo đến cơ quan quản lý.",
      };
    }

    if (!response.body) {
      return {
        outcome: "AMBIGUOUS",
        code: `HTTP_${response.status}`,
        message: "Cơ quan quản lý không trả về nội dung phản hồi.",
      };
    }

    try {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > 10 * 1024 * 1024) {
            return {
              outcome: "AMBIGUOUS",
              code: "RESPONSE_OVERSIZED",
              message: "Phản hồi từ cơ quan quản lý vượt quá dung lượng cho phép.",
            };
          }
          chunks.push(chunk.value);
        }
      } finally {
        await reader.cancel();
      }

      // ponytail: strip BOM + whitespace; government APIs commonly frame JSON with these
      const raw = Buffer.concat(chunks)
        .toString("utf8")
        .replace(/^\uFEFF/, "")
        .trim();
      let envelope: any;
      try {
        envelope = JSON.parse(raw);
      } catch {
        if (response.status === 401) {
          return {
            outcome: "AMBIGUOUS",
            code: "HTTP_401",
            message:
              "Phiên đăng nhập kết nối BCA hết hạn hoặc không hợp lệ (HTTP 401 Unauthorized).",
          };
        }
        if (response.status === 403) {
          return {
            outcome: "BUSINESS_REJECTION",
            code: "HTTP_403",
            message:
              "Tài khoản kết nối BCA bị từ chối quyền truy cập hoặc không có quyền gửi hồ sơ (HTTP 403 Forbidden).",
          };
        }
        if (response.status === 404) {
          return {
            outcome: "AMBIGUOUS",
            code: "HTTP_404",
            message:
              "Không tìm thấy đường dẫn API khai báo tạm trú của cơ quan quản lý (HTTP 404 Not Found).",
          };
        }
        if (response.status === 429) {
          const retryAfterMs = parseBoundedRetryAfterMs(response.headers?.get?.("retry-after"));
          return {
            outcome: "BUSINESS_REJECTION",
            code: "HTTP_429",
            message:
              "Hệ thống BCA đang giới hạn tần suất gửi hồ sơ (HTTP 429 Too Many Requests). Vui lòng thử lại sau.",
            ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
          };
        }
        return {
          outcome: "AMBIGUOUS",
          code: `HTTP_${response.status}`,
          message: `Phản hồi từ cơ quan quản lý không đúng định dạng JSON (HTTP ${response.status}).`,
        };
      }

      if (!envelope || typeof envelope !== "object" || !("code" in envelope)) {
        const errorDetail =
          typeof envelope?.message === "string" && envelope.message
            ? envelope.message
            : typeof envelope?.error_description === "string"
              ? envelope.error_description
              : typeof envelope?.error === "string"
                ? envelope.error
                : "";

        if (response.status === 401) {
          return {
            outcome: "AMBIGUOUS",
            code: "HTTP_401",
            message: errorDetail
              ? `Phiên đăng nhập BCA không hợp lệ: ${errorDetail} (HTTP 401)`
              : "Phiên đăng nhập kết nối BCA hết hạn hoặc không hợp lệ (HTTP 401 Unauthorized).",
          };
        }
        if (response.status === 403) {
          return {
            outcome: "BUSINESS_REJECTION",
            code: "HTTP_403",
            message: errorDetail
              ? `Cổng BCA từ chối truy cập: ${errorDetail} (HTTP 403)`
              : "Tài khoản kết nối BCA bị từ chối quyền truy cập hoặc không có quyền gửi hồ sơ (HTTP 403 Forbidden).",
          };
        }
        if (response.status === 429) {
          const retryAfterMs = parseBoundedRetryAfterMs(response.headers?.get?.("retry-after"));
          return {
            outcome: "BUSINESS_REJECTION",
            code: "HTTP_429",
            message: errorDetail
              ? `Hệ thống BCA đang giới hạn tần suất gửi hồ sơ: ${errorDetail} (HTTP 429)`
              : "Hệ thống BCA đang giới hạn tần suất gửi hồ sơ (HTTP 429 Too Many Requests).",
            ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
          };
        }

        return {
          outcome: "AMBIGUOUS",
          code: `HTTP_${response.status}`,
          message: errorDetail
            ? `Cơ quan quản lý báo lỗi: ${errorDetail} (HTTP ${response.status})`
            : "Phản hồi không chứa mã kết quả hợp lệ.",
        };
      }

      const codeStr = String(envelope.code);
      const messageStr =
        typeof envelope.message === "string" && envelope.message
          ? envelope.message
          : typeof envelope.msg === "string" && envelope.msg
            ? envelope.msg
            : typeof envelope.error === "string" && envelope.error
              ? envelope.error
              : typeof envelope.description === "string" && envelope.description
                ? envelope.description
                : "";
      const responseData =
        envelope.data !== undefined
          ? envelope.data
          : envelope.errors !== undefined
            ? envelope.errors
            : envelope.issues !== undefined
              ? envelope.issues
              : null;

      if (response.ok && codeStr === "200") {
        return {
          outcome: "SUCCESS",
          code: "200",
          message: messageStr || "Thành công",
          data: responseData,
        };
      }

      if (
        response.status === 429 ||
        codeStr === "429" ||
        codeStr === "HTTP_429" ||
        codeStr === "TOO_MANY_REQUESTS"
      ) {
        const retryAfterMs = parseBoundedRetryAfterMs(response.headers?.get?.("retry-after"));
        return {
          outcome: "BUSINESS_REJECTION",
          code:
            codeStr === "429" || codeStr === "HTTP_429" || codeStr === "TOO_MANY_REQUESTS"
              ? codeStr
              : "429",
          message:
            messageStr || "Hệ thống BCA đang giới hạn tần suất gửi hồ sơ. Vui lòng thử lại sau.",
          data: responseData,
          ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        };
      }

      if (response.status >= 500 || codeStr.startsWith("5")) {
        return {
          outcome: "AMBIGUOUS",
          code: codeStr,
          message: messageStr || "Hệ thống đối tác gặp sự cố nội bộ.",
          data: responseData,
        };
      }

      return {
        outcome: "BUSINESS_REJECTION",
        code: codeStr,
        message: messageStr || "Bị từ chối bởi cơ quan quản lý",
        data: responseData,
      };
    } catch {
      return {
        outcome: "AMBIGUOUS",
        code: "STREAM_READ_ERROR",
        message: "Lỗi trong quá trình nhận dữ liệu phản hồi từ cơ quan quản lý.",
      };
    }
  }

  private session(data: unknown) {
    const parsed = kbttSessionSchema.safeParse(data);
    if (!parsed.success) {
      Logger.warn(
        `[KBTT] Parse session response failed: ${JSON.stringify(parsed.error.issues)}`,
        "KbttProviderClient",
      );
      const authorities =
        data && typeof data === "object" && "Authorities" in data ? data.Authorities : null;
      if (Array.isArray(authorities) && !authorities.includes("kbtt:create-3th"))
        throw kbttProviderError("KBTT_MISSING_AUTHORITY");
      throw kbttProviderError("KBTT_PROVIDER_INVALID_RESPONSE");
    }
    if (parsed.data.Exp * 1000 <= Date.now() + 60_000)
      throw kbttProviderError("KBTT_PROVIDER_INVALID_RESPONSE");
    return parsed.data;
  }

  private async untilAborted<T>(operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
    signal.throwIfAborted();
    let onAbort!: () => void;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () =>
        reject(
          signal.reason instanceof Error
            ? signal.reason
            : new Error(typeof signal.reason === "string" ? signal.reason : "Aborted"),
        );
      signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([operation(), aborted]);
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  private async request(
    path: string,
    method: string,
    body?: URLSearchParams,
    query?: Record<string, string>,
    callerSignal?: AbortSignal,
  ): Promise<unknown> {
    const basicAuth =
      path === "token"
        ? this.config.KBTT_LOGIN_BASIC_AUTH_VALUE
        : this.config.KBTT_TOKEN_BASIC_AUTH_VALUE;
    if (!basicAuth || !this.config.KBTT_BASE_URL) throw kbttUnavailable();
    const url = new URL(`${this.config.KBTT_BASE_URL}/authorization-service/oauth/${path}`);
    if (query) url.search = new URLSearchParams(query).toString();
    const deadline = AbortSignal.timeout(10_000);
    const signal = callerSignal ? AbortSignal.any([deadline, callerSignal]) : deadline;
    let response: Response;
    try {
      response = await this.untilAborted(
        () =>
          fetch(url, {
            method,
            headers: {
              Authorization: "Basic " + basicAuth,
              "Content-Type": "application/x-www-form-urlencoded",
              Accept: "application/json",
              "User-Agent": "Mozilla/5.0",
            },
            body,
            redirect: "error",
            signal,
          }),
        signal,
      );
    } catch {
      callerSignal?.throwIfAborted();
      throw kbttProviderError("KBTT_PROVIDER_UNAVAILABLE");
    }
    if (path === "revoke" && response.status === 401)
      throw new HttpException({ code: "KBTT_AUTH_FAILED", message: KBTT_AUTH_FAILED_MESSAGE }, 401);
    if (path === "token" && (response.status === 401 || response.status === 403))
      throw kbttAuthFailed();
    if (!response.ok || !response.body) throw kbttProviderError("KBTT_PROVIDER_UNAVAILABLE");
    try {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const chunk = await this.untilAborted(() => reader.read(), signal);
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > 10 * 1024 * 1024) throw kbttProviderError("KBTT_PROVIDER_INVALID_RESPONSE");
          chunks.push(chunk.value);
        }
      } finally {
        void reader.cancel().catch(() => undefined);
      }
      const envelope: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (
        !envelope ||
        typeof envelope !== "object" ||
        !("code" in envelope) ||
        !("data" in envelope)
      )
        throw kbttProviderError("KBTT_PROVIDER_INVALID_RESPONSE");
      if (envelope.code !== "200") {
        if (path === "token" && /^(429|5\d\d)$/.test(String(envelope.code))) {
          throw kbttProviderError("KBTT_PROVIDER_UNAVAILABLE");
        }
        const msg =
          typeof (envelope as any)?.message === "string" ? (envelope as any).message : undefined;
        throw kbttAuthFailed(msg);
      }
      return envelope.data;
    } catch (error) {
      callerSignal?.throwIfAborted();
      if (error instanceof HttpException) throw error;
      throw kbttProviderError("KBTT_PROVIDER_INVALID_RESPONSE");
    }
  }

  private async requestPublic(path: string, query?: Record<string, string>): Promise<unknown> {
    if (!this.config.KBTT_BASE_URL) throw kbttUnavailable();
    const url = new URL(`${this.config.KBTT_BASE_URL}${path}`);
    if (query && Object.keys(query).length > 0) {
      url.search = new URLSearchParams(query).toString();
    }
    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0",
        },
        redirect: "error",
      });
    } catch {
      throw kbttProviderError("KBTT_PROVIDER_UNAVAILABLE");
    }
    if (!response.ok || !response.body) throw kbttProviderError("KBTT_PROVIDER_UNAVAILABLE");
    try {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      const MAX_CATALOG_SIZE = 5 * 1024 * 1024;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > MAX_CATALOG_SIZE) throw kbttProviderError("KBTT_PROVIDER_INVALID_RESPONSE");
          chunks.push(chunk.value);
        }
      } finally {
        await reader.cancel();
      }
      const envelope: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (
        !envelope ||
        typeof envelope !== "object" ||
        !("code" in envelope) ||
        !("data" in envelope)
      ) {
        throw kbttProviderError("KBTT_PROVIDER_INVALID_RESPONSE");
      }
      if ((envelope as { code: unknown }).code !== "200") {
        throw kbttProviderError("KBTT_PROVIDER_INVALID_RESPONSE");
      }
      return (envelope as { data: unknown }).data;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw kbttProviderError("KBTT_PROVIDER_INVALID_RESPONSE");
    }
  }
}
