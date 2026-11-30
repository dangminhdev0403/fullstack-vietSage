import { authService } from "@/features/auth/service/auth-service-instance";
import { scannerBearer, scannerFailure, scannerJson, scannerResponse } from "../../response";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const accessToken = scannerBearer(request);
  if (!accessToken) {
    return scannerResponse({ error: "UNAUTHORIZED", message: "Cần đăng nhập tài khoản trước khi kết nối trạm." }, 401);
  }

  const { hotelId, replaceExisting } = await scannerJson(request);
  if (
    typeof hotelId !== "string" ||
    !hotelId.trim() ||
    (replaceExisting !== undefined && typeof replaceExisting !== "boolean")
  ) {
    return scannerResponse({ error: "INVALID_REQUEST", message: "Thiếu mã khách sạn hợp lệ." }, 400);
  }

  try {
    return scannerResponse(
      await authService.bindScannerWorkstation(accessToken, {
        hotelId: hotelId.trim(),
        replaceExisting: replaceExisting === true,
      }),
      201,
    );
  } catch (error) {
    return scannerFailure(error, "Chưa thể kết nối trạm lễ tân cho khách sạn này.");
  }
}
