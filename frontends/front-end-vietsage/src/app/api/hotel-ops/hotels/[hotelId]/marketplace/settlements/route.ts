import { executeHotelOpsBackendRequest, hotelOpsHttpErrorResponse, successResponse, unknownServerErrorResponse } from "@/app/api/hotel-ops/_utils";
import { HttpError } from "@/core/http/http-error";
import { servicePortalClient } from "@/features/service-portal/service-client";

type Params = { params: Promise<{ hotelId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { hotelId } = await params;
  const query = new URL(request.url).searchParams;
  const status = query.get("status") ?? undefined;
  try {
    if (query.has("page")) {
      const page = await executeHotelOpsBackendRequest("hotel partner settlement page", (token) =>
        servicePortalClient.hotelPartnerSettlementsPage(token, hotelId, query),
      );
      return page instanceof Response ? page : successResponse(page);
    }
    const data = await executeHotelOpsBackendRequest("hotel partner settlements", (token) =>
      servicePortalClient.hotelPartnerSettlements(token, hotelId, status),
    );
    return data instanceof Response ? data : successResponse(data);
  } catch (error) {
    return error instanceof HttpError ? hotelOpsHttpErrorResponse(error) : unknownServerErrorResponse();
  }
}
