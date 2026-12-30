"use client";
/* eslint-disable react-hooks/exhaustive-deps -- drag interactions intentionally use the active chart snapshot. */

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useReactTable,
  getCoreRowModel,
  type ColumnDef,
} from "@tanstack/react-table";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { ViDateInput } from "@/components/ui/vi-date-input";
import { BookingSourceBadge } from "@/features/hotel-ops/components/booking-source-badge";
import {
  escapeHtml,
  formatAdjustReservationDatesConfirmHtml,
  formatCheckOutConfirmHtml,
  formatEarlyCheckInConfirmHtml,
  formatExtendStayConfirmHtml,
  formatRoomDirtyWarningHtml,
  formatRoomMoveConfirmHtml,
  formatRoomSwapConfirmHtml,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  SwalVietSage,
} from "@/libs/swal";
import {
  addDaysYmd,
  diffDaysYmd,
  getVietnamToday as getTodayInVietnam,
  toVietnamYmd,
} from "@/libs/vietnam-temporal";
import type {
  HotelArrival,
  HotelOpsPage,
  HotelRoomSummary,
  RoomPlanBlock,
  RoomPlanRoom,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import { staffRoomsRepository } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { roomPlanRepository } from "@/features/hotel-ops/repositories/room-plan-repository";
import { roomPlanResource } from "@/features/hotel-ops/resources/room-plan-resource";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import { subscribeHotelRoomChanges } from "@/features/hotel-ops/utils/hotel-ops-tab-sync";
import { useRoomOrderStore } from "@/features/hotel-ops/store/room-order-store";
import {
  matchesBlockQuery,
  matchesRoomFilter,
  normalizeSearchQuery,
} from "@/features/hotel-ops/utils/tape-chart-filter-helpers";
import { EditReservationModal } from "../edit-reservation-modal";
import { readFinancialAmount } from "../../utils/booking-detail-finance";
import { UnassignedReservationsRow } from "./unassigned-reservations-row";

export type TapeChartViewMode = "week" | "biweek" | "custom";

export interface ActiveBlockResize {
  block: RoomPlanBlock;
  direction: "start" | "end";
  currentGhostStartDay: string;
  currentGhostEndDay: string;
  nights: number;
  initialNights: number;
  diffNights: number;
  conflictWarning: string | null;
}

export interface DraftBookingSelection {
  roomId: string;
  roomNumber: string;
  room: RoomPlanRoom;
  rooms: RoomPlanRoom[];
  startDay: string;
  endDay: string;
  nights: number;
}

export interface ActiveDragRange {
  anchorRoom: RoomPlanRoom;
  anchorDay: string;
  currentRoom: RoomPlanRoom;
  currentDay: string;
}

export interface ActiveDraftAdjust {
  mode: "days" | "rooms" | "both" | "move";
  anchorRoom: RoomPlanRoom;
  anchorDay: string;
  initialRooms: RoomPlanRoom[];
  initialStartDay: string;
  initialEndDay: string;
  initialNights: number;
  startPos: { x: number; y: number };
}

export interface TapeChartViewProps {
  hotelId: string;
  rooms?: HotelRoomSummary[];
  arrivalsList?: HotelArrival[];
  businessDate?: string;
  initialStartDate?: string;
  initialViewMode?: TapeChartViewMode | "month";
  deferUrlSync?: boolean;
  readOnly?: boolean;
  roleScope?: "owner" | "tenant" | "staff";
  canCheckInStay?: boolean;
  canManageRooms?: boolean;
  canCancelReservation?: boolean;
  onOpenGroupCheckIn?: (groupCode: string) => void;
  onOpenCheckIn?: (room: HotelRoomSummary | RoomPlanRoom, initialDate?: string) => void;
  onCheckInReservation?: (
    reservation: RoomPlanBlock,
    options?: { forceSingleRoom?: boolean },
  ) => void | Promise<void>;
  onOpenQuickReservation?: (
    room?: HotelRoomSummary | RoomPlanRoom,
    initialDate?: string,
    initialEndDate?: string,
  ) => void;
  onOpenBulkReservation?: (
    selectedRooms: RoomPlanRoom[],
    initialDate: string,
    initialEndDate: string,
  ) => void;
  onBlockDraft?: (
    selectedRooms: RoomPlanRoom[],
    initialDate: string,
    initialEndDate: string,
  ) => void | Promise<void>;
  onCheckOutStay?: (stayId: string, roomNumber: string) => Promise<void>;
  onSelectRoom?: (room: HotelRoomSummary | RoomPlanRoom) => void;
  onToggleRoomBlocked?: (room: HotelRoomSummary | RoomPlanRoom) => Promise<void> | void;
  onProcessingRoomClick?: (room: HotelRoomSummary | RoomPlanRoom) => Promise<void> | void;
  onRefresh?: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  onBusinessDateChange?: (date: string) => void;
  operationalViewMode?: "grid" | "tape-chart";
  sharedToolbar?: boolean;
  visibleRoomIds?: readonly string[];
  onFilteredRoomCountChange?: (count: number) => void;
  onOperationalViewModeChange?: (mode: "grid" | "tape-chart") => void;
  onOpenDailyMovements?: (tab: "arrivals" | "departures" | "groups") => void;
  movementsCounts?: { arrivals: number; departures: number; groups: number };
  roomsHref?: string;
}

// Channel badge colors (kept inline for tape-chart styling)

const CHANNEL_BADGES: Record<
  string,
  { bg: string; text: string; border: string; label: string }
> = {
  "booking.com": {
    bg: "bg-[#003580]",
    text: "text-white",
    border: "border-blue-900",
    label: "Booking.com",
  },
  agoda: {
    bg: "bg-[#00a599]",
    text: "text-white",
    border: "border-teal-700",
    label: "Agoda",
  },
  airbnb: {
    bg: "bg-[#ff385c]",
    text: "text-white",
    border: "border-rose-700",
    label: "Airbnb",
  },
  traveloka: {
    bg: "bg-[#0194f3]",
    text: "text-white",
    border: "border-sky-700",
    label: "Traveloka",
  },
  "trực tiếp": {
    bg: "bg-[#123d2a]",
    text: "text-white",
    border: "border-emerald-800",
    label: "Trực tiếp",
  },
  direct: {
    bg: "bg-[#123d2a]",
    text: "text-white",
    border: "border-emerald-800",
    label: "Trực tiếp",
  },
  ota: {
    bg: "bg-[#4f46e5]",
    text: "text-white",
    border: "border-indigo-800",
    label: "OTA",
  },
};

function getChannelBadge(channel?: string | null): {
  bg: string;
  text: string;
  border: string;
  label: string;
} {
  const key = (channel || "trực tiếp").trim().toLowerCase();
  if (key === "vietsage_booking" || key === "vietsage booking") {
    return {
      bg: "bg-[#f5ebe0]",
      text: "text-[#473318]",
      border: "border-[#e4c497]",
      label: "VietSage Booking",
    };
  }
  if (key.includes("booking")) return CHANNEL_BADGES["booking.com"];
  if (key.includes("agoda")) return CHANNEL_BADGES["agoda"];
  if (key.includes("airbnb")) return CHANNEL_BADGES["airbnb"];
  if (key.includes("traveloka")) return CHANNEL_BADGES["traveloka"];
  if (
    key === "co" ||
    key.includes("corporate") ||
    key.includes("doanh nghiệp") ||
    key.includes("công ty")
  ) {
    return {
      bg: "bg-indigo-100",
      text: "text-indigo-800",
      border: "border-indigo-300",
      label:
        channel && channel.trim() !== "CO" && channel.trim() !== "CORPORATE"
          ? channel.trim()
          : "Doanh nghiệp (CO)",
    };
  }
  if (
    key === "ta" ||
    key.includes("travel_agency") ||
    key.includes("đại lý") ||
    key.includes("lữ hành")
  ) {
    return {
      bg: "bg-purple-100",
      text: "text-purple-800",
      border: "border-purple-300",
      label:
        channel && channel.trim() !== "TA" && channel.trim() !== "TRAVEL_AGENCY"
          ? channel.trim()
          : "Đại lý (TA)",
    };
  }
  if (key === "tự đặt") return { ...CHANNEL_BADGES["trực tiếp"], label: "Tự đặt" };
  if (key.includes("trực tiếp") || key.includes("direct")) return CHANNEL_BADGES["trực tiếp"];
  if (CHANNEL_BADGES[key]) return CHANNEL_BADGES[key];
  return {
    bg: "bg-slate-700",
    text: "text-white",
    border: "border-slate-800",
    label: channel ? channel.trim() : "Trực tiếp",
  };
}

function calculateNights(startDay: string, endDay: string): number {
  return Math.max(1, diffDaysYmd(startDay, endDay));
}

function formatDateNum(ymd: string): string {
  const parts = ymd.split("-");
  if (parts.length < 3) return ymd;
  return `${parts[2]}/${parts[1]}`;
}

function formatVnd(val?: number | null): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "—";
  return new Intl.NumberFormat("vi-VN").format(val) + " ₫";
}

