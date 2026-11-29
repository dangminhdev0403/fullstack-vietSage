import { authService } from "@/features/auth/service/auth-service-instance";
import { createRequestRedirectUrl } from "@/features/auth/utils/redirect-isolation-core";
import { scannerBearer, scannerFailure, scannerResponse } from "../response";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const accessToken = scannerBearer(request);
  if (!accessToken) return scannerResponse({ error: "UNAUTHORIZED" }, 401);

  try {
    const result = await authService.createScannerWebTicket(accessToken);
    const ticket = new URLSearchParams(new URL(result.url).hash.slice(1)).get("ticket");
    if (!ticket || !/^[0-9a-f]{64}$/.test(ticket)) {
      return scannerResponse({ error: "SCANNER_AUTH_UNAVAILABLE" }, 503);
    }

    const url = createRequestRedirectUrl("/scanner/account/restore", request);
    url.hash = new URLSearchParams({ ticket }).toString();
    return scannerResponse({ url: url.toString() });
  } catch (error) {
    return scannerFailure(error, "Chưa thể mở phiên VietSage từ Scanner.");
  }
}
