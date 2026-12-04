"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { MarketplaceSettlementPageQuery } from "@/features/marketplace/types/marketplace-contract";
import { hotelPartnerSettlementsResource } from "../resources/hotel-partner-settlements-resource";

export function useHotelPartnerSettlements(hotelId: string, input: MarketplaceSettlementPageQuery) {
  const resource = hotelPartnerSettlementsResource.bind({ hotelId });
  const list = useQuery({ ...resource.queries.list.options(input), enabled: Boolean(hotelId) });
  const revenue = useQuery({ ...resource.queries.revenue.options(undefined), enabled: Boolean(hotelId) });
  const settle = useMutation(resource.mutations.settle.options());
  const settleBatch = useMutation(resource.mutations.settleBatch.options());

  return { list, revenue, settle, settleBatch };
}
