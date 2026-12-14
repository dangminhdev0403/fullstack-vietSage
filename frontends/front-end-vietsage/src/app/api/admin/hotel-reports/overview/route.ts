import { HttpError } from "@/core/http/http-error";
import { adminService } from "@/features/admin/service/admin-service-instance";
import type {
  AdminHotelReportsActivityFilter,
  AdminHotelReportsRange,
  AdminHotelReportsSortBy,
  AdminHotelReportsSortDir,
} from "@/features/admin-hotel-reports/types/admin-hotel-reports-contract";

import {
  httpErrorResponse,
  successResponse,
  unknownServerErrorResponse,
} from "../../_utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const range = (searchParams.get("range")?.trim() ||
      undefined) as AdminHotelReportsRange | undefined;
    const from = searchParams.get("from")?.trim() || undefined;
    const to = searchParams.get("to")?.trim() || undefined;
    const search = searchParams.get("search")?.trim() || undefined;
    const activityLevel = (searchParams.get("activityLevel")?.trim() ||
      undefined) as AdminHotelReportsActivityFilter | undefined;
    const sortBy = (searchParams.get("sortBy")?.trim() ||
      undefined) as AdminHotelReportsSortBy | undefined;
    const sortDir = (searchParams.get("sortDir")?.trim() ||
      undefined) as AdminHotelReportsSortDir | undefined;
    const pageRaw = searchParams.get("page");
    const limitRaw = searchParams.get("limit");
    const page = pageRaw ? Number(pageRaw) : undefined;
    const limit = limitRaw ? Number(limitRaw) : undefined;

    const data = await adminService.getAdminHotelReportsOverview({
      query: {
        ...(range ? { range } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(search ? { search } : {}),
        ...(activityLevel ? { activityLevel } : {}),
        ...(sortBy ? { sortBy } : {}),
        ...(sortDir ? { sortDir } : {}),
        ...(Number.isFinite(page) ? { page } : {}),
        ...(Number.isFinite(limit) ? { limit } : {}),
      },
    });

    return successResponse(data, 200, "Admin hotel reports overview retrieved");
  } catch (error) {
    if (error instanceof HttpError) {
      return httpErrorResponse(error);
    }
    return unknownServerErrorResponse(error);
  }
}
