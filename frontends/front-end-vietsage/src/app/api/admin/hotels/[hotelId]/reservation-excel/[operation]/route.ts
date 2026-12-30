import { HttpError } from "@/core/http/http-error";
import { adminService } from "@/features/admin/service/admin-service-instance";
import {
  httpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "../../../../_utils";

type Context = { params: Promise<{ hotelId: string; operation: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { hotelId, operation } = await params;
  if (operation !== "template") return validationErrorResponse("Thao tác Excel không hợp lệ.");
  try {
    const data = await adminService.requestReservationExcel(hotelId, operation);
    return successResponse(data, 200, "Đã tải file mẫu.");
  } catch (error) {
    return error instanceof HttpError ? httpErrorResponse(error) : unknownServerErrorResponse(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  const { hotelId, operation } = await params;
  if (operation !== "preview" && operation !== "commit") {
    return validationErrorResponse("Thao tác Excel không hợp lệ.");
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return validationErrorResponse("Dữ liệu gửi lên không phải JSON hợp lệ.");
  }
  try {
    const data = await adminService.requestReservationExcel(hotelId, operation, body);
    return successResponse(data, 200, operation === "preview" ? "Đã kiểm tra file." : "Đã ghi đặt phòng.");
  } catch (error) {
    return error instanceof HttpError ? httpErrorResponse(error) : unknownServerErrorResponse(error);
  }
}
