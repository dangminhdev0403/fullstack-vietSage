import { HttpError } from "@/core/http/http-error";
import { adminService } from "@/features/admin/service/admin-service-instance";
import type { AdminHotelReportDetailRange } from "@/features/admin-hotel-reports/types/admin-hotel-reports-contract";

import {
  httpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
  validationErrorResponse,
} from "../../_utils";

export const dynamic = "force-dynamic";

type Params = {
  params: Promise<{ hotelId: string }>;
};

export async function GET(request: Request, context: Params) {
  const { hotelId } = await context.params;
  if (!hotelId?.trim()) {
    return validationErrorResponse("hotelId is required");
  }

  try {
    const { searchParams } = new URL(request.url);
    const range = (searchParams.get("range")?.trim() ||
      undefined) as AdminHotelReportDetailRange | undefined;
    const from = searchParams.get("from")?.trim() || undefined;
    const to = searchParams.get("to")?.trim() || undefined;

    const data = await adminService.getAdminHotelReportDetail({
      hotelId: hotelId.trim(),
      query: {
        ...(range ? { range } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      },
    });

    return successResponse(data, 200, "Admin hotel report detail retrieved");
  } catch (error) {
    if (error instanceof HttpError) {
      return httpErrorResponse(error);
    }
    return unknownServerErrorResponse(error);
  }
}
