"use client";

import { unwrapApiEnvelope, type ApiEnvelope } from "@/core/http/api-envelope";
import { HttpError } from "@/core/http/http-error";
import { type HttpMethod } from "@/core/http/http-client";
import {
  REQUEST_ID_HEADER,
  readRequestIdFromHeaders,
  resolveRequestId,
} from "@/core/http/request-id";
import {
  dispatchAuthLogoutRequired,
  refreshInternalSession,
} from "@/core/http/internal-session-refresh";

type InternalApiRequestOptions<TBody = unknown> = {
  method: HttpMethod;
  body?: TBody;
  headers?: Record<string, string | undefined>;
  signal?: AbortSignal;
  requestId?: string;
};

async function parseResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("application/json")) {
    return response.json().catch(() => null);
  }

  const text = await response.text().catch(() => "");
  return text.length > 0 ? text : null;
}

function clampInternalApiPathLimit(path: string): string {
  const queryStart = path.indexOf("?");
  if (queryStart === -1) return path;

  const pathname = path.slice(0, queryStart);
  const searchParams = new URLSearchParams(path.slice(queryStart + 1));
  const rawLimit = searchParams.get("limit");
  if (rawLimit !== null) {
    const parsed = Number(rawLimit);
    if (Number.isFinite(parsed) && parsed > 100) {
      searchParams.set("limit", "100");
      return `${pathname}?${searchParams.toString()}`;
    }
  }
  return path;
}

function createRequestInit<TBody>(
  options: InternalApiRequestOptions<TBody>,
  requestId: string,
): RequestInit {
  const headers = new Headers();

  for (const [key, value] of Object.entries(options.headers ?? {})) {
    if (value) {
      headers.set(key, value);
    }
  }

  headers.set(REQUEST_ID_HEADER, requestId);

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    if (typeof FormData !== "undefined" && options.body instanceof FormData) {
      body = options.body;
    } else {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(options.body);
    }
  }

  return {
    method: options.method,
    headers,
    body,
    signal: options.signal ?? AbortSignal.timeout(15_000),
    credentials: "same-origin",
    cache: "no-store",
  };
}

function assertInternalApiPath(path: string): void {
  if (!path.startsWith("/api/")) {
    throw new Error(`Internal API path must start with /api/: ${path}`);
  }
}

function readInternalApiErrorMessage(payload: unknown, status: number): string {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const p = payload as Record<string, unknown>;
    if (p.data && typeof p.data === "object" && !Array.isArray(p.data)) {
      const detail = (p.data as { detail?: unknown }).detail;
      if (typeof detail === "string" && detail.trim()) return detail.trim();
      const msg = (p.data as { message?: unknown }).message;
      if (typeof msg === "string" && msg.trim() && !/^[A-Z0-9_ -]+$/.test(msg.trim())) return msg.trim();
      if (Array.isArray(msg) && msg.length > 0) return msg.map(String).join("; ");
    }
    if (typeof p.detail === "string" && p.detail.trim()) return p.detail.trim();
    if (typeof p.message === "string" && p.message.trim() && !/^[A-Z0-9_ -]+$/.test(p.message.trim())) {
      return p.message.trim();
    }
    if (Array.isArray(p.message) && p.message.length > 0) {
      return p.message.map(String).join("; ");
    }
    if (typeof p.error === "string" && p.error.trim() && !/^[A-Z0-9_ -]+$/.test(p.error.trim())) {
      return p.error.trim();
    }
  }
  if (typeof payload === "string" && payload.trim()) {
    const text = payload.trim();
    if (!text.startsWith("<") && !text.toLowerCase().includes("<!doctype") && !text.toLowerCase().includes("<html")) {
      return text;
    }
  }
  if (status === 413) return "Tệp tải lên vượt quá giới hạn dung lượng cho phép.";
  if (status === 409) return "Thông tin đối tác hoặc danh mục đã tồn tại trên hệ thống (Lỗi trùng lặp).";
  if (status === 400) return "Thông tin nhập chưa đúng hoặc không hợp lệ.";
  if (status === 403) return "Bạn không có quyền thực hiện thao tác này.";
  if (status === 404) return "Không tìm thấy tài nguyên yêu cầu.";
  if (status === 401) return "Chưa đăng nhập hoặc phiên làm việc đã hết hạn.";
  return `Yêu cầu thất bại (${status}). Vui lòng thử lại.`;
}

async function fetchInternalApi<TData, TBody>(
  path: string,
  options: InternalApiRequestOptions<TBody>,
  requestId: string,
): Promise<ApiEnvelope<TData>> {
  const safePath = clampInternalApiPathLimit(path);
  const response = await fetch(safePath, createRequestInit(options, requestId));
  const payload = await parseResponseBody(response);
  const responseRequestId = readRequestIdFromHeaders(response.headers) ?? requestId;

  if (!response.ok) {
    const message = readInternalApiErrorMessage(payload, response.status);
    throw new HttpError({
      message,
      status: response.status,
      requestUrl: safePath,
      data: payload,
      headers: response.headers,
      requestId: responseRequestId,
    });
  }

  return payload as ApiEnvelope<TData>;
}

export async function requestInternalApi<TData, TBody = unknown>(
  path: string,
  options: InternalApiRequestOptions<TBody>,
): Promise<TData> {
  const payload = await requestInternalApiEnvelope<TData, TBody>(path, options);

  return unwrapApiEnvelope<TData>(payload).data;
}

export async function requestInternalApiEnvelope<TData, TBody = unknown>(
  path: string,
  options: InternalApiRequestOptions<TBody>,
): Promise<ApiEnvelope<TData>> {
  assertInternalApiPath(path);
  const requestId =
    readRequestIdFromHeaders({ [REQUEST_ID_HEADER]: options.requestId }) ?? resolveRequestId(options.headers);

  try {
    return await fetchInternalApi<TData, TBody>(path, options, requestId);
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 401 || path === "/api/auth/refresh-session") {
      throw error;
    }

    try {
      await refreshInternalSession();
      return await fetchInternalApi<TData, TBody>(path, options, requestId);
    } catch (retryError) {
      if (retryError instanceof HttpError && retryError.status === 401) {
        dispatchAuthLogoutRequired("internal_api_retry_401", globalThis.location.pathname);
      } else {
        dispatchAuthLogoutRequired("internal_api_refresh_failed", globalThis.location.pathname);
      }

      throw new HttpError({
        message: "UNAUTHORIZED",
        status: 401,
        requestUrl: path,
        data: retryError instanceof HttpError ? retryError.data : error.data,
        requestId: error.requestId ?? requestId,
      });
    }
  }
}
