import { NextResponse } from "next/server";
import { z } from "zod";

import { HttpError } from "@/core/http/http-error";
import { httpServer } from "@/core/http/http-server";
import {
  kbttConnectionSchema,
  kbttCredentialsSchema,
  kbttErrorCode,
  kbttErrorMessage,
  sanitizeProviderDetail,
  sanitizeErrorMessage,
  type KbttCredentials,
} from "@/features/kbtt/types/kbtt-contract";
import { executeOwnerBackendRequest, validationErrorResponse } from "../../../_utils";
export { validationErrorResponse };

export type KbttRouteContext = { params: Promise<{ hotelId: string }> };

export async function handleKbttRequest(
  request: Request,
  context: KbttRouteContext,
  method: "GET" | "PUT" | "POST" | "DELETE",
) {
  const { hotelId } = await context.params;
  if (!z.string().trim().min(1).safeParse(hotelId).success) {
    return validationErrorResponse("Khách sạn không hợp lệ.");
  }

  let credentials: KbttCredentials | undefined;
  if (method === "PUT") {
    const parsed = kbttCredentialsSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return validationErrorResponse("Vui lòng nhập tài khoản và mật khẩu hợp lệ.");
    credentials = parsed.data;
  }

  try {
    const result = await executeOwnerBackendRequest(`kbtt ${method}`, async (accessToken) => {
      const payload = await httpServer.request<{ data: unknown }>(
        method,
        `/hotels/${encodeURIComponent(hotelId)}/kbtt/connection${method === "POST" ? "/check" : ""}`,
        credentials,
        { accessToken, headers: { "Cache-Control": "no-store" } },
      );
      const connection = kbttConnectionSchema.parse(payload?.data);
      return {
        ...connection,
        lastErrorCode: connection.lastErrorCode ? kbttErrorCode({ code: connection.lastErrorCode }) : null,
        lastErrorMessage: connection.lastErrorCode || connection.lastErrorMessage
          ? kbttErrorMessage(connection.lastErrorCode)
          : null,
      };
    });
    if (result instanceof Response) {
      result.headers.set("Cache-Control", "no-store");
      return result;
    }
    return NextResponse.json({ status: 200, error: null, message: "OK", data: result }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const status = error instanceof HttpError && error.status >= 400 && error.status <= 599 ? error.status : 502;
    const code = error instanceof HttpError ? kbttErrorCode(error.data) : null;
    const detail = status === 403
      ? "Bạn không có quyền quản lý kết nối của khách sạn này."
      : status === 404
        ? "Không tìm thấy khách sạn hoặc bạn không có quyền truy cập."
        : status === 401
          ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
          : kbttErrorMessage(code);
    return NextResponse.json({ status, message: "KBTT_ERROR", data: { code, detail } }, {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    if (credentials) credentials.password = "";
  }
}

export async function handleKbttAutoSubmitRequest(
  request: Request,
  context: KbttRouteContext,
  method: "GET" | "PUT" | "POST" | "DELETE",
) {
  const { hotelId } = await context.params;
  if (!z.string().trim().min(1).safeParse(hotelId).success) {
    return validationErrorResponse("Khách sạn không hợp lệ.");
  }

  let body: unknown;
  const url = new URL(request.url);
  const mode = url.searchParams.get("mode");
  if (method === "PUT" || (method === "POST" && (mode === "schedule" || mode === "summary"))) {
    body = await request.json().catch(() => null);
  }
  const queryParam = method === "POST" && mode ? `?mode=${encodeURIComponent(mode)}` : "";

  try {
    const result = await executeOwnerBackendRequest(`kbtt auto-submit ${method}`, async (accessToken) => {
      const endpoint =
        method === "POST"
          ? mode === "telegram-test"
            ? "/telegram-test"
            : mode === "schedule"
              ? "/schedule"
              : mode === "summary"
                ? "/summary"
                : `/test${queryParam}`
          : method === "DELETE"
            ? "/schedule"
            : "";
      const payload = await httpServer.request<{ data: unknown }>(
        method,
        `/hotels/${encodeURIComponent(hotelId)}/kbtt/auto-submit${endpoint}`,
        body,
        { accessToken, headers: { "Cache-Control": "no-store" } },
      );
      return payload?.data;
    });
    if (result instanceof Response) {
      result.headers.set("Cache-Control", "no-store");
      return result;
    }
    return NextResponse.json(
      { status: 200, error: null, message: "OK", data: result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const status = error instanceof HttpError && error.status >= 400 && error.status <= 599 ? error.status : 502;
    const code = error instanceof HttpError ? kbttErrorCode(error.data) : null;
    const detail = error instanceof HttpError && status < 500
      ? sanitizeErrorMessage(sanitizeProviderDetail(error.data))
      : "Không thể xử lý yêu cầu gửi BCA. Vui lòng thử lại sau.";
    return NextResponse.json(
      { status, message: "KBTT_AUTO_SUBMIT_ERROR", data: { code, detail } },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export type KbttRecordRouteContext = { params: Promise<{ hotelId: string; id: string }> };

export async function proxyOwnerKbttRequest(params: {
  request: Request;
  hotelId: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  backendSubPath: string;
  forwardQuery?: boolean;
  includeBody?: boolean;
  label: string;
  defaultErrorMessage: string;
}) {
  if (!z.string().trim().min(1).max(128).safeParse(params.hotelId).success) {
    return validationErrorResponse("Khách sạn không hợp lệ.");
  }

  let body: unknown;
  if (params.includeBody) {
    body = await params.request.json().catch(() => undefined);
  }

  const querySuffix = params.forwardQuery ? new URL(params.request.url).search : "";
  const path = `/hotels/${encodeURIComponent(params.hotelId)}/kbtt/${params.backendSubPath}${querySuffix}`;

  try {
    const result = await executeOwnerBackendRequest(params.label, async (accessToken) => {
      const payload = await httpServer.request<{ data: unknown }>(
        params.method,
        path,
        body,
        { accessToken, headers: { "Cache-Control": "no-store" } },
      );
      return payload?.data;
    });
    if (result instanceof Response) {
      result.headers.set("Cache-Control", "no-store");
      return result;
    }
    return NextResponse.json(
      { status: 200, error: null, message: "OK", data: result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const status =
      error instanceof HttpError && error.status >= 400 && error.status <= 599
        ? error.status
        : 502;
    const code = error instanceof HttpError ? kbttErrorCode(error.data) : null;
    const rawDetail =
      error instanceof HttpError && status < 500
        ? sanitizeErrorMessage(sanitizeProviderDetail(error.data))
        : "";
    const detail =
      rawDetail && rawDetail.trim().length > 0
        ? rawDetail
        : status === 403
          ? "Bạn không có quyền thực hiện thao tác cấu hình gửi BCA này."
          : status === 401
            ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
            : status === 404
              ? "Không tìm thấy dữ liệu yêu cầu."
              : params.defaultErrorMessage;
    return NextResponse.json(
      { status, message: detail, error: { code, message: detail }, data: { code, detail } },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}


