import { NextResponse } from "next/server";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";

const headers = { "Cache-Control": "no-store, private" };

export async function forwardCameraEvent(request: Request, operation: "batch" | "photo") {
  const authorization = request.headers.get("authorization")?.trim();
  if (!authorization || !authorization.toLowerCase().startsWith("bearer ")) {
    return NextResponse.json(
      { error: "Thiếu thông tin kết nối trạm camera", code: "UNAUTHORIZED" },
      { status: 401, headers },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "JSON không hợp lệ", code: "BAD_REQUEST" },
      { status: 400, headers },
    );
  }

  if (operation === "batch" && (
    typeof body !== "object" || body === null || !("events" in body) || !Array.isArray(body.events)
  )) {
    return NextResponse.json(
      { error: "Danh sách sự kiện camera không hợp lệ", code: "BAD_REQUEST" },
      { status: 400, headers },
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${getBackendApiBaseUrl()}/camera-events/${operation}`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(operation === "photo" ? 14_000 : 10_000),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authorization,
      },
      body: JSON.stringify(body),
    });
  } catch {
    return NextResponse.json(
      { error: "Không thể kết nối đến máy chủ VietSage", code: "UPSTREAM_UNAVAILABLE" },
      { status: 503, headers },
    );
  }

  const payload = await upstream.json().catch(() => null);
  if (!upstream.ok) {
    const message =
      payload && typeof payload === "object" && "message" in payload
        ? String((payload as { message: unknown }).message)
        : "Gửi sự kiện camera thất bại";
    return NextResponse.json({ error: message }, { status: upstream.status, headers });
  }

  const data = unwrapApiEnvelope(payload).data;
  return NextResponse.json(data, { status: upstream.status, headers });
}
