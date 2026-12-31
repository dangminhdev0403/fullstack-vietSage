"use client";

import { useMemo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";

import { guestBreakfastResource } from "../resources/breakfast-resource";
import type { GuestUpsertBreakfastOrderInput } from "../types/breakfast-contract";

export function useGuestBreakfast(options: {
  sessionToken: string | null;
  locale: string;
  serviceDate?: string;
  enabled?: boolean;
}) {
  const { sessionToken, locale, serviceDate, enabled = true } = options;

  const bound = useMemo(
    () =>
      guestBreakfastResource.bind({
        sessionToken: sessionToken ?? "",
        locale,
      }),
    [sessionToken, locale],
  );

  const menuOptions = useMemo(
    () => bound.queries.menu.options({ serviceDate }),
    [bound, serviceDate],
  );

  const query = useQuery({
    ...menuOptions,
    enabled: Boolean(enabled && sessionToken),
    staleTime: 10_000,
    refetchOnWindowFocus: "always",
    refetchInterval: ({ state }) =>
      state.data?.currentOrder?.status === "SUBMITTED" ||
      state.data?.currentOrder?.status === "CONFIRMED"
        ? 20_000
        : false,
  });

  const upsertMutation = useMutation(bound.mutations.upsertOrder.options());
  const cancelMutation = useMutation(bound.mutations.cancelOrder.options());

  return {
    data: query.data ?? null,
    dataUpdatedAt: query.dataUpdatedAt,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    submitOrder: (payload: GuestUpsertBreakfastOrderInput) => upsertMutation.mutateAsync(payload),
    isSubmitting: upsertMutation.isPending,
    cancelOrder: (orderId: string, expectedUpdatedAt: string, reason?: string) =>
      cancelMutation.mutateAsync({ orderId, expectedUpdatedAt, reason }),
    isCancelling: cancelMutation.isPending,
  };
}
