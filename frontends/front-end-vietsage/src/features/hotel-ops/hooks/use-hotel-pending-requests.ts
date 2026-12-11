"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { requestQueueResource } from "@/features/hotel-ops/resources/request-queue-resource";
import { ownerRequestRealtimeManager } from "@/features/request-realtime/owner-request-realtime-manager";
import type { StaffRequestListItem } from "@/features/hotel-ops/types/hotel-ops-contract";

export type UseHotelPendingRequestsOptions = {
  enabled?: boolean;
};

export type FreshRequestArrival = {
  id: string;
  roomNumber?: string;
  title?: string;
  isUrgent?: boolean;
};

type PendingArrivalState = {
  hotelId: string | null;
  optimisticDelta: number;
  deltaBaseUpdatedAt: number;
  hasFreshArrival: boolean;
  latestArrival: FreshRequestArrival | null;
};

function useOptionalQueryClient() {
  try {
    return useQueryClient();
  } catch {
    return null;
  }
}

export function useHotelPendingRequests(
  hotelId: string | null,
  options?: UseHotelPendingRequestsOptions,
) {
  const queryClient = useOptionalQueryClient();
  const isEnabled = Boolean(hotelId && options?.enabled !== false && queryClient);
  const [arrivalState, setArrivalState] = useState<PendingArrivalState>(() => ({
    hotelId,
    optimisticDelta: 0,
    deltaBaseUpdatedAt: 0,
    hasFreshArrival: false,
    latestArrival: null,
  }));

  const summaryOptions = useMemo(
    () =>
      requestQueueResource
        .bind({
          basePath: `/api/hotel-ops/hotels/${encodeURIComponent(hotelId ?? "")}/requests`,
        })
        .queries.summary.options(undefined as never),
    [hotelId],
  );

  const query = useQuery({
    ...summaryOptions,
    enabled: isEnabled,
    staleTime: 15_000,
    refetchInterval: isEnabled ? 60_000 : false,
  });

  const dataUpdatedAtRef = useRef(query.dataUpdatedAt);
  useEffect(() => {
    dataUpdatedAtRef.current = query.dataUpdatedAt;
  }, [query.dataUpdatedAt]);

  useEffect(() => {
    if (!isEnabled || !hotelId || !queryClient) return;

    const reconcile = () => {
      void queryClient.invalidateQueries({ queryKey: summaryOptions.queryKey });
    };

    const recordArrival = (arrival: FreshRequestArrival) => {
      setArrivalState((prev) => {
        const currentUpdatedAt = dataUpdatedAtRef.current;
        const baseDelta =
          prev.hotelId === hotelId && prev.deltaBaseUpdatedAt === currentUpdatedAt
            ? prev.optimisticDelta
            : 0;
        return {
          hotelId,
          optimisticDelta: baseDelta + 1,
          deltaBaseUpdatedAt: currentUpdatedAt,
          hasFreshArrival: true,
          latestArrival: arrival,
        };
      });
    };

    const unsubscribe = ownerRequestRealtimeManager.subscribe(hotelId, {
      onCreated: (event: unknown) => {
        const request = event as Partial<StaffRequestListItem> | null;
        recordArrival({
          id: request?.id ?? `req-${Date.now()}`,
          roomNumber: request?.roomNumber,
          title: request?.displayName,
          isUrgent: request?.priority === "URGENT",
        });
        reconcile();
      },
      onUpdated: (event: unknown) => {
        const request = event as Partial<StaffRequestListItem> | null;
        const status = String(request?.status ?? "");
        if (status === "PENDING") {
          setArrivalState((prev) =>
            prev.hotelId === hotelId
              ? { ...prev, hasFreshArrival: true }
              : {
                  hotelId,
                  optimisticDelta: 0,
                  deltaBaseUpdatedAt: dataUpdatedAtRef.current,
                  hasFreshArrival: true,
                  latestArrival: null,
                },
          );
        }
        reconcile();
      },
      onAnswered: () => {
        reconcile();
      },
      onExternalOrderCreated: (event: unknown) => {
        const raw = event as {
          orderId?: string;
          roomNumber?: string;
          serviceName?: string;
        } | null;
        recordArrival({
          id: raw?.orderId ?? `ext-${Date.now()}`,
          roomNumber: raw?.roomNumber,
          title: raw?.serviceName ?? "Dịch vụ đối tác",
          isUrgent: false,
        });
        reconcile();
      },
      onExternalOrderStatusChanged: () => {
        reconcile();
      },
      onExternalOrderHotelAcknowledged: () => {
        reconcile();
      },
      onReconnect: reconcile,
    });

    return unsubscribe;
  }, [hotelId, isEnabled, queryClient, summaryOptions]);

  const clearFreshArrival = useCallback(() => {
    setArrivalState((prev) => ({
      ...prev,
      hasFreshArrival: false,
      latestArrival: null,
    }));
  }, []);

  const isSameHotel = arrivalState.hotelId === hotelId;
  const effectiveOptimisticDelta =
    isSameHotel && arrivalState.deltaBaseUpdatedAt === query.dataUpdatedAt
      ? arrivalState.optimisticDelta
      : 0;
  const hasFreshArrival = isSameHotel ? arrivalState.hasFreshArrival : false;
  const latestArrival = isSameHotel ? arrivalState.latestArrival : null;
  const serverPending = query.data?.statuses?.PENDING ?? 0;
  const pendingCount = Math.max(0, serverPending + effectiveOptimisticDelta);

  return {
    pendingCount,
    hasFreshArrival,
    latestArrival,
    clearFreshArrival,
  };
}
