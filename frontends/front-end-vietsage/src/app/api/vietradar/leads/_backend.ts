import { HttpError } from "@/core/http/http-error";
import { readServerSessionTokens } from "@/libs/server-session-tokens";

const headers = { "Cache-Control": "private, no-store" };

export async function withRadarSession(
  call: (accessToken: string) => Promise<unknown>,
) {
  const { accessToken, authError } = await readServerSessionTokens();
  if (!accessToken || authError) {
    return Response.json(
      { message: "Phiên đăng nhập đã hết hạn." },
      { status: 401, headers },
    );
  }
  try {
    return Response.json(await call(accessToken), { headers });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    const status = error.status || 502;
    return Response.json(
      status >= 500
        ? { message: "Không thể kết nối với VietRadar. Vui lòng thử lại." }
        : error.data,
      { status, headers },
    );
  }
}
