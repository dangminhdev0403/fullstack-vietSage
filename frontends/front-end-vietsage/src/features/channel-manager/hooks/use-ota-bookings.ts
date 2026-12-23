"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { channelManagerResource } from "../api/channel-manager.resource";
import type { OtaBookingPageInput } from "../types/channel-manager.types";

export function useOwnerOtaBookings(hotelId: string, input: OtaBookingPageInput) {
  const scope = channelManagerResource.bind({ hotelId, roleScope: "owner" });
  return useQuery({
    ...scope.queries.otaBookings.options(input),
    placeholderData: keepPreviousData,
  });
}
