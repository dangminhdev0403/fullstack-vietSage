import { authService } from "@/features/auth/service/auth-service-instance";
import { scannerFailure, scannerJson, scannerResponse } from "../response";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { email, password, trustedConsent } = await scannerJson(request);
  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !email.trim() ||
    !password ||
    (trustedConsent !== undefined && typeof trustedConsent !== "boolean")
  ) {
    return scannerResponse(
      { error: "INVALID_REQUEST", message: "Vui lòng nhập đầy đủ email và mật khẩu." },
      400,
    );
  }

  try {
    return scannerResponse(
      await authService.loginScannerAccount({
        email: email.trim(),
        password,
        ...(trustedConsent !== undefined ? { trustedConsent } : {}),
      }),
    );
  } catch (error) {
    return scannerFailure(error, "Email hoặc mật khẩu không đúng.");
  }
}
