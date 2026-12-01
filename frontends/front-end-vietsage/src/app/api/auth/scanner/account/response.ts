import { NextResponse } from "next/server";

import { scannerAuthError } from "@/features/auth/service/auth-service";

export function scannerResponse(data: object, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function scannerFailure(error: unknown, message: string) {
  const { code, status, detailMessage, extra } = scannerAuthError(error);
  return scannerResponse(
    { error: code, message: detailMessage ?? message, ...(extra ?? {}) },
    status,
  );
}

export function scannerBearer(request: Request) {
  return /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
}

export async function scannerJson(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

export function isStrictSameOriginBrowserPost(request: Request): boolean {
  if (request.method.toUpperCase() !== "POST") return false;
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) return false;

  const site = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (site && site !== "same-origin") return false;

  const suppliedOrigin = request.headers.get("origin");
  if (!suppliedOrigin) return false;

  try {
    const supplied = new URL(suppliedOrigin).origin;
    const requestUrl = new URL(request.url);
    if (supplied === requestUrl.origin) return true;

    const forwardedHost =
      request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim() ||
      request.headers.get("host")?.split(",", 1)[0]?.trim();
    const forwardedProto =
      request.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim()?.toLowerCase() ||
      requestUrl.protocol.replace(":", "");

    if (forwardedHost) {
      const expectedForwardedOrigin = new URL(`${forwardedProto}://${forwardedHost}`).origin;
      if (supplied === expectedForwardedOrigin) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

export function isSecureCookieRequest(request: Request): boolean {
  if (process.env.NODE_ENV === "production") return true;
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim()?.toLowerCase();
  if (forwardedProto === "https") return true;
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}
