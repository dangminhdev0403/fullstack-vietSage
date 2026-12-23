import { NextResponse } from "next/server";
import { toApiErrorMessage } from "@/core/http/api-envelope";
import { extractErrorMessage } from "@/libs/swal";

export function toBffErrorResponse(error: unknown, fallbackMessage: string) {
  const err = error as
    | { status?: number; message?: string; data?: unknown }
    | null
    | undefined;
  const status = typeof err?.status === "number" ? err.status : 500;
  const upstreamMessage = err?.data ? toApiErrorMessage(err.data) : null;
  const safeMessage = extractErrorMessage(upstreamMessage || err?.message || fallbackMessage, fallbackMessage);
  return NextResponse.json(
    { error: safeMessage },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
