import { HttpError } from "@/core/http/http-error";
import { adminService } from "@/features/admin/service/admin-service-instance";
import {
  httpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
} from "../../../_utils";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await adminService.downloadHotelOnboardingExcelTemplate();
    return successResponse(data, 200, "Đã tạo file Excel mẫu onboarding khách sạn");
  } catch (error) {
    if (error instanceof HttpError) {
      return httpErrorResponse(error);
    }
    return unknownServerErrorResponse();
  }
}
