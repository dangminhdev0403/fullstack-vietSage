import { HttpError } from "@/core/http/http-error";
import { adminService } from "@/features/admin/service/admin-service-instance";
import { httpErrorResponse, successResponse, unknownServerErrorResponse } from "../../../../../../_utils";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ hotelId: string; backupId: string }> },
) {
  const { hotelId, backupId } = await params;
  try {
    const data = await adminService.changeHotelResetBackup(hotelId, backupId, "restore");
    return successResponse(data);
  } catch (error) {
    if (error instanceof HttpError) return httpErrorResponse(error);
    return unknownServerErrorResponse();
  }
}
