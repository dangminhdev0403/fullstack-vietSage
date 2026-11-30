import { NextResponse } from "next/server";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private" };

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization")?.trim();
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) {
    return NextResponse.json(
      { error: "Thiếu thông tin kết nối trạm camera" },
      { status: 401, headers },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON không hợp lệ" }, { status: 400, headers });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${getBackendApiBaseUrl()}/camera-inventory/sync`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      headers: {
        "Content-Type": "application/json",
        Authorization: authorization,
      },
      body: JSON.stringify(body),
    });
  } catch {
    return NextResponse.json(
      { error: "Không thể kết nối đến máy chủ VietSage" },
      { status: 503, headers },
    );
  }

  const payload = await upstream.json().catch(() => null);
  if (!upstream.ok) {
    const error = payload && typeof payload.message === "string"
      ? payload.message
      : "Không thể đồng bộ camera";
    return NextResponse.json({ error }, { status: upstream.status, headers });
  }
  return NextResponse.json(unwrapApiEnvelope(payload).data, { status: upstream.status, headers });
}
