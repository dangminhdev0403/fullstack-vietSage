"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { adminHotelReportsResource } from "../resources/admin-hotel-reports-resource";
import type {
  AdminHotelReportDetailQuery,
  AdminHotelReportsOverviewQuery,
  AdminHotelReportsOverviewResponse,
} from "../types/admin-hotel-reports-contract";

const boundResource = adminHotelReportsResource.bind({ scope: "platform" });

export function useAdminHotelReportsOverview(
  query: AdminHotelReportsOverviewQuery,
  initialData?: AdminHotelReportsOverviewResponse,
) {
  const queryOptions = useMemo(
    () => boundResource.queries.overview.options(query),
    [query],
  );

  return useQuery({
    ...queryOptions,
    initialData,
    staleTime: 30_000,
    placeholderData: (previousData) => previousData,
  });
}

export function useAdminHotelReportDetail(
  hotelId: string | null,
  query: AdminHotelReportDetailQuery,
) {
  const queryOptions = useMemo(
    () =>
      boundResource.queries.detail.options({
        hotelId: hotelId ?? "",
        query,
      }),
    [hotelId, query],
  );

  return useQuery({
    ...queryOptions,
    enabled: Boolean(hotelId),
    staleTime: 30_000,
    placeholderData: (previousData) =>
      previousData?.hotel?.id === hotelId ? previousData : undefined,
  });
}
