import { clampBackendApiLimit } from "@/core/http/backend-api-config";
import { HttpError } from "@/core/http/http-error";
import { toLogSafeResponsePayload } from "@/core/http/http-log-redactor";
import { isPublicApiPath } from "@/core/http/public-api-paths";
import {
  REQUEST_ID_HEADER,
  readRequestIdFromHeaders,
  resolveRequestId,
  sanitizeRouteTemplate,
} from "@/core/http/request-id";
import { HTTP_HEADER_TENANT_ID } from "@/core/http/tenant-scope";
import { runtimeConsole } from "@/core/logging/runtime-console";

type Primitive = string | number | boolean;
type QueryValue = Primitive | null | undefined | Array<Primitive | null | undefined>;

type RequestHeaders = Record<string, string | undefined>;

export type HttpQuery = Record<string, QueryValue>;

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type HttpClientOptions = {
  baseUrl: string;
  timeoutMs?: number;
  defaultHeaders?: RequestHeaders;
};

export type HttpRequestOptions<TBody = unknown> = {
  method: HttpMethod;
  path: string;
  body?: TBody;
  query?: HttpQuery;
  headers?: RequestHeaders;
  tenantId?: string | null;
  accessToken?: string;
  /** @deprecated Browser transport does not own auth refresh. */
  accessTokenExpiresAt?: number | null;
  isPublic?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number | false;
  requestId?: string;
};

const DEFAULT_TIMEOUT_MS = 10_000;
const HTTP_RESPONSE_LOG_PREFIX = "[API_RES]";

function isPublicRequest(pathname: string, isPublic?: boolean): boolean {
  return Boolean(isPublic) || isPublicApiPath(pathname);
}

function shouldAttachAuthorizationHeader(options: {
  accessToken?: string;
  isPublic?: boolean;
  pathname: string;
}): boolean {
  if (!options.accessToken) {
    return false;
  }

  if (isPublicRequest(options.pathname, options.isPublic)) {
    return false;
  }

  return true;
}

function appendQuery(url: URL, query?: HttpQuery): void {
  if (!query) {
    return;
  }

  for (const [key, value] of Object.entries(query)) {
    const queryValue = key === "limit" ? clampBackendApiLimit(value) : value;

    if (queryValue === null || queryValue === undefined) {
      continue;
    }

    if (Array.isArray(queryValue)) {
      for (const item of queryValue) {
        if (item === null || item === undefined) {
          continue;
        }

        url.searchParams.append(key, String(item));
      }

      continue;
    }

    url.searchParams.set(key, String(queryValue));
  }
}

function toHeaders(input: RequestHeaders = {}): Headers {
  const headers = new Headers();

  for (const [key, value] of Object.entries(input)) {
    if (!value) {
      continue;
    }

    headers.set(key, value);
  }

  return headers;
}

