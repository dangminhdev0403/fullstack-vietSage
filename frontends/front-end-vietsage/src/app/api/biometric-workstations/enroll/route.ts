import { NextResponse } from "next/server";
import {
  enrollPersistentWorkstation,
  type PersistentWorkstationError,
} from "@/features/local-biometric/workstation/persistent-workstation-client";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private" };

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "JSON không hợp lệ", code: "BAD_REQUEST" },
      { status: 400, headers },
    );
  }

  if (typeof body !== "object" || body === null) {
    return NextResponse.json(
      { error: "Dữ liệu không hợp lệ", code: "BAD_REQUEST" },
      { status: 400, headers },
    );
  }

  const { code, verifier } = body as { code?: unknown; verifier?: unknown };
  const cleanCode = typeof code === "string" ? code.trim() : "";
  const cleanVerifier = typeof verifier === "string" ? verifier.trim() : "";

  if (!cleanCode || !cleanVerifier) {
    return NextResponse.json(
      {
        error: "Mã kết nối và mã xác thực (verifier) là bắt buộc",
        code: "BAD_REQUEST",
      },
      { status: 400, headers },
    );
  }

  try {
    const result = await enrollPersistentWorkstation(cleanCode, cleanVerifier);
    return NextResponse.json(result, { status: 201, headers });
  } catch (rawError) {
    const error = rawError as Partial<PersistentWorkstationError>;
    const status = error.status ?? 502;
    const isNetworkError = error.isNetworkError || status >= 502;

    if (isNetworkError) {
      return NextResponse.json(
        {
          error: "Không thể kết nối đến máy chủ xác thực máy quét",
          code: "UPSTREAM_UNAVAILABLE",
        },
        { status: 503, headers },
      );
    }

    if (status === 404) {
      return NextResponse.json(
        {
          error: "Mã kết nối không hợp lệ, đã hết hạn hoặc mã xác thực không đúng",
          code: "INVALID_CREDENTIAL",
        },
        { status: 404, headers },
      );
    }

    if (status === 409) {
      return NextResponse.json(
        {
          error: "Hãy ngắt kết nối trạm hiện tại của khách sạn trước khi kết nối trạm mới.",
          code: "WORKSTATION_ALREADY_CONNECTED",
        },
        { status: 409, headers },
      );
    }

    return NextResponse.json(
      {
        error: error.message || "Yêu cầu đăng ký máy quét thất bại",
        code: "INVALID_REQUEST",
      },
      { status, headers },
    );
  }
}
