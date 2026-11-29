import { NextResponse } from "next/server";
import {
  revokeCurrentPersistentWorkstation,
  type PersistentWorkstationError,
} from "@/features/local-biometric/workstation/persistent-workstation-client";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private" };

export async function DELETE(request: Request) {
  const authHeader = request.headers.get("authorization")?.trim();
  const [scheme, token] = authHeader?.split(/\s+/, 2) ?? [];

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return NextResponse.json(
      {
        error: "Thiếu thông tin kết nối máy quét",
        code: "UNAUTHORIZED",
      },
      { status: 401, headers },
    );
  }

  try {
    const result = await revokeCurrentPersistentWorkstation(token);
    return NextResponse.json(result, { status: 200, headers });
  } catch (rawError) {
    const error = rawError as Partial<PersistentWorkstationError>;
    const status = error.status ?? 401;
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

    return NextResponse.json(
      {
        error: "Thông tin kết nối máy quét không hợp lệ hoặc đã bị thu hồi",
        code: "INVALID_CREDENTIAL",
      },
      { status: 401, headers },
    );
  }
}