function createTimeoutController(timeoutMs: number): { controller: AbortController; clear: () => void } {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  return {
    controller,
    clear: () => {
      clearTimeout(timeoutHandle);
    },
  };
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("application/json")) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  try {
    const text = await response.text();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

function extractApiResponseMessage(responseBody: unknown): string | undefined {
  if (!responseBody || typeof responseBody !== "object" || Array.isArray(responseBody)) {
    return undefined;
  }

  const message = (responseBody as { message?: unknown }).message;
  if (typeof message !== "string") {
    return undefined;
  }

  const trimmed = message.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function logApiResponse(params: {
  method: HttpMethod;
  requestUrl: string;
  status: number;
  ok: boolean;
  durationMs: number;
  responseBody: unknown;
  message?: string;
  requestId?: string;
}): void {
  const isServerError = params.status >= 500;
  const level = params.ok ? "info" : isServerError ? "error" : "warn";
  if (!runtimeConsole.enabled(level)) return;

  let pathname = params.requestUrl;
  try {
    const url = new URL(params.requestUrl);
    pathname = url.pathname;
  } catch {
    // Keep raw url if not a valid full URL
  }

  const production = process.env.NODE_ENV === "production";
  const metadata = {
    method: params.method,
    url: production ? sanitizeRouteTemplate(pathname) : pathname,
    status: params.status,
    ok: params.ok,
    durationMs: params.durationMs,
    requestId: params.requestId,
  };

  const log = params.ok
    ? runtimeConsole.info
    : isServerError
      ? runtimeConsole.error
      : runtimeConsole.warn;

  if (production) {
    if (!params.ok) {
      log(HTTP_RESPONSE_LOG_PREFIX, metadata);
    }
    return;
  }

  log(HTTP_RESPONSE_LOG_PREFIX, {
    ...metadata,
    message: params.message ?? extractApiResponseMessage(params.responseBody),
    response: toLogSafeResponsePayload(pathname, params.responseBody),
  });
}

export class HttpClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly defaultHeaders: RequestHeaders;

  constructor(options: HttpClientOptions) {
    this.baseUrl = options.baseUrl;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.defaultHeaders = options.defaultHeaders ?? {};
  }

  async request<TResponse, TBody = unknown>(options: HttpRequestOptions<TBody>): Promise<TResponse> {
    const url = new URL(options.path, this.baseUrl);
    appendQuery(url, options.query);

    const timeout =
      options.timeoutMs === false
        ? null
        : createTimeoutController(options.timeoutMs ?? this.timeoutMs);
    const headers = toHeaders(this.defaultHeaders);
    const requestStartedAt = Date.now();

    for (const [key, value] of Object.entries(options.headers ?? {})) {
      if (value) {
        headers.set(key, value);
      }
    }

    const requestId =
      (options.requestId ? resolveRequestId({ [REQUEST_ID_HEADER]: options.requestId }) : null) ??
      resolveRequestId(headers);
    headers.set(REQUEST_ID_HEADER, requestId);

    if (options.tenantId) {
      headers.set(HTTP_HEADER_TENANT_ID, options.tenantId);
    }

    if (!headers.has("Accept")) {
      headers.set("Accept", "application/json");
    }

    let body: string | undefined;
    if (options.body !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(options.body);
    }

    if (isPublicRequest(url.pathname, options.isPublic)) {
      headers.delete("Authorization");
    }

    if (shouldAttachAuthorizationHeader({
      accessToken: options.accessToken,
      isPublic: options.isPublic,
      pathname: url.pathname,
    })) {
      headers.set("Authorization", `Bearer ${options.accessToken}`);
    }

    const signals = [timeout?.controller.signal, options.signal].filter(Boolean) as AbortSignal[];
    const requestSignal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];

    try {
      const response = await fetch(url, {
        method: options.method,
        headers,
        body,
        signal: requestSignal,
      });

      const responseBody = await parseResponseBody(response);
      const responseRequestId = readRequestIdFromHeaders(response.headers) ?? requestId;
      if (!response.ok) {
        throw new HttpError({
          message: `Request failed with status ${response.status}`,
          status: response.status,
          requestUrl: url.toString(),
          data: responseBody,
          headers: response.headers,
          requestId: responseRequestId,
        });
      }

      logApiResponse({
        method: options.method,
        requestUrl: url.toString(),
        status: response.status,
        ok: true,
        durationMs: Date.now() - requestStartedAt,
        responseBody,
        requestId: responseRequestId,
      });

      return responseBody as TResponse;
    } catch (error) {
      if (error instanceof HttpError) {
        logApiResponse({
          method: options.method,
          requestUrl: error.requestUrl,
          status: error.status,
          ok: false,
          durationMs: Date.now() - requestStartedAt,
          responseBody: error.data,
          message: error.message,
          requestId: error.requestId ?? requestId,
        });

        throw error;
      }

      if (error instanceof DOMException && error.name === "AbortError") {
        const timeoutError = new HttpError({
          message: "Request timed out",
          status: 408,
          requestUrl: url.toString(),
          data: null,
          requestId,
        });

        logApiResponse({
          method: options.method,
          requestUrl: timeoutError.requestUrl,
          status: timeoutError.status,
          ok: false,
          durationMs: Date.now() - requestStartedAt,
          responseBody: timeoutError.data,
          message: timeoutError.message,
          requestId,
        });

        throw timeoutError;
      }

      const networkError = new HttpError({
        message: "Network request failed",
        status: 0,
        requestUrl: url.toString(),
        data: null,
        requestId,
      });

      logApiResponse({
        method: options.method,
        requestUrl: networkError.requestUrl,
        status: networkError.status,
        ok: false,
        durationMs: Date.now() - requestStartedAt,
        responseBody: networkError.data,
        message: networkError.message,
        requestId,
      });

      throw networkError;
    } finally {
      timeout?.clear();
    }
  }
}

