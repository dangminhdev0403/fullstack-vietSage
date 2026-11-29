import { authService } from "@/features/auth/service/auth-service-instance";
import { scannerBearer, scannerFailure, scannerResponse } from "./response";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  const accessToken = scannerBearer(request);
  if (!accessToken) return scannerResponse({ error: "UNAUTHORIZED" }, 401);

  try {
    if (await authService.logoutScannerAccount(accessToken)) {
      return scannerResponse({ success: true });
    }
    return scannerResponse({ error: "SCANNER_AUTH_UNAVAILABLE" }, 503);
  } catch (error) {
    return scannerFailure(error, "Chưa thể đăng xuất tài khoản Scanner.");
  }
}
