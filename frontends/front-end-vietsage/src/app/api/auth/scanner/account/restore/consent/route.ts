import { auth } from "@/auth";
import { authService } from "@/features/auth/service/auth-service-instance";
import { readServerSessionTokens } from "@/libs/server-session-tokens";
import {
  isSecureCookieRequest,
  isStrictSameOriginBrowserPost,
  scannerFailure,
  scannerJson,
  scannerResponse,
} from "../../response";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isStrictSameOriginBrowserPost(request)) {
    return scannerResponse({ error: "INVALID_ORIGIN" }, 403);
  }

  const { ticket, trustBrowser } = await scannerJson(request);
  if (
    typeof ticket !== "string" ||
    ticket.trim().length < 16 ||
    ticket.trim().length > 255 ||
    (trustBrowser !== undefined && typeof trustBrowser !== "boolean")
  ) {
    return scannerResponse({ error: "INVALID_REQUEST" }, 400);
  }

  try {
    const [session, tokens] = await Promise.all([auth(), readServerSessionTokens()]);
    if (session?.user?.id && !session.authError) {
      return scannerResponse(
        {
          error: "DIFFERENT_ACCOUNT_ALREADY_LOGGED_IN",
          message: "Trình duyệt đang đăng nhập tài khoản khác. Vui lòng đăng xuất trước khi tiếp tục.",
        },
        409,
      );
    }

    const result = await authService.grantScannerRestoreConsent(
      { ticket: ticket.trim() },
      tokens.accessToken ?? undefined,
    );

    // Never expose raw consentProof in JSON body; bind it strictly inside HttpOnly cookie.
    const response = scannerResponse({ ok: true, email: result.email });
    const secure = isSecureCookieRequest(request);
    if (trustBrowser !== false) {
      response.cookies.set("vs_scanner_consent_proof", result.consentProof, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 3600,
      });
      response.cookies.delete("vs_scanner_consent_once");
    } else {
      response.cookies.set("vs_scanner_consent_once", result.consentProof, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: 60,
      });
      response.cookies.delete("vs_scanner_consent_proof");
    }
    return response;
  } catch (error) {
    return scannerFailure(error, "Không thể xác nhận mở phiên VietSage.");
  }
}
