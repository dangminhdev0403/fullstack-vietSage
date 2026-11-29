import { authService } from "@/features/auth/service/auth-service-instance";
import { scannerFailure, scannerJson, scannerResponse } from "../response";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { code, verifier } = await scannerJson(request);
  if (typeof code !== "string" || typeof verifier !== "string") {
    return scannerResponse({ error: "INVALID_REQUEST" }, 400);
  }

  try {
    return scannerResponse(await authService.exchangeScannerAccount({ code, verifier }));
  } catch (error) {
    return scannerFailure(error, "Chưa thể liên kết tài khoản Scanner.");
  }
}
