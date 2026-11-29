import { auth } from "@/auth";
import { authService } from "@/features/auth/service/auth-service-instance";
import { isAllowedApiMutationRequest } from "@/features/security/api-mutation-origin";
import { readServerSessionTokens } from "@/libs/server-session-tokens";
import { scannerFailure, scannerJson, scannerResponse } from "../response";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isAllowedApiMutationRequest(request)) return scannerResponse({ error: "INVALID_ORIGIN" }, 403);

  const session = await auth();
  if (!session?.user?.id) return scannerResponse({ error: "UNAUTHORIZED" }, 401);

  const tokens = await readServerSessionTokens();
  if (!tokens.accessToken) return scannerResponse({ error: "UNAUTHORIZED" }, 401);

  const { port, state, challenge, trustedConsent } = await scannerJson(request);
  if (typeof port !== "number" || typeof state !== "string" || typeof challenge !== "string" ||
      (trustedConsent !== undefined && typeof trustedConsent !== "boolean")) {
    return scannerResponse({ error: "INVALID_REQUEST" }, 400);
  }

  try {
    const result = await authService.authorizeScannerAccount(
      { port, state, challenge, trustedConsent: trustedConsent ?? false },
      tokens.accessToken,
    );

    const response = scannerResponse({ code: result.code, redirectUrl: result.redirectUrl });
    if (trustedConsent && result.consentProof) {
      response.cookies.set("vs_scanner_consent_proof", result.consentProof, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 3600,
      });
    }
    return response;
  } catch (error) {
    return scannerFailure(error, "Chưa thể cấp quyền liên kết tài khoản Scanner.");
  }
}
