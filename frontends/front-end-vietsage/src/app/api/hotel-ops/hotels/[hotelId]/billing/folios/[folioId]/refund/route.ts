import { HttpError } from "@/core/http/http-error";
import { billingService } from "@/features/billing/service/billing-service-instance";
import {
  executeHotelOpsBackendRequest,
  hotelOpsHttpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "@/app/api/hotel-ops/_utils";

type Params = { params: Promise<{ hotelId: string; folioId: string }> };

export async function POST(request: Request, context: Params) {
  const { hotelId, folioId } = await context.params;
  if (!hotelId || !folioId) return validationErrorResponse("hotelId and folioId are required");
  try {
    const input = await request.json().catch(() => ({}));
    const data = await executeHotelOpsBackendRequest("refund at checkout", (accessToken) =>
      billingService.refundAtCheckout(hotelId, folioId, input, { accessToken }),
    );
    if (data instanceof Response) return data;
    return successResponse(data, 200, "Đã ghi nhận trả lại khách");
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}
