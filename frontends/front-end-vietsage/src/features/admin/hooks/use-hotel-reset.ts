"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { hotelResetResource } from "../resources/hotel-reset-resource";

export function useHotelReset(hotelId: string | undefined) {
  const resource = hotelResetResource.bind({ hotelId: hotelId ?? "" });
  const backups = useQuery({
    ...resource.queries.list.options(undefined as never),
    enabled: Boolean(hotelId),
    gcTime: 0,
    retry: false,
  });
  const mutation = useMutation({ ...resource.mutations.execute.options(), retry: false });
  return { backups, execute: mutation.mutateAsync, isPending: mutation.isPending };
}
