import { authService } from "@/features/auth/service/auth-service-instance";
import { scannerBearer, scannerFailure, scannerResponse } from "../response";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const accessToken = scannerBearer(request);
  if (!accessToken) {
    return scannerResponse({ error: "UNAUTHORIZED", message: "Phiên đăng nhập chưa hợp lệ." }, 401);
  }

  try {
    return scannerResponse(await authService.getScannerAccountContext(accessToken));
  } catch (error) {
    return scannerFailure(error, "Không lấy được thông tin quyền hạn tài khoản.");
  }
}
