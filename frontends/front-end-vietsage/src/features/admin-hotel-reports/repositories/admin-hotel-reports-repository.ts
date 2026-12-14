import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type {
  AdminHotelReportDetailQuery,
  AdminHotelReportDetailResponse,
  AdminHotelReportsOverviewQuery,
  AdminHotelReportsOverviewResponse,
} from "../types/admin-hotel-reports-contract";

function buildQueryString(
  params: Record<string, string | number | undefined>,
): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export const adminHotelReportsRepository = {
  async getOverview(
    query: AdminHotelReportsOverviewQuery,
    signal?: AbortSignal,
  ): Promise<AdminHotelReportsOverviewResponse> {
    const qs = buildQueryString({
      range: query.range,
      from: query.from,
      to: query.to,
      search: query.search,
      activityLevel: query.activityLevel,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      page: query.page,
      limit: query.limit,
    });
    const payload = await requestInternalApiEnvelope<AdminHotelReportsOverviewResponse>(
      `/api/admin/hotel-reports/overview${qs}`,
      {
        method: "GET",
        signal,
      },
    );
    return payload.data;
  },

  async getDetail(
    hotelId: string,
    query: AdminHotelReportDetailQuery,
    signal?: AbortSignal,
  ): Promise<AdminHotelReportDetailResponse> {
    const qs = buildQueryString({
      range: query.range,
      from: query.from,
      to: query.to,
    });
    const payload = await requestInternalApiEnvelope<AdminHotelReportDetailResponse>(
      `/api/admin/hotel-reports/${encodeURIComponent(hotelId)}${qs}`,
      {
        method: "GET",
        signal,
      },
    );
    return payload.data;
  },
};
