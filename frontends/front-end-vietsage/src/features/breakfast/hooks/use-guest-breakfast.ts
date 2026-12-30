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
  });

  const upsertMutation = useMutation(bound.mutations.upsertOrder.options());
  const cancelMutation = useMutation(bound.mutations.cancelOrder.options());

  return {
    data: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    submitOrder: (payload: GuestUpsertBreakfastOrderInput) =>
      upsertMutation.mutateAsync(payload),
    isSubmitting: upsertMutation.isPending,
    cancelOrder: (orderId: string, reason?: string) =>
      cancelMutation.mutateAsync({ orderId, reason }),
    isCancelling: cancelMutation.isPending,
  };
}
