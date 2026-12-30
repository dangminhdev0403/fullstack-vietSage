"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { SwalVietSage, showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { promptAndCancelReservation } from "@/features/hotel-ops/utils/cancel-reservation-action";
import { filterExtraOccupants } from "@/features/hotel-ops/utils/hotel-ops-display";
import { formatFriendlyHotelOpsError } from "@/features/hotel-ops/utils/check-in-error";
import { staffRoomsRepository } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import { roomPlanResource } from "@/features/hotel-ops/resources/room-plan-resource";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import {
  clampRoomPlanRange,
  hasRoomPlanConflictForRoom,
  isNonSellablePhysicalStatus,
  isTimestampOrDateOverlapping,
  mapRoomStatusConflictLabel,
  parseHotelDateRange,
} from "@/features/hotel-ops/utils/future-room-conflict";
import { EditReservationModal } from "./edit-reservation-modal";
import { RoomCheckoutSettlementModal } from "./room-checkout-settlement-modal";
import type {
  HotelArrival,
  HotelReservationSummary,
  HotelRoomBlock,
  HotelRoomSummary,
  HotelStaySummary,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import type { FolioItem } from "@/features/billing/types/billing-contract";

export type FrontDeskRoomDetailPanelProps = {
  isOpen: boolean;
  onClose: () => void;
  hotelId: string;
  room: HotelRoomSummary | null;
  businessDate?: string | null;
  isHousekeeping?: boolean;
  onProcessingRoomAction?: (room: HotelRoomSummary) => void;
  onUpdateRoomStatus?: (
    room: HotelRoomSummary,
    targetStatus: "AVAILABLE" | "PROCESSING",
  ) => void;
  onToggleRoomBlocked?: (room: HotelRoomSummary) => void;
  canViewBilling?: boolean;
  canCheckoutBilling?: boolean;
  canManageStays?: boolean;
  canCheckOutStay?: boolean;
  canCheckInStay?: boolean;
  canCancelReservation?: boolean;
  onOpenQrPreview?: (room: HotelRoomSummary) => void;
  onExtendStay?: (room: HotelRoomSummary) => void;
  onCheckInReservation?: (reservationId: string, arrival?: unknown) => Promise<void | boolean> | void | boolean;
  onCancelReservationComplete?: () => void | Promise<void>;
  onOpenFutureReservation?: (room: HotelRoomSummary) => void;
  onCreateRoomBlock?: (room: HotelRoomSummary) => void;
  onReleaseRoomBlock?: (room: HotelRoomSummary, block: HotelRoomBlock) => void;
  arrival?: HotelArrival | null;
  triggerElementRef?: React.RefObject<HTMLElement | null>;
};

function formatDateTime(value?: string | Date | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatVnd(val?: number | string | null): string {
  if (val === null || val === undefined || val === "") return "0 ₫";
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) return "0 ₫";
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(num);
}

function calculateNights(start?: string | Date | null, end?: string | Date | null): number {
  if (!start || !end) return 1;
  const d1 = new Date(start).getTime();
  const d2 = new Date(end).getTime();
  if (Number.isNaN(d1) || Number.isNaN(d2) || d2 <= d1) return 1;
  const vnOffsetMs = 7 * 60 * 60 * 1000;
  const dayMs = 1000 * 60 * 60 * 24;
  const startDay = Math.floor((d1 + vnOffsetMs) / dayMs);
  const endDay = Math.floor((d2 + vnOffsetMs) / dayMs);
  const calendarDiff = endDay - startDay;
  if (calendarDiff >= 1) return calendarDiff;
  const nights = Math.round((d2 - d1) / dayMs);
  return Math.max(1, nights);
}

export type RoomCompatibilityData = {
  id?: string;
  roomNumber?: string | null;
  type?: string | null;
  roomTypeName?: string | null;
  capacity?: number | string | null;
  maxOccupancy?: number | string | null;
  floor?: string | number | null;
  zone?: string | null;
  notes?: string | null;
  physicalStatus?: string | null;
  projectedStatus?: string | null;
  statusConflictCode?: string | null;
  status?: string | null;
  activeStay?: HotelStaySummary | null;
  projectedStay?: HotelStaySummary | null;
  projectedReservation?: HotelReservationSummary | null;
  upcomingReservation?: HotelReservationSummary | null;
  projectedBlock?: HotelRoomBlock | null;
};

export type ResolvedRoomStatus =
  | "all"
  | "available"
  | "occupied"
  | "reserved"
  | "overdue"
  | "processing"
  | "maintenance"
  | "blocked";

export type RoomStatusVisual = {
  status: ResolvedRoomStatus;
  label: string;
  icon: string;
  badgeClass: string;
  textColor: string;
};

export type StatusConflictVisual = {
  hasConflict: boolean;
  code: string | null;
  label: string;
  icon: string;
  badgeClass: string;
};

export function resolveRoomStatusModel(
  room?: RoomCompatibilityData | null,
  options?: { isFuture?: boolean; nowTimestamp?: number },
): {
  operational: RoomStatusVisual;
  conflict: StatusConflictVisual;
} {
  const now = options?.nowTimestamp ?? Date.now();
  const isFuture = Boolean(options?.isFuture);

  // 1. Conflict detection from server compatibility field (plus future non-sellable reservation safeguard)
  const physical = (room?.physicalStatus || room?.status || "").toUpperCase();
  const isNonSellablePhysical = isNonSellablePhysicalStatus(physical);
  const rawConflictCode =
    room?.statusConflictCode?.trim() ||
    (isFuture && isNonSellablePhysical && room?.projectedReservation
      ? "NON_SELLABLE_OCCUPIED_CONFLICT"
      : null);
  const hasConflict = Boolean(rawConflictCode);
  const conflictLabel = mapRoomStatusConflictLabel(rawConflictCode);
  const conflict: StatusConflictVisual = {
    hasConflict,
    code: rawConflictCode,
    label: conflictLabel,
    icon: "warning",
    badgeClass: "bg-amber-100 text-amber-950 border border-amber-300",
  };

  // Backend projection is authoritative. Local fields are compatibility-only fallback.
  const stay = room?.activeStay;
  const isOverdue = rawConflictCode?.toUpperCase().includes("OVERDUE") ||
    (!room?.projectedStatus && Boolean(
      stay &&
        !stay.checkedOutAt &&
        stay.plannedCheckOutAt &&
        new Date(stay.plannedCheckOutAt).getTime() < now &&
        ["ACTIVE", "CHECKED_IN", "CHECKOUT_PENDING"].includes(
          (stay.status || "").toUpperCase(),
        ),
    ));

  let opStatus: ResolvedRoomStatus = "available";

  const projected = room?.projectedStatus?.toUpperCase();
  const hasReservationProjection = Boolean(room?.projectedReservation);
  if (hasReservationProjection && physical !== "PROCESSING" && physical !== "DIRTY") {
    // Keep a concrete reservation visible on the room map even when the room's
    // physical state is blocked or under maintenance. The conflict badge still
    // communicates the physical-state mismatch to the front desk.
    opStatus = "reserved";
  } else if (isNonSellablePhysical) {
    opStatus = physical === "MAINTENANCE" ? "maintenance" : "blocked";
  } else if (!isFuture && !stay && ["PROCESSING", "DIRTY"].includes(physical)) {
    opStatus = "processing";
  } else if (isOverdue) {
    opStatus = "overdue";
  } else if (projected) {
    if (projected === "OCCUPIED") opStatus = "occupied";
    else if (
      projected === "RESERVED"
    )
      opStatus = "reserved";
    else if (projected === "PROCESSING") opStatus = "processing";
    else if (projected === "BLOCKED" || projected === "OUT_OF_SERVICE")
      opStatus = "blocked";
    else if (projected === "MAINTENANCE") opStatus = "maintenance";
    else opStatus = "available";
  } else {
    // Compatibility fallback for older room responses.
    const statusUc = room?.status?.toUpperCase();

    if (room?.projectedStay) {
      opStatus = "occupied";
    } else if (
      room?.projectedReservation ||
      statusUc === "RESERVED"
    ) {
      opStatus = "reserved";
    } else if (!isFuture && (room?.activeStay || statusUc === "OCCUPIED")) {
      opStatus = "occupied";
    } else if (!isFuture && statusUc === "PROCESSING") {
      opStatus = "processing";
    } else if (room?.projectedBlock) {
      opStatus =
        room.projectedBlock.kind === "MAINTENANCE" ? "maintenance" : "blocked";
    } else if (
      statusUc === "BLOCKED" ||
      statusUc === "MAINTENANCE" ||
      statusUc === "OUT_OF_SERVICE"
    ) {
      opStatus = "blocked";
    } else {
      opStatus = "available";
    }
  }

  const operationalMap: Record<
    ResolvedRoomStatus,
    { label: string; icon: string; badgeClass: string; textColor: string }
  > = {
    all: {
      label: "TẤT CẢ",
      icon: "apps",
      badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
      textColor: "text-slate-800",
    },
    available: {
      label: "TRỐNG",
      icon: "check_circle",
      badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-300",
      textColor: "text-emerald-700",
    },
    occupied: {
      label: "ĐANG Ở",
      icon: "person",
      badgeClass: "bg-sky-50 text-sky-800 border-sky-300",
      textColor: "text-sky-700",
    },
    reserved: {
      label: "ĐÃ ĐẶT TRƯỚC",
      icon: "event",
      badgeClass: "bg-purple-50 text-purple-800 border-purple-300",
      textColor: "text-purple-700",
    },
    overdue: {
      label: "QUÁ HẠN TRẢ",
      icon: "warning",
      badgeClass: "bg-rose-50 text-rose-700 border-rose-300",
      textColor: "text-rose-700",
    },
    processing: {
      label: "CHỜ DỌN",
      icon: "cleaning_services",
      badgeClass: "bg-amber-50 text-amber-900 border-amber-300",
      textColor: "text-amber-700",
    },
    maintenance: {
      label: "ĐÃ KHÓA",
      icon: "lock",
      badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
      textColor: "text-slate-800",
    },
    blocked: {
      label: "ĐÃ KHÓA",
      icon: "lock",
      badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
      textColor: "text-slate-800",
    },
  };

  const opVisualInfo = operationalMap[opStatus] || operationalMap.available;
  const operational: RoomStatusVisual = {
    status: opStatus,
    ...opVisualInfo,
  };

  return {
    operational,
    conflict,
  };
}

export function formatRoomDisplay(room?: RoomCompatibilityData | null) {
  const roomNumber = room?.roomNumber?.trim() || (room?.id?.trim() ?? "—");
  const type = room?.type?.trim() || room?.roomTypeName?.trim() || "—";
  const roomCapacity = room?.maxOccupancy ?? room?.capacity;
  const capacity =
    roomCapacity !== null &&
    roomCapacity !== undefined &&
    String(roomCapacity).trim() !== "" &&
    Number(roomCapacity) > 0
      ? `${roomCapacity} khách`
      : "—";
  const floor =
    room?.floor !== null &&
    room?.floor !== undefined &&
    String(room.floor).trim() !== ""
      ? `Tầng ${room.floor}`
      : "—";
  const zone =
    room?.zone !== null &&
    room?.zone !== undefined &&
    String(room.zone).trim() !== ""
      ? `Khu ${String(room.zone).trim()}`
      : "—";
  const notes =
    room?.notes !== null &&
    room?.notes !== undefined &&
    String(room.notes).trim() !== ""
      ? String(room.notes).trim()
      : "—";

  return {
    roomNumber,
    type,
    capacity,
    floor,
    zone,
    notes,
  };
}

export function formatBookingInterval(
  start?: string | Date | null,
  end?: string | Date | null,
): string {
  if (!start && !end) return "—";
  if (!start) return `Trả: ${formatDateTime(end)}`;
  if (!end) return `Nhận: ${formatDateTime(start)}`;
  return `${formatDateTime(start)} ➔ ${formatDateTime(end)}`;
}

function formatReservationStatus(status?: string | null): { label: string; className: string } {
  const s = (status || "").toUpperCase();
  if (s === "ARRIVAL_READY" || s === "READY") {
    return { label: "Chờ check-in", className: "text-purple-700 bg-purple-50 border border-purple-200" };
  }
  if (s === "CONFIRMED") {
    return { label: "Đã xác nhận", className: "text-blue-700 bg-blue-50 border border-blue-200" };
  }
  if (s === "CHECKED_IN") {
    return { label: "Đã nhận phòng", className: "text-emerald-700 bg-emerald-50 border border-emerald-200" };
  }
  if (s === "CANCELLED" || s === "CANCELED") {
    return { label: "Đã hủy", className: "text-rose-700 bg-rose-50 border border-rose-200" };
  }
  if (s === "PENDING") {
    return { label: "Chờ xác nhận", className: "text-amber-700 bg-amber-50 border border-amber-200" };
  }
  return { label: "Đã đặt trước", className: "text-purple-700 bg-purple-50 border border-purple-200" };
}

export function FrontDeskRoomDetailPanel({
  isOpen,
  onClose,
  hotelId,
  room,
  businessDate,
  isHousekeeping = false,
  onProcessingRoomAction,
  onUpdateRoomStatus,
  onToggleRoomBlocked,
  canViewBilling = false,
  canCheckoutBilling = false,
  canManageStays = false,
  canCheckOutStay = false,
  canCheckInStay = false,
  canCancelReservation = false,
  onOpenQrPreview,
  onExtendStay,
  onCheckInReservation,
  onCancelReservationComplete,
  onOpenFutureReservation,
  onCreateRoomBlock,
  onReleaseRoomBlock,
  arrival,
  triggerElementRef,
}: FrontDeskRoomDetailPanelProps) {
  const pathname = usePathname();
  const hotelBasePath = pathname?.startsWith("/owner/hotels/")
    ? `/owner/hotels/${encodeURIComponent(hotelId)}`
    : `/hotels/${encodeURIComponent(hotelId)}`;
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descId = useId();

  const [serviceSearch, setServiceSearch] = useState("");
  const [showActiveRequests, setShowActiveRequests] = useState(false);
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [isCancellingReservation, setIsCancellingReservation] = useState(false);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);
  const [nowTimestamp] = useState(() => Date.now());
  const queryClient = useQueryClient();
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isMoveRoomModalOpen, setIsMoveRoomModalOpen] = useState(false);
  const [moveTargetRoomTypeKey, setMoveTargetRoomTypeKey] = useState("");
  const [moveTargetRoomId, setMoveTargetRoomId] = useState("");
  const [moveCustomRateInput, setMoveCustomRateInput] = useState("");
  const [movePreviousRoomStatus, setMovePreviousRoomStatus] = useState<
    "PROCESSING" | "AVAILABLE" | "BLOCKED"
  >("PROCESSING");
  const [movePricingMode, setMovePricingMode] = useState<"KEEP_CURRENT" | "APPLY_FROM_TODAY">("KEEP_CURRENT");
  const [isMovingRoom, setIsMovingRoom] = useState(false);
  const [isCheckoutSettlementOpen, setIsCheckoutSettlementOpen] = useState(false);
  const [conflictCheckoutTarget, setConflictCheckoutTarget] = useState<{
    room: HotelRoomSummary;
    stay: NonNullable<HotelRoomSummary["activeStay"]>;
  } | null>(null);
  const [localReservation, setLocalReservation] = useState<HotelArrival | null>(null);

  const todayYmd = useMemo(() => {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }, []);

  const isFutureDate = Boolean(businessDate && businessDate > todayYmd);
  const isToday = !businessDate || businessDate === todayYmd;

  // Determine stay context (current or projected)
  const stay: HotelStaySummary | null = isFutureDate
    ? (room?.projectedStay ?? null)
    : (room?.projectedStay || room?.activeStay || null);

  const stayTimeline = useMemo(() => {
    if (!stay) return null;
    const startRaw = stay.checkedInAt ?? stay.plannedCheckInAt;
    const endRaw = stay.plannedCheckOutAt;
    if (!startRaw || !endRaw) return null;

    const startTime = new Date(startRaw).getTime();
    const endTime = new Date(endRaw).getTime();
    if (Number.isNaN(startTime) || Number.isNaN(endTime) || endTime <= startTime) return null;

    const totalDuration = endTime - startTime;
    const elapsed = Math.max(0, nowTimestamp - startTime);
    const percent = Math.min(100, Math.max(5, Math.round((elapsed / totalDuration) * 100)));

    const isOverdueNow = nowTimestamp > endTime;
    const remainingMs = endTime - nowTimestamp;
    const remainingHours = Math.max(0, Math.round(remainingMs / (1000 * 60 * 60)));
    const overdueHours = isOverdueNow
      ? Math.max(1, Math.round((nowTimestamp - endTime) / (1000 * 60 * 60)))
      : 0;

    return {
      percent,
      isOverdueNow,
      remainingHours,
      overdueHours,
    };
  }, [stay, nowTimestamp]);

  // Determine reservation context
  const baseReservation: HotelReservationSummary | null =
    room?.projectedReservation ||
    (arrival
      ? {
          id: arrival.id,
          sourceType: "RESERVATION",
          hotelId: arrival.hotelId,
          roomId: arrival.roomId,
          reservationCode: arrival.reservationCode,
          externalBookingCode: arrival.externalBookingCode,
          guestDisplayName: arrival.guestDisplayName,
          guestPhone: arrival.guestPhone,
          status: arrival.status,
          plannedCheckInAt: arrival.plannedCheckInAt,
          plannedCheckOutAt: arrival.plannedCheckOutAt,
          nightlyRateSnapshot: arrival.nightlyRateSnapshot ?? arrival.rate,
        }
      : room?.upcomingReservation || null);

  const reservation = localReservation ?? baseReservation;

  const { data: roomsPage } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.allRooms.options(),
    enabled: Boolean(isOpen && (isEditModalOpen || isMoveRoomModalOpen)),
    staleTime: 30_000,
  });

  const plannedCheckInAt = reservation?.plannedCheckInAt;
  const plannedCheckOutAt = reservation?.plannedCheckOutAt;
  const editReservationRange = useMemo(() => {
    if (!plannedCheckInAt || !plannedCheckOutAt) {
      return null;
    }
    return parseHotelDateRange(plannedCheckInAt, plannedCheckOutAt);
  }, [plannedCheckInAt, plannedCheckOutAt]);

  const editPlanQueryRange = useMemo(() => {
    if (!editReservationRange) return null;
    return clampRoomPlanRange(
      editReservationRange.inYmd,
      editReservationRange.outYmd,
      30,
    );
  }, [editReservationRange]);

  const { data: editRoomPlanData } = useQuery({
    ...roomPlanResource.bind({ hotelId }).queries.plan.options({
      from: editPlanQueryRange?.from ?? todayYmd,
      to: editPlanQueryRange?.to ?? todayYmd,
    }),
    enabled: Boolean(isOpen && isEditModalOpen && editPlanQueryRange),
    staleTime: 30_000,
  });

  const moveStayRange = useMemo(() => {
    const startRaw = stay?.checkedInAt ?? stay?.plannedCheckInAt;
    const endRaw = stay?.plannedCheckOutAt;
    if (!startRaw || !endRaw) return null;
    return parseHotelDateRange(startRaw, endRaw);
  }, [stay?.checkedInAt, stay?.plannedCheckInAt, stay?.plannedCheckOutAt]);

  const movePlanQueryRange = useMemo(() => {
    if (!moveStayRange) return null;
    return clampRoomPlanRange(moveStayRange.inYmd, moveStayRange.outYmd, 30);
  }, [moveStayRange]);

  const { data: moveRoomPlanData } = useQuery({
    ...roomPlanResource.bind({ hotelId }).queries.plan.options({
      from: movePlanQueryRange?.from ?? todayYmd,
      to: movePlanQueryRange?.to ?? todayYmd,
    }),
    enabled: Boolean(isOpen && isMoveRoomModalOpen && movePlanQueryRange),
    staleTime: 30_000,
  });

  const { data: roomBlocksData } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.roomBlocks.options({
      roomId: room?.id ?? "",
      from: todayYmd,
    }),
    enabled: Boolean(isOpen && hotelId && room?.id && !isHousekeeping),
    staleTime: 15_000,
  });

  const scheduledRoomBlocks = useMemo(() => {
    const byId = new Map<string, HotelRoomBlock>();
    if (room?.projectedBlock?.id) {
      byId.set(room.projectedBlock.id, room.projectedBlock);
    }
    for (const block of roomBlocksData?.items ?? []) {
      if (block?.id) {
        byId.set(block.id, block);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => Date.parse(a.startAt) - Date.parse(b.startAt),
    );
  }, [room, roomBlocksData?.items]);

  const movableRooms = useMemo(() => {
    const items = roomsPage?.items || [];
    const planBlocks = moveRoomPlanData?.blocks;
    const excludeReservationId = stay?.reservationId ?? reservation?.id ?? undefined;

    return items
      .filter((r) => {
        if (!room || r.id === room.id) return false;
        const physical = (r.physicalStatus || r.status || "").toUpperCase();
        if (isNonSellablePhysicalStatus(physical)) return false;
        if (physical === "OVERDUE") return false;
        if (r.activeStay && !r.activeStay.checkedOutAt) return false;
        if (physical === "OCCUPIED") return false;
        if (moveStayRange && planBlocks) {
          if (
            hasRoomPlanConflictForRoom(
              planBlocks,
              r.id,
              moveStayRange,
              excludeReservationId,
            )
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        const statusA = (a.physicalStatus || a.status || "").toUpperCase() === "AVAILABLE" ? 0 : 1;
        const statusB = (b.physicalStatus || b.status || "").toUpperCase() === "AVAILABLE" ? 0 : 1;
        if (statusA !== statusB) return statusA - statusB;
        return String(a.roomNumber || "").localeCompare(String(b.roomNumber || ""), "vi", { numeric: true });
      });
  }, [roomsPage?.items, moveRoomPlanData?.blocks, moveStayRange, room, stay?.reservationId, reservation?.id]);

  const availableRooms = useMemo(() => {
    const items = roomsPage?.items || [];
    const planBlocks = editRoomPlanData?.blocks;
    const isFutureReservation = Boolean(
      editReservationRange && editReservationRange.inYmd > todayYmd,
    );

    return items.filter((r) => {
      if (r.id === room?.id) return true;
      const physical = (r.physicalStatus || r.status || "").toUpperCase();
      if (isNonSellablePhysicalStatus(physical)) return false;

      if (editReservationRange && planBlocks) {
        if (
          hasRoomPlanConflictForRoom(
            planBlocks,
            r.id,
            editReservationRange,
            reservation?.id,
          )
        ) {
          return false;
        }
      }

      if (editReservationRange) {
        if (!isFutureReservation) {
          if (physical === "OVERDUE") return false;
          if (
            r.activeStay &&
            !r.activeStay.checkedOutAt &&
            r.activeStay.plannedCheckOutAt
          ) {
            const stayStart =
              r.activeStay.checkedInAt ??
              r.activeStay.plannedCheckInAt ??
              "1970-01-01T00:00:00.000Z";
            if (
              isTimestampOrDateOverlapping(
                stayStart,
                r.activeStay.plannedCheckOutAt,
                editReservationRange,
              )
            ) {
              return false;
            }
          } else if (
            physical === "OCCUPIED" &&
            !r.activeStay?.plannedCheckOutAt
          ) {
            return false;
          }
        }
        return true;
      }

      return physical === "AVAILABLE";
    });
  }, [
    roomsPage?.items,
    room?.id,
    editRoomPlanData?.blocks,
    editReservationRange,
    todayYmd,
    reservation?.id,
  ]);

  const roomPriceFallback =
    room?.price ?? room?.basePrice ?? room?.roomType?.basePrice;

  // Determine mode
  const effectiveStatus = (
    isFutureDate && room?.projectedStatus ? room.projectedStatus : room?.status || ""
  ).toUpperCase();

  const isOverdue = Boolean(
    !isFutureDate &&
      stay &&
      !stay.checkedOutAt &&
      stay.plannedCheckOutAt &&
      new Date(stay.plannedCheckOutAt).getTime() < nowTimestamp &&
      ["ACTIVE", "CHECKED_IN", "CHECKOUT_PENDING"].includes((stay.status || "").toUpperCase()),
  );

  const isOccupiedMode =
    isOverdue ||
    effectiveStatus === "OCCUPIED" ||
    (Boolean(stay) && effectiveStatus !== "RESERVED");

  const isReservedMode = !isOccupiedMode && (effectiveStatus === "RESERVED" || Boolean(reservation));

  const effectiveNightlyRate =
    (isOccupiedMode ? stay?.nightlyRateSnapshot : null) ??
    reservation?.nightlyRateSnapshot ??
    (reservation && "rate" in reservation ? reservation.rate : null) ??
    stay?.nightlyRateSnapshot ??
    roomPriceFallback ??
    null;

  const [isEditingStayRate, setIsEditingStayRate] = useState(false);
  const [stayRateInput, setStayRateInput] = useState("");
  const [isSavingStayRate, setIsSavingStayRate] = useState(false);
  const [savedStayOverride, setSavedStayOverride] = useState<{
    nightlyRateSnapshot: number;
    updatedAt?: string | null;
  } | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      setIsEditingStayRate(false);
      setStayRateInput("");
      setSavedStayOverride(null);
    });
  }, [isOpen, room?.id, stay?.id]);

  const canEditStayRate = Boolean(
    isOccupiedMode && stay && canManageStays && !isHousekeeping && !stay.checkedOutAt,
  );
  const effectiveStay: HotelStaySummary | null = useMemo(() => {
    if (!stay) return null;
    if (!savedStayOverride) return stay;
    return {
      ...stay,
      nightlyRateSnapshot: savedStayOverride.nightlyRateSnapshot,
      ...(savedStayOverride.updatedAt ? { updatedAt: savedStayOverride.updatedAt } : {}),
    };
  }, [stay, savedStayOverride]);
  const isOccupiedWithoutStay = Boolean(isOccupiedMode && !effectiveStay);
  const displayedNightlyRate =
    savedStayOverride?.nightlyRateSnapshot ??
    effectiveNightlyRate ??
    stay?.nightlyRateSnapshot ??
    room?.price ??
    null;

  function formatRateDigits(raw: string): string {
    const digits = raw.replace(/\D/g, "");
    if (!digits) return "";
    const num = Number.parseInt(digits, 10);
    if (!Number.isFinite(num)) return "";
    return new Intl.NumberFormat("vi-VN").format(num);
  }

  function handleStartEditStayRate() {
    if (!canEditStayRate) return;
    const currentNum =
      displayedNightlyRate != null && Number.isFinite(Number(displayedNightlyRate))
        ? Math.round(Number(displayedNightlyRate))
        : null;
    setStayRateInput(currentNum !== null ? formatRateDigits(String(currentNum)) : "");
    setIsEditingStayRate(true);
  }

  async function handleSaveStayRate() {
    if (!stay || !canEditStayRate || isSavingStayRate) return;
    const digits = stayRateInput.replace(/\D/g, "");
    if (!digits) {
      await showErrorAlert("Thiếu đơn giá phòng", "Vui lòng nhập đơn giá hợp lệ cho lượt lưu trú này.");
      return;
    }
    const parsedRate = Number.parseInt(digits, 10);
    if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 9_999_999_999.99) {
      await showErrorAlert(
        "Đơn giá không hợp lệ",
        "Đơn giá phải từ 0 đến 9.999.999.999 ₫.",
      );
      return;
    }

    setIsSavingStayRate(true);
    try {
      const expectedUpdatedAt = savedStayOverride?.updatedAt ?? stay.updatedAt;
      const updatedStay = await staffRoomsRepository.updateStay(hotelId, stay.id, {
        nightlyRateSnapshot: parsedRate,
        ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
      });
      setSavedStayOverride({
        nightlyRateSnapshot: parsedRate,
        updatedAt: updatedStay?.updatedAt ?? expectedUpdatedAt ?? null,
      });
      setIsEditingStayRate(false);
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      if (canViewBilling && stayId) {
        await refetchFolio();
      }
      await showSuccessAlert(
        "Đã cập nhật đơn giá",
        `${formatVnd(parsedRate)} (chỉ áp dụng lượt lưu trú này)`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể cập nhật đơn giá phòng",
        formatFriendlyHotelOpsError(error),
      );
    } finally {
      setIsSavingStayRate(false);
    }
  }

  const activeReservationCode = isOccupiedMode
    ? stay?.reservationCode
    : isReservedMode
      ? reservation?.reservationCode
      : null;


  // Lazy Folio Query: Only enabled when panel is open, room is occupied/overdue, and user has billing view capability
  const stayId = stay?.id || "";
  const {
    data: folioContext,
    isLoading: isFolioLoading,
    isError: isFolioError,
    error: folioError,
    refetch: refetchFolio,
  } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.stayFolio.options(stayId),
    enabled: Boolean(isOpen && canViewBilling && stayId && isOccupiedMode),
    staleTime: 10_000,
  });

  // Keyboard and focus management
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (SwalVietSage.isVisible()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === "Tab" && panelRef.current) {
        const focusableElements = panelRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusableElements.length === 0) return;
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (event.shiftKey && document.activeElement === firstElement) {
          event.preventDefault();
          lastElement.focus();
        } else if (!event.shiftKey && document.activeElement === lastElement) {
          event.preventDefault();
          firstElement.focus();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Initial focus on open and return focus on close
  useEffect(() => {
    if (isOpen) {
      closeButtonRef.current?.focus();
    }
    const triggerEl = triggerElementRef?.current;
    return () => {
      triggerEl?.focus();
    };
  }, [isOpen, triggerElementRef]);

  // Service item lines
  const folioItems = folioContext?.items;
  const serviceItems: FolioItem[] = useMemo(() => {
    if (!folioItems) return [];
    return folioItems.filter((item) => item.itemType === "SERVICE");
  }, [folioItems]);

  const activeServices = useMemo(
    () => serviceItems.filter((item) => !item.voidedAt && item.status !== "VOIDED"),
    [serviceItems],
  );

  const filteredServices = useMemo(() => {
    if (!serviceSearch.trim()) return serviceItems;
    const term = serviceSearch.trim().toLowerCase();
    return serviceItems.filter((item) =>
      (item.nameSnapshot || "").toLowerCase().includes(term),
    );
  }, [serviceItems, serviceSearch]);

  const stayOccupants = stay?.occupants;
  const extraOccupants = useMemo(() => {
    if (!stayOccupants || !stay) return [];
    return filterExtraOccupants(stayOccupants, stay);
  }, [stayOccupants, stay]);

  const roomNumberDisplay = room?.roomNumber || room?.id || "";

  const roomStatusModel = useMemo(() => {
    return resolveRoomStatusModel(room as RoomCompatibilityData, {
      isFuture: isFutureDate,
      nowTimestamp,
    });
  }, [room, isFutureDate, nowTimestamp]);

  const displayData = useMemo(() => {
    return formatRoomDisplay(room as RoomCompatibilityData);
  }, [room]);

  const bookingInterval = useMemo(() => {
    if (stay) {
      return formatBookingInterval(
        stay.checkedInAt ?? stay.plannedCheckInAt,
        stay.plannedCheckOutAt,
      );
    }
    if (reservation) {
      return formatBookingInterval(
        reservation.plannedCheckInAt,
        reservation.plannedCheckOutAt,
      );
    }
    return "—";
  }, [stay, reservation]);

  // Open in-place Checkout Settlement Modal instead of cross-tab navigation
  function handleGoToCheckout() {
    if (!canViewBilling || (!canCheckoutBilling && !canCheckOutStay)) return;
    setIsCheckoutSettlementOpen(true);
  }

  async function handleResolveOrphanedOccupiedStatus(
    targetStatus: "PROCESSING" | "AVAILABLE",
  ) {
    if (!room?.id || isResolvingConflict) return;
    const targetLabel = targetStatus === "PROCESSING" ? "Chờ dọn" : "Trống";
    const confirmation = await showConfirmDialog({
      icon: "question",
      title: `Chuyển phòng ${roomNumberDisplay} về ${targetLabel}?`,
      text: "Phòng đang ở trạng thái Đang ở nhưng không có lượt lưu trú hiệu lực.",
      confirmText: `Chuyển về ${targetLabel}`,
      cancelText: "Hủy",
    });
    if (!confirmation.isConfirmed) return;

    setIsResolvingConflict(true);
    try {
      await staffRoomsRepository.updateRoomStatus(hotelId, room.id, {
        status: targetStatus,
        expectedUpdatedAt: room.updatedAt,
      });
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      onClose();
      await showSuccessAlert(
        "Đã cập nhật trạng thái",
        `Phòng ${roomNumberDisplay} · ${targetLabel}`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể cập nhật trạng thái phòng",
        formatFriendlyHotelOpsError(error),
      );
    } finally {
      setIsResolvingConflict(false);
    }
  }

  async function handleConfirmMoveRoom(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!room?.id || !effectiveStay?.id || !moveTargetRoomId || isMovingRoom) return;
    const targetRoom = movableRooms.find((r) => r.id === moveTargetRoomId);
    if (!targetRoom) {
      await showErrorAlert(
        "Chưa chọn phòng đích",
        "Vui lòng chọn một phòng hợp lệ từ danh sách.",
      );
      return;
    }

    const isHourlyStay = (effectiveStay as { billingMode?: string | null })?.billingMode === "HOURLY";
    const effectivePricingMode = !isHourlyStay ? movePricingMode : "KEEP_CURRENT";
    const currentNightlyRate = Number(
      effectiveStay.nightlyRateSnapshot ?? room?.price ?? room?.basePrice ?? room?.roomType?.basePrice ?? 0,
    );
    const defaultTargetRate = Number(
      targetRoom.price ?? targetRoom.basePrice ?? targetRoom.roomType?.basePrice ?? currentNightlyRate,
    );
    const customRateDigits = moveCustomRateInput.replace(/\D/g, "");
    let targetRoomRate = defaultTargetRate;
    if (effectivePricingMode === "APPLY_FROM_TODAY") {
      if (!customRateDigits) {
        await showErrorAlert(
          "Thiếu đơn giá phòng mới",
          "Vui lòng nhập đơn giá phòng mới hợp lệ.",
        );
        return;
      }
      const parsedCustomRate = Number.parseInt(customRateDigits, 10);
      if (!Number.isFinite(parsedCustomRate) || parsedCustomRate < 0 || parsedCustomRate > 9_999_999_999.99) {
        await showErrorAlert(
          "Đơn giá không hợp lệ",
          "Đơn giá phải từ 0 đến 9.999.999.999 ₫.",
        );
        return;
      }
      targetRoomRate = parsedCustomRate;
    }
    const oldStatusLabel =
      movePreviousRoomStatus === "AVAILABLE"
        ? "Trống sẵn sàng"
        : movePreviousRoomStatus === "BLOCKED"
          ? "Đã khóa"
          : "Chờ dọn";
    const pricingSummary =
      effectivePricingMode === "APPLY_FROM_TODAY"
        ? `Giữ tiền các ngày đã ở P.${roomNumberDisplay}; từ hôm nay tính ${formatVnd(targetRoomRate)}/đêm (dịch vụ giữ nguyên)`
        : "Giữ nguyên đơn giá, số đêm và dịch vụ đã ghi";
    const confirmation = await showConfirmDialog({
      icon: "question",
      title: `Xác nhận đổi phòng ${roomNumberDisplay} → ${targetRoom.roomNumber}?`,
      details: [
        {
          label: "Khách lưu trú",
          value: effectiveStay.guestDisplayName || "Khách đang ở",
        },
        {
          label: "Chuyển phòng",
          value: `Phòng ${roomNumberDisplay} → Phòng ${targetRoom.roomNumber}`,
        },
        {
          label: `Phòng ${roomNumberDisplay} sau khi đổi`,
          value: oldStatusLabel,
        },
        {
          label: "Chi phí & hóa đơn",
          value: pricingSummary,
        },
      ],
      confirmText: "Xác nhận đổi phòng",
      cancelText: "Hủy",
    });
    if (!confirmation.isConfirmed) return;

    setIsMovingRoom(true);
    try {
      await staffRoomsRepository.updateStay(hotelId, effectiveStay.id, {
        roomId: targetRoom.id,
        previousRoomStatus: movePreviousRoomStatus,
        roomMovePricingMode: effectivePricingMode,
        ...(effectivePricingMode === "APPLY_FROM_TODAY"
          ? { newNightlyRate: targetRoomRate }
          : {}),
        expectedUpdatedAt: effectiveStay.updatedAt ?? undefined,
      });
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      setIsMoveRoomModalOpen(false);
      setMoveTargetRoomId("");
      setMovePreviousRoomStatus("PROCESSING");
      setMovePricingMode("KEEP_CURRENT");
      onClose();
      await showSuccessAlert(
        "Đã đổi phòng",
        `${effectiveStay.guestDisplayName ? `${effectiveStay.guestDisplayName} · ` : ""}P.${roomNumberDisplay} → P.${targetRoom.roomNumber}`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể đổi phòng",
        formatFriendlyHotelOpsError(error),
      );
    } finally {
      setIsMovingRoom(false);
    }
  }

  const reservationStatusUc = (reservation?.status || "").trim().toUpperCase();
  const isReservationCancellable = Boolean(
    canCancelReservation &&
      isReservedMode &&
      reservation?.id &&
      (!reservationStatusUc ||
        reservationStatusUc === "CONFIRMED" ||
        reservationStatusUc === "ARRIVAL_READY" ||
        reservationStatusUc === "RESERVED" ||
        reservationStatusUc === "PENDING"),
  );

  async function handleExecuteCheckIn() {
    if (!reservation?.id || !onCheckInReservation) return;
    setIsCheckingIn(true);
    try {
      const proceeded = await onCheckInReservation(reservation.id, reservation);
      if (proceeded !== false) {
        onClose();
      }
    } finally {
      setIsCheckingIn(false);
    }
  }

  async function handleCancelReservedRoomBooking() {
    if (!reservation?.id || !isReservationCancellable || isCancellingReservation) return;
    setIsCancellingReservation(true);
    try {
      const cancelled = await promptAndCancelReservation({
        hotelId,
        reservationId: reservation.id,
        guestName: reservation.guestDisplayName,
        reservationCode: reservation.reservationCode,
        roomNumber: roomNumberDisplay,
        defaultReasonKind: "GUEST_CANCELLED",
        queryClient,
        onAfterCancel: onCancelReservationComplete,
      });
      if (cancelled) {
        setLocalReservation(null);
        onClose();
      }
    } finally {
      setIsCancellingReservation(false);
    }
  }

  // If housekeeping, this panel is completely hidden
  if (isHousekeeping || !room || !isOpen) {
    return null;
  }

  const panelContent = (
    <div
      className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-slate-900/60 backdrop-blur-xs p-3 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        className="my-auto flex flex-col w-full max-w-5xl rounded-2xl bg-white shadow-2xl border border-slate-200 text-slate-900 overflow-hidden max-h-[92vh] animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 bg-slate-50 shrink-0">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id={titleId}
                className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 text-balance whitespace-nowrap"
              >
                Phòng {roomNumberDisplay}
              </h2>
              {activeReservationCode ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-mono text-xs sm:text-sm font-black text-blue-900 shadow-2xs whitespace-nowrap shrink-0">
                  <span>#{activeReservationCode}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeReservationCode) {
                        void navigator.clipboard.writeText(activeReservationCode);
                        void showSuccessAlert(
                          "Đã sao chép",
                          `#${activeReservationCode}`,
                        );
                      }
                    }}
                    className="inline-flex items-center text-blue-600 hover:text-blue-950 transition cursor-pointer"
                    title="Sao chép mã đặt phòng"
                    aria-label="Sao chép mã đặt phòng"
                  >
                    <VsIcon name="content_copy" className="text-xs" />
                  </button>
                </span>
              ) : null}
              {/* Text + Icon + Color status */}
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs sm:text-sm font-black uppercase tracking-wider border shadow-2xs whitespace-nowrap shrink-0 ${roomStatusModel.operational.badgeClass}`}
              >
                <VsIcon name={roomStatusModel.operational.icon} className="text-base shrink-0" />
                <span>{roomStatusModel.operational.label}</span>
              </span>

              {/* Conflict indicator badge */}
              {roomStatusModel.conflict.hasConflict && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold border shadow-2xs whitespace-nowrap shrink-0 ${roomStatusModel.conflict.badgeClass}`}
                  title={roomStatusModel.conflict.label}
                >
                  <VsIcon name={roomStatusModel.conflict.icon} className="text-xs text-amber-600 shrink-0" />
                  <span>{roomStatusModel.conflict.label}</span>
                </span>
              )}
            </div>
            <p id={descId} className="text-sm font-semibold text-slate-600 text-pretty">
              {[displayData.type, displayData.floor, displayData.zone]
                .filter((s) => s && s !== "—" && s !== "-")
                .join(" · ") || "Phòng nghỉ"}
              {businessDate ? ` · Ngày: ${businessDate}` : ""}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            title="Đóng"
            className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900 hover:border-slate-300 shadow-2xs transition active:scale-[0.97] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Semantic Overdue Warning */}
          {isOverdue && (
            <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs sm:text-sm text-rose-900 font-medium shadow-2xs">
              <VsIcon name="warning" className="text-base text-rose-600 shrink-0" />
              <span>
                Lượt lưu trú đã quá hạn trả phòng. Vui lòng rà soát dịch vụ và hướng dẫn khách hoàn tất thanh toán hoặc gia hạn thời gian lưu trú.
              </span>
            </div>
          )}

          {/* Status Conflict Warning Alert */}
          {roomStatusModel.conflict.hasConflict && (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs sm:text-sm text-amber-950 font-medium shadow-2xs">
              <VsIcon name="warning" className="text-base text-amber-600 shrink-0" />
              <span className="text-pretty">
                <strong>{roomStatusModel.conflict.label}:</strong>{" "}
                {isOccupiedWithoutStay
                  ? "Phòng đang ở trạng thái Đang ở nhưng không có lượt lưu trú hiệu lực. Vui lòng chuyển phòng về Chờ dọn hoặc Trống để tiếp tục vận hành."
                  : "Vui lòng rà soát giữa dữ liệu vật lý buồng phòng và lịch đặt trước khi phân bổ khách."}
              </span>
            </div>
          )}

          {/* Scheduled RoomBlock Status & Future Lock Windows */}
          {scheduledRoomBlocks.length > 0 && (
            <div className="rounded-xl border border-slate-300 bg-slate-100/90 p-4 space-y-3 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-700 border border-slate-300">
                    <VsIcon name="lock" className="text-lg" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 text-balance">
                      Lịch khóa phòng theo ngày ({scheduledRoomBlocks.length})
                    </h3>
                    <p className="text-xs text-slate-600 text-pretty">
                      Tự động chặn đặt phòng từ lễ tân và kênh Booking trực tuyến trong các khoảng ngày dưới đây.
                    </p>
                  </div>
                </div>
                {onCreateRoomBlock && (
                  <button
                    type="button"
                    onClick={() => onCreateRoomBlock(room)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 shadow-2xs transition cursor-pointer whitespace-nowrap"
                  >
                    <VsIcon name="add" className="text-sm shrink-0" />
                    <span>Thêm lịch khóa</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 bg-white">
                {scheduledRoomBlocks.map((block) => {
                  const startMs = Date.parse(block.startAt);
                  const endMs = Date.parse(block.endAt);
                  const isActiveNow =
                    !Number.isNaN(startMs) &&
                    !Number.isNaN(endMs) &&
                    startMs <= nowTimestamp &&
                    endMs > nowTimestamp;
                  const isMaintenanceKind = block.kind === "MAINTENANCE";

                  return (
                    <div
                      key={block.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-bold text-slate-900 whitespace-nowrap tabular-nums">
                            {formatDateTime(block.startAt)} → {formatDateTime(block.endAt)}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-bold whitespace-nowrap ${
                              isActiveNow
                                ? "border-rose-200 bg-rose-50 text-rose-800"
                                : "border-sky-200 bg-sky-50 text-sky-800"
                            }`}
                          >
                            {isActiveNow ? "Đang hiệu lực" : "Sắp tới"}
                          </span>
                          {isMaintenanceKind && (
                            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 whitespace-nowrap">
                              Bảo trì
                            </span>
                          )}
                        </div>
                        {block.reason?.trim() ? (
                          <p className="text-xs text-slate-600 text-pretty">
                            Lý do: {block.reason.trim()}
                          </p>
                        ) : null}
                      </div>

                      {onReleaseRoomBlock && (
                        <button
                          type="button"
                          onClick={() => onReleaseRoomBlock(room, block)}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <VsIcon name="lock_open" className="text-sm shrink-0" />
                          <span>Mở khóa</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Turnaround / Incoming Reservation on Occupied Room Alert */}
          {isOccupiedMode &&
            stay &&
            reservation &&
            reservation.status !== "CANCELLED" &&
            reservation.status !== "NO_SHOW" &&
            reservation.status !== "CHECKED_IN" && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 space-y-3 shadow-2xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-200/80 text-amber-900 shrink-0 mt-0.5">
                      <VsIcon name="swap_horiz" className="text-lg" />
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs sm:text-sm font-black text-amber-950">
                          Có đơn đặt trước gán trùng Phòng {roomNumberDisplay} (Chờ khách hiện tại Check-out)
                        </span>
                        {reservation.reservationCode && (
                          <span className="rounded bg-white border border-amber-300 px-2 py-0.5 font-mono text-xs font-bold text-amber-900 whitespace-nowrap">
                            #{reservation.reservationCode}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-amber-900 text-pretty">
                        Khách đặt trước: <strong>{reservation.guestDisplayName}</strong>
                        {reservation.guestPhone ? ` (${reservation.guestPhone})` : ""} · Dự kiến nhận phòng:{" "}
                        <strong>{formatDateTime(reservation.plannedCheckInAt)}</strong>.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isFutureDate && canViewBilling && (canCheckoutBilling || canCheckOutStay) && (
                      <button
                        type="button"
                        onClick={() => setIsCheckoutSettlementOpen(true)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 px-3.5 py-1.5 text-xs font-black text-white shadow-xs transition cursor-pointer whitespace-nowrap"
                      >
                        <VsIcon name="payments" className="text-sm" />
                        <span>Trả phòng khách hiện tại ngay</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsEditModalOpen(true)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 py-1.5 text-xs font-black text-white shadow-xs transition cursor-pointer whitespace-nowrap"
                    >
                      <VsIcon name="swap_horiz" className="text-sm text-amber-300" />
                      <span>Đổi sang phòng trống khác / Nhận phòng</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

          {/* Room Profile & Compatibility Spec Grid */}
          <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
              <div className="flex items-center gap-2">
                <VsIcon name="meeting_room" className="text-slate-700 text-lg shrink-0" />
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 text-balance">
                  Thông tin phòng & Vận hành
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {room.activeGuestDeviceCount !== undefined && room.activeGuestDeviceCount !== null && room.activeGuestDeviceCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 border border-emerald-200 whitespace-nowrap">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span>{room.activeGuestDeviceCount} thiết bị GuestOS</span>
                  </span>
                )}
                <span className="text-xs font-bold text-slate-500 whitespace-nowrap tabular-nums">
                  Khoảng đặt: <strong className="text-slate-800">{bookingInterval}</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="min-w-0 rounded-lg bg-white px-3 py-2 border border-slate-200/80 shadow-2xs">
                <span className="text-slate-500 block font-medium text-xs whitespace-nowrap">Số phòng</span>
                <span className="block font-bold text-slate-900 text-sm truncate mt-0.5">{displayData.roomNumber}</span>
              </div>
              <div className="min-w-0 rounded-lg bg-white px-3 py-2 border border-slate-200/80 shadow-2xs">
                <span className="text-slate-500 block font-medium text-xs whitespace-nowrap">Loại phòng</span>
                <span className="block font-bold text-slate-900 text-sm truncate mt-0.5" title={displayData.type}>
                  {displayData.type}
                </span>
              </div>
              <div className="min-w-0 rounded-lg bg-white px-3 py-2 border border-slate-200/80 shadow-2xs">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-slate-500 block font-medium text-xs whitespace-nowrap">
                    {stay?.billingMode === "HOURLY" ? "Giá theo giờ" : "Đơn giá / đêm"}
                  </span>
                  {canEditStayRate && !isEditingStayRate && (
                    <button
                      type="button"
                      onClick={handleStartEditStayRate}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold text-blue-700 hover:bg-blue-50 transition cursor-pointer whitespace-nowrap"
                      title="Đổi đơn giá cho riêng lượt lưu trú này (không đổi giá mặc định của phòng)"
                    >
                      <VsIcon name="edit" className="text-xs shrink-0" />
                      <span>Sửa</span>
                    </button>
                  )}
                </div>
                {isEditingStayRate ? (
                  <div className="mt-1 space-y-1.5">
                    <div className="flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50/40 px-2 py-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Đơn giá phòng cho lượt lưu trú hiện tại"
                        value={stayRateInput}
                        disabled={isSavingStayRate}
                        onChange={(e) => setStayRateInput(formatRateDigits(e.target.value))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleSaveStayRate();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            e.stopPropagation();
                            setIsEditingStayRate(false);
                          }
                        }}
                        className="w-full min-w-0 bg-transparent text-sm font-bold text-slate-900 tabular-nums outline-none"
                        autoFocus
                      />
                      <span className="text-xs font-bold text-slate-600 shrink-0">₫</span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs text-slate-500 truncate">Chỉ đổi lượt ở này</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isSavingStayRate}
                          onClick={() => void handleSaveStayRate()}
                          className="rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-2 py-0.5 text-xs font-bold text-white transition cursor-pointer whitespace-nowrap"
                        >
                          {isSavingStayRate ? "Lưu..." : "Lưu"}
                        </button>
                        <button
                          type="button"
                          disabled={isSavingStayRate}
                          onClick={() => setIsEditingStayRate(false)}
                          className="rounded-md border border-slate-200 bg-white hover:bg-slate-50 px-2 py-0.5 text-xs font-bold text-slate-700 transition cursor-pointer whitespace-nowrap"
                        >
                          Hủy
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <span className="block font-bold text-slate-900 text-sm truncate tabular-nums mt-0.5">
                    {formatVnd(displayedNightlyRate)}
                  </span>
                )}
              </div>
              <div className="min-w-0 rounded-lg bg-white px-3 py-2 border border-slate-200/80 shadow-2xs">
                <span className="text-slate-500 block font-medium text-xs whitespace-nowrap">Tầng / Vị trí</span>
                <span className="block font-bold text-slate-900 text-sm truncate mt-0.5">
                  {displayData.floor !== "—" ? displayData.floor : ""}{displayData.floor !== "—" && displayData.zone !== "—" ? " · " : ""}{displayData.zone !== "—" ? displayData.zone : (displayData.floor === "—" ? "—" : "")}
                </span>
              </div>
              <div className="min-w-0 rounded-lg bg-white px-3 py-2 border border-slate-200/80 shadow-2xs">
                <span className="text-slate-500 block font-medium text-xs whitespace-nowrap">Sức chứa</span>
                <span className="block font-bold text-slate-900 text-sm truncate mt-0.5">{displayData.capacity}</span>
              </div>
              <div className="min-w-0 rounded-lg bg-white px-3 py-2 border border-slate-200/80 shadow-2xs">
                <span className="text-slate-500 block font-medium text-xs whitespace-nowrap">Ghi chú</span>
                <span className="block font-bold text-slate-900 text-sm truncate mt-0.5" title={displayData.notes}>
                  {displayData.notes}
                </span>
              </div>
            </div>
          </section>

          {/* OCCUPIED / OVERDUE STAY CONTEXT */}
          {isOccupiedMode && stay && (
            <div
              className={
                canViewBilling
                  ? "grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch"
                  : "max-w-2xl mx-auto space-y-4"
              }
            >
              {/* Guest & Stay Snapshot */}
              <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
                {/* Header */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <VsIcon name="person" className="text-slate-700 text-lg shrink-0" />
                    <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 text-balance">
                      Thông tin khách & Lưu trú
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-800 border border-blue-200 whitespace-nowrap shrink-0">
                    <VsIcon name="badge" className="text-xs shrink-0" />
                    <span>Khách chính</span>
                  </span>
                </div>

                {/* Primary Guest Info */}
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-600 whitespace-nowrap shrink-0">Khách đại diện:</span>
                    <span
                      className="font-black text-slate-900 text-base sm:text-lg truncate"
                      title={stay.guestDisplayName || "Chưa rõ"}
                    >
                      {stay.guestDisplayName || "Chưa rõ"}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-0.5">
                    <div className="min-w-0 rounded-lg bg-slate-50 p-2.5 border border-slate-100">
                      <span className="text-slate-500 block font-medium text-xs whitespace-nowrap">Số điện thoại</span>
                      <span
                        className="font-bold text-slate-900 font-mono text-xs sm:text-sm truncate block mt-0.5"
                        title={stay.guestPhone || "Chưa cập nhật"}
                      >
                        {stay.guestPhone || "Chưa cập nhật"}
                      </span>
                    </div>

                    <div className="min-w-0 rounded-lg bg-slate-50 p-2.5 border border-slate-100">
                      <span className="text-slate-500 block font-medium text-xs whitespace-nowrap">CCCD / Định danh</span>
                      <span
                        className="font-bold text-slate-900 font-mono text-xs sm:text-sm truncate block mt-0.5"
                        title={stay.guestIdentityNumber || "Chưa đăng ký"}
                      >
                        {stay.guestIdentityNumber || (
                          <span className="text-slate-400 font-normal italic">Chưa đăng ký</span>
                        )}
                      </span>
                    </div>

                    <div className="min-w-0 rounded-lg bg-slate-50 p-2.5 border border-slate-100">
                      <span className="text-slate-500 block font-medium text-xs whitespace-nowrap">Quốc tịch</span>
                      <span
                        className="font-bold text-slate-900 text-xs sm:text-sm truncate block mt-0.5"
                        title={stay.guestNationality || "Việt Nam (VNM)"}
                      >
                        {stay.guestNationality || "Việt Nam (VNM)"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Stay Schedule & Visual Timeline */}
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-slate-700">
                      <VsIcon name="schedule" className="text-base text-slate-500" />
                      <span className="text-xs font-black uppercase tracking-wider">
                        Tiến trình lưu trú
                      </span>
                    </div>
                    <span className="text-xs font-bold text-slate-900">
                      {calculateNights(
                        stay.checkedInAt ?? stay.plannedCheckInAt,
                        stay.plannedCheckOutAt,
                      )}{" "}
                      đêm
                    </span>
                  </div>

                  {stayTimeline && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 font-medium">
                          {stayTimeline.isOverdueNow
                            ? `Đã quá giờ dự kiến ${stayTimeline.overdueHours}h`
                            : stayTimeline.remainingHours <= 3
                              ? `Sắp trả phòng (còn ~${stayTimeline.remainingHours}h)`
                              : `Còn lại ~${stayTimeline.remainingHours > 24 ? `${Math.ceil(stayTimeline.remainingHours / 24)} ngày` : `${stayTimeline.remainingHours}h`}`}
                        </span>
                        <span
                          className={`font-black text-xs ${
                            stayTimeline.isOverdueNow
                              ? "text-rose-700"
                              : stayTimeline.remainingHours <= 3
                                ? "text-amber-700"
                                : "text-emerald-700"
                          }`}
                        >
                          {stayTimeline.isOverdueNow ? "Quá hạn" : `${stayTimeline.percent}%`}
                        </span>
                      </div>
                      <div className="h-2 w-full bg-slate-200/80 rounded-full overflow-hidden p-0.5 border border-slate-200">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            stayTimeline.isOverdueNow
                              ? "bg-rose-500"
                              : stayTimeline.remainingHours <= 3
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                          }`}
                          style={{ width: `${stayTimeline.percent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-slate-200">
                    <div>
                      <span className="text-slate-500 block text-xs">Nhận phòng thực tế:</span>
                      <span className="font-bold text-slate-900 text-xs sm:text-sm">
                        {stay.checkedInAt
                          ? formatDateTime(stay.checkedInAt)
                          : formatDateTime(stay.plannedCheckInAt)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-xs">Trả phòng dự kiến:</span>
                      <span
                        className={`font-bold text-xs sm:text-sm ${isOverdue ? "text-rose-700" : "text-slate-900"}`}
                      >
                        {formatDateTime(stay.plannedCheckOutAt)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Extra occupants (if any) */}
                {extraOccupants.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-slate-700">
                        <VsIcon name="group" className="text-base text-purple-600" />
                        <span className="text-xs font-black uppercase tracking-wider">
                          Khách ở cùng ({extraOccupants.length} người)
                        </span>
                      </div>
                      <span className="text-xs font-bold text-slate-500">
                        Tổng {extraOccupants.length + 1} khách
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-28 overflow-y-auto">
                      {extraOccupants.map((occ, idx) => (
                        <div
                          key={occ.id || idx}
                          className="flex items-center justify-between text-xs bg-white p-2 rounded-lg border border-slate-200"
                        >
                          <span className="font-semibold text-slate-900">{occ.fullName}</span>
                          <span className="text-slate-500 font-mono text-xs">
                            {occ.phone || occ.identityNumber || "Khách phụ"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* FOLIO & BILLABLE SERVICES */}
              {canViewBilling ? (
                <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <VsIcon name="receipt" className="text-slate-600 text-xl shrink-0" />
                      <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 text-balance">
                        Hóa đơn & Dịch vụ phát sinh
                      </h3>
                    </div>
                    {folioContext?.folio && (
                      <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded whitespace-nowrap shrink-0">
                        {folioContext.folio.status === "OPEN" ? "ĐANG MỞ" : folioContext.folio.status === "CLOSED" ? "ĐÃ ĐÓNG" : (folioContext.folio.status || "ĐANG MỞ")}
                      </span>
                    )}
                  </div>

                  {isFolioLoading ? (
                    <div className="space-y-2.5 py-4" aria-busy="true">
                      <div className="h-4 bg-slate-200 rounded animate-pulse w-3/4" />
                      <div className="h-4 bg-slate-200 rounded animate-pulse w-1/2" />
                      <div className="h-10 bg-slate-100 rounded-lg animate-pulse mt-2" />
                    </div>
                  ) : isFolioError ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                      <p className="font-bold">Không thể tải thông tin thanh toán & dịch vụ.</p>
                      <p className="mt-0.5 text-amber-800">
                        {folioError instanceof Error
                          ? folioError.message
                          : "Vui lòng thử lại sau giây lát."}
                      </p>
                      <button
                        type="button"
                        onClick={() => void refetchFolio()}
                        className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer transition min-h-[44px]"
                      >
                        <VsIcon name="refresh" className="text-sm" />
                        <span>Thử lại</span>
                      </button>
                    </div>
                  ) : !folioContext?.folio ? (
                    <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center min-h-[160px]">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400 mb-2.5">
                        <VsIcon name="receipt_long" className="text-xl" />
                      </div>
                      <p className="text-sm font-bold text-slate-800">
                        Chưa khởi tạo hóa đơn thanh toán
                      </p>
                      <p className="mt-1 text-xs text-slate-500 max-w-xs leading-relaxed text-pretty">
                        Hóa đơn lưu trú sẽ tự động được khởi tạo khi phát sinh dịch vụ hoặc khi chuyển sang quầy thanh toán.
                      </p>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col space-y-3.5">
                      {/* Summary breakdown */}
                      <div className="rounded-xl bg-slate-50 p-4 space-y-2.5 text-sm">
                        {folioContext.summary?.estimatedRoomCharge && (
                          <div className="flex justify-between text-slate-700">
                            <span className="font-medium">
                              Tiền phòng (
                              {folioContext.summary.estimatedRoomCharge.nights}
                              {folioContext.summary.estimatedRoomCharge.plannedNights &&
                              folioContext.summary.estimatedRoomCharge.plannedNights >
                                folioContext.summary.estimatedRoomCharge.nights
                                ? `/${folioContext.summary.estimatedRoomCharge.plannedNights}`
                                : ""}{" "}
                              đêm):
                            </span>
                            <span className="font-bold text-slate-900">
                              {formatVnd(folioContext.summary.estimatedRoomCharge.subtotal)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between text-slate-700">
                          <span className="font-medium">Dịch vụ đã ghi ({activeServices.length} mục):</span>
                          <span className="font-bold text-slate-900">
                            {formatVnd(
                              activeServices.reduce(
                                (sum, i) => sum + Number(i.totalSnapshot || 0),
                                0,
                              ),
                            )}
                          </span>
                        </div>
                        {Number(folioContext.summary?.discount ?? 0) > 0 && (
                          <div className="flex justify-between text-emerald-700">
                            <span className="font-medium">Giảm giá / Ưu đãi:</span>
                            <span className="font-bold">
                              -{formatVnd(folioContext.summary?.discount)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between text-base font-black text-slate-900 pt-2.5 border-t border-slate-200">
                          <span>Tổng tạm tính:</span>
                          <span className="text-emerald-700 text-lg sm:text-xl font-black">
                            {formatVnd(folioContext.summary?.total ?? folioContext.folio.total)}
                          </span>
                        </div>
                      </div>

                      {/* Unresolved Service Requests Warning */}
                      {Boolean(
                        folioContext.summary?.activeServiceRequests &&
                          folioContext.summary.activeServiceRequests.length > 0,
                      ) && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="font-bold flex items-center gap-1.5 text-amber-900">
                              <VsIcon name="info" className="text-base text-amber-600 shrink-0" />
                              <span>
                                Có {folioContext.summary?.activeServiceRequests?.length} yêu cầu
                                dịch vụ chưa quyết toán
                              </span>
                            </p>
                            <button
                              type="button"
                              onClick={() => setShowActiveRequests((prev) => !prev)}
                              className="text-xs font-bold text-amber-900 underline hover:text-amber-950 cursor-pointer"
                            >
                              {showActiveRequests ? "Thu gọn" : "Xem chi tiết"}
                            </button>
                          </div>
                          <p className="text-amber-800 leading-relaxed">
                            Các yêu cầu chưa hoàn tất không được tự động tính vào hóa đơn. Vui lòng
                            rà soát trước khi đóng lượt lưu trú.
                          </p>
                          {showActiveRequests && (
                            <div className="pt-2 border-t border-amber-200/70 space-y-1.5 max-h-36 overflow-y-auto">
                              {folioContext.summary?.activeServiceRequests?.map((req, idx) => (
                                <div
                                  key={req.id || idx}
                                  className="flex items-center justify-between bg-white/90 p-2 rounded-lg border border-amber-200 text-xs"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-slate-800">{req.name}</span>
                                    {req.quantity > 1 && (
                                      <span className="text-xs font-bold text-slate-500">x{req.quantity}</span>
                                    )}
                                  </div>
                                  <span className="font-bold text-amber-900">{formatVnd(req.unitPrice)}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Service Lines List */}
                      <div className="flex-1 flex flex-col min-h-0 space-y-2.5 pt-1">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-black uppercase tracking-wider text-slate-700">
                              Chi tiết dịch vụ
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                              {serviceItems.length}
                            </span>
                          </div>
                          {activeServices.length > 0 && (
                            <span className="text-xs font-bold text-emerald-700">
                              {formatVnd(
                                activeServices.reduce(
                                  (sum, i) => sum + Number(i.totalSnapshot || 0),
                                  0,
                                ),
                              )}
                            </span>
                          )}
                        </div>

                        {serviceItems.length === 0 ? (
                          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center min-h-[140px]">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400 mb-2">
                              <VsIcon name="room_service" className="text-xl" />
                            </div>
                            <p className="text-sm font-bold text-slate-700">
                              Chưa có dịch vụ nào phát sinh
                            </p>
                            <p className="mt-1 text-xs text-slate-500 max-w-xs leading-relaxed">
                              Các dịch vụ phòng, ẩm thực và tiện ích phát sinh trong thời gian lưu trú sẽ tự động được ghi nhận.
                            </p>
                          </div>
                        ) : (
                          <div className="flex-1 flex flex-col min-h-0 space-y-2">
                            {serviceItems.length > 5 && (
                              <div className="relative">
                                <VsIcon
                                  name="search"
                                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-slate-400 pointer-events-none"
                                />
                                <input
                                  type="text"
                                  value={serviceSearch}
                                  onChange={(e) => setServiceSearch(e.target.value)}
                                  placeholder="Tìm dịch vụ theo tên..."
                                  className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none transition-colors"
                                />
                                {serviceSearch && (
                                  <button
                                    type="button"
                                    onClick={() => setServiceSearch("")}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                  >
                                    <VsIcon name="close" className="text-xs" />
                                  </button>
                                )}
                              </div>
                            )}

                            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
                              <div className="max-h-56 sm:max-h-60 overflow-y-auto divide-y divide-slate-100">
                                {filteredServices.length === 0 ? (
                                  <div className="py-6 px-4 text-center text-xs text-slate-500">
                                    Không tìm thấy dịch vụ nào khớp với từ khóa &ldquo;{serviceSearch}&rdquo;.
                                  </div>
                                ) : (
                                  filteredServices.map((item) => {
                                    const isVoided = Boolean(
                                      item.voidedAt || item.status === "VOIDED",
                                    );
                                    return (
                                      <div
                                        key={item.id}
                                        className={`flex items-center justify-between px-3.5 py-2.5 text-xs transition-colors hover:bg-slate-50/80 ${
                                          isVoided
                                            ? "bg-slate-50/60 text-slate-400 line-through"
                                            : "text-slate-800"
                                        }`}
                                      >
                                        <div className="flex items-center gap-2 min-w-0 flex-1 mr-3">
                                          <span className="truncate font-medium">{item.nameSnapshot}</span>
                                          {item.quantity > 1 && (
                                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-600">
                                              x{item.quantity}
                                            </span>
                                          )}
                                          {isVoided && (
                                            <span className="shrink-0 text-xs uppercase font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">
                                              Đã hủy
                                            </span>
                                          )}
                                        </div>
                                        <span
                                          className={`font-bold shrink-0 tabular-nums ${
                                            isVoided ? "text-slate-400" : "text-slate-900"
                                          }`}
                                        >
                                          {formatVnd(item.totalSnapshot)}
                                        </span>
                                      </div>
                                    );
                                  })
                                )}
                              </div>

                              {/* Footer count & link */}
                              <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-3.5 py-2 text-xs">
                                <span className="text-slate-500 font-medium">
                                  {serviceSearch ? `${filteredServices.length} / ${serviceItems.length} kết quả` : `${serviceItems.length} dịch vụ phát sinh`}
                                </span>
                                {serviceItems.length > 5 && (
                                  <Link
                                    href={`${hotelBasePath}/billing?stayId=${encodeURIComponent(stay.id)}&roomId=${encodeURIComponent(room?.id || "")}&roomNumber=${encodeURIComponent(room?.roomNumber || "")}`}
                                    className="font-bold text-blue-700 hover:text-blue-900 flex items-center gap-1 transition"
                                  >
                                    <span>Chi tiết hóa đơn</span>
                                    <VsIcon name="arrow_forward" className="text-xs" />
                                  </Link>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              ) : null}
            </div>
          )}

          {/* RESERVED MODE CONTEXT */}
          {isReservedMode && reservation && (() => {
            const statusInfo = formatReservationStatus(reservation.status);
            const nights = calculateNights(
              reservation.plannedCheckInAt,
              reservation.plannedCheckOutAt,
            );
            const totalProjected =
              reservation.totalAmount != null && Number(reservation.totalAmount) > 0
                ? Number(reservation.totalAmount)
                : reservation.roomSubtotal != null && Number(reservation.roomSubtotal) > 0
                  ? Number(reservation.roomSubtotal)
                  : Number(effectiveNightlyRate || 0) * nights;

            return (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
                {/* Left Box: Thông tin đặt trước */}
                <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 min-h-[38px]">
                    <div className="flex items-center gap-2">
                      <VsIcon name="event" className="text-purple-600 text-lg" />
                      <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
                        Thông tin Đặt trước
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsEditModalOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition cursor-pointer"
                      title="Chỉnh sửa thông tin đặt phòng"
                    >
                      <VsIcon name="edit" className="text-xs text-amber-700" />
                      <span>Sửa</span>
                    </button>
                  </div>

                  <div className="flex-1 flex flex-col justify-between space-y-3 text-sm">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 font-medium">Khách đặt phòng:</span>
                        <span className="font-extrabold text-slate-900 text-base">
                          {reservation.guestDisplayName || "Chưa rõ"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 font-medium">Số điện thoại:</span>
                        <span className={`font-mono text-xs sm:text-sm font-bold ${reservation.guestPhone ? "text-slate-900" : "text-slate-400 font-normal italic"}`}>
                          {reservation.guestPhone || "Chưa cập nhật"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 font-medium">Số lượng khách:</span>
                        <span className="font-bold text-slate-900 text-xs sm:text-sm">
                          {reservation.guestCount ? `${reservation.guestCount} khách` : "1 khách"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 font-medium">Phòng chỉ định:</span>
                        <span className="font-bold text-slate-900 text-xs sm:text-sm">
                          Phòng {roomNumberDisplay} {room.floor ? `(Tầng ${room.floor})` : ""}{room.type ? ` · ${room.type}` : ""}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-slate-200/70 text-sm">
                      <span className="text-slate-600 font-medium">Trạng thái đặt phòng:</span>
                      <span className={`font-bold px-2.5 py-0.5 rounded text-xs whitespace-nowrap ${statusInfo.className}`}>
                        {statusInfo.label}
                      </span>
                    </div>
                  </div>
                </section>

                {/* Right Box: Lịch lưu trú & Chi phí dự kiến */}
                <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 min-h-[38px]">
                    <div className="flex items-center gap-2">
                      <VsIcon name="calendar_month" className="text-slate-600 text-lg" />
                      <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
                        Lịch lưu trú & Chi phí dự kiến
                      </h3>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700 border border-slate-200 whitespace-nowrap">
                      <span>{nights} đêm</span>
                    </span>
                  </div>

                  <div className="flex-1 flex flex-col justify-between space-y-3 text-sm">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 font-medium">Thời gian nhận phòng:</span>
                        <span className="font-bold text-slate-900 text-xs sm:text-sm">
                          {formatDateTime(reservation.plannedCheckInAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 font-medium">Thời gian trả phòng:</span>
                        <span className="font-bold text-slate-900 text-xs sm:text-sm">
                          {formatDateTime(reservation.plannedCheckOutAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 font-medium">Số đêm lưu trú:</span>
                        <span className="font-bold text-slate-900 text-xs sm:text-sm">
                          {nights} đêm
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 font-medium">Giá phòng mỗi đêm:</span>
                        <span className="font-bold text-slate-900 text-xs sm:text-sm">
                          {effectiveNightlyRate != null ? `${formatVnd(effectiveNightlyRate)} / đêm` : "—"}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-slate-200/70 text-base font-black text-slate-900">
                      <span className="text-sm font-bold text-slate-700">Dự kiến tiền phòng:</span>
                      <span className="text-emerald-700 text-lg font-black">
                        {formatVnd(totalProjected)}
                      </span>
                    </div>
                  </div>
                </section>
              </div>
            );
          })()}
        </div>

        {/* Bottom Actions Bar (Balanced single-row horizontal layout on desktop, touch target >= 44px) */}
        {(isOccupiedMode ||
          (isReservedMode && reservation) ||
          Boolean(onOpenFutureReservation && room) ||
          Boolean(onCreateRoomBlock && room)) && (
          <footer className="border-t border-slate-200 px-6 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-3.5 bg-slate-50 shrink-0">
            {isOccupiedMode && (
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {!isFutureDate && onOpenQrPreview && effectiveStay && (
                    <button
                      type="button"
                      onClick={() => onOpenQrPreview(room)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3.5 py-2 text-slate-800 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <VsIcon name="qr_code_2" className="text-lg text-slate-700 shrink-0" />
                      <span>Xem QR GuestOS</span>
                    </button>
                  )}
                  {canManageStays && onExtendStay && effectiveStay && (
                    <button
                      type="button"
                      onClick={() => onExtendStay(room)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3.5 py-2 text-slate-800 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <VsIcon name="schedule" className="text-lg text-slate-700 shrink-0" />
                      <span>Gia hạn lưu trú</span>
                    </button>
                  )}
                  {canManageStays && !isFutureDate && effectiveStay && !isOccupiedWithoutStay && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoveTargetRoomTypeKey("");
                        setMoveTargetRoomId("");
                        setMoveCustomRateInput("");
                        setMovePreviousRoomStatus("PROCESSING");
                        setMovePricingMode("KEEP_CURRENT");
                        setIsMoveRoomModalOpen(true);
                      }}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3.5 py-2 text-slate-800 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <VsIcon name="swap_horiz" className="text-lg text-slate-700 shrink-0" />
                      <span>Đổi phòng</span>
                    </button>
                  )}
                  {isOccupiedWithoutStay &&
                    !isFutureDate &&
                    (canManageStays || canCheckOutStay) && (
                      <>
                        <button
                          type="button"
                          disabled={isResolvingConflict}
                          onClick={() => void handleResolveOrphanedOccupiedStatus("PROCESSING")}
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 px-3.5 py-2 text-amber-950 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <VsIcon name="cleaning_services" className="text-lg text-amber-700 shrink-0" />
                          <span>Chuyển về Chờ dọn</span>
                        </button>
                        <button
                          type="button"
                          disabled={isResolvingConflict}
                          onClick={() => void handleResolveOrphanedOccupiedStatus("AVAILABLE")}
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-4 py-2 text-white font-bold text-sm shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <VsIcon name="check_circle" className="text-lg shrink-0" />
                          <span>Đặt lại phòng Trống</span>
                        </button>
                      </>
                    )}
                </div>

                <div className="flex flex-wrap items-center sm:justify-end gap-2.5">
                  {onCreateRoomBlock && room && (
                    <button
                      type="button"
                      onClick={() => onCreateRoomBlock(room)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3.5 py-2 text-slate-800 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                      title="Khóa phòng theo khoảng ngày tương lai"
                    >
                      <VsIcon name="lock" className="text-base text-slate-600 shrink-0" />
                      <span>Khóa theo ngày</span>
                    </button>
                  )}
                  {onOpenFutureReservation && room && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenFutureReservation(room);
                      }}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 hover:bg-purple-100 px-3.5 py-2 text-purple-900 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                      title="Tạo lịch đặt trước phòng này cho ngày khác"
                    >
                      <VsIcon name="event" className="text-base text-purple-700 shrink-0" />
                      <span>Đặt trước ngày khác</span>
                    </button>
                  )}
                  {!isFutureDate &&
                    canViewBilling &&
                    (canCheckoutBilling || canCheckOutStay) &&
                    effectiveStay && (
                      <button
                        type="button"
                        onClick={() => setIsCheckoutSettlementOpen(true)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 px-5 py-2 text-white font-black text-sm shadow-md shadow-emerald-700/25 transition active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <VsIcon name="receipt_long" className="text-lg text-white shrink-0" />
                        <span>Rà soát trả phòng & thanh toán</span>
                      </button>
                    )}
                </div>
              </div>
            )}

            {isReservedMode && reservation && (
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0 flex-1 text-sm text-purple-950 font-medium">
                  <VsIcon name="event_available" className="text-lg text-purple-700 shrink-0" />
                  <span className="text-pretty">
                    Đã giữ chỗ theo mã đặt <strong>#{reservation.reservationCode}</strong> ({reservation.guestDisplayName})
                    {reservation.externalBookingCode ? (
                      <span className="ml-1 font-mono text-xs text-emerald-800">· Online {reservation.externalBookingCode}</span>
                    ) : null}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 shrink-0">
                  {onCreateRoomBlock && room && (
                    <button
                      type="button"
                      onClick={() => onCreateRoomBlock(room)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3.5 py-2 text-slate-800 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                      title="Khóa phòng cho khoảng ngày khác"
                    >
                      <VsIcon name="lock" className="text-base text-slate-600 shrink-0" />
                      <span>Khóa theo ngày</span>
                    </button>
                  )}
                  {isReservationCancellable ? (
                    <button
                      type="button"
                      disabled={isCheckingIn || isCancellingReservation}
                      onClick={() => void handleCancelReservedRoomBooking()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 disabled:opacity-50 px-4 py-2 text-rose-700 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <VsIcon name="cancel" className="text-base text-rose-600 shrink-0" />
                      <span>{isCancellingReservation ? "Đang hủy..." : "Hủy đặt phòng"}</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={isCheckingIn || isCancellingReservation}
                    onClick={() => setIsEditModalOpen(true)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 px-4 py-2 text-amber-900 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <VsIcon name="edit" className="text-base text-amber-700 shrink-0" />
                    <span>Sửa thông tin</span>
                  </button>
                  {canCheckInStay && onCheckInReservation ? (
                    <button
                      type="button"
                      disabled={isCheckingIn || isCancellingReservation}
                      onClick={() => void handleExecuteCheckIn()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-5 py-2 text-white font-black text-sm shadow-md transition active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <VsIcon name="login" className="text-lg shrink-0" />
                      <span>
                        {isCheckingIn
                          ? "Đang nhận phòng..."
                          : isToday
                            ? "Nhận phòng ngay"
                            : "Nhận phòng sớm"}
                      </span>
                    </button>
                  ) : (
                    <div className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-slate-200/80 px-4 py-2 text-slate-800 text-sm font-bold border border-slate-300 whitespace-nowrap shrink-0">
                      <span>Chế độ xem lịch đặt</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {!isOccupiedMode && !isReservedMode && room && (
              <div className="flex flex-wrap items-center justify-end gap-2.5">
                {roomStatusModel.operational.status === "processing" &&
                  !isFutureDate &&
                  onProcessingRoomAction && (
                    <button
                      type="button"
                      onClick={() => onProcessingRoomAction(room)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-white font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
                    >
                      <VsIcon name="cleaning_services" className="text-base shrink-0" />
                      <span>Đổi trạng thái chờ dọn</span>
                    </button>
                  )}
                {roomStatusModel.operational.status === "available" &&
                  !isFutureDate &&
                  onUpdateRoomStatus && (
                    <button
                      type="button"
                      onClick={() => onUpdateRoomStatus(room, "PROCESSING")}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 px-4 py-2 text-amber-900 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                    >
                      <VsIcon name="cleaning_services" className="text-base text-amber-700 shrink-0" />
                      <span>Chuyển đang dọn</span>
                    </button>
                  )}
                {(roomStatusModel.operational.status === "blocked" ||
                  roomStatusModel.operational.status === "maintenance") &&
                  !isFutureDate &&
                  onUpdateRoomStatus && (
                    <button
                      type="button"
                      onClick={() => onUpdateRoomStatus(room, "PROCESSING")}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 px-4 py-2 text-amber-900 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                    >
                      <VsIcon name="cleaning_services" className="text-base text-amber-700 shrink-0" />
                      <span>Chuyển đang dọn</span>
                    </button>
                  )}
                {!isFutureDate &&
                  onToggleRoomBlocked &&
                  !room.projectedBlock &&
                  (roomStatusModel.operational.status === "available" ||
                    roomStatusModel.operational.status === "blocked" ||
                    roomStatusModel.operational.status === "maintenance") && (
                    <button
                      type="button"
                      onClick={() => onToggleRoomBlocked(room)}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0 shadow-2xs ${
                        roomStatusModel.operational.status === "blocked" ||
                        roomStatusModel.operational.status === "maintenance"
                          ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                          : "border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800"
                      }`}
                    >
                      <VsIcon
                        name={
                          roomStatusModel.operational.status === "blocked" ||
                          roomStatusModel.operational.status === "maintenance"
                            ? "lock_open"
                            : "lock"
                        }
                        className="text-base shrink-0"
                      />
                      <span>
                        {roomStatusModel.operational.status === "blocked" ||
                        roomStatusModel.operational.status === "maintenance"
                          ? "Mở khóa phòng"
                          : "Khóa phòng"}
                      </span>
                    </button>
                  )}
                {onCreateRoomBlock && (
                  <button
                    type="button"
                    onClick={() => onCreateRoomBlock(room)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-4 py-2 text-slate-800 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                    title="Khóa phòng theo khoảng ngày"
                  >
                    <VsIcon name="lock" className="text-base text-slate-600 shrink-0" />
                    <span>Khóa phòng theo ngày</span>
                  </button>
                )}
                {onOpenFutureReservation && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFutureReservation(room);
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 hover:bg-purple-100 px-4 py-2 text-purple-900 font-bold text-sm transition cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                    title="Tạo lịch đặt trước phòng này cho ngày khác"
                  >
                    <VsIcon name="event" className="text-base text-purple-700 shrink-0" />
                    <span>Đặt trước ngày khác</span>
                  </button>
                )}
              </div>
            )}
          </footer>
        )}

        {reservation && (
          <EditReservationModal
            isOpen={isEditModalOpen}
            onClose={() => setIsEditModalOpen(false)}
            hotelId={hotelId}
            reservation={{
              id: reservation.id,
              reservationCode: reservation.reservationCode,
              externalBookingCode: reservation.externalBookingCode,
              guestDisplayName: reservation.guestDisplayName,
              guestPhone: reservation.guestPhone,
              guestCount: reservation.guestCount,
              notes: reservation.notes,
              roomId: reservation.roomId ?? room?.id,
              roomNumber: room?.roomNumber,
              roomTypeName: room?.type,
              plannedCheckInAt: reservation.plannedCheckInAt,
              plannedCheckOutAt: reservation.plannedCheckOutAt,
              nightlyRateSnapshot: effectiveNightlyRate,
              roomSubtotal: reservation.roomSubtotal,
              totalAmount: reservation.totalAmount,
              expectedUpdatedAt: reservation.updatedAt ?? ("expectedUpdatedAt" in reservation ? reservation.expectedUpdatedAt : undefined),
              status: reservation.status,
              groupCode: "groupCode" in reservation ? reservation.groupCode : null,
            }}
            availableRooms={availableRooms}
            conflictingStay={
              isOccupiedMode && stay
                ? {
                    stayId: stay.id,
                    guestName: stay.guestDisplayName || "Khách đang lưu trú",
                    endDate: stay.plannedCheckOutAt,
                    status: stay.status,
                    phone: stay.guestPhone,
                  }
                : null
            }
            onCheckOutConflictingStay={
              !isFutureDate && canViewBilling && (canCheckoutBilling || canCheckOutStay)
                ? (targetStayId, roomNumber) => {
                    const matchedRoom =
                      roomsPage?.items?.find(
                        (r) =>
                          r.activeStay?.id === targetStayId ||
                          (roomNumber && r.roomNumber === roomNumber),
                      ) ??
                      (room.activeStay?.id === targetStayId ? room : null);
                    const checkoutRoom: HotelRoomSummary = matchedRoom ?? {
                      id: reservation?.roomId || room.id,
                      roomNumber: roomNumber || room.roomNumber || "",
                      floor: null,
                      type:
                        (reservation && "room" in reservation
                          ? reservation.room?.type
                          : null) ||
                        room.type ||
                        null,
                    };
                    const checkoutStay: NonNullable<HotelRoomSummary["activeStay"]> =
                      matchedRoom?.activeStay &&
                      matchedRoom.activeStay.id === targetStayId
                        ? matchedRoom.activeStay
                        : {
                            id: targetStayId,
                            guestDisplayName:
                              stay?.id === targetStayId
                                ? stay.guestDisplayName
                                : undefined,
                            plannedCheckOutAt:
                              stay?.id === targetStayId
                                ? stay.plannedCheckOutAt
                                : undefined,
                          };
                    setIsEditModalOpen(false);
                    setConflictCheckoutTarget({
                      room: checkoutRoom,
                      stay: checkoutStay,
                    });
                  }
                : undefined
            }
            canCheckIn={Boolean(canCheckInStay && onCheckInReservation)}
            onCheckIn={async (updated) => {
              setLocalReservation(updated);
              setIsEditModalOpen(false);
              await onCheckInReservation?.(updated.id, updated);
              onClose();
            }}
            canCancelReservation={canCancelReservation}
            onCancelled={async () => {
              setLocalReservation(null);
              setIsEditModalOpen(false);
              await onCancelReservationComplete?.();
              onClose();
            }}
            onViewDetails={() => setIsEditModalOpen(false)}
            onSuccess={async (updated) => {
              setLocalReservation(updated);
              setIsEditModalOpen(false);
              await invalidateHotelRealtimeQueries(queryClient, hotelId);
              if (updated.status === "CHECKED_IN") onClose();
            }}
          />
        )}

        {isOccupiedMode && effectiveStay && isMoveRoomModalOpen && (() => {
          const roomTypeGroupsMap = new Map<
            string,
            {
              key: string;
              label: string;
              basePrice: number | null;
              rooms: HotelRoomSummary[];
            }
          >();
          for (const r of movableRooms) {
            const key = String(r.roomTypeId || r.type || r.roomTypeName || "__OTHER__");
            const label = String(r.type || r.roomTypeName || "Loại phòng khác");
            const rawPrice = r.roomType?.basePrice ?? r.basePrice ?? r.price ?? null;
            const numericPrice =
              rawPrice !== null && rawPrice !== undefined && Number.isFinite(Number(rawPrice))
                ? Number(rawPrice)
                : null;
            const existing = roomTypeGroupsMap.get(key);
            if (existing) {
              existing.rooms.push(r);
              if (existing.basePrice === null && numericPrice !== null) {
                existing.basePrice = numericPrice;
              }
            } else {
              roomTypeGroupsMap.set(key, {
                key,
                label,
                basePrice: numericPrice,
                rooms: [r],
              });
            }
          }
          const roomTypeGroups = Array.from(roomTypeGroupsMap.values()).sort((a, b) =>
            a.label.localeCompare(b.label, "vi"),
          );
          const selectedTypeGroup =
            roomTypeGroups.find((g) => g.key === moveTargetRoomTypeKey) ?? null;
          const roomsInSelectedType = selectedTypeGroup?.rooms ?? [];

          const selectedTargetRoom =
            movableRooms.find((r) => r.id === moveTargetRoomId) ?? null;
          const selectedTargetStatus = (
            selectedTargetRoom?.physicalStatus ||
            selectedTargetRoom?.status ||
            ""
          ).toUpperCase();
          const isTargetProcessing =
            selectedTargetStatus === "PROCESSING" || selectedTargetStatus === "DIRTY";
          const isHourlyMoveStay =
            (effectiveStay as { billingMode?: string | null })?.billingMode === "HOURLY";

          const moveRoomModal = (
            <div
              className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-black/50 p-4 backdrop-blur-xs"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget && !isMovingRoom) {
                  setIsMoveRoomModalOpen(false);
                }
              }}
            >
              <form
                onSubmit={(e) => void handleConfirmMoveRoom(e)}
                role="dialog"
                aria-modal="true"
                aria-label="Đổi phòng cho khách đang ở"
                className="my-auto w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
              >
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
                  <div className="min-w-0">
                    <h3 className="text-lg font-bold text-slate-900 text-balance">
                      Đổi phòng cho khách đang ở
                    </h3>
                    <p className="mt-0.5 text-sm text-slate-600 text-pretty">
                      Khách:{" "}
                      <strong className="text-slate-900">
                        {effectiveStay.guestDisplayName || "Khách lưu trú"}
                      </strong>{" "}
                      · Hiện tại:{" "}
                      <strong className="text-slate-900">
                        Phòng {roomNumberDisplay}
                      </strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isMovingRoom}
                    onClick={() => setIsMoveRoomModalOpen(false)}
                    aria-label="Đóng hộp thoại đổi phòng"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer disabled:opacity-50"
                  >
                    <VsIcon name="close" className="text-xl" />
                  </button>
                </div>

                <div className="space-y-4 px-6 py-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="move-room-type-select"
                        className="block text-sm font-bold text-slate-800"
                      >
                        Loại phòng mới
                      </label>
                      <select
                        id="move-room-type-select"
                        value={moveTargetRoomTypeKey}
                        disabled={isMovingRoom || roomTypeGroups.length === 0}
                        onChange={(e) => {
                          const nextKey = e.target.value;
                          setMoveTargetRoomTypeKey(nextKey);
                          setMoveTargetRoomId("");
                          const nextGroup = roomTypeGroups.find((g) => g.key === nextKey);
                          if (nextGroup && nextGroup.basePrice !== null) {
                            setMoveCustomRateInput(
                              formatRateDigits(String(Math.round(nextGroup.basePrice))),
                            );
                          } else {
                            setMoveCustomRateInput("");
                          }
                        }}
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 shadow-2xs focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 disabled:opacity-60"
                      >
                        <option value="">
                          {roomTypeGroups.length > 0
                            ? "-- Chọn loại phòng --"
                            : "Không có phòng trống"}
                        </option>
                        {roomTypeGroups.map((group) => (
                          <option key={group.key} value={group.key}>
                            {group.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="move-room-target-select"
                        className="block text-sm font-bold text-slate-800"
                      >
                        Chọn phòng
                      </label>
                      <select
                        id="move-room-target-select"
                        value={moveTargetRoomId}
                        disabled={
                          isMovingRoom ||
                          !moveTargetRoomTypeKey ||
                          roomsInSelectedType.length === 0
                        }
                        onChange={(e) => setMoveTargetRoomId(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 shadow-2xs focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 disabled:opacity-60"
                      >
                        <option value="">
                          {!moveTargetRoomTypeKey
                            ? "-- Chọn loại phòng trước --"
                            : roomsInSelectedType.length > 0
                              ? "-- Chọn phòng --"
                              : "Không có phòng trống"}
                        </option>
                        {roomsInSelectedType.map((r) => (
                          <option key={r.id} value={r.id}>
                            Phòng {r.roomNumber || r.id}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {isTargetProcessing && (
                    <p className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
                      <VsIcon
                        name="warning"
                        className="text-sm text-amber-700 shrink-0"
                      />
                      <span>
                        Phòng đích đang ở trạng thái chờ dọn. Hãy chắc chắn phòng đã sẵn sàng trước khi chuyển khách.
                      </span>
                    </p>
                  )}

                  {!isHourlyMoveStay && (
                    <div className="space-y-2.5">
                      <span className="block text-sm font-bold text-slate-800">
                        Tính tiền phòng từ hôm nay
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={isMovingRoom}
                          onClick={() => setMovePricingMode("KEEP_CURRENT")}
                          className={`flex flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                            movePricingMode === "KEEP_CURRENT"
                              ? "border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-300"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="text-sm font-bold whitespace-nowrap">
                            Giữ đơn giá cũ
                          </span>
                          <span className="mt-0.5 text-xs text-slate-600 text-pretty">
                            Áp dụng đơn giá phòng cũ cho cả lượt ở
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={isMovingRoom}
                          onClick={() => setMovePricingMode("APPLY_FROM_TODAY")}
                          className={`flex flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                            movePricingMode === "APPLY_FROM_TODAY"
                              ? "border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-300"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="text-sm font-bold whitespace-nowrap">
                            Áp giá phòng mới từ hôm nay
                          </span>
                          <span className="mt-0.5 text-xs text-slate-600 text-pretty">
                            Giữ tiền đã ở; từ hôm nay tính theo giá phòng mới
                          </span>
                        </button>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="move-room-custom-rate-input"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Đơn giá phòng mới từ hôm nay (tuỳ chỉnh)
                        </label>
                        <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 min-h-[44px] focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/15">
                          <input
                            id="move-room-custom-rate-input"
                            type="text"
                            inputMode="numeric"
                            value={moveCustomRateInput}
                            disabled={isMovingRoom || !moveTargetRoomTypeKey}
                            placeholder={
                              moveTargetRoomTypeKey
                                ? "Nhập đơn giá phòng mới"
                                : "Chọn loại phòng để hiện giá mặc định"
                            }
                            onChange={(e) => {
                              setMoveCustomRateInput(formatRateDigits(e.target.value));
                              if (movePricingMode !== "APPLY_FROM_TODAY") {
                                setMovePricingMode("APPLY_FROM_TODAY");
                              }
                            }}
                            className="w-full min-w-0 bg-transparent text-sm font-bold text-slate-900 tabular-nums outline-none disabled:opacity-60"
                          />
                          <span className="text-xs font-bold text-slate-500 shrink-0 whitespace-nowrap">
                            ₫ / đêm
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <span className="block text-sm font-bold text-slate-800">
                      Trạng thái phòng {roomNumberDisplay} sau khi chuyển
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={isMovingRoom}
                        onClick={() => setMovePreviousRoomStatus("PROCESSING")}
                        className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                          movePreviousRoomStatus === "PROCESSING"
                            ? "border-amber-400 bg-amber-50 text-amber-950 ring-1 ring-amber-300"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <VsIcon
                          name="cleaning_services"
                          className="text-base text-amber-700 shrink-0"
                        />
                        <span>Chờ dọn</span>
                      </button>
                      <button
                        type="button"
                        disabled={isMovingRoom}
                        onClick={() => setMovePreviousRoomStatus("AVAILABLE")}
                        className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                          movePreviousRoomStatus === "AVAILABLE"
                            ? "border-emerald-400 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-300"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <VsIcon
                          name="check_circle"
                          className="text-base text-emerald-700 shrink-0"
                        />
                        <span>Trống sẵn sàng</span>
                      </button>
                      <button
                        type="button"
                        disabled={isMovingRoom}
                        onClick={() => setMovePreviousRoomStatus("BLOCKED")}
                        className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                          movePreviousRoomStatus === "BLOCKED"
                            ? "border-rose-400 bg-rose-50 text-rose-950 ring-1 ring-rose-300"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <VsIcon
                          name="lock"
                          className="text-base text-rose-700 shrink-0"
                        />
                        <span>Đã khóa</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
                  <button
                    type="button"
                    disabled={isMovingRoom}
                    onClick={() => setIsMoveRoomModalOpen(false)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={!moveTargetRoomId || isMovingRoom}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 disabled:opacity-50 px-5 py-2 text-sm font-black text-white shadow-md shadow-emerald-700/25 transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
                  >
                    <VsIcon name="swap_horiz" className="text-lg text-white shrink-0" />
                    <span>{isMovingRoom ? "Đang đổi phòng..." : "Xác nhận đổi phòng"}</span>
                  </button>
                </div>
              </form>
            </div>
          );

          return typeof document !== "undefined"
            ? createPortal(moveRoomModal, document.body)
            : moveRoomModal;
        })()}

        {isOccupiedMode && effectiveStay && (
          <RoomCheckoutSettlementModal
            isOpen={isCheckoutSettlementOpen}
            onClose={() => setIsCheckoutSettlementOpen(false)}
            hotelId={hotelId}
            room={room}
            stay={effectiveStay}
            folioContext={folioContext}
            onCheckoutSuccess={async () => {
              setIsCheckoutSettlementOpen(false);
              onClose();
              await invalidateHotelRealtimeQueries(queryClient, hotelId);
            }}
          />
        )}

        {conflictCheckoutTarget && (
          <RoomCheckoutSettlementModal
            isOpen
            onClose={() => setConflictCheckoutTarget(null)}
            hotelId={hotelId}
            room={conflictCheckoutTarget.room}
            stay={conflictCheckoutTarget.stay}
            onCheckoutSuccess={async () => {
              setConflictCheckoutTarget(null);
              await invalidateHotelRealtimeQueries(queryClient, hotelId);
            }}
          />
        )}
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(panelContent, document.body)
    : panelContent;
}
