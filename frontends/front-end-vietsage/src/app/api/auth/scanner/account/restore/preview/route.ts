import { cookies } from "next/headers";

import { auth } from "@/auth";
import { authService } from "@/features/auth/service/auth-service-instance";
import { readServerSessionTokens } from "@/libs/server-session-tokens";
import {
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

  const { ticket } = await scannerJson(request);
  if (typeof ticket !== "string" || ticket.trim().length < 16 || ticket.trim().length > 255) {
    return scannerResponse({ error: "INVALID_REQUEST" }, 400);
  }

  try {
    const cookieStore = await cookies();
    const consentProof = cookieStore.get("vs_scanner_consent_proof")?.value;
    const [session, tokens] = await Promise.all([auth(), readServerSessionTokens()]);
    const hasActiveBrowserSession = Boolean(session?.user?.id && !session.authError);
    const preview = await authService.previewScannerRestore(
      {
        ticket: ticket.trim(),
        ...(consentProof ? { consentProof } : {}),
      },
      tokens.accessToken ?? undefined,
    );
    if (hasActiveBrowserSession && !preview.sameAccount && !preview.differentAccount) {
      return scannerResponse({ ...preview, differentAccount: true });
    }
    return scannerResponse(preview);
  } catch (error) {
    return scannerFailure(error, "Vé khôi phục phiên không hợp lệ hoặc đã hết hạn.");
  }
}