function cleanBlockGuestName(name: string): string {
  if (!name) return "Khách lưu trú";
  const cleaned = name
    .replace(/^OTA[-_ ]?[A-Za-z0-9]+[-_ ]?:?[-_ ]?/i, "")
    .replace(/#?(VSH_|RSV_|GRP_|GROUP_)[A-Za-z0-9_-]+/gi, "")
    .replace(/\(\s*\)/g, "")
    .replace(/^[👥👤#\s\-–—:]+/, "")
    .replace(/[\s\-–—:]+$/, "")
    .trim();
  return cleaned || name;
}

type DraggedReservationPayload = {
  blockId: string;
  reservationId: string;
  fromRoomId: string;
  fromRoomNumber: string;
  isUnassigned?: boolean;
  roomTypeId: string | null;
  roomTypeName: string | null;
  guestName: string;
  startDate: string;
  endDate: string;
  expectedUpdatedAt: string;
};

interface DraggableRoomRowProps {
  room: RoomPlanRoom;
  daysList: Array<{
    ymd: string;
    dayLabel: string;
    dateNum: string;
    isToday: boolean;
    isWeekend: boolean;
  }>;
  todayYmd?: string;
  readOnly?: boolean;
  roomBlocks: RoomPlanBlock[];
  occupiedRoomDaySet: Set<string>;
  dragOverCellKey: string | null;
  dragOverDayYmd?: string | null;
  handleDragOverCell: (e: React.DragEvent, cellKey: string, dayYmd?: string) => void;
  handleDragLeaveCell: (cellKey: string) => void;
  handleDropOnRoom: (e: React.DragEvent, room: RoomPlanRoom) => void;
  handleDragStart: (e: React.DragEvent, block: RoomPlanBlock) => void;
  setSelectedBlock: (block: RoomPlanBlock) => void;
  onOpenCheckIn?: (room: RoomPlanRoom, ymd: string) => void;
  onSelectRoom?: (room: RoomPlanRoom) => void;
  onToggleRoomBlocked?: (room: RoomPlanRoom) => Promise<void> | void;
  onProcessingRoomClick?: (room: RoomPlanRoom) => Promise<void> | void;
  draftSelection: DraftBookingSelection | null;
  isDraggingRange: boolean;
  activeDragRange?: ActiveDragRange | null;
  draggedBlock?: DraggedReservationPayload | null;
  handleDragEnd?: () => void;
  onStartDragRange: (room: RoomPlanRoom, ymd: string, clientX?: number, clientY?: number) => void;
  onHoverDragDay: (room: RoomPlanRoom, ymd: string, clientY?: number) => void;
  onAdjustDraftDays: (delta: number) => void;
  onConfirmDraft: (draft: DraftBookingSelection) => void;
  onBlockDraft?: (draft: DraftBookingSelection) => void;
  onCancelDraft: () => void;
  activeBlockResize?: ActiveBlockResize | null;
  onStartBlockResize?: (block: RoomPlanBlock, direction: "start" | "end", e: React.MouseEvent) => void;
  onStartDraftAdjust?: (
    mode: "days" | "rooms" | "both" | "move",
    e: React.MouseEvent,
  ) => void;
  onFocusOverdueRoom?: (room: RoomPlanRoom) => void;
  isSearchActive?: boolean;
  searchQuery?: string;
  compactMode?: boolean;
}

const EMPTY_BLOCKS: RoomPlanBlock[] = [];

const DraggableRoomRow = memo(function DraggableRoomRow({
  room,
  daysList,
  todayYmd = getTodayInVietnam(),
  readOnly = false,
  roomBlocks,
  isSearchActive = false,
  searchQuery = "",
  occupiedRoomDaySet,
  dragOverCellKey,
  dragOverDayYmd,
  handleDragOverCell,
  handleDragLeaveCell,
  handleDropOnRoom,
  handleDragStart,
  setSelectedBlock,
  onOpenCheckIn,
  onSelectRoom,
  onToggleRoomBlocked,
  onProcessingRoomClick,
  draftSelection,
  isDraggingRange,
  activeDragRange,
  draggedBlock,
  handleDragEnd,
  onStartDragRange,
  onHoverDragDay,
  onAdjustDraftDays,
  onConfirmDraft,
  onBlockDraft,
  onCancelDraft,
  activeBlockResize,
  onStartBlockResize,
  onStartDraftAdjust,
  onFocusOverdueRoom,
  compactMode = false,
}: DraggableRoomRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: room.id, disabled: readOnly });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
    zIndex: isDragging ? 25 : undefined,
  };

  const isOccupiedToday = roomBlocks.some(
    (b) => b.kind === "STAY" && b.startDate <= todayYmd && b.endDate > todayYmd,
  );
  const isOverdueRoom =
    room.status === "OVERDUE" ||
    room.physicalStatus === "OVERDUE" ||
    Boolean(room.statusConflictCode?.toUpperCase().includes("OVERDUE")) ||
    roomBlocks.some((b) => b.status === "OVERDUE");

  const isHardVetoRoom =
    room.status === "BLOCKED" ||
    room.status === "MAINTENANCE" ||
    room.status === "OUT_OF_SERVICE";
  const isProcessing =
    room.status === "PROCESSING" ||
    room.status === "DIRTY" ||
    room.status === "CLEANING" ||
    room.status === "INSPECTION";
  const dayColumnMinWidthClass = daysList.length >= 14 ? "min-w-[72px]" : "min-w-[100px]";

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-room-row="true"
      data-room-id={room.id}
      onDragOver={(e) => {
        if (readOnly || isHardVetoRoom) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "none";
          return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const cell = (e.target as HTMLElement | null)?.closest?.('[data-cell-day="true"]');
        const dayYmd = cell?.getAttribute?.("data-day-ymd") || undefined;
        handleDragOverCell(e, room.id, dayYmd);
      }}
      onDrop={(e) => {
        if (readOnly || isHardVetoRoom) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        void handleDropOnRoom(e, room);
      }}
      className={`group flex border-b border-slate-100 hover:bg-slate-50/60 transition select-none relative w-full bg-white ${
        compactMode
          ? "h-[28px] min-h-[28px] max-h-[28px]"
          : "h-[36px] min-h-[36px] max-h-[36px]"
      } ${
        !readOnly && dragOverCellKey === room.id && !isHardVetoRoom
          ? "bg-emerald-50/20 ring-1 ring-emerald-400/40"
          : ""
      }`}
    >
      {/* Left Room Info Column */}
      <div
        {...(!readOnly ? attributes : {})}
        {...(!readOnly ? listeners : {})}
        className={`sticky left-0 z-20 w-56 min-w-[224px] max-w-[224px] shrink-0 border-r border-slate-200 px-2.5 flex items-center justify-between shadow-xs bg-white group-hover:bg-slate-50 ${
          compactMode ? "h-[28px]" : "h-[36px]"
        } ${
          !readOnly ? "cursor-grab active:cursor-grabbing" : ""
        }`}
        title={!readOnly ? "Kéo thả để đổi thứ tự phòng" : undefined}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {onSelectRoom ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectRoom(room);
              }}
              className={`font-black text-slate-900 truncate hover:text-emerald-700 transition-colors text-left cursor-pointer ${
                compactMode ? "text-xs" : "text-xs sm:text-sm"
              }`}
              title="Nhấn để xem chi tiết phòng"
            >
              P.{room.roomNumber}
            </button>
          ) : (
            <span
              className={`font-black text-slate-900 truncate ${
                compactMode ? "text-xs" : "text-xs sm:text-sm"
              }`}
            >
              P.{room.roomNumber}
            </span>
          )}
          {isHardVetoRoom && (
            onToggleRoomBlocked ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void onToggleRoomBlocked(room);
                }}
                className="px-1.5 py-0.5 rounded text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 border border-slate-300 whitespace-nowrap transition cursor-pointer"
                title="Nhấn để mở khóa phòng"
              >
                Khóa
              </button>
            ) : (
              <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-slate-200 text-slate-800 border border-slate-300 whitespace-nowrap">
                Khóa
              </span>
            )
          )}
          {isProcessing && (
            onProcessingRoomClick ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void onProcessingRoomClick(room);
                }}
                className="px-1.5 py-0.5 rounded text-xs font-bold bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 whitespace-nowrap transition cursor-pointer"
                title="Nhấn để xác nhận phòng sạch / dọn dẹp"
              >
                Chờ dọn
              </button>
            ) : (
              <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-amber-100 text-amber-950 border border-amber-300 whitespace-nowrap">
                Chờ dọn
              </span>
            )
          )}
          {isOverdueRoom && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocusOverdueRoom?.(room);
              }}
              className="px-1.5 py-0.5 rounded text-xs font-bold bg-rose-100 hover:bg-rose-200 text-rose-900 border border-rose-300 whitespace-nowrap transition cursor-pointer"
              title="Nhấp để chuyển tới đơn quá hạn của phòng này"
            >
              Quá hạn
            </button>
          )}
          {room.status === "RESERVED" && !isOccupiedToday && !isHardVetoRoom && !isProcessing && (
            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-purple-100 text-purple-900 border border-purple-200 whitespace-nowrap">
              Đặt trước
            </span>
          )}
          {isOccupiedToday && !isHardVetoRoom && !isProcessing && (
            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-sky-100 text-sky-900 border border-sky-300 whitespace-nowrap">
              Đang ở
            </span>
          )}
        </div>
        <span className="text-xs font-bold text-slate-400 uppercase shrink-0 whitespace-nowrap">
          T.{room.floor || 1}
        </span>
      </div>

      {/* Timeline Day Grid with Floating Bookings */}
      <div
        className={`relative flex flex-1 min-w-0 overflow-x-clip ${
          compactMode ? "h-[28px]" : "h-[36px]"
        }`}
      >
        {/* Day Cell Grid Lines */}
        {daysList.map((day) => {
          const isCellOccupied = occupiedRoomDaySet.has(`${room.id}:${day.ymd}`);
          const isPastDay = day.ymd < todayYmd;

          const isRoomInDraft = Boolean(
            (draftSelection && draftSelection.rooms.some((r) => r.id === room.id)) ||
              (!draftSelection &&
                activeDragRange &&
                activeDragRange.anchorRoom.id === room.id),
          );

          const effectiveStartDay =
            draftSelection?.startDay ??
            (activeDragRange && activeDragRange.anchorRoom.id === room.id
              ? activeDragRange.anchorDay < activeDragRange.currentDay
                ? activeDragRange.anchorDay
                : activeDragRange.currentDay
              : null);

          const effectiveEndDay =
            draftSelection?.endDay ??
            (activeDragRange && activeDragRange.anchorRoom.id === room.id
              ? addDaysYmd(
                  activeDragRange.anchorDay < activeDragRange.currentDay
                    ? activeDragRange.currentDay
                    : activeDragRange.anchorDay,
                  1,
                )
              : null);

          const isFirstRoomInDraft =
            !draftSelection || draftSelection.rooms[0]?.id === room.id;
          const isLastRoomInDraft =
            !draftSelection ||
            draftSelection.rooms[draftSelection.rooms.length - 1]?.id === room.id;

          const isDraftCell = Boolean(
            !isHardVetoRoom &&
              !isPastDay &&
              isRoomInDraft &&
              effectiveStartDay &&
              effectiveEndDay &&
              day.ymd >= effectiveStartDay &&
              day.ymd < effectiveEndDay,
          );

          const isRoomDndTarget = Boolean(
            !readOnly &&
              !isHardVetoRoom &&
              draggedBlock &&
              dragOverCellKey === room.id,
          );
          const isDndCell = Boolean(
            isRoomDndTarget &&
              draggedBlock &&
              day.ymd >= draggedBlock.startDate &&
              day.ymd < draggedBlock.endDate,
          );
          const isDndTypeMismatch = Boolean(
            isRoomDndTarget &&
              draggedBlock?.roomTypeId &&
              room.roomTypeId &&
              draggedBlock.roomTypeId !== room.roomTypeId,
          );
          const isDndConflict = isDndCell && (isCellOccupied || isDndTypeMismatch);

          // Check if cursor is directly hovering over this cell during drag-and-drop
          const isCursorHoveredCell = Boolean(
            !readOnly &&
              !isHardVetoRoom &&
              dragOverCellKey === room.id &&
              dragOverDayYmd === day.ymd,
          );

          const isDraftStart = Boolean(
            effectiveStartDay && day.ymd === effectiveStartDay,
          );
          const isDraftEnd = Boolean(
            effectiveEndDay && addDaysYmd(day.ymd, 1) === effectiveEndDay,
          );

          const isDndStart = Boolean(
            draggedBlock && day.ymd === draggedBlock.startDate,
          );
          const isDndEnd = Boolean(
            draggedBlock && addDaysYmd(day.ymd, 1) === draggedBlock.endDate,
          );

          // Compute frame borders for draft selection (hiện khung rõ ràng ở các ô được kéo vào)
          const draftBorderClasses = isDraftCell
            ? `${isFirstRoomInDraft ? "border-t-2 border-emerald-500" : "border-t border-dashed border-emerald-300/40"} ${
                isLastRoomInDraft ? "border-b-2 border-emerald-500" : "border-b border-dashed border-emerald-300/40"
              } ${isDraftStart ? "border-l-2 border-emerald-500" : ""} ${
                isDraftEnd ? "border-r-2 border-emerald-500" : "border-r border-dashed border-emerald-300/80"
              } bg-emerald-50/80 ${
                isFirstRoomInDraft && isDraftStart ? "rounded-tl-md" : ""
              } ${
                isFirstRoomInDraft && isDraftEnd ? "rounded-tr-md" : ""
              } ${
                isLastRoomInDraft && isDraftStart ? "rounded-bl-md" : ""
              } ${
                isLastRoomInDraft && isDraftEnd ? "rounded-br-md" : ""
              }`
            : "";

          // Compute frame borders for dnd target (kéo thả block đổi phòng)
          const dndBorderClasses = isDndCell
            ? `${isDndConflict ? "border-t-2 border-b-2 border-rose-500 bg-rose-100/75" : "border-t-2 border-b-2 border-emerald-500 bg-emerald-100/75"} ${
                isDndStart
                  ? isDndConflict
                    ? "border-l-2 border-rose-500 rounded-l-md"
                    : "border-l-2 border-emerald-500 rounded-l-md"
                  : ""
              } ${
                isDndEnd
                  ? isDndConflict
                    ? "border-r-2 border-rose-500 rounded-r-md"
                    : "border-r-2 border-emerald-500 rounded-r-md"
                  : isDndConflict
                    ? "border-r border-dashed border-rose-300/80"
                    : "border-r border-dashed border-emerald-300/80"
              }`
            : "";

          return (
            <div
              key={day.ymd}
              data-cell-day="true"
              data-day-ymd={day.ymd}
              onMouseDown={(e) => {
                if (readOnly) return;
                if (e.button !== 0) return;
                if (isCellOccupied || isHardVetoRoom || isPastDay) return;
                e.preventDefault();
                e.stopPropagation();
                onStartDragRange(room, day.ymd, e.clientX, e.clientY);
              }}
              onMouseEnter={(e) => {
                if (!readOnly && isDraggingRange && !isHardVetoRoom && !isPastDay) {
                  onHoverDragDay(room, day.ymd, e.clientY);
                }
              }}
              className={`flex-1 ${dayColumnMinWidthClass} relative group/cell select-none transition-colors ${
                isCursorHoveredCell
                  ? "ring-2 ring-inset ring-emerald-600 bg-emerald-100/90 shadow-sm z-20 rounded-md border-r border-emerald-400"
                  : isDraftCell
                    ? draftBorderClasses
                    : isDndCell
                      ? dndBorderClasses
                      : `border-r ${
                          dragOverCellKey === room.id
                            ? "border-slate-300/80 bg-slate-50/50"
                            : "border-slate-100"
                        } ${
                          isHardVetoRoom
                            ? "cursor-not-allowed bg-slate-50/50"
                            : day.isToday
                              ? "bg-sky-50/30"
                              : isPastDay
                                ? "bg-slate-100/40 cursor-default"
                                : ""
                        }`
              } ${!readOnly && !isCellOccupied && !isHardVetoRoom && !isPastDay ? "cursor-pointer hover:bg-slate-100/50" : ""}`}
            >
              {/* Active cursor hovered cell badge during drag and drop */}
              {isCursorHoveredCell && !isDndConflict && (
                <div className="absolute inset-x-1 top-1 flex items-center justify-center pointer-events-none z-20">
                  <span className="px-1.5 py-0.5 rounded text-xs font-black bg-emerald-600 text-white shadow-xs border border-emerald-500 whitespace-nowrap">
                    ↓ {day.dateNum}
                  </span>
                </div>
              )}

              {/* DND drop target date badge */}
              {isDndCell && !isCursorHoveredCell && (
                <div className="absolute inset-x-1 top-1 flex items-center justify-center pointer-events-none z-10">
                  <span
                    className={`px-1.5 py-0.5 rounded text-xs font-black shadow-2xs border whitespace-nowrap ${
                      isDndConflict
                        ? "bg-rose-50 text-rose-900 border-rose-300"
                        : "bg-emerald-50 text-emerald-900 border-emerald-300"
                    }`}
                  >
                    {isDndTypeMismatch
                      ? "⚠️ Khác hạng phòng"
                      : isDndConflict
                        ? "⚠️ Trùng lịch"
                        : day.dateNum}
                  </span>
                </div>
              )}

              {!readOnly && !isCellOccupied && !isDraftCell && !isDndCell && !isDraggingRange && !isHardVetoRoom && !isPastDay && (
                <div
                  className="absolute inset-1 hidden group-hover/cell:flex items-center justify-center rounded border border-dashed border-slate-300 bg-white/95 text-slate-700 text-xs font-semibold shadow-2xs transition z-10 pointer-events-none"
                  title={`Click hoặc kéo để giữ phòng P.${room.roomNumber} từ ${day.dateNum}`}
                >
                  <span className="flex items-center gap-0.5 whitespace-nowrap">
                    <span className="text-sm leading-none text-slate-500">+</span>
                    <span className="text-xs uppercase font-bold tracking-tight">Giữ phòng</span>
                  </span>
                </div>
              )}
            </div>
          );
        })}

        {/* Draft Booking Overlay on Secondary / Group Member Rooms */}
        {!readOnly &&
          draftSelection &&
          !isHardVetoRoom &&
          draftSelection.roomId !== room.id &&
          draftSelection.rooms.some((r) => r.id === room.id) &&
          (() => {
            if (
              draftSelection.endDay <= daysList[0].ymd ||
              draftSelection.startDay > daysList[daysList.length - 1].ymd
            ) {
              return null;
            }

            const isSpilloverFromPast = draftSelection.startDay < daysList[0].ymd;
            const isSpilloverToNext = draftSelection.endDay > daysList[daysList.length - 1].ymd;

            const startIndex = isSpilloverFromPast
              ? 0
              : daysList.findIndex((d) => d.ymd >= draftSelection.startDay);
            const endIndex = isSpilloverToNext
              ? -1
              : daysList.findIndex((d) => d.ymd >= draftSelection.endDay);

            const leftPct =
              startIndex === -1 || isSpilloverFromPast ? 0 : (startIndex / daysList.length) * 100;
            const rawWidthPct =
              endIndex === -1 || isSpilloverToNext
                ? ((daysList.length - Math.max(0, startIndex)) / daysList.length) * 100
                : Math.max(
                    (1 / daysList.length) * 100,
                    (Math.max(1, endIndex - Math.max(0, startIndex)) /
                      daysList.length) *
                      100,
                  );
            const widthPct = Math.min(rawWidthPct, Math.max(0, 100 - leftPct));

            const groupRoomIndex = draftSelection.rooms.findIndex((r) => r.id === room.id);
            const isFirstInGroup = groupRoomIndex === 0;
            const isLastInGroup = groupRoomIndex === draftSelection.rooms.length - 1;

            return (
              <div
                key="draft-group-member-bar"
                data-draft-interactive="true"
                style={{
                  left: `calc(${leftPct}% + 4px)`,
                  width: `calc(${widthPct}% - 8px)`,
                  top: isFirstInGroup ? "3px" : "0px",
                  bottom: isLastInGroup ? "3px" : "-1px",
                }}
                className={`absolute z-10 flex items-center justify-between px-2 bg-purple-50/80 text-purple-900 font-bold text-xs select-none backdrop-blur-[1px] ${
                  isFirstInGroup
                    ? "rounded-t-md rounded-b-none border-t-2 border-l-2 border-r-2 border-purple-600 border-b border-purple-200/80"
                    : isLastInGroup
                      ? "rounded-b-md rounded-t-none border-b-2 border-l-2 border-r-2 border-purple-600 border-t-0"
                      : "rounded-none border-l-2 border-r-2 border-purple-600 border-b border-purple-200/80 border-t-0"
                }`}
              >
                <span className="truncate whitespace-nowrap inline-flex items-center font-semibold text-purple-950 text-xs">
                  <span>P.{room.roomNumber}</span>
                </span>

                {/* Right Edge Handle to Adjust Days on Member Rooms */}
                {!readOnly && !isDraggingRange && onStartDraftAdjust && (
                  <div
                    role="button"
                    aria-label="Kéo mép phải để điều chỉnh ngày"
                    title="Ấn giữ & kéo để điều chỉnh ngày lưu trú"
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onStartDraftAdjust("days", e);
                    }}
                    className="absolute right-0 top-0 bottom-0 w-3.5 hover:w-4.5 cursor-col-resize z-20 pointer-events-auto flex items-center justify-end pr-0.5 hover:bg-purple-600/20 active:bg-purple-600/30 transition touch-none group/rhandle shadow-xs"
                  >
                    <div className="w-1 h-3.5 rounded-full bg-purple-500/70 group-hover/rhandle:bg-purple-700 transition shadow-xs" />
                  </div>
                )}

                {/* Bottom Edge Handle to Add/Remove Rooms on the Last Room in Group */}
                {!readOnly && isLastInGroup && !isDraggingRange && onStartDraftAdjust && (
                  <div
                    role="button"
                    aria-label="Kéo mép dưới để thêm hoặc bớt phòng"
                    title="Ấn giữ & kéo để thêm hoặc bớt phòng vào đoàn"
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onStartDraftAdjust("rooms", e);
                    }}
                    className="absolute -bottom-1 left-0 right-0 h-3.5 hover:h-4.5 cursor-row-resize z-30 pointer-events-auto flex items-center justify-center hover:bg-purple-600/30 active:bg-purple-600/50 transition touch-none group/bhandle"
                  >
                    <div className="h-1 w-10 rounded-full bg-purple-600/80 group-hover/bhandle:bg-purple-900 transition shadow-xs" />
                  </div>
                )}

                {/* Bottom-Right Corner Handle to Adjust Both Days & Rooms */}
                {!readOnly && isLastInGroup && !isDraggingRange && onStartDraftAdjust && (
                  <div
                    role="button"
                    aria-label="Kéo góc để điều chỉnh cả ngày và phòng"
                    title="Ấn giữ & kéo để điều chỉnh cả ngày & số phòng"
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onStartDraftAdjust("both", e);
                    }}
                    className="absolute -bottom-1 -right-1 size-5 cursor-nwse-resize z-40 pointer-events-auto flex items-center justify-center rounded bg-purple-700 hover:bg-purple-800 active:bg-purple-900 text-white shadow-md border border-white/80 transition touch-none"
                  >
                    <svg viewBox="0 0 10 10" className="size-2.5 text-white/90" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                      <line x1="8" y1="2" x2="2" y2="8" />
                      <line x1="8" y1="5" x2="5" y2="8" />
                    </svg>
                  </div>
                )}
              </div>
            );
          })()}

        {/* Active Draft Booking Range Control Bar (on Primary Anchor Room) */}
        {!readOnly && draftSelection && draftSelection.roomId === room.id && (() => {
          if (
            draftSelection.endDay <= daysList[0].ymd ||
            draftSelection.startDay > daysList[daysList.length - 1].ymd
          ) {
            return null;
          }

          const isSpilloverFromPast = draftSelection.startDay < daysList[0].ymd;
          const isSpilloverToNext = draftSelection.endDay > daysList[daysList.length - 1].ymd;

          const startIndex = isSpilloverFromPast
            ? 0
            : daysList.findIndex((d) => d.ymd >= draftSelection.startDay);
          const endIndex = isSpilloverToNext
            ? -1
            : daysList.findIndex((d) => d.ymd >= draftSelection.endDay);

          const leftPct =
            startIndex === -1 || isSpilloverFromPast ? 0 : (startIndex / daysList.length) * 100;
          const rawWidthPct =
            endIndex === -1 || isSpilloverToNext
              ? ((daysList.length - Math.max(0, startIndex)) / daysList.length) * 100
              : Math.max(
                  (1 / daysList.length) * 100,
                  (Math.max(1, endIndex - Math.max(0, startIndex)) /
                    daysList.length) *
                    100,
                );
          const widthPct = Math.min(rawWidthPct, Math.max(0, 100 - leftPct));

          const isGroup = draftSelection.rooms.length > 1;
          const groupRoomIndex = draftSelection.rooms.findIndex((r) => r.id === room.id);
          const isFirstInGroup = !isGroup || groupRoomIndex === 0;
          const isLastInGroup = !isGroup || groupRoomIndex === draftSelection.rooms.length - 1;

          return (
            <div
              key="draft-booking-bar"
              data-draft-interactive="true"
              style={{
                left: `calc(${leftPct}% + 4px)`,
                width: `calc(${widthPct}% - 8px)`,
                top: !isGroup ? "5px" : isFirstInGroup ? "4px" : "0px",
                bottom: !isGroup ? "5px" : isLastInGroup ? "4px" : "-1px",
              }}
              className={`absolute z-20 flex items-center justify-between px-2 select-none animate-in fade-in zoom-in-95 duration-150 ${
                isDraggingRange
                  ? "bg-emerald-600/20 border-2 border-emerald-500 text-emerald-950 backdrop-blur-[1px] shadow-xs pointer-events-none"
                  : "bg-gradient-to-r from-purple-700 via-indigo-700 to-purple-800 text-white pointer-events-auto shadow-md"
              } ${
                !isGroup
                  ? "rounded-md"
                  : isFirstInGroup
                    ? "rounded-t-md rounded-b-none border-t-2 border-l-2 border-r-2"
                    : isLastInGroup
                      ? "rounded-b-md rounded-t-none border-b-2 border-l-2 border-r-2"
                      : "rounded-none border-l-2 border-r-2"
              }`}
            >
              {/* Left label / nights & group summary */}
              <div className="flex items-center gap-1 min-w-0 overflow-hidden">
                {!readOnly && !isDraggingRange && onStartDraftAdjust && (
                  <div
                    role="button"
                    aria-label="Ấn giữ để di chuyển vùng đặt phòng"
                    title="Ấn giữ & kéo để di chuyển vùng đặt"
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onStartDraftAdjust("move", e);
                    }}
                    className="p-1 -ml-1 rounded hover:bg-white/20 active:bg-white/30 cursor-grab active:cursor-grabbing text-white/70 hover:text-white transition flex items-center justify-center shrink-0 touch-none"
                  >
                    <svg viewBox="0 0 6 10" className="w-1.5 h-3" fill="currentColor">
                      <circle cx="1.5" cy="2" r="1"/>
                      <circle cx="4.5" cy="2" r="1"/>
                      <circle cx="1.5" cy="5" r="1"/>
                      <circle cx="4.5" cy="5" r="1"/>
                      <circle cx="1.5" cy="8" r="1"/>
                      <circle cx="4.5" cy="8" r="1"/>
                    </svg>
                  </div>
                )}
                <span className={`text-xs font-black truncate whitespace-nowrap ${isDraggingRange ? "text-emerald-950" : "text-white"} ${draftSelection.nights <= 1 ? "hidden sm:inline" : ""}`}>
                  {isGroup ? `Đoàn: ${draftSelection.rooms.length} phòng` : isDraggingRange ? "Đang chọn vùng" : "Đặt trước"}: {draftSelection.nights} đêm
                </span>
              </div>

              {/* Quick Stepper, Guest Count & Confirm buttons (chỉ hiện khi đã chọn xong khoảng ngày) */}
              {!isDraggingRange && (
                <div className="flex items-center gap-1 shrink-0 pr-3.5 z-20">
                  {draftSelection.nights > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAdjustDraftDays(-1);
                        }}
                        disabled={draftSelection.nights <= 1}
                        className="size-5 rounded flex items-center justify-center bg-white/20 hover:bg-white/30 text-white font-bold text-xs disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                        title="Giảm 1 đêm"
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAdjustDraftDays(1);
                        }}
                        className="size-5 rounded flex items-center justify-center bg-white/20 hover:bg-white/30 text-white font-bold text-xs cursor-pointer"
                        title="Kéo dài thêm 1 đêm"
                      >
                        +
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onConfirmDraft(draftSelection);
                    }}
                    className={`ml-1 px-2.5 py-0.5 rounded-md text-white text-xs font-black shadow-xs flex items-center gap-1 cursor-pointer whitespace-nowrap transition ${
                      isProcessing
                        ? "bg-amber-600 hover:bg-amber-700"
                        : "bg-emerald-500 hover:bg-emerald-600"
                    }`}
                    title={
                      isProcessing
                        ? "Cần xác nhận dọn phòng trước khi đặt"
                        : isGroup
                          ? "Xác nhận đặt trước cho cả đoàn (1 người đại diện)"
                          : "Xác nhận tạo đặt trước"
                    }
                  >
                    <VsIcon name={isProcessing ? "cleaning_services" : "check"} className="text-xs" />
                    <span>{isProcessing ? "Dọn phòng & Đặt" : isGroup ? `Đặt ${draftSelection.rooms.length} phòng` : "Đặt ngay"}</span>
                  </button>

                  {onBlockDraft && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onBlockDraft(draftSelection);
                      }}
                      className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-950 text-white text-xs font-bold shadow-xs flex items-center gap-1 cursor-pointer whitespace-nowrap transition"
                      title="Khóa phòng trong khoảng ngày đã chọn và chặn đặt trực tuyến"
                    >
                      <VsIcon name="lock" className="text-xs" />
                      <span>{isGroup ? `Khóa ${draftSelection.rooms.length} phòng` : "Khóa lịch"}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Right Edge Handle to Adjust Days on Primary Bar */}
              {!readOnly && !isDraggingRange && onStartDraftAdjust && (
                <div
                  role="button"
                  aria-label="Kéo mép phải để điều chỉnh ngày"
                  title="Ấn giữ & kéo để điều chỉnh ngày lưu trú"
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onStartDraftAdjust("days", e);
                  }}
                  className="absolute right-0 top-0 bottom-0 w-3.5 hover:w-4.5 cursor-col-resize z-30 flex items-center justify-end pr-0.5 hover:bg-white/20 active:bg-white/30 transition rounded-r-md touch-none group/rhandle shadow-xs"
                >
                  <div className="w-1 h-3.5 rounded-full bg-white/80 group-hover/rhandle:bg-white transition shadow-xs" />
                </div>
              )}

              {/* Bottom Edge Handle for Single Room (or if Anchor is last room in group) */}
              {!readOnly && isLastInGroup && !isDraggingRange && onStartDraftAdjust && (
                <div
                  role="button"
                  aria-label="Kéo mép dưới để thêm hoặc bớt phòng"
                  title="Ấn giữ & kéo để thêm hoặc bớt phòng"
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onStartDraftAdjust("rooms", e);
                  }}
                  className="absolute -bottom-1 left-0 right-0 h-3.5 hover:h-4.5 cursor-row-resize z-30 flex items-center justify-center hover:bg-white/20 active:bg-white/30 transition touch-none group/bhandle"
                >
                  <div className="h-1 w-10 rounded-full bg-white/80 group-hover/bhandle:bg-white transition shadow-xs" />
                </div>
              )}

              {/* Bottom-Right Corner Handle for Single Room (or if Anchor is last room) */}
              {!readOnly && isLastInGroup && !isDraggingRange && onStartDraftAdjust && (
                <div
                  role="button"
                  aria-label="Kéo góc để điều chỉnh cả ngày và phòng"
                  title="Ấn giữ & kéo để điều chỉnh cả ngày & phòng"
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onStartDraftAdjust("both", e);
                  }}
                  className="absolute -bottom-1 -right-1 size-5 cursor-nwse-resize z-40 flex items-center justify-center rounded bg-purple-800 hover:bg-purple-900 active:bg-indigo-950 text-white shadow-md border border-white/80 transition touch-none"
                >
                  <svg viewBox="0 0 10 10" className="size-2.5 text-white/90" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <line x1="8" y1="2" x2="2" y2="8" />
                    <line x1="8" y1="5" x2="5" y2="8" />
                  </svg>
                </div>
              )}

              {/* Floating Tooltip Header above the bar for clear date readability */}
              <div className={`absolute ${!isGroup || isFirstInGroup ? "-top-8" : "-bottom-8"} left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 bg-slate-900/95 text-white pl-2.5 pr-1.5 py-1 rounded-full text-xs font-bold shadow-xl border border-slate-700 whitespace-nowrap pointer-events-auto max-w-sm sm:max-w-md`}>
                <span className="text-amber-300 shrink-0">
                  {isGroup
                    ? draftSelection.rooms.length <= 3
                      ? `Đoàn ${draftSelection.rooms.length} phòng (${draftSelection.rooms.map((r) => `P.${r.roomNumber}`).join(", ")})`
                      : `Đoàn ${draftSelection.rooms.length} phòng`
                    : `P.${room.roomNumber}`}
                </span>
                <span className="text-slate-400">•</span>
                <span className="shrink-0">
                  {formatDateNum(draftSelection.startDay)} ➔ {formatDateNum(draftSelection.endDay)}
                </span>
                <span className="text-purple-300 shrink-0">({draftSelection.nights} đêm)</span>
                {isProcessing && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-amber-950 font-black text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                    <VsIcon name="cleaning_services" className="text-xs" />
                    Cần dọn phòng
                  </span>
                )}
                {!isDraggingRange && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCancelDraft();
                    }}
                    className="ml-1 size-5 rounded-full bg-rose-500 hover:bg-rose-600 active:bg-rose-700 text-white text-xs font-black flex items-center justify-center cursor-pointer shadow-xs transition hover:scale-110 active:scale-95 shrink-0"
                    title="Hủy vùng chọn"
                    aria-label="Hủy vùng chọn"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Active Block Resize Ghost Overlay */}
        {!readOnly &&
          activeBlockResize &&
          activeBlockResize.block.roomId === room.id &&
          (() => {
            if (
              activeBlockResize.currentGhostEndDay <= daysList[0].ymd ||
              activeBlockResize.currentGhostStartDay > daysList[daysList.length - 1].ymd
            ) {
              return null;
            }

            const isSpilloverFromPast = activeBlockResize.currentGhostStartDay < daysList[0].ymd;
            const isSpilloverToNext = activeBlockResize.currentGhostEndDay > daysList[daysList.length - 1].ymd;

            const ghostStartIndex = isSpilloverFromPast
              ? 0
              : daysList.findIndex(
                  (d) => d.ymd >= activeBlockResize.currentGhostStartDay,
                );
            const ghostEndIndex = isSpilloverToNext
              ? -1
              : daysList.findIndex(
                  (d) => d.ymd >= activeBlockResize.currentGhostEndDay,
                );

            const ghostLeftPct =
              ghostStartIndex === -1 || isSpilloverFromPast
                ? 0
                : (ghostStartIndex / daysList.length) * 100;
            const rawGhostWidthPct =
              ghostEndIndex === -1 || isSpilloverToNext
                ? ((daysList.length - Math.max(0, ghostStartIndex)) / daysList.length) * 100
                : Math.max(
                    (1 / daysList.length) * 100,
                    (Math.max(1, ghostEndIndex - Math.max(0, ghostStartIndex)) /
                      daysList.length) *
                      100,
                  );
            const ghostWidthPct = Math.min(rawGhostWidthPct, Math.max(0, 100 - ghostLeftPct));

            const isGhostOverdue = activeBlockResize.block.status === "OVERDUE";
            const isGhostStay = activeBlockResize.block.kind === "STAY";

            return (
              <div
                key="ghost-resize-preview"
                style={{
                  left: `calc(${ghostLeftPct}% + 4px)`,
                  width: `calc(${ghostWidthPct}% - 8px)`,
                  top: "3px",
                  bottom: "3px",
                }}
                className={`absolute z-30 flex items-center justify-between px-2.5 rounded-md border-2 border-dashed shadow-md select-none pointer-events-none transition-all ${
                  isGhostOverdue
                    ? "border-rose-400 bg-rose-600 text-white ring-2 ring-rose-400/40"
                    : isGhostStay
                      ? "border-sky-400 bg-sky-600 text-white ring-2 ring-sky-400/40"
                      : "border-purple-300 bg-gradient-to-r from-purple-700 via-indigo-700 to-purple-800 text-white ring-2 ring-purple-400/40"
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-bold text-xs whitespace-nowrap bg-white/95 text-slate-900 px-1.5 py-0.5 rounded shadow-2xs">
                    {activeBlockResize.diffNights > 0
                      ? `+${activeBlockResize.diffNights} đêm`
                      : activeBlockResize.diffNights < 0
                        ? `${activeBlockResize.diffNights} đêm`
                        : `${activeBlockResize.nights} đêm`}
                  </span>
                  <span className="text-xs font-bold whitespace-nowrap text-white hidden sm:inline drop-shadow">
                    {activeBlockResize.direction === "end"
                      ? `Đến ${activeBlockResize.currentGhostEndDay}`
                      : `Từ ${activeBlockResize.currentGhostStartDay}`}
                  </span>
                </div>
                {activeBlockResize.conflictWarning && (
                  <span className="text-xs font-bold text-rose-800 bg-white/95 px-1.5 py-0.5 rounded shadow-2xs whitespace-nowrap truncate max-w-[200px]">
                    ⚠️ {activeBlockResize.conflictWarning}
                  </span>
                )}
              </div>
            );
          })()}

        {/* Booking Bars Overlay */}
        {roomBlocks.map((b) => {
          // If a block is overdue and guest hasn't checked out yet, its effective physical presence
          // stretches to today so it's not hidden if scheduled checkout was in the past
          const effectiveEndDate =
            b.status === "OVERDUE" && b.endDate <= todayYmd
              ? addDaysYmd(todayYmd, 1)
              : b.endDate;

          if (
            effectiveEndDate <= daysList[0].ymd ||
            b.startDate > daysList[daysList.length - 1].ymd
          ) {
            return null;
          }

          const isSpilloverFromPast = b.startDate < daysList[0].ymd;
          const isSpilloverToNext = effectiveEndDate > daysList[daysList.length - 1].ymd;

          const startIndex = isSpilloverFromPast
            ? 0
            : daysList.findIndex((d) => d.ymd >= b.startDate);

          const endIndex = isSpilloverToNext
            ? -1
            : daysList.findIndex((d) => d.ymd >= effectiveEndDate);

          const leftPct =
            startIndex === -1 || isSpilloverFromPast
              ? 0
              : (startIndex / daysList.length) * 100;

          // Clamped strictly to visible week so multi-week stays never spill out of the grid
          const rawWidthPct =
            endIndex === -1 || isSpilloverToNext
              ? ((daysList.length - Math.max(0, startIndex)) / daysList.length) * 100
              : Math.max(
                  (1 / daysList.length) * 100,
                  (Math.max(1, endIndex - Math.max(0, startIndex)) /
                    daysList.length) *
                    100,
                );

          const widthPct = Math.min(rawWidthPct, Math.max(0, 100 - leftPct));

          const channelKey = (b.channel || b.source || "trực tiếp").toLowerCase().trim();
          const isDirect =
            b.bookingChannel !== "VIETSAGE_BOOKING" &&
            (channelKey === "trực tiếp" ||
              channelKey === "direct" ||
              channelKey === "direct booking");
          const channelBadge = getChannelBadge(b.bookingChannel || b.channel || b.source);

          const isRoomBlock = b.kind === "ROOM_BLOCK";
          const isOverdue = !isRoomBlock && b.status === "OVERDUE";
          const isStay = b.kind === "STAY";
          const canResizeRight =
            !isRoomBlock && (isStay || isOverdue || b.kind === "RESERVATION");
          const canResizeLeft =
            !isRoomBlock && b.kind === "RESERVATION" && b.startDate >= todayYmd;

          const roomBlockLabel = "Khóa phòng";
          const roomBlockReason = (b.reason || b.notes || "").trim();

          // Màu thanh theo trạng thái: Đã khóa (hatched slate), Đang ở (xanh dương / sky), Đặt trước (tím), Quá hạn (đỏ)
          const barBg = isRoomBlock
            ? "bg-slate-200 hover:bg-slate-300 border-slate-500 text-slate-900"
            : isOverdue
              ? "bg-rose-600 hover:bg-rose-700 border-rose-800 text-white"
              : isStay
                ? "bg-sky-600 hover:bg-sky-700 border-sky-800 text-white"
                : "bg-purple-600 hover:bg-purple-700 border-purple-800 text-white";

          const isBeingResized = Boolean(activeBlockResize && activeBlockResize.block.id === b.id);

          const isMatchedBySearch = Boolean(
            searchQuery &&
            searchQuery.trim().length > 0 &&
            matchesBlockQuery(b, searchQuery)
          );

          return (
            <div
              key={b.id}
              role="button"
              tabIndex={0}
              data-block-id={b.id}
              data-block-kind={b.kind}
              data-block-room-id={b.roomId}
              data-block-status={b.status}
              data-is-overdue={isOverdue ? "true" : undefined}
              draggable={!isRoomBlock && !readOnly && b.movable && !isBeingResized}
              onDragStart={(e) => {
                if (isRoomBlock || readOnly) {
                  e.preventDefault();
                  return;
                }
                handleDragStart(e, b);
              }}
              onDragEnd={() => {
                handleDragEnd?.();
              }}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedBlock(b);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedBlock(b);
                }
              }}
              style={{
                left: `calc(${leftPct}% + 4px)`,
                width: `calc(${widthPct}% - 8px)`,
                top: compactMode ? "2px" : "3px",
                bottom: compactMode ? "2px" : "3px",
                ...(isRoomBlock
                  ? {
                      backgroundImage:
                        "repeating-linear-gradient(-45deg, transparent, transparent 6px, rgba(71, 85, 105, 0.16) 6px, rgba(71, 85, 105, 0.16) 12px)",
                    }
                  : {}),
              }}
              className={`group/block absolute z-10 flex items-center gap-1.5 px-2 rounded-md border shadow-xs transition-all text-xs font-bold overflow-hidden select-none ${barBg} ${
                isMatchedBySearch
                  ? "ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-900 shadow-lg animate-pulse"
                  : isSearchActive
                    ? "ring-2 ring-emerald-400 ring-offset-1 shadow-md"
                    : ""
              } ${
                isBeingResized
                  ? "invisible pointer-events-none"
                  : isDraggingRange
                    ? "pointer-events-none"
                    : !isRoomBlock && !readOnly && b.movable
                      ? "cursor-pointer active:cursor-grabbing hover:ring-2 hover:ring-purple-300"
                      : "cursor-pointer hover:ring-2 hover:ring-slate-400"
              }`}
              title={
                isRoomBlock
                  ? `${roomBlockLabel} (${b.startDate} → ${b.endDate})${roomBlockReason ? ` • ${roomBlockReason}` : ""} • Bấm xem chi tiết`
                  : `${b.guestName}${b.reservationCode ? ` • Mã: #${b.reservationCode}` : ""}${b.guestCount && b.guestCount > 1 ? ` (${b.guestCount} khách)` : ""}${b.groupCode ? ` • Khách đoàn #${b.groupCode}` : ""}${!isDirect ? ` • ${channelBadge.label}` : ""}${
                      isSpilloverToNext ? " • Kéo dài sang tuần sau (bấm '>' để xem tiếp)" : ""
                    }${
                      isSpilloverFromPast ? " • Bắt đầu từ tuần trước (bấm '<' để xem)" : ""
                    } • Bấm xem chi tiết${!readOnly && b.movable ? " • Kéo thả để đổi phòng" : ""}${!readOnly && canResizeRight && !isSpilloverToNext ? " • Kéo mép phải để gia hạn lưu trú" : ""}`
              }
            >
              {/* Spillover from previous week indicator */}
              {isSpilloverFromPast && (
                <span
                  className={`${isRoomBlock ? "text-slate-600" : "text-amber-200"} text-xs shrink-0 font-bold select-none`}
                  title="Bắt đầu từ tuần trước (bấm '<' để xem)"
                >
                  ⬅
                </span>
              )}

              {/* Left Edge Resize Handle (Đổi ngày nhận phòng cho Đặt trước - chỉ khi bắt đầu trong tuần này) */}
              {!readOnly && canResizeLeft && !isSpilloverFromPast && onStartBlockResize && (
                <div
                  role="button"
                  aria-label="Kéo mép trái để điều chỉnh ngày nhận phòng"
                  title="Kéo mép trái để đổi ngày nhận phòng"
                  draggable={false}
                  onDragStart={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onStartBlockResize(b, "start", e);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                  className="absolute left-0 top-0 bottom-0 w-3 hover:w-3.5 cursor-col-resize z-20 group/lhandle flex items-center justify-start pl-0.5 hover:bg-black/30 transition rounded-l-md touch-none"
                >
                  <div className="w-1 h-3.5 rounded-full bg-white/70 group-hover/lhandle:bg-white transition-all shadow-xs" />
                </div>
              )}

              {isRoomBlock ? (
                <>
                  <VsIcon name="lock" className="text-sm shrink-0" />
                  <span className="truncate font-black whitespace-nowrap text-left flex-1 min-w-0">
                    {roomBlockLabel}
                    {roomBlockReason ? ` · ${roomBlockReason}` : ""}
                  </span>
                </>
              ) : (
                <>
                  {/* Chỉ hiển thị badge kênh nếu là đơn OTA (Booking.com, Agoda, Airbnb,...). Bỏ tag Trực tiếp to đùng */}
                  {!isDirect && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-xs font-black uppercase tracking-wider shrink-0 whitespace-nowrap ${channelBadge.bg} ${channelBadge.text}`}
                    >
                      {channelBadge.label}
                    </span>
                  )}
                  <span className="truncate font-black whitespace-nowrap text-left flex-1 min-w-0">
                    {cleanBlockGuestName(b.guestName)}
                  </span>
                </>
              )}

              {/* Spillover to next week indicator */}
              {isSpilloverToNext && (
                <span
                  className={`${isRoomBlock ? "text-slate-600" : "text-amber-200"} text-xs shrink-0 font-black ml-auto pl-1 select-none`}
                  title="Còn tiếp sang tuần sau (bấm '>' để xem tiếp)"
                >
                  ➔
                </span>
              )}

              {/* Right Edge Resize Handle (Gia hạn lưu trú hoặc đổi ngày trả phòng - chỉ khi kết thúc trong tuần này) */}
              {!readOnly && canResizeRight && !isSpilloverToNext && onStartBlockResize && (
                <div
                  role="button"
                  aria-label="Kéo mép phải để gia hạn lưu trú hoặc điều chỉnh ngày trả phòng"
                  title={
                    isOverdue
                      ? "Kéo mép phải để gia hạn lưu trú cho khách quá hạn"
                      : isStay
                        ? "Kéo mép phải để gia hạn thời gian lưu trú"
                        : "Kéo mép phải để đổi ngày trả phòng"
                  }
                  draggable={false}
                  onDragStart={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onStartBlockResize(b, "end", e);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                  className="absolute right-0 top-0 bottom-0 w-3 hover:w-3.5 cursor-col-resize z-20 group/rhandle flex items-center justify-end pr-0.5 hover:bg-black/30 transition rounded-r-md touch-none"
                >
                  <div className="w-1 h-3.5 rounded-full bg-white/70 group-hover/rhandle:bg-white transition-all shadow-xs" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
});

interface CategoryRoomTableProps {
  cat: string;
  catRooms: RoomPlanRoom[];
  daysList: Array<{
    ymd: string;
    dayLabel: string;
    dateNum: string;
    isToday: boolean;
    isWeekend: boolean;
  }>;
  todayYmd?: string;
  readOnly?: boolean;
  blocksByRoomId: Map<string, RoomPlanBlock[]>;
  unassignedBlocks?: RoomPlanBlock[];
  occupiedRoomDaySet: Set<string>;
  dragOverCellKey: string | null;
  dragOverDayYmd?: string | null;
  handleDragOverCell: (e: React.DragEvent, cellKey: string, dayYmd?: string) => void;
  handleDragLeaveCell: (cellKey: string) => void;
  handleDropOnRoom: (e: React.DragEvent, room: RoomPlanRoom) => void;
  handleDragStart: (e: React.DragEvent, block: RoomPlanBlock) => void;
  setSelectedBlock: (block: RoomPlanBlock) => void;
  onOpenCheckIn?: (room: RoomPlanRoom, ymd: string) => void;
  onSelectRoom?: (room: RoomPlanRoom) => void;
  onToggleRoomBlocked?: (room: RoomPlanRoom) => Promise<void> | void;
  onProcessingRoomClick?: (room: RoomPlanRoom) => Promise<void> | void;
  isCollapsed: boolean;
  onToggleCollapse: (cat: string) => void;
  draftSelection: DraftBookingSelection | null;
  isDraggingRange: boolean;
  activeDragRange?: ActiveDragRange | null;
  draggedBlock?: DraggedReservationPayload | null;
  handleDragEnd?: () => void;
  onStartDragRange: (room: RoomPlanRoom, ymd: string, clientX?: number, clientY?: number) => void;
  onHoverDragDay: (room: RoomPlanRoom, ymd: string, clientY?: number) => void;
  onAdjustDraftDays: (delta: number) => void;
  onConfirmDraft: (draft: DraftBookingSelection) => void;
  onBlockDraft?: (draft: DraftBookingSelection) => void;
  onCancelDraft: () => void;
  activeBlockResize?: ActiveBlockResize | null;
  onStartBlockResize?: (block: RoomPlanBlock, direction: "start" | "end", e: React.MouseEvent) => void;
  onStartDraftAdjust?: (
    mode: "days" | "rooms" | "both" | "move",
    e: React.MouseEvent,
  ) => void;
  onFocusOverdueRoom?: (room: RoomPlanRoom) => void;
  isSearchActive?: boolean;
  searchQuery?: string;
  compactMode?: boolean;
}

const CategoryRoomTable = memo(function CategoryRoomTable({
  cat,
  catRooms,
  daysList,
  todayYmd = getTodayInVietnam(),
  readOnly = false,
  blocksByRoomId,
  unassignedBlocks = EMPTY_BLOCKS,
  isSearchActive = false,
  searchQuery = "",
  occupiedRoomDaySet,
  dragOverCellKey,
  dragOverDayYmd,
  handleDragOverCell,
  handleDragLeaveCell,
  handleDropOnRoom,
  handleDragStart,
  setSelectedBlock,
  onOpenCheckIn,
  onSelectRoom,
  onToggleRoomBlocked,
  onProcessingRoomClick,
  isCollapsed,
  onToggleCollapse,
  draftSelection,
  isDraggingRange,
  activeDragRange,
  draggedBlock,
  handleDragEnd,
  onStartDragRange,
  onHoverDragDay,
  onAdjustDraftDays,
  onConfirmDraft,
  onBlockDraft,
  onCancelDraft,
  activeBlockResize,
  onStartBlockResize,
  onStartDraftAdjust,
  onFocusOverdueRoom,
  compactMode = false,
}: CategoryRoomTableProps) {
  const handleToggleCollapseClick = useCallback(() => {
    onToggleCollapse(cat);
  }, [onToggleCollapse, cat]);
  const dayColumnMinWidthClass = daysList.length >= 14 ? "min-w-[72px]" : "min-w-[100px]";
  // TanStack table instance for headless table model
  const columns = useMemo<ColumnDef<RoomPlanRoom>[]>(
    () => [
      {
        id: "roomInfo",
        header: "Phòng",
      },
      {
        id: "timeline",
        header: "Lịch phòng",
      },
    ],
    [],
  );

  const table = useReactTable({
    data: catRooms,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });

  const catRoomIds = useMemo(() => catRooms.map((r) => r.id), [catRooms]);

  const visibleUnassignedCount = useMemo(() => {
    if (daysList.length === 0 || unassignedBlocks.length === 0) return 0;
    const firstDay = daysList[0].ymd;
    const lastDay = daysList[daysList.length - 1].ymd;
    return unassignedBlocks.filter(
      (b) => b.endDate > firstDay && b.startDate <= lastDay,
    ).length;
  }, [unassignedBlocks, daysList]);

  return (
    <div className="border-b-2 border-slate-200 w-full">
      {/* Category Header Row */}
      <div
        className={`flex bg-slate-100/95 border-b border-slate-200 font-bold text-xs sticky top-[64px] z-20 w-full items-stretch ${
          compactMode ? "min-h-[28px]" : "min-h-[34px]"
        }`}
      >
        <div
          className={`sticky left-0 z-30 w-56 min-w-[224px] max-w-[224px] shrink-0 bg-slate-100/95 px-2.5 flex items-center justify-between gap-1.5 border-r border-slate-200 ${
            compactMode ? "py-0.5" : "py-1.5"
          }`}
        >
          <button
            type="button"
            onClick={handleToggleCollapseClick}
            className="flex items-center gap-1 min-w-0 text-left hover:text-emerald-800 transition cursor-pointer group flex-1"
            title={
              isCollapsed
                ? `Hiện danh sách ${catRooms.length} phòng`
                : `Ẩn danh sách ${catRooms.length} phòng`
            }
          >
            <VsIcon
              name={isCollapsed ? "chevron_right" : "chevron_down"}
              className="text-xs text-slate-500 group-hover:text-emerald-700 shrink-0 transition-transform"
            />
            <span
              className="font-bold text-slate-900 group-hover:text-emerald-900 text-xs leading-snug break-words"
              title={cat}
            >
              {cat}
            </span>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            {visibleUnassignedCount > 0 && (
              <span
                className="rounded-full bg-rose-100 border border-rose-300 px-1.5 py-0.25 text-xs font-black text-rose-700 whitespace-nowrap"
                title={`${visibleUnassignedCount} đơn chưa gán phòng thuộc hạng ${cat}`}
              >
                +{visibleUnassignedCount}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-1 min-w-0 cursor-pointer" onClick={handleToggleCollapseClick}>
          {daysList.map((day) => {
            const assignedOccupiedCount = catRooms.reduce(
              (acc, room) => acc + (occupiedRoomDaySet.has(`${room.id}:${day.ymd}`) ? 1 : 0),
              0,
            );
            const unassignedOccupiedCount = unassignedBlocks.reduce(
              (acc, b) =>
                b.status !== "CANCELLED" && b.startDate <= day.ymd && b.endDate > day.ymd
                  ? acc + 1
                  : acc,
              0,
            );
            const occupiedCount = assignedOccupiedCount + unassignedOccupiedCount;
            const avail = Math.max(0, catRooms.length - occupiedCount);
            const isOverbooked = occupiedCount > catRooms.length;
            const isSoldOut = avail === 0 && catRooms.length > 0;
            const occPercent =
              catRooms.length > 0
                ? Math.min(100, Math.round((occupiedCount / catRooms.length) * 100))
                : 0;

            return (
              <div
                key={day.ymd}
                className={`flex-1 ${dayColumnMinWidthClass} border-r border-slate-200/60 px-1 py-1 text-center text-xs flex items-center justify-center ${
                  day.isToday ? "bg-sky-50/50" : ""
                }`}
                title={`Hạng ${cat} ngày ${day.dateNum}: ${assignedOccupiedCount} đã gán${unassignedOccupiedCount > 0 ? ` + ${unassignedOccupiedCount} chưa gán` : ""}/${catRooms.length} phòng (${occPercent}%), ${isOverbooked ? `vượt công suất ${occupiedCount - catRooms.length} phòng` : `còn ${avail} phòng trống`}`}
              >
                <span
                  className={`inline-block px-1.5 py-0.25 rounded text-xs font-black whitespace-nowrap ${
                    isSoldOut || isOverbooked
                      ? "bg-rose-100 text-rose-800"
                      : avail < 2
                        ? "bg-amber-100 text-amber-900"
                        : "text-slate-700"
                  }`}
                >
                  {isOverbooked ? `Vượt ${occupiedCount - catRooms.length}` : `${avail} trống`}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Rows managed by @dnd-kit SortableContext and @tanstack/react-table */}
      {!isCollapsed && (
        <SortableContext
          items={catRoomIds}
          strategy={verticalListSortingStrategy}
        >
          {table.getRowModel().rows.map((row) => (
            <DraggableRoomRow
              key={row.original.id}
              room={row.original}
              daysList={daysList}
              todayYmd={todayYmd}
              readOnly={readOnly}
              roomBlocks={blocksByRoomId.get(row.original.id) || EMPTY_BLOCKS}
              isSearchActive={isSearchActive}
              searchQuery={searchQuery}
              occupiedRoomDaySet={occupiedRoomDaySet}
              dragOverCellKey={dragOverCellKey}
              dragOverDayYmd={dragOverDayYmd}
              handleDragOverCell={handleDragOverCell}
              handleDragLeaveCell={handleDragLeaveCell}
              handleDropOnRoom={handleDropOnRoom}
              handleDragStart={handleDragStart}
              handleDragEnd={handleDragEnd}
              setSelectedBlock={setSelectedBlock}
              onOpenCheckIn={onOpenCheckIn}
              onSelectRoom={onSelectRoom}
              onToggleRoomBlocked={onToggleRoomBlocked}
              onProcessingRoomClick={onProcessingRoomClick}
              onFocusOverdueRoom={onFocusOverdueRoom}
              draftSelection={draftSelection}
              isDraggingRange={isDraggingRange}
              activeDragRange={activeDragRange}
              draggedBlock={draggedBlock}
              onStartDragRange={onStartDragRange}
              onHoverDragDay={onHoverDragDay}
              onAdjustDraftDays={onAdjustDraftDays}
              onConfirmDraft={onConfirmDraft}
              onBlockDraft={onBlockDraft}
              onCancelDraft={onCancelDraft}
              activeBlockResize={activeBlockResize}
              onStartBlockResize={onStartBlockResize}
              onStartDraftAdjust={onStartDraftAdjust}
              compactMode={compactMode}
            />
          ))}
        </SortableContext>
      )}

      {/* Unassigned Reservations Row thuộc đúng hạng phòng này */}
      {!isCollapsed && unassignedBlocks.length > 0 && (
        <UnassignedReservationsRow
          blocks={unassignedBlocks}
          daysList={daysList}
          readOnly={readOnly}
          isSearchActive={isSearchActive}
          searchQuery={searchQuery}
          onDragStartBlock={handleDragStart}
          onDragEndBlock={handleDragEnd}
          onSelectBlock={setSelectedBlock}
        />
      )}
    </div>
  );
});

interface BookingDetailPanelProps {
  titleId: string;
  hotelId: string;
  block: RoomPlanBlock;
  onClose: () => void;
  onCheckOut?: () => void;
  canCheckOut?: boolean;
}

const BookingDetailPanel = memo(function BookingDetailPanel({
  titleId,
  hotelId,
  block,
  onClose,
  onCheckOut,
  canCheckOut = false,
}: BookingDetailPanelProps) {
  const stayId = block.guestStayId || "";
  const resId = block.reservationId || (block.kind === "RESERVATION" ? block.id.replace(/^res-/, "") : "");
  const isStay = Boolean(stayId);

  const stayFolioQuery = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.stayFolio.options(stayId),
    enabled: Boolean(hotelId && stayId),
    staleTime: 10_000,
  });

  const resConfirmationQuery = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.reservationConfirmation.options(resId),
    enabled: Boolean(hotelId && resId && !stayId),
    staleTime: 10_000,
  });

  const isLoading = isStay ? stayFolioQuery.isLoading : resConfirmationQuery.isLoading;
  const isError = isStay ? stayFolioQuery.isError : resConfirmationQuery.isError;
  const refetch = isStay ? stayFolioQuery.refetch : resConfirmationQuery.refetch;

  let totalAmount: number | null = null;
  let paidAmount: number | null = null;
  let balanceAmount: number | null = null;
  let hasFinancialData = false;

  if (isStay && stayFolioQuery.data) {
    const summary = stayFolioQuery.data.summary;
    const folio = stayFolioQuery.data.folio;
    totalAmount = readFinancialAmount(summary?.total ?? folio?.total);
    hasFinancialData = totalAmount !== null;
  } else if (!isStay && resConfirmationQuery.data?.pricing) {
    const pricing = resConfirmationQuery.data.pricing;
    totalAmount = readFinancialAmount(pricing.totalAmount);
    paidAmount = readFinancialAmount(pricing.paidAmount);
    balanceAmount = readFinancialAmount(pricing.balanceAmount);
    hasFinancialData = totalAmount !== null;
  }

  const statusLabel =
    block.status === "OVERDUE"
      ? "Quá hạn"
      : block.kind === "STAY"
        ? "Đang ở"
        : "Đặt trước";

  const statusBadgeClass =
    block.status === "OVERDUE"
      ? "bg-rose-100 text-rose-800 border-rose-300"
      : block.kind === "STAY"
        ? "bg-sky-100 text-sky-900 border-sky-300"
        : "bg-purple-100 text-purple-900 border-purple-300";

  return (
    <div className="flex flex-col min-h-0 bg-white">
      {/* Panel Header */}
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 bg-slate-50/80 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h3 id={titleId} className="text-base font-black text-slate-900 truncate">
            Phòng {block.roomNumber}
          </h3>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-black border ${statusBadgeClass}`}>
            <span
              className={`size-1.5 rounded-full ${
                block.status === "OVERDUE"
                  ? "bg-rose-600"
                  : block.kind === "STAY"
                    ? "bg-sky-600"
                    : "bg-purple-600"
              }`}
            />
            {statusLabel}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="size-11 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
          title="Đóng chi tiết (Esc)"
          aria-label="Đóng chi tiết"
        >
          <VsIcon name="close" className="text-base" />
        </button>
      </div>

      {/* Panel Scrollable Body */}
      <div className="min-h-0 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start text-sm">
        {/* Room type & Group */}
        <div className="flex flex-wrap items-center gap-1.5 md:col-span-2 xl:col-span-3">
          <span className="font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
            {block.roomTypeName || "Hạng tiêu chuẩn"}
          </span>
          {block.groupCode && (
            <span className="font-bold text-purple-900 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded flex items-center gap-1">
              <VsIcon name="groups" className="text-xs text-purple-700" />
              <span>Đoàn #{block.groupCode}</span>
            </span>
          )}
        </div>

        {/* Guest Details */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
          <div className="flex justify-between items-start gap-2">
            <span className="text-slate-500 font-medium">Khách hàng:</span>
            <span className="font-black text-slate-900 text-right min-w-0 break-words">
              {cleanBlockGuestName(block.guestName) || "Chưa cập nhật tên"}
            </span>
          </div>
          {block.phone && (
            <div className="flex justify-between items-center gap-2">
              <span className="text-slate-500 font-medium">Số điện thoại:</span>
              <span className="font-bold text-slate-800">{block.phone}</span>
            </div>
          )}
          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Số khách:</span>
            <span className="font-bold text-slate-800">{block.guestCount || 1} người</span>
          </div>
          {block.reservationCode && (
            <div className="flex justify-between items-center gap-2">
              <span className="text-slate-500 font-medium">Mã đặt phòng:</span>
              <span className="font-mono font-bold text-slate-700">{block.reservationCode}</span>
            </div>
          )}
          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Kênh đặt:</span>
            {block.bookingChannel === "VIETSAGE_BOOKING" ? (
              <BookingSourceBadge bookingChannel={block.bookingChannel} />
            ) : (
              <span className="font-semibold text-slate-700 uppercase">{block.channel || block.source || "Trực tiếp"}</span>
            )}
          </div>
        </div>

        {/* Schedule & Nights */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-slate-500 font-medium">Nhận phòng:</span>
            <span className="font-bold text-slate-900">{block.startDate}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-slate-500 font-medium">Trả phòng:</span>
            <span className="font-bold text-slate-900">{block.endDate}</span>
          </div>
          <div className="flex justify-between items-center pt-1.5 border-t border-slate-200">
            <span className="text-slate-500 font-medium">Lưu trú:</span>
            <span className="font-black text-slate-900">{block.nights} đêm</span>
          </div>
        </div>

        {/* Financial & Folio breakdown */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
          <div className="font-bold text-slate-800 flex items-center justify-between pb-1 border-b border-slate-200">
            <span>Chi tiết tiền &amp; Công nợ</span>
            {isLoading && (
              <span className="text-slate-400 font-normal text-xs animate-pulse">Đang nạp...</span>
            )}
          </div>

          {isLoading ? (
            <div className="space-y-1.5 py-1">
              <div className="h-3.5 bg-slate-200 rounded w-full animate-pulse" />
              <div className="h-3.5 bg-slate-200 rounded w-2/3 animate-pulse" />
              <p className="text-xs text-slate-400 italic">Đang tải số liệu từ máy chủ...</p>
            </div>
          ) : isError ? (
            <div className="py-2 text-rose-700 space-y-1">
              <p className="font-semibold">Không thể tải thông tin thanh toán.</p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="text-xs font-bold text-rose-800 underline hover:text-rose-950 cursor-pointer"
              >
                Tải lại
              </button>
            </div>
          ) : hasFinancialData ? (
            <div className="space-y-1.5">
              <div className="flex justify-between text-slate-700">
                <span>Tổng tiền:</span>
                <span className="font-bold text-slate-900">{totalAmount === null ? "—" : formatVnd(totalAmount)}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>Đã thanh toán / Cọc:</span>
                <span className="font-bold text-emerald-700">{paidAmount === null ? "—" : formatVnd(paidAmount)}</span>
              </div>
              <div className="flex justify-between items-center pt-1.5 border-t border-slate-200">
                <span className="font-bold text-slate-800">Công nợ:</span>
                <span className={`font-black ${balanceAmount === null ? "text-slate-600" : balanceAmount > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                  {balanceAmount === null ? "—" : formatVnd(balanceAmount)}
                </span>
              </div>
              {balanceAmount === null || paidAmount === null ? (
                <p className="text-slate-600">Chưa có số liệu thanh toán.</p>
              ) : balanceAmount > 0 ? (
                <div className="rounded bg-rose-50 border border-rose-200 px-2 py-1 text-center font-bold text-rose-800 mt-1">
                  Chưa thanh toán: {formatVnd(balanceAmount)}
                </div>
              ) : (
                <div className="rounded bg-emerald-50 border border-emerald-200 px-2 py-1 text-center font-bold text-emerald-800 mt-1">
                  Đã quyết toán đủ
                </div>
              )}
            </div>
          ) : (
            <div className="text-slate-500 py-1 italic">
              Chưa có số liệu tiền ghi nhận.
            </div>
          )}
        </div>
      </div>

      {/* Panel Action Footer */}
      {canCheckOut && (
        <div className="border-t border-slate-200 p-3 bg-slate-50/80 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onCheckOut}
            className="w-full sm:w-auto min-h-11 px-5 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white font-bold text-base shadow-xs transition cursor-pointer"
          >
            <VsIcon name="logout" className="text-base" />
            <span>Trả phòng</span>
          </button>
        </div>
      )}
    </div>
  );
});

export function TapeChartView({
  hotelId,
  rooms: propRooms = [],
  arrivalsList = [],
  businessDate,
  onBusinessDateChange,
  initialStartDate,
  initialViewMode,
  deferUrlSync = false,
  readOnly,
  roleScope,
  canCheckInStay = true,
  canManageRooms = true,
  canCancelReservation = false,
  onOpenGroupCheckIn,
  onOpenCheckIn,
  onCheckInReservation,
  onOpenQuickReservation,
  onOpenBulkReservation,
  onBlockDraft: propOnBlockDraft,
  onCheckOutStay,
  onSelectRoom,
  onToggleRoomBlocked,
  onProcessingRoomClick,
  onRefresh,
  searchQuery: propSearchQuery,
  onSearchQueryChange,
  operationalViewMode,
  sharedToolbar = false,
  visibleRoomIds,
  onFilteredRoomCountChange,
  onOperationalViewModeChange,
  onOpenDailyMovements,
  movementsCounts,
  roomsHref,
}: TapeChartViewProps) {
  const isReadOnly = Boolean(
    readOnly ?? (roleScope === "tenant" || roleScope === "owner"),
  );
  const queryClient = useQueryClient();
  const drawerTitleId = useId();
  const todayYmd = useMemo(() => getTodayInVietnam(), []);
  const initialBaseDate = businessDate || todayYmd;

  const [startDate, setStartDate] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const urlDate = sp.get("startDate");
      if (urlDate && /^\d{4}-\d{2}-\d{2}$/.test(urlDate)) {
        return urlDate;
      }
    }
    if (initialStartDate && /^\d{4}-\d{2}-\d{2}$/.test(initialStartDate)) {
      return initialStartDate;
    }
    return initialBaseDate;
  });

  const [viewMode, setViewMode] = useState<TapeChartViewMode>(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const urlMode = sp.get("viewMode");
      const urlEndDate = sp.get("endDate");
      if (urlMode === "custom" && urlEndDate && /^\d{4}-\d{2}-\d{2}$/.test(urlEndDate)) {
        return "custom";
      }
      if (urlMode === "biweek" || urlMode === "week") {
        return urlMode;
      }
    }
    if (initialViewMode === "biweek" || initialViewMode === "week") {
      return initialViewMode;
    }
    return "week";
  });

  const [customEndDate, setCustomEndDate] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const urlEndDate = sp.get("endDate");
      if (urlEndDate && /^\d{4}-\d{2}-\d{2}$/.test(urlEndDate)) {
        return urlEndDate;
      }
    }
    return null;
  });

  const syncUrlParams = useCallback(
    (newDate: string, newMode: TapeChartViewMode, newEndDate?: string | null) => {
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      if (
        !url.pathname.endsWith("/room-plan") &&
        url.searchParams.get("view") !== "tape-chart" &&
        url.searchParams.get("tab") !== "room-plan"
      ) {
        url.searchParams.set("view", "tape-chart");
      }
      url.searchParams.set("startDate", newDate);
      if (newMode === "custom" && newEndDate) {
        url.searchParams.set("viewMode", "custom");
        url.searchParams.set("endDate", newEndDate);
      } else {
        url.searchParams.delete("endDate");
        if (newMode !== "week") {
          url.searchParams.set("viewMode", newMode);
        } else {
          url.searchParams.delete("viewMode");
        }
      }
      window.history.replaceState(null, "", url.toString());
    },
    [],
  );

  useEffect(() => {
    if (!deferUrlSync) syncUrlParams(startDate, viewMode, customEndDate);
  }, [startDate, viewMode, customEndDate, syncUrlParams, deferUrlSync]);

  // Synchronize timeline startDate when parent operational businessDate changes
  const previousBusinessDateRef = useRef(businessDate);
  useEffect(() => {
    const previousBusinessDate = previousBusinessDateRef.current;
    previousBusinessDateRef.current = businessDate;
    if (businessDate !== previousBusinessDate && businessDate && /^\d{4}-\d{2}-\d{2}$/.test(businessDate)) {
      setStartDate((prev) => (prev !== businessDate ? businessDate : prev));
    }
  }, [businessDate]);

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedFloor, setSelectedFloor] = useState<string>("all");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<
    "all" | "available_today" | "occupied_today" | "in_period" | "cleaning" | "overdue"
  >("all");
  const [internalSearchQuery, setInternalSearchQuery] = useState<string>("");
  const [showOnlyMatchedBlocks, setShowOnlyMatchedBlocks] = useState<boolean>(true);
  const searchQuery =
    propSearchQuery !== undefined ? propSearchQuery : internalSearchQuery;
  const setSearchQuery = useCallback(
    (updater: string | ((prev: string) => string)) => {
      const next =
        typeof updater === "function" ? updater(searchQuery) : updater;
      if (propSearchQuery === undefined) {
        setInternalSearchQuery(next);
      }
      onSearchQueryChange?.(next);
      if (!next.trim()) {
        setShowOnlyMatchedBlocks(true);
      }
    },
    [onSearchQueryChange, propSearchQuery, searchQuery],
  );

  const hasActiveFilters =
    selectedCategory !== "all" ||
    selectedFloor !== "all" ||
    selectedStatusFilter !== "all" ||
    searchQuery.trim().length > 0;

  const handleResetAllFilters = useCallback(() => {
    setSelectedCategory("all");
    setSelectedFloor("all");
    setSelectedStatusFilter("all");
    setSearchQuery("");
    setShowOnlyMatchedBlocks(true);
  }, [setSearchQuery]);

  // Selected Block & Modal/Sheet states
  const [selectedBlock, setSelectedBlock] = useState<RoomPlanBlock | null>(null);
  const handleCloseDetails = useCallback(() => setSelectedBlock(null), []);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const detailDialogRef = useRef<HTMLDivElement>(null);
  const showReservationDetails = Boolean(
    selectedBlock?.kind === "RESERVATION" && !isReadOnly,
  );
  const [workspaceHeight, setWorkspaceHeight] = useState<number>();

  useEffect(() => {
    if (!selectedBlock || showReservationDetails) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = detailDialogRef.current;
    panel?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const handleDetailKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSelectedBlock(null);
      } else if (event.key === "Tab" && panel) {
        const controls = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]'));
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener("keydown", handleDetailKey);
    return () => {
      window.removeEventListener("keydown", handleDetailKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [selectedBlock?.id, showReservationDetails]);

  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const updateHeight = () => {
      const bottomInset = window.innerWidth < 768 ? 96 : 16;
      const top = Math.max(0, workspace.getBoundingClientRect().top);
      setWorkspaceHeight(Math.max(240, window.innerHeight - top - bottomInset));
    };
    let resizeFrame: number | undefined;
    const scheduleHeightUpdate = () => {
      if (resizeFrame !== undefined) return;
      resizeFrame = window.requestAnimationFrame(() => {
        resizeFrame = undefined;
        updateHeight();
      });
    };
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && workspace.contains(event.target)) return;
      scheduleHeightUpdate();
    };
    const observer = new ResizeObserver(scheduleHeightUpdate);
    observer.observe(workspace);
    if (workspace.parentElement) observer.observe(workspace.parentElement);
    window.addEventListener("resize", scheduleHeightUpdate);
    // Ancestor scrolling changes the chart's top without resizing the chart.
    window.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    updateHeight();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", scheduleHeightUpdate);
      window.removeEventListener("scroll", handleScroll, true);
      if (resizeFrame !== undefined) window.cancelAnimationFrame(resizeFrame);
    };
  }, []);
  const [isSecondaryMenuOpen, setIsSecondaryMenuOpen] = useState(false);
  const [isKeyboardHelpOpen, setIsKeyboardHelpOpen] = useState(false);

  // Pressing Escape clears active search query when no modal is open
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && searchQuery.trim().length > 0 && !selectedBlock) {
        setSearchQuery("");
        setShowOnlyMatchedBlocks(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [searchQuery, selectedBlock, setSearchQuery]);

  // Placement Modal state (accessible fallback for Move/Swap)
  const [placementModalOpen, setPlacementModalOpen] = useState(false);
  const [placementSourceBlock, setPlacementSourceBlock] = useState<RoomPlanBlock | null>(null);
  const [placementTargetRoomId, setPlacementTargetRoomId] = useState<string>("");
  const [placementTargetSwapResId, setPlacementTargetSwapResId] = useState<string>("");

  // Drag over drop target highlighting
  const [dragOverCellKey, setDragOverCellKey] = useState<string | null>(null);
  const [dragOverDayYmd, setDragOverDayYmd] = useState<string | null>(null);
  const [draggedBlock, setDraggedBlock] = useState<DraggedReservationPayload | null>(null);

  // Compute number of days based on view mode (Week = 7, Biweek = 14, or Custom up to 31 days)
  const numDays = useMemo(() => {
    if (viewMode === "custom" && customEndDate) {
      const span = diffDaysYmd(startDate, customEndDate) + 1;
      return Math.min(31, Math.max(1, span));
    }
    return viewMode === "biweek" ? 14 : 7;
  }, [viewMode, startDate, customEndDate]);
  const endDate = useMemo(() => addDaysYmd(startDate, numDays - 1), [startDate, numDays]);

  // Query Room Plan from backend
  const roomPlanScope = useMemo(() => roomPlanResource.bind({ hotelId }), [hotelId]);
  const staffRoomsScope = useMemo(() => staffRoomsResource.bind({ hotelId }), [hotelId]);

  const {
    data: planData,
    isLoading: isPlanLoading,
    isFetching: isPlanFetching,
    refetch: refetchPlan,
  } = useQuery({
    ...roomPlanScope.queries.plan.options({
      from: startDate,
      to: endDate,
    }),
    enabled: Boolean(hotelId),
    staleTime: 10_000,
  });

  const handleOpenRoomBlockDetail = useCallback(
    async (block: RoomPlanBlock) => {
      const roomBlockId =
        block.roomBlockId ||
        (block.id.startsWith("block-") ? block.id.slice("block-".length) : "");
      const kindLabel = "Khóa phòng";
      const reasonText = (block.reason || block.notes || "").trim();
      const canRelease = Boolean(!isReadOnly && canManageRooms && roomBlockId);

      const res = await SwalVietSage.fire({
        icon: "info",
        title: `P.${block.roomNumber} · ${kindLabel}`,
        html: `
          <div class="space-y-2.5 text-left text-sm text-slate-700">
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-slate-500 font-medium">Trạng thái:</span>
                <span class="font-bold text-slate-900">Đã khóa</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-slate-500 font-medium">Thời gian:</span>
                <span class="font-bold text-slate-900 tabular-nums">${escapeHtml(block.startDate)} → ${escapeHtml(block.endDate)} (${block.nights} đêm)</span>
              </div>
              ${
                reasonText
                  ? `<div class="pt-1.5 border-t border-slate-200">
                      <span class="text-slate-500 font-medium block text-xs">Lý do:</span>
                      <p class="font-semibold text-slate-800 mt-0.5 text-pretty">${escapeHtml(reasonText)}</p>
                    </div>`
                  : ""
              }
            </div>
          </div>
        `,
        showCancelButton: canRelease,
        confirmButtonText: canRelease ? "Mở khóa lịch này" : "Đóng",
        cancelButtonText: "Đóng",
        reverseButtons: false,
      });

      if (!canRelease || !res.isConfirmed || !roomBlockId) return;

      try {
        await staffRoomsRepository.releaseRoomBlock(
          hotelId,
          block.roomId,
          roomBlockId,
        );
        await invalidateHotelRealtimeQueries(queryClient, hotelId);
        void refetchPlan();
        onRefresh?.();
        await showSuccessAlert(
          "Đã mở khóa lịch phòng",
          `Đã gỡ lịch ${kindLabel.toLowerCase()} cho phòng ${block.roomNumber} (${block.startDate} → ${block.endDate}).`,
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Không thể mở khóa lịch phòng. Vui lòng thử lại.";
        await showErrorAlert("Lỗi mở khóa lịch phòng", msg);
      }
    },
    [canManageRooms, hotelId, isReadOnly, onRefresh, queryClient, refetchPlan],
  );

  const handleSelectBlock = useCallback(
    (block: RoomPlanBlock | null) => {
      if (block?.kind === "ROOM_BLOCK") {
        setSelectedBlock(null);
        void handleOpenRoomBlockDetail(block);
        return;
      }
      setSelectedBlock(block);
    },
    [handleOpenRoomBlockDetail],
  );

  useEffect(() => {
    if (!selectedBlock) return;
    let refreshing = false;
    const refreshRoomState = () => Promise.allSettled([
      staffRoomsScope.invalidate(queryClient),
      roomPlanScope.queries.plan.invalidateAll(queryClient),
    ]);
    const refreshOnReturn = () => {
      if (document.visibilityState !== "visible" || refreshing) return;
      refreshing = true;
      void refreshRoomState().finally(() => { refreshing = false; });
    };
    // A committed checkout must refresh even if this tab is hidden or a previous read is pending.
    const unsubscribe = subscribeHotelRoomChanges(hotelId, () => { void refreshRoomState(); });
    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", refreshOnReturn);
    };
  }, [selectedBlock?.id, hotelId, staffRoomsScope, roomPlanScope, queryClient]);

  // Mutation for assigning an unassigned reservation to a room
  const assignRoomMutation = useMutation({
    ...roomPlanScope.mutations.assignRoom.options(),
    onSuccess: async () => {
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetchPlan();
      setSelectedBlock(null);
      if (onRefresh) onRefresh();
      await showSuccessAlert("Đã gán phòng", "");
    },
    onError: (err: Error) => {
      const msg =
        err instanceof Error
          ? err.message
          : "Không thể gán phòng. Vui lòng thử lại.";
      void showErrorAlert("Lỗi gán phòng", msg);
    },
  });

  // Mutation for updating placement
  const placementMutation = useMutation({
    ...roomPlanScope.mutations.updatePlacement.options(),
    onSuccess: async () => {
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetchPlan();
      setPlacementModalOpen(false);
      setPlacementSourceBlock(null);
      setSelectedBlock(null);
      if (onRefresh) onRefresh();
      await showSuccessAlert("Đã chuyển phòng", "");
    },
    onError: (err: Error) => {
      const msg = err instanceof Error ? err.message : "Không thể chuyển phòng. Vui lòng thử lại.";
      void showErrorAlert("Lỗi chuyển phòng", msg);
    },
  });

  const [activeDraftAdjust, setActiveDraftAdjust] = useState<ActiveDraftAdjust | null>(null);
  const [activeBlockResize, setActiveBlockResize] = useState<ActiveBlockResize | null>(null);
  // Rooms source: authoritative from planData.rooms, fallback to propRooms
  const allRooms: RoomPlanRoom[] = useMemo(() => {
    if (planData?.rooms && planData.rooms.length > 0) {
      return planData.rooms;
    }
    return propRooms.map((r) => ({
      id: r.id,
      roomNumber: r.roomNumber || r.id,
      floor: r.floor ? String(r.floor) : null,
      roomTypeId: r.roomTypeId || null,
      roomTypeName: r.type || null,
      status: r.status || "AVAILABLE",
      price: typeof r.price === "number" ? r.price : null,
    }));
  }, [planData, propRooms]);

  const roomById = useMemo(
    () => new Map(allRooms.map((r) => [r.id, r])),
    [allRooms],
  );

  const normalizeRawBlock = useCallback(
    (raw: RoomPlanBlock): RoomPlanBlock => {
      const startIso = raw.startDate || raw.startAt || "";
      const endIso = raw.endDate || raw.endAt || "";
      const startDate = startIso ? startIso.slice(0, 10) : "";
      const endDate = endIso ? endIso.slice(0, 10) : "";
      const startMs = new Date(startIso).getTime();
      const endMs = new Date(endIso).getTime();
      const diffNights =
        !isNaN(startMs) && !isNaN(endMs)
          ? Math.max(1, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)))
          : (raw.nights ?? 1);

      const normalizedKind: RoomPlanBlock["kind"] =
        raw.kind === "ROOM_BLOCK"
          ? "ROOM_BLOCK"
          : raw.kind === "STAY"
            ? "STAY"
            : "RESERVATION";

      const isRoomBlockItem = normalizedKind === "ROOM_BLOCK";

      const guestName = isRoomBlockItem
        ? raw.guestName || "Khóa phòng"
        : raw.guestName || raw.guestDisplayName || "Khách lưu trú";

      const channel =
        raw.channel ||
        raw.channelName ||
        (raw.source === "OTA"
          ? "OTA"
          : raw.source === "CO"
            ? "Doanh nghiệp (CO)"
            : raw.source === "TA"
              ? "Đại lý (TA)"
              : "Trực tiếp");

      const matchedRoom = raw.roomId ? roomById.get(String(raw.roomId)) : undefined;
      const nightlyRate =
        raw.nightlyRate ??
        (raw.nightlyRateSnapshot != null ? Number(raw.nightlyRateSnapshot) : null);

      const roomSubtotal =
        typeof raw.roomSubtotal === "number"
          ? raw.roomSubtotal
          : nightlyRate != null
            ? nightlyRate * diffNights
            : null;

      const roomNumber = raw.roomNumber || matchedRoom?.roomNumber || "";

      const roomTypeName =
        raw.roomTypeName || matchedRoom?.roomTypeName || null;

      const serviceSubtotal =
        typeof raw.serviceSubtotal === "number" ? raw.serviceSubtotal : null;
      const totalAmount =
        typeof raw.totalAmount === "number"
          ? raw.totalAmount
          : roomSubtotal != null
            ? roomSubtotal + (serviceSubtotal ?? 0)
            : null;

      return {
        id: String(raw.id),
        kind: normalizedKind,
        roomBlockId:
          raw.roomBlockId ??
          (isRoomBlockItem && String(raw.id).startsWith("block-")
            ? String(raw.id).slice("block-".length)
            : null),
        blockKind: raw.blockKind ?? null,
        reason: raw.reason ?? null,
        reservationId: raw.reservationId ?? null,
        guestStayId: raw.guestStayId ?? raw.stayId ?? null,
        reservationCode: raw.reservationCode ?? null,
        externalBookingCode: raw.externalBookingCode ?? null,
        groupCode: raw.groupCode ?? null,
        guestName,
        guestDisplayName: raw.guestDisplayName || guestName,
        guestCount: raw.guestCount ?? null,
        phone: raw.phone ?? raw.guestPhone ?? null,
        source: raw.source ?? null,
        channel,
        channelName: raw.channelName || raw.channel || null,
        bookingChannel: raw.bookingChannel || null,
        sourceCategory: raw.sourceCategory || null,
        sourcePartnerId: raw.sourcePartnerId || null,
        sourcePartnerName: raw.sourcePartnerName || null,
        bookingOwnerUserId: raw.bookingOwnerUserId || null,
        bookingOwnerName: raw.bookingOwnerName || null,
        status: String(raw.status || "CONFIRMED"),
        roomId: raw.roomId ? String(raw.roomId) : "",
        roomNumber,
        roomTypeId: raw.roomTypeId ?? null,
        roomTypeName,
        startDate,
        endDate,
        startAt: raw.startAt || startIso,
        endAt: raw.endAt || endIso,
        nights: diffNights,
        nightlyRate,
        roomSubtotal,
        serviceSubtotal,
        totalAmount,
        services: Array.isArray(raw.services) ? raw.services : [],
        movable: isRoomBlockItem
          ? false
          : Boolean(
              raw.movable !== undefined
                ? raw.movable ||
                  (raw.status !== "CHECKED_OUT" && raw.status !== "CANCELLED")
                : raw.status !== "CHECKED_OUT" && raw.status !== "CANCELLED",
            ),
        expectedUpdatedAt:
          raw.expectedUpdatedAt || raw.updatedAt || new Date().toISOString(),
        notes: raw.notes || null,
      };
    },
    [roomById],
  );

  // Authoritative blocks from planData with resilient normalization
  const allBlocks: RoomPlanBlock[] = useMemo(() => {
    if (!planData?.blocks) return [];
    return planData.blocks.map(normalizeRawBlock);
  }, [planData, normalizeRawBlock]);

  // Unassigned reservation blocks (roomId is null/empty)
  const unassignedBlocks: RoomPlanBlock[] = useMemo(() => {
    if (!planData?.unassignedBlocks) return [];
    return planData.unassignedBlocks.map(normalizeRawBlock);
  }, [planData, normalizeRawBlock]);

  const filteredUnassignedBlocks: RoomPlanBlock[] = useMemo(() => {
    return unassignedBlocks.filter((b) => {
      if (selectedCategory !== "all" && b.roomTypeName && b.roomTypeName !== selectedCategory) {
        return false;
      }
      if (searchQuery.trim() && !matchesBlockQuery(b, searchQuery)) {
        return false;
      }
      return true;
    });
  }, [unassignedBlocks, selectedCategory, searchQuery]);

  // Auto-adjust timeline startDate and parent businessDate when filtering by booking/reservation/group code
  const lastAutoAdjustedCodeRef = useRef<string>("");

  useEffect(() => {
    const rawQ = searchQuery.trim();
    if (!rawQ || rawQ.length < 3) {
      lastAutoAdjustedCodeRef.current = "";
      return;
    }

    const normQ = normalizeSearchQuery(rawQ);
    const cleanQ = normQ.clean;
    if (!cleanQ || cleanQ.length < 3) {
      lastAutoAdjustedCodeRef.current = "";
      return;
    }
    if (lastAutoAdjustedCodeRef.current === cleanQ) return;

    // Fast check: is this query likely a booking or group code?
    const isCode =
      /^(vsh|rsv|grp|group|book)/i.test(cleanQ) ||
      /^[a-z0-9]+[_-][a-z0-9_-]+$/i.test(cleanQ) ||
      allBlocks.some(
        (b) =>
          (b.reservationCode && b.reservationCode.toLowerCase() === cleanQ) ||
          (b.groupCode && b.groupCode.toLowerCase() === cleanQ),
      ) ||
      propRooms.some((r) => {
        const proj = r.projectedReservation as { reservationCode?: string; groupCode?: string } | null | undefined;
        const upc = r.upcomingReservation as { reservationCode?: string; groupCode?: string } | null | undefined;
        const stayRes = (r.activeStay as { reservation?: { reservationCode?: string; groupCode?: string } } | null | undefined)?.reservation;
        return (
          (proj?.reservationCode && proj.reservationCode.toLowerCase() === cleanQ) ||
          (proj?.groupCode && String(proj.groupCode).toLowerCase() === cleanQ) ||
          (upc?.reservationCode && upc.reservationCode.toLowerCase() === cleanQ) ||
          (upc?.groupCode && String(upc.groupCode).toLowerCase() === cleanQ) ||
          (stayRes?.reservationCode && String(stayRes.reservationCode).toLowerCase() === cleanQ) ||
          (stayRes?.groupCode && String(stayRes.groupCode).toLowerCase() === cleanQ)
        );
      }) ||
      arrivalsList.some(
        (a) =>
          (a.reservationCode && a.reservationCode.toLowerCase() === cleanQ) ||
          (a.groupCode && a.groupCode.toLowerCase() === cleanQ),
      );

    if (!isCode) return;

    // 1. Check in allBlocks
    const blockMatch = allBlocks.find((b) => {
      const resCode = (b.reservationCode || "").toLowerCase();
      const grpCode = (b.groupCode || "").toLowerCase();
      return (
        resCode === cleanQ ||
        grpCode === cleanQ ||
        (cleanQ.length >= 4 && (resCode.includes(cleanQ) || grpCode.includes(cleanQ)))
      );
    });

    if (blockMatch?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(blockMatch.startDate)) {
      lastAutoAdjustedCodeRef.current = cleanQ;
      const targetDate = blockMatch.startDate;
      queueMicrotask(() => {
        if (targetDate !== startDate) {
          setStartDate(targetDate);
        }
        onBusinessDateChange?.(targetDate);
      });
      return;
    }

    // 2. Check in propRooms (from room search)
    for (const r of propRooms) {
      const proj = r.projectedReservation as { reservationCode?: string; groupCode?: string; plannedCheckInAt?: string } | null | undefined;
      if (proj) {
        const resCode = (proj.reservationCode || "").toLowerCase();
        const grpCode = (proj.groupCode ? String(proj.groupCode) : "").toLowerCase();
        if (
          resCode === cleanQ ||
          grpCode === cleanQ ||
          (cleanQ.length >= 4 && (resCode.includes(cleanQ) || grpCode.includes(cleanQ)))
        ) {
          const rawDate = proj.plannedCheckInAt ? String(proj.plannedCheckInAt).slice(0, 10) : "";
          if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
            lastAutoAdjustedCodeRef.current = cleanQ;
            queueMicrotask(() => {
              if (rawDate !== startDate) setStartDate(rawDate);
              onBusinessDateChange?.(rawDate);
            });
            return;
          }
        }
      }
      const upc = r.upcomingReservation as { reservationCode?: string; groupCode?: string; plannedCheckInAt?: string } | null | undefined;
      if (upc) {
        const resCode = (upc.reservationCode || "").toLowerCase();
        const grpCode = (upc.groupCode ? String(upc.groupCode) : "").toLowerCase();
        if (
          resCode === cleanQ ||
          grpCode === cleanQ ||
          (cleanQ.length >= 4 && (resCode.includes(cleanQ) || grpCode.includes(cleanQ)))
        ) {
          const rawDate = upc.plannedCheckInAt ? String(upc.plannedCheckInAt).slice(0, 10) : "";
          if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
            lastAutoAdjustedCodeRef.current = cleanQ;
            queueMicrotask(() => {
              if (rawDate !== startDate) setStartDate(rawDate);
              onBusinessDateChange?.(rawDate);
            });
            return;
          }
        }
      }
      const stayRes = (r.activeStay as { reservation?: { reservationCode?: string; groupCode?: string; plannedCheckInAt?: string } } | null | undefined)?.reservation;
      if (stayRes) {
        const resCode = (stayRes.reservationCode ? String(stayRes.reservationCode) : "").toLowerCase();
        const grpCode = (stayRes.groupCode ? String(stayRes.groupCode) : "").toLowerCase();
        if (
          resCode === cleanQ ||
          grpCode === cleanQ ||
          (cleanQ.length >= 4 && (resCode.includes(cleanQ) || grpCode.includes(cleanQ)))
        ) {
          const rawDate = stayRes.plannedCheckInAt ? String(stayRes.plannedCheckInAt).slice(0, 10) : "";
          if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
            lastAutoAdjustedCodeRef.current = cleanQ;
            queueMicrotask(() => {
              if (rawDate !== startDate) setStartDate(rawDate);
              onBusinessDateChange?.(rawDate);
            });
            return;
          }
        }
      }
    }

    // 3. Check in arrivalsList
    const arrMatch = arrivalsList.find((a) => {
      const resCode = (a.reservationCode || "").toLowerCase();
      const grpCode = (a.groupCode || "").toLowerCase();
      return (
        resCode === cleanQ ||
        grpCode === cleanQ ||
        (cleanQ.length >= 4 && (resCode.includes(cleanQ) || grpCode.includes(cleanQ)))
      );
    });
    if (arrMatch?.plannedCheckInAt) {
      const rawDate = String(arrMatch.plannedCheckInAt).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        lastAutoAdjustedCodeRef.current = cleanQ;
        if (rawDate !== startDate) queueMicrotask(() => setStartDate(rawDate));
        onBusinessDateChange?.(rawDate);
        return;
      }
    }

    // 4. Async lookup fallback for future codes outside loaded lists
    if (cleanQ.length >= 4 && hotelId) {
      let cancelled = false;
      const timer = setTimeout(async () => {
        try {
          if (/group/i.test(cleanQ) || cleanQ.startsWith("grp")) {
            const groupData = await staffRoomsRepository.getGroupDetails(hotelId, cleanQ);
            if (cancelled) return;
            const target =
              groupData?.checkInDate ||
              groupData?.plannedCheckInAt ||
              groupData?.rooms?.[0]?.plannedCheckInAt;
            if (target) {
              const ymd = String(target).slice(0, 10);
              if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
                lastAutoAdjustedCodeRef.current = cleanQ;
                setStartDate((prev) => (prev !== ymd ? ymd : prev));
                onBusinessDateChange?.(ymd);
                return;
              }
            }
          }
        } catch {
          // not found as group, proceed to arrivals
        }

        try {
          const res = await requestInternalApiEnvelope<HotelOpsPage<HotelArrival>>(
            `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/arrivals?q=${encodeURIComponent(cleanQ)}&limit=1`,
            { method: "GET" },
          );
          if (cancelled) return;
          const item = res.data?.items?.[0];
          if (item?.plannedCheckInAt) {
            const ymd = String(item.plannedCheckInAt).slice(0, 10);
            if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
              lastAutoAdjustedCodeRef.current = cleanQ;
              setStartDate((prev) => (prev !== ymd ? ymd : prev));
              onBusinessDateChange?.(ymd);
            }
          }
        } catch {
          // silent fallback
        }
      }, 400);

      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
  }, [
    searchQuery,
    allBlocks,
    propRooms,
    arrivalsList,
    hotelId,
    startDate,
    onBusinessDateChange,
  ]);

  // Generate days timeline list
  const daysList = useMemo(() => {
    const days: Array<{
      ymd: string;
      dayLabel: string;
      dateNum: string;
      isToday: boolean;
      isWeekend: boolean;
    }> = [];

    const dayLabels = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

    for (let i = 0; i < numDays; i++) {
      const ymd = addDaysYmd(startDate, i);
      const [y, m, d] = ymd.split("-").map(Number);
      const dateObj = new Date(y, m - 1, d);
      const dow = dateObj.getDay();

      days.push({
        ymd,
        dayLabel: dayLabels[dow],
        dateNum: `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`,
        isToday: ymd === todayYmd,
        isWeekend: dow === 0 || dow === 6,
      });
    }

    return days;
  }, [startDate, numDays, todayYmd]);

  // Date range formatted display
  const dateRangeDisplay = useMemo(() => {
    if (!daysList.length) return "";
    const first = daysList[0].dateNum;
    const last = daysList[daysList.length - 1].dateNum;
    const year = startDate.slice(0, 4);
    return `${first} – ${last}/${year}`;
  }, [daysList, startDate]);

  // Filter categories and floors
  const categories = useMemo(() => {
    const set = new Set<string>();
    allRooms.forEach((r) => {
      if (r.roomTypeName) set.add(r.roomTypeName.trim());
    });
    return Array.from(set).sort();
  }, [allRooms]);

  const floors = useMemo(() => {
    const set = new Set<string>();
    allRooms.forEach((r) => {
      if (r.floor) set.add(String(r.floor).trim());
    });
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [allRooms]);

  // Map blocks by roomId
  const blocksByRoomId = useMemo(() => {
    const map = new Map<string, RoomPlanBlock[]>();
    allBlocks.forEach((b) => {
      if (!map.has(b.roomId)) {
        map.set(b.roomId, []);
      }
      map.get(b.roomId)!.push(b);
    });
    return map;
  }, [allBlocks]);

  // Search-scoped displayed blocks:
  // When user filters by code/guest, ONLY matching blocks are displayed per room.
  // Unrelated blocks on the same room are hidden so the user can immediately identify the exact searched booking!
  const displayedBlocksByRoomId = useMemo(() => {
    const rawQ = searchQuery.trim();
    if (!rawQ || !showOnlyMatchedBlocks) return blocksByRoomId;

    const normQ = normalizeSearchQuery(searchQuery);
    const cleanQ = normQ.clean;
    const map = new Map<string, RoomPlanBlock[]>();

    allBlocks.forEach((b) => {
      if (!map.has(b.roomId)) {
        map.set(b.roomId, []);
      }

      // 1. If user specifically searched a room number (e.g. 1001 or P.1001), show all blocks for that room
      const matchedRoom = roomById.get(b.roomId);
      const roomNum = (b.roomNumber || matchedRoom?.roomNumber || "").toLowerCase();
      const cleanQueryRoom = normQ.lower.replace(/^(p\.|p|phòng\s*)/i, "").trim();
      const isRoomNumberQuery =
        cleanQueryRoom.length > 0 &&
        (roomNum === cleanQueryRoom || (cleanQueryRoom.length >= 2 && roomNum.includes(cleanQueryRoom))) &&
        !/^(vsh|rsv|grp|group|book)/i.test(cleanQ);

      if (isRoomNumberQuery) {
        map.get(b.roomId)!.push(b);
        return;
      }

      // 2. If user searched a room type name (e.g. "Deluxe", "Standard"), show all blocks for matching room type
      const roomTypeName = (b.roomTypeName || matchedRoom?.roomTypeName || "").toLowerCase();
      const isRoomTypeQuery = cleanQ.length >= 2 && roomTypeName.includes(cleanQ);
      if (isRoomTypeQuery) {
        map.get(b.roomId)!.push(b);
        return;
      }

      // 3. Otherwise, only display blocks matching the search code, name or phone
      if (matchesBlockQuery(b, normQ)) {
        map.get(b.roomId)!.push(b);
      }
    });

    return map;
  }, [allBlocks, blocksByRoomId, searchQuery, showOnlyMatchedBlocks, roomById]);

  const occupiedRoomDaySet = useMemo(() => {
    const set = new Set<string>();
    for (const b of allBlocks) {
      if (b.status === "CANCELLED") continue;
      for (const day of daysList) {
        if (b.startDate <= day.ymd && b.endDate > day.ymd) {
          set.add(`${b.roomId}:${day.ymd}`);
        }
      }
    }
    return set;
  }, [allBlocks, daysList]);

  // Count overdue rooms across all rooms for emergency alert banner & status filter
  const overdueRooms = useMemo(() => {
    return allRooms.filter((r) => {
      const roomBlocks = blocksByRoomId.get(r.id) || [];
      return (
        r.status === "OVERDUE" ||
        r.physicalStatus === "OVERDUE" ||
        Boolean(r.statusConflictCode?.toUpperCase().includes("OVERDUE")) ||
        roomBlocks.some((b) => b.status === "OVERDUE")
      );
    });
  }, [allRooms, blocksByRoomId]);

  const overdueRoomIdSet = useMemo(
    () => new Set(overdueRooms.map((r) => r.id)),
    [overdueRooms],
  );

  // Rooms that have at least one active booking/block overlapping the visible period (or overdue)
  const activeInPeriodRoomIdSet = useMemo(() => {
    const set = new Set<string>(overdueRoomIdSet);
    if (daysList.length === 0) return set;
    const firstDay = daysList[0].ymd;
    const lastDay = daysList[daysList.length - 1].ymd;
    for (const b of allBlocks) {
      if (b.status === "CANCELLED") continue;
      const effectiveEnd =
        b.status === "OVERDUE" && b.endDate <= todayYmd
          ? addDaysYmd(todayYmd, 1)
          : b.endDate;
      if (effectiveEnd > firstDay && b.startDate <= lastDay) {
        set.add(b.roomId);
      }
    }
    return set;
  }, [allBlocks, daysList, overdueRoomIdSet, todayYmd]);

  // Room status counts for quick-filter pills
  const roomStatusCounts = useMemo(() => {
    let availableToday = 0;
    let occupiedToday = 0;
    let inPeriod = 0;
    let cleaning = 0;

    allRooms.forEach((r) => {
      const isCleaning =
        r.status === "PROCESSING" ||
        r.status === "DIRTY" ||
        r.status === "CLEANING" ||
        r.status === "INSPECTION";
      const isLocked =
        r.status === "MAINTENANCE" ||
        r.status === "BLOCKED" ||
        r.status === "OUT_OF_SERVICE";
      const roomBlocks = blocksByRoomId.get(r.id) || [];
      const hasActiveBlockToday = roomBlocks.some(
        (b) =>
          b.startDate <= todayYmd &&
          b.endDate > todayYmd &&
          b.status !== "CANCELLED",
      );

      if (isCleaning) {
        cleaning += 1;
      }
      if (activeInPeriodRoomIdSet.has(r.id)) {
        inPeriod += 1;
      }
      if (hasActiveBlockToday || r.status === "OCCUPIED") {
        occupiedToday += 1;
      } else if (!isCleaning && !isLocked) {
        availableToday += 1;
      }
    });

    return {
      all: allRooms.length,
      availableToday,
      occupiedToday,
      inPeriod,
      cleaning,
      overdue: overdueRooms.length,
    };
  }, [allRooms, blocksByRoomId, todayYmd, overdueRooms.length, activeInPeriodRoomIdSet]);

  // Filtered rooms
  const visibleRoomIdSet = useMemo(
    () => visibleRoomIds ? new Set(visibleRoomIds) : null,
    [visibleRoomIds],
  );
  const filteredRooms = useMemo(() => {
    return allRooms.filter((r) => {
      if (visibleRoomIdSet && !visibleRoomIdSet.has(r.id)) return false;
      if (selectedCategory !== "all" && (r.roomTypeName || "") !== selectedCategory) {
        return false;
      }
      if (selectedFloor !== "all" && String(r.floor || "") !== selectedFloor) {
        return false;
      }

      if (selectedStatusFilter !== "all") {
        const isCleaning =
          r.status === "PROCESSING" ||
          r.status === "DIRTY" ||
          r.status === "CLEANING" ||
          r.status === "INSPECTION";
        const isLocked =
          r.status === "MAINTENANCE" ||
          r.status === "BLOCKED" ||
          r.status === "OUT_OF_SERVICE";
        const roomBlocks = blocksByRoomId.get(r.id) || [];
        const hasActiveBlockToday = roomBlocks.some(
          (b) =>
            b.startDate <= todayYmd &&
            b.endDate > todayYmd &&
            b.status !== "CANCELLED",
        );

        if (selectedStatusFilter === "available_today") {
          if (hasActiveBlockToday || r.status === "OCCUPIED" || isCleaning || isLocked) {
            return false;
          }
        } else if (selectedStatusFilter === "occupied_today") {
          if (!hasActiveBlockToday && r.status !== "OCCUPIED") {
            return false;
          }
        } else if (selectedStatusFilter === "in_period") {
          if (!activeInPeriodRoomIdSet.has(r.id)) {
            return false;
          }
        } else if (selectedStatusFilter === "cleaning") {
          if (!isCleaning) {
            return false;
          }
        } else if (selectedStatusFilter === "overdue") {
          if (!overdueRoomIdSet.has(r.id)) {
            return false;
          }
        }
      }

      if (searchQuery.trim()) {
        const roomBlocks = blocksByRoomId.get(r.id) || [];
        const propRoom = propRooms.find((pr) => pr.id === r.id);
        if (!matchesRoomFilter(r, roomBlocks, searchQuery, propRoom)) {
          return false;
        }
      }
      return true;
    });
  }, [
    allRooms,
    visibleRoomIdSet,
    selectedCategory,
    selectedFloor,
    selectedStatusFilter,
    searchQuery,
    blocksByRoomId,
    propRooms,
    todayYmd,
    overdueRoomIdSet,
    activeInPeriodRoomIdSet,
  ]);

  useEffect(() => {
    onFilteredRoomCountChange?.(filteredRooms.length);
  }, [filteredRooms.length, onFilteredRoomCountChange]);

  // Custom room order & display preferences via Zustand store
  const customOrder = useRoomOrderStore((s) => s.roomOrderMap[hotelId]);
  const setRoomOrder = useRoomOrderStore((s) => s.setRoomOrder);
  const resetRoomOrder = useRoomOrderStore((s) => s.resetRoomOrder);
  const compactMode = useRoomOrderStore((s) => s.compactMode);
  const prioritizeActive = useRoomOrderStore((s) => s.prioritizeActive);
  const toggleCompactMode = useRoomOrderStore((s) => s.toggleCompactMode);
  const togglePrioritizeActive = useRoomOrderStore((s) => s.togglePrioritizeActive);
  const hasCustomOrder = Boolean(customOrder && customOrder.length > 0);

  // Ordered filtered rooms based on customOrder if present
  const orderedFilteredRooms = useMemo(() => {
    if (!customOrder || customOrder.length === 0) return filteredRooms;
    const orderMap = new Map<string, number>();
    customOrder.forEach((id, idx) => orderMap.set(id, idx));

    return [...filteredRooms].sort((a, b) => {
      const idxA = orderMap.has(a.id) ? orderMap.get(a.id)! : 99999;
      const idxB = orderMap.has(b.id) ? orderMap.get(b.id)! : 99999;
      return idxA - idxB;
    });
  }, [filteredRooms, customOrder]);

  // Group rooms by category (and optionally prioritize active/overdue/unassigned categories & rooms to top)
  const roomsByCategory = useMemo(() => {
    const map = new Map<string, RoomPlanRoom[]>();
    orderedFilteredRooms.forEach((r) => {
      const cat = r.roomTypeName || "Hạng phòng khác";
      if (!map.has(cat)) {
        map.set(cat, []);
      }
      map.get(cat)!.push(r);
    });

    const entries = Array.from(map.entries());
    if (!prioritizeActive) return entries;

    const firstDay = daysList[0]?.ymd || startDate;
    const lastDay = daysList[daysList.length - 1]?.ymd || endDate;
    const unassignedCatKeys = new Set<string>();
    const unassignedTypeIds = new Set<string>();
    for (const b of filteredUnassignedBlocks) {
      if (b.endDate > firstDay && b.startDate <= lastDay) {
        if (b.roomTypeId) unassignedTypeIds.add(b.roomTypeId);
        if (b.roomTypeName) unassignedCatKeys.add(b.roomTypeName);
      }
    }

    const scoreRoom = (r: RoomPlanRoom) => {
      if (overdueRoomIdSet.has(r.id)) return 2;
      if (activeInPeriodRoomIdSet.has(r.id)) return 1;
      return 0;
    };

    const scoredEntries = entries.map(([catName, catRooms], idx) => {
      const sortedRooms = [...catRooms].sort((a, b) => scoreRoom(b) - scoreRoom(a));
      const overdueCount = sortedRooms.filter((r) => overdueRoomIdSet.has(r.id)).length;
      const activeCount = sortedRooms.filter((r) => activeInPeriodRoomIdSet.has(r.id)).length;
      const hasUnassigned =
        unassignedCatKeys.has(catName) ||
        sortedRooms.some((r) => r.roomTypeId && unassignedTypeIds.has(r.roomTypeId));
      const score =
        (overdueCount > 0 ? 1000 : 0) +
        (hasUnassigned ? 500 : 0) +
        (activeCount > 0 ? 100 + activeCount : 0);
      return { catName, sortedRooms, score, idx };
    });

    scoredEntries.sort((a, b) => b.score - a.score || a.idx - b.idx);
    return scoredEntries.map((e) => [e.catName, e.sortedRooms] as [string, RoomPlanRoom[]]);
  }, [
    orderedFilteredRooms,
    prioritizeActive,
    daysList,
    startDate,
    endDate,
    filteredUnassignedBlocks,
    overdueRoomIdSet,
    activeInPeriodRoomIdSet,
  ]);

  // Bucket unassigned reservations into their matching room category (and keep any unmatched as fallback)
  const { unassignedByCategory, orphanUnassignedBlocks } = useMemo(() => {
    const byCat = new Map<string, RoomPlanBlock[]>();
    const orphans: RoomPlanBlock[] = [];
    if (filteredUnassignedBlocks.length === 0) {
      return { unassignedByCategory: byCat, orphanUnassignedBlocks: orphans };
    }

    const catByRoomTypeId = new Map<string, string>();
    const knownCats = new Set<string>();
    for (const [catName, catRooms] of roomsByCategory) {
      knownCats.add(catName);
      for (const r of catRooms) {
        if (r.roomTypeId && !catByRoomTypeId.has(r.roomTypeId)) {
          catByRoomTypeId.set(r.roomTypeId, catName);
        }
      }
    }

    for (const block of filteredUnassignedBlocks) {
      const matchedCat =
        (block.roomTypeId ? catByRoomTypeId.get(block.roomTypeId) : undefined) ||
        (block.roomTypeName && knownCats.has(block.roomTypeName)
          ? block.roomTypeName
          : undefined);

      if (matchedCat) {
        const list = byCat.get(matchedCat);
        if (list) {
          list.push(block);
        } else {
          byCat.set(matchedCat, [block]);
        }
      } else {
        orphans.push(block);
      }
    }

    return { unassignedByCategory: byCat, orphanUnassignedBlocks: orphans };
  }, [filteredUnassignedBlocks, roomsByCategory]);

  // Auto-scroll to first matching room when searching by booking code or guest
  useEffect(() => {
    const rawQ = searchQuery.trim();
    if (!rawQ || rawQ.length < 3) return;
    const targetRoom = orderedFilteredRooms[0];
    if (!targetRoom) return;

    const timer = setTimeout(() => {
      const el = document.querySelector(`[data-room-id="${targetRoom.id}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [searchQuery, orderedFilteredRooms]);

  // Collapsed state for category room lists (expand / collapse)
  const [collapsedCategories, setCollapsedCategories] = useState<
    Record<string, boolean>
  >({});

  const toggleCategory = useCallback((categoryName: string) => {
    setCollapsedCategories((prev) => ({
      ...prev,
      [categoryName]: !prev[categoryName],
    }));
  }, []);

  const allCollapsed = useMemo(() => {
    return (
      roomsByCategory.length > 0 &&
      roomsByCategory.every(([cat]) => Boolean(collapsedCategories[cat]))
    );
  }, [roomsByCategory, collapsedCategories]);

  const toggleAllCategories = useCallback(() => {
    if (allCollapsed) {
      setCollapsedCategories({});
    } else {
      const next: Record<string, boolean> = {};
      roomsByCategory.forEach(([cat]) => {
        next[cat] = true;
      });
      setCollapsedCategories(next);
    }
  }, [allCollapsed, roomsByCategory]);

  const expandActiveCategoriesOnly = useCallback(() => {
    const firstDay = daysList[0]?.ymd || startDate;
    const lastDay = daysList[daysList.length - 1]?.ymd || endDate;
    const next: Record<string, boolean> = {};
    roomsByCategory.forEach(([cat, catRooms]) => {
      const hasActiveRoom = catRooms.some((r) => activeInPeriodRoomIdSet.has(r.id));
      const catUnassigned = unassignedByCategory.get(cat) || [];
      const hasVisibleUnassigned = catUnassigned.some(
        (b) => b.endDate > firstDay && b.startDate <= lastDay,
      );
      next[cat] = !(hasActiveRoom || hasVisibleUnassigned);
    });
    setCollapsedCategories(next);
  }, [roomsByCategory, activeInPeriodRoomIdSet, unassignedByCategory, daysList, startDate, endDate]);

  // Dnd-kit sensors with distance constraint so click actions on cells/buttons are never blocked
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor),
  );

  const handleRowDragEnd = (event: DragEndEvent) => {
    if (isReadOnly) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const currentIds = orderedFilteredRooms.map((r) => r.id);
    const oldIndex = currentIds.indexOf(String(active.id));
    const newIndex = currentIds.indexOf(String(over.id));

    if (oldIndex !== -1 && newIndex !== -1) {
      const newOrder = arrayMove(currentIds, oldIndex, newIndex);
      setRoomOrder(hotelId, newOrder);
    }
  };

  // Pending target for smooth overdue navigation across date changes
  const [pendingOverdueTarget, setPendingOverdueTarget] = useState<{
    roomId: string;
    blockId?: string;
    dayYmd: string;
    timestamp: number;
  } | null>(null);

  // Cycling index for overdue room navigation
  const [overdueFocusIndex, setOverdueFocusIndex] = useState(0);

  const focusOverdueRoom = useCallback(
    (targetRoom: RoomPlanRoom) => {
      // 1. Uncollapse category if collapsed
      const cat = targetRoom.roomTypeName || "Hạng phòng khác";
      setCollapsedCategories((prev) => {
        if (!prev[cat]) return prev;
        return { ...prev, [cat]: false };
      });

      // 2. Clear filters if this room is filtered out
      if (searchQuery.trim()) setSearchQuery("");
      if (selectedCategory !== "all" && (targetRoom.roomTypeName || "") !== selectedCategory) {
        setSelectedCategory("all");
      }
      if (selectedFloor !== "all" && String(targetRoom.floor || "") !== selectedFloor) {
        setSelectedFloor("all");
      }
      if (selectedStatusFilter !== "all" && selectedStatusFilter !== "overdue") {
        setSelectedStatusFilter("all");
      }

      // 3. Find overdue block or date
      const roomBlocks = blocksByRoomId.get(targetRoom.id) || [];
      const overdueBlock = roomBlocks.find(
        (b) =>
          b.status === "OVERDUE" ||
          (b.kind === "STAY" && b.status !== "CHECKED_OUT" && b.endDate <= todayYmd),
      );

      let targetDate = todayYmd;
      let blockStartDate: string | null = null;

      if (overdueBlock) {
        targetDate = overdueBlock.endDate <= todayYmd ? overdueBlock.endDate : todayYmd;
        blockStartDate = overdueBlock.startDate;
      } else if (targetRoom.activeStay?.plannedCheckOutAt) {
        targetDate = String(targetRoom.activeStay.plannedCheckOutAt).slice(0, 10);
        if (targetRoom.activeStay.plannedCheckInAt) {
          blockStartDate = String(targetRoom.activeStay.plannedCheckInAt).slice(0, 10);
        }
      }

      // Check if targetDate is currently visible in daysList
      const isTargetDateVisible = daysList.some((d) => d.ymd === targetDate);

      let targetStartDate = startDate;
      if (!isTargetDateVisible) {
        if (blockStartDate) {
          const nights = calculateNights(blockStartDate, targetDate);
          if (nights >= 0 && nights < numDays - 1) {
            targetStartDate = blockStartDate;
          } else {
            targetStartDate = addDaysYmd(targetDate, -2);
          }
        } else {
          targetStartDate = addDaysYmd(targetDate, -1);
        }
      }

      // 4. Set pending focus target
      setPendingOverdueTarget({
        roomId: targetRoom.id,
        blockId: overdueBlock?.id,
        dayYmd: targetDate,
        timestamp: Date.now(),
      });

      // 5. Shift startDate if needed
      if (targetStartDate !== startDate) {
        setStartDate(targetStartDate);
      }
    },
    [
      blocksByRoomId,
      todayYmd,
      daysList,
      numDays,
      startDate,
      searchQuery,
      selectedCategory,
      selectedFloor,
      selectedStatusFilter,
    ],
  );

  const handleNextOverdue = useCallback(() => {
    if (overdueRooms.length === 0) return;
    const targetIndex = overdueFocusIndex % overdueRooms.length;
    setOverdueFocusIndex((prev) => (prev + 1) % overdueRooms.length);
    const room = overdueRooms[targetIndex];
    if (room) {
      focusOverdueRoom(room);
    }
  }, [overdueRooms, overdueFocusIndex, focusOverdueRoom]);

  useEffect(() => {
    if (!pendingOverdueTarget) return;
    const { roomId, blockId, dayYmd, timestamp } = pendingOverdueTarget;



    const timer = setTimeout(() => {
      if (Date.now() - timestamp > 4000) {
        setPendingOverdueTarget(null);
        return;
      }
      let blockEl: HTMLElement | null = null;
      if (blockId) {
        blockEl = document.querySelector(`[data-block-id="${blockId}"]`);
      }

      const rowEl = document.querySelector(`[data-room-id="${roomId}"]`) as HTMLElement | null;
      const cellEl =
        rowEl && dayYmd
          ? (rowEl.querySelector(`[data-day-ymd="${dayYmd}"]`) as HTMLElement | null)
          : null;

      const targetEl = blockEl || cellEl || rowEl;
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });

        if (blockEl) {
          blockEl.classList.add(
            "ring-4",
            "ring-rose-500",
            "ring-offset-2",
            "animate-pulse",
            "z-30",
            "shadow-xl",
          );
          setTimeout(() => {
            blockEl?.classList.remove(
              "ring-4",
              "ring-rose-500",
              "ring-offset-2",
              "animate-pulse",
              "z-30",
              "shadow-xl",
            );
          }, 3500);
        } else if (cellEl) {
          cellEl.classList.add("ring-2", "ring-rose-500", "bg-rose-100/90", "z-20");
          setTimeout(() => {
            cellEl?.classList.remove("ring-2", "ring-rose-500", "bg-rose-100/90", "z-20");
          }, 3500);
        }

        if (rowEl) {
          rowEl.classList.add("bg-rose-50/80", "transition-colors");
          setTimeout(() => {
            rowEl?.classList.remove("bg-rose-50/80");
          }, 3500);
        }

        setPendingOverdueTarget(null);
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [pendingOverdueTarget, startDate, isPlanFetching, daysList]);

  // Room occupancy stats (Công suất phòng toàn khách sạn theo từng ngày và trung bình cả kỳ)
  const periodOccupancyStats = useMemo(() => {
    const roomsToCount = orderedFilteredRooms.length > 0 ? orderedFilteredRooms : allRooms;
    const totalRooms = roomsToCount.length;
    if (totalRooms === 0 || daysList.length === 0) {
      return { daily: [], avgPercent: 0, todayPercent: 0, todayOccupied: 0, totalRooms: 0 };
    }

    let totalOccupiedSum = 0;
    let todayOccupied = 0;
    let todayPercent = 0;

    const daily = daysList.map((day) => {
      const assignedOccupied = roomsToCount.reduce(
        (acc, room) => acc + (occupiedRoomDaySet.has(`${room.id}:${day.ymd}`) ? 1 : 0),
        0,
      );
      const unassignedOccupied = unassignedBlocks.reduce((acc, b) => {
        if (b.status === "CANCELLED") return acc;
        if (selectedCategory !== "all" && b.roomTypeName !== selectedCategory) return acc;
        if (b.startDate <= day.ymd && b.endDate > day.ymd) return acc + 1;
        return acc;
      }, 0);
      const occupied = assignedOccupied + unassignedOccupied;

      const percent = Math.min(100, Math.round((occupied / totalRooms) * 100));
      totalOccupiedSum += Math.min(totalRooms, occupied);

      if (day.isToday) {
        todayOccupied = occupied;
        todayPercent = percent;
      }

      return {
        ymd: day.ymd,
        dayLabel: day.dayLabel,
        dateNum: day.dateNum,
        isToday: day.isToday,
        occupied,
        unassigned: unassignedOccupied,
        available: Math.max(0, totalRooms - occupied),
        percent,
      };
    });

    const avgPercent = Math.round(totalOccupiedSum / (totalRooms * daysList.length) * 100);

    return { daily, avgPercent, todayPercent, todayOccupied, totalRooms };
  }, [allRooms, orderedFilteredRooms, occupiedRoomDaySet, unassignedBlocks, selectedCategory, daysList]);

  // Navigation handlers with 1-day overlap (keeps current range length when stepping)
  const shiftTimelineBy = useCallback(
    (delta: number) => {
      setStartDate((prev) => addDaysYmd(prev, delta));
      setCustomEndDate((prev) => (prev ? addDaysYmd(prev, delta) : prev));
    },
    [],
  );
  const stepDays = Math.max(1, numDays - 1);
  const handlePrevStep = useCallback(() => shiftTimelineBy(-stepDays), [shiftTimelineBy, stepDays]);
  const handleNextStep = useCallback(() => shiftTimelineBy(stepDays), [shiftTimelineBy, stepDays]);
  const handlePrevDay = useCallback(() => shiftTimelineBy(-1), [shiftTimelineBy]);
  const handleNextDay = useCallback(() => shiftTimelineBy(1), [shiftTimelineBy]);
  const handleGoToday = useCallback(() => {
    setStartDate(todayYmd);
    if (viewMode === "custom") {
      setCustomEndDate(addDaysYmd(todayYmd, numDays - 1));
    }
  }, [todayYmd, viewMode, numDays]);

  const handleSelectStartDate = useCallback(
    (nextStart: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nextStart)) return;
      if (viewMode === "custom") {
        const currentEnd = endDate;
        if (nextStart > currentEnd) {
          setStartDate(nextStart);
          setCustomEndDate(nextStart);
          return;
        }
        const span = diffDaysYmd(nextStart, currentEnd) + 1;
        if (span > 31) {
          setStartDate(nextStart);
          setCustomEndDate(addDaysYmd(nextStart, 30));
          void showErrorAlert(
            "Giới hạn tối đa 31 ngày",
            "Kế hoạch phòng hiển thị tối đa 31 ngày mỗi lần rà soát. Hệ thống đã tự động điều chỉnh ngày kết thúc.",
          );
          return;
        }
        setStartDate(nextStart);
        setCustomEndDate(currentEnd);
      } else {
        setStartDate(nextStart);
      }
    },
    [viewMode, endDate],
  );

  const handleSelectEndDate = useCallback(
    (nextEnd: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nextEnd)) return;
      if (nextEnd < startDate) {
        setStartDate(nextEnd);
        setCustomEndDate(nextEnd);
        setViewMode("custom");
        return;
      }
      const span = diffDaysYmd(startDate, nextEnd) + 1;
      if (span > 31) {
        const clampedEnd = addDaysYmd(startDate, 30);
        setCustomEndDate(clampedEnd);
        setViewMode("custom");
        void showErrorAlert(
          "Giới hạn tối đa 31 ngày",
          "Kế hoạch phòng hiển thị tối đa 31 ngày mỗi lần rà soát. Hệ thống đã tự động điều chỉnh đến ngày.",
        );
        return;
      }
      setCustomEndDate(nextEnd);
      setViewMode("custom");
    },
    [startDate],
  );

  const handleSelectPresetMode = useCallback((mode: "week" | "biweek") => {
    setViewMode(mode);
    setCustomEndDate(null);
  }, []);

  // Keyboard navigation shortcuts (ArrowLeft / ArrowRight to step days, 'T' for today, 'W' for week/biweek)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (selectedBlock || placementModalOpen) return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (e.shiftKey) {
          handlePrevStep();
        } else {
          handlePrevDay();
        }
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (e.shiftKey) {
          handleNextStep();
        } else {
          handleNextDay();
        }
      } else if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        handleGoToday();
      } else if (e.key === "w" || e.key === "W") {
        e.preventDefault();
        setViewMode((v) => (v === "week" ? "biweek" : "week"));
      } else if (e.key === "?" || (e.shiftKey && e.key === "/")) {
        e.preventDefault();
        setIsKeyboardHelpOpen((prev) => !prev);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    selectedBlock,
    placementModalOpen,
    handlePrevStep,
    handleNextStep,
    handlePrevDay,
    handleNextDay,
    handleGoToday,
  ]);

  // Check-out action for a block -> redirects to Billing / Folio page to process
  const handleBlockCheckOut = useCallback(
    async (targetBlock: RoomPlanBlock) => {
      if (!targetBlock.guestStayId || !onCheckOutStay) return;
      const stayId = targetBlock.guestStayId;
      const roomNumber = targetBlock.roomNumber;
      await onCheckOutStay(stayId, roomNumber);
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetchPlan();
    },
    [onCheckOutStay, queryClient, hotelId, refetchPlan],
  );

  const handleDrawerCheckOut = async () => {
    if (!selectedBlock) return;
    await handleBlockCheckOut(selectedBlock);
  };

  // Check-in action for a pre-booked reservation block
  const handleBlockCheckIn = useCallback(
    async (
      targetBlock: RoomPlanBlock,
      options?: { forceSingleRoom?: boolean },
    ) => {
      // 1. Check if the assigned room currently has an un-checked-out STAY (Turnaround / Overstay conflict)
      const sameRoomBlocks = blocksByRoomId.get(targetBlock.roomId) || [];
      const activeStayOnSameRoom = sameRoomBlocks.find(
        (b) =>
          b.kind === "STAY" &&
          b.status !== "CHECKED_OUT" &&
          Boolean(b.guestStayId),
      );
      const targetRoomObj = allRooms.find((r) => r.id === targetBlock.roomId);
      const liveRoomStatus = (targetRoomObj?.status || "").toUpperCase();

      if (activeStayOnSameRoom && activeStayOnSameRoom.guestStayId) {
        const askConflict = await showConfirmDialog({
          icon: "warning",
          title: `Phòng ${targetBlock.roomNumber} đang có khách`,
          text: `${cleanBlockGuestName(activeStayOnSameRoom.guestName)} chưa trả phòng.`,
          confirmText: "Trả phòng khách cũ",
          cancelText: "Đổi phòng",
          reverseButtons: false,
        });
        if (askConflict.isConfirmed) {
          await handleBlockCheckOut(activeStayOnSameRoom);
          return;
        }
        setSelectedBlock(targetBlock);
        return;
      }

      if (liveRoomStatus === "OCCUPIED" || liveRoomStatus === "OVERDUE") {
        setSelectedBlock(targetBlock);
        return;
      }

      // 2. Check if the assigned room is waiting for housekeeping (PROCESSING / DIRTY)
      if (
        liveRoomStatus === "PROCESSING" ||
        liveRoomStatus === "DIRTY" ||
        liveRoomStatus === "CLEANING"
      ) {
        const askClean = await showConfirmDialog({
          icon: "question",
          title: `Phòng ${targetBlock.roomNumber} chờ dọn`,
          text: `Xác nhận đã sạch để nhận phòng cho ${cleanBlockGuestName(targetBlock.guestName)}.`,
          confirmText: "Đã sạch, nhận phòng",
          cancelText: "Đổi phòng",
          reverseButtons: false,
        });
        if (!askClean.isConfirmed) {
          setSelectedBlock(targetBlock);
          return;
        }
        try {
          await staffRoomsRepository.markRoomReady(hotelId, targetBlock.roomId, propRooms.find((r) => r.id === targetBlock.roomId)?.updatedAt);
          await invalidateHotelRealtimeQueries(queryClient, hotelId);
        } catch (cleanErr) {
          await showErrorAlert(
            "Không thể xác nhận phòng sạch",
            cleanErr instanceof Error
              ? cleanErr.message
              : "Đã có lỗi xảy ra khi mở khóa phòng chờ dọn.",
          );
          return;
        }
      }

      if (targetBlock.startDate > todayYmd) {
        const confirmEarly = await showConfirmDialog({
          icon: "warning",
          title: "Nhận phòng sớm?",
          html: formatEarlyCheckInConfirmHtml({
            guestName: targetBlock.guestName,
            roomNumber: targetBlock.roomNumber,
            scheduledDate: targetBlock.startDate,
            actualDate: todayYmd,
            isEarly: true,
          }),
          confirmText: "Nhận phòng sớm",
          cancelText: "Hủy bỏ",
        });
        if (!confirmEarly.isConfirmed) return;
      }

      setSelectedBlock(null);

      if (onCheckInReservation) {
        await onCheckInReservation(targetBlock, options);
        await invalidateHotelRealtimeQueries(queryClient, hotelId);
        void refetchPlan();
      } else if (onOpenCheckIn) {
        const targetRoom = allRooms.find((r) => r.id === targetBlock.roomId);
        if (targetRoom) {
          onOpenCheckIn(targetRoom, targetBlock.startDate);
        }
      }
    },
    [
      blocksByRoomId,
      propRooms,
      allRooms,
      handleBlockCheckOut,
      hotelId,
      queryClient,
      todayYmd,
      onCheckInReservation,
      refetchPlan,
      onOpenCheckIn,
    ],
  );

  // Open placement modal for accessible button
  const handleOpenPlacementModal = (block: RoomPlanBlock) => {
    if (isReadOnly) return;
    setPlacementSourceBlock(block);
    setPlacementTargetRoomId("");
    setPlacementTargetSwapResId("");
    setPlacementModalOpen(true);
  };

  // Drag and drop handlers
  const handleDragStart = (e: React.DragEvent, block: RoomPlanBlock) => {
    if (isReadOnly) {
      e.preventDefault();
      return;
    }
    setActiveDragRange(null);
    setDraftSelection(null);
    setActiveBlockResize(null);

    const effectiveResId = block.reservationId || block.guestStayId || block.id;
    if (!block.movable || !effectiveResId) {
      e.preventDefault();
      return;
    }

    const payload: DraggedReservationPayload = {
      blockId: block.id,
      reservationId: effectiveResId,
      fromRoomId: block.roomId || "",
      fromRoomNumber: block.roomNumber || "",
      isUnassigned: !block.roomId,
      roomTypeId: block.roomTypeId,
      roomTypeName: block.roomTypeName,
      guestName: block.guestName,
      startDate: block.startDate,
      endDate: block.endDate,
      expectedUpdatedAt: block.expectedUpdatedAt,
    };

    setDraggedBlock(payload);

    e.dataTransfer.setData("application/json", JSON.stringify(payload));
    e.dataTransfer.setData("text/plain", JSON.stringify(payload));
    e.dataTransfer.effectAllowed = "move";
  };

  const lastDragOverRef = useRef<{ roomId: string; dayYmd?: string }>({ roomId: "" });
  const dragOverRafRef = useRef<number | null>(null);

  const handleDragEnd = useCallback(() => {
    if (dragOverRafRef.current !== null) {
      cancelAnimationFrame(dragOverRafRef.current);
      dragOverRafRef.current = null;
    }
    lastDragOverRef.current = { roomId: "" };
    setDraggedBlock(null);
    setDragOverCellKey(null);
    setDragOverDayYmd(null);
  }, []);

  const handleDragOverCell = useCallback((e: React.DragEvent, cellKey: string, dayYmd?: string) => {
    if (isReadOnly) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";

    if (
      lastDragOverRef.current.roomId === cellKey &&
      lastDragOverRef.current.dayYmd === dayYmd
    ) {
      return;
    }

    lastDragOverRef.current = { roomId: cellKey, dayYmd };

    if (dragOverRafRef.current !== null) {
      cancelAnimationFrame(dragOverRafRef.current);
    }
    dragOverRafRef.current = requestAnimationFrame(() => {
      setDragOverCellKey(cellKey);
      setDragOverDayYmd(dayYmd ?? null);
    });
  }, [isReadOnly]);

  const handleDragLeaveCell = useCallback((_cellKey: string) => {
    // No-op to avoid state flickering when moving across cell boundaries within a room
  }, []);

  const handleDropOnRoom = async (e: React.DragEvent, targetRoom: RoomPlanRoom) => {
    if (isReadOnly) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    if (dragOverRafRef.current !== null) {
      cancelAnimationFrame(dragOverRafRef.current);
      dragOverRafRef.current = null;
    }
    lastDragOverRef.current = { roomId: "" };
    setDragOverCellKey(null);
    setDragOverDayYmd(null);
    setDraggedBlock(null);

    const rawData =
      e.dataTransfer.getData("application/json") ||
      e.dataTransfer.getData("text/plain");
    if (!rawData) return;

    let payload: DraggedReservationPayload;
    try {
      payload = JSON.parse(rawData);
    } catch {
      return;
    }

    const isUnassigned = Boolean(payload.isUnassigned || !payload.fromRoomId);
    if (!isUnassigned && payload.fromRoomId === targetRoom.id) return;

    // Không cho phép di chuyển hoặc gán phòng cho đơn đã kết thúc trong quá khứ
    if (payload.endDate <= todayYmd) {
      void showErrorAlert(
        "Đơn đặt phòng trong quá khứ",
        isUnassigned
          ? "Không thể gán phòng cho đơn đặt phòng đã kết thúc."
          : "Không thể đổi phòng cho lượt lưu trú đã kết thúc.",
      );
      return;
    }

    // Check if target room is locked/maintenance
    const isTargetLocked =
      targetRoom.status === "MAINTENANCE" ||
      targetRoom.status === "BLOCKED" ||
      targetRoom.status === "OUT_OF_SERVICE";
    if (isTargetLocked) {
      void showErrorAlert(
        "Phòng đang bị khóa",
        `Phòng ${targetRoom.roomNumber} chưa thể nhận khách.`,
      );
      return;
    }

    // Check same room type
    const sourceTypeId = payload.roomTypeId;
    const targetTypeId = targetRoom.roomTypeId;
    if (sourceTypeId && targetTypeId && sourceTypeId !== targetTypeId) {
      void showErrorAlert(
        isUnassigned ? "Không thể gán phòng khác loại" : "Không thể chuyển phòng khác loại",
        isUnassigned
          ? `Đơn đặt phòng thuộc hạng ${payload.roomTypeName || "khác"}, chỉ có thể gán vào phòng cùng hạng.`
          : `Đơn đặt phòng chỉ có thể chuyển giữa các phòng cùng loại (${payload.roomTypeName || "Hạng phòng"}).`,
      );
      return;
    }

    // Check if target room has conflict in that range
    const targetRoomBlocks = blocksByRoomId.get(targetRoom.id) || [];
    const conflictBlock = targetRoomBlocks.find(
      (b) => b.startDate < payload.endDate && b.endDate > payload.startDate,
    );

    if (conflictBlock) {
      if (conflictBlock.kind === "ROOM_BLOCK") {
        void showErrorAlert(
          "Phòng đang có lịch khóa",
          `Phòng ${targetRoom.roomNumber} có lịch khóa từ ${conflictBlock.startDate} đến ${conflictBlock.endDate}.`,
        );
        return;
      }

      if (isUnassigned) {
        void showErrorAlert(
          "Phòng đã có lịch",
          `Phòng ${targetRoom.roomNumber} đã có lịch từ ${conflictBlock.startDate} đến ${conflictBlock.endDate}. Vui lòng kéo thả vào phòng trống khác.`,
        );
        return;
      }

      const conflictResId = conflictBlock.reservationId || conflictBlock.guestStayId || conflictBlock.id;
      if (conflictBlock.movable && conflictResId) {
        // Offer swap
        const swapRes = await showConfirmDialog({
          title: "Hoán đổi phòng?",
          html: formatRoomSwapConfirmHtml({
            sourceGuest: payload.guestName,
            sourceRoom: payload.fromRoomNumber,
            sourceDates: `${payload.startDate} ➔ ${payload.endDate}`,
            sourceRoomType: payload.roomTypeName,
            targetGuest: conflictBlock.guestName,
            targetRoom: targetRoom.roomNumber,
            targetDates: `${conflictBlock.startDate} ➔ ${conflictBlock.endDate}`,
            targetRoomType: conflictBlock.roomTypeName,
          }),
          confirmText: "Hoán đổi phòng",
          cancelText: "Hủy bỏ",
        });

        if (swapRes.isConfirmed) {
          placementMutation.mutate({
            reservationId: payload.reservationId,
            targetRoomId: targetRoom.id,
            mode: "SWAP",
            expectedUpdatedAt: payload.expectedUpdatedAt,
            swapWithReservationId: conflictResId,
            swapExpectedUpdatedAt: conflictBlock.expectedUpdatedAt,
          });
        }
      } else {
        void showErrorAlert(
          "Phòng đang có khách lưu trú",
          `Phòng ${targetRoom.roomNumber} đang có lượt lưu trú trùng khoảng thời gian không thể di dời.`,
        );
      }
      return;
    }

    // Simple Move / Assign with dirty room warning (only when check-in is today or earlier)
    const isTodayOrPastMove = payload.startDate <= todayYmd;
    const isDirtyOrCleaning =
      isTodayOrPastMove &&
      (targetRoom.status === "PROCESSING" ||
        targetRoom.status === "DIRTY" ||
        targetRoom.status === "CLEANING" ||
        targetRoom.status === "INSPECTION");

    const dirtyStatusLabels: Record<string, string> = {
      PROCESSING: "chờ dọn dẹp",
      DIRTY: "chưa dọn",
      CLEANING: "đang dọn dẹp",
      INSPECTION: "chờ kiểm tra",
    };

    if (isUnassigned) {
      const assignRes = await showConfirmDialog({
        title: isDirtyOrCleaning
          ? `Gán vào P.${targetRoom.roomNumber} chờ dọn?`
          : `Gán phòng P.${targetRoom.roomNumber}?`,
        html: formatRoomMoveConfirmHtml({
          guestName: payload.guestName,
          fromRoom: "Chưa gán",
          toRoom: targetRoom.roomNumber,
          startDate: payload.startDate,
          endDate: payload.endDate,
          roomTypeName: payload.roomTypeName || targetRoom.roomTypeName,
          isDirtyOrCleaning,
          dirtyStatusLabel: dirtyStatusLabels[targetRoom.status] || "chờ dọn dẹp",
        }),
        confirmText: isDirtyOrCleaning ? "Vẫn gán phòng" : "Xác nhận gán",
        cancelText: "Hủy bỏ",
      });

      if (assignRes.isConfirmed) {
        assignRoomMutation.mutate({
          reservationId: payload.reservationId,
          roomId: targetRoom.id,
          expectedUpdatedAt: payload.expectedUpdatedAt,
          expectedRoomId: null,
        });
      }
      return;
    }

    const moveRes = await showConfirmDialog({
      title: isDirtyOrCleaning
        ? `Chuyển vào P.${targetRoom.roomNumber} chờ dọn?`
        : `Chuyển sang P.${targetRoom.roomNumber}?`,
      html: formatRoomMoveConfirmHtml({
        guestName: payload.guestName,
        fromRoom: payload.fromRoomNumber,
        toRoom: targetRoom.roomNumber,
        startDate: payload.startDate,
        endDate: payload.endDate,
        roomTypeName: payload.roomTypeName || targetRoom.roomTypeName,
        isDirtyOrCleaning,
        dirtyStatusLabel: dirtyStatusLabels[targetRoom.status] || "chờ dọn dẹp",
      }),
      confirmText: isDirtyOrCleaning ? "Vẫn chuyển phòng" : "Xác nhận chuyển",
      cancelText: "Hủy bỏ",
    });

    if (moveRes.isConfirmed) {
      placementMutation.mutate({
        reservationId: payload.reservationId,
        targetRoomId: targetRoom.id,
        mode: "MOVE",
        expectedUpdatedAt: payload.expectedUpdatedAt,
      });
    }
  };

  // Compatible rooms for placement modal
  const compatibleRoomsForPlacement = useMemo(() => {
    if (!placementSourceBlock) return [];
    return allRooms.filter((r) => {
      if (r.id === placementSourceBlock.roomId) return false;
      if (
        placementSourceBlock.roomTypeId &&
        r.roomTypeId &&
        placementSourceBlock.roomTypeId !== r.roomTypeId
      ) {
        return false;
      }
      return true;
    });
  }, [placementSourceBlock, allRooms]);

  // ── Draft Reservation State (Click / Drag horizontally to select dates, vertically to select multiple rooms) ──
  const [draftSelection, setDraftSelection] = useState<DraftBookingSelection | null>(null);
  const [activeDragRange, setActiveDragRange] = useState<ActiveDragRange | null>(null);
  const dragEndedAtRef = useRef<number>(0);
  const dragStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const hasDraggedRef = useRef<boolean>(false);
  const clickAnchorRef = useRef<{ room: RoomPlanRoom; ymd: string } | null>(null);

  // Active highlight date range from range drag, draft selection, or dragged reservation block
  const activeHighlightedDateRange = useMemo<{
    startDay: string;
    endDay: string;
  } | null>(() => {
    if (draftSelection) {
      return {
        startDay: draftSelection.startDay,
        endDay: draftSelection.endDay,
      };
    }
    if (activeDragRange) {
      const start =
        activeDragRange.anchorDay < activeDragRange.currentDay
          ? activeDragRange.anchorDay
          : activeDragRange.currentDay;
      const endCandidate =
        activeDragRange.anchorDay < activeDragRange.currentDay
          ? activeDragRange.currentDay
          : activeDragRange.anchorDay;
      return {
        startDay: start,
        endDay: addDaysYmd(endCandidate, 1),
      };
    }
    if (draggedBlock && dragOverCellKey) {
      return {
        startDay: draggedBlock.startDate,
        endDay: draggedBlock.endDate,
      };
    }
    return null;
  }, [draftSelection, activeDragRange, draggedBlock, dragOverCellKey]);

  const onOpenQuickReservationRef = useRef(onOpenQuickReservation);
  useEffect(() => {
    onOpenQuickReservationRef.current = onOpenQuickReservation;
  }, [onOpenQuickReservation]);

  const onOpenCheckInRef = useRef(onOpenCheckIn);
  useEffect(() => {
    onOpenCheckInRef.current = onOpenCheckIn;
  }, [onOpenCheckIn]);

  // Global mouseup to finalize range drag or trigger quick reservation on click
  useEffect(() => {
    if (isReadOnly || !activeDragRange) return;
    const handleGlobalMouseUp = async () => {
      dragEndedAtRef.current = Date.now();
      const wasDrag = hasDraggedRef.current;
      const clicked = clickAnchorRef.current;

      setActiveDragRange(null);
      clickAnchorRef.current = null;
      dragStartPosRef.current = null;
      hasDraggedRef.current = false;

      // Nếu chỉ là một cú click đơn (không kéo giữ)
      if (!wasDrag && clicked) {
        setDraftSelection(null);

        // Yêu cầu xác nhận / cảnh báo nếu phòng đang ở trạng thái Chờ dọn
        const isDirty =
          clicked.room.status === "PROCESSING" ||
          clicked.room.status === "DIRTY" ||
          clicked.room.status === "CLEANING" ||
          clicked.room.status === "INSPECTION";

        if (isDirty) {
          const confirm = await showConfirmDialog({
            title: "Xác nhận phòng đã sạch?",
            html: formatRoomDirtyWarningHtml({
              roomNames: `Phòng P.${clicked.room.roomNumber}`,
            }),
            confirmText: "Đã sạch, tiếp tục đặt",
            cancelText: "Hủy bỏ",
          });
          if (!confirm.isConfirmed) return;
        }

        const nextDay = addDaysYmd(clicked.ymd, 1);
        if (onOpenQuickReservationRef.current) {
          onOpenQuickReservationRef.current(clicked.room, clicked.ymd, nextDay);
        } else if (onOpenCheckInRef.current && clicked.ymd === todayYmd) {
          onOpenCheckInRef.current(clicked.room, clicked.ymd);
        } else {
          // Fallback nếu không có hàm mở modal
          setDraftSelection({
            roomId: clicked.room.id,
            roomNumber: clicked.room.roomNumber,
            room: clicked.room,
            rooms: [clicked.room],
            startDay: clicked.ymd,
            endDay: nextDay,
            nights: 1,
          });
        }
      }
    };
    window.addEventListener("mouseup", handleGlobalMouseUp);
    return () => {
      window.removeEventListener("mouseup", handleGlobalMouseUp);
    };
  }, [activeDragRange, todayYmd, isReadOnly]);

  // Press Escape to cancel draft selection
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDraftSelection(null);
        setActiveDragRange(null);
        setActiveDraftAdjust(null);
        setDraggedBlock(null);
        setDragOverCellKey(null);
        setDragOverDayYmd(null);
        clickAnchorRef.current = null;
        dragStartPosRef.current = null;
        hasDraggedRef.current = false;
        setActiveBlockResize(null);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Global click-outside to cancel draft selection cleanly when clicking outside the chart
  useEffect(() => {
    if (!draftSelection) return;
    const handleDocumentClick = (e: MouseEvent) => {
      // Ignore click synthesized immediately upon drag release (< 300ms)
      if (Date.now() - dragEndedAtRef.current < 300) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-tape-chart-container="true"]')) return;
      setDraftSelection(null);
      setActiveDragRange(null);
      setActiveDraftAdjust(null);
      clickAnchorRef.current = null;
      dragStartPosRef.current = null;
      hasDraggedRef.current = false;
    };
    const timer = setTimeout(() => {
      window.addEventListener("click", handleDocumentClick);
    }, 60);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("click", handleDocumentClick);
    };
  }, [draftSelection]);

  const handleStartDragRange = useCallback(
    (room: RoomPlanRoom, ymd: string, clientX?: number, clientY?: number) => {
      if (isReadOnly) return;
      // Clear block resize mode if any
      setActiveBlockResize(null);

      // Không cho phép bắt đầu giữ phòng từ các ngày trong quá khứ
      if (ymd < todayYmd) return;

      const isHardVeto =
        room.status === "MAINTENANCE" ||
        room.status === "BLOCKED" ||
        room.status === "OUT_OF_SERVICE";
      if (isHardVeto) return;

      const blocks = blocksByRoomId.get(room.id) || [];
      const isOccupied = blocks.some((b) => b.startDate <= ymd && b.endDate > ymd);
      if (isOccupied) return;

      // Xóa draft selection cũ nếu có
      setDraftSelection(null);

      dragStartPosRef.current =
        typeof clientX === "number" && typeof clientY === "number"
          ? { x: clientX, y: clientY }
          : null;
      hasDraggedRef.current = false;
      clickAnchorRef.current = { room, ymd };

      setActiveDragRange({
        anchorRoom: room,
        anchorDay: ymd,
        currentRoom: room,
        currentDay: ymd,
      });
    },
    [blocksByRoomId, todayYmd, isReadOnly],
  );

  const handleHoverDragDay = useCallback(
    (targetRoom: RoomPlanRoom, targetYmd: string, clientY?: number) => {
      if (isReadOnly || !activeDragRange) return;

      const anchorDay = activeDragRange.anchorDay;
      const anchorRoom = activeDragRange.anchorRoom;

      // Không cho phép bắt đầu hoặc giữ phòng đang bị khóa / bảo trì
      const isAnchorLocked =
        anchorRoom.status === "MAINTENANCE" ||
        anchorRoom.status === "BLOCKED" ||
        anchorRoom.status === "OUT_OF_SERVICE";
      if (isAnchorLocked) return;

      // 1. Kiểm tra ngưỡng kéo dọc thông minh (Smart Vertical Intent Threshold)
      // Nếu con trỏ chuột di chuyển dọc < 32px so với vị trí mousedown ban đầu,
      // khóa cứng phòng về anchorRoom để rung tay khi kéo ngang không bao giờ dính phòng khác.
      let effectiveRoom = targetRoom;
      if (dragStartPosRef.current && typeof clientY === "number") {
        const dy = Math.abs(clientY - dragStartPosRef.current.y);
        if (dy < 32) {
          effectiveRoom = anchorRoom;
        }
      }

      // Không cho phép chọn vào phòng đích nếu phòng đích bị khóa/bảo trì
      const isTargetLocked =
        effectiveRoom.status === "MAINTENANCE" ||
        effectiveRoom.status === "BLOCKED" ||
        effectiveRoom.status === "OUT_OF_SERVICE";
      if (isTargetLocked) {
        effectiveRoom = anchorRoom;
      }

      // Nếu đã kéo và con trỏ vẫn ở chính phòng & ngày hiện tại: bỏ qua để tránh render lặp
      if (
        hasDraggedRef.current &&
        activeDragRange.currentRoom.id === effectiveRoom.id &&
        activeDragRange.currentDay === targetYmd
      ) {
        return;
      }

      // Nếu vẫn ở chính ô bắt đầu và chưa từng kéo ra ngoài: bỏ qua
      if (
        effectiveRoom.id === anchorRoom.id &&
        targetYmd === anchorDay &&
        !hasDraggedRef.current
      ) {
        return;
      }

      // Xác nhận chuyển sang chế độ kéo nhiều ngày / nhiều phòng
      hasDraggedRef.current = true;

      // Không cho phép kéo lùi về các ngày trong quá khứ trước hôm nay
      const effectiveTargetYmd = targetYmd < todayYmd ? todayYmd : targetYmd;

      // 2. Horizontal date range calculation (bắt đầu tối thiểu từ todayYmd)
      let start = anchorDay;
      let end = addDaysYmd(effectiveTargetYmd, 1);

      if (effectiveTargetYmd < anchorDay) {
        start = effectiveTargetYmd;
        end = addDaysYmd(anchorDay, 1);
      }

      if (start < todayYmd) {
        start = todayYmd;
      }

      // Check collision on the anchor room
      const anchorBlocks = blocksByRoomId.get(anchorRoom.id) || [];
      if (targetYmd >= anchorDay) {
        const collidingBlock = anchorBlocks
          .filter((b) => b.startDate >= anchorDay && b.startDate < end && b.status !== "CANCELLED")
          .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
        if (collidingBlock) {
          end = collidingBlock.startDate;
        }
      } else {
        const collidingBlock = anchorBlocks
          .filter((b) => b.endDate > start && b.endDate <= anchorDay && b.status !== "CANCELLED")
          .sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
        if (collidingBlock) {
          start = collidingBlock.endDate;
        }
      }

      if (end <= start) {
        end = addDaysYmd(start, 1);
      }

      const nights = calculateNights(start, end);

      // 3. Vertical room range calculation (Khóa cứng phạm vi cùng hạng phòng - Category Lock)
      const anchorCat = anchorRoom.roomTypeName || "Hạng phòng khác";
      const catRooms = roomsByCategory.find(([c]) => c === anchorCat)?.[1] || [anchorRoom];
      const anchorIdx = catRooms.findIndex((r) => r.id === anchorRoom.id);
      let targetIdx = catRooms.findIndex((r) => r.id === effectiveRoom.id);

      let selectedRooms: RoomPlanRoom[] = [anchorRoom];

      if (anchorIdx !== -1) {
        if (targetIdx === -1) {
          // Con trỏ di chuyển ra ngoài hạng phòng: xác định xem đang ở trên hay ở dưới
          const anchorOverallIdx = orderedFilteredRooms.findIndex((r) => r.id === anchorRoom.id);
          const targetOverallIdx = orderedFilteredRooms.findIndex((r) => r.id === effectiveRoom.id);
          if (targetOverallIdx !== -1 && anchorOverallIdx !== -1) {
            if (targetOverallIdx > anchorOverallIdx) {
              // Ở bên dưới -> giới hạn tối đa đến phòng cuối cùng của hạng phòng này
              targetIdx = catRooms.length - 1;
            } else {
              // Ở bên trên -> giới hạn tối đa đến phòng đầu tiên của hạng phòng này
              targetIdx = 0;
            }
          } else {
            targetIdx = anchorIdx;
          }
        }

        const minIdx = Math.min(anchorIdx, targetIdx);
        const maxIdx = Math.max(anchorIdx, targetIdx);
        const candidateRooms = catRooms.slice(minIdx, maxIdx + 1);

        // Lọc bỏ phòng bảo trì hoặc bị trùng lịch đặt trong khoảng [start, end)
        selectedRooms = candidateRooms.filter((candRoom) => {
          const isCandLocked =
            candRoom.status === "MAINTENANCE" ||
            candRoom.status === "BLOCKED" ||
            candRoom.status === "OUT_OF_SERVICE";
          if (isCandLocked) return false;

          if (candRoom.id === anchorRoom.id) return true;
          const rBlocks = blocksByRoomId.get(candRoom.id) || [];
          const isColliding = rBlocks.some(
            (b) => b.startDate < end && b.endDate > start && b.status !== "CANCELLED",
          );
          return !isColliding;
        });

        if (selectedRooms.length === 0) {
          selectedRooms = [anchorRoom];
        }
      }

      setActiveDragRange((prev) =>
        prev
          ? {
              ...prev,
              currentRoom: effectiveRoom,
              currentDay: targetYmd,
            }
          : null,
      );

      setDraftSelection({
        roomId: anchorRoom.id,
        roomNumber: anchorRoom.roomNumber,
        room: anchorRoom,
        rooms: selectedRooms,
        startDay: start,
        endDay: end,
        nights,
      });
    },
    [
      activeDragRange,
      blocksByRoomId,
      roomsByCategory,
      orderedFilteredRooms,
      todayYmd,
      isReadOnly,
    ],
  );

  // Global pointermove for active range drag across horizontal (days) and vertical (rooms)
  useEffect(() => {
    if (isReadOnly || !activeDragRange) return;

    let rangeRafId: number | null = null;
    let lastClientX = 0;
    let lastClientY = 0;

    const handlePointerMoveRange = (e: MouseEvent | PointerEvent) => {
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      if (rangeRafId !== null) return;

      rangeRafId = requestAnimationFrame(() => {
        rangeRafId = null;

        // Chỉ kích hoạt chế độ kéo nếu con trỏ chuột di chuyển đáng kể (> 8px)
        if (dragStartPosRef.current && !hasDraggedRef.current) {
          const dx = Math.abs(lastClientX - dragStartPosRef.current.x);
          const dy = Math.abs(lastClientY - dragStartPosRef.current.y);
          if (dx < 8 && dy < 8) {
            return;
          }
        }

        const elements = document.elementsFromPoint(lastClientX, lastClientY);
        const cell = elements.find((el) => el.getAttribute?.("data-cell-day") === "true") as HTMLElement | undefined;
        const targetDay = cell?.getAttribute("data-day-ymd");

        const rowEl = elements.find((el) => el.getAttribute?.("data-room-row") === "true") as HTMLElement | undefined;
        const targetRoomId = rowEl?.getAttribute("data-room-id");

        if (targetDay) {
          let targetRoom = activeDragRange.anchorRoom;
          if (targetRoomId) {
            const foundRoom = orderedFilteredRooms.find((r) => r.id === targetRoomId);
            if (foundRoom) {
              targetRoom = foundRoom;
            }
          }
          handleHoverDragDay(targetRoom, targetDay, lastClientY);
        }
      });
    };

    window.addEventListener("mousemove", handlePointerMoveRange);
    return () => {
      if (rangeRafId !== null) {
        cancelAnimationFrame(rangeRafId);
      }
      window.removeEventListener("mousemove", handlePointerMoveRange);
    };
  }, [activeDragRange, handleHoverDragDay, orderedFilteredRooms, isReadOnly]);

  const handleAdjustDraftDays = useCallback(
    (delta: number) => {
      if (isReadOnly || !draftSelection) return;
      if (delta < 0) {
        if (draftSelection.nights <= 1) return;
        const newEnd = addDaysYmd(draftSelection.endDay, -1);
        const nights = calculateNights(draftSelection.startDay, newEnd);
        setDraftSelection({
          ...draftSelection,
          endDay: newEnd,
          nights,
        });
      } else {
        const candidateEnd = addDaysYmd(draftSelection.endDay, 1);
        const conflictRoom = draftSelection.rooms.find((r) => {
          const blocks = blocksByRoomId.get(r.id) || [];
          return blocks.some(
            (b) => b.startDate <= draftSelection.endDay && b.endDate > draftSelection.endDay,
          );
        });

        if (conflictRoom) {
          void showErrorAlert(
            "Không thể kéo dài thêm",
            `Phòng P.${conflictRoom.roomNumber} đã có lượt đặt trước hoặc đang có khách lưu trú vào ngày tiếp theo.`,
          );
          return;
        }

        const nights = calculateNights(draftSelection.startDay, candidateEnd);
        setDraftSelection({
          ...draftSelection,
          endDay: candidateEnd,
          nights,
        });
      }
    },
    [draftSelection, blocksByRoomId],
  );

  const handleConfirmDraft = useCallback(
    async (draft: DraftBookingSelection) => {
      if (isReadOnly) return;
      // Yêu cầu xác nhận / cảnh báo dọn phòng trước khi đặt nếu check-in hôm nay (hoặc trước đó) và phòng đang chờ dọn
      const dirtyRooms =
        draft.startDay <= todayYmd
          ? draft.rooms.filter(
              (r) =>
                r.status === "PROCESSING" ||
                r.status === "DIRTY" ||
                r.status === "CLEANING" ||
                r.status === "INSPECTION",
            )
          : [];

      if (dirtyRooms.length > 0) {
        const confirm = await showConfirmDialog({
          title: "Xác nhận phòng đã sạch?",
          html: formatRoomDirtyWarningHtml({
            roomNames: dirtyRooms.map((r) => `P.${r.roomNumber}`),
          }),
          confirmText: "Đã sạch, tiếp tục đặt",
          cancelText: "Hủy bỏ",
        });
        if (!confirm.isConfirmed) return;
      }

      if (draft.rooms.length > 1 && onOpenBulkReservation) {
        onOpenBulkReservation(draft.rooms, draft.startDay, draft.endDay);
      } else if (onOpenQuickReservation) {
        onOpenQuickReservation(draft.room, draft.startDay, draft.endDay);
      } else if (onOpenCheckIn && draft.startDay === todayYmd) {
        onOpenCheckIn(draft.room, draft.startDay);
      } else {
        void showSuccessAlert(
          "Đã chọn khoảng lưu trú",
          draft.rooms.length > 1
            ? `${draft.rooms.length} phòng · ${draft.startDay}–${draft.endDay} · ${draft.nights} đêm`
            : `P.${draft.roomNumber} · ${draft.startDay}–${draft.endDay} · ${draft.nights} đêm`,
        );
      }
      setDraftSelection(null);
    },
    [onOpenBulkReservation, onOpenQuickReservation, onOpenCheckIn, todayYmd, isReadOnly],
  );

  const handleCancelDraft = useCallback(() => {
    setDraftSelection(null);
    setActiveDragRange(null);
    setActiveDraftAdjust(null);
    clickAnchorRef.current = null;
    dragStartPosRef.current = null;
    hasDraggedRef.current = false;
  }, []);

  const handleBlockDraft = useCallback(
    async (draft: DraftBookingSelection) => {
      if (isReadOnly || !canManageRooms || !propOnBlockDraft) return;
      setDraftSelection(null);
      setActiveDragRange(null);
      setActiveDraftAdjust(null);
      clickAnchorRef.current = null;
      dragStartPosRef.current = null;
      hasDraggedRef.current = false;
      await propOnBlockDraft(draft.rooms, draft.startDay, draft.endDay);
    },
    [isReadOnly, canManageRooms, propOnBlockDraft],
  );

  // ── Active Draft Booking Adjust Engine (Kéo dài/thu ngắn ngày, thêm/bớt phòng, hoặc di chuyển sau khi thả) ──
  const activeDraftAdjustRef = useRef<ActiveDraftAdjust | null>(null);
  useEffect(() => {
    activeDraftAdjustRef.current = activeDraftAdjust;
  }, [activeDraftAdjust]);

  const handleStartDraftAdjust = useCallback(
    (mode: "days" | "rooms" | "both" | "move", e: React.MouseEvent) => {
      if (isReadOnly || !draftSelection) return;
      e.preventDefault();
      e.stopPropagation();

      const initialAdjust: ActiveDraftAdjust = {
        mode,
        anchorRoom: draftSelection.room,
        anchorDay: draftSelection.startDay,
        initialRooms: draftSelection.rooms,
        initialStartDay: draftSelection.startDay,
        initialEndDay: draftSelection.endDay,
        initialNights: draftSelection.nights,
        startPos: { x: e.clientX, y: e.clientY },
      };

      activeDraftAdjustRef.current = initialAdjust;
      setActiveDraftAdjust(initialAdjust);

      document.body.style.cursor =
        mode === "days"
          ? "col-resize"
          : mode === "rooms"
            ? "row-resize"
            : mode === "both"
              ? "nwse-resize"
              : "grabbing";
      document.body.style.userSelect = "none";
    },
    [draftSelection, isReadOnly],
  );

  useEffect(() => {
    if (isReadOnly || !activeDraftAdjust) return;

    let adjustRafId: number | null = null;
    let lastClientX = 0;
    let lastClientY = 0;

    const handlePointerMoveAdjust = (e: MouseEvent | PointerEvent) => {
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      if (adjustRafId !== null) return;

      adjustRafId = requestAnimationFrame(() => {
        adjustRafId = null;
        const currentAdjust = activeDraftAdjustRef.current;
        if (!currentAdjust) return;

        const elements = document.elementsFromPoint(lastClientX, lastClientY);
        const cell = elements.find((el) => el.getAttribute?.("data-cell-day") === "true") as HTMLElement | undefined;
        const targetDay = cell?.getAttribute("data-day-ymd");

        const rowEl = elements.find((el) => el.getAttribute?.("data-room-row") === "true") as HTMLElement | undefined;
        const targetRoomId = rowEl?.getAttribute("data-room-id");

        const targetRoom = targetRoomId ? orderedFilteredRooms.find((r) => r.id === targetRoomId) : undefined;

        setDraftSelection((prev) => {
          if (!prev) return null;
          let nextRooms = prev.rooms;
          let nextStart = prev.startDay;
          let nextEnd = prev.endDay;

          // 1. Adjusting Days (horizontal drag)
          if ((currentAdjust.mode === "days" || currentAdjust.mode === "both") && targetDay) {
            const effectiveTargetDay = targetDay < todayYmd ? todayYmd : targetDay;
            let candidateEnd = addDaysYmd(effectiveTargetDay, 1);
            if (candidateEnd <= currentAdjust.initialStartDay) {
              candidateEnd = addDaysYmd(currentAdjust.initialStartDay, 1);
            }

            // Check collision against all current selected rooms
            for (const r of nextRooms) {
              const rBlocks = blocksByRoomId.get(r.id) || [];
              const colliding = rBlocks
                .filter((b) => b.startDate >= currentAdjust.initialStartDay && b.startDate < candidateEnd)
                .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
              if (colliding && colliding.startDate < candidateEnd) {
                candidateEnd = colliding.startDate;
              }
            }

            if (candidateEnd <= currentAdjust.initialStartDay) {
              candidateEnd = addDaysYmd(currentAdjust.initialStartDay, 1);
            }
            nextStart = currentAdjust.initialStartDay;
            nextEnd = candidateEnd;
          }

          // 2. Adjusting Rooms (vertical drag strictly scoped to anchor room's category)
          if ((currentAdjust.mode === "rooms" || currentAdjust.mode === "both") && targetRoom) {
            const anchorCat = currentAdjust.anchorRoom.roomTypeName || "Hạng phòng khác";
            const catRooms = roomsByCategory.find(([c]) => c === anchorCat)?.[1] || [currentAdjust.anchorRoom];
            const anchorIdx = catRooms.findIndex((r) => r.id === currentAdjust.anchorRoom.id);
            let targetIdx = catRooms.findIndex((r) => r.id === targetRoom.id);

            if (anchorIdx !== -1) {
              if (targetIdx === -1) {
                targetIdx = anchorIdx;
              }

              const minIdx = Math.min(anchorIdx, targetIdx);
              const maxIdx = Math.max(anchorIdx, targetIdx);

              const candidateRooms = catRooms
                .slice(minIdx, maxIdx + 1)
                .filter((cand) => {
                  const isCandLocked =
                    cand.status === "MAINTENANCE" ||
                    cand.status === "BLOCKED" ||
                    cand.status === "OUT_OF_SERVICE";
                  if (isCandLocked) return false;
                  if (cand.id === currentAdjust.anchorRoom.id) return true;
                  const rBlocks = blocksByRoomId.get(cand.id) || [];
                  return !rBlocks.some((b) => b.startDate < nextEnd && b.endDate > nextStart);
                });

              if (candidateRooms.length > 0) {
                nextRooms = candidateRooms;
              }
            }
          }

          // 3. Move Entire Selection (translation within same category)
          if (currentAdjust.mode === "move" && targetDay && targetRoom) {
            const anchorCat = currentAdjust.anchorRoom.roomTypeName || "Hạng phòng khác";
            const catRooms = roomsByCategory.find(([c]) => c === anchorCat)?.[1] || [currentAdjust.anchorRoom];
            const effectiveTargetDay = targetDay < todayYmd ? todayYmd : targetDay;
            const newStart = effectiveTargetDay;
            const newEnd = addDaysYmd(newStart, currentAdjust.initialNights);

            const targetRoomIdx = catRooms.findIndex((r) => r.id === targetRoom.id);
            if (targetRoomIdx !== -1) {
              const roomCount = currentAdjust.initialRooms.length;
              const shiftedCandidates = catRooms
                .slice(targetRoomIdx, targetRoomIdx + roomCount)
                .filter((cand) => {
                  const isCandLocked =
                    cand.status === "MAINTENANCE" ||
                    cand.status === "BLOCKED" ||
                    cand.status === "OUT_OF_SERVICE";
                  if (isCandLocked) return false;
                  const rBlocks = blocksByRoomId.get(cand.id) || [];
                  return !rBlocks.some((b) => b.startDate < newEnd && b.endDate > newStart);
                });

              if (shiftedCandidates.length === roomCount) {
                nextRooms = shiftedCandidates;
                nextStart = newStart;
                nextEnd = newEnd;
              }
            }
          }

          const nights = calculateNights(nextStart, nextEnd);
          return {
            ...prev,
            roomId: nextRooms[0]?.id ?? prev.roomId,
            roomNumber: nextRooms[0]?.roomNumber ?? prev.roomNumber,
            room: nextRooms[0] ?? prev.room,
            rooms: nextRooms,
            startDay: nextStart,
            endDay: nextEnd,
            nights,
          };
        });
      });
    };

    const handlePointerUpAdjust = () => {
      activeDraftAdjustRef.current = null;
      setActiveDraftAdjust(null);
      dragEndedAtRef.current = Date.now();
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    window.addEventListener("mousemove", handlePointerMoveAdjust);
    window.addEventListener("mouseup", handlePointerUpAdjust);

    return () => {
      if (adjustRafId !== null) {
        cancelAnimationFrame(adjustRafId);
      }
      window.removeEventListener("mousemove", handlePointerMoveAdjust);
      window.removeEventListener("mouseup", handlePointerUpAdjust);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [
    activeDraftAdjust,
    todayYmd,
    orderedFilteredRooms,
    roomsByCategory,
    blocksByRoomId,
    collapsedCategories,
    isReadOnly,
  ]);

  // ── Active Booking Resize Engine (Kéo dài gia hạn lưu trú & đổi ngày đặt phòng) ──
  const activeBlockResizeRef = useRef<ActiveBlockResize | null>(null);
  useEffect(() => {
    activeBlockResizeRef.current = activeBlockResize;
  }, [activeBlockResize]);
  const isBlockResizingMovedRef = useRef<boolean>(false);

  // Extend stay mutation
  const extendStayMutation = useMutation({
    ...roomPlanScope.mutations.extendStay.options(),
    onSuccess: async (_, vars) => {
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetchPlan();
      if (onRefresh) onRefresh();
      await showSuccessAlert(
        "Gia hạn lưu trú thành công",
        `Đã gia hạn lưu trú đến ngày ${vars.newEndDate}.`,
      );
    },
    onError: (err: Error) => {
      const msg = err instanceof Error ? err.message : "Không thể gia hạn lưu trú. Vui lòng thử lại.";
      void showErrorAlert("Lỗi gia hạn", msg);
    },
  });

  // Update reservation dates mutation
  const updateReservationDatesMutation = useMutation({
    ...roomPlanScope.mutations.updateReservationDates.options(),
    onSuccess: async (_, vars) => {
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetchPlan();
      if (onRefresh) onRefresh();
      await showSuccessAlert(
        "Cập nhật ngày thành công",
        `Đã điều chỉnh lịch đặt phòng từ ${vars.startDate} đến ${vars.endDate}.`,
      );
    },
    onError: (err: Error) => {
      const msg = err instanceof Error ? err.message : "Không thể đổi ngày đặt phòng. Vui lòng thử lại.";
      void showErrorAlert("Lỗi đổi ngày", msg);
    },
  });

  const handlePointerMoveBlockResize = useCallback(
    (e: MouseEvent | PointerEvent) => {
      const current = activeBlockResizeRef.current;
      if (!current) return;
      isBlockResizingMovedRef.current = true;

      // Penetrate overlays using elementsFromPoint to reliably find underlying day cell
      const elements = document.elementsFromPoint(e.clientX, e.clientY);
      const cell = elements.find((el) => el.getAttribute?.("data-cell-day") === "true") as HTMLElement | undefined;
      let targetDay = cell?.getAttribute("data-day-ymd");

      // Robust fallback: if cursor is above/below the row or past edges, match column by e.clientX
      if (!targetDay) {
        const headerCells = Array.from(
          document.querySelectorAll<HTMLElement>('[data-header-day="true"]'),
        );
        if (headerCells.length > 0) {
          const firstRect = headerCells[0].getBoundingClientRect();
          const lastRect = headerCells[headerCells.length - 1].getBoundingClientRect();
          if (e.clientX <= firstRect.left) {
            targetDay = headerCells[0].getAttribute("data-day-ymd") || undefined;
          } else if (e.clientX >= lastRect.right) {
            targetDay = headerCells[headerCells.length - 1].getAttribute("data-day-ymd") || undefined;
          } else {
            const matched = headerCells.find((el) => {
              const r = el.getBoundingClientRect();
              return e.clientX >= r.left && e.clientX <= r.right;
            });
            targetDay = matched?.getAttribute("data-day-ymd") || undefined;
          }
        }
      }

      if (!targetDay) return;

      const block = current.block;
      const direction = current.direction;
      const otherBlocks = (blocksByRoomId.get(block.roomId) || []).filter(
        (b) => b.id !== block.id,
      );

      let newStart = current.currentGhostStartDay;
      let newEnd = current.currentGhostEndDay;
      let warning: string | null = null;

      if (direction === "end") {
        let candidateEnd = addDaysYmd(targetDay, 1);
        // Không cho phép co về quá khứ; chỉ cho phép kéo dài ra các ngày tương lai
        const minEnd =
          block.endDate > addDaysYmd(todayYmd, 1)
            ? block.endDate
            : addDaysYmd(todayYmd, 1);
        if (candidateEnd < minEnd) {
          candidateEnd = minEnd;
        }

        // Clamp at next block's startDate on the same room (chỉ xét các đơn bắt đầu từ hoặc sau block.endDate)
        const nextBlocks = otherBlocks
          .filter((b) => b.startDate >= block.endDate)
          .sort((a, b) => a.startDate.localeCompare(b.startDate));

        if (nextBlocks.length > 0) {
          const firstNext = nextBlocks[0];
          if (candidateEnd > firstNext.startDate) {
            candidateEnd = firstNext.startDate;
            warning = `Chạm đơn của ${firstNext.guestName} từ ${firstNext.startDate}`;
          }
        }

        newEnd = candidateEnd;
      } else if (direction === "start") {
        let candidateStart = targetDay;
        // Không cho phép dời ngày nhận phòng về trước hôm nay
        if (candidateStart < todayYmd) {
          candidateStart = todayYmd;
          warning = "Không thể dời ngày nhận phòng về trước hôm nay";
        }
        const maxStart = addDaysYmd(block.endDate, -1);
        if (candidateStart > maxStart) {
          candidateStart = maxStart;
        }

        // Clamp at previous block's endDate on the same room
        const prevBlocks = otherBlocks
          .filter((b) => b.endDate <= block.startDate)
          .sort((a, b) => b.endDate.localeCompare(a.endDate));

        if (prevBlocks.length > 0) {
          const firstPrev = prevBlocks[0];
          if (candidateStart < firstPrev.endDate) {
            candidateStart = firstPrev.endDate;
            warning = `Chạm đơn của ${firstPrev.guestName} đến ${firstPrev.endDate}`;
          }
        }

        newStart = candidateStart;
      }

      const nights = calculateNights(newStart, newEnd);
      const diffNights = nights - current.initialNights;

      if (
        newStart !== current.currentGhostStartDay ||
        newEnd !== current.currentGhostEndDay ||
        warning !== current.conflictWarning
      ) {
        const updated: ActiveBlockResize = {
          ...current,
          currentGhostStartDay: newStart,
          currentGhostEndDay: newEnd,
          nights,
          diffNights,
          conflictWarning: warning,
        };
        activeBlockResizeRef.current = updated;
        setActiveBlockResize(updated);
      }
    },
    [blocksByRoomId, todayYmd],
  );

  const handleGlobalBlockResizeMouseUp = useCallback(async () => {
    document.body.style.cursor = "";
    document.body.style.userSelect = "";

    const resizeData = activeBlockResizeRef.current;
    setActiveBlockResize(null);
    activeBlockResizeRef.current = null;
    if (!resizeData || !isBlockResizingMovedRef.current) return;

    const { block, direction, currentGhostStartDay, currentGhostEndDay, nights, diffNights } = resizeData;

    // Check if dates actually changed
    const hasChanged =
      (direction === "end" && currentGhostEndDay !== block.endDate) ||
      (direction === "start" && currentGhostStartDay !== block.startDate);

    if (!hasChanged) return;

    // Handle Stay / Overdue: Extend Stay
    if (block.kind === "STAY" || block.status === "OVERDUE") {
      const stayId = block.guestStayId || block.reservationId;
      if (!stayId) return;

      const rate = block.nightlyRate || 0;
      const additionalCost = diffNights > 0 ? rate * diffNights : 0;

      const confirmRes = await showConfirmDialog({
        title: `Gia hạn P.${block.roomNumber}?`,
        icon: "question",
        html: formatExtendStayConfirmHtml({
          roomNumber: block.roomNumber,
          guestName: block.guestName,
          oldEndDate: block.endDate,
          newEndDate: currentGhostEndDay,
          diffNights,
          totalNights: nights,
          nightlyRate: rate,
          additionalCost,
        }),
        confirmText: "Xác nhận gia hạn",
        cancelText: "Hủy bỏ",
      });

      if (confirmRes.isConfirmed) {
        extendStayMutation.mutate({
          stayId,
          plannedCheckOutAt: `${currentGhostEndDay}T12:00:00+07:00`,
          newEndDate: currentGhostEndDay,
        });
      }
      return;
    }

    // Handle Reservation: Adjust Dates
    if (block.kind === "RESERVATION" && block.reservationId) {
      const confirmRes = await showConfirmDialog({
        title: `Đổi ngày P.${block.roomNumber}?`,
        icon: "question",
        html: formatAdjustReservationDatesConfirmHtml({
          roomNumber: block.roomNumber,
          guestName: block.guestName,
          oldStartDate: block.startDate,
          newStartDate: currentGhostStartDay,
          oldEndDate: block.endDate,
          newEndDate: currentGhostEndDay,
          totalNights: nights,
          diffNights,
        }),
        confirmText: "Xác nhận đổi ngày",
        cancelText: "Hủy bỏ",
      });

      if (confirmRes.isConfirmed) {
        updateReservationDatesMutation.mutate({
          reservationId: block.reservationId,
          startDate: currentGhostStartDay,
          endDate: currentGhostEndDay,
          expectedUpdatedAt: block.expectedUpdatedAt,
        });
      }
    }
  }, [extendStayMutation, updateReservationDatesMutation]);

  const onPointerMoveBlockResizeRef = useRef(handlePointerMoveBlockResize);
  useEffect(() => {
    onPointerMoveBlockResizeRef.current = handlePointerMoveBlockResize;
  }, [handlePointerMoveBlockResize]);

  const onGlobalBlockResizeMouseUpRef = useRef(handleGlobalBlockResizeMouseUp);
  useEffect(() => {
    onGlobalBlockResizeMouseUpRef.current = handleGlobalBlockResizeMouseUp;
  }, [handleGlobalBlockResizeMouseUp]);

  // Active Block Resize event listener management (Stable single-point attachment)
  useEffect(() => {
    if (!activeBlockResize) return;

    const onMove = (e: MouseEvent) => {
      onPointerMoveBlockResizeRef.current(e);
    };
    const onUp = () => {
      void onGlobalBlockResizeMouseUpRef.current();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);

    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [Boolean(activeBlockResize)]);

  const handleStartBlockResize = useCallback(
    (block: RoomPlanBlock, direction: "start" | "end", e: React.MouseEvent) => {
      if (isReadOnly) return;
      e.preventDefault();
      e.stopPropagation();

      // Clear draft selection so it doesn't linger or collide
      setDraftSelection(null);
      setActiveDragRange(null);

      isBlockResizingMovedRef.current = false;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const initialNights = block.nights;
      const initialResize: ActiveBlockResize = {
        block,
        direction,
        currentGhostStartDay: block.startDate,
        currentGhostEndDay: block.endDate,
        nights: initialNights,
        initialNights,
        diffNights: 0,
        conflictWarning: null,
      };
      activeBlockResizeRef.current = initialResize;
      setActiveBlockResize(initialResize);
    },
    [isReadOnly],
  );

  // Adjacent room reservations context (prior & next bookings) for fast extension / move decisions
  const roomContextInfo = useMemo(() => {
    if (!selectedBlock) return null;
    const roomBlocks = (blocksByRoomId.get(selectedBlock.roomId) || [])
      .filter((b) => b.id !== selectedBlock.id && b.status !== "CANCELLED")
      .sort((a, b) => a.startDate.localeCompare(b.startDate));

    const prior = [...roomBlocks]
      .reverse()
      .find((b) => b.endDate <= selectedBlock.startDate);

    const next = roomBlocks.find((b) => b.startDate >= selectedBlock.endDate);

    return { prior, next };
  }, [selectedBlock, blocksByRoomId]);

  const timelineViewActions = (
    <div className="flex shrink-0 items-center gap-1 ml-auto">
      <button
        type="button"
        onClick={toggleCompactMode}
        aria-pressed={compactMode}
        className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
          compactMode
            ? "border-emerald-300 bg-emerald-50 text-emerald-800 font-bold"
            : "border-slate-200 bg-white hover:bg-slate-100 text-slate-700"
        }`}
        title={compactMode ? "Đang hiển thị mật độ gọn (nhấn để về chuẩn)" : "Thu gọn chiều cao dòng để xem được nhiều phòng hơn"}
      >
        Gọn
      </button>
      <button
        type="button"
        onClick={togglePrioritizeActive}
        aria-pressed={prioritizeActive}
        className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
          prioritizeActive
            ? "border-emerald-300 bg-emerald-50 text-emerald-800 font-bold"
            : "border-slate-200 bg-white hover:bg-slate-100 text-slate-700"
        }`}
        title={prioritizeActive ? "Đang đưa phòng quá hạn, chưa gán và có lịch lên đầu" : "Đưa hạng phòng quá hạn, chưa gán phòng và có lịch lên trên cùng"}
      >
        Ưu tiên
      </button>
      {roomsByCategory.length > 1 && (
        <>
          <button
            type="button"
            onClick={expandActiveCategoriesOnly}
            className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 px-2.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            title="Thu gọn các hạng phòng trống, chỉ mở nhóm có lịch hoặc đơn chưa gán phòng trong kỳ"
          >
            Mở có lịch
          </button>
          <button
            type="button"
            onClick={toggleAllCategories}
            className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 px-2.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            title={allCollapsed ? "Mở rộng tất cả hạng phòng" : "Thu gọn tất cả hạng phòng"}
          >
            {allCollapsed ? "Mở rộng" : "Thu gọn"}
          </button>
        </>
      )}
      {!sharedToolbar && <button
        type="button"
        onClick={() => setIsKeyboardHelpOpen(true)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 transition cursor-pointer"
        title="Trợ giúp phím tắt & thao tác (?)"
        aria-label="Trợ giúp phím tắt & thao tác"
      >
        <VsIcon name="help_outline" className="text-base" />
      </button>}
    </div>
  );

  return (
    <div ref={workspaceRef} style={{ height: workspaceHeight ?? "calc(100dvh - 112px)" }} className="flex min-h-0 flex-col gap-1" data-tape-chart-container="true">
      {/* ── Top Control & Smart Filter Bar (Max 2 low-profile rows) ── */}
      <div className="shrink-0 rounded-xl border border-slate-200/90 bg-white shadow-xs">
        {/* Row 1: Unified Timeline Navigation, Period Span, Live KPIs & Primary CTA */}
        <div aria-label="Điều hướng và thao tác lịch phòng" className="flex flex-nowrap items-center justify-between gap-2 px-2 py-1 border-b border-slate-100 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Left: Unified Timeline Pod + View Span Switch */}
          <div className="flex flex-nowrap shrink-0 items-center gap-2">
            {/* Unified View Mode Switcher (Gantt vs Grid) */}
            {!sharedToolbar && operationalViewMode && onOperationalViewModeChange && (
              <div className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-slate-100/90 p-0.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => onOperationalViewModeChange("tape-chart")}
                  className={`inline-flex h-7 items-center gap-1.5 px-2.5 rounded-md text-xs transition cursor-pointer whitespace-nowrap ${
                    operationalViewMode === "tape-chart"
                      ? "bg-white text-emerald-950 font-black shadow-2xs"
                      : "font-semibold text-slate-600 hover:text-slate-900"
                  }`}
                  title="Chế độ sơ đồ Tape Chart"
                >
                  <VsIcon name="view_timeline" className="text-sm" />
                  <span>Tape Chart</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOperationalViewModeChange("grid")}
                  className={`inline-flex h-7 items-center gap-1.5 px-2.5 rounded-md text-xs transition cursor-pointer whitespace-nowrap ${
                    operationalViewMode === "grid"
                      ? "bg-white text-emerald-950 font-black shadow-2xs"
                      : "font-semibold text-slate-600 hover:text-slate-900"
                  }`}
                  title="Chế độ lưới phòng"
                >
                  <VsIcon name="grid_view" className="text-sm" />
                  <span>Lưới phòng</span>
                </button>
              </div>
            )}

            {/* Unified Date Stepper & Calendar Picker Pod */}
            <div className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={handlePrevStep}
                className="inline-flex h-8 items-center justify-center rounded-md px-2 text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-2xs transition cursor-pointer whitespace-nowrap"
                title="Lùi kỳ trước (giữ 1 ngày gối đầu • Shift + ←)"
                aria-label="Lùi kỳ trước"
              >
                <VsIcon name="chevron_left" className="text-base" />
              </button>

              <button
                type="button"
                onClick={handlePrevDay}
                className="hidden sm:inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-bold text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-2xs transition cursor-pointer whitespace-nowrap"
                title="Lùi 1 ngày (Phím ←)"
              >
                <VsIcon name="arrow_back" className="text-xs" />
                <span>1 ngày</span>
              </button>

              {!sharedToolbar && <span className="h-4 w-px bg-slate-200/90 mx-0.5" />}

              {!sharedToolbar && <button
                type="button"
                onClick={handleGoToday}
                className={`inline-flex h-8 items-center px-2.5 text-xs font-bold rounded-md transition cursor-pointer whitespace-nowrap ${
                  startDate === todayYmd
                    ? "bg-emerald-800 text-white shadow-2xs font-black"
                    : "text-slate-700 hover:text-slate-900 hover:bg-white hover:shadow-2xs"
                }`}
                title="Về ngày hôm nay (Phím T)"
              >
                Hôm nay
              </button>}

              <span className="h-4 w-px bg-slate-200/90 mx-0.5" />

              {/* Date Range Inputs: Từ ngày → Đến ngày (hỗ trợ nhập DD/MM/YYYY và chọn lịch) */}
              <div className="flex flex-wrap items-center gap-1.5 px-1">
                <ViDateInput
                  id="tape-chart-start-date"
                  name="tapeChartStartDate"
                  ariaLabel="Từ ngày"
                  value={startDate}
                  onChange={handleSelectStartDate}
                  title="Nhập định dạng DD/MM/YYYY hoặc nhấn icon lịch để chọn Từ ngày"
                  className="h-8 w-[142px] rounded-md bg-white hover:bg-emerald-50/40 border border-slate-200/90 hover:border-emerald-600/60 pr-1 text-xs font-bold text-slate-800 shadow-2xs focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20"
                />
                <span className="text-xs font-bold text-slate-400 select-none" aria-hidden="true">
                  →
                </span>
                <ViDateInput
                  id="tape-chart-end-date"
                  name="tapeChartEndDate"
                  ariaLabel="Đến ngày"
                  value={endDate}
                  min={startDate}
                  max={addDaysYmd(startDate, 30)}
                  onChange={handleSelectEndDate}
                  title="Nhập định dạng DD/MM/YYYY hoặc nhấn icon lịch để chọn Đến ngày (tối đa 31 ngày)"
                  className="h-8 w-[142px] rounded-md bg-white hover:bg-emerald-50/40 border border-slate-200/90 hover:border-emerald-600/60 pr-1 text-xs font-bold text-slate-800 shadow-2xs focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20"
                />
              </div>

              <span className="h-4 w-px bg-slate-200/90 mx-0.5" />

              <button
                type="button"
                onClick={handleNextDay}
                className="hidden sm:inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-bold text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-2xs transition cursor-pointer whitespace-nowrap"
                title="Tiến 1 ngày (Phím →)"
              >
                <span>1 ngày</span>
                <VsIcon name="arrow_forward" className="text-xs" />
              </button>

              <button
                type="button"
                onClick={handleNextStep}
                className="inline-flex h-8 items-center justify-center rounded-md px-2 text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-2xs transition cursor-pointer whitespace-nowrap"
                title="Tiến kỳ sau (giữ 1 ngày gối đầu • Shift + →)"
                aria-label="Tiến kỳ sau"
              >
                <VsIcon name="chevron_right" className="text-base" />
              </button>
            </div>

            {/* Week / Biweek / Custom Range Segmented Toggle */}
            <div
              className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5"
              role="group"
              aria-label="Khung ngày hiển thị"
            >
              <button
                type="button"
                onClick={() => handleSelectPresetMode("week")}
                className={`inline-flex h-7 items-center px-2.5 text-xs rounded-md transition cursor-pointer whitespace-nowrap ${
                  viewMode === "week"
                    ? "bg-white text-emerald-950 shadow-2xs font-black"
                    : "font-semibold text-slate-600 hover:text-slate-900"
                }`}
              >
                7 ngày
              </button>
              <button
                type="button"
                onClick={() => handleSelectPresetMode("biweek")}
                className={`inline-flex h-7 items-center px-2.5 text-xs rounded-md transition cursor-pointer whitespace-nowrap ${
                  viewMode === "biweek"
                    ? "bg-white text-emerald-950 shadow-2xs font-black"
                    : "font-semibold text-slate-600 hover:text-slate-900"
                }`}
              >
                14 ngày
              </button>
              {viewMode === "custom" && (
                <span
                  className="inline-flex h-7 items-center px-2.5 text-xs rounded-md bg-white text-emerald-950 shadow-2xs font-black whitespace-nowrap"
                  title={`Đang rà soát khoảng ${numDays} ngày (${dateRangeDisplay})`}
                >
                  {numDays} ngày
                </span>
              )}
            </div>

            {isPlanFetching && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-xs text-emerald-800 font-semibold whitespace-nowrap">
                <span className="size-1.5 rounded-full bg-emerald-600 animate-ping" />
                <span>Đồng bộ...</span>
              </span>
            )}
          </div>

          {/* Status Color Legend (Giải thích trực quan các trạng thái đồng màu với Sơ đồ phòng) */}
          <div
            className="hidden xl:flex items-center gap-2.5 px-3 py-1 rounded-xl bg-slate-50 border border-slate-200/90 text-xs font-semibold text-slate-700 shadow-2xs shrink-0 select-none"
            title="Ý nghĩa màu trạng thái trên sơ đồ và kế hoạch phòng"
          >
            <span className="text-xs text-slate-500 font-bold uppercase tracking-wider mr-0.5">
              Chú thích:
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Phòng đang có khách lưu trú">
              <span className="size-2 rounded-full bg-sky-500 ring-2 ring-sky-200" />
              <span>Đang ở</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Phòng đã có khách đặt trước">
              <span className="size-2 rounded-full bg-purple-500 ring-2 ring-purple-200" />
              <span>Đặt trước</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Phòng đang chờ nhân viên dọn dẹp buồng">
              <span className="size-2 rounded-full bg-amber-500 ring-2 ring-amber-200" />
              <span>Chờ dọn</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Phòng đã quá hạn trả nhưng chưa check-out">
              <span className="size-2 rounded-full bg-rose-500 ring-2 ring-rose-200" />
              <span>Quá hạn</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Phòng đang bị khóa, tạm ngưng đón khách">
              <span className="size-2 rounded-full bg-slate-400 ring-2 ring-slate-200" />
              <span>Đã khóa</span>
            </span>
          </div>

          {/* Right: Overdue Alerts, Primary CTA & Secondary Menu */}
          <div className="flex flex-nowrap shrink-0 items-center gap-2 ml-auto">
            {/* Overdue Rooms Interactive Alert Pill */}
            {overdueRooms.length > 0 && (
              <button
                type="button"
                onClick={handleNextOverdue}
                className="inline-flex h-8 items-center gap-1.5 px-2.5 rounded-lg text-xs font-black border transition cursor-pointer whitespace-nowrap bg-rose-50 hover:bg-rose-100 text-rose-900 border-rose-200 shadow-2xs"
                title={`Click để chuyển tới phòng quá hạn (${(overdueFocusIndex % overdueRooms.length) + 1}/${overdueRooms.length})`}
              >
                <span className="size-1.5 rounded-full bg-rose-600 animate-pulse shrink-0" />
                <span>{overdueRooms.length} quá hạn</span>
              </button>
            )}

            {/* Quick Switch back to Room Grid */}
            {!sharedToolbar && roomsHref && (
              <Link
                href={roomsHref}
                prefetch={true}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 hover:border-slate-400 px-2.5 text-xs font-bold text-slate-700 hover:text-sky-800 shadow-2xs transition cursor-pointer whitespace-nowrap"
                title="Chuyển sang Sơ đồ phòng & Check-in"
              >
                <VsIcon name="grid_view" className="text-sm text-sky-700" />
                <span>Sơ đồ phòng</span>
              </Link>
            )}

            {/* Primary CTA: Quick Reservation */}
            {!sharedToolbar && !isReadOnly && onOpenQuickReservation && (
              <button
                type="button"
                onClick={() => onOpenQuickReservation()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 active:bg-emerald-950 text-white font-bold px-3 text-xs shadow-xs transition cursor-pointer whitespace-nowrap"
              >
                <VsIcon name="add" className="text-sm" />
                <span>Đặt phòng</span>
              </button>
            )}

            {/* Secondary Operations Menu (Dropdown to preserve full capabilities) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsSecondaryMenuOpen((v) => !v)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs transition cursor-pointer"
                title="Thao tác khác"
                aria-label="Thao tác khác"
                aria-expanded={isSecondaryMenuOpen}
              >
                <VsIcon name="more_vert" className="text-base" />
              </button>
              {isSecondaryMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsSecondaryMenuOpen(false)}
                  />
                  <div className="fixed right-4 top-24 z-[90] w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl text-xs space-y-0.5 animate-in fade-in zoom-in-95 duration-100">
                    {!sharedToolbar && !isReadOnly && onOpenGroupCheckIn && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsSecondaryMenuOpen(false);
                          onOpenGroupCheckIn("");
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-800 hover:bg-purple-50 hover:text-purple-900 font-bold transition text-left cursor-pointer"
                      >
                        <VsIcon name="groups" className="text-base text-purple-700" />
                        <span>Check-in đoàn</span>
                      </button>
                    )}
                    {!sharedToolbar && onOpenDailyMovements && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsSecondaryMenuOpen(false);
                          onOpenDailyMovements("arrivals");
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-slate-800 hover:bg-slate-100 font-semibold transition text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <VsIcon name="sync_alt" className="text-base text-slate-600" />
                          <span>Lịch đến / đi hôm nay</span>
                        </div>
                        {movementsCounts && (
                          <span className="text-xs font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            {movementsCounts.arrivals}/{movementsCounts.departures}
                          </span>
                        )}
                      </button>
                    )}
                    {!sharedToolbar && onRefresh && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsSecondaryMenuOpen(false);
                          onRefresh();
                          void refetchPlan();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-800 hover:bg-slate-100 font-semibold transition text-left cursor-pointer"
                      >
                        <VsIcon name="refresh" className="text-base text-slate-600" />
                        <span>Làm mới sơ đồ</span>
                      </button>
                    )}
                    {hasCustomOrder && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsSecondaryMenuOpen(false);
                          resetRoomOrder(hotelId);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-amber-900 hover:bg-amber-50 font-bold transition text-left cursor-pointer"
                      >
                        <VsIcon name="restart_alt" className="text-base text-amber-600" />
                        <span>Đặt lại thứ tự phòng</span>
                      </button>
                    )}
                    <div className="border-t border-slate-100 my-1" />
                    {sharedToolbar && (
                      <button
                        type="button"
                        onClick={() => {
                          handleGoToday();
                          setIsSecondaryMenuOpen(false);
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-slate-800 hover:bg-slate-100 font-semibold cursor-pointer"
                      >
                        Đưa lịch về hôm nay
                      </button>
                    )}
                    {sharedToolbar && searchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => setShowOnlyMatchedBlocks((prev) => !prev)}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-slate-800 hover:bg-slate-100 font-semibold cursor-pointer"
                      >
                        {showOnlyMatchedBlocks ? "Hiện tất cả đơn trên phòng khớp" : "Chỉ hiện đơn khớp tìm kiếm"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setIsSecondaryMenuOpen(false);
                        setIsKeyboardHelpOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-100 font-medium transition text-left cursor-pointer"
                    >
                      <VsIcon name="keyboard" className="text-base text-slate-500" />
                      <span>Phím tắt &amp; Trợ giúp</span>
                    </button>
                  </div>
                </>
              )}
            </div>
            {sharedToolbar && timelineViewActions}
          </div>
        </div>

        {/* Tier 2: Smart Filter Bar (Search, Room Type, Floor, Quick Status Pills & View Actions) */}
        {!sharedToolbar && (
        <div aria-label="Bộ lọc lịch phòng" className="flex flex-nowrap items-center justify-between gap-1.5 px-2 py-1 bg-slate-50/60 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Left: Search, Dropdowns & Quick Status Pills */}
          <div className="flex flex-nowrap shrink-0 items-center gap-1.5">
            {/* Smart Search Input */}
            <div className="relative w-36 shrink-0">
              <VsIcon
                name="search"
                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-sm text-slate-400"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm phòng, tên..."
                title="Tìm theo số phòng, tên khách, mã đặt hoặc mã đoàn"
                className={`h-8 w-full rounded-lg border pl-7 pr-6 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 transition ${
                  searchQuery.trim()
                    ? "border-emerald-600 bg-emerald-50/40 font-semibold"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              />
              {searchQuery.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 size-5 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
                  title="Xóa từ khóa tìm kiếm"
                  aria-label="Xóa từ khóa tìm kiếm"
                >
                  <VsIcon name="close" className="text-xs" />
                </button>
              )}
            </div>

            {/* Category Filter Dropdown */}
            {categories.length > 0 && (
              <div className="relative inline-flex items-center">
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  aria-label="Lọc theo hạng phòng"
                  className={`h-8 appearance-none rounded-lg border pl-2.5 pr-6 text-xs transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-700/20 ${
                    selectedCategory !== "all"
                      ? "border-emerald-600 bg-emerald-50/70 font-bold text-emerald-950"
                      : "border-slate-200 bg-white font-semibold text-slate-700 hover:border-slate-300"
                  }`}
                >
                  <option value="all">Hạng phòng</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <VsIcon
                  name="expand_more"
                  className="pointer-events-none absolute right-1.5 text-sm text-slate-400"
                />
              </div>
            )}

            {/* Floor Filter Dropdown */}
            {floors.length > 0 && (
              <div className="relative inline-flex items-center">
                <select
                  value={selectedFloor}
                  onChange={(e) => setSelectedFloor(e.target.value)}
                  aria-label="Lọc theo tầng"
                  className={`h-8 appearance-none rounded-lg border pl-2.5 pr-6 text-xs transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-700/20 ${
                    selectedFloor !== "all"
                      ? "border-emerald-600 bg-emerald-50/70 font-bold text-emerald-950"
                      : "border-slate-200 bg-white font-semibold text-slate-700 hover:border-slate-300"
                  }`}
                >
                  <option value="all">Tầng</option>
                  {floors.map((f) => (
                    <option key={f} value={f}>
                      Tầng {f}
                    </option>
                  ))}
                </select>
                <VsIcon
                  name="expand_more"
                  className="pointer-events-none absolute right-1.5 text-sm text-slate-400"
                />
              </div>
            )}

            <span className="hidden md:inline-block h-4 w-px bg-slate-200 mx-0.5" />

            {/* Quick Room Status Filter Pills */}
            <div
              className="inline-flex shrink-0 flex-nowrap items-center gap-1"
              role="group"
              aria-label="Lọc nhanh trạng thái phòng"
            >
              <button
                type="button"
                onClick={() => setSelectedStatusFilter("all")}
                title={`Hiển thị tất cả ${roomStatusCounts.all} phòng`}
                className={`inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                  selectedStatusFilter === "all"
                    ? "bg-primary text-on-primary border-primary shadow-2xs"
                    : "bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900"
                }`}
              >
                Tất cả
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedStatusFilter((prev) =>
                    prev === "available_today" ? "all" : "available_today",
                  )
                }
                className={`inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                  selectedStatusFilter === "available_today"
                    ? "bg-emerald-700 text-white border-emerald-700 shadow-2xs"
                    : "bg-white text-slate-600 border-slate-200 hover:border-emerald-300 hover:text-emerald-900"
                }`}
                title={`Lọc các phòng đang trống hôm nay (${roomStatusCounts.availableToday} phòng)`}
              >
                Trống
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedStatusFilter((prev) =>
                    prev === "occupied_today" ? "all" : "occupied_today",
                  )
                }
                className={`inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                  selectedStatusFilter === "occupied_today"
                    ? "bg-sky-700 text-white border-sky-700 shadow-2xs"
                    : "bg-white text-slate-600 border-slate-200 hover:border-sky-300 hover:text-sky-900"
                }`}
                title={`Lọc các phòng có khách lưu trú hoặc đặt phòng hôm nay (${roomStatusCounts.occupiedToday} phòng)`}
              >
                Có khách
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedStatusFilter((prev) =>
                    prev === "in_period" ? "all" : "in_period",
                  )
                }
                className={`inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                  selectedStatusFilter === "in_period"
                    ? "bg-indigo-700 text-white border-indigo-700 shadow-2xs"
                    : "bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-900"
                }`}
                title={`Chỉ hiển thị các phòng có lịch lưu trú, đặt trước hoặc quá hạn trong kỳ (${roomStatusCounts.inPeriod} phòng)`}
              >
                Có lịch
              </button>

              {roomStatusCounts.cleaning > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedStatusFilter((prev) =>
                      prev === "cleaning" ? "all" : "cleaning",
                    )
                  }
                  className={`inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                    selectedStatusFilter === "cleaning"
                      ? "bg-amber-600 text-white border-amber-600 shadow-2xs"
                      : "bg-white text-slate-600 border-slate-200 hover:border-amber-300 hover:text-amber-900"
                  }`}
                  title={`Lọc các phòng đang chờ dọn dẹp (${roomStatusCounts.cleaning} phòng)`}
                >
                  Chờ dọn
                </button>
              )}
            </div>

            {/* Active Filter Reset & Filtered Result Summary */}
            {hasActiveFilters && (
              <div className="inline-flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-emerald-900 bg-emerald-100/80 px-2 py-1 rounded-md whitespace-nowrap">
                  Hiển thị {filteredRooms.length}/{allRooms.length} phòng
                </span>
                {searchQuery.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowOnlyMatchedBlocks((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer border whitespace-nowrap ${
                      showOnlyMatchedBlocks
                        ? "bg-indigo-50 border-indigo-200 text-indigo-900 hover:bg-indigo-100"
                        : "bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200"
                    }`}
                    title={
                      showOnlyMatchedBlocks
                        ? "Bấm để hiển thị cả các đơn khác trên cùng phòng"
                        : "Bấm để chỉ hiển thị đơn khớp tìm kiếm"
                    }
                  >
                    <VsIcon
                      name={showOnlyMatchedBlocks ? "filter_list" : "visibility"}
                      className="text-xs text-indigo-600"
                    />
                    <span>
                      {showOnlyMatchedBlocks
                        ? "Chỉ hiện đơn khớp (Bấm để hiện cả phòng)"
                        : "Đang hiện cả phòng (Bấm để ẩn đơn thừa)"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetAllFilters}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 text-xs font-bold text-rose-800 transition cursor-pointer whitespace-nowrap"
                  title="Xóa toàn bộ điều kiện lọc"
                >
                  <VsIcon name="filter_alt_off" className="text-xs" />
                  <span>Xóa lọc</span>
                </button>
              </div>
            )}
          </div>

          {/* Right: Collapse/Expand All & Keyboard Shortcut Help Button */}
          {timelineViewActions}
        </div>
        )}
      </div>

      {/* Main Gantt / Tape Chart */}
      <div
        data-tape-chart-container="true"
        className="flex flex-1 min-h-0 min-w-0 w-full rounded-lg border border-slate-200 bg-white shadow-xs overflow-hidden"
      >
        {/* Full-width calendar */}
        <div className="flex-1 min-h-0 min-w-0 overflow-auto">
          <div className="min-w-[800px] w-full">
            {/* Sticky Header: Dates Row + Occupancy Row */}
            <div className="sticky top-0 z-30 bg-slate-50 border-b border-slate-200 shadow-xs w-full">
              {/* Header Dates Row (Height = 34px) */}
              <div className="flex border-b border-slate-200/80 text-xs font-bold text-slate-700 w-full h-[34px]">
                {/* Room Column Header */}
                <div className="sticky left-0 z-40 w-56 min-w-[224px] max-w-[224px] shrink-0 border-r border-slate-200 bg-slate-100/95 px-3 flex items-center justify-between shadow-xs h-[34px]">
                  <button
                    type="button"
                    onClick={toggleAllCategories}
                    className="flex items-center gap-1.5 uppercase tracking-wider text-slate-600 hover:text-slate-900 text-xs font-bold transition cursor-pointer"
                    title={
                      allCollapsed
                        ? "Mở rộng tất cả danh sách phòng"
                        : "Thu gọn tất cả danh sách phòng"
                    }
                  >
                    <VsIcon
                      name={allCollapsed ? "chevron_right" : "chevron_down"}
                      className="text-xs text-slate-500 shrink-0"
                    />
                    <span>Phòng ({filteredRooms.length})</span>
                  </button>
                  <span className="text-xs text-slate-400">Tầng</span>
                </div>

                {/* Day Header Cells */}
                <div className="flex flex-1 min-w-0">
                  {daysList.map((day) => {
                    const isDayInActiveSelection = Boolean(
                      (activeHighlightedDateRange &&
                        day.ymd >= activeHighlightedDateRange.startDay &&
                        day.ymd < activeHighlightedDateRange.endDay) ||
                      (dragOverCellKey && dragOverDayYmd === day.ymd),
                    );

                    return (
                      <div
                        key={day.ymd}
                        data-header-day="true"
                        data-day-ymd={day.ymd}
                        className={`flex-1 ${numDays >= 14 ? "min-w-[72px]" : "min-w-[100px]"} border-r border-slate-200/60 px-1 text-center transition flex items-center justify-center gap-1.5 h-[34px] ${
                          isDayInActiveSelection
                            ? "bg-emerald-100/90 text-emerald-950 font-black ring-2 ring-inset ring-emerald-500 shadow-xs border-b-2 border-emerald-600"
                            : day.isToday
                              ? "bg-sky-100/60 text-sky-950 font-black ring-1 ring-inset ring-sky-300"
                              : day.isWeekend
                                ? "bg-amber-100/70 text-amber-950 font-bold"
                                : "text-slate-700"
                        }`}
                      >
                        <span
                          className={`text-xs uppercase tracking-tight ${
                            isDayInActiveSelection
                              ? "text-emerald-800 font-black"
                              : day.isToday
                                ? "text-sky-800 font-bold"
                                : day.isWeekend
                                  ? "text-amber-800 font-bold"
                                  : "text-slate-500"
                          }`}
                        >
                          {day.dayLabel}
                        </span>
                        <span
                          className={`text-xs font-bold ${
                            isDayInActiveSelection
                              ? "text-emerald-950 font-black"
                              : day.isToday
                                ? "text-sky-950"
                                : day.isWeekend
                                  ? "text-amber-950"
                                  : "text-slate-800"
                          }`}
                        >
                          {day.dateNum}
                        </span>
                        {isDayInActiveSelection && (
                          <span className="size-1.5 rounded-full bg-emerald-600 animate-pulse shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Occupancy Summary Row (Hàng Công suất phòng - Height = 30px) */}
              <div className="flex bg-slate-50/95 text-xs font-bold text-slate-700 w-full h-[30px]">
                {/* Sticky Left: Title & Average */}
                <div className="sticky left-0 z-40 w-56 min-w-[224px] max-w-[224px] shrink-0 border-r border-slate-200 bg-emerald-50/95 px-3 flex items-center justify-between shadow-xs h-[30px]">
                  <div className="flex items-center gap-1 text-xs font-black uppercase tracking-wider text-emerald-950">
                    <VsIcon name="trending_up" className="text-sm text-emerald-700 shrink-0" />
                    <span>Công suất</span>
                  </div>
                  <span
                    className="rounded-full bg-emerald-100 border border-emerald-300 px-1.5 py-0.5 text-xs font-black text-emerald-800 whitespace-nowrap"
                    title={`Công suất trung bình cả kỳ: ${periodOccupancyStats.avgPercent}%`}
                  >
                    TB {periodOccupancyStats.avgPercent}%
                  </span>
                </div>

                {/* Day Cells: Occupancy % and Count */}
                <div className="flex flex-1 min-w-0">
                  {periodOccupancyStats.daily.map((stat) => (
                    <div
                      key={`occ-${stat.ymd}`}
                      className={`flex-1 ${numDays >= 14 ? "min-w-[72px]" : "min-w-[100px]"} border-r border-slate-200/60 px-1 h-[30px] text-center flex items-center justify-center gap-1 transition ${
                        stat.isToday
                          ? "bg-sky-50/90 text-sky-950 font-black"
                          : "bg-slate-50/60 text-slate-700"
                      }`}
                      title={`Ngày ${stat.dateNum}: Công suất ${stat.percent}% (${stat.occupied}/${periodOccupancyStats.totalRooms} phòng có khách${stat.unassigned > 0 ? `, gồm ${stat.unassigned} chưa gán` : ""}, ${stat.available} phòng trống)`}
                    >
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-xs font-black whitespace-nowrap ${
                          stat.percent >= 80
                            ? "bg-rose-100 text-rose-800"
                            : stat.percent >= 50
                              ? "bg-emerald-100 text-emerald-800 font-bold"
                              : "text-slate-700 font-bold"
                        }`}
                      >
                        {stat.percent}%
                      </span>
                      <span className="text-xs text-slate-500 font-semibold whitespace-nowrap">
                        ({stat.occupied}/{periodOccupancyStats.totalRooms})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Room Categories & Rows with TanStack Table + DndKit */}
            <DndContext
              id={`tape-chart-dnd-${hotelId || "main"}`}
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleRowDragEnd}
            >
              {roomsByCategory.map(([categoryName, catRooms]) => (
                <CategoryRoomTable
                  key={categoryName}
                  cat={categoryName}
                  catRooms={catRooms}
                  daysList={daysList}
                  todayYmd={todayYmd}
                  readOnly={isReadOnly}
                  blocksByRoomId={displayedBlocksByRoomId}
                  unassignedBlocks={unassignedByCategory.get(categoryName) || EMPTY_BLOCKS}
                  isSearchActive={Boolean(searchQuery.trim())}
                  searchQuery={searchQuery}
                  occupiedRoomDaySet={occupiedRoomDaySet}
                  dragOverCellKey={dragOverCellKey}
                  dragOverDayYmd={dragOverDayYmd}
                  handleDragOverCell={handleDragOverCell}
                  handleDragLeaveCell={handleDragLeaveCell}
                  handleDropOnRoom={handleDropOnRoom}
                  handleDragStart={handleDragStart}
                  handleDragEnd={handleDragEnd}
                  setSelectedBlock={handleSelectBlock}
                  onOpenCheckIn={onOpenCheckIn}
                  onSelectRoom={onSelectRoom}
                  onToggleRoomBlocked={onToggleRoomBlocked}
                  onProcessingRoomClick={onProcessingRoomClick}
                  onFocusOverdueRoom={focusOverdueRoom}
                  isCollapsed={Boolean(collapsedCategories[categoryName])}
                  onToggleCollapse={toggleCategory}
                  draftSelection={draftSelection}
                  isDraggingRange={Boolean(activeDragRange) || Boolean(activeDraftAdjust)}
                  activeDragRange={activeDragRange}
                  draggedBlock={draggedBlock}
                  onStartDragRange={handleStartDragRange}
                  onHoverDragDay={handleHoverDragDay}
                  onAdjustDraftDays={handleAdjustDraftDays}
                  onConfirmDraft={handleConfirmDraft}
                  onBlockDraft={!isReadOnly && canManageRooms && propOnBlockDraft ? handleBlockDraft : undefined}
                  onCancelDraft={handleCancelDraft}
                  activeBlockResize={activeBlockResize}
                  onStartBlockResize={isReadOnly ? undefined : handleStartBlockResize}
                  onStartDraftAdjust={isReadOnly ? undefined : handleStartDraftAdjust}
                  compactMode={compactMode}
                />
              ))}
            </DndContext>

            {/* Fallback Unassigned Row chỉ hiện khi có đơn chưa thuộc hạng phòng nào đang hiển thị */}
            {orphanUnassignedBlocks.length > 0 && (
              <UnassignedReservationsRow
                blocks={orphanUnassignedBlocks}
                daysList={daysList}
                readOnly={isReadOnly}
                isSearchActive={Boolean(searchQuery.trim())}
                searchQuery={searchQuery}
                showRoomTypeChip
                label="Chưa gán phòng (Khác)"
                onDragStartBlock={handleDragStart}
                onDragEndBlock={handleDragEnd}
                onSelectBlock={handleSelectBlock}
              />
            )}

            {roomsByCategory.length === 0 && (
              <div className="py-16 text-center text-slate-400">
                <VsIcon
                  name="meeting_room"
                  className="text-4xl text-slate-300 mb-2 inline-block"
                />
                <p className="font-bold text-sm text-slate-600">
                  Không tìm thấy phòng phù hợp
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Vui lòng thử đổi bộ lọc hoặc từ khóa tìm kiếm.
                </p>
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Active stays and read-only bookings open their details directly. */}
      {selectedBlock && !showReservationDetails && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={drawerTitleId}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 backdrop-blur-xs p-3 sm:p-5"
          onClick={() => setSelectedBlock(null)}
        >
          <div
            ref={detailDialogRef}
            className="w-full max-w-6xl max-h-[calc(100dvh-1.5rem)] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col min-h-0 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <BookingDetailPanel
              key={selectedBlock.id}
              titleId={drawerTitleId}
              hotelId={hotelId}
              block={selectedBlock}
              onClose={handleCloseDetails}
              canCheckOut={
                !isReadOnly &&
                Boolean(selectedBlock.guestStayId && onCheckOutStay)
              }
              onCheckOut={() => handleDrawerCheckOut()}
            />
          </div>
        </div>
      )}

      {/* ── Accessible Keyboard Shortcuts Help Modal ─────────────── */}
      {isKeyboardHelpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="keyboard-help-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          onClick={() => setIsKeyboardHelpOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <VsIcon name="keyboard" className="text-xl text-emerald-800" />
                <h3
                  id="keyboard-help-title"
                  className="text-base font-black text-slate-900 text-balance"
                >
                  Phím tắt &amp; Hướng dẫn thao tác
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsKeyboardHelpOpen(false)}
                className="size-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng trợ giúp phím tắt"
              >
                <VsIcon name="close" className="text-lg" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-700">
              <div className="space-y-2">
                <h4 className="font-bold text-slate-900 uppercase tracking-wider text-xs">
                  Điều hướng lịch
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
                    <span>Trượt 1 ngày</span>
                    <kbd className="px-2 py-0.5 bg-white border border-slate-200 rounded font-mono font-bold text-slate-800">
                      ← / →
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
                    <span>Trượt cả kỳ</span>
                    <kbd className="px-2 py-0.5 bg-white border border-slate-200 rounded font-mono font-bold text-slate-800">
                      Shift + ← / →
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
                    <span>Về hôm nay</span>
                    <kbd className="px-2 py-0.5 bg-white border border-slate-200 rounded font-mono font-bold text-slate-800">
                      T
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
                    <span>Đổi 7 / 14 ngày</span>
                    <kbd className="px-2 py-0.5 bg-white border border-slate-200 rounded font-mono font-bold text-slate-800">
                      W
                    </kbd>
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <h4 className="font-bold text-slate-900 uppercase tracking-wider text-xs">
                  Thao tác phòng &amp; Chuột
                </h4>
                <ul className="space-y-1.5 list-disc list-inside text-slate-600 leading-relaxed text-pretty">
                  <li>
                    <strong>Nhấp thanh đặt phòng:</strong> Mở hộp chi tiết đầy đủ (khách, cọc, công nợ, nhận/trả).
                  </li>
                  <li>
                    <strong>Kéo ngang trên ô trống:</strong> Giữ phòng nhiều đêm liên tiếp.
                  </li>
                  <li>
                    <strong>Kéo dọc qua nhiều phòng:</strong> Đặt phòng đoàn nhanh nhiều phòng cùng lúc.
                  </li>
                  <li>
                    <strong>Kéo thanh đặt phòng (Drag &amp; Drop):</strong> Đổi phòng hoặc dời ngày cho đơn đặt trước.
                  </li>
                  <li>
                    <strong>Kéo mép thanh đặt phòng:</strong> Kéo dài hoặc rút ngắn số đêm lưu trú.
                  </li>
                </ul>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <h4 className="font-bold text-slate-900 uppercase tracking-wider text-xs">
                  Ý nghĩa màu trạng thái
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div className="flex items-center gap-2 p-1.5 rounded bg-sky-50 text-sky-950 font-bold border border-sky-200">
                    <span className="size-2 rounded-full bg-sky-600" />
                    <span>Đang ở</span>
                  </div>
                  <div className="flex items-center gap-2 p-1.5 rounded bg-purple-50 text-purple-950 font-bold border border-purple-200">
                    <span className="size-2 rounded-full bg-purple-600" />
                    <span>Đặt trước</span>
                  </div>
                  <div className="flex items-center gap-2 p-1.5 rounded bg-amber-50 text-amber-950 font-bold border border-amber-200">
                    <span className="size-2 rounded-full bg-amber-500" />
                    <span>Chờ dọn</span>
                  </div>
                  <div className="flex items-center gap-2 p-1.5 rounded bg-rose-50 text-rose-950 font-bold border border-rose-200">
                    <span className="size-2 rounded-full bg-rose-600" />
                    <span>Quá hạn trả</span>
                  </div>
                  <div className="flex items-center gap-2 p-1.5 rounded bg-slate-100 text-slate-800 font-bold border border-slate-300">
                    <span className="size-2 rounded-full bg-slate-500" />
                    <span>Đã khóa</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsKeyboardHelpOpen(false)}
                className="px-4 py-2 rounded-xl bg-primary text-on-primary font-bold text-xs hover:bg-primary-container cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}


      {/* ── Edit Reservation Modal (Sửa + Thao tác Lễ tân nhanh khi click) ── */}
      {selectedBlock &&
        showReservationDetails && (
          <EditReservationModal
            isOpen
            onClose={handleCloseDetails}
            hotelId={hotelId}
            reservation={{
              id: selectedBlock.reservationId || selectedBlock.id.replace(/^res-/, ""),
              reservationCode: selectedBlock.reservationCode,
              guestDisplayName: selectedBlock.guestName,
              guestPhone: selectedBlock.phone,
              guestCount: selectedBlock.guestCount,
              notes: selectedBlock.notes,
              roomId: selectedBlock.roomId,
              roomNumber: selectedBlock.roomNumber,
              roomTypeName: selectedBlock.roomTypeName,
              plannedCheckInAt: selectedBlock.startAt || `${selectedBlock.startDate}T14:00:00+07:00`,
              plannedCheckOutAt: selectedBlock.endAt || `${selectedBlock.endDate}T12:00:00+07:00`,
              nightlyRateSnapshot: selectedBlock.nightlyRate,
              roomSubtotal: selectedBlock.roomSubtotal,
              totalAmount: selectedBlock.totalAmount,
              expectedUpdatedAt: selectedBlock.expectedUpdatedAt,
              status: selectedBlock.status,
              channel: selectedBlock.channel,
              bookingChannel: selectedBlock.bookingChannel,
              source: selectedBlock.source,
              sourcePartnerName: selectedBlock.sourcePartnerName,
              groupCode: selectedBlock.groupCode,
            }}
            availableRooms={allRooms.map((r) => ({
              id: r.id,
              roomNumber: r.roomNumber,
              type: r.roomTypeName,
              status: r.status,
              price: r.price,
            }))}
            conflictingStay={(() => {
              const roomBlocks = blocksByRoomId.get(selectedBlock.roomId) || [];
              const activeStay = roomBlocks.find(
                (b) =>
                  b.kind === "STAY" &&
                  b.status !== "CHECKED_OUT" &&
                  Boolean(b.guestStayId),
              );
              if (!activeStay || !activeStay.guestStayId) return null;
              return {
                stayId: activeStay.guestStayId,
                guestName: cleanBlockGuestName(activeStay.guestName),
                endDate: activeStay.endDate,
                status: activeStay.status,
                phone: activeStay.phone,
              };
            })()}
            onCheckOutConflictingStay={
              onCheckOutStay
                ? async (stayId, roomNum) => {
                    await onCheckOutStay(stayId, roomNum);
                    await invalidateHotelRealtimeQueries(queryClient, hotelId);
                    void refetchPlan();
                  }
                : undefined
            }
            canCheckIn={
              !isReadOnly &&
              (canCheckInStay ?? true) &&
              Boolean(onCheckInReservation || onOpenCheckIn) &&
              Boolean(selectedBlock.roomId) &&
              selectedBlock.kind === "RESERVATION" &&
              selectedBlock.status !== "CANCELLED" &&
              selectedBlock.status !== "NO_SHOW" &&
              selectedBlock.status !== "CHECKED_OUT" &&
              selectedBlock.status !== "CHECKED_IN"
            }
            onCheckIn={async (updated) => {
              const updatedBlock: RoomPlanBlock = {
                ...selectedBlock,
                reservationId: updated.id,
                roomId: updated.roomId || selectedBlock.roomId,
                roomNumber: updated.room?.roomNumber || selectedBlock.roomNumber,
                guestName: updated.guestDisplayName,
                phone: updated.guestPhone,
                startAt: updated.plannedCheckInAt,
                endAt: updated.plannedCheckOutAt,
                startDate: toVietnamYmd(updated.plannedCheckInAt),
                endDate: toVietnamYmd(updated.plannedCheckOutAt),
                expectedUpdatedAt: updated.updatedAt || selectedBlock.expectedUpdatedAt,
              };
              await handleBlockCheckIn(updatedBlock, { forceSingleRoom: true });
            }}
            canCheckOut={!isReadOnly && Boolean(selectedBlock.guestStayId && onCheckOutStay)}
            onCheckOut={handleDrawerCheckOut}
            canCancelReservation={!isReadOnly && canCancelReservation}
            onCancelled={async () => {
              setSelectedBlock(null);
              await invalidateHotelRealtimeQueries(queryClient, hotelId);
              void refetchPlan();
              onRefresh?.();
            }}
            onOpenGroupOperations={onOpenGroupCheckIn}
            onSelectReservation={(nextRes) => {
              const matchedBlock = allBlocks.find(
                (b: RoomPlanBlock) =>
                  b.kind === "RESERVATION" &&
                  (b.reservationId === nextRes.id ||
                    b.id.replace(/^res-/, "") === nextRes.id ||
                    (nextRes.reservationCode && b.reservationCode === nextRes.reservationCode)),
              );
              if (matchedBlock) {
                setSelectedBlock(matchedBlock);
              }
            }}
            onSuccess={async () => {
              setSelectedBlock(null);
              await invalidateHotelRealtimeQueries(queryClient, hotelId);
            }}
          />
        )}

      {/* ── Accessible Placement Modal (Move / Swap Fallback) ─────── */}
      {!isReadOnly && placementModalOpen && placementSourceBlock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  Chuyển phòng: {placementSourceBlock.guestName}
                </h3>
                <p className="text-xs text-slate-500">
                  Phòng hiện tại: P.{placementSourceBlock.roomNumber} ({placementSourceBlock.roomTypeName || "Hạng phòng"}) • {placementSourceBlock.startDate} đến {placementSourceBlock.endDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlacementModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <VsIcon name="close" className="text-lg" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block font-bold text-slate-700">
                Chọn phòng đích (cùng hạng phòng):
              </label>
              <select
                value={placementTargetRoomId}
                onChange={(e) => {
                  setPlacementTargetRoomId(e.target.value);
                  setPlacementTargetSwapResId("");
                }}
                className="w-full rounded-xl border border-slate-300 p-2.5 font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-600/30"
              >
                <option value="">-- Chọn phòng đích --</option>
                {compatibleRoomsForPlacement.map((rm) => (
                  <option key={rm.id} value={rm.id}>
                    P.{rm.roomNumber} (Tầng {rm.floor || 1})
                  </option>
                ))}
              </select>

              {placementTargetRoomId && (() => {
                const targetBlocks = blocksByRoomId.get(placementTargetRoomId) || [];
                const conflict = targetBlocks.find(
                  (b) =>
                    b.startDate < placementSourceBlock.endDate &&
                    b.endDate > placementSourceBlock.startDate,
                );

                if (!conflict) {
                  return (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                      <p className="font-bold">✓ Phòng đích hoàn toàn trống trong khoảng thời gian này.</p>
                      <p className="text-xs mt-0.5">Thao tác: Di chuyển phòng sang phòng trống.</p>
                    </div>
                  );
                }

                const conflictSwapId = conflict
                  ? conflict.reservationId || conflict.guestStayId || conflict.id
                  : null;

                if (conflict.movable && conflictSwapId) {
                  const targetRoomObj = allRooms.find((r) => r.id === placementTargetRoomId);
                  const targetRoomNumber = targetRoomObj?.roomNumber || "";
                  return (
                    <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-3 text-purple-950 space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-purple-900">
                        <span>⚠️ Tráo đổi phòng giữa 2 đơn</span>
                        <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200 whitespace-nowrap">
                          2 chiều
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 rounded-lg bg-white border border-purple-100 space-y-1">
                          <span className="text-slate-500 font-medium">Đơn 1:</span>
                          <p className="font-bold text-slate-900 truncate">{placementSourceBlock.guestName}</p>
                          <p className="text-emerald-700 font-bold">
                            P.{placementSourceBlock.roomNumber} ➔ P.{targetRoomNumber}
                          </p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white border border-purple-100 space-y-1">
                          <span className="text-purple-700 font-medium">Đơn 2:</span>
                          <p className="font-bold text-slate-900 truncate">{conflict.guestName}</p>
                          <p className="text-purple-700 font-bold">
                            P.{targetRoomNumber} ➔ P.{placementSourceBlock.roomNumber}
                          </p>
                        </div>
                      </div>
                      <p className="text-xs text-slate-600">
                        Ngày nhận/trả phòng và giá tiền của từng đơn được bảo lưu nguyên vẹn.
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">
                    <p className="font-bold">❌ Phòng đích đang có khách lưu trú không thể di dời.</p>
                    <p className="text-xs mt-0.5">Vui lòng chọn một phòng khác.</p>
                  </div>
                );
              })()}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPlacementModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={
                  !placementTargetRoomId ||
                  placementMutation.isPending ||
                  (() => {
                    const targetBlocks = blocksByRoomId.get(placementTargetRoomId) || [];
                    const conflict = targetBlocks.find(
                      (b) =>
                        b.startDate < placementSourceBlock.endDate &&
                        b.endDate > placementSourceBlock.startDate,
                    );
                    const conflictSwapId = conflict ? (conflict.reservationId || conflict.guestStayId || conflict.id) : null;
                    return Boolean(conflict && (!conflict.movable || !conflictSwapId));
                  })()
                }
                onClick={() => {
                  const targetBlocks = blocksByRoomId.get(placementTargetRoomId) || [];
                  const conflict = targetBlocks.find(
                    (b) =>
                      b.startDate < placementSourceBlock.endDate &&
                      b.endDate > placementSourceBlock.startDate,
                  );
                  const conflictSwapId = conflict ? (conflict.reservationId || conflict.guestStayId || conflict.id) : null;

                  if (conflict && conflictSwapId) {
                    placementMutation.mutate({
                      reservationId: placementSourceBlock.reservationId!,
                      targetRoomId: placementTargetRoomId,
                      mode: "SWAP",
                      expectedUpdatedAt: placementSourceBlock.expectedUpdatedAt,
                      swapWithReservationId: conflictSwapId,
                      swapExpectedUpdatedAt: conflict.expectedUpdatedAt,
                    });
                  } else {
                    placementMutation.mutate({
                      reservationId: placementSourceBlock.reservationId!,
                      targetRoomId: placementTargetRoomId,
                      mode: "MOVE",
                      expectedUpdatedAt: placementSourceBlock.expectedUpdatedAt,
                    });
                  }
                }}
                className="rounded-xl bg-purple-700 px-5 py-2 text-xs font-bold text-white hover:bg-purple-800 disabled:opacity-50 cursor-pointer"
              >
                {placementMutation.isPending ? "Đang xử lý..." : "Xác nhận chuyển"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
