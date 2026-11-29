import { authService } from "@/features/auth/service/auth-service-instance";
import { scannerFailure, scannerJson, scannerResponse } from "../response";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { refreshToken, idempotencyKey: bodyKey } = await scannerJson(request);
  if (typeof refreshToken !== "string" || (bodyKey !== undefined && typeof bodyKey !== "string")) {
    return scannerResponse({ error: "INVALID_REQUEST" }, 400);
  }

  const idempotencyKey = request.headers.get("idempotency-key") ?? bodyKey;
  try {
    return scannerResponse(await authService.refreshScannerAccount({ refreshToken, idempotencyKey }, idempotencyKey));
  } catch (error) {
    return scannerFailure(error, "Chưa thể làm mới phiên Scanner.");
  }
}
