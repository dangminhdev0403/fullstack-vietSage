import { HttpError } from "@/core/http/http-error";
import { adminService } from "@/features/admin/service/admin-service-instance";
import type { OnboardingExcelCommitInput } from "@/features/admin/types/hotel-onboarding-excel-contract";
import {
  httpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "../../../_utils";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return validationErrorResponse("Dữ liệu gửi lên không phải JSON hợp lệ.");
  }

  try {
    const data = await adminService.commitHotelOnboardingExcel(
      payload as OnboardingExcelCommitInput,
    );
    return successResponse(data, 201, "Đã khởi tạo khách sạn từ file Excel onboarding");
  } catch (error) {
    if (error instanceof HttpError) {
      return httpErrorResponse(error);
    }
    return unknownServerErrorResponse();
  }
}
