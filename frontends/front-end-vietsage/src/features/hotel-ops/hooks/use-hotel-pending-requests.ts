"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { requestQueueResource } from "@/features/hotel-ops/resources/request-queue-resource";
import { ownerRequestRealtimeManager } from "@/features/request-realtime/owner-request-realtime-manager";
import type { StaffRequestListItem } from "@/features/hotel-ops/types/hotel-ops-contract";
import {
  applyPendingRequestArrival,
  applyPendingRequestStatusUpdate,
  computePendingRequestBadgeView,
  createInitialPendingArrivalState,
  isEventScopedToHotel,
  type FreshRequestArrival,
  type PendingArrivalState,
} from "../utils/pending-requests-badge";

export type { FreshRequestArrival };

export type UseHotelPendingRequestsOptions = {
  enabled?: boolean;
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
  const [arrivalState, setArrivalState] = useState<PendingArrivalState>(() =>
    createInitialPendingArrivalState(hotelId),
  );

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

    const recordArrival = (arrival: FreshRequestArrival, eventHotelId?: string | null) => {
      setArrivalState((prev) =>
        applyPendingRequestArrival(prev, {
          activeHotelId: hotelId,
          eventHotelId,
          currentUpdatedAt: dataUpdatedAtRef.current,
          arrival,
        }),
      );
    };

    const unsubscribe = ownerRequestRealtimeManager.subscribe(hotelId, {
      onCreated: (event: unknown) => {
        const request = event as (Partial<StaffRequestListItem> & { hotelId?: string }) | null;
        if (!isEventScopedToHotel(hotelId, request?.hotelId)) return;
        recordArrival(
          {
            id: request?.id ?? `req-${Date.now()}`,
            roomNumber: request?.roomNumber,
            title: request?.displayName,
            isUrgent: request?.priority === "URGENT",
          },
          request?.hotelId,
        );
        reconcile();
      },
      onUpdated: (event: unknown) => {
        const request = event as (Partial<StaffRequestListItem> & { hotelId?: string }) | null;
        if (!isEventScopedToHotel(hotelId, request?.hotelId)) return;
        const status = String(request?.status ?? "");
        setArrivalState((prev) =>
          applyPendingRequestStatusUpdate(prev, {
            activeHotelId: hotelId,
            eventHotelId: request?.hotelId,
            status,
            currentUpdatedAt: dataUpdatedAtRef.current,
          }),
        );
        reconcile();
      },
      onAnswered: () => {
        reconcile();
      },
      onExternalOrderCreated: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          orderId?: string;
          roomNumber?: string;
          serviceName?: string;
        } | null;
        if (!isEventScopedToHotel(hotelId, raw?.hotelId)) return;
        recordArrival(
          {
            id: raw?.orderId ?? `ext-${Date.now()}`,
            roomNumber: raw?.roomNumber,
            title: raw?.serviceName ?? "Dịch vụ đối tác",
            isUrgent: false,
          },
          raw?.hotelId,
        );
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

  const { pendingCount, hasFreshArrival, latestArrival } = computePendingRequestBadgeView({
    activeHotelId: hotelId,
    arrivalState,
    serverPendingCount: query.data?.statuses?.PENDING ?? 0,
    queryDataUpdatedAt: query.dataUpdatedAt,
  });

  return {
    pendingCount,
    hasFreshArrival,
    latestArrival,
    clearFreshArrival,
  };
}
