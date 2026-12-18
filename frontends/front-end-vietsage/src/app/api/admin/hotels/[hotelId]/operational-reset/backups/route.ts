import { HttpError } from "@/core/http/http-error";
import { adminService } from "@/features/admin/service/admin-service-instance";
import { httpErrorResponse, successResponse, unknownServerErrorResponse } from "@/app/api/admin/_utils";

export async function GET(
  _request: Request,
  context: { params: Promise<{ hotelId: string }> },
) {
  const { hotelId } = await context.params;
  try {
    const data = await adminService.listHotelResetBackups(hotelId);
    const response = successResponse(data);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return error instanceof HttpError ? httpErrorResponse(error) : unknownServerErrorResponse();
  }
}
