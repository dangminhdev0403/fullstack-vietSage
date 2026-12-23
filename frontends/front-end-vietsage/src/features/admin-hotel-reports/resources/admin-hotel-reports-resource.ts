import {
  createResource,
  defineQuery,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";

import { adminHotelReportsRepository } from "../repositories/admin-hotel-reports-repository";
import type {
  AdminHotelReportDetailQuery,
  AdminHotelReportDetailResponse,
  AdminHotelReportsOverviewQuery,
  AdminHotelReportsOverviewResponse,
} from "../types/admin-hotel-reports-contract";

export type AdminHotelReportsScope = {
  scope: "platform";
};

export const adminHotelReportsResource = createResource<AdminHotelReportsScope>()({
  namespace: ["vietsage"],
  name: "admin-hotel-reports",
  scopeKey: () => ["admin", "hotel-reports"],
  queries: {
    overview: defineQuery({
      inputKey: (query: AdminHotelReportsOverviewQuery) => [
        "overview",
        query.range ?? "today",
        query.from ?? "",
        query.to ?? "",
        query.search ?? "",
        query.activityLevel ?? "all",
        query.sortBy ?? "occupancy",
        query.sortDir ?? "desc",
        query.page ?? 1,
        query.limit ?? 25,
      ],
      queryFn: ({
        input,
        signal,
      }: ResourceQueryContext<
        AdminHotelReportsScope,
        AdminHotelReportsOverviewQuery
      >): Promise<AdminHotelReportsOverviewResponse> =>
        adminHotelReportsRepository.getOverview(input, signal),
    }),
    detail: defineQuery({
      inputKey: (input: { hotelId: string; query: AdminHotelReportDetailQuery }) => [
        "detail",
        input.hotelId,
        input.query.range ?? "14d",
        input.query.from ?? "",
        input.query.to ?? "",
      ],
      queryFn: ({
        input,
        signal,
      }: ResourceQueryContext<
        AdminHotelReportsScope,
        { hotelId: string; query: AdminHotelReportDetailQuery }
      >): Promise<AdminHotelReportDetailResponse> =>
        adminHotelReportsRepository.getDetail(input.hotelId, input.query, signal),
    }),
  },
});
