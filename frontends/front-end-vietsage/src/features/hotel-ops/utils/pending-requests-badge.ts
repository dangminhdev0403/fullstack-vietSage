export type FreshRequestArrival = {
  id: string;
  roomNumber?: string;
  title?: string;
  isUrgent?: boolean;
};

export type PendingArrivalState = {
  hotelId: string | null;
  optimisticDelta: number;
  deltaBaseUpdatedAt: number;
  hasFreshArrival: boolean;
  latestArrival: FreshRequestArrival | null;
};

export function createInitialPendingArrivalState(hotelId: string | null): PendingArrivalState {
  return {
    hotelId,
    optimisticDelta: 0,
    deltaBaseUpdatedAt: 0,
    hasFreshArrival: false,
    latestArrival: null,
  };
}

/**
 * Ensures realtime QR / external-service events from another hotel never leak
 * into the active hotel's front-desk badge state.
 */
export function isEventScopedToHotel(
  activeHotelId: string | null,
  eventHotelId: string | null | undefined,
): boolean {
  if (!activeHotelId) return false;
  if (!eventHotelId) return true;
  return eventHotelId === activeHotelId;
}

export function applyPendingRequestArrival(
  prev: PendingArrivalState,
  params: {
    activeHotelId: string;
    eventHotelId?: string | null;
    currentUpdatedAt: number;
    arrival: FreshRequestArrival;
  },
): PendingArrivalState {
  if (!isEventScopedToHotel(params.activeHotelId, params.eventHotelId)) {
    return prev;
  }

  const baseDelta =
    prev.hotelId === params.activeHotelId && prev.deltaBaseUpdatedAt === params.currentUpdatedAt
      ? prev.optimisticDelta
      : 0;

  return {
    hotelId: params.activeHotelId,
    optimisticDelta: baseDelta + 1,
    deltaBaseUpdatedAt: params.currentUpdatedAt,
    hasFreshArrival: true,
    latestArrival: params.arrival,
  };
}

export function applyPendingRequestStatusUpdate(
  prev: PendingArrivalState,
  params: {
    activeHotelId: string;
    eventHotelId?: string | null;
    status: string;
    currentUpdatedAt: number;
  },
): PendingArrivalState {
  if (!isEventScopedToHotel(params.activeHotelId, params.eventHotelId)) {
    return prev;
  }

  if (params.status !== "PENDING") {
    return prev;
  }

  return prev.hotelId === params.activeHotelId
    ? { ...prev, hasFreshArrival: true }
    : {
        hotelId: params.activeHotelId,
        optimisticDelta: 0,
        deltaBaseUpdatedAt: params.currentUpdatedAt,
        hasFreshArrival: true,
        latestArrival: null,
      };
}

export function computePendingRequestBadgeView(params: {
  activeHotelId: string | null;
  arrivalState: PendingArrivalState;
  serverPendingCount: number;
  queryDataUpdatedAt: number;
}): {
  pendingCount: number;
  hasFreshArrival: boolean;
  latestArrival: FreshRequestArrival | null;
} {
  const isSameHotel = params.arrivalState.hotelId === params.activeHotelId;
  const effectiveOptimisticDelta =
    isSameHotel && params.arrivalState.deltaBaseUpdatedAt === params.queryDataUpdatedAt
      ? params.arrivalState.optimisticDelta
      : 0;

  return {
    pendingCount: Math.max(0, params.serverPendingCount + effectiveOptimisticDelta),
    hasFreshArrival: isSameHotel ? params.arrivalState.hasFreshArrival : false,
    latestArrival: isSameHotel ? params.arrivalState.latestArrival : null,
  };
}
