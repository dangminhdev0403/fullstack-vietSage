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
