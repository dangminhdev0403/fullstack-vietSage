/* eslint-disable react-hooks/preserve-manual-memoization */
"use client";
/* eslint-disable react-hooks/exhaustive-deps -- room interactions intentionally use stable calendar snapshots. */

import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  SwalVietSage,
  escapeHtml,
  formatEarlyCheckInConfirmHtml,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { BrandedRoomQr } from "@/features/hotel-ops/components/branded-room-qr";
import {
  ViDateInput,
  ViDateTimeInput,
  formatYmdHmToDmyHm,
  formatYmdToDmy,
  parseDmyHmToYmdHm,
  parseDmyToYmd,
} from "@/components/ui/vi-date-input";
import { formatFriendlyCheckInError, formatFriendlyHotelOpsError } from "@/features/hotel-ops/utils/check-in-error";
import { promptAndCancelReservation } from "@/features/hotel-ops/utils/cancel-reservation-action";
import {
  FrontDeskRoomDetailPanel,
  resolveRoomStatusModel,
} from "@/features/hotel-ops/components/front-desk-room-detail-panel";
import { FrontDeskArrivalDetailPanel } from "@/features/hotel-ops/components/front-desk-arrival-detail-panel";
import { EditReservationModal } from "@/features/hotel-ops/components/edit-reservation-modal";
import { DailyMovementsModal } from "@/features/hotel-ops/components/daily-movements-modal";
import { RoomCheckoutSettlementModal } from "@/features/hotel-ops/components/room-checkout-settlement-modal";
import { PaymentMethodSplitInput } from "@/features/billing/components/payment-method-split-input";
import {
  createPaymentSplitState,
  resolvePaymentSplit,
  type PaymentSplitState,
} from "@/features/billing/utils/payment-split";
import { staffRoomsRepository } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import { roomPlanResource } from "@/features/hotel-ops/resources/room-plan-resource";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import {
  clampRoomPlanRange,
  hasRoomPlanConflictForRoom,
  isNonSellablePhysicalStatus,
  isRoomPlanBlockConflicting,
  isTimestampOrDateOverlapping,
  parseHotelDateRange,
  safeToVietnamYmd,
} from "@/features/hotel-ops/utils/future-room-conflict";
import {
  filterExtraOccupants,
  formatMoney,
} from "@/features/hotel-ops/utils/hotel-ops-display";
import {
  addDaysYmd,
  getVietnamToday,
  parseHotelDatetimeToIso,
  toVietnamDatetimeLocal,
  toVietnamYmd,
} from "@/libs/vietnam-temporal";
import { getArrivalDateRange, type ArrivalRange } from "@/features/hotel-ops/utils/arrival-date-range";
import {
  PriorityRoomsControlSection,
  type PriorityRoomsExternalFocus,
} from "@/features/hotel-ops/components/priority-rooms-control-section";
import {
  buildPriorityRoomAlerts,
  buildUpcomingReservationItems,
  mapBackendPriorityAlerts,
  type PriorityRoomAlertItem,
} from "@/features/hotel-ops/utils/priority-room-alerts";
import type {
  BookingSourcePartnerItem,
  BulkReservationInput,
  HotelArrival,
  HotelCheckInResult,
  HotelOpsPage,
  HotelRoomBlock,
  HotelRoomSummary,
  HotelStaySummary,
  RoomBlockKind,
  RoomPlanBlock,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import { TapeChartView } from "@/features/hotel-ops/components/tape-chart/tape-chart-view";
import { BookingConfirmationModal } from "@/features/hotel-ops/components/booking-confirmation-modal";
import {
  GroupOperationsDrawer,
  buildGroupRoomItems,
  type GroupRoomItem,
} from "@/features/hotel-ops/components/group-operations-drawer";
import { GroupCheckInModal } from "@/features/hotel-ops/components/group-check-in-modal";
import { GroupArrivalsListModal } from "@/features/hotel-ops/components/group-arrivals-list-modal";
import { buildFrontDeskGroupSummaries } from "@/features/hotel-ops/utils/front-desk-groups";
import { useRoomViewStore } from "@/features/hotel-ops/store/room-view-store";
import { channelManagerResource } from "@/features/channel-manager/api/channel-manager.resource";
import type { SimulatedBookingItem } from "@/features/channel-manager/types/channel-manager.types";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";

export type PrebookedServiceItem = {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
};

const PREBOOKED_SERVICE_PRESETS = [
  { name: "Ăn sáng buffet", defaultPrice: 70000 },
  { name: "Đưa đón sân bay", defaultPrice: 250000 },
  { name: "Kê giường phụ", defaultPrice: 150000 },
  { name: "Thuê xe máy", defaultPrice: 120000 },
  { name: "Giặt là lấy ngay", defaultPrice: 50000 },
  { name: "Setup hoa & bánh", defaultPrice: 200000 },
];

function generatePartnerCode(name: string): string {
  const clean = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
  const prefix = clean.slice(0, 8) || "PARTNER";
  const suffix = Math.floor(100 + Math.random() * 900).toString();
  return `${prefix}_${suffix}`;
}

function normalizeOtaPartnerKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function resolveOnlineCodePrefix(
  partnerName?: string | null,
  sourceCategory?: string,
): string {
  const normalized = normalizeOtaPartnerKey(partnerName || "");
  if (normalized.includes("booking")) return "BK";
  if (normalized.includes("agoda")) return "AGD";
  if (normalized.includes("airbnb")) return "ABB";
  if (normalized.includes("expedia")) return "EXP";
  if (normalized.includes("traveloka")) return "TVL";
  if (normalized.includes("tripcom") || normalized.includes("ctrip")) return "TRIP";
  if (normalized) {
    return normalized.toUpperCase().slice(0, 6);
  }
  if (sourceCategory === "OTA") return "OTA";
  if (sourceCategory === "TA") return "TA";
  if (sourceCategory === "CORPORATE") return "CORP";
  return "ONL";
}

function generateManualOnlineBookingCode(
  partnerName?: string | null,
  sourceCategory?: string,
): string {
  const prefix = resolveOnlineCodePrefix(partnerName, sourceCategory);
  const suffix = Math.floor(100000 + Math.random() * 900000).toString();
  return `${prefix}-${suffix}`;
}

function formatVnDateStr(ymd: string): string {
  if (!ymd) return "";
  const parts = ymd.slice(0, 10).split("-");
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return ymd;
}

function formatBlockShortDate(ymdOrIso?: string | null): string {
  const ymd = safeToVietnamYmd(ymdOrIso);
  if (!ymd) return "";
  const parts = ymd.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : ymd;
}

function formatBlockFullDate(ymdOrIso?: string | null): string {
  const ymd = safeToVietnamYmd(ymdOrIso);
  return ymd ? formatVnDateStr(ymd) : "";
}

function getVnWeekday(ymd: string): string {
  if (!ymd) return "";
  const d = new Date(`${ymd}T00:00:00Z`);
  const days = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
  return days[d.getUTCDay()] || "";
}

export type StaffRoomsClientProps = {
  hotelId: string;
  initialRoomsPage: HotelOpsPage<HotelRoomSummary>;
  canManageRooms: boolean;
  hasFullRoomScope: boolean;
  canManageReservations?: boolean;
  canCancelReservation?: boolean;
  canManageStays: boolean;
  canViewBilling?: boolean;
  canCheckoutBilling?: boolean;
  canCheckOutStay?: boolean;
  canCheckInStay?: boolean;
  initialFlow?: string;
  initialBusinessDate?: string;
  initialBusinessEndDate?: string;
  initialArrivalRange?: string;
  initialQuery?: string;
  initialStatus?: RoomStatusFilter | string;
  isHousekeeping?: boolean;
  enabledFeatures?: readonly string[];
  initialView?: "grid" | "tape-chart";
  lockedView?: "grid" | "tape-chart";
  initialStartDate?: string;
  initialViewMode?: "week" | "biweek" | "month";
  baseRoutePrefix?: string;
  currentUser?: {
    id: string;
    name?: string | null;
    email?: string | null;
  };
};

type RoomStatusFilter =
  | "all"
  | "available"
  | "reserved"
  | "occupied"
  | "overdue"
  | "processing"
  | "maintenance"
  | "blocked";

type RoomQrPreview = {
  room: HotelRoomSummary;
  guestUrl: string | null;
};

const statusFilters: Array<{ value: RoomStatusFilter; label: string }> = [
  { value: "all", label: "Tất cả" },
  { value: "available", label: "Trống" },
  { value: "reserved", label: "Đặt trước" },
  { value: "occupied", label: "Đang có khách" },
  { value: "overdue", label: "Quá hạn trả" },
  { value: "processing", label: "Chờ dọn" },
  { value: "blocked", label: "Đã khóa" },
];

function localDateTime(offsetDays: number, hour: number): string {
  const targetYmd = addDaysYmd(getVietnamToday(), offsetDays);
  return `${targetYmd}T${String(hour).padStart(2, "0")}:00`;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function toVietnamDateString(
  dateVal: string | Date | null | undefined,
): string | null {
  if (!dateVal) return null;
  try {
    const d = typeof dateVal === "string" ? new Date(dateVal) : dateVal;
    if (isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return null;
  }
}

function formatTimeOnly(value: string | null | undefined): string {
  if (!value) return "";
  try {
    const d = new Date(value);
    if (isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return "";
  }
}

function formatPriceInput(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const digits = String(value).replace(/\D/g, "");
  if (!digits) return "";
  return new Intl.NumberFormat("vi-VN").format(Number(digits));
}

function getRoomNumber(room: HotelRoomSummary): string {
  return room.roomNumber?.trim() || room.id;
}

function getRoomQrValue(room: HotelRoomSummary): string | null {
  const qrStatus = (room.qr?.status ?? room.qrStatus ?? "INACTIVE")
    .trim()
    .toUpperCase();
  if (qrStatus !== "ACTIVE") return null;
  return room.qr?.publicCode?.trim() || null;
}

function getGuestQrUrl(room: HotelRoomSummary, origin: string): string | null {
  const qrValue = getRoomQrValue(room);
  if (!qrValue) return null;
  return `${origin.replace(/\/$/, "")}/g/${encodeURIComponent(qrValue)}`;
}

function isOverdueCheckOut(room: HotelRoomSummary): boolean {
  if (!room.activeStay) return false;
  const stay = room.activeStay;
  if (stay.checkedOutAt) return false;
  if (!stay.plannedCheckOutAt) return false;
  const stayStatus = (stay.status || "").toUpperCase();
  if (
    stayStatus !== "ACTIVE" &&
    stayStatus !== "CHECKED_IN" &&
    stayStatus !== "CHECKOUT_PENDING"
  ) {
    return false;
  }
  return new Date(stay.plannedCheckOutAt).getTime() < Date.now();
}

function findUpcomingReservationForRoom(
  room: HotelRoomSummary,
  arrivalsList: HotelArrival[],
): HotelArrival | null {
  const matchingFromArrivals = arrivalsList
    .filter(
      (a) =>
        a.roomId === room.id &&
        a.status !== "CANCELLED" &&
        a.status !== "CHECKED_IN",
    )
    .sort(
      (a, b) =>
        new Date(a.plannedCheckInAt).getTime() -
        new Date(b.plannedCheckInAt).getTime(),
    )[0];

  if (matchingFromArrivals) {
    return matchingFromArrivals;
  }

  const res = room.upcomingReservation || room.projectedReservation;
  if (res && res.id) {
    return {
      id: res.id,
      hotelId: room.hotelId || "",
      roomId: room.id,
      room: {
        id: room.id,
        roomNumber: room.roomNumber,
        type: room.type || room.roomTypeName,
        maxOccupancy: room.maxOccupancy,
        status: room.status,
        physicalStatus: room.physicalStatus,
        qr: room.qr,
        qrStatus: room.qrStatus,
      },
      reservationCode: res.reservationCode || "",
      groupCode: res.groupCode,
      guestCount: res.guestCount,
      notes: res.notes,
      guestDisplayName: res.guestDisplayName || "Khách đặt trước",
      guestPhone: res.guestPhone || null,
      status: (res.status as "CONFIRMED" | "ARRIVAL_READY" | "CHECKED_IN" | "CANCELLED" | "NO_SHOW") || "CONFIRMED",
      plannedCheckInAt: res.plannedCheckInAt,
      plannedCheckOutAt: res.plannedCheckOutAt,
      nightlyRateSnapshot: res.nightlyRateSnapshot,
      roomSubtotal: res.roomSubtotal,
      totalAmount: res.totalAmount,
    };
  }

  return null;
}

function getRoomStatus(room: HotelRoomSummary): RoomStatusFilter {
  if (isOverdueCheckOut(room)) return "overdue";
  const status = (room.physicalStatus || room.status)?.toUpperCase();
  if (status === "OCCUPIED" || (!room.physicalStatus && room.activeStay)) return "occupied";
  if (status === "RESERVED") return "reserved";
  if (status === "PROCESSING" || status === "DIRTY") return "processing";
  if (status === "BLOCKED") return "blocked";
  if (status === "MAINTENANCE" || status === "OUT_OF_SERVICE")
    return "maintenance";
  return "available";
}

function getProjectedRoomStatus(room: HotelRoomSummary): RoomStatusFilter {
  const projected = (room.projectedStatus || room.status || "").toUpperCase();
  if (projected === "OCCUPIED") return "occupied";
  if (
    projected === "RESERVED" ||
    (!room.activeStay && Boolean(room.projectedReservation))
  )
    return "reserved";
  if (projected === "PROCESSING") return "processing";
  if (projected === "BLOCKED") return "blocked";
  if (projected === "MAINTENANCE" || projected === "OUT_OF_SERVICE")
    return "maintenance";
  return "available";
}

function getEffectiveRoomStatus(
  room: HotelRoomSummary,
  isFuture: boolean,
): RoomStatusFilter {
  const status = resolveRoomStatusModel(room, { isFuture }).operational.status;
  return status === "all" ? "available" : status;
}

function roomStatusLabel(status: RoomStatusFilter): string {
  if (status === "overdue") return "QUÁ HẠN";
  if (status === "available") return "TRỐNG";
  if (status === "reserved") return "ĐÃ ĐẶT TRƯỚC";
  if (status === "occupied") return "ĐANG Ở";
  if (status === "processing") return "CHỜ DỌN";
  if (status === "maintenance" || status === "blocked") return "KHÓA PHÒNG";
  return "TẤT CẢ";
}

function roomStatusBadgeClass(status: RoomStatusFilter): string {
  const base =
    "shrink-0 whitespace-nowrap px-2.5 py-0.5 text-xs font-black rounded-lg border shadow-2xs tracking-wide";
  if (status === "overdue")
    return `${base} bg-rose-700 text-white border-rose-800`;
  if (status === "reserved")
    return `${base} bg-violet-700 text-white border-violet-800`;
  if (status === "occupied")
    return `${base} bg-blue-700 text-white border-blue-800`;
  if (status === "processing")
    return `${base} bg-amber-700 text-white border-amber-800`;
  if (status === "maintenance" || status === "blocked")
    return `${base} bg-slate-700 text-white border-slate-800`;
  return `${base} bg-emerald-700 text-white border-emerald-800`;
}

function roomCardClass(status: RoomStatusFilter): string {
  if (status === "overdue")
    return "border-2 border-rose-600 hover:border-rose-700 bg-gradient-to-b from-rose-200/95 via-rose-100/85 to-rose-50/70 text-slate-950 shadow-md shadow-rose-500/20 hover:shadow-lg hover:shadow-rose-500/25 transition-all cursor-pointer";
  if (status === "reserved")
    return "border-2 border-violet-400 hover:border-violet-500 bg-gradient-to-b from-violet-100/90 via-violet-50/65 to-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-violet-500/15 transition-all cursor-pointer";
  if (status === "occupied")
    return "border-2 border-blue-400 hover:border-blue-500 bg-gradient-to-b from-blue-100/90 via-blue-50/65 to-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-blue-500/15 transition-all cursor-pointer";
  if (status === "processing")
    return "border-2 border-amber-500 hover:border-amber-600 bg-gradient-to-b from-amber-100/90 via-amber-50/65 to-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-amber-500/15 transition-all cursor-pointer";
  if (status === "maintenance" || status === "blocked")
    return "border-2 border-slate-400 hover:border-slate-500 bg-gradient-to-b from-slate-200/85 via-slate-100/65 to-white text-slate-950 shadow-xs hover:shadow-md transition-all cursor-pointer";
  return "border-2 border-emerald-500 hover:border-emerald-600 bg-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-emerald-500/15 transition-all cursor-pointer";
}

function renderRoomAmbientGlow(
  status: RoomStatusFilter | "occupied_long" | "unassigned_hold",
) {
  let barClass = "bg-emerald-600";
  if (status === "overdue") barClass = "bg-rose-600";
  else if (status === "reserved") barClass = "bg-violet-600";
  else if (status === "unassigned_hold") barClass = "bg-indigo-600";
  else if (status === "occupied") barClass = "bg-blue-600";
  else if (status === "occupied_long") barClass = "bg-violet-600";
  else if (status === "processing") barClass = "bg-amber-500";
  else if (status === "maintenance" || status === "blocked") barClass = "bg-slate-600";

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden rounded-t-2xl"
      aria-hidden="true"
    >
      <div className={`h-1 w-full ${barClass}`} />
    </div>
  );
}

function isAvailable(room: HotelRoomSummary): boolean {
  return getRoomStatus(room) === "available";
}

function StayOccupantsViewer({
  stay,
}: {
  stay: NonNullable<HotelRoomSummary["activeStay"]>;
}) {
  const [selectedGuestIndex, setSelectedGuestIndex] = useState(0);

  const extraOccupants = useMemo(() => {
    return filterExtraOccupants(stay.occupants, stay);
  }, [stay]);

  const totalGuests = 1 + extraOccupants.length;
  const currentOccupant =
    selectedGuestIndex > 0 ? extraOccupants[selectedGuestIndex - 1] : null;

  return (
    <div className="mt-4 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 text-left shadow-2xs">
      <div className="flex flex-col gap-2.5 border-b border-blue-200/80 pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
            Khách đang lưu trú ({totalGuests} người)
          </p>
        </div>

        <nav className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden py-0.5">
          <button
            type="button"
            onClick={() => setSelectedGuestIndex(0)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
              selectedGuestIndex === 0
                ? "bg-blue-700 text-white shadow-sm shadow-blue-700/20"
                : "bg-blue-100/90 text-blue-900 hover:bg-blue-200/80"
            }`}
          >
            <VsIcon name="person" className="text-sm" />
            Đại diện (Chủ phòng)
          </button>
          {extraOccupants.map((occ, idx) => (
            <button
              key={occ.id || idx}
              type="button"
              onClick={() => setSelectedGuestIndex(idx + 1)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                selectedGuestIndex === idx + 1
                  ? "bg-blue-700 text-white shadow-sm shadow-blue-700/20"
                  : "bg-blue-100/90 text-blue-900 hover:bg-blue-200/80"
              }`}
            >
              <VsIcon name="group" className="text-sm" />
              Khách ở cùng {idx + 1}
            </button>
          ))}
        </nav>
      </div>

      {!currentOccupant ? (
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-base font-extrabold text-blue-950">
              {stay.guestDisplayName || "Khách đại diện"}
            </p>
            <span className="rounded-lg bg-blue-200/80 px-2 py-0.5 text-xs font-bold text-blue-900">
              Chủ đặt phòng
            </span>
          </div>
          <div className="mt-2.5 grid gap-2 text-xs text-blue-900 sm:grid-cols-2">
            <p>
              <span className="font-bold text-blue-950">SĐT:</span>{" "}
              {stay.guestPhone || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Mã đặt phòng:</span>{" "}
              {stay.reservationCode || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Số CCCD:</span>{" "}
              {stay.guestIdentityNumber || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Ngày sinh:</span>{" "}
              {stay.guestDateOfBirth || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Giới tính:</span>{" "}
              {stay.guestGender || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Quốc tịch:</span>{" "}
              {stay.guestNationality || "chưa có"}
            </p>
            <p className="sm:col-span-2">
              <span className="font-bold text-blue-950">
                Địa chỉ thường trú:
              </span>{" "}
              {stay.guestResidencePlace || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Nhận phòng:</span>{" "}
              {formatDateTime(stay.checkedInAt ?? stay.plannedCheckInAt)}
            </p>
            <p>
              <span className="font-bold text-blue-950">Trả phòng:</span>{" "}
              {formatDateTime(stay.plannedCheckOutAt)}
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-base font-extrabold text-blue-950">
              {currentOccupant.fullName || `Khách ở cùng ${selectedGuestIndex}`}
            </p>
            <span className="rounded-lg bg-amber-200/90 px-2 py-0.5 text-xs font-bold text-amber-950">
              Khách ở cùng #{selectedGuestIndex}
            </span>
          </div>
          <div className="mt-2.5 grid gap-2 text-xs text-blue-900 sm:grid-cols-2">
            <p>
              <span className="font-bold text-blue-950">SĐT:</span>{" "}
              {currentOccupant.phone || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Số CCCD:</span>{" "}
              {currentOccupant.identityNumber || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Ngày sinh:</span>{" "}
              {currentOccupant.dateOfBirth || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Giới tính:</span>{" "}
              {currentOccupant.gender || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Quốc tịch:</span>{" "}
              {currentOccupant.nationality || "chưa có"}
            </p>
            <p className="sm:col-span-2">
              <span className="font-bold text-blue-950">
                Địa chỉ thường trú:
              </span>{" "}
              {currentOccupant.residencePlace || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">
                Chủ phòng đại diện:
              </span>{" "}
              {stay.guestDisplayName}
            </p>
            <p>
              <span className="font-bold text-blue-950">Mã đặt phòng:</span>{" "}
              {stay.reservationCode || "chưa có"}
            </p>
            <p>
              <span className="font-bold text-blue-950">Nhận phòng:</span>{" "}
              {formatDateTime(stay.checkedInAt ?? stay.plannedCheckInAt)}
            </p>
            <p>
              <span className="font-bold text-blue-950">Trả phòng:</span>{" "}
              {formatDateTime(stay.plannedCheckOutAt)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function renderPaginationButtons(
  currentPage: number,
  totalPages: number,
  onPageChange: (p: number) => void,
) {
  const buttons: React.ReactNode[] = [];

  buttons.push(
    <button
      key="prev"
      type="button"
      onClick={() => onPageChange(Math.max(1, currentPage - 1))}
      disabled={currentPage <= 1}
      className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs sm:text-sm font-extrabold text-slate-800 transition hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
    >
      Trước
    </button>,
  );

  const range = (start: number, end: number) => {
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  };

  const pages: (number | string)[] = [];
  if (totalPages <= 5) {
    pages.push(...range(1, totalPages));
  } else {
    if (currentPage <= 3) {
      pages.push(...range(1, 4), "...", totalPages);
    } else if (currentPage >= totalPages - 2) {
      pages.push(1, "...", ...range(totalPages - 3, totalPages));
    } else {
      pages.push(
        1,
        "...",
        currentPage - 1,
        currentPage,
        currentPage + 1,
        "...",
        totalPages,
      );
    }
  }

  pages.forEach((p, idx) => {
    if (p === "...") {
      buttons.push(
        <span
          key={`ellipsis-${idx}`}
          className="px-1 text-sm font-bold text-slate-500 select-none"
        >
          ...
        </span>,
      );
    } else {
      const pageNum = p as number;
      buttons.push(
        <button
          key={`page-${pageNum}`}
          type="button"
          onClick={() => onPageChange(pageNum)}
          className={`h-9 min-w-[36px] rounded-lg px-2 text-xs sm:text-sm font-extrabold transition cursor-pointer ${
            pageNum === currentPage
              ? "bg-sky-700 text-white shadow-sm border border-sky-800"
              : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 shadow-2xs"
          }`}
        >
          {pageNum}
        </button>,
      );
    }
  });

  buttons.push(
    <button
      key="next"
      type="button"
      onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
      disabled={currentPage >= totalPages}
      className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs sm:text-sm font-extrabold text-slate-800 transition hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
    >
      Tiếp theo
    </button>,
  );

  return <div className="flex items-center gap-1.5">{buttons}</div>;
}

function extractRoomBasePrice(
  room:
    | {
        price?: unknown;
        basePrice?: unknown;
        effectivePrice?: unknown;
        priceOverride?: unknown;
        roomType?: { price?: unknown; basePrice?: unknown } | null;
      }
    | null
    | undefined,
): number | null {
  if (!room) return null;
  const raw =
    room.price ??
    room.basePrice ??
    room.effectivePrice ??
    room.priceOverride ??
    room.roomType?.price ??
    room.roomType?.basePrice;
  if (raw == null) return null;
  if (typeof raw === "number") return !Number.isFinite(raw) || raw < 0 ? null : raw;
  const cleaned = String(raw).replace(/[^\d.-]/g, "");
  const num = Number(cleaned);
  return cleaned.trim() !== "" && Number.isFinite(num) && num >= 0 ? num : null;
}

export function StaffRoomsClient({
  hotelId,
  initialRoomsPage,
  canManageRooms,
  hasFullRoomScope,
  canManageReservations = false,
  canCancelReservation,
  canManageStays,
  canViewBilling = false,
  canCheckoutBilling = false,
  canCheckOutStay = false,
  canCheckInStay = false,
  initialFlow,
  initialBusinessDate,
  initialBusinessEndDate,
  initialArrivalRange,
  initialQuery,
  initialStatus,
  isHousekeeping = false,
  enabledFeatures,
  initialView,
  lockedView,
  initialStartDate,
  initialViewMode,
  baseRoutePrefix,
  currentUser,
}: StaffRoomsClientProps) {
  const queryClient = useQueryClient();
  const effectiveCanCancelReservation = canCancelReservation ?? canManageReservations;

  const todayYmd = useMemo(() => getVietnamToday(), []);
  const tomorrowYmd = useMemo(() => addDaysYmd(todayYmd, 1), [todayYmd]);

  const [businessDate, setBusinessDate] = useState<string>(() =>
    isHousekeeping ? todayYmd : initialBusinessDate || todayYmd,
  );
  const [businessEndDate, setBusinessEndDate] = useState<string>(() => {
    if (isHousekeeping) return todayYmd;
    const start = initialBusinessDate || todayYmd;
    if (initialBusinessEndDate && initialBusinessEndDate >= start) {
      return initialBusinessEndDate;
    }
    return start;
  });
  const isRangeMode =
    !isHousekeeping && Boolean(businessEndDate && businessEndDate > businessDate);
  const isFutureDate =
    !isHousekeeping &&
    (Boolean(businessDate && businessDate > todayYmd) || isRangeMode);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(100);
  const [inputQuery, setInputQuery] = useState(initialQuery ?? "");
  const [query, setQuery] = useState(initialQuery ?? "");

  const [previousInitialQuery, setPreviousInitialQuery] = useState(initialQuery);
  if (initialQuery !== previousInitialQuery) {
    setPreviousInitialQuery(initialQuery);
    if (initialQuery !== undefined) {
      setInputQuery(initialQuery);
      setQuery(initialQuery);
      setPage(1);
    }
  }
  const [floor, setFloor] = useState("all");
  const [type, setType] = useState("all");
  const [zone, setZone] = useState("all");
  const [expandedFloors, setExpandedFloors] = useState<Set<string>>(new Set());
  const [selectedFloorTab, setSelectedFloorTab] = useState<string>("all");

  const toggleFloorCollapse = (floorTitle: string) => {
    setExpandedFloors((prev) => {
      const next = new Set(prev);
      if (next.has(floorTitle)) {
        next.delete(floorTitle);
      } else {
        next.add(floorTitle);
      }
      return next;
    });
  };

  const collapseAllFloors = () => {
    setExpandedFloors(new Set());
  };

  const expandAllFloors = (allFloorTitles: string[]) => {
    setExpandedFloors(new Set(allFloorTitles));
  };
  const [housekeepingViewMode, setHousekeepingViewMode] = useState<
    "tasklist" | "grid"
  >("tasklist");
  const defaultStatus: RoomStatusFilter = useMemo(() => {
    const s = initialStatus?.toLowerCase();
    if (
      s === "available" ||
      s === "reserved" ||
      s === "occupied" ||
      s === "overdue" ||
      s === "processing" ||
      s === "maintenance" ||
      s === "blocked"
    ) {
      return s;
    }
    return isHousekeeping ? "processing" : "all";
  }, [initialStatus, isHousekeeping]);

  const [status, setStatus] = useState<RoomStatusFilter>(defaultStatus);
  const hasActiveFilters = Boolean(
    inputQuery.trim() ||
    floor !== "all" ||
    type !== "all" ||
    zone !== "all" ||
    status !== defaultStatus,
  );

  const resetFilters = () => {
    setInputQuery("");
    setFloor("all");
    setType("all");
    setZone("all");
    setStatus(defaultStatus);
    setSelectedFloorTab("all");
    setPage(1);
  };
  const [selectedRoom, setSelectedRoom] = useState<HotelRoomSummary | null>(
    () =>
      initialFlow === "check-in" && canManageStays && !isHousekeeping
        ? (initialRoomsPage?.items?.find(isAvailable) ?? null)
        : null,
  );
  const [roomQrPreview, setRoomQrPreview] = useState<RoomQrPreview | null>(
    null,
  );
  const [selectedContextRoomSnapshot, setSelectedContextRoom] =
    useState<HotelRoomSummary | null>(null);
  const cardTriggerRefMap = useRef<Map<string, HTMLElement>>(new Map());
  const activeTriggerRef = useRef<HTMLElement | null>(null);
  const floorScrollRefMap = useRef<Map<string, HTMLDivElement>>(new Map());

  const scrollFloorRow = (floorTitle: string, offset: number) => {
    const el = floorScrollRefMap.current.get(floorTitle);
    if (el) {
      el.scrollBy({ left: offset, behavior: "smooth" });
    }
  };

  function openRoomContextPanel(
    room: HotelRoomSummary,
    triggerEl?: HTMLElement | null,
  ) {
    if (triggerEl) {
      activeTriggerRef.current = triggerEl;
    } else {
      activeTriggerRef.current = cardTriggerRefMap.current.get(room.id) ?? null;
    }
    setSelectedContextRoom(room);
  }

  // Available Room Action Choice Modal
  const [availableRoomChoice, setAvailableRoomChoice] =
    useState<HotelRoomSummary | null>(null);

  // Operational View Mode: "grid" (Sơ đồ phòng) vs "tape-chart" (Kế hoạch phòng).
  // Chế độ xem theo URL `?view=`: vào tab từ menu (không có param) luôn mở Sơ đồ phòng,
  // còn reload giữ nguyên chế độ đang xem vì lựa chọn đã được ghi vào URL.
  const searchParams = useSearchParams();
  const urlViewParam = searchParams.get("view") || searchParams.get("tab");
  const urlViewMode: "grid" | "tape-chart" | undefined =
    urlViewParam === "tape-chart" || urlViewParam === "room-plan" || urlViewParam === "plan"
      ? "tape-chart"
      : urlViewParam === "grid" || urlViewParam === "rooms"
        ? "grid"
        : undefined;

  const roomViewHydrated = useSyncExternalStore(
    useRoomViewStore.persist.onFinishHydration,
    useRoomViewStore.persist.hasHydrated,
    () => false,
  );
  const [operationalViewMode, setOperationalViewMode] = useState<"grid" | "tape-chart">(
    lockedView ?? initialView ?? "grid",
  );
  const [tapeRoomCount, setTapeRoomCount] = useState<number | null>(null);

  const handleOperationalViewModeChange = useCallback(
    (mode: "grid" | "tape-chart") => {
      if (lockedView) return;
      setOperationalViewMode(mode);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (mode === "tape-chart") {
          url.searchParams.set("view", "tape-chart");
        } else {
          url.searchParams.set("view", "grid");
          url.searchParams.delete("tab");
        }
        window.history.replaceState(null, "", url.toString());
      }
    },
    [lockedView],
  );

  // Đồng bộ theo URL (menu cùng route, back/forward): không có `view` => Sơ đồ phòng (trừ khi lockedView).
  const [syncedUrlViewMode, setSyncedUrlViewMode] = useState(urlViewMode);
  if (!lockedView && syncedUrlViewMode !== urlViewMode) {
    setSyncedUrlViewMode(urlViewMode);
    setOperationalViewMode(urlViewMode ?? "grid");
  }

  // Future Reservation State
  const [isReservationOpen, setIsReservationOpen] = useState(
    initialFlow === "reservation" && !isHousekeeping,
  );
  const [reservationRoomId, setReservationRoomId] = useState<string>("");
  const [initialReservationRoomId, setInitialReservationRoomId] =
    useState<string>("");
  const [reservationGuestName, setReservationGuestName] = useState<string>("");
  const [reservationGuestPhone, setReservationGuestPhone] =
    useState<string>("");
  const [reservationExternalBookingCode, setReservationExternalBookingCode] =
    useState<string>("");
  const [reservationCheckIn, setReservationCheckIn] = useState<string>(() => {
    const startYmd =
      initialBusinessDate && initialBusinessDate > todayYmd
        ? initialBusinessDate
        : tomorrowYmd;
    return `${startYmd}T14:00`;
  });
  const [reservationCheckOut, setReservationCheckOut] = useState<string>(() => {
    const startYmd =
      initialBusinessDate && initialBusinessDate > todayYmd
        ? initialBusinessDate
        : tomorrowYmd;
    return `${addDaysYmd(startYmd, 1)}T12:00`;
  });
  const [reservationNightlyRate, setReservationNightlyRate] =
    useState<string>("");
  const [reservationSubmitting, setReservationSubmitting] =
    useState<boolean>(false);
  const reservationPriceInputRef = useRef<HTMLInputElement>(null);

  // Single Reservation Channel Source, Partner & Staff/Sale
  const [reservationSourceCategory, setReservationSourceCategory] = useState<
    "DIRECT" | "OTA" | "TA" | "CORPORATE" | "OTHER"
  >("DIRECT");
  const [reservationSourcePartnerId, setReservationSourcePartnerId] = useState<string>("");
  const [reservationCustomPartnerName, setReservationCustomPartnerName] = useState<string>("");
  const [reservationIsAddingNewPartner, setReservationIsAddingNewPartner] = useState(false);
  const [reservationIsCustomNightlyRates, setReservationIsCustomNightlyRates] = useState(false);
  const [reservationNightlyRates, setReservationNightlyRates] = useState<Record<string, number>>({});
  const [reservationPrebookedServices, setReservationPrebookedServices] = useState<PrebookedServiceItem[]>([]);
  const [reservationCustomPercent, setReservationCustomPercent] = useState<string>("10");
  const [reservationDepositAmount, setReservationDepositAmount] = useState<string>("");
  const [reservationDepositSplit, setReservationDepositSplit] = useState<PaymentSplitState>(() =>
    createPaymentSplitState("CASH"),
  );

  // Reassign reservation conflict state (when guest extends stay into an upcoming reservation)
  const [reassignReservation, setReassignReservation] =
    useState<HotelArrival | null>(null);
  const [reassignOriginalRoom, setReassignOriginalRoom] =
    useState<HotelRoomSummary | null>(null);

  // Bulk Reservation State
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkMode, setBulkMode] = useState<"auto" | "manual">("auto");
  const [bulkRoomTypeCounts, setBulkRoomTypeCounts] = useState<Record<string, number>>({});
  const [bulkLeadName, setBulkLeadName] = useState("");
  const [bulkExternalBookingCode, setBulkExternalBookingCode] = useState("");
  const [bulkCheckInDate, setBulkCheckInDate] = useState("");
  const [bulkCheckOutDate, setBulkCheckOutDate] = useState("");
  const [bulkSelectedRoomIds, setBulkSelectedRoomIds] = useState<Set<string>>(
    new Set(),
  );
  const [bulkConflictRoomIds, setBulkConflictRoomIds] = useState<Set<string>>(
    new Set(),
  );
  const [bulkSearchQuery, setBulkSearchQuery] = useState("");
  const [bulkFloorFilter, setBulkFloorFilter] = useState("all");
  const [bulkTypeFilter, setBulkTypeFilter] = useState("all");
  const [bulkUniformPrice, setBulkUniformPrice] = useState("");
  const [bulkRoomCustomPrices, setBulkRoomCustomPrices] = useState<
    Record<string, number | null>
  >({});
  const [bulkRoomTypeCustomPrices, setBulkRoomTypeCustomPrices] = useState<
    Record<string, number | null>
  >({});
  const [bulkManualViewMode, setBulkManualViewMode] = useState<"grid" | "compact">("grid");

  // Bulk Reservation Channel Source, Partner & Staff/Sale
  const [bulkSourceCategory, setBulkSourceCategory] = useState<
    "DIRECT" | "OTA" | "TA" | "CORPORATE" | "OTHER"
  >("DIRECT");
  const [bulkSourcePartnerId, setBulkSourcePartnerId] = useState<string>("");
  const [bulkCustomPartnerName, setBulkCustomPartnerName] = useState<string>("");
  const [bulkIsAddingNewPartner, setBulkIsAddingNewPartner] = useState(false);
  const [bulkIsCustomNightlyRates, setBulkIsCustomNightlyRates] = useState(false);
  const [bulkNightlyRates, setBulkNightlyRates] = useState<Record<string, number>>({});
  const [bulkPrebookedServices, setBulkPrebookedServices] = useState<PrebookedServiceItem[]>([]);
  const [bulkDepositAmount, setBulkDepositAmount] = useState<string>("");
  const [bulkDepositSplit, setBulkDepositSplit] = useState<PaymentSplitState>(() =>
    createPaymentSplitState("CASH"),
  );

  // Booking Source Partners Query
  const bookingPartnersQuery = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.bookingPartners.options(undefined),
    enabled: Boolean(!isHousekeeping && (isReservationOpen || isBulkModalOpen)),
  });
  const channexOtaProvidersQuery = useQuery({
    ...channelManagerResource
      .bind({ hotelId, roleScope: "owner" })
      .queries.channexOtaProviders.options(undefined as never),
    enabled: Boolean(
      !isHousekeeping &&
        ((isReservationOpen && reservationSourceCategory === "OTA") ||
          (isBulkModalOpen && bulkSourceCategory === "OTA")),
    ),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const createBookingPartnerMutation = useMutation(
    staffRoomsResource.bind({ hotelId }).mutations.createBookingPartner.options(),
  );
  const createBookingPaymentMutation = useMutation(
    staffRoomsResource.bind({ hotelId }).mutations.createBookingPayment.options(),
  );

  const bookingPartnersList = useMemo<BookingSourcePartnerItem[]>(
    () => (Array.isArray(bookingPartnersQuery.data) ? bookingPartnersQuery.data : []),
    [bookingPartnersQuery.data],
  );

  const channexProvidersList = useMemo(
    () => channexOtaProvidersQuery.data?.providers ?? [],
    [channexOtaProvidersQuery.data?.providers],
  );

  const otaPartnerOptions = useMemo(() => {
    const existingOtaPartners = bookingPartnersList.filter(
      (p) => !p.category || p.category === "OTA",
    );
    const seenKeys = new Set<string>();
    const options: Array<{ value: string; name: string }> = [];

    for (const partner of existingOtaPartners) {
      const nameKey = normalizeOtaPartnerKey(partner.name);
      if (nameKey) seenKeys.add(nameKey);
      if (partner.code) seenKeys.add(normalizeOtaPartnerKey(partner.code));
      options.push({ value: partner.id, name: partner.name });
    }

    for (const provider of channexProvidersList) {
      const titleKey = normalizeOtaPartnerKey(provider.title);
      const codeKey = normalizeOtaPartnerKey(provider.code);
      if ((titleKey && seenKeys.has(titleKey)) || (codeKey && seenKeys.has(codeKey))) {
        continue;
      }
      if (titleKey) seenKeys.add(titleKey);
      if (codeKey) seenKeys.add(codeKey);
      options.push({
        value: `CHANNEX::${provider.code}`,
        name: provider.title,
      });
    }

    return options;
  }, [bookingPartnersList, channexProvidersList]);

  const resolvePartnerDisplayName = useCallback(
    (
      sourceCategory: string,
      sourcePartnerId: string,
      isAddingNewPartner: boolean,
      customPartnerName: string,
    ): string | null => {
      if (sourceCategory === "DIRECT") return null;
      if (isAddingNewPartner || sourcePartnerId === "NEW") {
        return customPartnerName.trim() || null;
      }
      if (sourcePartnerId.startsWith("CHANNEX::")) {
        const code = sourcePartnerId.slice("CHANNEX::".length);
        return channexProvidersList.find((p) => p.code === code)?.title ?? code;
      }
      return bookingPartnersList.find((p) => p.id === sourcePartnerId)?.name ?? null;
    },
    [bookingPartnersList, channexProvidersList],
  );

  const resolveEffectivePartnerId = useCallback(
    async (params: {
      sourceCategory: "DIRECT" | "TA" | "OTA" | "CORPORATE" | "OTHER";
      sourcePartnerId: string;
      isAddingNewPartner: boolean;
      customPartnerName: string;
      notes: string;
    }): Promise<string | null> => {
      const {
        sourceCategory,
        sourcePartnerId,
        isAddingNewPartner,
        customPartnerName,
        notes,
      } = params;
      if (sourceCategory === "DIRECT") return null;

      if ((sourcePartnerId === "NEW" || isAddingNewPartner) && customPartnerName.trim()) {
        const trimmedName = customPartnerName.trim();
        const existing = bookingPartnersList.find(
          (p) => normalizeOtaPartnerKey(p.name) === normalizeOtaPartnerKey(trimmedName),
        );
        if (existing) return existing.id;
        try {
          const created = await createBookingPartnerMutation.mutateAsync({
            name: trimmedName,
            code: generatePartnerCode(trimmedName),
            category: sourceCategory,
            notes,
          });
          return created.id;
        } catch {
          return null;
        }
      }

      if (sourcePartnerId.startsWith("CHANNEX::")) {
        const channexCode = sourcePartnerId.slice("CHANNEX::".length);
        const provider = channexProvidersList.find((p) => p.code === channexCode);
        const providerTitle = provider?.title || channexCode;
        const existing = bookingPartnersList.find(
          (p) =>
            normalizeOtaPartnerKey(p.name) === normalizeOtaPartnerKey(providerTitle) ||
            (p.code && normalizeOtaPartnerKey(p.code) === normalizeOtaPartnerKey(channexCode)),
        );
        if (existing) return existing.id;
        try {
          const created = await createBookingPartnerMutation.mutateAsync({
            name: providerTitle,
            code: generatePartnerCode(providerTitle),
            category: "OTA",
            notes: `Kênh OTA Channex (${channexCode})`,
          });
          return created.id;
        } catch {
          return null;
        }
      }

      return sourcePartnerId && sourcePartnerId !== "NEW" ? sourcePartnerId : null;
    },
    [bookingPartnersList, channexProvidersList, createBookingPartnerMutation],
  );

  const bulkReservationsMutation = useMutation(
    staffRoomsResource
      .bind({ hotelId })
      .mutations.createBulkReservations.options(),
  );
  const isBulkSubmitting = bulkReservationsMutation.isPending;

  const [confirmationModalState, setConfirmationModalState] = useState<{
    isOpen: boolean;
    mode: "single" | "group";
    reservationId?: string | null;
    groupCode?: string | null;
    autoPrint?: boolean;
  }>({ isOpen: false, mode: "single" });

  const roomPlanScope = useMemo(
    () => roomPlanResource.bind({ hotelId }),
    [hotelId],
  );

  const bulkPlanQueryRange = useMemo(() => {
    if (
      !bulkCheckInDate ||
      !bulkCheckOutDate ||
      bulkCheckInDate >= bulkCheckOutDate
    ) {
      return { from: todayYmd, to: todayYmd };
    }
    const inTime = new Date(`${bulkCheckInDate}T00:00:00.000Z`).getTime();
    const outTime = new Date(`${bulkCheckOutDate}T00:00:00.000Z`).getTime();
    const diffDays = Math.round((outTime - inTime) / (1000 * 60 * 60 * 24));
    if (diffDays > 30) {
      return { from: bulkCheckInDate, to: addDaysYmd(bulkCheckInDate, 30) };
    }
    return { from: bulkCheckInDate, to: bulkCheckOutDate };
  }, [bulkCheckInDate, bulkCheckOutDate, todayYmd]);

  const shouldQueryBulkPlan =
    isBulkModalOpen &&
    Boolean(
      bulkCheckInDate &&
        bulkCheckOutDate &&
        bulkCheckInDate < bulkCheckOutDate,
    );

  const { data: bulkPlanData, isFetching: isBulkPlanFetching } = useQuery({
    ...roomPlanScope.queries.plan.options({
      from: bulkPlanQueryRange.from,
      to: bulkPlanQueryRange.to,
    }),
    enabled: shouldQueryBulkPlan,
    staleTime: 30_000,
  });

  const singleReservationPlanQueryRange = useMemo(() => {
    if (!reservationCheckIn || !reservationCheckOut) return null;
    const inYmd = reservationCheckIn.includes("T")
      ? reservationCheckIn.slice(0, 10)
      : reservationCheckIn;
    const outYmd = reservationCheckOut.includes("T")
      ? reservationCheckOut.slice(0, 10)
      : reservationCheckOut;
    return clampRoomPlanRange(inYmd, outYmd, 30);
  }, [reservationCheckIn, reservationCheckOut]);

  const shouldQuerySingleReservationPlan =
    isReservationOpen && Boolean(singleReservationPlanQueryRange);

  const { data: singleReservationPlanData } = useQuery({
    ...roomPlanScope.queries.plan.options({
      from: singleReservationPlanQueryRange?.from ?? todayYmd,
      to: singleReservationPlanQueryRange?.to ?? todayYmd,
    }),
    enabled: shouldQuerySingleReservationPlan,
    staleTime: 30_000,
  });

  const [bulkCheckInImmediately, setBulkCheckInImmediately] = useState(false);

  function openBulkReservationModal(options?: {
    defaultCheckInDate?: string;
    checkInImmediately?: boolean;
  }) {
    if (isHousekeeping) return;
    const defaultIn =
      options?.defaultCheckInDate ||
      (businessDate && businessDate > todayYmd ? businessDate : todayYmd);
    const defaultOut = addDaysYmd(defaultIn, 1);

    setBulkCheckInImmediately(Boolean(options?.checkInImmediately));
    setBulkMode("auto");
    setBulkRoomTypeCounts({});
    setBulkLeadName("");
    setBulkExternalBookingCode("");
    setBulkCheckInDate(defaultIn);
    setBulkCheckOutDate(defaultOut);
    setBulkSelectedRoomIds(new Set());
    setBulkConflictRoomIds(new Set());
    setBulkSearchQuery("");
    setBulkFloorFilter("all");
    setBulkTypeFilter("all");
    setBulkUniformPrice("");
    setBulkRoomCustomPrices({});
    setBulkRoomTypeCustomPrices({});
    setBulkDepositAmount("");
    setIsBulkModalOpen(true);
  }

  function incrementRoomTypeCount(roomTypeId: string, maxAvailable?: number) {
    setBulkRoomTypeCounts((prev) => {
      const current = prev[roomTypeId] || 0;
      if (typeof maxAvailable === "number" && current >= maxAvailable) {
        void showWarningAlert(
          "Không đủ phòng trống",
          `Còn ${maxAvailable} phòng trong khoảng ngày đã chọn.`,
        );
        return prev;
      }
      const total = Object.values(prev).reduce((a, b) => a + b, 0);
      if (total >= 50) {
        void showWarningAlert("Giới hạn", "Chỉ được đặt tối đa 50 phòng trong một lần đặt theo đoàn.");
        return prev;
      }
      return { ...prev, [roomTypeId]: current + 1 };
    });
  }

  function decrementRoomTypeCount(roomTypeId: string) {
    setBulkRoomTypeCounts((prev) => {
      const current = prev[roomTypeId] || 0;
      if (current <= 1) {
        const next = { ...prev };
        delete next[roomTypeId];
        return next;
      }
      return { ...prev, [roomTypeId]: current - 1 };
    });
  }

  function handleBulkCheckInChange(newInDate: string) {
    setBulkCheckInDate(newInDate);
    if (bulkCheckOutDate && bulkCheckOutDate <= newInDate) {
      setBulkCheckOutDate(addDaysYmd(newInDate, 1));
    }
  }

  function handleSelectBulkStayDuration(nights: number) {
    const baseIn = bulkCheckInDate || todayYmd;
    if (!bulkCheckInDate) {
      setBulkCheckInDate(baseIn);
    }
    setBulkCheckOutDate(addDaysYmd(baseIn, nights));
  }

  function toggleBulkRoom(roomId: string) {
    setBulkSelectedRoomIds((prev) => {
      const next = new Set(prev);
      if (next.has(roomId)) {
        next.delete(roomId);
      } else {
        if (next.size >= 50) {
          void showWarningAlert(
            "Giới hạn phòng",
            "Chỉ được chọn tối đa 50 phòng trong một lần đặt theo đoàn.",
          );
          return prev;
        }
        next.add(roomId);
        if (bulkUniformPrice && bulkUniformPrice.replace(/\D/g, "")) {
          const num = Number(bulkUniformPrice.replace(/\D/g, ""));
          setBulkRoomCustomPrices((p) => ({ ...p, [roomId]: num }));
        }
      }
      return next;
    });
    setBulkConflictRoomIds((prev) => {
      if (prev.has(roomId)) {
        const next = new Set(prev);
        next.delete(roomId);
        return next;
      }
      return prev;
    });
  }

  function selectAllAvailableBulkRooms(roomList: HotelRoomSummary[]) {
    const uniformNum =
      bulkUniformPrice && bulkUniformPrice.replace(/\D/g, "")
        ? Number(bulkUniformPrice.replace(/\D/g, ""))
        : undefined;

    setBulkSelectedRoomIds((prev) => {
      const next = new Set(prev);
      for (const r of roomList) {
        if (next.size >= 50) break;
        next.add(r.id);
      }
      return next;
    });

    if (uniformNum !== undefined) {
      setBulkRoomCustomPrices((prev) => {
        const next = { ...prev };
        for (const r of roomList) {
          next[r.id] = uniformNum;
        }
        return next;
      });
    }
  }

  function clearAllBulkRooms() {
    setBulkSelectedRoomIds(new Set());
    setBulkRoomCustomPrices({});
  }

  function applyUniformPriceToAllSelected() {
    const rawDigits = bulkUniformPrice.replace(/\D/g, "");
    if (!rawDigits) return;
    const num = Number(rawDigits);
    setBulkRoomCustomPrices((prev) => {
      const next = { ...prev };
      for (const id of bulkSelectedRoomIds) {
        next[id] = num;
      }
      return next;
    });
  }

  function handleBulkRoomPriceChange(roomId: string, rawVal: string) {
    const digits = rawVal.replace(/\D/g, "");
    const val = digits ? Number(digits) : 0;
    setBulkRoomCustomPrices((prev) => ({
      ...prev,
      [roomId]: val,
    }));
  }

  function resetBulkRoomPrice(roomId: string) {
    setBulkRoomCustomPrices((prev) => {
      const next = { ...prev };
      delete next[roomId];
      return next;
    });
  }

  function handleBulkRoomTypePriceChange(roomTypeId: string, rawVal: string) {
    const digits = rawVal.replace(/\D/g, "");
    const val = digits ? Number(digits) : 0;
    setBulkRoomTypeCustomPrices((prev) => ({
      ...prev,
      [roomTypeId]: val,
    }));
  }

  function adjustRoomTypePrice(
    roomTypeId: string,
    action: "percent" | "amount" | "set",
    value: number,
    basePrice: number,
  ) {
    setBulkRoomTypeCustomPrices((prev) => {
      const current =
        prev[roomTypeId] !== undefined && prev[roomTypeId] !== null
          ? prev[roomTypeId]
          : basePrice;
      let newPrice = current;
      if (action === "percent") {
        const delta = Math.round((basePrice * value) / 100);
        newPrice = Math.max(0, current + delta);
        newPrice = Math.round(newPrice / 1000) * 1000;
      } else if (action === "amount") {
        newPrice = Math.max(0, current + value);
      } else if (action === "set") {
        newPrice = Math.max(0, value);
      }
      return {
        ...prev,
        [roomTypeId]: newPrice,
      };
    });
  }

  function resetRoomTypePrice(roomTypeId: string) {
    setBulkRoomTypeCustomPrices((prev) => {
      const next = { ...prev };
      delete next[roomTypeId];
      return next;
    });
  }

  function adjustAllRoomTypesPrice(
    action: "percent" | "amount" | "reset",
    value = 0,
  ) {
    setBulkRoomTypeCustomPrices((prev) => {
      const next = { ...prev };
      for (const rt of roomTypeSummaryList) {
        const base = rt.price ?? 0;
        if (action === "reset") {
          delete next[rt.roomTypeId];
        } else if (action === "percent") {
          if (base > 0) {
            const current = next[rt.roomTypeId] ?? base;
            const delta = Math.round((base * value) / 100);
            const newPrice = Math.max(0, Math.round((current + delta) / 1000) * 1000);
            next[rt.roomTypeId] = newPrice;
          }
        } else if (action === "amount") {
          const current = next[rt.roomTypeId] ?? base;
          next[rt.roomTypeId] = Math.max(0, current + value);
        }
      }
      return next;
    });
  }

  useEffect(() => {
    if (!isBulkModalOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (SwalVietSage.isVisible()) return;
      if (e.key === "Escape" && !isBulkSubmitting) {
        setIsBulkModalOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isBulkModalOpen, isBulkSubmitting]);

  // Arrivals State
  const initialRange: ArrivalRange =
    initialArrivalRange === "today" ||
    initialArrivalRange === "week" ||
    initialArrivalRange === "upcoming"
      ? initialArrivalRange
      : "tomorrow";
  const [isArrivalsOpen, setIsArrivalsOpen] = useState(
    initialFlow === "arrivals",
  );
  const [arrivalsPage, setArrivalsPage] = useState(1);
  const [arrivalsRange, setArrivalsRange] = useState<ArrivalRange>(initialRange);
  const [tapeCheckoutTarget, setTapeCheckoutTarget] = useState<{
    room: HotelRoomSummary;
    stay: NonNullable<HotelRoomSummary["activeStay"]>;
  } | null>(null);

  // Daily Movements (Khách đến & Khách đi trong ngày) Modal State
  const [isDailyMovementsOpen, setIsDailyMovementsOpen] = useState(false);
  const [dailyMovementsTab, setDailyMovementsTab] = useState<"arrivals" | "departures" | "groups">("arrivals");
  const [selectedArrivalForDetail, setSelectedArrivalForDetail] = useState<HotelArrival | null>(null);
  const [returnToDailyMovements, setReturnToDailyMovements] = useState(false);

  // Dedicated Group Check-in with CCCD/Passport Verification Modal State
  const [isGroupCheckInOpen, setIsGroupCheckInOpen] = useState(false);
  const [groupCheckInCode, setGroupCheckInCode] = useState<string | null>(null);
  const [groupCheckInRooms, setGroupCheckInRooms] = useState<GroupRoomItem[]>([]);
  const [isGroupCheckInWalkIn, setIsGroupCheckInWalkIn] = useState(false);

  // Pre-booked Group Selection List Modal State (Hiển thị danh sách đoàn đặt trước + phân trang)
  const [isGroupListModalOpen, setIsGroupListModalOpen] = useState(false);

  // Group Operations Modal State - routed directly to GroupCheckInModal to eliminate intermediate overview box
  const [isGroupOperationsOpen, setIsGroupOperationsOpen] = useState(false);
  const [groupOperationsCode, setGroupOperationsCode] = useState<string | null>(null);

  function syncBusinessRangeToUrl(startYmd: string, endYmd: string) {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (startYmd && startYmd !== todayYmd) {
      url.searchParams.set("businessDate", startYmd);
    } else if (endYmd && endYmd > startYmd) {
      url.searchParams.set("businessDate", startYmd);
    } else {
      url.searchParams.delete("businessDate");
    }
    if (endYmd && endYmd > startYmd) {
      url.searchParams.set("businessEndDate", endYmd);
    } else {
      url.searchParams.delete("businessEndDate");
    }
    window.history.replaceState(null, "", url.toString());
  }

  function handleBusinessDateChange(newDate: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return;
    const currentSpan =
      businessEndDate && businessEndDate > businessDate
        ? Math.max(0, Math.round((new Date(`${businessEndDate}T00:00:00Z`).getTime() - new Date(`${businessDate}T00:00:00Z`).getTime()) / 86_400_000))
        : 0;
    const nextEnd = currentSpan > 0 ? addDaysYmd(newDate, currentSpan) : newDate;
    setBusinessDate(newDate);
    setBusinessEndDate(nextEnd);
    syncBusinessRangeToUrl(newDate, nextEnd);
  }

  function handleBusinessRangeStartChange(newStart: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newStart)) return;
    const nextEnd = businessEndDate && businessEndDate >= newStart ? businessEndDate : newStart;
    setBusinessDate(newStart);
    setBusinessEndDate(nextEnd);
    syncBusinessRangeToUrl(newStart, nextEnd);
  }

  function handleBusinessRangeEndChange(newEnd: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newEnd)) return;
    if (newEnd < businessDate) {
      setBusinessDate(newEnd);
      setBusinessEndDate(newEnd);
      syncBusinessRangeToUrl(newEnd, newEnd);
      return;
    }
    const maxEnd = addDaysYmd(businessDate, 30);
    const clampedEnd = newEnd > maxEnd ? maxEnd : newEnd;
    setBusinessEndDate(clampedEnd);
    syncBusinessRangeToUrl(businessDate, clampedEnd);
  }

  function handleSelectSingleBusinessDay(dayYmd: string) {
    setBusinessDate(dayYmd);
    setBusinessEndDate(dayYmd);
    syncBusinessRangeToUrl(dayYmd, dayYmd);
  }

  function stepBusinessDate(offsetDays: number) {
    const currentDate = businessDate || todayYmd;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(currentDate)) return;
    const nextStart = addDaysYmd(currentDate, offsetDays);
    const nextEnd =
      businessEndDate && businessEndDate > currentDate
        ? addDaysYmd(businessEndDate, offsetDays)
        : nextStart;
    setBusinessDate(nextStart);
    setBusinessEndDate(nextEnd);
    syncBusinessRangeToUrl(nextStart, nextEnd);
  }

  function openFutureReservationModal(room?: HotelRoomSummary) {
    let suggestedInYmd: string | null = null;
    if (room?.id) {
      const physicalStatus = getRoomStatus(room);
      const isPermanentlyUnavailable =
        physicalStatus === "blocked" ||
        physicalStatus === "maintenance";
      if (isPermanentlyUnavailable) {
        void showWarningAlert(
          "Phòng đang tạm ngừng hoạt động",
          `P.${getRoomNumber(room)} đang bị khóa. Vui lòng chọn phòng khác.`,
        );
        return;
      }
      setReservationRoomId(room.id);
      setInitialReservationRoomId(room.id);
      if (room.price) {
        setReservationNightlyRate(String(room.price));
      }

      // Nếu phòng đang có khách ở hoặc dự kiến lưu trú, tự động gợi ý nhận phòng từ ngày khách cũ trả phòng
      const stayForSuggestion = room.projectedStay?.plannedCheckOutAt
        ? room.projectedStay
        : room.activeStay;
      if (stayForSuggestion?.plannedCheckOutAt) {
        const outYmd = safeToVietnamYmd(stayForSuggestion.plannedCheckOutAt);
        if (outYmd) {
          const effectiveInYmd =
            outYmd > tomorrowYmd
              ? outYmd
              : businessDate && businessDate > todayYmd && outYmd >= businessDate
                ? outYmd
                : tomorrowYmd;
          suggestedInYmd = effectiveInYmd;
          setReservationCheckIn(`${effectiveInYmd}T14:00`);
          setReservationCheckOut(`${addDaysYmd(effectiveInYmd, 1)}T12:00`);
        }
      }
    } else {
      setReservationRoomId("");
      setInitialReservationRoomId("");
    }
    if (
      businessDate &&
      businessDate > todayYmd &&
      (!suggestedInYmd || suggestedInYmd <= businessDate)
    ) {
      setReservationCheckIn(`${businessDate}T14:00`);
      setReservationCheckOut(`${addDaysYmd(businessDate, 1)}T12:00`);
    }
    setReservationDepositAmount("");
    setIsReservationOpen(true);
  }

  async function submitFutureReservation(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!reservationGuestName.trim()) {
      await showWarningAlert(
        "Thiếu thông tin",
        "Vui lòng nhập họ và tên khách lưu trú.",
      );
      return;
    }
    if (!reservationCheckIn || !reservationCheckOut) {
      await showWarningAlert(
        "Thiếu thông tin",
        "Vui lòng chọn thời gian nhận và trả phòng.",
      );
      return;
    }

    if (selectedReservationRoom) {
      const isConflicting = isRoomConflictingForDates(
        selectedReservationRoom,
        reservationCheckIn,
        reservationCheckOut,
        singleReservationPlanData?.blocks,
      );
      if (isConflicting) {
        await showWarningAlert(
          "Trùng lịch phòng",
          `P.${getRoomNumber(selectedReservationRoom)} đã có khách hoặc đơn đặt trước trong khoảng thời gian đã chọn. Vui lòng chọn ngày khác hoặc chọn phòng trống khác.`,
        );
        return;
      }
    }

    const reservationDepositSplitCheck =
      reservationDepositNumeric > 0
        ? resolvePaymentSplit(reservationDepositSplit, reservationDepositNumeric, "VND")
        : null;
    if (reservationDepositSplitCheck && !reservationDepositSplitCheck.ok) {
      await showWarningAlert("Kiểm tra phân bổ tiền cọc", reservationDepositSplitCheck.error);
      return;
    }

    const confirmResult = await showConfirmDialog({
      title: "Tạo đặt phòng?",
      text: `Khách: ${reservationGuestName.trim()}${
        reservationDepositSplitCheck && reservationDepositSplitCheck.ok
          ? ` · Cọc: ${formatMoney({ price: reservationDepositNumeric, currency: "VND" })} (${reservationDepositSplitCheck.summaryLabel})`
          : ""
      }`,
      confirmText: "Tạo đặt phòng",
      cancelText: "Hủy bỏ",
    });
    if (!confirmResult.isConfirmed) return;

    setReservationSubmitting(true);
    try {
      const checkInIso =
        parseHotelDatetimeToIso(reservationCheckIn) ||
        new Date(reservationCheckIn).toISOString();
      const checkOutIso =
        parseHotelDatetimeToIso(reservationCheckOut) ||
        new Date(reservationCheckOut).toISOString();

      const effectivePartnerId = await resolveEffectivePartnerId({
        sourceCategory: reservationSourceCategory,
        sourcePartnerId: reservationSourcePartnerId,
        isAddingNewPartner: reservationIsAddingNewPartner,
        customPartnerName: reservationCustomPartnerName,
        notes: "Tự động tạo từ đặt phòng trước",
      });

      const chargeLines: Array<{
        lineType: "ROOM_NIGHT" | "EXTRA";
        serviceDate?: string;
        nameSnapshot: string;
        quantity: number;
        unitPriceSnapshot: number;
        totalSnapshot: number;
        currency: string;
      }> = [];

      const hasExplicitRate = reservationNightlyRate.trim() !== "";
      const baseRateNum = hasExplicitRate
        ? (Number(reservationNightlyRate.replace(/\D/g, "")) || 0)
        : (selectedReservationRoom?.price
          ? Number(selectedReservationRoom.price)
          : 0);

      if (reservationIsCustomNightlyRates && reservationNightDates.length > 0) {
        for (const d of reservationNightDates) {
          const rateForNight = reservationNightlyRates[d] ?? baseRateNum;
          chargeLines.push({
            lineType: "ROOM_NIGHT",
            serviceDate: `${d}T14:00:00+07:00`,
            nameSnapshot: `Tiền phòng đêm ${formatVnDateStr(d)}`,
            quantity: 1,
            unitPriceSnapshot: rateForNight,
            totalSnapshot: rateForNight,
            currency: "VND",
          });
        }
      }

      for (const s of reservationPrebookedServices) {
        if (s.name.trim() && s.unitPrice >= 0 && s.quantity > 0) {
          chargeLines.push({
            lineType: "EXTRA",
            nameSnapshot: s.name.trim(),
            quantity: s.quantity,
            unitPriceSnapshot: s.unitPrice,
            totalSnapshot: s.total,
            currency: "VND",
          });
        }
      }

      const payload: Record<string, unknown> = {
        guestDisplayName: reservationGuestName.trim(),
        plannedCheckInAt: checkInIso,
        plannedCheckOutAt: checkOutIso,
        sourceCategory: reservationSourceCategory,
        sourcePartnerId: effectivePartnerId,
        bookingOwnerUserId: currentUser?.id || null,
        ...(chargeLines.length > 0 ? { chargeLines } : {}),
      };
      if (reservationGuestPhone.trim()) {
        payload.guestPhone = reservationGuestPhone.trim();
      }
      if (reservationExternalBookingCode.trim()) {
        payload.externalBookingCode = reservationExternalBookingCode.trim();
      }
      if (reservationRoomId.trim()) {
        payload.roomId = reservationRoomId.trim();
      }
      if (hasExplicitRate) {
        payload.nightlyRateSnapshot = baseRateNum;
      } else if (baseRateNum > 0) {
        payload.nightlyRateSnapshot = baseRateNum;
      }

      const createdReservation = await staffRoomsRepository.createReservation(
        hotelId,
        payload,
      );

      let depositWarning: string | null = null;
      if (reservationDepositNumeric > 0 && createdReservation?.id) {
        try {
          await createBookingPaymentMutation.mutateAsync({
            reservationId: createdReservation.id,
            intent: "DEPOSIT",
            inputMode: "AMOUNT",
            amount: reservationDepositNumeric,
            receivedAmount: reservationDepositNumeric,
            paymentMethod:
              reservationDepositSplitCheck &&
              reservationDepositSplitCheck.ok &&
              reservationDepositSplitCheck.method !== "OTHER"
                ? reservationDepositSplitCheck.method
                : "CASH",
            ...(reservationDepositSplitCheck &&
            reservationDepositSplitCheck.ok &&
            reservationDepositSplitCheck.splits
              ? { splits: reservationDepositSplitCheck.splits }
              : {}),
          });
        } catch (depositErr) {
          depositWarning = formatFriendlyHotelOpsError(depositErr) || "Chưa ghi nhận được tiền cọc. Vui lòng ghi nhận lại trong chi tiết đặt phòng.";
        }
      }

      setIsReservationOpen(false);
      setReservationGuestName("");
      setReservationGuestPhone("");
      setReservationExternalBookingCode("");
      setReservationNightlyRate("");
      setReservationRoomId("");
      setReservationSourceCategory("DIRECT");
      setReservationSourcePartnerId("");
      setReservationCustomPartnerName("");
      setReservationIsAddingNewPartner(false);
      setReservationNightlyRates({});
      setReservationIsCustomNightlyRates(false);
      setReservationPrebookedServices([]);
      setReservationDepositAmount("");
      setReservationDepositSplit(createPaymentSplitState("CASH"));

      const createdGuestName = createdReservation?.guestDisplayName || reservationGuestName;
      const reservationCode =
        createdReservation?.reservationCode ||
        (createdReservation as { code?: string } | undefined)?.code ||
        createdReservation?.id ||
        "";
      const createdReservationId = createdReservation?.id;

      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetch();

      await SwalVietSage.fire({
        icon: "success",
        title: "Đã tạo đặt phòng",
        html: `
          <div style="font-size:14px;color:#334155;display:flex;flex-direction:column;gap:14px;margin-top:2px;">
            <p style="margin:0;text-align:center;color:#475569;font-size:14px;line-height:1.5;">
              <strong>${escapeHtml(createdGuestName)}</strong>
            </p>
            ${reservationCode ? `
            <div style="padding:10px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
              <div style="text-align:left;">
                <span style="font-size:12px;color:#64748b;font-weight:500;display:block;margin-bottom:2px;">Mã xác nhận đặt phòng</span>
                <strong style="font-size:16px;color:#0f172a;letter-spacing:0.5px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">${escapeHtml(reservationCode)}</strong>
              </div>
              <button id="swal-btn-copy-single-code" type="button" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:8px;background:#ffffff;border:1px solid #cbd5e1;color:#1e293b;font-weight:600;font-size:12px;cursor:pointer;transition:all 0.15s ease;box-shadow:0 1px 2px rgba(0,0,0,0.05);white-space:nowrap;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
                <span id="swal-single-copy-label">Sao chép</span>
              </button>
            </div>
            ` : ""}
            ${depositWarning ? `
            <div style="padding:10px 12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;text-align:left;font-size:13px;color:#92400e;line-height:1.5;">
              <strong>Lưu ý tiền cọc:</strong> ${escapeHtml(depositWarning)}
            </div>
            ` : ""}
            ${createdReservationId ? `
            <button id="swal-btn-print-single-voucher" type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:10px 16px;border-radius:12px;background:#1e3a8a;color:#ffffff;font-weight:700;font-size:13px;cursor:pointer;border:none;box-shadow:0 1px 3px rgba(0,0,0,0.1);transition:background 0.15s ease;">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="14" y="14"/></svg>
              <span>In / Tải phiếu xác nhận gửi khách</span>
            </button>
            ` : ""}
          </div>
        `,
        showConfirmButton: true,
        confirmButtonText: "Hoàn tất",
        didOpen: () => {
          const copyBtn = document.getElementById("swal-btn-copy-single-code");
          const copyLabel = document.getElementById("swal-single-copy-label");
          if (copyBtn && reservationCode) {
            copyBtn.addEventListener("click", () => {
              void navigator.clipboard.writeText(reservationCode);
              if (copyLabel) copyLabel.innerText = "Đã sao chép";
              copyBtn.style.borderColor = "#86efac";
              copyBtn.style.color = "#166534";
              copyBtn.style.backgroundColor = "#f0fdf4";
              setTimeout(() => {
                if (copyLabel) copyLabel.innerText = "Sao chép";
                copyBtn.style.borderColor = "#cbd5e1";
                copyBtn.style.color = "#1e293b";
                copyBtn.style.backgroundColor = "#ffffff";
              }, 2000);
            });
          }

          const printBtn = document.getElementById("swal-btn-print-single-voucher");
          if (printBtn && createdReservationId) {
            printBtn.addEventListener("click", () => {
              SwalVietSage.close();
              setConfirmationModalState({
                isOpen: true,
                mode: "single",
                reservationId: createdReservationId,
              });
            });
          }
        },
      });
    } catch (err: unknown) {
      const errorObj = err as {
        status?: number;
        data?: { actionable?: boolean; detail?: string; code?: string };
        message?: string;
      };

      if (
        errorObj?.status === 409 ||
        errorObj?.data?.code === "INTERVAL_CONFLICT"
      ) {
        const conflictDetail =
          errorObj.data?.detail ||
          errorObj.message ||
          "Phòng đã có khách lưu trú hoặc xung đột với lịch đặt phòng khác trong khoảng thời gian này. Vui lòng chọn phòng khác hoặc thay đổi thời gian lưu trú.";

        await SwalVietSage.fire({
          icon: "warning",
          title: "Xung đột lịch đặt phòng",
          html: `
            <div style="font-size:14px;color:#475569;text-align:left;line-height:1.6">
              ${conflictDetail}
            </div>
          `,
          confirmButtonText: "Đổi phòng / Đổi ngày",
          showCancelButton: true,
          cancelButtonText: "Đóng",
        });
      } else {
        await showErrorAlert(
          "Không thể tạo đặt phòng",
          err instanceof Error ? err.message : "Đã có lỗi xảy ra.",
        );
      }
    } finally {
      setReservationSubmitting(false);
    }
  }

  const {
    data: priorityAlertsData,
    isError: isPriorityAlertsError,
  } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.priorityAlerts.options(),
    enabled: Boolean(!isHousekeeping && !isFutureDate),
    refetchInterval: operationalViewMode === "grid" ? 60_000 : false,
    staleTime: 15_000,
  });

  const scopedArrivalsRangeInput = useMemo(
    () => getArrivalDateRange(arrivalsRange, todayYmd),
    [arrivalsRange, todayYmd],
  );
  const scopedArrivalsQuery = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.arrivals.options({
      from: scopedArrivalsRangeInput.from,
      to: scopedArrivalsRangeInput.to,
      page: arrivalsPage,
      limit: 20,
    }),
    enabled: Boolean(!isHousekeeping && isArrivalsOpen),
    staleTime: 15_000,
  });
  const arrivalsLoading = scopedArrivalsQuery.isFetching || scopedArrivalsQuery.isPending;
  const modalArrivals = scopedArrivalsQuery.data?.items ?? [];
  const arrivalsPageCount = Math.max(1, Math.ceil((scopedArrivalsQuery.data?.total ?? 0) / 20));
  useEffect(() => {
    if (scopedArrivalsQuery.data && arrivalsPage > arrivalsPageCount) {
      queueMicrotask(() => setArrivalsPage(arrivalsPageCount));
    }
  }, [arrivalsPage, arrivalsPageCount, scopedArrivalsQuery.data]);

  async function loadArrivals(range: ArrivalRange) {
    try {
      await staffRoomsResource.bind({ hotelId }).queries.arrivals.invalidateAll(queryClient);
      if (isArrivalsOpen && range === arrivalsRange) {
        await scopedArrivalsQuery.refetch();
      }
    } catch (err) {
      await showErrorAlert(
        "Không thể tải danh sách khách đặt trước",
        formatFriendlyHotelOpsError(err),
      );
    }
  }

  // Single indexed query returning both overdue active arrivals and upcoming 7-day arrivals
  const operationalArrivalsInput = useMemo(() => {
    const defaultTo = addDaysYmd(todayYmd, 7);
    const targetTo =
      businessDate && businessDate > defaultTo ? businessDate : defaultTo;
    return {
      from: todayYmd,
      to: targetTo,
      includeOverdue: true,
      limit: 200,
    };
  }, [todayYmd, businessDate]);
  const { data: operationalArrivalsPage } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.arrivals.options(operationalArrivalsInput),
    enabled: !isHousekeeping,
    refetchInterval: operationalViewMode === "grid" ? 60_000 : false,
    staleTime: 15_000,
  });
  const operationalArrivalsList = useMemo(
    () => operationalArrivalsPage?.items ?? [],
    [operationalArrivalsPage],
  );
  const groupArrivalsList = useMemo(
    () =>
      operationalArrivalsList.filter((arr) => {
        const checkInYmd = toVietnamDateString(arr.plannedCheckInAt);
        return Boolean(checkInYmd && checkInYmd >= todayYmd);
      }),
    [operationalArrivalsList, todayYmd],
  );
  const arrivalsList = groupArrivalsList;

  async function handleAssignRoom(arrival: HotelArrival) {
    if (!canManageReservations) return;
    const arrivalRange = parseHotelDateRange(
      arrival.plannedCheckInAt,
      arrival.plannedCheckOutAt,
    );
    const planQueryRange = arrivalRange
      ? clampRoomPlanRange(arrivalRange.inYmd, arrivalRange.outYmd, 30)
      : null;

    let planBlocks: RoomPlanBlock[] | undefined;
    if (planQueryRange) {
      try {
        const planData = await queryClient.fetchQuery({
          ...roomPlanScope.queries.plan.options(planQueryRange),
          staleTime: 15_000,
        });
        planBlocks = planData.blocks;
      } catch (err) {
        await showErrorAlert(
          "Không thể kiểm tra lịch phòng",
          formatFriendlyHotelOpsError(err),
        );
        return;
      }
    }

    const arrivalCheckInYmd =
      arrivalRange?.inYmd ?? safeToVietnamYmd(arrival.plannedCheckInAt);
    const isTodayOrPastArrival =
      !arrivalCheckInYmd || arrivalCheckInYmd <= todayYmd;

    const availableRooms = rooms.filter((r) => {
      if (r.id === arrival.roomId) return true;

      const physicalStatus = getRoomStatus(r);
      const rawPhysical = (r.physicalStatus || r.status || "").toUpperCase();
      if (
        physicalStatus === "maintenance" ||
        physicalStatus === "blocked" ||
        isNonSellablePhysicalStatus(rawPhysical)
      ) {
        return false;
      }

      const targetTypeId = arrival.roomTypeId ?? null;
      const targetTypeName = arrival.room?.type?.trim().toLowerCase() ?? null;
      if (targetTypeId && r.roomTypeId !== targetTypeId) return false;
      if (
        !targetTypeId &&
        targetTypeName &&
        r.type?.trim().toLowerCase() !== targetTypeName
      ) {
        return false;
      }

      if (
        arrivalRange &&
        planBlocks &&
        hasRoomPlanConflictForRoom(planBlocks, r.id, arrivalRange, arrival.id)
      ) {
        return false;
      }

      if (isTodayOrPastArrival) {
        if (physicalStatus === "overdue" || physicalStatus === "processing") {
          return false;
        }
        const hasLiveStay = Boolean(r.activeStay && !r.activeStay.checkedOutAt);
        if (physicalStatus === "occupied" || hasLiveStay) {
          if (!arrivalRange || !r.activeStay?.plannedCheckOutAt) {
            return false;
          }
          const stayStart =
            r.activeStay.checkedInAt ??
            r.activeStay.plannedCheckInAt ??
            "1970-01-01T00:00:00.000Z";
          if (
            isTimestampOrDateOverlapping(
              stayStart,
              r.activeStay.plannedCheckOutAt,
              arrivalRange,
            )
          ) {
            return false;
          }
        } else if (physicalStatus !== "available") {
          return false;
        }
      }

      return true;
    });

    if (availableRooms.length === 0) {
      await showWarningAlert(
        "Không có phòng trống",
        isTodayOrPastArrival
          ? "Hiện không có phòng nào ở trạng thái TRỐNG để gán cho đơn đặt này."
          : "Hiện không có phòng nào khả dụng trong khoảng thời gian lưu trú của đơn đặt này.",
      );
      return;
    }

    const optionsHtml = availableRooms
      .map(
        (r) =>
          `<option value="${escapeHtml(r.id)}" ${r.id === arrival.roomId ? "selected" : ""}>Phòng ${escapeHtml(getRoomNumber(r))} (${escapeHtml(r.type || "Tiêu chuẩn")})</option>`,
      )
      .join("");

    const { value: selectedRoomId } = await SwalVietSage.fire({
      title: `Gán / Đổi phòng cho khách ${arrival.guestDisplayName}`,
      html: `
        <div style="font-size:14px;color:#475569;margin-bottom:12px;text-align:left">
          Chọn phòng từ danh sách phòng trống khả dụng:
        </div>
        <select id="swal-assign-room-select" style="width:100%;padding:10px;border-radius:8px;border:1px solid #cbd5e1;font-size:14px">
          ${optionsHtml}
        </select>
      `,
      showCancelButton: true,
      confirmButtonText: "Xác nhận gán phòng",
      cancelButtonText: "Hủy",
      preConfirm: () => {
        const select = document.getElementById(
          "swal-assign-room-select",
        ) as HTMLSelectElement | null;
        return select?.value;
      },
    });

    if (!selectedRoomId) return;

    try {
      await staffRoomsRepository.assignReservationRoom(hotelId, arrival.id, {
        roomId: selectedRoomId,
        expectedUpdatedAt: arrival.updatedAt ?? undefined,
      });
      await showSuccessAlert(
        "Đã gán phòng",
        `${arrival.guestDisplayName}`,
      );
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetch();
      if (isArrivalsOpen) {
        void loadArrivals(arrivalsRange);
      }
    } catch (err) {
      await showErrorAlert(
        "Không thể gán phòng",
        formatFriendlyHotelOpsError(err),
      );
    }
  }

  function handleCheckInArrival(
    arrival: HotelArrival,
    options?: { forceSingleRoom?: boolean },
  ) {
    if (!canCheckInStay) return;
    if (arrival.groupCode && !options?.forceSingleRoom) {
      openGroupCheckIn(arrival.groupCode);
      return;
    }
    if (!arrival.roomId) {
      void showWarningAlert(
        "Chưa gán phòng",
        "Vui lòng gán phòng cho khách trước khi làm thủ tục nhận phòng.",
      );
      return;
    }

    const room = rooms.find((r) => r.id === arrival.roomId);
    if (!room) {
      void showWarningAlert(
        "Không tìm thấy phòng",
        "Phòng được gán không tồn tại trong danh sách phòng.",
      );
      return;
    }

    setIsArrivalsOpen(false);
    openUnifiedCheckInModal({
      room,
      reservationId: arrival.id,
      reservationCode: arrival.reservationCode,
      groupCode: arrival.groupCode || null,
      guestDisplayName: arrival.guestDisplayName,
      guestPhone: arrival.guestPhone || null,
      plannedCheckInAt: arrival.plannedCheckInAt,
      plannedCheckOutAt: arrival.plannedCheckOutAt,
      updatedAt: arrival.updatedAt,
    });
  }

  useEffect(() => {
    const handler = setTimeout(() => {
      setQuery(inputQuery);
      setPage(1);
    }, 300);
    return () => clearTimeout(handler);
  }, [inputQuery]);

  const {
    data: roomsPage,
    isFetching: isRoomsFetching,
    isPlaceholderData: isRoomPagePlaceholder,
    refetch,
    isError,
    error,
  } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.list.options({
      page,
      limit: pageSize,
      q: operationalViewMode === "tape-chart" ? undefined : query,
      status:
        isFutureDate || status === "reserved" || status === "available"
          ? "all"
          : status,
      floor,
      zone,
      type,
      vipOnly: false,
      businessDate: isFutureDate || isRangeMode ? businessDate : undefined,
      businessEndDate: isRangeMode ? businessEndDate : undefined,
    }),
    refetchInterval: operationalViewMode === "grid" ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    initialData:
      page === 1 &&
      pageSize === 100 &&
      !query &&
      status === defaultStatus &&
      floor === "all" &&
      type === "all" &&
      businessDate ===
        (isHousekeeping ? todayYmd : initialBusinessDate || todayYmd) &&
      businessEndDate ===
        (isHousekeeping ? todayYmd : initialBusinessEndDate || initialBusinessDate || todayYmd)
        ? {
            ...initialRoomsPage,
            items: (initialRoomsPage?.items ?? []).slice(0, 100),
            total: initialRoomsPage?.total ?? (initialRoomsPage?.items ?? []).length,
            totalPages: Math.max(
              1,
              Math.ceil(
                (initialRoomsPage?.total ?? (initialRoomsPage?.items ?? []).length) / 100,
              ),
            ),
            limit: 100,
          }
        : undefined,
  });

  // Match the server's loading presentation until the first client hydration completes.
  const isFetching = roomViewHydrated && isRoomsFetching;

  const isUnassigned =
    isError &&
    (Boolean(error?.message?.includes("chưa được gán phòng")) ||
      Boolean(error?.message?.includes("Chưa gán phòng")) ||
      (error as { status?: number })?.status === 403);

  const rooms = roomsPage?.items ?? [];
  const selectedContextRoom = selectedContextRoomSnapshot
    ? rooms.find((room) => room.id === selectedContextRoomSnapshot.id) ?? selectedContextRoomSnapshot
    : null;

  // Auto-adjust operational businessDate when filtering by booking/reservation/group code
  const lastAutoAdjustedQueryRef = useRef<string>("");

  useEffect(() => {
    const rawQ = query.trim();
    if (!rawQ || rawQ.length < 3) {
      lastAutoAdjustedQueryRef.current = "";
      return;
    }

    const cleanQ = rawQ.replace(/^#/, "").trim().toLowerCase();
    if (lastAutoAdjustedQueryRef.current === cleanQ) return;

    // Fast check: is this query likely a booking or group code?
    const isCode =
      /^(vsh|rsv|grp|group|book)/i.test(cleanQ) ||
      /^[a-z0-9]+[_-][a-z0-9_-]+$/i.test(cleanQ) ||
      rooms.some((r) => {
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

    // 1. Check in rooms
    for (const r of rooms) {
      const proj = r.projectedReservation as { reservationCode?: string; groupCode?: string; plannedCheckInAt?: string } | null | undefined;
      if (proj) {
        const resCode = (proj.reservationCode || "").toLowerCase();
        const grpCode = (proj.groupCode ? String(proj.groupCode) : "").toLowerCase();
        if (
          resCode === cleanQ ||
          grpCode === cleanQ ||
          (cleanQ.length >= 4 && (resCode.includes(cleanQ) || grpCode.includes(cleanQ)))
        ) {
          const rawDate = proj.plannedCheckInAt ? (toVietnamYmd(proj.plannedCheckInAt) || "") : "";
          if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
            lastAutoAdjustedQueryRef.current = cleanQ;
            if (rawDate !== businessDate) {
              queueMicrotask(() => handleBusinessDateChange(rawDate));
            }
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
          const rawDate = upc.plannedCheckInAt ? (toVietnamYmd(upc.plannedCheckInAt) || "") : "";
          if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
            lastAutoAdjustedQueryRef.current = cleanQ;
            if (rawDate !== businessDate) {
              queueMicrotask(() => handleBusinessDateChange(rawDate));
            }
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
          const rawDate = stayRes.plannedCheckInAt ? (toVietnamYmd(stayRes.plannedCheckInAt) || "") : "";
          if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
            lastAutoAdjustedQueryRef.current = cleanQ;
            if (rawDate !== businessDate) {
              queueMicrotask(() => handleBusinessDateChange(rawDate));
            }
            return;
          }
        }
      }
    }

    // 2. Check in arrivalsList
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
      const rawDate = toVietnamYmd(arrMatch.plannedCheckInAt) || "";
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        lastAutoAdjustedQueryRef.current = cleanQ;
        if (rawDate !== businessDate) {
          queueMicrotask(() => handleBusinessDateChange(rawDate));
        }
        return;
      }
    }

    // 3. Async lookup fallback for future codes outside loaded lists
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
              const ymd = toVietnamYmd(target) || "";
              if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
                lastAutoAdjustedQueryRef.current = cleanQ;
                handleBusinessDateChange(ymd);
                return;
              }
            }
          }
        } catch {
          // not found as group, proceed
        }

        try {
          const arrivalsPage = await staffRoomsRepository.listArrivals(hotelId, {
            q: cleanQ,
            limit: 1,
          });
          if (cancelled) return;
          const item = arrivalsPage?.items?.[0];
          if (item?.plannedCheckInAt) {
            const ymd = toVietnamYmd(item.plannedCheckInAt) || "";
            if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
              lastAutoAdjustedQueryRef.current = cleanQ;
              handleBusinessDateChange(ymd);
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
  }, [query, rooms, arrivalsList, hotelId, businessDate]);

  const openUnifiedCheckInModal = useCallback(
    (options: {
      room?: HotelRoomSummary | null;
      reservationId?: string | null;
      reservationCode?: string | null;
      groupCode?: string | null;
      guestDisplayName?: string | null;
      guestPhone?: string | null;
      plannedCheckInAt?: string | null;
      plannedCheckOutAt?: string | null;
      updatedAt?: string | null;
      targetRooms?: GroupRoomItem[];
    }) => {
      if (!canCheckInStay) return;

      const resolvedGroupCode =
        options.groupCode?.trim() ||
        (options.reservationCode?.trim()
          ? `RES-${options.reservationCode.trim()}`
          : null) ||
        `WI-${options.room ? getRoomNumber(options.room) : todayYmd.replace(/-/g, "").slice(2)}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

      let roomsToUse: GroupRoomItem[] = [];

      if (options.targetRooms && options.targetRooms.length > 0) {
        roomsToUse = options.targetRooms;
      } else if (options.room) {
        roomsToUse = [
          {
            reservationId:
              options.reservationId ||
              `walkin-${options.room.id}-${Date.now()}`,
            reservationCode:
              options.reservationCode || `WI-${getRoomNumber(options.room)}`,
            groupCode: options.groupCode?.trim() || "",
            roomId: options.room.id,
            roomNumber: getRoomNumber(options.room),
            floor: options.room.floor || null,
            roomType: options.room.type || null,
            guestDisplayName: options.guestDisplayName || "",
            guestPhone: options.guestPhone || null,
            plannedCheckInAt:
              options.plannedCheckInAt || new Date().toISOString(),
            plannedCheckOutAt:
              options.plannedCheckOutAt ||
              parseHotelDatetimeToIso(localDateTime(1, 12)) ||
              localDateTime(1, 12),
            rate:
              options.room.price != null && Number.isFinite(Number(options.room.price))
                ? Number(options.room.price)
                : null,
            status: "CONFIRMED",
            stayId: null,
            updatedAt: options.updatedAt ?? null,
          },
        ];
      } else if (options.groupCode) {
        roomsToUse = buildGroupRoomItems({
          activeGroupCode: options.groupCode,
          initialArrivals: groupArrivalsList,
          rooms,
        }).filter(
          (r) => r.status === "ARRIVAL_READY" || r.status === "CONFIRMED",
        );
      }

      setIsGroupCheckInWalkIn(false);
      setGroupCheckInCode(resolvedGroupCode);
      setGroupCheckInRooms(roomsToUse);
      setIsGroupCheckInOpen(true);
    },
    [canCheckInStay, groupArrivalsList, rooms, todayYmd],
  );

  const openGroupCheckIn = useCallback(
    (code?: string | null, targetRooms?: GroupRoomItem[]) => {
      const resolvedCode = code?.trim() || null;
      if (!resolvedCode) {
        // User clicked "Check-in đoàn" on toolbar without specifying a group:
        // Open the Group Arrivals List Modal with pagination so user can browse, filter and select!
        setIsGroupListModalOpen(true);
        return;
      }
      openUnifiedCheckInModal({ groupCode: resolvedCode, targetRooms });
    },
    [openUnifiedCheckInModal],
  );

  const openGroupOperations = useCallback((code?: string | null) => {
    openGroupCheckIn(code);
  }, [openGroupCheckIn]);

  const activeMovementsTargetYmd = businessDate || todayYmd;

  const todayArrivalsList = useMemo(() => {
    return arrivalsList.filter((arr) => {
      const arrYmd = toVietnamYmd(arr.plannedCheckInAt) || "";
      return arrYmd === activeMovementsTargetYmd;
    });
  }, [arrivalsList, activeMovementsTargetYmd]);

  const groupSummaryCount = useMemo(
    () => buildFrontDeskGroupSummaries(groupArrivalsList).length,
    [groupArrivalsList],
  );

  const todayDeparturesList = useMemo(() => {
    const list: Array<{
      room: HotelRoomSummary;
      stay: HotelStaySummary;
      status: "DUE_TODAY" | "OVERDUE" | "CHECKED_OUT";
    }> = [];
    for (const room of rooms) {
      const stay = room.activeStay;
      if (!stay) continue;

      const outYmd = stay.plannedCheckOutAt ? (toVietnamYmd(stay.plannedCheckOutAt) || "") : "";
      const actualOutYmd = stay.checkedOutAt ? (toVietnamYmd(stay.checkedOutAt) || "") : "";

      if (stay.checkedOutAt && actualOutYmd === activeMovementsTargetYmd) {
        list.push({ room, stay, status: "CHECKED_OUT" });
      } else if (!stay.checkedOutAt) {
        if (outYmd === activeMovementsTargetYmd) {
          list.push({ room, stay, status: "DUE_TODAY" });
        } else if (outYmd && outYmd < activeMovementsTargetYmd) {
          list.push({ room, stay, status: "OVERDUE" });
        }
      }
    }
    return list;
  }, [rooms, activeMovementsTargetYmd]);
  const floors = useMemo(() => {
    const rawFloors = roomsPage?.floors ?? initialRoomsPage?.floors ?? [];
    return [...new Set(rawFloors)]
      .filter((f): f is string => typeof f === "string")
      .sort((a, b) => a.localeCompare(b));
  }, [roomsPage?.floors, initialRoomsPage?.floors]);

  const types = useMemo(() => {
    const rawTypes = roomsPage?.types ?? initialRoomsPage?.types ?? [];
    return [...new Set(rawTypes)]
      .filter((t): t is string => typeof t === "string")
      .sort((a, b) => a.localeCompare(b));
  }, [roomsPage?.types, initialRoomsPage.types]);

  const zones = useMemo(() => {
    const all = roomsPage?.items ?? initialRoomsPage.items ?? [];
    const set = new Set<string>();
    for (const r of all) {
      const z = (r as { zone?: string | null }).zone;
      if (z && String(z).trim()) set.add(String(z).trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [roomsPage?.items, initialRoomsPage.items]);

  const selectedReservationRoom = rooms.find((r) => r.id === reservationRoomId);
  const initialReservationRoom = rooms.find(
    (r) => r.id === initialReservationRoomId,
  );

  const availableReservationRooms = rooms.filter((r) => {
    const physicalStatus = getRoomStatus(r);
    if (
      physicalStatus === "maintenance" ||
      physicalStatus === "blocked"
    ) {
      return false;
    }

    return true;
  });

  const boundChannelResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope: "owner" }),
    [hotelId],
  );

  const { data: otaBookings = [] } = useQuery({
    ...boundChannelResource.queries.simulatedBookings.options(
      undefined as never,
    ),
    enabled: !isHousekeeping,
    refetchInterval: operationalViewMode === "grid" ? 30_000 : false,
    staleTime: 10_000,
  });

  const { incomingOtaByRoomNumber } = useMemo(() => {
    const map = new Map<string, SimulatedBookingItem>();

    for (const b of otaBookings) {
      if (b.status === "CANCELLED") continue;
      const isTodayArrival = Boolean(
        b.checkInDate &&
        b.checkOutDate &&
        b.checkInDate <= todayYmd &&
        b.checkOutDate >= todayYmd,
      );
      const notCheckedIn =
        !b.stayStatus ||
        b.stayStatus === "PENDING" ||
        b.stayStatus === "CANCELLED";

      if (b.status === "CONFIRMED" && notCheckedIn && isTodayArrival) {
        if (b.roomNumber) {
          map.set(b.roomNumber.trim().toUpperCase(), b);
        }
      }
    }

    return {
      incomingOtaByRoomNumber: map,
    };
  }, [otaBookings, todayYmd]);

  const [priorityClockMs, setPriorityClockMs] = useState<number | null>(null);
  useEffect(() => {
    if (isHousekeeping) return;
    queueMicrotask(() => setPriorityClockMs(Date.now()));
    const timer = window.setInterval(() => {
      setPriorityClockMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [isHousekeeping]);

  const [priorityFocus, setPriorityFocus] = useState<PriorityRoomsExternalFocus | null>(null);
  const priorityFocusSeqRef = useRef(0);
  const lastUrlPrioritySearchRef = useRef<string | null>(null);
  const urlPrioritySearch = searchParams.get("prioritySearch");

  useEffect(() => {
    const trimmed = urlPrioritySearch?.trim() ?? "";
    if (!trimmed) {
      lastUrlPrioritySearchRef.current = null;
      return;
    }
    if (lastUrlPrioritySearchRef.current === trimmed) return;
    lastUrlPrioritySearchRef.current = trimmed;
    priorityFocusSeqRef.current += 1;
    setPriorityFocus({ query: trimmed, bucket: "all", seq: priorityFocusSeqRef.current });
  }, [urlPrioritySearch]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleFocusPriorityBooking = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          hotelId?: string;
          searchTerm?: string;
          reservationCode?: string;
        }>
      ).detail;
      if (detail?.hotelId && detail.hotelId !== hotelId) return;
      const searchTerm = (detail?.searchTerm || detail?.reservationCode || "").trim();
      priorityFocusSeqRef.current += 1;
      setPriorityFocus({
        query: searchTerm,
        bucket: "all",
        seq: priorityFocusSeqRef.current,
      });
    };
    window.addEventListener("vietsage:focus-priority-booking", handleFocusPriorityBooking);
    return () => {
      window.removeEventListener("vietsage:focus-priority-booking", handleFocusPriorityBooking);
    };
  }, [hotelId]);

  const basePriorityControlItems = useMemo(() => {
    if (isHousekeeping || priorityClockMs === null) return [];
    if (isFutureDate || isPriorityAlertsError) {
      return buildPriorityRoomAlerts({
        rooms,
        arrivalsList: operationalArrivalsList,
        otaBookings,
        todayYmd,
        targetYmd: activeMovementsTargetYmd,
        isFutureDate,
        nowMs: priorityClockMs,
      });
    }
    if (!priorityAlertsData) return [];
    return mapBackendPriorityAlerts({
      response: priorityAlertsData,
      rooms,
      arrivalsList: operationalArrivalsList,
      otaBookings,
      nowMs: priorityClockMs,
    });
  }, [
    isHousekeeping,
    priorityClockMs,
    isFutureDate,
    isPriorityAlertsError,
    priorityAlertsData,
    rooms,
    operationalArrivalsList,
    otaBookings,
    todayYmd,
    activeMovementsTargetYmd,
  ]);

  // Future pre-bookings (after today, within the loaded 7-day arrivals window) so the
  // front desk can prepare before the arrival day instead of seeing them only on that day.
  const priorityControlItems = useMemo(() => {
    if (isHousekeeping || priorityClockMs === null) return basePriorityControlItems;
    const coveredReservationIds = new Set<string>();
    for (const item of basePriorityControlItems) {
      if (item.reservationId) coveredReservationIds.add(item.reservationId);
    }
    const upcomingItems = buildUpcomingReservationItems({
      rooms,
      arrivalsList: operationalArrivalsList,
      otaBookings,
      todayYmd,
      untilYmd: addDaysYmd(todayYmd, 7),
      excludeYmd: isFutureDate ? activeMovementsTargetYmd : null,
      excludeReservationIds: coveredReservationIds,
    });
    return upcomingItems.length > 0
      ? [...basePriorityControlItems, ...upcomingItems]
      : basePriorityControlItems;
  }, [
    basePriorityControlItems,
    isHousekeeping,
    priorityClockMs,
    rooms,
    operationalArrivalsList,
    otaBookings,
    todayYmd,
    isFutureDate,
    activeMovementsTargetYmd,
  ]);

  function isRoomConflictingForDates(
    r: HotelRoomSummary,
    checkInStr: string,
    checkOutStr: string,
    planBlocks?: RoomPlanBlock[],
  ): boolean {
    const parsedRange = parseHotelDateRange(checkInStr, checkOutStr);
    if (!parsedRange) return false;
    const { inYmd, outYmd } = parsedRange;

    // 1. Scoped query from roomPlan blocks: kiểm tra giao thoa chính xác theo mốc thời gian (cho phép turnaround cùng ngày)
    if (hasRoomPlanConflictForRoom(planBlocks, r.id, parsedRange)) {
      return true;
    }

    const physicalStatus = getRoomStatus(r);
    const isTodayOrPast = inYmd <= todayYmd;

    // 2. Case: Đặt trong hiện tại (check-in hôm nay hoặc trước đó)
    // Chỉ chặn cứng phòng quá hạn trả; phòng chờ dọn vẫn có thể đặt cho 14:00 hôm nay;
    // phòng đang ở sẽ để bước so sánh mốc thời gian lưu trú quyết định (hỗ trợ turnaround 12:00 -> 14:00)
    if (isTodayOrPast) {
      if (physicalStatus === "overdue") {
        return true;
      }
      const hasLiveStay = Boolean(r.activeStay && !r.activeStay.checkedOutAt);
      if (
        (physicalStatus === "occupied" || hasLiveStay) &&
        !r.activeStay?.plannedCheckOutAt
      ) {
        return true;
      }
    }

    // 3. Khách đang lưu trú (activeStay)
    if (
      r.activeStay &&
      !r.activeStay.checkedOutAt &&
      r.activeStay.plannedCheckOutAt
    ) {
      const stayStartRaw =
        r.activeStay.checkedInAt ??
        r.activeStay.plannedCheckInAt ??
        "1970-01-01T00:00:00.000Z";
      if (
        isTimestampOrDateOverlapping(
          stayStartRaw,
          r.activeStay.plannedCheckOutAt,
          parsedRange,
          toVietnamDateString(
            r.activeStay.checkedInAt ?? r.activeStay.plannedCheckInAt,
          ) ?? todayYmd,
          toVietnamDateString(r.activeStay.plannedCheckOutAt),
        )
      ) {
        return true;
      }
    }

    // 4. Lịch đặt trước đã phân bổ phòng (projectedReservation)
    if (
      r.projectedReservation?.plannedCheckInAt &&
      r.projectedReservation?.plannedCheckOutAt
    ) {
      if (
        isTimestampOrDateOverlapping(
          r.projectedReservation.plannedCheckInAt,
          r.projectedReservation.plannedCheckOutAt,
          parsedRange,
        )
      ) {
        return true;
      }
    }

    // 5. Lịch đặt trước sắp tới (upcomingReservation)
    if (
      r.upcomingReservation?.plannedCheckInAt &&
      r.upcomingReservation?.plannedCheckOutAt
    ) {
      if (
        isTimestampOrDateOverlapping(
          r.upcomingReservation.plannedCheckInAt,
          r.upcomingReservation.plannedCheckOutAt,
          parsedRange,
        )
      ) {
        return true;
      }
    }

    // 6. Danh sách khách đặt trước (arrivalsList)
    for (const arr of arrivalsList) {
      if (arr.roomId !== r.id) continue;
      if (
        arr.status === "CHECKED_IN" ||
        arr.status === "CANCELLED" ||
        arr.status === "NO_SHOW"
      ) {
        continue;
      }
      if (
        isTimestampOrDateOverlapping(
          arr.plannedCheckInAt,
          arr.plannedCheckOutAt,
          parsedRange,
        )
      ) {
        return true;
      }
    }

    // 7. Kênh OTA
    if (otaBookings && otaBookings.length > 0) {
      const roomNum = getRoomNumber(r).toUpperCase();
      for (const ota of otaBookings) {
        if (ota.status === "CANCELLED" || !ota.roomNumber) continue;
        if (ota.roomNumber.trim().toUpperCase() !== roomNum) continue;
        const oIn = ota.checkInDate ? (safeToVietnamYmd(ota.checkInDate) || ota.checkInDate.slice(0, 10)) : "";
        const oOut = ota.checkOutDate ? (safeToVietnamYmd(ota.checkOutDate) || ota.checkOutDate.slice(0, 10)) : "";
        if (oIn && oOut && inYmd < oOut && outYmd > oIn) {
          return true;
        }
      }
    }

    return false;
  }

  const roomPoolMap = useMemo(() => {
    const map = new Map<string, HotelRoomSummary>();
    for (const r of initialRoomsPage.items) {
      map.set(r.id, r);
    }
    for (const r of rooms) {
      map.set(r.id, r);
    }
    if (bulkPlanData?.rooms) {
      for (const pr of bulkPlanData.rooms) {
        if (!map.has(pr.id)) {
          map.set(pr.id, {
            id: pr.id,
            hotelId,
            roomNumber: pr.roomNumber,
            floor: pr.floor,
            type: pr.roomTypeName || (pr as { type?: string }).type || "Tiêu chuẩn",
            roomTypeId: pr.roomTypeId || undefined,
            status: pr.status as HotelRoomSummary["status"],
            physicalStatus: (pr as { physicalStatus?: string }).physicalStatus || pr.status,
            price: pr.price ?? null,
            createdAt: "",
            updatedAt: "",
          } as HotelRoomSummary);
        }
      }
    }
    return map;
  }, [initialRoomsPage.items, rooms, bulkPlanData?.rooms, hotelId]);

  const roomPool = useMemo(() => Array.from(roomPoolMap.values()), [roomPoolMap]);

  const bulkCandidateRooms = useMemo(() => {
    return roomPool.map((room) => {
      const physicalStatus = getRoomStatus(room);
      const isOverdueNow =
        physicalStatus === "overdue" ||
        Boolean(room.statusConflictCode?.toUpperCase().includes("OVERDUE"));
      const isOverdueConflict =
        isOverdueNow && Boolean(bulkCheckInDate && bulkCheckInDate <= todayYmd);
      const isConflicting =
        isRoomConflictingForDates(
          room,
          bulkCheckInDate,
          bulkCheckOutDate,
          bulkPlanData?.blocks,
        ) ||
        bulkConflictRoomIds.has(room.id) ||
        isOverdueConflict;
      const isUnavailable =
        physicalStatus === "maintenance" || physicalStatus === "blocked";

      // Phân loại trạng thái chi tiết đồng màu với Sơ đồ phòng
      const inYmd = bulkCheckInDate
        ? (bulkCheckInDate.includes("T") ? bulkCheckInDate.slice(0, 10) : bulkCheckInDate)
        : todayYmd;
      const outYmd = bulkCheckOutDate
        ? (bulkCheckOutDate.includes("T") ? bulkCheckOutDate.slice(0, 10) : bulkCheckOutDate)
        : todayYmd;
      const isTodayOrPast = inYmd <= todayYmd;

      let statusKey: "conflict" | "overdue" | "stay" | "reservation" | "processing" | "maintenance" | "ready" = "ready";
      let statusLabel = "Sẵn sàng";
      let statusBadgeClass = "bg-emerald-100 text-emerald-800 border-emerald-200";
      let statusCardClass = "border-emerald-200/80 bg-white hover:border-purple-300 hover:bg-emerald-50/20";
      let statusTooltip = "Phòng trống sẵn sàng đón khách";

      if (bulkConflictRoomIds.has(room.id)) {
        statusKey = "conflict";
        statusLabel = "Xung đột";
        statusBadgeClass = "bg-rose-100 text-rose-800 border-rose-200";
        statusCardClass = "border-rose-300 bg-rose-50/60 opacity-80";
        statusTooltip = "Phòng bị xung đột lịch trên hệ thống";
      } else if (isOverdueNow) {
        statusKey = "overdue";
        statusLabel = "Quá hạn trả";
        statusBadgeClass = "bg-rose-100 text-rose-800 border-rose-200";
        statusCardClass = "border-rose-300 bg-rose-50/60 opacity-80";
        statusTooltip = "Phòng đang quá hạn trả chưa check-out";
      } else if (isUnavailable) {
        statusKey = "maintenance";
        statusLabel = "Đã khóa";
        statusBadgeClass = "bg-slate-200 text-slate-700 border-slate-300";
        statusCardClass = "border-slate-200 bg-slate-100/70 opacity-60";
        statusTooltip = "Phòng đang bị khóa, tạm ngưng đón khách";
      } else if (isConflicting) {
        // Kiểm tra xem phòng vướng do Đang ở (Stay), Chờ dọn (Processing), hay Đặt trước (Reservation)
        const intersectingStayBlock = bulkPlanData?.blocks?.find(
          (b) =>
            b.roomId === room.id &&
            b.kind === "STAY" &&
            b.status !== "CANCELLED" &&
            b.startDate &&
            b.endDate &&
            inYmd < b.endDate.slice(0, 10) &&
            outYmd > b.startDate.slice(0, 10),
        );
        const activeStayEndStr =
          room.activeStay && !room.activeStay.checkedOutAt && room.activeStay.plannedCheckOutAt
            ? toVietnamDateString(room.activeStay.plannedCheckOutAt)
            : null;
        const hasStayOverlap = Boolean(
          intersectingStayBlock ||
            (isTodayOrPast &&
              (physicalStatus === "occupied" ||
                Boolean(room.activeStay && !room.activeStay.checkedOutAt))) ||
            (activeStayEndStr && inYmd < activeStayEndStr),
        );
        const isProcessingToday = isTodayOrPast && physicalStatus === "processing";

        if (hasStayOverlap) {
          statusKey = "stay";
          statusLabel = "Đang ở";
          statusBadgeClass = "bg-sky-100 text-sky-800 border-sky-200";
          statusCardClass = "border-sky-200 bg-sky-50/40 opacity-75";
          statusTooltip = "Phòng đang có khách lưu trú trong khoảng thời gian này";
        } else if (isProcessingToday) {
          statusKey = "processing";
          statusLabel = "Chờ dọn";
          statusBadgeClass = "bg-amber-100 text-amber-800 border-amber-200";
          statusCardClass = "border-amber-200 bg-amber-50/40 opacity-75";
          statusTooltip = "Phòng đang chờ dọn buồng, chưa sẵn sàng nhận khách hôm nay";
        } else {
          statusKey = "reservation";
          statusLabel = "Đã đặt";
          statusBadgeClass = "bg-purple-100 text-purple-800 border-purple-200";
          statusCardClass = "border-purple-200 bg-purple-50/40 opacity-75";
          statusTooltip = "Phòng đã có lịch đặt trước trong khoảng thời gian này";
        }
      }

      return {
        room,
        isConflicting,
        isUnavailable,
        isSelectable: !isConflicting && !isUnavailable,
        detailedStatus: {
          key: statusKey,
          label: statusLabel,
          badgeClass: statusBadgeClass,
          cardClass: statusCardClass,
          tooltip: statusTooltip,
        },
      };
    });
  }, [
    roomPool,
    bulkCheckInDate,
    bulkCheckOutDate,
    bulkConflictRoomIds,
    bulkPlanData?.blocks,
    todayYmd,
    arrivalsList,
    otaBookings,
  ]);

  useEffect(() => {
    if (!isBulkModalOpen || bulkSelectedRoomIds.size === 0) return;
    const selectableIds = new Set(
      bulkCandidateRooms.filter((item) => item.isSelectable).map((item) => item.room.id),
    );
    let hasInvalid = false;
    for (const id of bulkSelectedRoomIds) {
      if (!selectableIds.has(id)) {
        hasInvalid = true;
        break;
      }
    }
    if (hasInvalid) {
      queueMicrotask(() => {
        setBulkSelectedRoomIds((prev) => {
          const next = new Set<string>();
          for (const id of prev) {
            if (selectableIds.has(id)) next.add(id);
          }
          return next;
        });
      });
    }
  }, [isBulkModalOpen, bulkCandidateRooms, bulkSelectedRoomIds]);

  const roomTypeSummaryList = useMemo(() => {
    const map = new Map<
      string,
      {
        roomTypeId: string;
        name: string;
        availableCount: number;
        totalCount: number;
        price: number | null;
      }
    >();

    for (const { room, isSelectable } of bulkCandidateRooms) {
      const name = room.type?.trim() || "Tiêu chuẩn";
      const roomTypeId = room.roomTypeId || name;
      const existing = map.get(name);
      const roomPrice = extractRoomBasePrice(room);

      if (!existing) {
        map.set(name, {
          roomTypeId,
          name,
          availableCount: isSelectable ? 1 : 0,
          totalCount: 1,
          price: roomPrice,
        });
      } else {
        existing.totalCount += 1;
        if (isSelectable) {
          existing.availableCount += 1;
        }
        if (existing.roomTypeId === name && room.roomTypeId) {
          existing.roomTypeId = room.roomTypeId;
        }
        if (!existing.price && roomPrice) {
          existing.price = roomPrice;
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [bulkCandidateRooms]);

  const bulkTotalAutoCount = useMemo(
    () => Object.values(bulkRoomTypeCounts).reduce((a, b) => a + b, 0),
    [bulkRoomTypeCounts],
  );

  const hasOverallocatedRoomType = useMemo(
    () =>
      roomTypeSummaryList.some(
        (rt) => (bulkRoomTypeCounts[rt.roomTypeId] || 0) > rt.availableCount,
      ),
    [roomTypeSummaryList, bulkRoomTypeCounts],
  );

  useEffect(() => {
    if (!isBulkModalOpen) return;
    queueMicrotask(() => {
      setBulkRoomTypeCounts((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [rtId, count] of Object.entries(next)) {
          const rt = roomTypeSummaryList.find((item) => item.roomTypeId === rtId);
          const max = rt?.availableCount ?? 0;
          if (count > max) {
            changed = true;
            if (max <= 0) {
              delete next[rtId];
            } else {
              next[rtId] = max;
            }
          }
        }
        return changed ? next : prev;
      });
    });
  }, [roomTypeSummaryList, isBulkModalOpen]);

  const filteredBulkRooms = bulkCandidateRooms.filter(({ room }) => {
    if (bulkFloorFilter !== "all" && room.floor !== bulkFloorFilter)
      return false;
    if (
      bulkTypeFilter !== "all" &&
      (room.type || "Tiêu chuẩn") !== bulkTypeFilter
    )
      return false;
    if (bulkSearchQuery.trim()) {
      const q = bulkSearchQuery.trim().toLowerCase();
      const num = (room.roomNumber || "").toLowerCase();
      const t = (room.type || "").toLowerCase();
      if (!num.includes(q) && !t.includes(q)) return false;
    }
    return true;
  });

  const bulkNightsCount = useMemo(() => {
    if (!bulkCheckInDate || !bulkCheckOutDate) return 1;
    const inTime = new Date(bulkCheckInDate).getTime();
    const outTime = new Date(bulkCheckOutDate).getTime();
    if (isNaN(inTime) || isNaN(outTime) || outTime <= inTime) return 1;
    return Math.max(1, Math.round((outTime - inTime) / (1000 * 60 * 60 * 24)));
  }, [bulkCheckInDate, bulkCheckOutDate]);

  const bulkNightDates = useMemo(() => {
    if (!bulkCheckInDate || !bulkCheckOutDate) return [];
    const start = new Date(`${bulkCheckInDate.slice(0, 10)}T00:00:00`);
    const end = new Date(`${bulkCheckOutDate.slice(0, 10)}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return [];
    const dates: string[] = [];
    const cur = new Date(start);
    while (cur < end) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, "0");
      const d = String(cur.getDate()).padStart(2, "0");
      dates.push(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() + 1);
    }
    return dates;
  }, [bulkCheckInDate, bulkCheckOutDate]);

  const reservationNightDates = useMemo(() => {
    if (!reservationCheckIn || !reservationCheckOut) return [];
    const start = new Date(reservationCheckIn);
    const end = new Date(reservationCheckOut);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return [];
    const dates: string[] = [];
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const endDate = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    while (cur < endDate) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, "0");
      const d = String(cur.getDate()).padStart(2, "0");
      dates.push(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() + 1);
    }
    return dates;
  }, [reservationCheckIn, reservationCheckOut]);

  const addBulkPrebookedService = useCallback(
    (name: string, defaultPrice: number = 0) => {
      setBulkPrebookedServices((prev) => [
        ...prev,
        {
          id: `prebook_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name,
          quantity: 1,
          unitPrice: defaultPrice,
          total: defaultPrice,
        },
      ]);
    },
    [],
  );

  const updateBulkPrebookedService = useCallback(
    (id: string, updates: Partial<PrebookedServiceItem>) => {
      setBulkPrebookedServices((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          const next = { ...item, ...updates };
          next.total = Math.max(0, (next.quantity || 1) * (next.unitPrice || 0));
          return next;
        }),
      );
    },
    [],
  );

  const removeBulkPrebookedService = useCallback((id: string) => {
    setBulkPrebookedServices((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const addReservationPrebookedService = useCallback(
    (name: string, defaultPrice: number = 0) => {
      setReservationPrebookedServices((prev) => [
        ...prev,
        {
          id: `res_prebook_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name,
          quantity: 1,
          unitPrice: defaultPrice,
          total: defaultPrice,
        },
      ]);
    },
    [],
  );

  const updateReservationPrebookedService = useCallback(
    (id: string, updates: Partial<PrebookedServiceItem>) => {
      setReservationPrebookedServices((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          const next = { ...item, ...updates };
          next.total = Math.max(0, (next.quantity || 1) * (next.unitPrice || 0));
          return next;
        }),
      );
    },
    [],
  );

  const removeReservationPrebookedService = useCallback((id: string) => {
    setReservationPrebookedServices((prev) =>
      prev.filter((item) => item.id !== id),
    );
  }, []);

  const bulkEstimatedServicesTotal = useMemo(
    () => bulkPrebookedServices.reduce((sum, s) => sum + (s.total || 0), 0),
    [bulkPrebookedServices],
  );

  const bulkEstimatedTotalPrice = useMemo(() => {
    let roomTotal = 0;
    if (bulkMode === "auto") {
      for (const rt of roomTypeSummaryList) {
        const count = bulkRoomTypeCounts[rt.roomTypeId] || 0;
        if (count > 0) {
          const defaultRate =
            bulkRoomTypeCustomPrices[rt.roomTypeId] ?? rt.price ?? 0;
          if (bulkIsCustomNightlyRates && bulkNightDates.length > 0) {
            const sumOfNights = bulkNightDates.reduce(
              (sum, d) => sum + (bulkNightlyRates[d] ?? defaultRate),
              0,
            );
            roomTotal += sumOfNights * count;
          } else {
            roomTotal += defaultRate * count * bulkNightsCount;
          }
        }
      }
    } else {
      for (const roomId of bulkSelectedRoomIds) {
        const room = roomPoolMap.get(roomId);
        const defaultRate =
          bulkRoomCustomPrices[roomId] ??
          (typeof room?.price === "number" ? room.price : 0);
        if (bulkIsCustomNightlyRates && bulkNightDates.length > 0) {
          const sumOfNights = bulkNightDates.reduce(
            (sum, d) => sum + (bulkNightlyRates[d] ?? defaultRate),
            0,
          );
          roomTotal += sumOfNights;
        } else {
          roomTotal += defaultRate * bulkNightsCount;
        }
      }
    }

    return roomTotal + bulkEstimatedServicesTotal;
  }, [
    bulkMode,
    bulkRoomTypeCounts,
    bulkRoomTypeCustomPrices,
    roomTypeSummaryList,
    bulkSelectedRoomIds,
    bulkRoomCustomPrices,
    bulkNightsCount,
    roomPoolMap,
    bulkIsCustomNightlyRates,
    bulkNightDates,
    bulkNightlyRates,
    bulkEstimatedServicesTotal,
  ]);

  const bulkEstimatedRoomsTotal = useMemo(
    () => Math.max(0, bulkEstimatedTotalPrice - bulkEstimatedServicesTotal),
    [bulkEstimatedTotalPrice, bulkEstimatedServicesTotal],
  );

  const reservationEstimatedServicesTotal = useMemo(
    () =>
      reservationPrebookedServices.reduce(
        (sum, s) => sum + (s.total || 0),
        0,
      ),
    [reservationPrebookedServices],
  );

  const selectedReservationRoomPrice = selectedReservationRoom?.price;
  const reservationEstimatedRoomsTotal = useMemo(() => {
    const baseRateNum = reservationNightlyRate
      ? Number(reservationNightlyRate.replace(/\D/g, "")) || 0
      : selectedReservationRoomPrice
        ? Number(selectedReservationRoomPrice)
        : 0;

    if (reservationIsCustomNightlyRates && reservationNightDates.length > 0) {
      return reservationNightDates.reduce(
        (sum, d) => sum + (reservationNightlyRates[d] ?? baseRateNum),
        0,
      );
    }
    return baseRateNum * Math.max(1, reservationNightDates.length);
  }, [
    reservationNightlyRate,
    selectedReservationRoomPrice,
    reservationIsCustomNightlyRates,
    reservationNightDates,
    reservationNightlyRates,
  ]);

  const reservationEstimatedTotalPrice = useMemo(
    () => reservationEstimatedRoomsTotal + reservationEstimatedServicesTotal,
    [reservationEstimatedRoomsTotal, reservationEstimatedServicesTotal],
  );

  const bulkDepositNumeric = useMemo(() => {
    if (!bulkDepositAmount) return 0;
    const digits = bulkDepositAmount.replace(/\D/g, "");
    return digits ? Number(digits) : 0;
  }, [bulkDepositAmount]);

  const reservationDepositNumeric = useMemo(() => {
    if (!reservationDepositAmount) return 0;
    const digits = reservationDepositAmount.replace(/\D/g, "");
    return digits ? Number(digits) : 0;
  }, [reservationDepositAmount]);

  function handleApplyBulkDepositPercent(percent: number) {
    if (bulkEstimatedTotalPrice <= 0) return;
    const calc = Math.round((bulkEstimatedTotalPrice * percent) / 100);
    const rounded = Math.round(calc / 1000) * 1000;
    setBulkDepositAmount(String(rounded));
  }

  function handleApplyReservationDepositPercent(percent: number) {
    if (reservationEstimatedTotalPrice <= 0) return;
    const calc = Math.round((reservationEstimatedTotalPrice * percent) / 100);
    const rounded = Math.round(calc / 1000) * 1000;
    setReservationDepositAmount(String(rounded));
  }

  const initialReservationRoomPrice = initialReservationRoom?.price;
  const reservationBaseRate = useMemo(() => {
    if (selectedReservationRoomPrice && Number(selectedReservationRoomPrice) > 0) {
      return Number(selectedReservationRoomPrice);
    }
    if (initialReservationRoomPrice && Number(initialReservationRoomPrice) > 0) {
      return Number(initialReservationRoomPrice);
    }
    return 0;
  }, [selectedReservationRoomPrice, initialReservationRoomPrice]);

  const reservationCurrentNumericRate = useMemo(() => {
    return reservationNightlyRate
      ? Number(reservationNightlyRate.replace(/\D/g, "")) || 0
      : reservationBaseRate;
  }, [reservationNightlyRate, reservationBaseRate]);

  const reservationRateDiffPercent = useMemo(() => {
    if (reservationBaseRate <= 0 || reservationCurrentNumericRate <= 0) return 0;
    const diff = reservationCurrentNumericRate - reservationBaseRate;
    return Math.round((diff / reservationBaseRate) * 100);
  }, [reservationBaseRate, reservationCurrentNumericRate]);

  const reservationHasPriceDiff = useMemo(() => {
    return reservationBaseRate > 0 && reservationCurrentNumericRate !== reservationBaseRate;
  }, [reservationBaseRate, reservationCurrentNumericRate]);

  const handleApplyReservationRatePercent = useCallback(
    (percentDelta: number) => {
      const anchor = reservationBaseRate > 0 ? reservationBaseRate : reservationCurrentNumericRate;
      if (anchor <= 0) return;
      const factor = 1 + percentDelta / 100;
      const newRate = Math.max(0, Math.round((anchor * factor) / 1000) * 1000);
      setReservationNightlyRate(String(newRate));
    },
    [reservationBaseRate, reservationCurrentNumericRate],
  );

  const handleResetReservationBaseRate = useCallback(() => {
    if (reservationBaseRate > 0) {
      setReservationNightlyRate(String(reservationBaseRate));
    }
  }, [reservationBaseRate]);

  const reservationNightsCount = useMemo(() => {
    if (!reservationCheckIn || !reservationCheckOut) return 1;
    const start = new Date(reservationCheckIn);
    const end = new Date(reservationCheckOut);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return 1;
    const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    return Math.max(1, Math.round((endDay.getTime() - startDay.getTime()) / 86400000));
  }, [reservationCheckIn, reservationCheckOut]);

  const handleApplyReservationNights = useCallback(
    (targetNights: number) => {
      if (targetNights < 1 || !reservationCheckIn) return;
      const inDate = new Date(reservationCheckIn);
      if (isNaN(inDate.getTime())) return;
      const outDate = new Date(
        inDate.getFullYear(),
        inDate.getMonth(),
        inDate.getDate() + targetNights,
      );
      let outHours = 12;
      let outMinutes = 0;
      if (reservationCheckOut && reservationCheckOut.includes("T")) {
        const timePart = reservationCheckOut.split("T")[1]?.slice(0, 5);
        if (timePart) {
          const parts = timePart.split(":");
          outHours = Number(parts[0]) || 12;
          outMinutes = Number(parts[1]) || 0;
        }
      }
      outDate.setHours(outHours, outMinutes, 0, 0);
      const y = outDate.getFullYear();
      const m = String(outDate.getMonth() + 1).padStart(2, "0");
      const d = String(outDate.getDate()).padStart(2, "0");
      const hh = String(outHours).padStart(2, "0");
      const mm = String(outMinutes).padStart(2, "0");
      setReservationCheckOut(`${y}-${m}-${d}T${hh}:${mm}`);
    },
    [reservationCheckIn, reservationCheckOut],
  );

  function renderBulkNightlyRatesSection() {
    if (bulkNightDates.length < 2) return null;

    return (
      <div className="rounded-2xl border border-purple-200/90 bg-purple-50/40 p-3.5 transition-all">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
              <VsIcon name="calendar_month" className="text-base" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-purple-950">
                  Giá các đêm khác nhau
                </span>
                <span className="rounded-full bg-purple-200/80 px-2 py-0.5 text-xs font-bold text-purple-900 whitespace-nowrap">
                  {bulkNightDates.length} đêm
                </span>
              </div>
              <p className="text-xs text-purple-800/80 mt-0.5 text-pretty">
                Tùy chỉnh đơn giá theo từng đêm (ngày lễ, cuối tuần hoặc giá khuyến mãi theo ngày).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBulkIsCustomNightlyRates((prev) => !prev)}
            className="px-3 py-1.5 rounded-xl border border-purple-300 bg-white text-xs font-bold text-purple-800 hover:bg-purple-100 transition whitespace-nowrap cursor-pointer shadow-2xs"
          >
            {bulkIsCustomNightlyRates ? "Tắt tùy chỉnh riêng" : "Tùy chỉnh giá từng đêm"}
          </button>
        </div>

        {bulkIsCustomNightlyRates && (
          <div className="mt-3 pt-3 border-t border-purple-200/70">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {bulkNightDates.map((dateStr, idx) => {
                const weekday = getVnWeekday(dateStr);
                const currentVal = bulkNightlyRates[dateStr] ?? "";
                return (
                  <div
                    key={dateStr}
                    className="p-2.5 rounded-xl bg-white border border-purple-200 shadow-2xs flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-bold text-slate-800">
                        Đêm {idx + 1} ({weekday})
                      </span>
                      <span className="text-slate-500 font-medium">
                        {formatVnDateStr(dateStr)}
                      </span>
                    </div>
                    <div className="relative flex items-center mt-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="Theo giá loại phòng"
                        value={formatPriceInput(currentVal)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, "");
                          setBulkNightlyRates((prev) => ({
                            ...prev,
                            [dateStr]: digits ? Number(digits) : 0,
                          }));
                        }}
                        className="w-full text-xs font-bold text-purple-950 bg-purple-50/30 border border-purple-200 rounded-lg pl-2 pr-9 py-1.5 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 outline-none"
                      />
                      <span className="absolute right-2 text-xs font-semibold text-slate-400 pointer-events-none">
                        đ
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  function renderBulkPrebookedServicesSection() {
    return (
      <div className="rounded-2xl border border-slate-200/90 bg-slate-50/80 p-4 sm:p-5 transition-all">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 shadow-2xs shrink-0">
              <VsIcon name="add_shopping_cart" className="text-lg" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900">
                Phụ thu & Dịch vụ đặt trước
              </span>
              {bulkPrebookedServices.length > 0 ? (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 whitespace-nowrap">
                  {bulkPrebookedServices.length} mục · {formatMoney({ price: bulkEstimatedServicesTotal, currency: "VND" })}
                </span>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => addBulkPrebookedService("", 0)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 transition whitespace-nowrap cursor-pointer shadow-2xs"
          >
            <VsIcon name="add" className="text-sm" />
            <span>Thêm dịch vụ</span>
          </button>
        </div>

        {/* Quick preset buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
          <span className="text-xs font-bold text-slate-500 mr-0.5">
            Gợi ý nhanh:
          </span>
          {PREBOOKED_SERVICE_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => addBulkPrebookedService(preset.name, preset.defaultPrice)}
              className="group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50 text-xs font-semibold text-slate-700 hover:text-emerald-900 transition cursor-pointer shadow-2xs whitespace-nowrap"
            >
              <VsIcon name="add" className="text-xs text-emerald-600 group-hover:scale-110 transition-transform" />
              <span>{preset.name}</span>
              <span className="text-slate-400 font-normal">
                ({new Intl.NumberFormat("vi-VN").format(preset.defaultPrice)}₫)
              </span>
            </button>
          ))}
        </div>

        {/* Prebooked Services List */}
        {bulkPrebookedServices.length > 0 ? (
          <div className="mt-3 divide-y divide-slate-200/80 rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
            <div className="grid grid-cols-12 gap-3 bg-slate-100/90 px-4 py-2.5 text-xs font-bold text-slate-600 uppercase tracking-wider">
              <div className="col-span-5">Tên dịch vụ / Phụ thu</div>
              <div className="col-span-2 text-center">Số lượng</div>
              <div className="col-span-2 text-right">Đơn giá (₫)</div>
              <div className="col-span-3 text-right pr-2">Thành tiền</div>
            </div>
            {bulkPrebookedServices.map((item) => (
              <div
                key={item.id}
                className="grid grid-cols-12 gap-3 px-4 py-2.5 items-center hover:bg-slate-50/80 transition text-xs"
              >
                <div className="col-span-5">
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => updateBulkPrebookedService(item.id, { name: e.target.value })}
                    placeholder="Nhập tên dịch vụ..."
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition"
                  />
                </div>
                <div className="col-span-2 flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateBulkPrebookedService(item.id, { quantity: Math.max(1, item.quantity - 1) })}
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center font-bold text-slate-700 transition cursor-pointer shadow-2xs"
                  >
                    -
                  </button>
                  <span className="w-7 text-center font-bold text-slate-800 text-xs">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateBulkPrebookedService(item.id, { quantity: item.quantity + 1 })}
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center font-bold text-slate-700 transition cursor-pointer shadow-2xs"
                  >
                    +
                  </button>
                </div>
                <div className="col-span-2 text-right">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatPriceInput(item.unitPrice)}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "");
                      updateBulkPrebookedService(item.id, { unitPrice: digits ? Number(digits) : 0 });
                    }}
                    placeholder="0"
                    className="w-full h-9 px-3 text-right rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition"
                  />
                </div>
                <div className="col-span-3 flex items-center justify-end gap-2">
                  <span className="font-bold text-slate-900 text-xs sm:text-sm whitespace-nowrap">
                    {formatMoney({ price: item.total, currency: "VND" })}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeBulkPrebookedService(item.id)}
                    className="h-8 w-8 text-slate-400 hover:text-rose-600 rounded-lg flex items-center justify-center hover:bg-rose-50 transition cursor-pointer"
                    title="Xóa dịch vụ này"
                  >
                    <VsIcon name="delete" className="text-base" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  function renderReservationPriceAdjustmentControls() {
    const hasBaseRate = reservationBaseRate > 0;
    const diffPct = reservationRateDiffPercent;
    const hasDiff = reservationHasPriceDiff;

    return (
      <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 p-3 space-y-2.5">
        {/* Hàng 1: Giá niêm yết + Badge chênh lệch + Nút Reset về giá gốc */}
        {hasBaseRate ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 text-xs">
            <div className="flex flex-wrap items-center gap-1.5 text-slate-700">
              <span className="font-medium text-slate-500">Giá niêm yết:</span>
              <strong className="font-bold text-slate-900">
                {new Intl.NumberFormat("vi-VN").format(reservationBaseRate)} ₫
              </strong>
              {hasDiff ? (
                diffPct < 0 ? (
                  <span className="font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-md whitespace-nowrap">
                    Giảm {Math.abs(diffPct)}% (−{new Intl.NumberFormat("vi-VN").format(reservationBaseRate - reservationCurrentNumericRate)} ₫)
                  </span>
                ) : (
                  <span className="font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md whitespace-nowrap">
                    Tăng {diffPct}% (+{new Intl.NumberFormat("vi-VN").format(reservationCurrentNumericRate - reservationBaseRate)} ₫)
                  </span>
                )
              ) : null}
            </div>

            {/* Nút Reset về giá gốc */}
            <button
              type="button"
              onClick={handleResetReservationBaseRate}
              disabled={!hasDiff}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold rounded-lg border transition cursor-pointer whitespace-nowrap shadow-2xs ${
                hasDiff
                  ? "bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 ring-1 ring-amber-200"
                  : "bg-white text-slate-400 border-slate-200 cursor-not-allowed opacity-60"
              }`}
              title="Khôi phục lại giá niêm yết ban đầu"
            >
              <VsIcon name="restart_alt" className="text-xs" />
              <span>Reset về giá gốc</span>
            </button>
          </div>
        ) : null}

        {/* Hàng 2: Tùy chỉnh theo % */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
            <VsIcon name="payments" className="text-sm text-emerald-700" />
            <span>Tùy chỉnh %:</span>
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const val = Number(reservationCustomPercent) || 0;
                if (val > 0) handleApplyReservationRatePercent(-val);
              }}
              disabled={!reservationCustomPercent || Number(reservationCustomPercent) <= 0}
              className="h-7 px-2.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shadow-2xs"
              title={`Giảm ${reservationCustomPercent}% so với giá niêm yết`}
            >
              − Giảm %
            </button>
            <div className="relative flex items-center">
              <input
                type="text"
                inputMode="numeric"
                value={reservationCustomPercent}
                onChange={(e) =>
                  setReservationCustomPercent(
                    e.target.value.replace(/\D/g, "").slice(0, 3),
                  )
                }
                placeholder="10"
                className="w-11 h-7 rounded-lg border border-slate-300 bg-white px-1 text-center text-xs font-black text-slate-900 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none"
              />
              <span className="ml-1 text-xs font-bold text-slate-500">%</span>
            </div>
            <button
              type="button"
              onClick={() => {
                const val = Number(reservationCustomPercent) || 0;
                if (val > 0) handleApplyReservationRatePercent(val);
              }}
              disabled={!reservationCustomPercent || Number(reservationCustomPercent) <= 0}
              className="h-7 px-2.5 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-50 text-emerald-700 text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shadow-2xs"
              title={`Tăng ${reservationCustomPercent}% so với giá niêm yết`}
            >
              + Tăng %
            </button>
          </div>
        </div>

        {/* Hàng 3 & 4: Các điểm nhanh 4 cột cân đối tuyệt đối */}
        <div className="space-y-1.5 pt-1.5 border-t border-slate-200/70">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-rose-700 w-20 shrink-0">
              Giảm nhanh:
            </span>
            <div className="flex-1 grid grid-cols-4 gap-1.5">
              {[-5, -10, -15, -20].map((pct) => {
                const isActive = diffPct === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => handleApplyReservationRatePercent(pct)}
                    className={`w-full py-1 text-xs font-bold rounded-lg border transition cursor-pointer whitespace-nowrap text-center shadow-2xs ${
                      isActive
                        ? "bg-rose-600 text-white border-rose-600 ring-2 ring-rose-200"
                        : "bg-white hover:bg-rose-50 text-rose-700 border-rose-200"
                    }`}
                    title={`Giảm ${Math.abs(pct)}% so với giá niêm yết`}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-emerald-700 w-20 shrink-0">
              Tăng nhanh:
            </span>
            <div className="flex-1 grid grid-cols-4 gap-1.5">
              {[5, 10, 15, 20].map((pct) => {
                const isActive = diffPct === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => handleApplyReservationRatePercent(pct)}
                    className={`w-full py-1 text-xs font-bold rounded-lg border transition cursor-pointer whitespace-nowrap text-center shadow-2xs ${
                      isActive
                        ? "bg-emerald-700 text-white border-emerald-700 ring-2 ring-emerald-200"
                        : "bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-200"
                    }`}
                    title={`Tăng ${pct}% so với giá niêm yết`}
                  >
                    +{pct}%
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  function renderReservationNightlyRatesSection() {
    if (reservationNightDates.length < 2) return null;

    const baseRateNum = reservationNightlyRate
      ? Number(reservationNightlyRate.replace(/\D/g, "")) || 0
      : selectedReservationRoom?.price
        ? Number(selectedReservationRoom.price)
        : 0;

    return (
      <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/40 p-3.5 transition-all">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <VsIcon name="calendar_month" className="text-base" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-emerald-950">
                  Giá các đêm khác nhau
                </span>
                <span className="rounded-full bg-emerald-200/80 px-2 py-0.5 text-xs font-bold text-emerald-900 whitespace-nowrap">
                  {reservationNightDates.length} đêm
                </span>
              </div>
              <p className="text-xs text-emerald-800/80 mt-0.5 text-pretty">
                Tùy chỉnh giá riêng từng đêm (cuối tuần, lễ hội hoặc thỏa thuận theo ngày).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReservationIsCustomNightlyRates((prev) => !prev)}
            className="px-3 py-1.5 rounded-xl border border-emerald-300 bg-white text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition whitespace-nowrap cursor-pointer shadow-2xs"
          >
            {reservationIsCustomNightlyRates ? "Tắt tùy chỉnh riêng" : "Tùy chỉnh giá từng đêm"}
          </button>
        </div>

        {reservationIsCustomNightlyRates && (
          <div className="mt-3 pt-3 border-t border-emerald-200/70">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {reservationNightDates.map((dateStr, idx) => {
                const weekday = getVnWeekday(dateStr);
                const currentVal = reservationNightlyRates[dateStr] ?? baseRateNum;
                return (
                  <div
                    key={dateStr}
                    className="p-2.5 rounded-xl bg-white border border-emerald-200 shadow-2xs flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-bold text-slate-800">
                        Đêm {idx + 1} ({weekday})
                      </span>
                      <span className="text-slate-500 font-medium">
                        {formatVnDateStr(dateStr)}
                      </span>
                    </div>
                    <div className="relative flex items-center mt-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder={baseRateNum > 0 ? String(baseRateNum) : "0"}
                        value={formatPriceInput(currentVal)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, "");
                          setReservationNightlyRates((prev) => ({
                            ...prev,
                            [dateStr]: digits ? Number(digits) : 0,
                          }));
                        }}
                        className="w-full text-xs font-bold text-emerald-950 bg-emerald-50/30 border border-emerald-200 rounded-lg pl-2 pr-9 py-1.5 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none"
                      />
                      <span className="absolute right-2 text-xs font-semibold text-slate-400 pointer-events-none">
                        đ
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  function renderReservationPrebookedServicesSection() {
    return (
      <div className="rounded-2xl border border-slate-200/90 bg-slate-50/80 p-4 sm:p-5 transition-all">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 shadow-2xs shrink-0">
              <VsIcon name="add_shopping_cart" className="text-lg" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900">
                Phụ thu & Dịch vụ đặt trước
              </span>
              {reservationPrebookedServices.length > 0 ? (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 whitespace-nowrap">
                  {reservationPrebookedServices.length} mục · {formatMoney({ price: reservationEstimatedServicesTotal, currency: "VND" })}
                </span>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => addReservationPrebookedService("", 0)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 transition whitespace-nowrap cursor-pointer shadow-2xs"
          >
            <VsIcon name="add" className="text-sm" />
            <span>Thêm dịch vụ</span>
          </button>
        </div>

        {/* Quick presets */}
        <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
          <span className="text-xs font-bold text-slate-500 mr-0.5">
            Gợi ý nhanh:
          </span>
          {PREBOOKED_SERVICE_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => addReservationPrebookedService(preset.name, preset.defaultPrice)}
              className="group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50 text-xs font-semibold text-slate-700 hover:text-emerald-900 transition cursor-pointer shadow-2xs whitespace-nowrap"
            >
              <VsIcon name="add" className="text-xs text-emerald-600 group-hover:scale-110 transition-transform" />
              <span>{preset.name}</span>
              <span className="text-slate-400 font-normal">
                ({new Intl.NumberFormat("vi-VN").format(preset.defaultPrice)}₫)
              </span>
            </button>
          ))}
        </div>

        {/* List of services */}
        {reservationPrebookedServices.length > 0 ? (
          <div className="mt-3 divide-y divide-slate-200/80 rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
            <div className="grid grid-cols-12 gap-3 bg-slate-100/90 px-4 py-2.5 text-xs font-bold text-slate-600 uppercase tracking-wider">
              <div className="col-span-5">Tên dịch vụ / Phụ thu</div>
              <div className="col-span-2 text-center">Số lượng</div>
              <div className="col-span-2 text-right">Đơn giá (₫)</div>
              <div className="col-span-3 text-right pr-2">Thành tiền</div>
            </div>
            {reservationPrebookedServices.map((item) => (
              <div
                key={item.id}
                className="grid grid-cols-12 gap-3 px-4 py-2.5 items-center hover:bg-slate-50/80 transition text-xs"
              >
                <div className="col-span-5">
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => updateReservationPrebookedService(item.id, { name: e.target.value })}
                    placeholder="Nhập tên dịch vụ..."
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition"
                  />
                </div>
                <div className="col-span-2 flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateReservationPrebookedService(item.id, { quantity: Math.max(1, item.quantity - 1) })}
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center font-bold text-slate-700 transition cursor-pointer shadow-2xs"
                  >
                    -
                  </button>
                  <span className="w-7 text-center font-bold text-slate-800 text-xs">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateReservationPrebookedService(item.id, { quantity: item.quantity + 1 })}
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center font-bold text-slate-700 transition cursor-pointer shadow-2xs"
                  >
                    +
                  </button>
                </div>
                <div className="col-span-2 text-right">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatPriceInput(item.unitPrice)}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "");
                      updateReservationPrebookedService(item.id, { unitPrice: digits ? Number(digits) : 0 });
                    }}
                    placeholder="0"
                    className="w-full h-9 px-3 text-right rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition"
                  />
                </div>
                <div className="col-span-3 flex items-center justify-end gap-2">
                  <span className="font-bold text-slate-900 text-xs sm:text-sm whitespace-nowrap">
                    {formatMoney({ price: item.total, currency: "VND" })}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeReservationPrebookedService(item.id)}
                    className="h-8 w-8 text-slate-400 hover:text-rose-600 rounded-lg flex items-center justify-center hover:bg-rose-50 transition cursor-pointer"
                    title="Xóa dịch vụ này"
                  >
                    <VsIcon name="delete" className="text-base" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  function renderBulkDepositSection() {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label
            htmlFor="bulk-deposit-amount"
            className="text-xs font-bold text-slate-700 whitespace-nowrap"
          >
            Tiền đặt cọc (₫):
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex items-center w-40 sm:w-48">
              <input
                id="bulk-deposit-amount"
                type="text"
                inputMode="numeric"
                value={formatPriceInput(bulkDepositAmount)}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, "");
                  setBulkDepositAmount(digits);
                }}
                placeholder="0"
                className="w-full text-xs sm:text-sm font-bold text-slate-900 bg-white border border-slate-300 rounded-lg pl-3 pr-8 py-1.5 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 outline-none"
              />
              <span className="absolute right-2.5 text-xs font-semibold text-slate-400 pointer-events-none">
                ₫
              </span>
            </div>
            <div className="inline-flex items-center gap-1">
              {[20, 50, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => handleApplyBulkDepositPercent(pct)}
                  className="px-2 py-1 text-xs font-bold text-purple-700 hover:bg-purple-100/70 bg-white rounded-lg border border-purple-200 transition cursor-pointer whitespace-nowrap"
                >
                  {pct}%
                </button>
              ))}
              {bulkDepositNumeric > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setBulkDepositAmount("");
                    setBulkDepositSplit(createPaymentSplitState("CASH"));
                  }}
                  className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer whitespace-nowrap"
                >
                  Xóa
                </button>
              )}
            </div>
          </div>
        </div>

        {bulkDepositNumeric > 0 ? (
          <div className="pt-2.5 border-t border-slate-200/80">
            <PaymentMethodSplitInput
              label="Phương thức nhận tiền cọc đoàn"
              value={bulkDepositSplit}
              onChange={setBulkDepositSplit}
              totalAmount={bulkDepositNumeric}
              allowedMethods={["CASH", "BANK_TRANSFER"]}
              compact
              disabled={isBulkSubmitting}
              idPrefix="bulk-deposit-payment"
            />
          </div>
        ) : null}
      </div>
    );
  }

  function renderReservationDepositSection() {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label
            htmlFor="reservation-deposit-amount"
            className="text-xs font-bold text-slate-700 whitespace-nowrap"
          >
            Tiền đặt cọc (₫):
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex items-center w-40 sm:w-48">
              <input
                id="reservation-deposit-amount"
                type="text"
                inputMode="numeric"
                value={formatPriceInput(reservationDepositAmount)}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, "");
                  setReservationDepositAmount(digits);
                }}
                placeholder="0"
                className="w-full text-xs sm:text-sm font-bold text-slate-900 bg-white border border-slate-300 rounded-lg pl-3 pr-8 py-1.5 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none"
              />
              <span className="absolute right-2.5 text-xs font-semibold text-slate-400 pointer-events-none">
                ₫
              </span>
            </div>
            <div className="inline-flex items-center gap-1">
              {[20, 50, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => handleApplyReservationDepositPercent(pct)}
                  className="px-2 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100/70 bg-white rounded-lg border border-emerald-200 transition cursor-pointer whitespace-nowrap"
                >
                  {pct}%
                </button>
              ))}
              {reservationDepositNumeric > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setReservationDepositAmount("");
                    setReservationDepositSplit(createPaymentSplitState("CASH"));
                  }}
                  className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer whitespace-nowrap"
                >
                  Xóa
                </button>
              )}
            </div>
          </div>
        </div>

        {reservationDepositNumeric > 0 ? (
          <div className="pt-2.5 border-t border-slate-200/80">
            <PaymentMethodSplitInput
              label="Phương thức nhận tiền cọc"
              value={reservationDepositSplit}
              onChange={setReservationDepositSplit}
              totalAmount={reservationDepositNumeric}
              allowedMethods={["CASH", "BANK_TRANSFER"]}
              compact
              disabled={reservationSubmitting}
              idPrefix="single-reservation-deposit-payment"
            />
          </div>
        ) : null}
      </div>
    );
  }

  async function submitBulkReservations(
    e?: React.FormEvent,
    checkInImmediately = false,
  ) {
    if (e) e.preventDefault();
    if (isBulkSubmitting) return;

    const trimmedLeadName = bulkLeadName.trim();
    if (!trimmedLeadName || trimmedLeadName.length < 2) {
      await showWarningAlert(
        "Thiếu thông tin",
        "Vui lòng nhập họ và tên người đại diện / trưởng đoàn (tối thiểu 2 ký tự).",
      );
      return;
    }

    if (!bulkCheckInDate || !bulkCheckOutDate) {
      await showWarningAlert(
        "Thiếu thông tin",
        "Vui lòng chọn ngày nhận phòng và ngày trả phòng hợp lệ.",
      );
      return;
    }

    if (bulkCheckInDate >= bulkCheckOutDate) {
      await showWarningAlert(
        "Thời gian không hợp lệ",
        "Ngày trả phòng phải sau ngày nhận phòng ít nhất 1 đêm.",
      );
      return;
    }

    const bulkDepositSplitCheck =
      bulkDepositNumeric > 0
        ? resolvePaymentSplit(bulkDepositSplit, bulkDepositNumeric, "VND")
        : null;
    if (bulkDepositSplitCheck && !bulkDepositSplitCheck.ok) {
      await showWarningAlert("Kiểm tra phân bổ tiền cọc đoàn", bulkDepositSplitCheck.error);
      return;
    }

    const isAuto = bulkMode === "auto";

    if (isAuto) {
      const totalRoomsCount = Object.values(bulkRoomTypeCounts).reduce(
        (a, b) => a + b,
        0,
      );
      if (totalRoomsCount < 1) {
        await showWarningAlert(
          "Chưa chọn phòng",
          "Vui lòng chọn số lượng ít nhất 1 phòng thuộc các loại phòng để đặt trước.",
        );
        return;
      }
      if (totalRoomsCount > 50) {
        await showWarningAlert(
          "Vượt quá số lượng",
          "Chỉ được đặt tối đa 50 phòng trong một lần đặt theo đoàn.",
        );
        return;
      }

      for (const rt of roomTypeSummaryList) {
        const count = bulkRoomTypeCounts[rt.roomTypeId] || 0;
        if (count > rt.availableCount) {
          await showWarningAlert(
            "Không đủ phòng trống",
            `Loại phòng "${rt.name}" chỉ còn ${rt.availableCount} phòng trống trong khoảng thời gian đã chọn (bạn đang chọn ${count} phòng). Vui lòng giảm số lượng hoặc chọn ngày khác.`,
          );
          return;
        }
      }
    } else {
      if (bulkSelectedRoomIds.size < 1) {
        await showWarningAlert(
          "Chưa chọn phòng",
          "Vui lòng chọn ít nhất 1 phòng trống từ danh sách để tiếp tục.",
        );
        return;
      }

      if (bulkSelectedRoomIds.size > 50) {
        await showWarningAlert(
          "Vượt quá số lượng",
          "Chỉ được chọn tối đa 50 phòng trong một lần đặt theo đoàn.",
        );
        return;
      }
    }

    try {
      const allocations = isAuto
        ? Object.entries(bulkRoomTypeCounts)
            .filter(([_, count]) => count > 0)
            .map(([roomTypeId, quantity]) => {
              const customRate = bulkRoomTypeCustomPrices[roomTypeId];
              const rt = roomTypeSummaryList.find((item) => item.roomTypeId === roomTypeId);
              const effectiveRate =
                customRate !== undefined && customRate !== null
                  ? customRate
                  : rt?.price ?? undefined;
              return {
                roomTypeId: rt?.roomTypeId ?? roomTypeId,
                quantity,
                ...(effectiveRate !== undefined && effectiveRate !== null
                  ? { rate: effectiveRate }
                  : {}),
              };
            })
        : undefined;

      const roomRates: Record<string, number> = {};
      if (!isAuto) {
        for (const roomId of bulkSelectedRoomIds) {
          const room = roomPoolMap.get(roomId);
          const customPrice = bulkRoomCustomPrices[roomId];
          const effectivePrice =
            customPrice !== undefined && customPrice !== null
              ? customPrice
              : extractRoomBasePrice(room);
          if (effectivePrice !== null && effectivePrice !== undefined) {
            roomRates[roomId] = effectivePrice;
          }
        }
      }

      const uniformRateNum = bulkUniformPrice.replace(/\D/g, "")
        ? Number(bulkUniformPrice.replace(/\D/g, ""))
        : undefined;

      const formattedCheckIn =
        parseHotelDatetimeToIso(bulkCheckInDate.includes("T") ? bulkCheckInDate : `${bulkCheckInDate}T14:00:00`) ||
        `${bulkCheckInDate}T14:00:00+07:00`;
      const formattedCheckOut =
        parseHotelDatetimeToIso(bulkCheckOutDate.includes("T") ? bulkCheckOutDate : `${bulkCheckOutDate}T12:00:00`) ||
        `${bulkCheckOutDate}T12:00:00+07:00`;

      // Resolve Booking Partner if new partner or Channex OTA was selected
      const effectivePartnerId = await resolveEffectivePartnerId({
        sourceCategory: bulkSourceCategory,
        sourcePartnerId: bulkSourcePartnerId,
        isAddingNewPartner: bulkIsAddingNewPartner,
        customPartnerName: bulkCustomPartnerName,
        notes: "Tự động tạo từ đặt phòng đoàn",
      });

      // Build Charge Lines (Nightly rates & Pre-booked extras)
      const chargeLines: Array<{
        lineType: "ROOM_NIGHT" | "EXTRA";
        serviceDate?: string;
        nameSnapshot: string;
        quantity: number;
        unitPriceSnapshot: number;
        totalSnapshot: number;
        currency: string;
      }> = [];

      if (bulkIsCustomNightlyRates && bulkNightDates.length > 0) {
        for (const d of bulkNightDates) {
          const rateForNight = bulkNightlyRates[d] ?? uniformRateNum ?? 0;
          chargeLines.push({
            lineType: "ROOM_NIGHT",
            serviceDate: `${d}T14:00:00+07:00`,
            nameSnapshot: `Tiền phòng đêm ${formatVnDateStr(d)}`,
            quantity: 1,
            unitPriceSnapshot: rateForNight,
            totalSnapshot: rateForNight,
            currency: "VND",
          });
        }
      }

      for (const s of bulkPrebookedServices) {
        if (s.name.trim() && s.unitPrice >= 0 && s.quantity > 0) {
          chargeLines.push({
            lineType: "EXTRA",
            nameSnapshot: s.name.trim(),
            quantity: s.quantity,
            unitPriceSnapshot: s.unitPrice,
            totalSnapshot: s.total,
            currency: "VND",
          });
        }
      }

      const payload: BulkReservationInput = isAuto
        ? {
            leadGuestName: trimmedLeadName,
            checkInDate: formattedCheckIn,
            checkOutDate: formattedCheckOut,
            allocations,
            autoAssign: true,
            ...(uniformRateNum !== undefined ? { rate: uniformRateNum } : {}),
            ...(chargeLines.length > 0 ? { chargeLines } : {}),
            sourceCategory: bulkSourceCategory,
            sourcePartnerId: effectivePartnerId,
            bookingOwnerUserId: currentUser?.id || null,
            externalBookingCode: bulkExternalBookingCode.trim() || null,
          }
        : {
            leadGuestName: trimmedLeadName,
            checkInDate: formattedCheckIn,
            checkOutDate: formattedCheckOut,
            roomIds: Array.from(bulkSelectedRoomIds),
            roomRates,
            ...(uniformRateNum !== undefined ? { rate: uniformRateNum } : {}),
            ...(chargeLines.length > 0 ? { chargeLines } : {}),
            sourceCategory: bulkSourceCategory,
            sourcePartnerId: effectivePartnerId,
            bookingOwnerUserId: currentUser?.id || null,
            externalBookingCode: bulkExternalBookingCode.trim() || null,
          };

      const result = await bulkReservationsMutation.mutateAsync(payload);

      let bulkDepositWarning: string | null = null;
      if (bulkDepositNumeric > 0 && result.groupCode) {
        try {
          await createBookingPaymentMutation.mutateAsync({
            groupCode: result.groupCode,
            intent: "DEPOSIT",
            inputMode: "AMOUNT",
            amount: bulkDepositNumeric,
            receivedAmount: bulkDepositNumeric,
            paymentMethod:
              bulkDepositSplitCheck &&
              bulkDepositSplitCheck.ok &&
              bulkDepositSplitCheck.method !== "OTHER"
                ? bulkDepositSplitCheck.method
                : "CASH",
            ...(bulkDepositSplitCheck &&
            bulkDepositSplitCheck.ok &&
            bulkDepositSplitCheck.splits
              ? { splits: bulkDepositSplitCheck.splits }
              : {}),
          });
        } catch (depositErr) {
          bulkDepositWarning = formatFriendlyHotelOpsError(depositErr) || "Chưa ghi nhận được tiền cọc đoàn. Vui lòng ghi nhận lại trong chi tiết đoàn.";
        }
      }

      setIsBulkModalOpen(false);
      setBulkSelectedRoomIds(new Set());
      setBulkConflictRoomIds(new Set());
      setBulkRoomTypeCounts({});
      setBulkRoomCustomPrices({});
      setBulkRoomTypeCustomPrices({});
      setBulkUniformPrice("");
      setBulkLeadName("");
      setBulkExternalBookingCode("");
      setBulkSourceCategory("DIRECT");
      setBulkSourcePartnerId("");
      setBulkCustomPartnerName("");
      setBulkIsAddingNewPartner(false);
      setBulkNightlyRates({});
      setBulkIsCustomNightlyRates(false);
      setBulkPrebookedServices([]);
      setBulkDepositAmount("");
      setBulkDepositSplit(createPaymentSplitState("CASH"));

      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await refetch();

      if (checkInImmediately || bulkCheckInImmediately) {
        setBulkCheckInImmediately(false);
        const targetRooms = buildGroupRoomItems({
          activeGroupCode: result.groupCode,
          initialArrivals: result.reservations,
          rooms,
        });
        openGroupCheckIn(result.groupCode, targetRooms);
        return;
      }

      await SwalVietSage.fire({
        icon: "success",
        title: "Đã tạo đặt trước",
        html: `
          <div style="font-size:14px;color:#334155;display:flex;flex-direction:column;gap:14px;margin-top:2px;">
            <p style="margin:0;text-align:center;color:#475569;font-size:14px;line-height:1.5;">
              <strong>${result.reservations.length} phòng</strong>${trimmedLeadName ? ` · <strong>${escapeHtml(trimmedLeadName)}</strong>` : ""}
            </p>
            <div style="padding:10px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
              <div style="text-align:left;">
                <span style="font-size:12px;color:#64748b;font-weight:500;display:block;margin-bottom:2px;">Mã đoàn</span>
                <strong style="font-size:16px;color:#0f172a;letter-spacing:0.5px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">${result.groupCode}</strong>
              </div>
              <button id="swal-btn-copy-bulk-code" type="button" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:8px;background:#ffffff;border:1px solid #cbd5e1;color:#1e293b;font-weight:600;font-size:12px;cursor:pointer;transition:all 0.15s ease;box-shadow:0 1px 2px rgba(0,0,0,0.05);white-space:nowrap;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
                <span id="swal-copy-label">Sao chép</span>
              </button>
            </div>
            ${bulkDepositWarning ? `
            <div style="padding:10px 12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;text-align:left;font-size:13px;color:#92400e;line-height:1.5;">
              <strong>Lưu ý tiền cọc:</strong> ${escapeHtml(bulkDepositWarning)}
            </div>
            ` : ""}
            ${canCheckInStay ? `
            <button id="swal-btn-check-in-group" type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:10px 16px;border-radius:12px;background:#7e22ce;color:#ffffff;font-weight:700;font-size:13px;cursor:pointer;border:none;box-shadow:0 1px 3px rgba(0,0,0,0.1);transition:background 0.15s ease;">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
              <span>Làm thủ tục nhận phòng ngay</span>
            </button>
            ` : ""}
            <button id="swal-btn-print-bulk-voucher" type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:10px 16px;border-radius:12px;background:#1e3a8a;color:#ffffff;font-weight:700;font-size:13px;cursor:pointer;border:none;box-shadow:0 1px 3px rgba(0,0,0,0.1);transition:background 0.15s ease;">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="14" y="14"/></svg>
              <span>In / Tải phiếu xác nhận đoàn</span>
            </button>
          </div>
        `,
        showConfirmButton: true,
        confirmButtonText: "Hoàn tất",
        didOpen: () => {
          const btn = document.getElementById("swal-btn-copy-bulk-code");
          const label = document.getElementById("swal-copy-label");
          if (btn) {
            btn.addEventListener("click", () => {
              void navigator.clipboard.writeText(result.groupCode);
              if (label) label.innerText = "Đã sao chép";
              btn.style.borderColor = "#86efac";
              btn.style.color = "#166534";
              btn.style.backgroundColor = "#f0fdf4";
              setTimeout(() => {
                if (label) label.innerText = "Sao chép";
                btn.style.borderColor = "#cbd5e1";
                btn.style.color = "#1e293b";
                btn.style.backgroundColor = "#ffffff";
              }, 2000);
            });
          }

          const checkInBtn = document.getElementById("swal-btn-check-in-group");
          if (checkInBtn) {
            checkInBtn.addEventListener("click", () => {
              SwalVietSage.close();
              const targetRooms = buildGroupRoomItems({
                activeGroupCode: result.groupCode,
                initialArrivals: result.reservations,
                rooms,
              });
              openGroupCheckIn(result.groupCode, targetRooms);
            });
          }

          const printBtn = document.getElementById("swal-btn-print-bulk-voucher");
          if (printBtn) {
            printBtn.addEventListener("click", () => {
              SwalVietSage.close();
              setConfirmationModalState({
                isOpen: true,
                mode: "group",
                groupCode: result.groupCode,
              });
            });
          }
        },
      });
    } catch (err: unknown) {
      const errorObj = err as {
        status?: number;
        data?: {
          code?: string;
          detail?: string;
          message?: string;
          unavailableRoomIds?: string[];
          conflictRoomIds?: string[];
          roomIds?: string[];
        };
        message?: string;
      };

      if (
        errorObj?.status === 409 ||
        errorObj?.data?.code === "BULK_RESERVATION_CONFLICT"
      ) {
        const rawUnavailable =
          errorObj.data?.unavailableRoomIds ||
          errorObj.data?.conflictRoomIds ||
          errorObj.data?.roomIds ||
          [];
        const conflictSet = new Set(
          Array.isArray(rawUnavailable) ? rawUnavailable : [],
        );
        setBulkConflictRoomIds(conflictSet);

        const conflictRoomNames = Array.from(conflictSet)
          .map((id) => {
            const found = roomPoolMap.get(id) || rooms.find((r) => r.id === id);
            if (found?.roomNumber) {
              return `P.${found.roomNumber}`;
            }
            if (/^\d+[A-Za-z]?$/.test(id)) {
              return `P.${id}`;
            }
            return null;
          })
          .filter((name): name is string => Boolean(name));

        let conflictDetailMsg = "";
        if (conflictRoomNames.length > 0) {
          conflictDetailMsg = `Các phòng sau đã có lịch đặt hoặc không khả dụng trong khoảng thời gian này: <strong>${conflictRoomNames.join(", ")}</strong>.`;
        } else {
          const rawMsg =
            errorObj.data?.detail ||
            errorObj.data?.message ||
            errorObj.message;
          if (
            !rawMsg ||
            rawMsg === "BULK_RESERVATION_CONFLICT" ||
            rawMsg === "ROOM_RESERVATION_OVERLAP" ||
            rawMsg === "ROOM_NOT_AVAILABLE"
          ) {
            conflictDetailMsg =
              "Một số phòng đã chọn bị trùng lịch đặt hoặc không khả dụng trong khoảng thời gian này.";
          } else {
            conflictDetailMsg = rawMsg;
          }
        }

        await SwalVietSage.fire({
          icon: "warning",
          title: "Xung đột lịch đặt phòng",
          html: `
            <div style="text-align:left;font-size:14px;color:#334155;line-height:1.6;">
              <p style="margin:0;">${conflictDetailMsg}</p>
            </div>
          `,
          confirmButtonText: "Đã hiểu",
        });
      } else {
        const msg =
          errorObj?.data?.detail ||
          errorObj?.data?.message ||
          errorObj?.message ||
          "Không thể tạo đặt phòng hàng loạt. Vui lòng kiểm tra lại.";
        await showErrorAlert("Lỗi đặt phòng", msg);
      }
    } finally {
      setBulkCheckInImmediately(false);
    }
  }

  function handleReservationNightlyRateChange(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const input = e.target;
    const rawValue = input.value;
    const selectionStart = input.selectionStart ?? rawValue.length;

    const digitsBeforeCursor = rawValue
      .slice(0, selectionStart)
      .replace(/\D/g, "").length;
    const rawDigits = rawValue.replace(/\D/g, "");
    setReservationNightlyRate(rawDigits);

    const formatted = rawDigits
      ? new Intl.NumberFormat("vi-VN").format(Number(rawDigits))
      : "";

    requestAnimationFrame(() => {
      if (reservationPriceInputRef.current) {
        let count = 0;
        let newCursor = 0;
        if (digitsBeforeCursor === 0) {
          newCursor = 0;
        } else {
          for (let i = 0; i < formatted.length; i++) {
            if (/\d/.test(formatted[i])) count++;
            if (count === digitsBeforeCursor) {
              newCursor = i + 1;
              break;
            }
          }
        }
        reservationPriceInputRef.current.setSelectionRange(
          newCursor,
          newCursor,
        );
      }
    });
  }

  function handleReservationPriceKeyDown(
    e: React.KeyboardEvent<HTMLInputElement>,
  ) {
    if (e.key === "Backspace") {
      const input = e.currentTarget;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      if (start !== null && start === end && start > 0) {
        if (input.value[start - 1] === ".") {
          e.preventDefault();
          const before = input.value.slice(0, start - 2);
          const after = input.value.slice(start);
          const newRaw = before + after;
          const rawDigits = newRaw.replace(/\D/g, "");
          setReservationNightlyRate(rawDigits);
          const formatted = rawDigits
            ? new Intl.NumberFormat("vi-VN").format(Number(rawDigits))
            : "";
          const digitsBefore = before.replace(/\D/g, "").length;
          requestAnimationFrame(() => {
            if (reservationPriceInputRef.current) {
              let count = 0;
              let newCursor = 0;
              if (digitsBefore === 0) {
                newCursor = 0;
              } else {
                for (let i = 0; i < formatted.length; i++) {
                  if (/\d/.test(formatted[i])) count++;
                  if (count === digitsBefore) {
                    newCursor = i + 1;
                    break;
                  }
                }
              }
              reservationPriceInputRef.current.setSelectionRange(
                newCursor,
                newCursor,
              );
            }
          });
        }
      }
    }
  }

  const { todayArrivalByRoomId, upcomingArrivalByRoomId, overdueArrivalByRoomId } = useMemo(() => {
    const todayMap = new Map<string, HotelArrival>();
    const upcomingMap = new Map<string, HotelArrival>();
    const overdueMap = new Map<string, HotelArrival>();

    const sorted = [...arrivalsList].sort(
      (a, b) =>
        new Date(a.plannedCheckInAt).getTime() -
        new Date(b.plannedCheckInAt).getTime(),
    );

    const activeTargetDate = businessDate || todayYmd;
    const nowMs = priorityClockMs;

    for (const arr of sorted) {
      if (
        !arr.roomId ||
        arr.status === "CHECKED_IN" ||
        arr.status === "CANCELLED" ||
        arr.status === "NO_SHOW"
      ) {
        continue;
      }
      const checkInMs = new Date(arr.plannedCheckInAt).getTime();
      if (nowMs !== null && !Number.isNaN(checkInMs) && checkInMs < nowMs && !overdueMap.has(arr.roomId)) {
        overdueMap.set(arr.roomId, arr);
      }
      const checkInYmd = toVietnamYmd(arr.plannedCheckInAt) || "";
      const checkOutYmd = toVietnamYmd(arr.plannedCheckOutAt) || "";

      const isForActiveDate = Boolean(
        checkInYmd &&
        checkOutYmd &&
        (checkInYmd === activeTargetDate ||
          (checkInYmd < activeTargetDate && checkOutYmd > activeTargetDate)),
      );

      if (isForActiveDate) {
        if (!todayMap.has(arr.roomId)) {
          todayMap.set(arr.roomId, arr);
        }
      } else if (checkInYmd && checkInYmd > activeTargetDate) {
        if (!upcomingMap.has(arr.roomId)) {
          upcomingMap.set(arr.roomId, arr);
        }
      }
    }

    return {
      todayArrivalByRoomId: todayMap,
      upcomingArrivalByRoomId: upcomingMap,
      overdueArrivalByRoomId: overdueMap,
    };
  }, [arrivalsList, businessDate, todayYmd, priorityClockMs]);

  type UnassignedRoomHoldInfo = {
    categoryUnassigned: HotelArrival[];
    holdIndex: number;
    totalHolds: number;
    categoryAvailableCount: number;
    remainingFreeCount: number;
    isOverbooked: boolean;
  };

  // Cơ chế chiếm phòng tự động cho các đơn đặt trước chưa gán số phòng theo từng hạng phòng
  const unassignedHoldByRoomId = useMemo(() => {
    const holdMap = new Map<string, UnassignedRoomHoldInfo>();
    if (isHousekeeping || rooms.length === 0 || operationalArrivalsList.length === 0) {
      return holdMap;
    }

    const activeTargetDate = businessDate || todayYmd;
    const roomTypeIdByNormalizedName = new Map<string, string>();
    for (const room of rooms) {
      const normName = (room.type || "").trim().toLowerCase();
      if (normName && room.roomTypeId && !roomTypeIdByNormalizedName.has(normName)) {
        roomTypeIdByNormalizedName.set(normName, room.roomTypeId);
      }
    }

    const resolveRoomCategoryKey = (room: HotelRoomSummary): string => {
      if (room.roomTypeId) return `id:${room.roomTypeId}`;
      const normName = (room.type || "").trim().toLowerCase();
      return normName ? `name:${normName}` : "";
    };

    const resolveArrivalCategoryKey = (arr: HotelArrival): string => {
      const directTypeId =
        arr.roomTypeId ||
        (arr as { roomType?: { id?: string | null } | null }).roomType?.id ||
        null;
      if (directTypeId) return `id:${directTypeId}`;
      const rawName = (
        (arr as { roomTypeName?: string | null }).roomTypeName ||
        (arr as { roomType?: { name?: string | null } | null }).roomType?.name ||
        arr.room?.type ||
        ""
      )
        .trim()
        .toLowerCase();
      if (!rawName) return "";
      const mappedId = roomTypeIdByNormalizedName.get(rawName);
      if (mappedId) return `id:${mappedId}`;
      return `name:${rawName}`;
    };

    const unassignedByCategory = new Map<string, HotelArrival[]>();
    for (const arr of operationalArrivalsList) {
      if (
        arr.roomId ||
        arr.status === "CHECKED_IN" ||
        arr.status === "CANCELLED" ||
        arr.status === "NO_SHOW"
      ) {
        continue;
      }
      const checkInYmd = toVietnamYmd(arr.plannedCheckInAt) || "";
      const checkOutYmd = toVietnamYmd(arr.plannedCheckOutAt) || "";
      const coversActiveDate = Boolean(
        checkInYmd &&
          checkOutYmd &&
          (checkInYmd === activeTargetDate ||
            (checkInYmd < activeTargetDate && checkOutYmd > activeTargetDate)),
      );
      if (!coversActiveDate) continue;

      const catKey = resolveArrivalCategoryKey(arr);
      if (!catKey) continue;
      const bucket = unassignedByCategory.get(catKey);
      if (bucket) bucket.push(arr);
      else unassignedByCategory.set(catKey, [arr]);
    }

    if (unassignedByCategory.size === 0) {
      return holdMap;
    }

    const availableRoomsByCategory = new Map<string, HotelRoomSummary[]>();
    for (const room of rooms) {
      if (getEffectiveRoomStatus(room, isFutureDate) !== "available") continue;
      if (
        room.projectedReservation ||
        todayArrivalByRoomId.has(room.id) ||
        (!isFutureDate && overdueArrivalByRoomId.has(room.id))
      ) {
        continue;
      }
      const catKey = resolveRoomCategoryKey(room);
      if (!catKey) continue;
      const bucket = availableRoomsByCategory.get(catKey);
      if (bucket) bucket.push(room);
      else availableRoomsByCategory.set(catKey, [room]);
    }

    for (const [catKey, catUnassigned] of unassignedByCategory.entries()) {
      const catAvailable = availableRoomsByCategory.get(catKey);
      if (!catAvailable || catAvailable.length === 0) continue;

      catAvailable.sort((a, b) =>
        getRoomNumber(a).localeCompare(getRoomNumber(b), undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      );

      const totalHolds = catUnassigned.length;
      const allocatedCount = Math.min(totalHolds, catAvailable.length);
      const remainingFreeCount = Math.max(0, catAvailable.length - totalHolds);
      const isOverbooked = totalHolds > catAvailable.length;

      for (let idx = 0; idx < allocatedCount; idx += 1) {
        holdMap.set(catAvailable[idx].id, {
          categoryUnassigned: catUnassigned,
          holdIndex: idx,
          totalHolds,
          categoryAvailableCount: catAvailable.length,
          remainingFreeCount,
          isOverbooked,
        });
      }
    }

    return holdMap;
  }, [
    isHousekeeping,
    rooms,
    operationalArrivalsList,
    businessDate,
    todayYmd,
    isFutureDate,
    todayArrivalByRoomId,
    overdueArrivalByRoomId,
  ]);

  function getRoomReservationDetails(room: HotelRoomSummary) {
    const todayArrival = todayArrivalByRoomId.get(room.id);
    const upcomingArrival = upcomingArrivalByRoomId.get(room.id);

    if (room.projectedReservation) {
      return {
        isReservedToday: true,
        isUpcoming: false,
        arrival: todayArrival ?? null,
        guestDisplayName: room.projectedReservation.guestDisplayName,
        guestPhone: room.projectedReservation.guestPhone,
        reservationCode: room.projectedReservation.reservationCode,
        plannedCheckInAt: room.projectedReservation.plannedCheckInAt,
        plannedCheckOutAt: room.projectedReservation.plannedCheckOutAt,
        createdAt: room.projectedReservation.createdAt,
        status: room.projectedReservation.status,
      };
    }

    if (todayArrival) {
      return {
        isReservedToday: true,
        isUpcoming: false,
        arrival: todayArrival,
        guestDisplayName: todayArrival.guestDisplayName,
        guestPhone: todayArrival.guestPhone,
        reservationCode: todayArrival.reservationCode,
        plannedCheckInAt: todayArrival.plannedCheckInAt,
        plannedCheckOutAt: todayArrival.plannedCheckOutAt,
        createdAt: todayArrival.createdAt,
        status: todayArrival.status,
      };
    }

    if (room.upcomingReservation) {
      const isUpToday =
        toVietnamYmd(room.upcomingReservation.plannedCheckInAt) ===
        (businessDate || todayYmd);
      return {
        isReservedToday: isUpToday,
        isUpcoming: !isUpToday,
        arrival: null,
        guestDisplayName: room.upcomingReservation.guestDisplayName,
        guestPhone: room.upcomingReservation.guestPhone,
        reservationCode: room.upcomingReservation.reservationCode,
        plannedCheckInAt: room.upcomingReservation.plannedCheckInAt,
        plannedCheckOutAt: room.upcomingReservation.plannedCheckOutAt,
        createdAt: room.upcomingReservation.createdAt,
        status: room.upcomingReservation.status,
      };
    }

    if (upcomingArrival) {
      return {
        isReservedToday: false,
        isUpcoming: true,
        arrival: upcomingArrival,
        guestDisplayName: upcomingArrival.guestDisplayName,
        guestPhone: upcomingArrival.guestPhone,
        reservationCode: upcomingArrival.reservationCode,
        plannedCheckInAt: upcomingArrival.plannedCheckInAt,
        plannedCheckOutAt: upcomingArrival.plannedCheckOutAt,
        createdAt: upcomingArrival.createdAt,
        status: upcomingArrival.status,
      };
    }

    return null;
  }

  const rawFilteredRooms =
    status !== "all"
      ? rooms.filter((r) => {
          const eff = getEffectiveRoomStatus(r, isFutureDate);
          if (status === "available") {
            return eff === "available" && !unassignedHoldByRoomId.has(r.id);
          }
          if (status === "reserved") {
            return eff === "reserved" || unassignedHoldByRoomId.has(r.id);
          }
          return eff === status;
        })
      : rooms;

  const filteredRooms =
    zone !== "all"
      ? rawFilteredRooms.filter(
          (r) => String((r as { zone?: string | null }).zone || "").trim() === zone,
        )
      : rawFilteredRooms;

  async function confirmRoomReady(room: HotelRoomSummary) {
    const roomNum = getRoomNumber(room);
    const confirmation = await showConfirmDialog({
      icon: "question",
      title: `Phòng ${roomNum} đã sạch?`,
      confirmText: "Xác nhận sạch",
      cancelText: "Hủy",
    });

    if (!confirmation.isConfirmed) return;

    try {
      await staffRoomsRepository.markRoomReady(hotelId, room.id, room.updatedAt);
      await showSuccessAlert(
        "Phòng đã sẵn sàng",
        `Phòng ${roomNum}`,
      );
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetch();
    } catch (error) {
      await showErrorAlert(
        "Không thể cập nhật trạng thái phòng",
        error instanceof Error ? error.message : "Vui lòng thử lại.",
      );
    }
  }

  let reservationConflict: { room: HotelRoomSummary; message: string } | null =
    null;
  if (
    isReservationOpen &&
    reservationRoomId &&
    reservationCheckIn &&
    reservationCheckOut
  ) {
    const parsedRange = parseHotelDateRange(
      reservationCheckIn,
      reservationCheckOut,
    );
    if (parsedRange) {
      const room = rooms.find((r) => r.id === reservationRoomId);
      if (room) {
        if (singleReservationPlanData?.blocks?.length) {
          const conflictingBlock = singleReservationPlanData.blocks.find((b) =>
            isRoomPlanBlockConflicting(b, room.id, parsedRange),
          );
          if (conflictingBlock) {
            const guestLabel =
              conflictingBlock.guestName ||
              conflictingBlock.guestDisplayName ||
              "khách đã đặt";
            const startLabel = formatDateTime(
              conflictingBlock.startAt ?? conflictingBlock.startDate,
            );
            const endLabel = formatDateTime(
              conflictingBlock.endAt ?? conflictingBlock.endDate,
            );
            reservationConflict = {
              room,
              message: `Phòng ${getRoomNumber(room)} đã có lịch (${guestLabel}) từ ${startLabel} đến ${endLabel}.`,
            };
          }
        }

        if (
          !reservationConflict &&
          room.activeStay &&
          !room.activeStay.checkedOutAt &&
          room.activeStay.plannedCheckOutAt
        ) {
          const stayStartRaw =
            room.activeStay.checkedInAt ??
            room.activeStay.plannedCheckInAt ??
            "1970-01-01T00:00:00.000Z";
          if (
            isTimestampOrDateOverlapping(
              stayStartRaw,
              room.activeStay.plannedCheckOutAt,
              parsedRange,
            )
          ) {
            reservationConflict = {
              room,
              message: `Phòng ${getRoomNumber(room)} đang có khách lưu trú (${room.activeStay.guestDisplayName}) với hạn trả phòng đến ${formatDateTime(room.activeStay.plannedCheckOutAt)}.`,
            };
          }
        }

        if (
          !reservationConflict &&
          room.projectedReservation?.plannedCheckInAt &&
          room.projectedReservation?.plannedCheckOutAt
        ) {
          if (
            isTimestampOrDateOverlapping(
              room.projectedReservation.plannedCheckInAt,
              room.projectedReservation.plannedCheckOutAt,
              parsedRange,
            )
          ) {
            reservationConflict = {
              room,
              message: `Phòng ${getRoomNumber(room)} đã có khách đặt trước (${room.projectedReservation.guestDisplayName}) từ ${formatDateTime(room.projectedReservation.plannedCheckInAt)} đến ${formatDateTime(room.projectedReservation.plannedCheckOutAt)}.`,
            };
          }
        }

        if (
          !reservationConflict &&
          room.upcomingReservation?.plannedCheckInAt &&
          room.upcomingReservation?.plannedCheckOutAt
        ) {
          if (
            isTimestampOrDateOverlapping(
              room.upcomingReservation.plannedCheckInAt,
              room.upcomingReservation.plannedCheckOutAt,
              parsedRange,
            )
          ) {
            reservationConflict = {
              room,
              message: `Phòng ${getRoomNumber(room)} đã có lịch đặt trước sắp tới (${room.upcomingReservation.guestDisplayName}) từ ${formatDateTime(room.upcomingReservation.plannedCheckInAt)} đến ${formatDateTime(room.upcomingReservation.plannedCheckOutAt)}.`,
            };
          }
        }

        if (!reservationConflict) {
          for (const arr of arrivalsList) {
            if (arr.roomId === room.id && arr.status !== "CHECKED_IN") {
              if (
                isTimestampOrDateOverlapping(
                  arr.plannedCheckInAt,
                  arr.plannedCheckOutAt,
                  parsedRange,
                )
              ) {
                reservationConflict = {
                  room,
                  message: `Phòng ${getRoomNumber(room)} đã có khách đặt trước (${arr.guestDisplayName}) từ ${formatDateTime(arr.plannedCheckInAt)} đến ${formatDateTime(arr.plannedCheckOutAt)}.`,
                };
                break;
              }
            }
          }
        }

        if (!reservationConflict) {
          const roomNum = getRoomNumber(room).toUpperCase();
          for (const ota of otaBookings) {
            if (
              ota.roomNumber?.trim().toUpperCase() === roomNum &&
              ota.status !== "CANCELLED" &&
              ota.checkInDate &&
              ota.checkOutDate
            ) {
              const oIn = safeToVietnamYmd(ota.checkInDate) || ota.checkInDate.slice(0, 10);
              const oOut = safeToVietnamYmd(ota.checkOutDate) || ota.checkOutDate.slice(0, 10);
              if (oIn && oOut && parsedRange.inYmd < oOut && parsedRange.outYmd > oIn) {
                reservationConflict = {
                  room,
                  message: `Phòng ${getRoomNumber(room)} đã có lịch nhận phòng OTA ${ota.otaName} (${ota.guestName}) từ ${ota.checkInDate} đến ${ota.checkOutDate}.`,
                };
                break;
              }
            }
          }
        }
      }
    }
  }

  const suggestedAlternativeRooms: HotelRoomSummary[] =
    reservationConflict &&
    isReservationOpen &&
    reservationCheckIn &&
    reservationCheckOut
      ? rooms
          .filter((r) => {
            if (r.id === reservationRoomId) return false;
            if (r.status === "MAINTENANCE" || r.status === "BLOCKED")
              return false;
            return !isRoomConflictingForDates(
              r,
              reservationCheckIn,
              reservationCheckOut,
              singleReservationPlanData?.blocks,
            );
          })
          .sort((a, b) => {
            const targetType = reservationConflict?.room.type;
            const aSame = a.type === targetType ? 1 : 0;
            const bSame = b.type === targetType ? 1 : 0;
            if (aSame !== bSame) return bSame - aSame;
            return getRoomNumber(a).localeCompare(getRoomNumber(b), undefined, {
              numeric: true,
            });
          })
          .slice(0, 5)
      : [];

  const totalItems =
    roomsPage?.total ??
    roomsPage?.totalItems ??
    initialRoomsPage.total ??
    rooms.length;
  const totalPages =
    roomsPage?.totalPages ?? Math.max(1, Math.ceil(totalItems / pageSize));

  const currentByStatus = useMemo(() => {
    const reservedFromPage =
      roomsPage?.byStatus?.reserved ?? initialRoomsPage.byStatus?.reserved;
    const rawAvailable =
      roomsPage?.byStatus?.available ??
      initialRoomsPage.byStatus?.available ??
      0;
    const rawReserved =
      reservedFromPage ??
      rooms.filter((r) => getEffectiveRoomStatus(r, isFutureDate) === "reserved").length;
    const holdCount = unassignedHoldByRoomId.size;
    return {
      available: Math.max(0, rawAvailable - holdCount),
      occupied:
        roomsPage?.byStatus?.occupied ??
        initialRoomsPage.byStatus?.occupied ??
        0,
      reserved: rawReserved + holdCount,
      processing:
        roomsPage?.byStatus?.processing ??
        initialRoomsPage.byStatus?.processing ??
        0,
      maintenance:
        roomsPage?.byStatus?.maintenance ??
        initialRoomsPage.byStatus?.maintenance ??
        0,
      blocked:
        roomsPage?.byStatus?.blocked ??
        initialRoomsPage.byStatus?.blocked ??
        0,
    };
  }, [
    roomsPage?.byStatus,
    initialRoomsPage.byStatus,
    rooms,
    isFutureDate,
    unassignedHoldByRoomId.size,
  ]);
  const totalRooms =
    currentByStatus.available +
    currentByStatus.occupied +
    currentByStatus.reserved +
    currentByStatus.processing +
    currentByStatus.maintenance +
    currentByStatus.blocked;

  const unfilteredRoomsTotal =
    !isRoomPagePlaceholder &&
    !query &&
    status === "all" &&
    floor === "all" &&
    zone === "all" &&
    type === "all" &&
    !isFutureDate
      ? roomsPage?.total
      : undefined;
  const { data: roomInventoryPage } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.list.options({ page: 1, limit: 1 }),
    enabled: !isHousekeeping && operationalViewMode === "grid" && unfilteredRoomsTotal === undefined,
    staleTime: 60_000,
  });
  const initialInventoryTotal =
    !initialStatus || initialStatus.toLowerCase() === "all"
      ? initialRoomsPage.total
      : undefined;
  const listedInventoryTotal = unfilteredRoomsTotal ?? roomInventoryPage?.total ?? initialInventoryTotal;
  // An exclusive staff assignment can only return one room. Never infer the property
  // size from that result unless the server confirmed that the actor has full scope.
  const isCompactRoomGrid =
    !isHousekeeping &&
    listedInventoryTotal !== undefined &&
    listedInventoryTotal > 0 &&
    listedInventoryTotal <= 70 &&
    (hasFullRoomScope || listedInventoryTotal > 1);

  async function printActiveStayList() {
    const popup = window.open("", "vietsage-stay-list");
    if (!popup) return;
    popup.document.body.textContent = "Đang tải danh sách khách đang lưu trú…";

    const printedAt = new Date();
    const limit = 100;
    const roomsToPrint = new Map<string, HotelRoomSummary>();
    try {
      const first = await staffRoomsRepository.list(hotelId, { page: 1, limit, status: "IN_HOUSE" });
      for (const room of first.items) roomsToPrint.set(room.id, room);
      for (let page = 2; page <= Math.ceil(first.total / limit); page++) {
        const next = await staffRoomsRepository.list(hotelId, { page, limit, status: "IN_HOUSE" });
        for (const room of next.items) roomsToPrint.set(room.id, room);
      }
    } catch (error) {
      popup.close();
      await showErrorAlert("Không thể tải danh sách lưu trú", formatFriendlyHotelOpsError(error));
      return;
    }
    if (popup.closed) return;
    const activeStays = [...roomsToPrint.values()]
      .map((room) => ({ room, stay: room.activeStay }))
      .filter(({ stay }) => stay && !stay.checkedOutAt && stay.checkedInAt);
    const rows = activeStays
      .flatMap(({ room, stay }) => {
        const cccd = stay?.guestIdentityNumber || "chưa có";
        const dob = stay?.guestDateOfBirth || "chưa có";
        const gender = stay?.guestGender || "chưa có";
        const nationality = stay?.guestNationality || "chưa có";
        const address = stay?.guestResidencePlace || "chưa có";
        const phone = stay?.guestPhone || "chưa có";
        const checkIn = formatDateTime(
          stay?.checkedInAt ?? stay?.plannedCheckInAt,
        );

        const primaryRow = `<tr><td><strong>${escapeHtml(String(getRoomNumber(room)))}</strong></td><td><strong>${escapeHtml(String(stay?.guestDisplayName ?? "chưa có"))}</strong> <span style="font-size:12px;color:#0284c7;font-weight:600">(Đại diện)</span></td><td>${escapeHtml(String(cccd))}</td><td>${escapeHtml(String(dob))}</td><td>${escapeHtml(String(gender))}</td><td>${escapeHtml(String(nationality))}</td><td>${escapeHtml(String(address))}</td><td>${escapeHtml(String(phone))}</td><td>${escapeHtml(String(checkIn))}</td></tr>`;

        const extraOccupants = filterExtraOccupants(stay?.occupants, stay);
        const occupantRows = extraOccupants.map((occ) => {
          const occCccd = occ.identityNumber || "chưa có";
          const occDob = occ.dateOfBirth || "chưa có";
          const occGender = occ.gender || "chưa có";
          const occNationality = occ.nationality || "chưa có";
          const occAddress = occ.residencePlace || "chưa có";
          const occPhone = occ.phone || "chưa có";
          return `<tr><td style="color:#64748b;font-size:12px">↳ ${escapeHtml(String(getRoomNumber(room)))}</td><td>${escapeHtml(String(occ.fullName))} <span style="font-size:12px;color:#475569">(Ở cùng)</span></td><td>${escapeHtml(String(occCccd))}</td><td>${escapeHtml(String(occDob))}</td><td>${escapeHtml(String(occGender))}</td><td>${escapeHtml(String(occNationality))}</td><td>${escapeHtml(String(occAddress))}</td><td>${escapeHtml(String(occPhone))}</td><td>${escapeHtml(String(checkIn))}</td></tr>`;
        });

        return [primaryRow, ...occupantRows];
      })
      .join("");
    popup.document.write(
      `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Danh sách lưu trú</title><style>body{font-family:Arial,sans-serif;padding:32px;color:#17201b}h1{margin:0 0 8px}p{color:#5d6a61}table{border-collapse:collapse;width:100%;margin-top:24px}th,td{border:1px solid #cbd5ce;padding:9px;text-align:left;font-size:13px}th{background:#eef3ee}</style></head><body><h1>Danh sách khách đang lưu trú</h1><p>Khách sạn ${escapeHtml(String(hotelId))} · In lúc ${escapeHtml(String(formatDateTime(printedAt.toISOString())))}</p><table><thead><tr><th>Phòng</th><th>Họ tên</th><th>Số CCCD</th><th>Ngày sinh</th><th>Giới tính</th><th>Quốc tịch</th><th>Địa chỉ</th><th>Số điện thoại</th><th>Nhận phòng</th></tr></thead><tbody>${rows || '<tr><td colspan="9">Không có khách đang lưu trú.</td></tr>'}</tbody></table><script>window.onload=()=>{window.print();window.onafterprint=()=>window.close()}</script></body></html>`,
    );
    popup.document.close();
  }

  function handleCheckInReservationGeneric(
    room: HotelRoomSummary,
    res: {
      reservationId?: string | null;
      guestDisplayName: string;
      guestPhone?: string | null;
      plannedCheckOutAt: string;
      reservationCode?: string;
      groupCode?: string | null;
      arrival?: HotelArrival | null;
    },
    options?: { forceSingleRoom?: boolean },
  ) {
    if (!canCheckInStay) return;
    const groupCode =
      res.groupCode ||
      res.arrival?.groupCode ||
      room.projectedReservation?.groupCode ||
      room.upcomingReservation?.groupCode;
    if (groupCode && !options?.forceSingleRoom) {
      openGroupCheckIn(groupCode);
      return;
    }
    const reservationId =
      res.reservationId ||
      res.arrival?.id ||
      room.projectedReservation?.id ||
      room.upcomingReservation?.id ||
      "";
    setIsArrivalsOpen(false);
    openUnifiedCheckInModal({
      room,
      reservationId: reservationId,
      reservationCode: res.reservationCode,
      groupCode: res.groupCode || null,
      guestDisplayName: res.guestDisplayName,
      guestPhone: res.guestPhone || null,
      plannedCheckInAt: res.arrival?.plannedCheckInAt,
      plannedCheckOutAt: res.plannedCheckOutAt,
    });
  }

  function openWalkIn(room: HotelRoomSummary) {
    if (!isAvailable(room) || !canManageStays) return;

    // Collision Guard: if room is reserved today, alert receptionist immediately
    const conflictRes = getRoomReservationDetails(room);
    if (conflictRes?.isReservedToday) {
      const guestName = conflictRes.guestDisplayName;
      const checkInTime = formatDateTime(conflictRes.plannedCheckInAt);
      void showConfirmDialog({
        icon: "warning",
        title: `Nhận phòng P.${getRoomNumber(room)}?`,
        details: [
          { label: "Khách đã đặt", value: guestName },
          { label: "Giờ dự kiến", value: checkInTime },
        ],
        confirmText: "Nhận phòng",
        cancelText: "Hủy bỏ",
      }).then((confirmation) => {
        if (confirmation.isConfirmed) {
          if (conflictRes.arrival) {
            handleCheckInArrival(conflictRes.arrival);
          } else {
            handleCheckInReservationGeneric(room, conflictRes);
          }
        }
      });
      return;
    }

    openUnifiedCheckInModal({ room });
  }

  async function toggleRoomBlocked(room: HotelRoomSummary) {
    const roomStatus = getRoomStatus(room);
    const isBlocked = roomStatus === "blocked" || roomStatus === "maintenance";
    const confirmation = await showConfirmDialog({
      icon: isBlocked ? "question" : "warning",
      title: isBlocked
        ? `Mở khóa phòng ${getRoomNumber(room)}?`
        : `Khóa phòng ${getRoomNumber(room)}?`,
      text: isBlocked
        ? "Phòng sẽ sẵn sàng nhận khách."
        : "Tạm ngừng đặt và nhận khách đến khi mở khóa.",
      confirmText: isBlocked ? "Mở khóa phòng" : "Khóa phòng",
      cancelText: "Hủy",
    });

    if (!confirmation.isConfirmed) return;

    try {
      await staffRoomsRepository.updateRoomStatus(hotelId, room.id, {
        status: isBlocked ? "AVAILABLE" : "BLOCKED",
        expectedUpdatedAt: room.updatedAt,
      });
      await showSuccessAlert(
        isBlocked ? "Đã mở khóa phòng" : "Đã khóa phòng",
        "",
      );
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetch();
    } catch (error) {
      await showErrorAlert(
        "Không thể cập nhật trạng thái phòng",
        formatFriendlyHotelOpsError(error),
      );
    }
  }

  async function handleCreateScheduledRoomBlock(
    targetRoomOrRooms: HotelRoomSummary | HotelRoomSummary[],
    presetRange?: { startDate: string; endDate: string },
  ) {
    if (!canManageRooms) return;
    const targetRooms = (
      Array.isArray(targetRoomOrRooms) ? targetRoomOrRooms : [targetRoomOrRooms]
    ).filter((r): r is HotelRoomSummary => Boolean(r?.id));
    if (targetRooms.length === 0) return;

    const isMulti = targetRooms.length > 1;
    const roomLabel = isMulti
      ? `${targetRooms.length} phòng (${targetRooms.map((r) => `P.${getRoomNumber(r)}`).join(", ")})`
      : `P.${getRoomNumber(targetRooms[0])}`;
    const rawDefaultStart =
      presetRange?.startDate ||
      (businessDate > todayYmd ? businessDate : todayYmd);
    const defaultStartDate = rawDefaultStart >= todayYmd ? rawDefaultStart : todayYmd;
    const defaultEndDate =
      presetRange?.endDate && presetRange.endDate > defaultStartDate
        ? presetRange.endDate
        : addDaysYmd(defaultStartDate, 1);

    const result = await SwalVietSage.fire<{
      kind: RoomBlockKind;
      startDate: string;
      endDate: string;
      reason: string;
    }>({
      title: `Khóa phòng theo ngày · ${isMulti ? `${targetRooms.length} phòng` : roomLabel}`,
      html: `
        <div class="space-y-3 text-left text-sm text-slate-700">
          <p class="text-xs text-slate-600 text-pretty">
            ${isMulti ? `Áp dụng cho <strong>${roomLabel}</strong>. ` : ""}Phòng sẽ tạm ngừng bán tại quầy lễ tân và chặn đặt phòng trên kênh Booking trong khoảng ngày đã chọn.
          </p>
          <div>
            <span class="block text-xs font-bold text-slate-700 mb-1">Hình thức khóa</span>
            <div class="grid grid-cols-2 gap-2">
              <label class="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 cursor-pointer">
                <input type="radio" name="swal-block-kind" value="BLOCKED" checked class="accent-slate-900" />
                <span>Khóa phòng / Giữ chỗ</span>
              </label>
              <label class="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 cursor-pointer">
                <input type="radio" name="swal-block-kind" value="MAINTENANCE" class="accent-amber-700" />
                <span>Bảo trì theo lịch</span>
              </label>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="swal-block-start-display" class="block text-xs font-bold text-slate-700 mb-1">Từ ngày</label>
              <div class="relative flex items-center min-h-[42px] rounded-xl border border-slate-300 bg-white pr-1.5">
                <input id="swal-block-start-display" type="text" inputmode="numeric" maxlength="10" placeholder="dd/mm/yyyy" value="${formatYmdToDmy(defaultStartDate)}" class="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm font-semibold tabular-nums text-slate-900 focus:outline-none" />
                <input id="swal-block-start" type="date" value="${defaultStartDate}" min="${todayYmd}" tabindex="-1" aria-hidden="true" class="pointer-events-none absolute right-2 top-1/2 h-0 w-0 -translate-y-1/2 opacity-0" />
                <button id="swal-block-start-btn" type="button" aria-label="Chọn từ ngày trên lịch" class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                  <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                </button>
              </div>
            </div>
            <div>
              <label for="swal-block-end-display" class="block text-xs font-bold text-slate-700 mb-1">Đến ngày</label>
              <div class="relative flex items-center min-h-[42px] rounded-xl border border-slate-300 bg-white pr-1.5">
                <input id="swal-block-end-display" type="text" inputmode="numeric" maxlength="10" placeholder="dd/mm/yyyy" value="${formatYmdToDmy(defaultEndDate)}" class="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm font-semibold tabular-nums text-slate-900 focus:outline-none" />
                <input id="swal-block-end" type="date" value="${defaultEndDate}" min="${addDaysYmd(defaultStartDate, 1)}" tabindex="-1" aria-hidden="true" class="pointer-events-none absolute right-2 top-1/2 h-0 w-0 -translate-y-1/2 opacity-0" />
                <button id="swal-block-end-btn" type="button" aria-label="Chọn đến ngày trên lịch" class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                  <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                </button>
              </div>
            </div>
          </div>
          <div>
            <label for="swal-block-reason" class="block text-xs font-bold text-slate-700 mb-1">Lý do (tùy chọn)</label>
            <input id="swal-block-reason" type="text" maxlength="200" placeholder="VD: Bảo trì điều hòa, sơn sửa phòng, giữ phòng nội bộ" class="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none" />
          </div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: "Tạo lịch khóa",
      cancelButtonText: "Hủy",
      reverseButtons: false,
      focusConfirm: false,
      didOpen: () => {
        const startInput = document.getElementById("swal-block-start") as HTMLInputElement | null;
        const startDisplay = document.getElementById("swal-block-start-display") as HTMLInputElement | null;
        const startBtn = document.getElementById("swal-block-start-btn");
        const endInput = document.getElementById("swal-block-end") as HTMLInputElement | null;
        const endDisplay = document.getElementById("swal-block-end-display") as HTMLInputElement | null;
        const endBtn = document.getElementById("swal-block-end-btn");

        const openPicker = (el: HTMLInputElement | null) => {
          if (!el) return;
          if (typeof el.showPicker === "function") {
            try { el.showPicker(); return; } catch {}
          }
          el.focus();
          el.click();
        };

        startBtn?.addEventListener("click", () => openPicker(startInput));
        endBtn?.addEventListener("click", () => openPicker(endInput));

        startDisplay?.addEventListener("input", () => {
          const parsed = parseDmyToYmd(startDisplay.value);
          if (parsed && startInput) {
            startInput.value = parsed;
            startInput.dispatchEvent(new Event("change"));
          }
        });
        startDisplay?.addEventListener("blur", () => {
          if (startInput) startDisplay.value = formatYmdToDmy(startInput.value);
        });
        endDisplay?.addEventListener("input", () => {
          const parsed = parseDmyToYmd(endDisplay.value);
          if (parsed && endInput) {
            endInput.value = parsed;
          }
        });
        endDisplay?.addEventListener("blur", () => {
          if (endInput) endDisplay.value = formatYmdToDmy(endInput.value);
        });

        startInput?.addEventListener("change", () => {
          if (startDisplay && startInput.value) {
            startDisplay.value = formatYmdToDmy(startInput.value);
          }
          if (!startInput.value || !endInput) return;
          const nextMinEnd = addDaysYmd(startInput.value, 1);
          endInput.min = nextMinEnd;
          if (!endInput.value || endInput.value <= startInput.value) {
            endInput.value = nextMinEnd;
            if (endDisplay) endDisplay.value = formatYmdToDmy(nextMinEnd);
          }
        });
        endInput?.addEventListener("change", () => {
          if (endDisplay && endInput.value) {
            endDisplay.value = formatYmdToDmy(endInput.value);
          }
        });
      },
      preConfirm: () => {
        const startEl = document.getElementById("swal-block-start") as HTMLInputElement | null;
        const endEl = document.getElementById("swal-block-end") as HTMLInputElement | null;
        const reasonEl = document.getElementById("swal-block-reason") as HTMLInputElement | null;
        const kindEl = document.querySelector(
          'input[name="swal-block-kind"]:checked',
        ) as HTMLInputElement | null;

        const kind: RoomBlockKind =
          kindEl?.value === "MAINTENANCE" ? "MAINTENANCE" : "BLOCKED";
        const startDate = startEl?.value?.trim() || "";
        const endDate = endEl?.value?.trim() || "";
        const reason = reasonEl?.value?.trim() || "";

        if (!startDate || !endDate) {
          SwalVietSage.showValidationMessage("Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.");
          return false;
        }
        if (startDate < todayYmd) {
          SwalVietSage.showValidationMessage("Ngày bắt đầu không được nhỏ hơn ngày hôm nay.");
          return false;
        }
        if (endDate <= startDate) {
          SwalVietSage.showValidationMessage("Ngày kết thúc phải sau ngày bắt đầu.");
          return false;
        }

        return { kind, startDate, endDate, reason };
      },
    });

    if (!result.isConfirmed || !result.value) return;

    const { kind, startDate, endDate, reason } = result.value;
    const succeededRooms: string[] = [];
    const failedMessages: string[] = [];

    for (const targetRoom of targetRooms) {
      try {
        await staffRoomsRepository.createRoomBlock(hotelId, targetRoom.id, {
          kind,
          startDate,
          endDate,
          ...(reason ? { reason } : {}),
        });
        succeededRooms.push(`P.${getRoomNumber(targetRoom)}`);
      } catch (error) {
        failedMessages.push(
          `P.${getRoomNumber(targetRoom)}: ${formatFriendlyHotelOpsError(error)}`,
        );
      }
    }

    if (succeededRooms.length > 0) {
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetch();
    }

    if (failedMessages.length === 0) {
      await showSuccessAlert(
        "Đã tạo lịch khóa phòng",
        `${succeededRooms.join(", ")} đã được khóa từ ${formatVnDateStr(startDate)} đến ${formatVnDateStr(endDate)}.`,
      );
    } else if (succeededRooms.length > 0) {
      await showErrorAlert(
        `Đã khóa ${succeededRooms.length}/${targetRooms.length} phòng`,
        failedMessages.join("\n"),
      );
    } else {
      await showErrorAlert(
        "Không thể tạo lịch khóa phòng",
        failedMessages[0] ?? "Vui lòng kiểm tra lại lịch phòng.",
      );
    }
  }

  async function handleReleaseScheduledRoomBlock(
    room: HotelRoomSummary,
    block: HotelRoomBlock,
  ) {
    if (!canManageRooms) return;
    const roomNum = getRoomNumber(room);
    const startLabel = formatBlockFullDate(block.startDate || block.startAt);
    const endLabel = formatBlockFullDate(block.endDate || block.endAt);
    const details: Array<{ label: string; value: string }> = [
      { label: "Khoảng ngày", value: `${startLabel} → ${endLabel}` },
    ];
    if (block.reason?.trim()) {
      details.push({ label: "Lý do", value: block.reason.trim() });
    }

    const confirmation = await showConfirmDialog({
      icon: "question",
      title: `Mở khóa lịch phòng P.${roomNum}?`,
      text: "Phòng sẽ mở bán trở lại trong khoảng thời gian này.",
      details,
      confirmText: "Mở khóa lịch này",
      cancelText: "Giữ lịch khóa",
    });

    if (!confirmation.isConfirmed) return;

    try {
      await staffRoomsRepository.releaseRoomBlock(hotelId, room.id, block.id);
      if (selectedContextRoom?.id === room.id) {
        setSelectedContextRoom(null);
      }
      await showSuccessAlert(
        "Đã mở khóa lịch phòng",
        `Đã gỡ lịch khóa cho phòng ${roomNum} (${startLabel} → ${endLabel}).`,
      );
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetch();
    } catch (error) {
      await showErrorAlert(
        "Không thể mở khóa lịch phòng",
        formatFriendlyHotelOpsError(error),
      );
    }
  }

  async function updateRoomStatus(
    room: HotelRoomSummary,
    targetStatus: "AVAILABLE" | "PROCESSING" | "MAINTENANCE" | "BLOCKED",
  ) {
    if (!canManageRooms) return;
    const labels: Record<string, string> = {
      AVAILABLE: "TRỐNG",
      PROCESSING: "CHỜ DỌN",
      MAINTENANCE: "BẢO TRÌ",
      BLOCKED: "ĐÃ KHÓA",
    };
    const roomNum = getRoomNumber(room);
    const confirmation = await showConfirmDialog({
      icon: "question",
      title: `Chuyển phòng ${roomNum} sang ${labels[targetStatus]}?`,
      confirmText: "Xác nhận chuyển",
      cancelText: "Hủy",
    });

    if (!confirmation.isConfirmed) return;

    try {
      const latestPage = await staffRoomsRepository.list(hotelId, {
        q: roomNum,
        limit: 50,
      });
      const latestRoom = latestPage.items.find((item) => item.id === room.id);
      if (latestRoom && latestRoom.status !== room.status) {
        await invalidateHotelRealtimeQueries(queryClient, hotelId);
        void refetch();
        await showErrorAlert(
          "Trạng thái phòng đã thay đổi",
          `Phòng ${roomNum} vừa được cập nhật bởi thao tác khác. Vui lòng kiểm tra lại.`,
        );
        return;
      }

      const expectedUpdatedAt =
        latestRoom?.updatedAt ??
        rooms.find((item) => item.id === room.id)?.updatedAt ??
        room.updatedAt;

      await staffRoomsRepository.updateRoomStatus(hotelId, room.id, {
        status: targetStatus,
        expectedUpdatedAt,
      });
      await showSuccessAlert(
        "Đã cập nhật trạng thái",
        `Phòng ${roomNum} · ${labels[targetStatus]}`,
      );
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetch();
    } catch (error) {
      await showErrorAlert(
        "Không thể cập nhật trạng thái phòng",
        formatFriendlyHotelOpsError(error),
      );
    }
  }

  async function handleProcessingRoomClick(room: HotelRoomSummary) {
    const roomNum = getRoomNumber(room);
    await SwalVietSage.fire({
      title: `P.${roomNum} · Chờ dọn`,
      html: `
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button id="swal-btn-available" style="padding:10px 16px;border-radius:10px;background:#059669;color:#ffffff;font-weight:600;font-size:13px;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background 0.15s ease;">
            Đã sạch
          </button>
          ${
            canCheckInStay || canManageStays
              ? `
          <button id="swal-btn-ready-checkin" style="padding:10px 16px;border-radius:10px;background:#ffffff;border:1px solid #cbd5e1;color:#1e293b;font-weight:600;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all 0.15s ease;">
            Đã sạch & nhận phòng
          </button>
          `
              : ""
          }
          ${
            canManageRooms
              ? `
          <button id="swal-btn-blocked" style="padding:10px 16px;border-radius:10px;background:#ffffff;border:1px solid #fecaca;color:#b91c1c;font-weight:600;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all 0.15s ease;">
            Khóa phòng
          </button>
          `
              : ""
          }
        </div>
      `,
      showConfirmButton: false,
      showCancelButton: true,
      cancelButtonText: "Đóng",
      didOpen: () => {
        const btnAvailable = document.getElementById("swal-btn-available");
        const btnReadyCheckIn = document.getElementById(
          "swal-btn-ready-checkin",
        );
        const btnBlocked = document.getElementById("swal-btn-blocked");

        btnAvailable?.addEventListener("click", () => {
          SwalVietSage.close();
          void confirmRoomReady(room);
        });
        btnReadyCheckIn?.addEventListener("click", async () => {
          SwalVietSage.close();
          try {
            await staffRoomsRepository.markRoomReady(
              hotelId,
              room.id,
              room.updatedAt,
            );
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
            void refetch();
            setAvailableRoomChoice({ ...room, status: "AVAILABLE" });
          } catch (error) {
            await showErrorAlert(
              "Không thể cập nhật trạng thái phòng",
              formatFriendlyHotelOpsError(error),
            );
          }
        });
        btnBlocked?.addEventListener("click", () => {
          SwalVietSage.close();
          void toggleRoomBlocked(room);
        });
      },
    });
  }

  async function handleBlockedRoomClick(room: HotelRoomSummary) {
    const roomNum = getRoomNumber(room);
    await SwalVietSage.fire({
      title: `P.${roomNum} · Đã khóa`,
      html: `
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button id="swal-btn-available" style="padding:10px 16px;border-radius:10px;background:#059669;color:#ffffff;font-weight:600;font-size:13px;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background 0.15s ease;">
            Mở khóa phòng
          </button>
          <button id="swal-btn-processing" style="padding:10px 16px;border-radius:10px;background:#ffffff;border:1px solid #cbd5e1;color:#1e293b;font-weight:600;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all 0.15s ease;">
            Chuyển sang chờ dọn dẹp
          </button>
        </div>
      `,
      showConfirmButton: false,
      showCancelButton: true,
      cancelButtonText: "Đóng",
      didOpen: () => {
        const btnAvailable = document.getElementById("swal-btn-available");
        const btnProcessing = document.getElementById("swal-btn-processing");

        btnAvailable?.addEventListener("click", () => {
          SwalVietSage.close();
          void updateRoomStatus(room, "AVAILABLE");
        });
        btnProcessing?.addEventListener("click", () => {
          SwalVietSage.close();
          void updateRoomStatus(room, "PROCESSING");
        });
      },
    });
  }

  async function handleMaintenanceRoomClick(room: HotelRoomSummary) {
    await handleBlockedRoomClick(room);
  }

  async function handleExtendStayConflictAction(
    room: HotelRoomSummary,
    stay: HotelStaySummary,
    desiredNewCheckOut: string,
    upcomingRes: HotelArrival,
  ) {
    const roomNum = getRoomNumber(room);
    const result = await SwalVietSage.fire({
      title: `Xung đột lịch đặt phòng ${roomNum}`,
      html: `
        <div style="text-align:left;font-size:13px;color:#334155;line-height:1.5">
          <p style="margin-bottom:10px">
            Khách đang lưu trú (<strong>${escapeHtml(stay.guestDisplayName || "Khách")}</strong>) muốn gia hạn đến 
            <strong style="color:#0284c7">${formatDateTime(desiredNewCheckOut)}</strong>.
          </p>
          <div style="background-color:#fff1f2;border:1px solid #fecdd3;border-radius:8px;padding:10px;margin-bottom:12px;color:#9f1239">
            <strong>⚠️ Xung đột:</strong> Phòng ${roomNum} đã có đơn đặt trước của khách 
            <strong>${escapeHtml(upcomingRes.guestDisplayName)}</strong> (${escapeHtml(upcomingRes.reservationCode || "Đơn đặt")}) 
            dự kiến nhận phòng lúc <strong style="color:#e11d48">${formatDateTime(upcomingRes.plannedCheckInAt)}</strong>.
          </div>
          <div style="background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:10px;font-size:12px;color:#166534">
            <strong>Lễ tân có thể xử lý theo 2 hướng:</strong>
            <ol style="margin:6px 0 0 16px;padding:0;line-height:1.5">
              <li><strong>Đổi phòng đơn đặt trước:</strong> Gán phòng trống khác cho khách ${escapeHtml(upcomingRes.guestDisplayName)}, sau đó tiếp tục gia hạn phòng ${roomNum}.</li>
              <li><strong>Chuyển phòng khách đang ở:</strong> Chuyển khách đang lưu trú sang một phòng trống khác để giải phóng phòng ${roomNum}.</li>
            </ol>
          </div>
        </div>
      `,
      showCancelButton: true,
      showDenyButton: true,
      confirmButtonText: "Đổi phòng đơn đặt trước",
      denyButtonText: "Chuyển phòng khách đang ở",
      cancelButtonText: "Hủy bỏ",
      confirmButtonColor: "#059669",
      denyButtonColor: "#2563eb",
      cancelButtonColor: "#64748b",
      focusConfirm: true,
    });

    if (result.isConfirmed) {
      try {
        const reservation = await staffRoomsRepository.getReservation(hotelId, upcomingRes.id);
        setReassignReservation(reservation);
        setReassignOriginalRoom(room);
      } catch (error) {
        await showErrorAlert(
          "Không thể mở đặt phòng",
          formatFriendlyHotelOpsError(error),
        );
      }
    } else if (result.isDenied) {
      openRoomContextPanel(room);
      void showWarningAlert(
        `Chuyển phòng cho khách phòng ${roomNum}`,
        "Vui lòng thực hiện thủ tục chuyển phòng cho khách đang lưu trú sang phòng trống phù hợp.",
      );
    }
  }

  async function handleExtendStayModal(room: HotelRoomSummary) {
    const stay = room.activeStay;
    if (!stay?.id) return;
    const currentDeparture = new Date(stay.plannedCheckOutAt ?? "").getTime();
    if (!Number.isFinite(currentDeparture)) {
      await showErrorAlert("Không thể gia hạn phòng", "Chưa xác định được hạn trả phòng hiện tại.");
      return;
    }
    const roomNum = getRoomNumber(room);
    const tomorrowNoonIso = parseHotelDatetimeToIso(localDateTime(1, 12));
    const tomorrowNoonMs = tomorrowNoonIso
      ? new Date(tomorrowNoonIso).getTime()
      : currentDeparture + 24 * 60 * 60_000;
    const defaultDeparture = new Date(
      Math.max(tomorrowNoonMs, currentDeparture + 24 * 60 * 60_000),
    );
    const defaultNewCheckOut = toVietnamDatetimeLocal(defaultDeparture.toISOString());

    const upcomingRes = findUpcomingReservationForRoom(room, arrivalsList);
    const upcomingCheckInTime = upcomingRes?.plannedCheckInAt
      ? new Date(upcomingRes.plannedCheckInAt).getTime()
      : null;

    const upcomingWarningHtml = upcomingRes
      ? `
        <div style="background-color:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:10px 12px;margin-bottom:12px;text-align:left">
          <div style="font-weight:700;color:#b45309;font-size:13px;display:flex;align-items:center;gap:6px">
            <span>⚠️</span> <span>Lưu ý: Phòng có đơn đặt trước sắp tới</span>
          </div>
          <div style="font-size:12px;color:#92400e;margin-top:4px;line-height:1.4">
            Khách <strong>${escapeHtml(upcomingRes.guestDisplayName)}</strong> (${escapeHtml(upcomingRes.reservationCode || "Đơn đặt")}) dự kiến nhận phòng lúc <strong>${formatDateTime(upcomingRes.plannedCheckInAt)}</strong>.<br/>
            Nếu gia hạn vượt quá thời gian này, hệ thống sẽ đề xuất đổi phòng cho đơn đặt trước.
          </div>
        </div>
      `
      : "";

    const { value: newCheckOut } = await SwalVietSage.fire({
      title: `Gia hạn lưu trú phòng ${roomNum}`,
      html: `
        ${upcomingWarningHtml}
        <div style="font-size:14px;color:#475569;margin-bottom:12px;text-align:left">
          Khách: <strong>${escapeHtml(stay.guestDisplayName || "Chưa rõ")}</strong><br/>
          Thời gian trả phòng cũ: <span style="color:#dc2626;font-weight:700">${formatDateTime(stay.plannedCheckOutAt)}</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;text-align:left">
          <label for="swal-input-checkout-display" style="font-size:13px;font-weight:700;color:#334155">Thời gian trả phòng mới:</label>
          <div style="position:relative;display:flex;align-items:center;border:1px solid #cbd5e1;border-radius:8px;background:#fff;padding-right:6px">
            <input id="swal-input-checkout-display" type="text" inputmode="numeric" maxlength="16" placeholder="dd/mm/yyyy hh:mm" value="${formatYmdHmToDmyHm(defaultNewCheckOut)}" style="padding:10px;border:none;outline:none;font-size:14px;width:100%;background:transparent;font-variant-numeric:tabular-nums" />
            <input id="swal-input-checkout" type="datetime-local" value="${defaultNewCheckOut}" tabindex="-1" aria-hidden="true" style="position:absolute;right:8px;top:50%;width:0;height:0;opacity:0;pointer-events:none" />
            <button id="swal-input-checkout-btn" type="button" aria-label="Chọn ngày giờ trên lịch" style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:6px;border:none;background:transparent;color:#64748b;cursor:pointer">
              <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
            </button>
          </div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: "Xác nhận gia hạn",
      cancelButtonText: "Hủy",
      didOpen: () => {
        const picker = document.getElementById("swal-input-checkout") as HTMLInputElement | null;
        const display = document.getElementById("swal-input-checkout-display") as HTMLInputElement | null;
        const btn = document.getElementById("swal-input-checkout-btn");
        btn?.addEventListener("click", () => {
          if (!picker) return;
          if (typeof picker.showPicker === "function") {
            try { picker.showPicker(); return; } catch {}
          }
          picker.focus();
          picker.click();
        });
        display?.addEventListener("input", () => {
          const parsed = parseDmyHmToYmdHm(display.value);
          if (parsed && picker) picker.value = parsed;
        });
        display?.addEventListener("blur", () => {
          if (picker) display.value = formatYmdHmToDmyHm(picker.value);
        });
        picker?.addEventListener("change", () => {
          if (display && picker.value) display.value = formatYmdHmToDmyHm(picker.value);
        });
      },
      preConfirm: () => {
        const input = document.getElementById(
          "swal-input-checkout",
        ) as HTMLInputElement | null;
        if (!input || !input.value) {
          SwalVietSage.showValidationMessage(
            "Vui lòng chọn thời gian check-out mới",
          );
          return false;
        }
        const desiredIso = parseHotelDatetimeToIso(input.value);
        const desired = desiredIso ? new Date(desiredIso).getTime() : NaN;
        if (!Number.isFinite(desired) || desired <= currentDeparture || desired <= Date.now()) {
          SwalVietSage.showValidationMessage("Thời gian gia hạn phải sau hạn trả phòng hiện tại và ở tương lai");
          return false;
        }
        return input.value;
      },
    });

    if (!newCheckOut) return;

    const chosenDepartureIso = parseHotelDatetimeToIso(newCheckOut);
    const chosenDepartureTime = chosenDepartureIso
      ? new Date(chosenDepartureIso).getTime()
      : NaN;
    if (
      upcomingRes &&
      upcomingCheckInTime &&
      Number.isFinite(chosenDepartureTime) &&
      chosenDepartureTime > upcomingCheckInTime
    ) {
      await handleExtendStayConflictAction(room, stay, newCheckOut, upcomingRes);
      return;
    }

    try {
      await staffRoomsRepository.updateStay(hotelId, stay.id, {
        plannedCheckOutAt: chosenDepartureIso || newCheckOut,
        expectedUpdatedAt: stay.updatedAt ?? undefined,
      });
      await showSuccessAlert(
        `Đã gia hạn phòng ${roomNum}!`,
        `Thời gian check-out mới: ${formatDateTime(chosenDepartureIso || newCheckOut)}`,
      );
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      void refetch();
    } catch (error) {
      const errMsg = formatFriendlyHotelOpsError(error);
      const isConflict =
        errMsg.toLowerCase().includes("lịch đặt") ||
        errMsg.toLowerCase().includes("gia hạn") ||
        errMsg.toLowerCase().includes("conflict");

      if (isConflict) {
        const resolvedRes = upcomingRes || findUpcomingReservationForRoom(room, arrivalsList);
        if (resolvedRes) {
          await handleExtendStayConflictAction(room, stay, newCheckOut, resolvedRes);
          return;
        }

        const choice = await SwalVietSage.fire({
          title: `Xung đột lịch đặt phòng ${roomNum}`,
          html: `
            <div style="text-align:left;font-size:13px;color:#334155;line-height:1.5">
              <div style="background-color:#fff1f2;border:1px solid #fecdd3;border-radius:8px;padding:10px;margin-bottom:12px;color:#9f1239">
                <strong>⚠️ ${escapeHtml(errMsg)}</strong>
              </div>
              <p>Bạn có thể mở danh sách khách đặt trước để kiểm tra và gán phòng khác cho đơn đặt trước xung đột.</p>
            </div>
          `,
          icon: "warning",
          showCancelButton: true,
          confirmButtonText: "Xem danh sách đặt trước",
          cancelButtonText: "Đóng",
          confirmButtonColor: "#059669",
          cancelButtonColor: "#64748b",
        });
        if (choice.isConfirmed) {
          setIsDailyMovementsOpen(true);
          setDailyMovementsTab("arrivals");
        }
        return;
      }

      await showErrorAlert("Không thể gia hạn phòng", errMsg);
    }
  }

  function handleOtaFastCheckIn(
    booking: SimulatedBookingItem,
    room: HotelRoomSummary,
  ) {
    if (!booking.reservationId) {
      void showWarningAlert(
        "Chưa liên kết Đặt phòng",
        "Đơn này chưa có mã đặt phòng trên hệ thống.",
      );
      return;
    }

    const normalizedOtaCheckOut = booking.checkOutDate
      ? /^\d{4}-\d{2}-\d{2}$/.test(booking.checkOutDate.trim())
        ? parseHotelDatetimeToIso(`${booking.checkOutDate.trim()}T12:00`) || booking.checkOutDate
        : booking.checkOutDate
      : parseHotelDatetimeToIso(localDateTime(1, 12)) || localDateTime(1, 12);

    openUnifiedCheckInModal({
      room,
      reservationId: booking.reservationId,
      guestDisplayName: booking.guestName,
      guestPhone: booking.guestPhone || null,
      plannedCheckOutAt: normalizedOtaCheckOut,
    });
  }

  async function resolvePriorityRoom(
    item: PriorityRoomAlertItem,
  ): Promise<HotelRoomSummary | null> {
    if (item.room) return item.room;
    if (!item.roomId && !item.roomNumber) return null;
    try {
      const pageData = await staffRoomsRepository.list(hotelId, {
        q: item.roomNumber || undefined,
        limit: 100,
      });
      return (
        pageData.items?.find((r) =>
          item.roomId ? r.id === item.roomId : r.roomNumber === item.roomNumber,
        ) ?? null
      );
    } catch {
      return null;
    }
  }

  async function resolvePriorityArrival(
    item: PriorityRoomAlertItem,
  ): Promise<HotelArrival | null> {
    if (item.arrival) return item.arrival;
    if (!item.reservationId) return null;
    try {
      return await staffRoomsRepository.getReservation(hotelId, item.reservationId);
    } catch {
      return null;
    }
  }

  async function handleInspectPriorityItem(
    item: PriorityRoomAlertItem,
    triggerEl: HTMLElement | null,
  ) {
    if (canCheckInStay && (item.actionKind === "check-in" || item.bucket === "due")) {
      await handlePrimaryPriorityAction(item, triggerEl);
      return;
    }
    if (
      (item.arrival || item.reservationId) &&
      (!item.room ||
        item.actionKind === "assign-room" ||
        item.actionKind === "resolve-overdue" ||
        item.bucket === "overdue" ||
        item.bucket === "upcoming" ||
        item.id.startsWith("res-overdue-"))
    ) {
      const resolvedArrival = await resolvePriorityArrival(item);
      if (resolvedArrival) {
        setSelectedArrivalForDetail(resolvedArrival);
        return;
      }
    }
    const resolvedRoom = await resolvePriorityRoom(item);
    if (resolvedRoom) {
      openRoomContextPanel(resolvedRoom, triggerEl);
      return;
    }
    const fallbackArrival = await resolvePriorityArrival(item);
    if (fallbackArrival) {
      setSelectedArrivalForDetail(fallbackArrival);
      return;
    }
    void showWarningAlert(
      "Chưa có thông tin phòng gắn kèm",
      "Vui lòng bấm Làm mới để đồng bộ dữ liệu đặt phòng mới nhất.",
    );
  }

  async function handlePrimaryPriorityAction(
    item: PriorityRoomAlertItem,
    triggerEl: HTMLElement | null,
  ) {
    if (item.actionKind === "mark-ready") {
      const targetRoom: HotelRoomSummary | null =
        item.room ??
        (item.roomId
          ? {
              id: item.roomId,
              roomNumber: item.roomNumber,
              updatedAt: item.roomUpdatedAt ?? null,
            }
          : null);
      if (targetRoom) {
        await confirmRoomReady(targetRoom);
        return;
      }
    }
    if (item.actionKind === "assign-room") {
      const resolvedArrival = await resolvePriorityArrival(item);
      if (resolvedArrival) {
        await handleAssignRoom(resolvedArrival);
        return;
      }
      if (item.otaBooking?.reservationId) {
        try {
          const otaArrival = await staffRoomsRepository.getReservation(
            hotelId,
            item.otaBooking.reservationId,
          );
          await handleAssignRoom(otaArrival);
          return;
        } catch {
          // Fallback to detail inspection below
        }
      }
    }
    if (item.actionKind === "check-in" || item.bucket === "due") {
      const resolvedArrival = await resolvePriorityArrival(item);
      const resolvedRoom =
        item.room ??
        (resolvedArrival?.roomId
          ? (rooms.find((r) => r.id === resolvedArrival.roomId) ??
            (await resolvePriorityRoom(item)))
          : null);

      if (item.groupCode || resolvedArrival?.groupCode) {
        const groupCode = item.groupCode || resolvedArrival?.groupCode;
        if (resolvedRoom && resolvedArrival) {
          setIsArrivalsOpen(false);
          openUnifiedCheckInModal({
            room: resolvedRoom,
            reservationId: resolvedArrival.id,
            reservationCode: resolvedArrival.reservationCode,
            groupCode,
            guestDisplayName: resolvedArrival.guestDisplayName,
            guestPhone: resolvedArrival.guestPhone || null,
            plannedCheckInAt: resolvedArrival.plannedCheckInAt,
            plannedCheckOutAt: resolvedArrival.plannedCheckOutAt,
            updatedAt: resolvedArrival.updatedAt,
          });
          return;
        }
        openGroupCheckIn(groupCode);
        return;
      }

      if (resolvedArrival) {
        if (resolvedRoom) {
          setIsArrivalsOpen(false);
          openUnifiedCheckInModal({
            room: resolvedRoom,
            reservationId: resolvedArrival.id,
            reservationCode: resolvedArrival.reservationCode,
            groupCode: null,
            guestDisplayName: resolvedArrival.guestDisplayName,
            guestPhone: resolvedArrival.guestPhone || null,
            plannedCheckInAt: resolvedArrival.plannedCheckInAt,
            plannedCheckOutAt: resolvedArrival.plannedCheckOutAt,
            updatedAt: resolvedArrival.updatedAt,
          });
          return;
        }
        handleCheckInArrival(resolvedArrival);
        return;
      }
      if (item.otaBooking && item.room) {
        handleOtaFastCheckIn(item.otaBooking, item.room);
        return;
      }
      if (item.fallbackReservation) {
        const fallbackRoom = item.room ?? (await resolvePriorityRoom(item));
        if (fallbackRoom) {
          openUnifiedCheckInModal({
            room: fallbackRoom,
            reservationId: item.fallbackReservation.id,
            guestDisplayName: item.fallbackReservation.guestDisplayName,
            guestPhone: item.fallbackReservation.guestPhone ?? null,
            plannedCheckOutAt: item.fallbackReservation.plannedCheckOutAt,
          });
          return;
        }
      }
    }
    await handleInspectPriorityItem(item, triggerEl);
  }

  async function handleCancelPriorityReservation(
    item: PriorityRoomAlertItem,
    _triggerEl: HTMLElement | null,
  ) {
    if (!effectiveCanCancelReservation) return;
    const reservationId = item.reservationId || item.arrival?.id || item.fallbackReservation?.id;
    if (!reservationId) return;

    const arrival = item.arrival ?? (await resolvePriorityArrival(item));
    const guestName = arrival?.guestDisplayName || item.guestName || "Khách đặt trước";
    const reservationCode = arrival?.reservationCode || item.code || "";
    const roomNumber = arrival?.room?.roomNumber || item.roomNumber || "";

    await promptAndCancelReservation({
      hotelId,
      reservationId,
      guestName,
      reservationCode,
      roomNumber,
      defaultReasonKind: item.bucket === "overdue" ? "NO_SHOW" : "GUEST_CANCELLED",
      queryClient,
      onAfterCancel: async () => {
        await refetch();
      },
    });
  }

  const handledFlowCheckInRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || handledFlowCheckInRef.current) return;
    if (!rooms.length && !otaBookings.length) return;

    const search = window.location.search;
    if (!search.includes("flow=")) return;

    const params = new URLSearchParams(search);
    const flow = params.get("flow");
    if (flow !== "check-in") return;

    const reservationId = params.get("reservationId");
    const roomNumber = params.get("roomNumber");

    const matchingOta = reservationId
      ? otaBookings.find((b) => b.reservationId === reservationId)
      : roomNumber
        ? incomingOtaByRoomNumber.get(roomNumber.trim().toUpperCase())
        : undefined;

    const targetRoom = roomNumber
      ? rooms.find(
          (r) =>
            getRoomNumber(r).toUpperCase() === roomNumber.trim().toUpperCase(),
        )
      : reservationId
        ? rooms.find((r) => r.projectedReservation?.id === reservationId)
        : undefined;

    const timer = setTimeout(() => {
      if (matchingOta && targetRoom) {
        handledFlowCheckInRef.current = true;
        handleOtaFastCheckIn(matchingOta, targetRoom);
      } else if (targetRoom && targetRoom.projectedReservation) {
        handledFlowCheckInRef.current = true;
        openUnifiedCheckInModal({
          room: targetRoom,
          reservationId: targetRoom.projectedReservation.id,
          guestDisplayName: targetRoom.projectedReservation.guestDisplayName,
          plannedCheckOutAt: targetRoom.projectedReservation.plannedCheckOutAt,
        });
      } else if (targetRoom && isAvailable(targetRoom) && canManageStays) {
        handledFlowCheckInRef.current = true;
        openUnifiedCheckInModal({ room: targetRoom });
      } else {
        handledFlowCheckInRef.current = true;
      }
    }, 0);

    const url = new URL(window.location.href);
    url.searchParams.delete("flow");
    url.searchParams.delete("reservationId");
    url.searchParams.delete("roomNumber");
    window.history.replaceState(
      {},
      "",
      url.pathname + (url.search ? url.search : ""),
    );

    return () => clearTimeout(timer);
  }, [rooms, otaBookings, incomingOtaByRoomNumber, canManageStays]);

  function handleCardClick(
    room: HotelRoomSummary,
    triggerEl?: HTMLElement | null,
  ) {
    if (isHousekeeping) {
      if (getRoomStatus(room) === "processing") {
        void confirmRoomReady(room);
      }
      return;
    }

    const effectiveStatus = getEffectiveRoomStatus(room, isFutureDate);
    const hasProjectedStay = Boolean(room.projectedStay || (!isFutureDate && room.activeStay));
    const isReserved = effectiveStatus === "reserved";

    if (
      effectiveStatus === "overdue" ||
      (effectiveStatus === "occupied" && hasProjectedStay) ||
      isReserved ||
      (Boolean(room.projectedBlock) &&
        (effectiveStatus === "blocked" || effectiveStatus === "maintenance"))
    ) {
      openRoomContextPanel(room, triggerEl);
      return;
    }

    if (isFutureDate) {
      if (effectiveStatus === "available") {
        if (canManageReservations) {
          openFutureReservationModal(room);
        } else {
          openRoomContextPanel(room, triggerEl);
        }
      } else {
        openRoomContextPanel(room, triggerEl);
      }
      return;
    }

    const roomStatus = getRoomStatus(room);
    if (roomStatus === "available") {
      setAvailableRoomChoice(room);
    } else if (roomStatus === "occupied") {
      setRoomQrPreview({
        room,
        guestUrl: getGuestQrUrl(room, window.location.origin),
      });
    } else if (roomStatus === "processing") {
      void handleProcessingRoomClick(room);
    } else if (roomStatus === "blocked") {
      if (canManageRooms) {
        void handleBlockedRoomClick(room);
      }
    } else if (roomStatus === "maintenance") {
      void handleMaintenanceRoomClick(room);
    }
  }

  function renderRoomStatusHoverMenu(
    room: HotelRoomSummary,
    status: "processing" | "maintenance" | "blocked",
  ) {
    return (
      <div className="group relative w-full">
        {/* Animated hover popover menu */}
        <div className="absolute bottom-full left-0 right-0 mb-2 z-30 pointer-events-none opacity-0 translate-y-2 scale-95 transition-all duration-200 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-focus-within:translate-y-0 group-focus-within:scale-100 rounded-2xl border border-[var(--outline-variant)] bg-white/95 p-1.5 shadow-2xl backdrop-blur-md before:absolute before:inset-x-0 before:-bottom-2 before:h-2">
          <div className="flex flex-col gap-1">
            {/* Cleaning Action */}
            {status === "processing" ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  void confirmRoomReady(room);
                }}
                className="flex w-full items-center gap-2 rounded-xl bg-amber-700 hover:bg-amber-800 py-2.5 px-3 text-xs font-extrabold text-white shadow-xs transition active:scale-[0.98] cursor-pointer text-left"
              >
                <VsIcon
                  name="cleaning_services"
                  className="text-base shrink-0"
                />
                <span>Đánh dấu phòng Trống</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  void updateRoomStatus(room, "PROCESSING");
                }}
                className="flex w-full items-center gap-2 rounded-xl bg-amber-600/90 hover:bg-amber-700 py-2.5 px-3 text-xs font-extrabold text-white shadow-xs transition active:scale-[0.98] cursor-pointer text-left"
              >
                <VsIcon
                  name="cleaning_services"
                  className="text-base shrink-0"
                />
                <span>Chuyển CHỜ DỌN DẸP</span>
              </button>
            )}

            {/* Lock / Unlock Action */}
            {canManageRooms ? (
              <>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleCreateScheduledRoomBlock(room);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-900 py-2.5 px-3 text-xs font-extrabold text-white shadow-xs transition active:scale-[0.98] cursor-pointer text-left"
                >
                  <VsIcon name="lock" className="text-base shrink-0" />
                  <span>Khóa phòng theo ngày</span>
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    void toggleRoomBlocked(room);
                  }}
                  className={`flex w-full items-center gap-2 rounded-xl py-2.5 px-3 text-xs font-extrabold shadow-xs transition active:scale-[0.98] cursor-pointer text-left ${
                    status === "blocked" || status === "maintenance"
                      ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                      : "bg-rose-700 hover:bg-rose-800 text-white"
                  }`}
                >
                  <VsIcon
                    name={
                      status === "blocked" || status === "maintenance"
                        ? "lock_open"
                        : "block"
                    }
                    className="text-base shrink-0"
                  />
                  <span>
                    {status === "blocked" || status === "maintenance"
                      ? "Mở khóa → Chuyển TRỐNG"
                      : "Khóa phòng ngay"}
                  </span>
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Trigger Button */}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            handleCardClick(room);
          }}
          className={`flex w-full min-h-[44px] items-center justify-between gap-1.5 rounded-xl py-2.5 px-3.5 text-xs sm:text-sm font-extrabold shadow-sm transition active:scale-[0.98] cursor-pointer text-white ${
            status === "processing"
              ? "bg-amber-700 hover:bg-amber-800"
              : "bg-slate-600 hover:bg-slate-700"
          }`}
        >
          <span className="flex items-center gap-2">
            <VsIcon name="tune" className="text-base shrink-0" />
            <span>Cập nhật phòng</span>
          </span>
          <VsIcon
            name="keyboard_arrow_up"
            className="text-base shrink-0 transition-transform duration-200 group-hover:-translate-y-0.5"
          />
        </button>
      </div>
    );
  }

  function cleanGuestDisplayName(name?: string | null): string {
    if (!name) return "";
    return name
      .replace(
        /\s*\((?:Đang ở|Đến hôm nay|Quá hạn[^)]*|Giữ chỗ[^)]*|Check-in[^)]*|Check-out[^)]*|Khách[^)]*|Lưu trú[^)]*)\)/gi,
        "",
      )
      .trim();
  }

  function getRoomCardState(room: HotelRoomSummary) {
    const rawEffectiveStatus = getEffectiveRoomStatus(room, isFutureDate);
    const effectiveStatus: RoomStatusFilter = rawEffectiveStatus;
    const physicalStatus = getRoomStatus(room);
    const hasReservationProjection = Boolean(room.projectedReservation);
    const stay = isFutureDate
      ? room.projectedStay || room.activeStay
      : room.activeStay;
    const hasActiveStay = Boolean(stay && !stay.checkedOutAt);
    const isOverdue =
      !isFutureDate &&
      (isOverdueCheckOut(room) || rawEffectiveStatus === "overdue");
    const incomingOta = isFutureDate
      ? undefined
      : incomingOtaByRoomNumber.get(getRoomNumber(room).toUpperCase());
    const resDetails = getRoomReservationDetails(room);

    const targetYmd = businessDate || todayYmd;
    const stayCheckOutYmd = toVietnamDateString(stay?.plannedCheckOutAt);
    const isOutToday = hasActiveStay && stayCheckOutYmd === targetYmd;

    const todayArrival = todayArrivalByRoomId.get(room.id);
    const overdueArrival = isFutureDate ? undefined : overdueArrivalByRoomId.get(room.id);
    const arrivalCheckInYmd =
      toVietnamDateString(todayArrival?.plannedCheckInAt) ||
      toVietnamDateString(overdueArrival?.plannedCheckInAt) ||
      toVietnamDateString(resDetails?.plannedCheckInAt) ||
      toVietnamDateString(incomingOta?.checkInDate) ||
      toVietnamDateString(room.upcomingReservation?.plannedCheckInAt);

    const isInToday = Boolean(
      todayArrival ||
        incomingOta ||
        (resDetails && resDetails.isReservedToday) ||
        (arrivalCheckInYmd && arrivalCheckInYmd === targetYmd) ||
        effectiveStatus === "reserved",
    );

    const incomingGuestName =
      overdueArrival?.guestDisplayName ||
      todayArrival?.guestDisplayName ||
      resDetails?.guestDisplayName ||
      room.projectedReservation?.guestDisplayName ||
      incomingOta?.guestName ||
      (arrivalCheckInYmd === targetYmd
        ? room.upcomingReservation?.guestDisplayName
        : null);

    const incomingCheckInAt =
      overdueArrival?.plannedCheckInAt ||
      todayArrival?.plannedCheckInAt ||
      resDetails?.plannedCheckInAt ||
      room.projectedReservation?.plannedCheckInAt ||
      incomingOta?.checkInDate ||
      room.upcomingReservation?.plannedCheckInAt;

    const incomingGroupCode =
      overdueArrival?.groupCode ||
      todayArrival?.groupCode ||
      resDetails?.arrival?.groupCode ||
      room.projectedReservation?.groupCode ||
      room.upcomingReservation?.groupCode ||
      null;

    const bookingStatus = (
      overdueArrival?.status ||
      room.projectedReservation?.status ||
      todayArrival?.status ||
      resDetails?.status ||
      ""
    ).toUpperCase();
    const bookingCheckInAt =
      overdueArrival?.plannedCheckInAt ||
      room.projectedReservation?.plannedCheckInAt ||
      todayArrival?.plannedCheckInAt ||
      (resDetails?.isReservedToday ? resDetails.plannedCheckInAt : null) ||
      null;
    const bookingSubmittedAt =
      overdueArrival?.createdAt ||
      room.projectedReservation?.createdAt ||
      todayArrival?.createdAt ||
      (resDetails?.isReservedToday ? resDetails.createdAt : null) ||
      null;
    const bookingTimeoutBaseMs = bookingSubmittedAt
      ? new Date(bookingSubmittedAt).getTime()
      : bookingCheckInAt
        ? new Date(bookingCheckInAt).getTime()
        : Number.NaN;
    const isOverdueBooking = Boolean(
      !isFutureDate &&
        !hasActiveStay &&
        bookingCheckInAt &&
        !Number.isNaN(bookingTimeoutBaseMs) &&
        priorityClockMs !== null &&
        bookingTimeoutBaseMs + 12 * 60 * 60 * 1000 < priorityClockMs &&
        (!bookingStatus ||
          bookingStatus === "CONFIRMED" ||
          bookingStatus === "ARRIVAL_READY"),
    );

    // Phân loại trạng thái lưu trú vận hành theo yêu cầu của lễ tân
    const stayStartAt = stay?.checkedInAt ?? stay?.plannedCheckInAt;
    const stayCheckInYmd = toVietnamDateString(stayStartAt);
    const stayStartMs = stayStartAt ? new Date(stayStartAt).getTime() : Number.NaN;
    const parseYmdUtc = (ymd: string) => {
      const [y, m, d] = ymd.split("-").map(Number);
      return Date.UTC(y, (m || 1) - 1, d || 1);
    };
    const calendarStayDays =
      stayCheckInYmd && targetYmd
        ? Math.max(
            0,
            Math.round(
              (parseYmdUtc(targetYmd) - parseYmdUtc(stayCheckInYmd)) / 86_400_000,
            ),
          )
        : 0;
    const elapsedStayMs =
      !isFutureDate && priorityClockMs !== null && !Number.isNaN(stayStartMs)
        ? Math.max(0, priorityClockMs - stayStartMs)
        : 0;
    const isOccupiedLong = isFutureDate
      ? calendarStayDays > 1
      : elapsedStayMs > 86_400_000;
    const stayDays = isFutureDate
      ? calendarStayDays
      : Math.floor(elapsedStayMs / 86_400_000);

    const unassignedHold = unassignedHoldByRoomId.get(room.id) ?? null;

    let stateCategory:
      | "available"
      | "unassigned_hold"
      | "reserved"
      | "occupied"
      | "occupied_long"
      | "processing"
      | "blocked"
      | "overdue_checkout"
      | "overdue_booking";

    if (isOverdue) {
      stateCategory = "overdue_checkout";
    } else if (hasActiveStay || effectiveStatus === "occupied") {
      stateCategory = isOccupiedLong ? "occupied_long" : "occupied";
    } else if (
      hasReservationProjection ||
      effectiveStatus === "reserved" ||
      (!hasActiveStay && isInToday && physicalStatus !== "processing")
    ) {
      stateCategory = "reserved";
    } else if (
      physicalStatus === "blocked" ||
      physicalStatus === "maintenance" ||
      effectiveStatus === "blocked" ||
      effectiveStatus === "maintenance"
    ) {
      stateCategory = "blocked";
    } else if (
      (physicalStatus === "processing" && !isFutureDate) ||
      effectiveStatus === "processing"
    ) {
      stateCategory = "processing";
    } else if (isOverdueBooking) {
      stateCategory = "overdue_booking";
    } else if (unassignedHold) {
      stateCategory = "unassigned_hold";
    } else {
      stateCategory = "available";
    }

    return {
      effectiveStatus, physicalStatus, stay, isOverdue, isOverdueBooking, isOutToday, isInToday,
      todayArrival, overdueArrival, arrivalCheckInYmd, targetYmd, incomingOta, resDetails,
      incomingGuestName, incomingCheckInAt, bookingCheckInAt, incomingGroupCode, stateCategory,
      stayDays, unassignedHold,
    };
  }

  function renderRoomCard(room: HotelRoomSummary) {
    const {
      effectiveStatus, physicalStatus, stay, isOverdue, isInToday, todayArrival, overdueArrival,
      arrivalCheckInYmd, targetYmd, incomingOta, resDetails, incomingGuestName,
      incomingCheckInAt, incomingGroupCode, stateCategory, stayDays, unassignedHold,
    } = getRoomCardState(room);
    const isVip = /suite|vip|premium|penthouse/i.test(room.type ?? "");
    const incomingPhone =
      overdueArrival?.guestPhone ||
      todayArrival?.guestPhone ||
      resDetails?.guestPhone ||
      (arrivalCheckInYmd === targetYmd
        ? room.upcomingReservation?.guestPhone
        : null) ||
      room.upcomingReservation?.guestPhone ||
      null;

    const incomingCheckOutAt =
      overdueArrival?.plannedCheckOutAt ||
      todayArrival?.plannedCheckOutAt ||
      resDetails?.plannedCheckOutAt ||
      room.projectedReservation?.plannedCheckOutAt ||
      incomingOta?.checkOutDate ||
      room.upcomingReservation?.plannedCheckOutAt;

    const incomingSource = incomingOta
      ? `OTA · ${incomingOta.otaName}`
      : null;

    const matchedOccupant =
      !isFutureDate && inputQuery.trim()
        ? room.activeStay?.occupants?.find((occ) =>
            occ.fullName
              .toLowerCase()
              .includes(inputQuery.trim().toLowerCase()),
          )
        : null;

    let cardClass = "";
    if (stateCategory === "occupied_long") {
      cardClass =
        "border-2 border-violet-400 hover:border-violet-500 bg-gradient-to-b from-violet-100/90 via-violet-50/65 to-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-violet-500/15";
    } else if (stateCategory === "occupied") {
      cardClass =
        "border-2 border-blue-400 hover:border-blue-500 bg-gradient-to-b from-blue-100/90 via-blue-50/65 to-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-blue-500/15";
    } else if (stateCategory === "overdue_checkout" || stateCategory === "overdue_booking") {
      cardClass =
        "border-2 border-rose-500 hover:border-rose-600 bg-gradient-to-b from-rose-100/90 via-rose-50/70 to-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-rose-500/15";
    } else if (stateCategory === "processing") {
      cardClass =
        "border-2 border-amber-500 hover:border-amber-600 bg-gradient-to-b from-amber-100/90 via-amber-50/65 to-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-amber-500/15";
    } else if (stateCategory === "reserved") {
      cardClass =
        "border-2 border-violet-400 hover:border-violet-500 bg-gradient-to-b from-violet-100/80 via-violet-50/55 to-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-violet-500/15";
    } else if (stateCategory === "unassigned_hold") {
      cardClass =
        "border-2 border-dashed border-indigo-400 hover:border-indigo-500 bg-gradient-to-b from-indigo-100/75 via-indigo-50/55 to-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-indigo-500/15";
    } else if (stateCategory === "blocked") {
      cardClass =
        "border-2 border-slate-400 hover:border-slate-500 bg-gradient-to-b from-slate-200/85 via-slate-100/65 to-white text-slate-950 shadow-xs hover:shadow-md";
    } else {
      cardClass =
        "border-2 border-emerald-500 hover:border-emerald-600 bg-white text-slate-950 shadow-xs hover:shadow-md hover:shadow-emerald-500/15";
    }

    const rawRoomType = (room.type ?? "Tiêu chuẩn").trim();
    const roomTypeLine =
      room.maxOccupancy && !/khách/i.test(rawRoomType)
        ? `${rawRoomType} · ${room.maxOccupancy} khách`
        : rawRoomType;
    const ambientStatus: RoomStatusFilter | "occupied_long" | "unassigned_hold" =
      stateCategory === "overdue_checkout" || stateCategory === "overdue_booking"
        ? "overdue"
        : stateCategory === "processing"
          ? "processing"
          : stateCategory === "occupied_long"
            ? "occupied_long"
            : stateCategory === "occupied"
              ? "occupied"
              : stateCategory === "reserved"
                ? "reserved"
                : stateCategory === "unassigned_hold"
                  ? "unassigned_hold"
                  : stateCategory === "blocked"
                    ? "blocked"
                    : "available";

    const stayGuestName =
      cleanGuestDisplayName(stay?.guestDisplayName) || "Khách lưu trú";
    const arrivingGuestName =
      cleanGuestDisplayName(incomingGuestName) || "Khách đặt trước";
    const upcomingGuestName = cleanGuestDisplayName(
      room.upcomingReservation?.guestDisplayName,
    );

    return (
      <div
        key={room.id}
        ref={(el) => {
          if (el) cardTriggerRefMap.current.set(room.id, el);
          else cardTriggerRefMap.current.delete(room.id);
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleCardClick(room, e.currentTarget);
          }
        }}
        onClick={(e) => handleCardClick(room, e.currentTarget)}
        className={`relative flex w-full flex-col justify-between gap-2.5 min-h-[228px] sm:min-h-[234px] overflow-hidden rounded-2xl p-4 text-left transition-all cursor-pointer select-none ${cardClass}`}
      >
        {renderRoomAmbientGlow(ambientStatus)}

        {/* Header: Row 1 = Room Number + Status Pill, Row 2 = Full-Width Room Type + VIP */}
        <div className="relative z-10 space-y-1.5">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <h3 className="vs-display text-2xl font-black tracking-tight text-slate-950 leading-none truncate">
              {getRoomNumber(room)}
            </h3>

            {/* Top-Right: Status Pill Badge */}
            <div className="shrink-0">
              {stateCategory === "occupied_long" ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-700 text-white border border-violet-800 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                  <span className="size-2 rounded-full bg-violet-200" />
                  <span>Ở trên 1 ngày ({stayDays}N)</span>
                </div>
              ) : stateCategory === "occupied" ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-700 text-white border border-blue-800 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                  <span className="size-2 rounded-full bg-blue-200" />
                  <span>Đang ở</span>
                </div>
              ) : stateCategory === "overdue_checkout" ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-700 text-white border border-rose-800 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                  <VsIcon name="warning" className="text-xs text-rose-100 shrink-0" />
                  <span>Quá hạn trả phòng</span>
                </div>
              ) : stateCategory === "overdue_booking" ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-700 text-white border border-rose-800 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                  <VsIcon name="warning" className="text-xs text-rose-100 shrink-0" />
                  <span>Quá hạn đặt phòng</span>
                </div>
              ) : stateCategory === "processing" ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-700 text-white border border-amber-800 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                  <VsIcon
                    name="cleaning_services"
                    className="text-xs text-amber-100 shrink-0"
                  />
                  <span>Chờ dọn</span>
                </div>
              ) : stateCategory === "reserved" ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-700 text-white border border-violet-800 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                  <span className="size-2 rounded-full bg-violet-200" />
                  <span>Đang giữ phòng</span>
                </div>
              ) : stateCategory === "unassigned_hold" ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-700 text-white border border-indigo-800 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                  <span className="size-2 rounded-full bg-indigo-200" />
                  <span>Chiếm phòng</span>
                </div>
              ) : stateCategory === "blocked" ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-700 text-white border border-slate-800 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                  <VsIcon name="lock" className="text-xs text-slate-200 shrink-0" />
                  <span>Khóa phòng</span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 text-white border border-emerald-800 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                  <span className="size-2 rounded-full bg-emerald-200" />
                  <span>Trống</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex min-h-[22px] items-center justify-between gap-2 min-w-0">
            <p
              title={roomTypeLine}
              className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-600"
            >
              {roomTypeLine}
            </p>
            {isVip && (
              <span className="shrink-0 rounded-md bg-amber-100 text-amber-950 border border-amber-300 px-1.5 py-0.5 text-xs font-extrabold tracking-wide whitespace-nowrap leading-none">
                VIP
              </span>
            )}
          </div>
        </div>

        {/* Middle Body: Guest Info & Check-in / Check-out Dates */}
        <div className="relative z-10 my-auto flex flex-col justify-center">
          {stateCategory === "occupied" ||
            stateCategory === "occupied_long" ||
            stateCategory === "overdue_checkout" ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-slate-900 min-w-0">
                <VsIcon
                  name="person"
                  className={`text-base shrink-0 ${
                    stateCategory === "overdue_checkout"
                      ? "text-rose-600"
                      : stateCategory === "occupied_long"
                        ? "text-violet-700"
                        : "text-blue-600"
                  }`}
                />
                <span
                  title={stayGuestName}
                  className="truncate text-sm font-bold text-slate-950"
                >
                  {stayGuestName}
                </span>
              </div>
              {matchedOccupant && (
                <div className="text-xs font-semibold text-sky-900 bg-sky-100/90 px-2 py-0.5 rounded-md w-fit max-w-full truncate">
                  Đi cùng: {matchedOccupant.fullName}
                </div>
              )}
              <div
                className={`grid grid-cols-2 gap-2 rounded-xl border p-2.5 ${
                  stateCategory === "overdue_checkout"
                    ? "bg-white/85 border-rose-200/80"
                    : stateCategory === "occupied_long"
                      ? "bg-white/85 border-violet-200/80"
                      : "bg-slate-50/90 border-slate-200/90"
                }`}
              >
                <div>
                  <span className="text-xs font-semibold text-slate-600 block">
                    Check-in
                  </span>
                  <span className="mt-1 inline-block border border-transparent py-0.5 text-sm font-bold tabular-nums text-slate-900 whitespace-nowrap">
                    {formatDateTime(stay?.checkedInAt || stay?.plannedCheckInAt)}
                  </span>
                </div>
                <div>
                  <span className="text-xs font-semibold text-slate-600 block">
                    Check-out
                  </span>
                  <span
                    className={`mt-1 inline-block text-sm font-bold tabular-nums whitespace-nowrap ${
                      stateCategory === "overdue_checkout"
                        ? "text-rose-900 bg-rose-100 border border-rose-200 px-1.5 py-0.5 rounded-md"
                        : "border border-transparent py-0.5 text-slate-900"
                    }`}
                  >
                    {formatDateTime(stay?.plannedCheckOutAt)}
                  </span>
                </div>
              </div>
            </div>
          ) : stateCategory === "overdue_booking" ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-slate-900 min-w-0">
                <VsIcon
                  name="person"
                  className="text-base shrink-0 text-rose-600"
                />
                <span
                  title={arrivingGuestName}
                  className="truncate text-sm font-bold text-slate-950"
                >
                  {arrivingGuestName}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-xl border bg-white/85 border-rose-200/80 p-2.5">
                <div>
                  <span className="text-xs font-semibold text-slate-600 block">
                    Dự kiến đến
                  </span>
                  <span className="mt-1 inline-block text-sm font-bold tabular-nums whitespace-nowrap text-rose-900 bg-rose-100 border border-rose-200 px-1.5 py-0.5 rounded-md">
                    {formatBlockShortDate(incomingCheckInAt) || "-"}
                  </span>
                </div>
                <div>
                  <span className="text-xs font-semibold text-slate-600 block">
                    Dự kiến trả
                  </span>
                  <span className="mt-1 inline-block border border-transparent py-0.5 text-sm font-bold tabular-nums text-slate-900 whitespace-nowrap">
                    {formatBlockShortDate(incomingCheckOutAt) || "-"}
                  </span>
                </div>
              </div>
            </div>
          ) : stateCategory === "reserved" ? (
            <div className="flex flex-col justify-center">
              {incomingCheckInAt ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 text-slate-900 min-w-0 flex-1">
                      <VsIcon
                        name="person"
                        className="text-base text-violet-700 shrink-0"
                      />
                      <span
                        title={arrivingGuestName}
                        className="truncate text-sm font-bold text-slate-950"
                      >
                        {arrivingGuestName}
                      </span>
                    </div>
                    {(incomingGroupCode || incomingSource) && (
                      <div className="flex items-center gap-1 shrink-0">
                        {incomingGroupCode && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-violet-900 bg-violet-100 border border-violet-300 px-2 py-0.5 rounded-md whitespace-nowrap">
                            <VsIcon name="groups" className="text-xs text-violet-700 shrink-0" />
                            <span>Khách đoàn</span>
                          </span>
                        )}
                        {incomingSource && (
                          <span className="text-xs font-bold text-violet-800 whitespace-nowrap bg-violet-100/90 border border-violet-200/80 px-1.5 py-0.5 rounded-md shrink-0">
                            {incomingSource}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-violet-50/75 border border-violet-200/80 p-2.5">
                    <div>
                      <span className="text-xs font-semibold text-violet-800 block">
                        Dự kiến đến
                      </span>
                      <span className="mt-1 inline-block border border-transparent py-0.5 text-sm font-bold tabular-nums text-violet-950 whitespace-nowrap">
                        {formatBlockShortDate(incomingCheckInAt) || "-"}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs font-semibold text-violet-800 block">
                        Dự kiến trả
                      </span>
                      <span className="mt-1 inline-block border border-transparent py-0.5 text-sm font-bold tabular-nums text-violet-950 whitespace-nowrap">
                        {formatBlockShortDate(incomingCheckOutAt) || "-"}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 rounded-xl bg-violet-50/80 border border-violet-200/80 p-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
                    <VsIcon name="event_available" className="text-xl" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm text-violet-950 truncate">
                      Đang giữ phòng
                    </p>
                    <p className="text-xs font-medium text-violet-800/85 truncate mt-0.5">
                      {arrivingGuestName}
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : stateCategory === "unassigned_hold" && unassignedHold ? (
            <div className="flex items-center gap-3 rounded-xl bg-indigo-50/90 border border-indigo-200/90 p-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                <VsIcon name="event" className="text-xl" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-sm text-indigo-950 truncate">
                  Giữ suất cho {unassignedHold.totalHolds} đơn chưa gán
                </p>
                <p className="text-xs font-medium text-indigo-800/90 truncate mt-0.5">
                  {unassignedHold.remainingFreeCount > 0
                    ? `Hạng còn ${unassignedHold.remainingFreeCount} phòng trống · Vẫn nhận khách`
                    : "Hạng đã hết phòng trống · Vẫn nhận khách"}
                </p>
              </div>
            </div>
          ) : stateCategory === "available" ? (
            <div className="flex flex-col justify-center">
              {isInToday && incomingCheckInAt ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 text-slate-900 min-w-0 flex-1">
                      <VsIcon
                        name="person"
                        className="text-base text-emerald-700 shrink-0"
                      />
                      <span
                        title={arrivingGuestName}
                        className="truncate text-sm font-bold text-slate-950"
                      >
                        {arrivingGuestName}
                      </span>
                    </div>
                    {(incomingGroupCode || incomingSource) && (
                      <div className="flex items-center gap-1 shrink-0">
                        {incomingGroupCode && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-900 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-md whitespace-nowrap">
                            <VsIcon name="groups" className="text-xs text-emerald-700 shrink-0" />
                            <span>Khách đoàn</span>
                          </span>
                        )}
                        {incomingSource && (
                          <span className="text-xs font-bold text-emerald-800 whitespace-nowrap bg-emerald-100/90 border border-emerald-200/80 px-1.5 py-0.5 rounded-md shrink-0">
                            {incomingSource}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-2.5">
                    <div>
                      <span className="text-xs font-semibold text-emerald-800 block">
                        Dự kiến đến
                      </span>
                      <span className="mt-1 inline-block border border-transparent py-0.5 text-sm font-bold tabular-nums text-emerald-950 whitespace-nowrap">
                        {formatBlockShortDate(incomingCheckInAt) || "-"}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs font-semibold text-emerald-800 block">
                        Dự kiến trả
                      </span>
                      <span className="mt-1 inline-block border border-transparent py-0.5 text-sm font-bold tabular-nums text-emerald-950 whitespace-nowrap">
                        {formatBlockShortDate(incomingCheckOutAt) || "-"}
                      </span>
                    </div>
                  </div>
                </div>
              ) : room.upcomingReservation ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-1.5 text-purple-900 font-bold truncate min-w-0">
                    <VsIcon
                      name="event"
                      className="text-base text-purple-600 shrink-0"
                    />
                    <span
                      title={upcomingGuestName}
                      className="truncate text-sm font-bold text-slate-900"
                    >
                      Lịch: {upcomingGuestName}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-purple-50/80 border border-purple-200/80 p-2.5">
                    <div>
                      <span className="text-xs font-semibold text-purple-800 block">
                        Nhận phòng
                      </span>
                      <span className="mt-1 inline-block border border-transparent py-0.5 text-sm font-bold tabular-nums text-purple-950 whitespace-nowrap">
                        {formatBlockShortDate(
                          room.upcomingReservation.plannedCheckInAt,
                        ) || "-"}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs font-semibold text-purple-800 block">
                        Trả phòng
                      </span>
                      <span className="mt-1 inline-block border border-transparent py-0.5 text-sm font-bold tabular-nums text-purple-950 whitespace-nowrap">
                        {formatBlockShortDate(
                          room.upcomingReservation.plannedCheckOutAt,
                        ) || "-"}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 rounded-xl bg-emerald-50/80 border border-emerald-200/80 p-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                    <VsIcon
                      name="check_circle"
                      className="text-xl"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm text-emerald-950 truncate">
                      Phòng sạch &amp; Sẵn sàng
                    </p>
                    <p className="text-xs font-medium text-emerald-800/85 truncate mt-0.5">
                      {isFutureDate ? "Chưa có lịch đặt ngày này" : "Chưa có lịch đặt hôm nay"}
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : stateCategory === "processing" ? (
            <div className="flex items-center gap-3 rounded-xl bg-amber-50/80 border border-amber-200/80 p-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                <VsIcon
                  name="cleaning_services"
                  className="text-xl"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-sm text-amber-950 truncate">
                  Chờ buồng phòng dọn dẹp
                </p>
                <p className="text-xs font-medium text-amber-900/85 truncate mt-0.5">
                  {isInToday
                    ? "Có khách sắp nhận hôm nay!"
                    : "Chưa hoàn tất vệ sinh"}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-3 rounded-xl bg-slate-100/80 border border-slate-200/90 p-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-slate-200/80 text-slate-600">
                  <VsIcon name="lock" className="text-xl" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sm text-slate-900 truncate">
                    {room.projectedBlock ? "Khóa theo lịch" : "Đã khóa"}
                  </p>
                  {room.projectedBlock ? (
                    <p className="text-xs font-semibold text-slate-700 truncate mt-0.5 tabular-nums">
                      {formatBlockShortDate(
                        room.projectedBlock.startDate || room.projectedBlock.startAt,
                      )}{" "}
                      →{" "}
                      {formatBlockShortDate(
                        room.projectedBlock.endDate || room.projectedBlock.endAt,
                      )}
                    </p>
                  ) : (
                    <p className="text-xs font-medium text-slate-600 truncate mt-0.5">
                      Ngừng đón khách
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer: Direct Touch Action Buttons */}
        <div className="relative z-10 mt-auto border-t border-slate-200/80 pt-2.5">
          {isHousekeeping ? (
            effectiveStatus === "processing" ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void confirmRoomReady(room);
                }}
                className="flex w-full h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <span>Xác nhận phòng đã dọn xong</span>
              </button>
            ) : (
              <div className="flex w-full h-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700 text-xs sm:text-sm font-bold border border-slate-200 whitespace-nowrap">
                <span>Trạng thái: {roomStatusLabel(effectiveStatus)}</span>
              </div>
            )
          ) : stateCategory === "reserved" ? (
            isFutureDate ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openRoomContextPanel(room, e.currentTarget);
                }}
                className="flex w-full h-10 items-center justify-center gap-2 rounded-xl bg-violet-700 hover:bg-violet-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <span>Xem / Sửa đặt trước</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (incomingGroupCode) {
                    openGroupCheckIn(incomingGroupCode);
                  } else if (incomingOta && canManageStays) {
                    void handleOtaFastCheckIn(incomingOta, room);
                  } else if (resDetails?.arrival) {
                    handleCheckInArrival(resDetails.arrival);
                  } else if (resDetails) {
                    handleCheckInReservationGeneric(room, resDetails);
                  } else {
                    openRoomContextPanel(room, e.currentTarget);
                  }
                }}
                className="flex w-full h-10 items-center justify-center gap-2 rounded-xl bg-violet-700 hover:bg-violet-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <span>{incomingGroupCode ? "Check-in cho đoàn" : "Làm thủ tục nhận phòng"}</span>
              </button>
            )
          ) : stateCategory === "available" || stateCategory === "unassigned_hold" ? (
            isInToday || effectiveStatus === "reserved" ? (
              isFutureDate ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openRoomContextPanel(room, e.currentTarget);
                  }}
                  className="flex w-full h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
                >
                  <span>Xem / Sửa đặt trước</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (incomingGroupCode) {
                      openGroupCheckIn(incomingGroupCode);
                    } else if (incomingOta && canManageStays) {
                      void handleOtaFastCheckIn(incomingOta, room);
                    } else if (resDetails?.arrival) {
                      handleCheckInArrival(resDetails.arrival);
                    } else if (resDetails) {
                      handleCheckInReservationGeneric(room, resDetails);
                    } else {
                      openRoomContextPanel(room, e.currentTarget);
                    }
                  }}
                  className="flex w-full h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
                >
                  <span>{incomingGroupCode ? "Check-in cho đoàn" : "Làm thủ tục nhận phòng"}</span>
                </button>
              )
            ) : isFutureDate ? (
              canManageRooms ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openFutureReservationModal(room);
                    }}
                    className="flex flex-1 h-10 items-center justify-center gap-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap px-3"
                  >
                    <span>Đặt phòng trước</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleCreateScheduledRoomBlock(room);
                    }}
                    title="Khóa phòng theo khoảng ngày"
                    className="flex shrink-0 h-10 items-center justify-center gap-1 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs sm:text-sm shadow-2xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap px-3"
                  >
                    <span>Khóa lịch</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openFutureReservationModal(room);
                  }}
                  className="flex w-full h-10 items-center justify-center gap-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
                >
                  <span>Đặt phòng trước</span>
                </button>
              )
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openWalkIn(room);
                  }}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
                >
                  <span>Nhận phòng</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openFutureReservationModal(room);
                  }}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-900 font-bold text-xs sm:text-sm shadow-2xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
                >
                  <span>Đặt trước</span>
                </button>
              </div>
            )
          ) : stateCategory === "occupied" ||
            stateCategory === "occupied_long" ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openRoomContextPanel(room, e.currentTarget);
                }}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                  stateCategory === "occupied_long"
                    ? "bg-violet-700 hover:bg-violet-800"
                    : "bg-blue-700 hover:bg-blue-800"
                }`}
              >
                <span className="truncate">Chi tiết &amp; Hóa đơn</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openFutureReservationModal(room);
                }}
                className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-900 font-bold text-xs sm:text-sm shadow-2xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
                title="Tạo lịch đặt trước phòng này cho ngày khác"
              >
                <span>Đặt trước</span>
              </button>
            </div>
          ) : stateCategory === "overdue_checkout" || stateCategory === "overdue_booking" ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openRoomContextPanel(room, e.currentTarget);
              }}
              className="flex w-full h-10 items-center justify-center gap-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
            >
              <span>
                {stateCategory === "overdue_booking"
                  ? "Xử lý đặt phòng quá hạn"
                  : "Xử lý trả phòng quá hạn"}
              </span>
            </button>
          ) : stateCategory === "processing" ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void confirmRoomReady(room);
                }}
                className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <span>Đã dọn xong</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openRoomContextPanel(room, e.currentTarget);
                }}
                className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-900 font-bold text-xs sm:text-sm shadow-2xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <span>Chi tiết</span>
              </button>
            </div>
          ) : room.projectedBlock && canManageRooms ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (room.projectedBlock) {
                    void handleReleaseScheduledRoomBlock(room, room.projectedBlock);
                  }
                }}
                className="flex flex-1 h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap px-3"
              >
                <span>Mở khóa lịch này</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openRoomContextPanel(room, e.currentTarget);
                }}
                className="flex shrink-0 h-10 items-center justify-center gap-1 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-900 font-bold text-xs sm:text-sm shadow-2xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap px-3"
              >
                <span>Chi tiết</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openRoomContextPanel(room, e.currentTarget);
              }}
              className="flex w-full h-10 items-center justify-center gap-2 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-900 font-bold text-xs sm:text-sm shadow-2xs transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
            >
              <span>Cập nhật trạng thái</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const roomsByFloorMap = new Map<string, HotelRoomSummary[]>();
  for (const room of filteredRooms) {
    const normalizedFloor = room.floor
      ?.replace(/\u00a0/g, " ")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/\s*,\s*/g, ", ")
      .replace(/^(?:tầng|tang|lầu|lau|floor)\s+/i, "")
      .trim();
    const flKey = normalizedFloor ? `Tầng ${normalizedFloor}` : "Khu vực khác";
    const list = roomsByFloorMap.get(flKey) ?? [];
    list.push(room);
    roomsByFloorMap.set(flKey, list);
  }
  for (const [, list] of roomsByFloorMap) {
    list.sort((a, b) =>
      getRoomNumber(a).localeCompare(getRoomNumber(b), undefined, {
        numeric: true,
      }),
    );
  }
  const roomsByFloor = Array.from(roomsByFloorMap.entries()).sort(([a], [b]) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );

  const activeFloorTab = useMemo(() => {
    if (selectedFloorTab === "all") return "all";
    const exists = roomsByFloor.some(([fl]) => fl === selectedFloorTab);
    return exists ? selectedFloorTab : "all";
  }, [roomsByFloor, selectedFloorTab]);

  const displayedRoomsByFloor = useMemo(() => {
    if (activeFloorTab === "all") return roomsByFloor;
    return roomsByFloor.filter(([floorTitle]) => floorTitle === activeFloorTab);
  }, [roomsByFloor, activeFloorTab]);

  function renderCompactRoomCard(room: HotelRoomSummary) {
    const {
      effectiveStatus, stay, isOutToday, isInToday, incomingOta, resDetails, incomingCheckInAt,
      bookingCheckInAt, stateCategory, targetYmd, incomingGuestName, stayDays, unassignedHold,
    } = getRoomCardState(room);
    const roomNumber = getRoomNumber(room);
    const clock = (value: string | null | undefined, includeDate = false) => {
      const date = toVietnamDateString(value);
      return date && (includeDate || date !== targetYmd)
        ? formatDateTime(value)
        : formatTimeOnly(value);
    };
    const departure = clock(stay?.plannedCheckOutAt, stateCategory === "overdue_checkout");
    const arrival = formatBlockShortDate(incomingCheckInAt);
    const overdueBookingTime = formatBlockShortDate(bookingCheckInAt || incomingCheckInAt);
    const nextArrival = formatBlockShortDate(room.upcomingReservation?.plannedCheckInAt);
    const stayStartText = clock(stay?.checkedInAt ?? stay?.plannedCheckInAt, true);
    const turnaroundTiming =
      isOutToday && isInToday
        ? [departure && `Trả ${departure}`, arrival && `Nhận ${arrival}`].filter(Boolean).join(" · ")
        : undefined;
    const rawRoomType = (room.type ?? "").trim();
    const shortRoomType = rawRoomType.replace(/phòng\s*/i, "").trim() || "Tiêu chuẩn";
    const status: Record<typeof stateCategory, [string, string, string, string?]> = {
      available: [
        "Trống",
        "border-emerald-500 bg-white text-emerald-950 hover:border-emerald-600 hover:bg-emerald-50/40",
        "bg-emerald-700 text-white border-emerald-800",
        nextArrival ? `Đặt ${nextArrival}` : undefined,
      ],
      unassigned_hold: [
        "Chiếm phòng",
        "border-indigo-400 border-dashed bg-indigo-50/85 text-indigo-950 hover:border-indigo-500 hover:bg-indigo-100/75",
        "bg-indigo-700 text-white border-indigo-800",
        unassignedHold
          ? unassignedHold.remainingFreeCount > 0
            ? `${shortRoomType} · Còn ${unassignedHold.remainingFreeCount} trống`
            : `${shortRoomType} · Hết trống hạng này`
          : undefined,
      ],
      reserved: [
        "Đang giữ phòng",
        "border-violet-400 bg-violet-100/90 text-violet-950 hover:border-violet-500 hover:bg-violet-100",
        "bg-violet-700 text-white border-violet-800",
        isInToday && arrival
          ? `Đặt ${arrival}`
          : nextArrival
            ? `Đặt ${nextArrival}`
            : undefined,
      ],
      occupied: [
        "Đang ở",
        "border-blue-400 bg-blue-100/90 text-blue-950 hover:border-blue-500 hover:bg-blue-100",
        "bg-blue-700 text-white border-blue-800",
        turnaroundTiming ||
          (departure ? `Trả ${departure}` : stayStartText ? `Vào ${stayStartText}` : undefined),
      ],
      occupied_long: [
        "Ở trên 1 ngày",
        "border-violet-400 bg-violet-100/90 text-violet-950 hover:border-violet-500 hover:bg-violet-100",
        "bg-violet-700 text-white border-violet-800",
        turnaroundTiming ||
          (stayStartText
            ? `${stayDays}N · Từ ${stayStartText}`
            : departure
              ? `Trả ${departure}`
              : undefined),
      ],
      processing: [
        "Chờ dọn",
        "border-amber-500 bg-amber-100/90 text-amber-950 hover:border-amber-600 hover:bg-amber-100",
        "bg-amber-700 text-white border-amber-800",
        isInToday && arrival ? `Nhận ${arrival}` : undefined,
      ],
      blocked: [
        "Khóa phòng",
        "border-slate-400 bg-slate-200/85 text-slate-900 hover:border-slate-500 hover:bg-slate-200",
        "bg-slate-700 text-white border-slate-800",
        room.projectedBlock
          ? `Lịch: ${formatBlockShortDate(room.projectedBlock.startDate || room.projectedBlock.startAt)}→${formatBlockShortDate(room.projectedBlock.endDate || room.projectedBlock.endAt)}`
          : undefined,
      ],
      overdue_checkout: [
        "Quá hạn trả phòng",
        "border-rose-500 bg-rose-100/90 text-rose-950 hover:border-rose-600 hover:bg-rose-200/70",
        "bg-rose-700 text-white border-rose-800",
        departure ? `Trả ${departure}` : undefined,
      ],
      overdue_booking: [
        "Quá hạn đặt phòng",
        "border-rose-500 bg-rose-100/90 text-rose-950 hover:border-rose-600 hover:bg-rose-200/70",
        "bg-rose-700 text-white border-rose-800",
        overdueBookingTime ? `Đặt ${overdueBookingTime}` : undefined,
      ],
    };
    const [label, tone, pillTone, timing] = status[stateCategory];

    function openRoom(trigger: HTMLButtonElement) {
      if (stateCategory === "available" && (isInToday || effectiveStatus === "reserved")) {
        if (
          !room.projectedReservation &&
          !resDetails?.arrival &&
          !room.upcomingReservation &&
          effectiveStatus !== "reserved" &&
          incomingOta &&
          !isFutureDate &&
          canManageStays
        ) {
          void handleOtaFastCheckIn(incomingOta, room);
          return;
        }
        openRoomContextPanel(room, trigger);
        return;
      }
      if (stateCategory === "available" || stateCategory === "unassigned_hold") {
        if (isFutureDate) {
          if (canManageReservations) openFutureReservationModal(room);
          else openRoomContextPanel(room, trigger);
        } else {
          handleCardClick(room, trigger);
        }
        return;
      }
      if (stateCategory === "processing" && !isFutureDate) {
        void handleProcessingRoomClick(room);
        return;
      }
      openRoomContextPanel(room, trigger);
    }

    const guestName =
      cleanGuestDisplayName(
        stay?.guestDisplayName ||
          (isInToday || stateCategory === "overdue_booking" ? incomingGuestName : null),
      ) || "";

    return (
      <button
        key={room.id}
        ref={(el) => {
          if (el) cardTriggerRefMap.current.set(room.id, el);
          else cardTriggerRefMap.current.delete(room.id);
        }}
        type="button"
        onClick={(e) => openRoom(e.currentTarget)}
        className={`flex h-full min-h-[112px] sm:min-h-[118px] w-full min-w-0 cursor-pointer flex-col justify-between gap-2 rounded-2xl border-2 px-3.5 py-3 text-left shadow-2xs transition-all hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-700 ${tone}`}
      >
        {/* Row 1: Số phòng + Trạng thái (pill) */}
        <span className="flex w-full flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
          <span className="text-lg sm:text-xl font-black leading-6 tabular-nums text-slate-950 break-words">
            {roomNumber}
          </span>
          <span className={`shrink-0 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-extrabold leading-4 border shadow-2xs ${pillTone}`}>
            {label}
          </span>
        </span>

        {/* Row 2: Tên khách đại diện HOẶC Loại phòng khi trống */}
        <span className="flex w-full items-center gap-1.5 min-w-0">
          {guestName ? (
            <>
              <VsIcon
                name="person"
                className={`text-sm shrink-0 ${
                  stateCategory === "overdue_checkout" || stateCategory === "overdue_booking"
                    ? "text-rose-700"
                    : stateCategory === "occupied_long"
                      ? "text-violet-700"
                      : stateCategory === "available"
                        ? "text-emerald-700"
                        : "text-blue-700"
                }`}
              />
              <span
                className="truncate text-xs sm:text-sm font-bold text-slate-950"
                title={guestName}
              >
                {guestName}
              </span>
            </>
          ) : stateCategory === "unassigned_hold" && unassignedHold ? (
            <>
              <VsIcon name="event" className="text-sm shrink-0 text-indigo-700" />
              <span
                className="truncate text-xs sm:text-sm font-bold text-indigo-950"
                title={`Giữ suất cho ${unassignedHold.totalHolds} khách đặt trước chưa gán phòng`}
              >
                {unassignedHold.totalHolds} đơn chưa gán
              </span>
            </>
          ) : (
            <span className="truncate text-xs sm:text-sm font-semibold text-slate-700">
              {shortRoomType}
            </span>
          )}
        </span>

        {/* Row 3: Thời gian liên quan (Timing) HOẶC Loại phòng phụ trợ */}
        <span className="flex w-full items-center justify-between gap-1 min-w-0 text-xs leading-4">
          <span
            className={`truncate tabular-nums ${
              timing ? "font-bold opacity-90" : "font-medium text-slate-600"
            }`}
          >
            {timing || (guestName ? shortRoomType : "\u00A0")}
          </span>
        </span>
      </button>
    );
  }

  function renderCompactFloorGroup(floorTitle: string, floorRooms: HotelRoomSummary[]) {
    return (
      <section
        key={floorTitle}
        id={`floor-group-${encodeURIComponent(floorTitle)}`}
        aria-label={floorTitle}
        className="min-w-0"
      >
        <div className="mb-2 flex items-baseline gap-2">
          <h3 className="text-sm font-extrabold text-slate-900 text-balance">
            {floorTitle}
          </h3>
          <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-slate-600">
            · {floorRooms.length} phòng
          </span>
        </div>
        <div className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-5">
          {floorRooms.map((room) => renderCompactRoomCard(room))}
        </div>
      </section>
    );
  }

  function renderHousekeepingTaskCard(room: HotelRoomSummary) {
    const effectiveStatus = getEffectiveRoomStatus(room, false);
    const roomNum = getRoomNumber(room);
    const isVip = /suite|vip|premium|penthouse/i.test(room.type ?? "");
    const isProcessing = effectiveStatus === "processing";
    const isAvailable = effectiveStatus === "available";
    const isOccupied = effectiveStatus === "occupied";
    const isOverdue = effectiveStatus === "overdue";
    const isMaintenance = effectiveStatus === "maintenance";

    return (
      <article
        key={room.id}
        className={`group relative flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border p-4 sm:p-5 transition-all duration-200 ${
          isProcessing
            ? "border-amber-300 bg-amber-50/50 hover:bg-amber-50/80 hover:border-amber-400 shadow-2xs"
            : isAvailable
              ? "border-emerald-200/90 bg-white hover:border-emerald-300 shadow-2xs"
              : isOverdue
                ? "border-rose-300 bg-rose-50/40 shadow-2xs"
                : "border-slate-200 bg-white shadow-2xs"
        }`}
      >
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div
            onClick={(e) => {
              e.stopPropagation();
              handleCardClick(room, e.currentTarget);
            }}
            className="flex size-14 shrink-0 flex-col items-center justify-center rounded-xl bg-white border border-slate-200/90 shadow-2xs cursor-pointer hover:border-slate-400 transition"
            title="Xem chi tiết phòng"
          >
            <span className="vs-display text-xl sm:text-2xl font-black tracking-tight text-slate-900 leading-none">
              {roomNum}
            </span>
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider mt-0.5">
              {room.floor ? `Tầng ${room.floor}` : "Phòng"}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {room.type ?? "Phòng tiêu chuẩn"}
              </p>
              {isVip ? (
                <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-black tracking-wider text-amber-900 border border-amber-300">
                  VIP
                </span>
              ) : null}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              {isProcessing ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100/90 text-amber-950 border border-amber-300/80 px-2.5 py-0.5 font-bold">
                  <span className="size-2 rounded-full bg-amber-600 animate-pulse" />
                  <span>Đang chờ dọn dẹp</span>
                </span>
              ) : isAvailable ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 px-2.5 py-0.5 font-bold">
                  <VsIcon
                    name="check_circle"
                    className="text-sm text-emerald-700"
                  />
                  <span>Đã dọn sạch · Sẵn sàng đón khách</span>
                </span>
              ) : isOccupied ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-100 text-sky-900 border border-sky-200 px-2.5 py-0.5 font-bold">
                  <VsIcon name="hotel" className="text-sm text-sky-700" />
                  <span>Đang có khách lưu trú</span>
                </span>
              ) : isOverdue ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-100 text-rose-900 border border-rose-300 px-2.5 py-0.5 font-bold">
                  <VsIcon name="warning" className="text-sm text-rose-600" />
                  <span>Quá hạn trả phòng</span>
                </span>
              ) : isMaintenance || effectiveStatus === "blocked" ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-200 text-slate-800 border border-slate-300 px-2.5 py-0.5 font-bold">
                  <VsIcon name="lock" className="text-sm text-slate-700" />
                  <span>Đã khóa phòng</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-0.5 font-bold">
                  <span>{roomStatusLabel(effectiveStatus)}</span>
                </span>
              )}

              {room.activeStay?.plannedCheckOutAt ? (
                <span className="text-slate-500 font-medium hidden sm:inline">
                  Hạn trả: {formatDateTime(room.activeStay.plannedCheckOutAt)}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-stretch sm:self-auto shrink-0">
          {isProcessing ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void confirmRoomReady(room);
              }}
              className="flex-1 sm:flex-initial inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white font-extrabold text-sm px-5 py-2.5 shadow-xs border border-emerald-800/30 transition-all active:scale-[0.98] cursor-pointer"
              title={`Xác nhận phòng ${roomNum} đã được dọn sạch`}
            >
              <VsIcon name="check_circle" className="text-lg shrink-0" />
              <span>Xác nhận đã dọn xong</span>
            </button>
          ) : isAvailable ? (
            <div className="flex-1 sm:flex-initial inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 px-4 text-xs font-bold">
              <VsIcon name="task_alt" className="text-base text-emerald-700" />
              <span>Phòng đã sẵn sàng</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleCardClick(room, e.currentTarget);
              }}
              className="flex-1 sm:flex-initial inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-700 px-3.5 text-xs font-bold shadow-2xs transition cursor-pointer"
            >
              <VsIcon name="info" className="text-sm text-slate-400" />
              <span>Chi tiết phòng</span>
            </button>
          )}
        </div>
      </article>
    );
  }

  return (
    <div className="space-y-3">
      {isHousekeeping ? (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50/90 px-3 py-2 text-emerald-950 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-700 text-white">
              <VsIcon name="cleaning_services" className="text-base" />
            </span>
            <p className="font-extrabold text-sm text-emerald-950 text-balance">
              Vận hành buồng phòng
            </p>
          </div>
          <div className="inline-flex h-9 items-center rounded-lg border border-emerald-300/80 bg-white/90 p-0.5 shadow-2xs shrink-0">
            <button
              type="button"
              onClick={() => setHousekeepingViewMode("tasklist")}
              className={`inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                housekeepingViewMode === "tasklist"
                  ? "bg-emerald-700 text-white shadow-xs font-extrabold"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              }`}
              title="Xem dạng danh sách công việc buồng phòng theo tầng"
            >
              <VsIcon name="format_list_bulleted" className="text-sm" />
              <span>Danh sách việc</span>
            </button>
            <button
              type="button"
              onClick={() => setHousekeepingViewMode("grid")}
              className={`inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                housekeepingViewMode === "grid"
                  ? "bg-emerald-700 text-white shadow-xs font-extrabold"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              }`}
              title="Xem dạng sơ đồ lưới buồng phòng"
            >
              <VsIcon name="grid_view" className="text-sm" />
              <span>Sơ đồ lưới</span>
            </button>
          </div>
        </div>
      ) : null}

      {isFutureDate ? (
        <div className="rounded-xl border border-sky-300 bg-sky-50/90 px-3 py-2 text-sky-950 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <VsIcon name="calendar_today" className="text-base text-sky-700 shrink-0" />
            <p className="text-xs sm:text-sm font-bold text-sky-950 truncate">
              {isRangeMode
                ? `Sơ đồ dự kiến ${formatVnDateStr(businessDate)} → ${formatVnDateStr(businessEndDate)}`
                : `Sơ đồ dự kiến ${formatVnDateStr(businessDate)}`}
              <span className="font-medium text-sky-800 hidden md:inline">
                {" "}· Không đổi trạng thái vật lý hiện tại
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleSelectSingleBusinessDay(todayYmd)}
            className="shrink-0 inline-flex h-8 items-center justify-center rounded-lg bg-sky-700 hover:bg-sky-800 px-3 text-xs font-bold text-white transition cursor-pointer whitespace-nowrap shadow-2xs"
          >
            Về hôm nay
          </button>
        </div>
      ) : null}

      {operationalViewMode !== "tape-chart" ? (
        <>
      <section
        aria-label="Tổng quan trạng thái phòng và biến động trong ngày"
        className="flex flex-wrap items-center justify-between gap-2"
      >
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Lọc theo trạng thái phòng"
        >
          {[
            {
              key: "available" as RoomStatusFilter,
              label: "Trống",
              value: currentByStatus.available,
              tone: "text-emerald-700",
              dotColor: "bg-emerald-500",
              borderActive:
                "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/20 shadow-xs",
            },
            {
              key: "occupied" as RoomStatusFilter,
              label: "Đang ở",
              value: currentByStatus.occupied,
              tone: "text-blue-700",
              dotColor: "bg-blue-500",
              borderActive:
                "border-blue-600 bg-blue-50 ring-2 ring-blue-500/20 shadow-xs",
            },
            {
              key: "reserved" as RoomStatusFilter,
              label: "Đặt trước",
              value: currentByStatus.reserved,
              tone: "text-violet-700",
              dotColor: "bg-violet-500",
              borderActive:
                "border-violet-600 bg-violet-50 ring-2 ring-violet-500/20 shadow-xs",
            },
            {
              key: "processing" as RoomStatusFilter,
              label: "Chờ dọn",
              value: currentByStatus.processing,
              tone: "text-amber-700",
              dotColor: "bg-amber-500",
              borderActive:
                "border-amber-600 bg-amber-50 ring-2 ring-amber-500/20 shadow-xs",
            },
            {
              key: "blocked" as RoomStatusFilter,
              label: "Khóa phòng",
              value: currentByStatus.maintenance + currentByStatus.blocked,
              tone: "text-slate-700",
              dotColor: "bg-slate-500",
              borderActive:
                "border-slate-600 bg-slate-100 ring-2 ring-slate-500/20 shadow-xs",
            },
          ].map((item) => {
            const isActive = status === item.key;
            const percent =
              totalRooms > 0 ? Math.round((item.value / totalRooms) * 100) : 0;

            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setStatus((prev) => (prev === item.key ? "all" : item.key));
                  setPage(1);
                }}
                className={`inline-flex min-h-9 items-center gap-2 rounded-xl border px-2.5 py-1 text-left transition-all cursor-pointer select-none whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${
                  isActive
                    ? item.borderActive
                    : "border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/70 shadow-2xs"
                }`}
                title={`Lọc phòng: ${item.label} (${item.value}/${totalRooms})`}
              >
                <span
                  className={`inline-block size-2 shrink-0 rounded-full ${item.dotColor}`}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold text-slate-700">
                  {item.label}
                </span>
                <strong
                  className={`text-sm font-black tabular-nums leading-none ${item.tone}`}
                >
                  {item.value}
                </strong>
                {totalRooms > 0 ? (
                  <span className="hidden sm:inline text-xs font-medium text-slate-400 tabular-nums">
                    {percent}%
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {!isHousekeeping ? (
          <div
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/90 bg-white p-0.5 shadow-2xs"
            role="group"
            aria-label="Biến động khách trong ngày"
          >
            {(
              [
                {
                  tab: "arrivals" as const,
                  icon: "login",
                  label: "Khách đến",
                  count: todayArrivalsList.length,
                  title: "Danh sách khách đến trong ngày",
                  tone: "text-emerald-800 hover:bg-emerald-50",
                  iconTone: "text-emerald-600",
                  badgeTone: "bg-emerald-100 text-emerald-800",
                },
                {
                  tab: "departures" as const,
                  icon: "logout",
                  label: "Khách đi",
                  count: todayDeparturesList.length,
                  title: "Danh sách khách đi trong ngày",
                  tone: "text-amber-800 hover:bg-amber-50",
                  iconTone: "text-amber-600",
                  badgeTone: "bg-amber-100 text-amber-800",
                },
                {
                  tab: "groups" as const,
                  icon: "groups",
                  label: "Đoàn khách",
                  count: groupSummaryCount,
                  title: "Danh sách đoàn khách đặt trước",
                  tone: "text-purple-800 hover:bg-purple-50",
                  iconTone: "text-purple-600",
                  badgeTone: "bg-purple-100 text-purple-800",
                },
              ]
            ).map((item, index) => (
              <Fragment key={item.tab}>
                {index > 0 ? (
                  <span aria-hidden className="h-4 w-px bg-slate-200" />
                ) : null}
                <button
                  type="button"
                  onClick={async () => {
                    setDailyMovementsTab(item.tab);
                    await loadArrivals("week");
                    setIsDailyMovementsOpen(true);
                  }}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold whitespace-nowrap transition cursor-pointer ${item.tone}`}
                  title={item.title}
                >
                  <VsIcon name={item.icon} className={`text-sm ${item.iconTone}`} />
                  <span>{item.label}</span>
                  <span
                    className={`inline-flex min-w-5 justify-center rounded-full px-1.5 py-0.5 text-xs font-black tabular-nums leading-none ${item.badgeTone}`}
                  >
                    {item.count}
                  </span>
                </button>
              </Fragment>
            ))}
          </div>
        ) : null}
      </section>

      <section aria-label="Điều hành phòng" className="sticky top-0 z-20 -mx-2 rounded-2xl border border-slate-200/90 bg-white/95 px-3 py-2 shadow-sm backdrop-blur-md md:top-2 space-y-2 transition-shadow hover:shadow-md">
        {!isHousekeeping ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Left: Business date range selector (Từ ngày → Đến ngày, hỗ trợ nhập DD/MM/YYYY và chọn lịch) */}
            <div className="inline-flex min-h-12 max-w-full flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-2xs transition-all hover:border-slate-300">
              <span
                className="flex items-center px-2 text-slate-600 select-none"
                title="Khoảng ngày rà soát phòng"
                aria-hidden="true"
              >
                <VsIcon name="calendar" className="text-xl" />
              </span>

              <button
                type="button"
                onClick={() => stepBusinessDate(-1)}
                className="inline-flex h-10 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 transition cursor-pointer"
                title="Lùi 1 ngày"
                aria-label="Lùi 1 ngày"
              >
                <VsIcon name="chevron_left" className="text-xl" />
              </button>

              <ViDateInput
                id="rooms-business-date"
                name="businessDate"
                ariaLabel="Từ ngày"
                value={businessDate}
                onChange={handleBusinessRangeStartChange}
                className="h-10 w-[144px] rounded-lg bg-slate-50 hover:bg-white px-2.5 text-sm font-bold tabular-nums text-slate-900 border border-slate-200/90 outline-none cursor-pointer hover:border-slate-300 focus-within:border-sky-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-sky-500/20 transition"
                title="Nhập DD/MM/YYYY hoặc chọn Từ ngày"
              />

              <span className="text-xs font-bold text-slate-400 px-0.5 select-none" aria-hidden="true">
                →
              </span>

              <ViDateInput
                id="rooms-business-end-date"
                name="businessEndDate"
                ariaLabel="Đến ngày"
                value={businessEndDate}
                min={businessDate}
                max={addDaysYmd(businessDate, 30)}
                onChange={handleBusinessRangeEndChange}
                className="h-10 w-[144px] rounded-lg bg-slate-50 hover:bg-white px-2.5 text-sm font-bold tabular-nums text-slate-900 border border-slate-200/90 outline-none cursor-pointer hover:border-slate-300 focus-within:border-sky-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-sky-500/20 transition"
                title="Nhập DD/MM/YYYY hoặc chọn Đến ngày (tối đa 31 ngày)"
              />

              <button
                type="button"
                onClick={() => stepBusinessDate(1)}
                className="inline-flex h-10 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 transition cursor-pointer"
                title="Tiến 1 ngày"
                aria-label="Tiến 1 ngày"
              >
                <VsIcon name="chevron_right" className="text-xl" />
              </button>

              <div className="sm:ml-1 flex h-10 items-center gap-1 rounded-lg bg-slate-100 p-0.5 border border-slate-200/70">
                <button
                  type="button"
                  onClick={() => handleSelectSingleBusinessDay(todayYmd)}
                  aria-pressed={!isRangeMode && businessDate === todayYmd}
                  className={`h-full whitespace-nowrap rounded-md px-3 text-sm font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                    !isRangeMode && businessDate === todayYmd
                      ? "bg-sky-600 text-white shadow-xs font-black"
                      : "text-slate-700 hover:text-slate-950 hover:bg-white/80"
                  }`}
                >
                  Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSingleBusinessDay(tomorrowYmd)}
                  aria-pressed={!isRangeMode && businessDate === tomorrowYmd}
                  className={`h-full whitespace-nowrap rounded-md px-3 text-sm font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                    !isRangeMode && businessDate === tomorrowYmd
                      ? "bg-sky-600 text-white shadow-xs font-black"
                      : "text-slate-700 hover:text-slate-950 hover:bg-white/80"
                  }`}
                >
                  Ngày mai
                </button>
              </div>
            </div>

            {/* Right: View mode (only when unlocked) + creation actions */}
            <div className="flex flex-wrap items-center gap-2">
              {!lockedView && (
                <div className="inline-flex h-9 items-center rounded-xl border border-slate-300 bg-slate-100 p-0.5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => handleOperationalViewModeChange("grid")}
                    aria-pressed={operationalViewMode === "grid"}
                    className={`inline-flex h-full items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition cursor-pointer ${
                      operationalViewMode === "grid"
                        ? "bg-white text-sky-800 shadow-xs font-black border border-slate-200"
                        : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/60"
                    }`}
                    title="Xem dạng Sơ đồ lưới phòng khách sạn"
                  >
                    <VsIcon name="grid_view" className="text-sm" />
                    <span className="whitespace-nowrap">Sơ đồ phòng</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOperationalViewModeChange("tape-chart")}
                    aria-pressed={false}
                    className="inline-flex h-full items-center gap-1.5 rounded-lg border border-transparent px-2.5 text-xs font-bold text-slate-600 transition hover:bg-white/60 hover:text-slate-900 cursor-pointer"
                    title="Xem dạng Kế hoạch phòng trực quan theo trục thời gian"
                  >
                    <VsIcon name="calendar_view_week" className="text-sm" />
                    <span className="whitespace-nowrap">Kế hoạch phòng</span>
                  </button>
                </div>
              )}

              {!isHousekeeping && (
                <Link
                  href={`${baseRoutePrefix ?? "/hotels"}/${encodeURIComponent(hotelId)}/room-plan`}
                  prefetch={true}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 hover:border-slate-400 px-3 text-xs sm:text-sm font-bold text-slate-700 hover:text-emerald-800 whitespace-nowrap shadow-2xs transition cursor-pointer"
                  title="Chuyển sang tab Kế hoạch phòng"
                >
                  <VsIcon name="calendar_view_week" className="text-base text-emerald-700" />
                  <span>Kế hoạch phòng</span>
                </Link>
              )}

              <button
                type="button"
                onClick={() => openBulkReservationModal()}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 active:bg-purple-900 px-3 text-xs sm:text-sm font-bold text-white whitespace-nowrap shadow-xs border border-purple-800/40 transition cursor-pointer"
                title="Đặt trước nhanh theo số lượng loại phòng hoặc chọn phòng theo đoàn"
              >
                <VsIcon name="group_add" className="text-base" />
                <span>Đặt trước nhanh / Đoàn</span>
              </button>

              <button
                type="button"
                onClick={() => openGroupCheckIn()}
                disabled={!canCheckInStay}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-300 text-purple-900 px-3 text-xs sm:text-sm font-bold shadow-xs transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
                title="Quản lý và làm thủ tục nhận phòng theo đoàn"
              >
                <VsIcon name="groups" className="text-base text-purple-700" />
                <span>Nhận phòng đoàn</span>
              </button>
            </div>
          </div>
        ) : null}

        {/* Shared search and room filters */}
          <div
            className={`flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 ${
              !isHousekeeping ? "border-t border-slate-200/80 pt-2" : ""
            }`}
          >
            {/* Left: Search Input + Filter Selects + Reset Button */}
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              {/* Search Input */}
              <div className="relative w-full sm:w-64 md:w-72 lg:w-80 min-w-0">
                <VsIcon
                  name="search"
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-base text-slate-500"
                />
                <input
                  id="rooms-search-query"
                  name="searchQuery"
                  aria-label="Tìm số phòng, tên khách, SĐT, mã VietSage hoặc mã online"
                  value={inputQuery}
                  onChange={(event) => setInputQuery(event.target.value)}
                  className="h-9 w-full rounded-xl border border-slate-300 hover:border-slate-400 bg-white pl-8.5 pr-8 text-sm font-semibold text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/20 shadow-2xs placeholder:text-slate-400 transition"
                  placeholder="Tìm số phòng, tên khách, SĐT, mã VietSage hoặc mã online..."
                />
                {inputQuery ? (
                  <button
                    type="button"
                    onClick={() => setInputQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 rounded-full hover:bg-slate-100 cursor-pointer transition"
                    title="Xóa tìm kiếm"
                  >
                    <VsIcon name="close" className="text-sm" />
                  </button>
                ) : null}
              </div>

              {/* Room Type Select */}
              <select
                id="rooms-type-filter"
                name="typeFilter"
                aria-label="Lọc theo loại phòng"
                value={type}
                onChange={(event) => {
                  setType(event.target.value);
                  setPage(1);
                }}
                className="h-9 shrink-0 rounded-xl border border-slate-300 hover:border-slate-400 bg-white px-2.5 text-xs sm:text-sm font-bold text-slate-800 focus:border-sky-600 focus:ring-2 focus:ring-sky-500/20 shadow-2xs min-w-[140px] cursor-pointer transition"
              >
                <option value="all">Loại phòng: Tất cả</option>
                {types.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>

              {/* Zone Select */}
              <select
                id="rooms-zone-filter"
                name="zoneFilter"
                aria-label="Lọc theo phân khu"
                value={zone}
                onChange={(event) => {
                  setZone(event.target.value);
                  setPage(1);
                }}
                className="h-9 shrink-0 rounded-xl border border-slate-300 hover:border-slate-400 bg-white px-2.5 text-xs sm:text-sm font-bold text-slate-800 focus:border-sky-600 focus:ring-2 focus:ring-sky-500/20 shadow-2xs min-w-[130px] cursor-pointer transition"
              >
                <option value="all">Phân khu: Tất cả</option>
                {zones.map((value) => (
                  <option key={value} value={value}>
                    Khu {value}
                  </option>
                ))}
              </select>

              {/* Reset Filters Button */}
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-rose-300 hover:border-rose-400 bg-rose-50 hover:bg-rose-100 px-3 text-xs font-bold text-rose-800 shadow-2xs transition cursor-pointer whitespace-nowrap"
                  title="Đặt lại toàn bộ bộ lọc"
                >
                  <VsIcon name="restart_alt" className="text-sm shrink-0" />
                  <span>Xóa lọc</span>
                </button>
              ) : null}
            </div>

            {/* Right: Room counter badge & Quick Refresh button */}
            <div className="flex items-center gap-2 shrink-0 self-end lg:self-auto">
              <div className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs whitespace-nowrap">
                <VsIcon
                  name={hasActiveFilters ? "filter_alt" : "meeting_room"}
                  className={`text-sm ${hasActiveFilters ? "text-sky-600" : "text-slate-400"}`}
                />
                <span>
                  {hasActiveFilters ? (
                    <>
                      <strong className="font-black text-sky-900 tabular-nums">
                        {filteredRooms.length}
                      </strong>
                      /{totalItems} phòng
                    </>
                  ) : (
                    <>
                      <strong className="font-black text-slate-950 tabular-nums">
                        {totalItems}
                      </strong>{" "}
                      phòng
                    </>
                  )}
                </span>
              </div>

              <button
                type="button"
                onClick={async () => {
                  await invalidateHotelRealtimeQueries(queryClient, hotelId);
                  await refetch();
                }}
                disabled={isFetching}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:text-slate-950 shadow-2xs transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                title="Cập nhật trạng thái phòng tức thời"
              >
                <VsIcon
                  name="refresh"
                  className={`text-base ${isFetching ? "animate-spin text-sky-600" : "text-slate-500"}`}
                />
                <span className="hidden sm:inline">Làm mới</span>
              </button>
            </div>
          </div>
      </section>

      {!isHousekeeping && priorityControlItems.length > 0 ? (
        <PriorityRoomsControlSection
          items={priorityControlItems}
          targetDateLabel={(() => {
            const dateStr = activeMovementsTargetYmd || todayYmd || "";
            const parts = dateStr.split("-");
            return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
          })()}
          isFutureDate={isFutureDate}
          canCheckInStay={canCheckInStay}
          canManageRooms={canManageRooms}
          canManageReservations={effectiveCanCancelReservation}
          externalFocus={priorityFocus}
          fallbackSearchHref={(q) =>
            `${baseRoutePrefix ?? "/hotels"}/${encodeURIComponent(hotelId)}/front-desk?tab=arrivals&range=upcoming&q=${encodeURIComponent(q)}`
          }
          onInspectItem={handleInspectPriorityItem}
          onPrimaryAction={handlePrimaryPriorityAction}
          onCancelReservation={handleCancelPriorityReservation}
        />
      ) : null}
        </>
      ) : null}

      {/* Operational Body: Tape Chart View vs Room Grid/Tasklist View */}
      {operationalViewMode === "tape-chart" ? (
        <TapeChartView
          hotelId={hotelId}
          roomsHref={`${baseRoutePrefix ?? "/hotels"}/${encodeURIComponent(hotelId)}/rooms`}
          onFilteredRoomCountChange={setTapeRoomCount}
          deferUrlSync={!roomViewHydrated}
          rooms={rooms}
          arrivalsList={arrivalsList}
          businessDate={businessDate}
          onBusinessDateChange={handleBusinessDateChange}
          initialStartDate={initialStartDate}
          initialViewMode={initialViewMode}
          searchQuery={inputQuery}
          onSearchQueryChange={setInputQuery}
          canCheckInStay={canCheckInStay}
          canManageRooms={canManageRooms}
          canCancelReservation={effectiveCanCancelReservation}
          onRefresh={async () => {
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
            await refetch();
            void loadArrivals("week");
          }}
          onOpenGroupCheckIn={(groupCode) => {
            openGroupCheckIn(groupCode);
          }}
          readOnly={false}
          roleScope="staff"
          onSelectRoom={(room) => {
            const fullRoom =
              rooms.find((r) => r.id === room.id) ??
              (room as unknown as HotelRoomSummary);
            setSelectedRoom(fullRoom);
          }}
          onToggleRoomBlocked={async (room) => {
            const fullRoom =
              rooms.find((r) => r.id === room.id) ??
              (room as unknown as HotelRoomSummary);
            await toggleRoomBlocked(fullRoom);
          }}
          onBlockDraft={
            canManageRooms
              ? async (selectedRooms, startDay, endDay) => {
                  const resolvedRooms = selectedRooms.map(
                    (item) =>
                      rooms.find((r) => r.id === item.id) ??
                      (item as unknown as HotelRoomSummary),
                  );
                  await handleCreateScheduledRoomBlock(resolvedRooms, {
                    startDate: startDay,
                    endDate: endDay,
                  });
                }
              : undefined
          }
          onProcessingRoomClick={async (room) => {
            const fullRoom =
              rooms.find((r) => r.id === room.id) ??
              (room as unknown as HotelRoomSummary);
            await handleProcessingRoomClick(fullRoom);
          }}
          onOpenCheckIn={(room) => {
            const fullRoom =
              rooms.find((r) => r.id === room.id) ??
              (room as unknown as HotelRoomSummary);
            openUnifiedCheckInModal({ room: fullRoom });
          }}
          onCheckInReservation={(block, options) => {
            if (block.groupCode && !options?.forceSingleRoom) {
              openGroupCheckIn(block.groupCode);
              return;
            }
            const room = rooms.find((r) => r.id === block.roomId);
            if (!room) {
              void showWarningAlert(
                "Không tìm thấy phòng",
                "Phòng được gán không tồn tại trong danh sách phòng.",
              );
              return;
            }
            const matchingArrival = arrivalsList?.find(
              (a) => a.id === block.reservationId || a.reservationCode === block.reservationCode,
            );
            if (matchingArrival) {
              handleCheckInArrival(matchingArrival, options);
            } else {
              handleCheckInReservationGeneric(
                room,
                {
                  reservationId: block.reservationId || block.id.replace(/^res-/, ""),
                  guestDisplayName: block.guestName,
                  guestPhone: block.phone,
                  plannedCheckOutAt: `${block.endDate}T12:00:00+07:00`,
                  reservationCode: block.reservationCode || undefined,
                  groupCode: block.groupCode,
                  arrival: null,
                },
                options,
              );
            }
          }}
          onOpenQuickReservation={(room, initialDate, initialEndDate) => {
            if (room) {
              setReservationRoomId(room.id);
              setInitialReservationRoomId(room.id);
              const roomPrice =
                room && "price" in room && typeof (room as unknown as { price?: number }).price === "number" && ((room as unknown as { price?: number }).price ?? 0) > 0
                  ? String((room as unknown as { price?: number }).price)
                  : "";
              setReservationNightlyRate(roomPrice);
            }
            if (initialDate) {
              setReservationCheckIn(`${initialDate}T14:00`);
              if (initialEndDate) {
                setReservationCheckOut(`${initialEndDate}T12:00`);
              } else {
                setReservationCheckOut(`${addDaysYmd(initialDate, 1)}T12:00`);
              }
            }
            setIsReservationOpen(true);
          }}
          onOpenBulkReservation={(selectedRooms, checkInDate, checkOutDate) => {
            setBulkMode("manual");
            setBulkSelectedRoomIds(new Set(selectedRooms.map((r) => r.id)));
            setBulkCheckInDate(checkInDate);
            setBulkCheckOutDate(checkOutDate);
            setBulkLeadName("");
            setBulkRoomCustomPrices({});
            setBulkUniformPrice("");
            setIsBulkModalOpen(true);
          }}
          onCheckOutStay={async (stayId, roomNum) => {
            if (!canViewBilling || (!canCheckoutBilling && !canCheckOutStay)) {
              await showWarningAlert(
                "Không đủ quyền quyết toán",
                "Bạn chưa có quyền xem hoặc quyết toán hóa đơn trả phòng.",
              );
              return;
            }
            const cleanRoomNum = roomNum?.trim() || "";
            let targetRoom =
              rooms.find(
                (r) =>
                  r.activeStay?.id === stayId ||
                  (cleanRoomNum && getRoomNumber(r) === cleanRoomNum),
              ) ?? null;
            if (!targetRoom) {
              try {
                const fetchedPage = cleanRoomNum
                  ? await staffRoomsRepository.list(hotelId, {
                      q: cleanRoomNum,
                      limit: 100,
                    })
                  : await staffRoomsRepository.listAll(hotelId);
                targetRoom =
                  fetchedPage.items?.find(
                    (r) =>
                      r.activeStay?.id === stayId ||
                      (cleanRoomNum && getRoomNumber(r) === cleanRoomNum),
                  ) ?? null;
                if (!targetRoom && cleanRoomNum) {
                  const allPage = await staffRoomsRepository.listAll(hotelId);
                  targetRoom =
                    allPage.items?.find(
                      (r) =>
                        r.activeStay?.id === stayId ||
                        getRoomNumber(r) === cleanRoomNum,
                    ) ?? null;
                }
              } catch {
                targetRoom = null;
              }
            }
            if (!targetRoom) {
              await showWarningAlert(
                "Chưa xác định được phòng",
                "Không tìm thấy dữ liệu phòng hiện tại để quyết toán trả phòng.",
              );
              return;
            }
            const checkoutStay: NonNullable<HotelRoomSummary["activeStay"]> =
              targetRoom.activeStay && targetRoom.activeStay.id === stayId
                ? targetRoom.activeStay
                : {
                    id: stayId,
                    guestDisplayName: targetRoom.activeStay?.guestDisplayName ?? null,
                    plannedCheckOutAt: targetRoom.activeStay?.plannedCheckOutAt ?? null,
                  };
            setTapeCheckoutTarget({ room: targetRoom, stay: checkoutStay });
          }}
        />
      ) : (
        <section className="relative min-h-[400px] flex flex-col justify-between">
        <div className="relative flex-1">
          {isFetching && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/50 backdrop-blur-[1px] rounded-xl transition-all">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-[var(--primary)] border-t-transparent" />
            </div>
          )}

          {/* Floor Navigation & Horizontal Layout Toolbar */}
          {roomsByFloor.length > 0 && (
            <div className={`${isCompactRoomGrid ? "mb-2" : "mb-3"} flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white/90 px-3 py-1.5 shadow-2xs backdrop-blur-xs`}>
              {/* Left: Quick Floor Jump Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="flex items-center gap-1 text-xs font-black text-slate-700 mr-0.5 whitespace-nowrap">
                  <VsIcon name="apartment" className="text-sm text-sky-600" />
                  <span>Tầng:</span>
                </span>

                <button
                  type="button"
                  onClick={() => {
                    if (floor !== "all") {
                      setFloor("all");
                    }
                    setSelectedFloorTab("all");
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    activeFloorTab === "all"
                      ? "bg-primary text-on-primary shadow-xs"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                  title="Hiển thị tất cả các tầng"
                >
                  <span>Tất cả</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-xs font-black tabular-nums ${
                      activeFloorTab === "all"
                        ? "bg-white/20 text-white"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {filteredRooms.length}
                  </span>
                </button>

                {roomsByFloor.map(([floorTitle, floorRooms]) => {
                  const isActive = activeFloorTab === floorTitle;
                  return (
                    <button
                      key={floorTitle}
                      type="button"
                      onClick={() => {
                        if (floor !== "all") {
                          setFloor("all");
                        }
                        setSelectedFloorTab(isActive ? "all" : floorTitle);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-all cursor-pointer whitespace-nowrap shadow-2xs ${
                        isActive
                          ? "bg-sky-700 text-white border border-sky-700 shadow-xs"
                          : "bg-sky-50 text-sky-800 hover:bg-sky-100 border border-sky-200/80"
                      }`}
                      title={
                        isActive
                          ? `Đang xem: ${floorTitle} (Nhấn để xem tất cả)`
                          : `Chỉ hiển thị ${floorTitle}`
                      }
                    >
                      <span>{floorTitle}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-xs font-black tabular-nums ${
                          isActive
                            ? "bg-white/25 text-white"
                            : "bg-white text-sky-900 border border-sky-200"
                        }`}
                      >
                        {floorRooms.length}
                      </span>
                    </button>
                  );
                })}
              </div>

            </div>
          )}

          {isHousekeeping && housekeepingViewMode === "tasklist" ? (
            <div className="space-y-6">
              {displayedRoomsByFloor.map(([floorTitle, floorRooms]) => {
                const processingCount = floorRooms.filter(
                  (r) => getEffectiveRoomStatus(r, false) === "processing",
                ).length;
                const isExpanded = expandedFloors.has(floorTitle);
                const isCollapsed = !isExpanded;

                return (
                  <div
                    key={floorTitle}
                    id={`floor-group-${encodeURIComponent(floorTitle)}`}
                    className="space-y-3 scroll-mt-36"
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => toggleFloorCollapse(floorTitle)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggleFloorCollapse(floorTitle);
                        }
                      }}
                      className="group flex items-center justify-between border-b border-slate-200 pb-2 cursor-pointer select-none"
                    >
                      <div className="flex items-center gap-2">
                        <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800">
                          <VsIcon
                            name={isCollapsed ? "expand_more" : "expand_less"}
                            className="text-base"
                          />
                        </span>
                        <h3 className="font-extrabold text-base text-slate-900 text-balance">
                          {floorTitle}
                        </h3>
                        <span className="text-xs text-slate-500 font-semibold whitespace-nowrap">
                          ({floorRooms.length} phòng)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {processingCount > 0 ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 px-3 py-0.5 text-xs font-black whitespace-nowrap">
                            <VsIcon
                              name="cleaning_services"
                              className="text-xs"
                            />
                            <span>{processingCount} phòng cần dọn</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-800 text-xs font-bold whitespace-nowrap">
                            <VsIcon name="check" className="text-sm" />
                            <span>Đã dọn xong</span>
                          </span>
                        )}
                        <span className="flex size-7 items-center justify-center rounded-lg bg-slate-100 group-hover:bg-slate-200 transition">
                          <VsIcon
                            name={isCollapsed ? "expand_more" : "expand_less"}
                            className="text-base text-slate-600"
                          />
                        </span>
                      </div>
                    </div>

                    {!isCollapsed ? (
                      <div className="space-y-2.5">
                        {floorRooms.map((room) =>
                          renderHousekeepingTaskCard(room),
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : isCompactRoomGrid ? (
            <div aria-label="Lưới phòng gọn" className="space-y-3">
              {displayedRoomsByFloor.map(([floorTitle, floorRooms]) =>
                renderCompactFloorGroup(floorTitle, floorRooms),
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {displayedRoomsByFloor.map(([floorTitle, floorRooms]) => {
                const availableCount = floorRooms.filter(
                  (r) =>
                    getEffectiveRoomStatus(r, isFutureDate) === "available" &&
                    !unassignedHoldByRoomId.has(r.id),
                ).length;
                const unassignedHoldFloorCount = floorRooms.filter(
                  (r) =>
                    getEffectiveRoomStatus(r, isFutureDate) === "available" &&
                    unassignedHoldByRoomId.has(r.id),
                ).length;
                const occupiedCount = floorRooms.filter(
                  (r) => getEffectiveRoomStatus(r, isFutureDate) === "occupied",
                ).length;
                const reservedCount = floorRooms.filter(
                  (r) => getEffectiveRoomStatus(r, isFutureDate) === "reserved",
                ).length;
                const processingCount = floorRooms.filter(
                  (r) => getEffectiveRoomStatus(r, isFutureDate) === "processing",
                ).length;
                const overdueCount = floorRooms.filter(
                  (r) => getEffectiveRoomStatus(r, isFutureDate) === "overdue",
                ).length;
                const maintenanceCount = floorRooms.filter((r) => {
                  const s = getEffectiveRoomStatus(r, isFutureDate);
                  return s === "maintenance" || s === "blocked";
                }).length;

                return (
                  <div
                    key={floorTitle}
                    id={`floor-group-${encodeURIComponent(floorTitle)}`}
                    className="scroll-mt-36 rounded-2xl border border-slate-200/90 bg-white/80 p-2.5 sm:p-3 shadow-2xs backdrop-blur-xs"
                  >
                    {/* Floor Header Bar (1 Hàng 1 Tầng - Bỏ accordion/dropdown) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      {/* Left: Floor Badge & Title & Status Breakdown Pills */}
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        <div className="flex items-center gap-2">
                          <span className="flex size-7 items-center justify-center rounded-lg bg-sky-100 text-sky-800 font-black text-xs">
                            <VsIcon name="apartment" className="text-sm" />
                          </span>
                          <h3 className="font-black text-sm sm:text-base text-slate-900 tracking-tight text-balance">
                            {floorTitle}
                          </h3>
                          <span className="text-xs text-slate-500 font-bold whitespace-nowrap">
                            ({floorRooms.length} phòng)
                          </span>
                        </div>

                        {/* Status Breakdown Pills */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {availableCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/80 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                              <span className="size-1.5 rounded-full bg-emerald-500" />
                              {availableCount} sẵn sàng
                            </span>
                          )}
                          {unassignedHoldFloorCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200/80 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                              <span className="size-1.5 rounded-full bg-indigo-500" />
                              {unassignedHoldFloorCount} chiếm phòng
                            </span>
                          )}
                          {occupiedCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200/80 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                              <span className="size-1.5 rounded-full bg-blue-500" />
                              {occupiedCount} đang ở
                            </span>
                          )}
                          {reservedCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 text-purple-800 border border-purple-200/80 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                              <span className="size-1.5 rounded-full bg-purple-500" />
                              {reservedCount} đặt trước
                            </span>
                          )}
                          {processingCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 text-amber-900 border border-amber-200/80 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                              <span className="size-1.5 rounded-full bg-amber-500" />
                              {processingCount} chờ dọn
                            </span>
                          )}
                          {overdueCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 text-rose-900 border border-rose-200/80 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                              <span className="size-1.5 rounded-full bg-rose-500 animate-pulse" />
                              {overdueCount} quá hạn
                            </span>
                          )}
                          {maintenanceCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap">
                              <span className="size-1.5 rounded-full bg-slate-400" />
                              {maintenanceCount} đã khóa
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Right: Scroll Navigation Controls */}
                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          onClick={() => scrollFloorRow(floorTitle, -300)}
                          className="flex size-7 sm:size-8 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 shadow-2xs transition active:scale-95 cursor-pointer"
                          title="Cuộn sang trái"
                        >
                          <VsIcon
                            name="chevron_left"
                            className="text-base sm:text-lg"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollFloorRow(floorTitle, 300)}
                          className="flex size-7 sm:size-8 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 shadow-2xs transition active:scale-95 cursor-pointer"
                          title="Cuộn sang phải"
                        >
                          <VsIcon
                            name="chevron_right"
                            className="text-base sm:text-lg"
                          />
                        </button>
                      </div>
                    </div>

                    {/* Room Single Row (1 hàng 1 tầng - cuộn ngang) */}
                    <div
                      ref={(el) => {
                        if (el) floorScrollRefMap.current.set(floorTitle, el);
                        else floorScrollRefMap.current.delete(floorTitle);
                      }}
                      className="mt-2.5 flex gap-3 overflow-x-auto overflow-y-hidden pb-2 pt-0.5 scroll-smooth snap-x"
                    >
                      {floorRooms.map((room) => (
                        <div
                          key={room.id}
                          className="flex w-[276px] sm:w-[312px] shrink-0 snap-start"
                        >
                          {renderRoomCard(room)}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredRooms.length === 0 && !isFetching ? (
            isUnassigned ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
                <VsIcon
                  name="warning"
                  className="text-3xl text-amber-600 mb-2 inline-block"
                />
                <h3 className="font-bold text-base text-amber-950">
                  Chưa gán phòng — tài khoản chưa thể thao tác vận hành
                </h3>
                <p className="mt-1 text-xs text-amber-800 max-w-md mx-auto">
                  Khách sạn này áp dụng mô hình phân quyền độc quyền phòng. Vui
                  lòng liên hệ Chủ khách sạn để được gán phòng phụ
                  trách.
                </p>
              </div>
            ) : isHousekeeping &&
              status === "processing" &&
              !inputQuery &&
              floor === "all" &&
              type === "all" ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-8 text-center shadow-2xs mt-4">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 shadow-xs mb-3">
                  <VsIcon
                    name="task_alt"
                    className="text-3xl text-emerald-700"
                  />
                </div>
                <p className="font-extrabold text-lg text-emerald-950">
                  Toàn bộ buồng phòng đã được dọn sạch sẽ!
                </p>
                <p className="mt-1.5 text-xs sm:text-sm text-emerald-800 max-w-md mx-auto">
                  Hiện tại không có phòng nào đang chờ dọn dẹp trong ca trực.
                  Tất cả các phòng đã sẵn sàng hoặc đang có khách lưu trú.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStatus("all");
                      setPage(1);
                    }}
                    className="inline-flex h-9.5 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 text-xs font-bold shadow-xs transition cursor-pointer"
                  >
                    <VsIcon name="grid_view" className="text-sm" />
                    <span>Xem tất cả các phòng</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void refetch()}
                    className="inline-flex h-9.5 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 px-4 text-xs font-bold shadow-2xs transition cursor-pointer"
                  >
                    <VsIcon name="refresh" className="text-sm" />
                    <span>Kiểm tra lại</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-2xs mt-4">
                <VsIcon
                  name="search_off"
                  className="text-3xl text-slate-400 mb-2 inline-block"
                />
                <p className="font-bold text-base text-slate-800">
                  Không tìm thấy phòng phù hợp
                </p>
                <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                  Không có phòng nào khớp với từ khóa tìm kiếm hoặc các tiêu chí
                  bộ lọc đã chọn. Vui lòng thử đổi tên khách, số phòng hoặc đặt
                  lại bộ lọc.
                </p>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-3.5 inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3.5 text-xs font-bold text-slate-700 transition cursor-pointer"
                  >
                    <VsIcon name="restart_alt" className="text-sm" />
                    <span>Đặt lại bộ lọc</span>
                  </button>
                ) : null}
              </div>
            )
          ) : null}
        </div>

        {/* Pagination & Display Controls */}
        {totalPages > 1 && (
          <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl border border-slate-300 bg-white p-3.5 sm:px-5 shadow-2xs">
            <div className="flex flex-wrap items-center gap-3 text-sm text-slate-700">
              <div className="flex items-center gap-1.5 font-bold">
                <span>Hiển thị</span>
                <strong className="text-slate-950 font-black">
                  {totalItems === 0
                    ? 0
                    : `${(page - 1) * pageSize + 1} - ${Math.min(page * pageSize, totalItems)}`}
                </strong>
                <span>trên</span>
                <strong className="text-slate-950 font-black">
                  {totalItems}
                </strong>
                <span>phòng</span>
              </div>

              <div className="flex items-center gap-1.5 pl-3 border-l border-slate-300">
                <label
                  htmlFor="room-page-size"
                  className="text-xs font-semibold text-slate-600"
                >
                  Mỗi trang:
                </label>
                <select
                  id="room-page-size"
                  value={pageSize}
                  onChange={(e) => {
                    const newSize = Number(e.target.value);
                    setPageSize(newSize);
                    setPage(1);
                  }}
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800 focus:border-blue-900 outline-none cursor-pointer"
                >
                  <option value={100}>100 phòng (Xem tất cả)</option>
                  <option value={50}>50 phòng</option>
                  <option value={30}>30 phòng</option>
                  <option value={25}>25 phòng</option>
                  <option value={15}>15 phòng</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-center sm:justify-end gap-2">
              {renderPaginationButtons(
                page,
                Math.max(1, totalPages),
                (newPage) => {
                  setPage(newPage);
                  window.scrollTo({ top: 380, behavior: "smooth" });
                },
              )}
            </div>
          </div>
        )}
      </section>
      )}

      {/* Guest QR Preview Portal */}
      {roomQrPreview && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/45 p-4 sm:p-6"
              role="dialog"
              aria-modal="true"
              aria-labelledby="staff-room-qr-title"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  setRoomQrPreview(null);
                }
              }}
            >
              <div className="my-auto w-full max-w-md rounded-2xl bg-white p-5 text-center shadow-2xl sm:p-6">
                <div className="flex items-start justify-between gap-4 text-left">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--secondary)]">
                      GuestOS đang hoạt động
                    </p>
                    <h2
                      id="staff-room-qr-title"
                      className="vs-display mt-1 text-2xl font-semibold text-[var(--primary)]"
                    >
                      QR phòng {getRoomNumber(roomQrPreview.room)}
                    </h2>
                    <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
                      {isFutureDate
                        ? "Mã QR GuestOS của phòng"
                        : (roomQrPreview.room.activeStay?.guestDisplayName ??
                          "Khách đang lưu trú")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRoomQrPreview(null)}
                    aria-label="Đóng mã QR phòng"
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--primary)] transition hover:bg-[var(--surface-container-low)] min-h-[44px]"
                  >
                    <VsIcon name="close" />
                  </button>
                </div>

                {roomQrPreview.guestUrl ? (
                  <>
                    <p className="mt-3 text-center text-sm font-black uppercase tracking-[0.16em] text-[var(--primary)]">
                      Phòng {getRoomNumber(roomQrPreview.room)}
                    </p>
                    <div className="mx-auto mt-0 flex aspect-square w-full max-w-72 items-center justify-center rounded-2xl border border-[var(--outline-variant)] bg-white p-4">
                      <BrandedRoomQr
                        value={roomQrPreview.guestUrl}
                        size={256}
                        className="h-full w-full"
                        title={`QR GuestOS phòng ${getRoomNumber(roomQrPreview.room)}`}
                      />
                    </div>
                    <p className="mt-4 break-all rounded-xl bg-[var(--surface-container-low)] px-4 py-3 text-xs font-semibold text-[var(--primary)]">
                      {roomQrPreview.guestUrl}
                    </p>
                    <p className="mt-3 text-sm text-[var(--on-surface-variant)]">
                      Khách quét mã này để mở GuestOS của phòng đang lưu trú.
                    </p>
                  </>
                ) : (
                  <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-5 py-6 text-sm text-amber-950">
                    <p className="font-bold">Phòng chưa có QR GuestOS.</p>
                    <p className="mt-1">
                      Vui lòng nhờ quản lý kích hoạt QR trước khi đưa cho khách.
                    </p>
                  </div>
                )}

                {!isFutureDate && roomQrPreview.room.activeStay ? (
                  <StayOccupantsViewer stay={roomQrPreview.room.activeStay} />
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Arrivals Modal Portal */}
      {isArrivalsOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/50 p-4 sm:p-6"
              role="dialog"
              aria-modal="true"
              aria-labelledby="arrivals-modal-title"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setIsArrivalsOpen(false);
              }}
            >
              <div className="my-auto w-full max-w-4xl lg:max-w-5xl rounded-3xl bg-white p-6 shadow-2xl sm:p-7 text-left">
                <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 pb-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-sky-700">
                      Lịch đón khách đặt trước
                    </p>
                    <h2
                      id="arrivals-modal-title"
                      className="vs-display mt-1 text-2xl font-bold text-slate-900"
                    >
                      Danh sách khách đặt trước
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsArrivalsOpen(false)}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                    aria-label="Đóng hộp thoại"
                  >
                    <VsIcon name="close" className="text-xl" />
                  </button>
                </div>

                {/* Date Range Tabs */}
                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setArrivalsRange("today");
                      setArrivalsPage(1);
                      void loadArrivals("today");
                    }}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition min-h-[40px] cursor-pointer ${
                      arrivalsRange === "today"
                        ? "bg-sky-700 text-white shadow-2xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                    }`}
                  >
                    Hôm nay
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setArrivalsRange("tomorrow");
                      setArrivalsPage(1);
                      void loadArrivals("tomorrow");
                    }}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition min-h-[40px] cursor-pointer ${
                      arrivalsRange === "tomorrow"
                        ? "bg-sky-700 text-white shadow-2xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                    }`}
                  >
                    Ngày mai
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setArrivalsRange("week");
                      setArrivalsPage(1);
                      void loadArrivals("week");
                    }}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition min-h-[40px] cursor-pointer ${
                      arrivalsRange === "week"
                        ? "bg-sky-700 text-white shadow-2xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                    }`}
                  >
                    7 ngày tới
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setArrivalsRange("upcoming");
                      setArrivalsPage(1);
                      void loadArrivals("upcoming");
                    }}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition min-h-[40px] cursor-pointer whitespace-nowrap ${
                      arrivalsRange === "upcoming"
                        ? "bg-sky-700 text-white shadow-2xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                    }`}
                  >
                    Tất cả sắp tới
                  </button>
                </div>

                {/* Table */}
                <div className="mt-5 max-h-[60vh] overflow-y-auto overflow-x-auto rounded-2xl border border-slate-200 shadow-2xs">
                  {arrivalsLoading ? (
                    <div className="flex items-center justify-center py-12">
                      <div className="h-8 w-8 animate-spin rounded-full border-4 border-sky-700 border-t-transparent" />
                    </div>
                  ) : scopedArrivalsQuery.isError ? (
                    <div className="p-6 text-center text-sm text-rose-700" role="alert">
                      Không tải được danh sách đặt phòng.
                      <button type="button" className="ml-2 min-h-11 rounded font-semibold underline" onClick={() => void scopedArrivalsQuery.refetch()}>Thử lại</button>
                    </div>
                  ) : modalArrivals.length === 0 ? (
                    <div className="p-10 text-center text-sm text-slate-500 bg-slate-50/50">
                      Không có khách đặt trước trong khoảng thời gian đã chọn.
                    </div>
                  ) : (
                    <table className="w-full min-w-[640px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                          <th scope="col" className="px-4 py-2.5">
                            Khách hàng
                          </th>
                          <th scope="col" className="px-4 py-2.5">
                            Phòng
                          </th>
                          <th
                            scope="col"
                            className="px-4 py-2.5 whitespace-nowrap"
                          >
                            Dự kiến nhận
                          </th>
                          <th
                            scope="col"
                            className="px-4 py-2.5 text-right whitespace-nowrap"
                          >
                            Thao tác
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {modalArrivals.map((arrival) => {
                          const isToday =
                            toVietnamYmd(arrival.plannedCheckInAt) === todayYmd;
                          return (
                            <tr
                              key={arrival.id}
                              tabIndex={0}
                              onClick={(e) => {
                                const target = e.target as HTMLElement | null;
                                if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                                  return;
                                }
                                setSelectedArrivalForDetail(arrival);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  const target = e.target as HTMLElement | null;
                                  if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                                    return;
                                  }
                                  e.preventDefault();
                                  setSelectedArrivalForDetail(arrival);
                                }
                              }}
                              className="cursor-pointer transition-colors hover:bg-blue-50/70 focus-visible:outline-2 focus-visible:outline-blue-700"
                            >
                              {/* Khách hàng */}
                              <td className="px-4 py-3 align-middle">
                                <button
                                  type="button"
                                  onClick={() => setSelectedArrivalForDetail(arrival)}
                                  className="min-h-11 rounded text-left text-sm font-semibold text-primary hover:underline focus-visible:outline-2"
                                >
                                  {arrival.guestDisplayName}
                                </button>
                              </td>

                              {/* Phòng */}
                              <td className="px-4 py-3 align-middle whitespace-nowrap">
                                {arrival.room?.roomNumber ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 text-xs font-bold">
                                    <VsIcon
                                      name="meeting_room"
                                      className="h-3 w-3 text-emerald-600"
                                    />
                                    Phòng {arrival.room.roomNumber}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 text-xs font-bold">
                                    <VsIcon
                                      name="warning"
                                      className="h-3 w-3 text-amber-600"
                                    />
                                    Chưa gán phòng
                                  </span>
                                )}
                              </td>

                              {/* Dự kiến nhận */}
                              <td className="px-4 py-3 align-middle whitespace-nowrap text-xs font-medium text-slate-700">
                                {formatDateTime(arrival.plannedCheckInAt)}
                              </td>

                              {/* Thao tác */}
                              <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                                <div
                                  className="inline-flex items-center justify-end gap-2"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {canManageReservations ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleAssignRoom(arrival)
                                      }
                                      className={`inline-flex h-8 items-center justify-center rounded-lg px-2.5 text-xs font-bold transition shadow-2xs cursor-pointer ${
                                        arrival.roomId
                                          ? "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                                          : "bg-amber-600 hover:bg-amber-700 text-white"
                                      }`}
                                    >
                                      {arrival.roomId
                                        ? "Đổi phòng"
                                        : "Gán phòng"}
                                    </button>
                                  ) : null}

                                  {/* Strictly no early check-in for tomorrow or later: only today with assigned room gets Check-in button */}
                                  {isToday &&
                                  canCheckInStay &&
                                  arrival.roomId ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCheckInArrival(arrival)
                                      }
                                      className="inline-flex h-8 items-center justify-center rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 text-xs font-bold text-white transition shadow-2xs cursor-pointer"
                                    >
                                      Nhận phòng
                                    </button>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
                {arrivalsPageCount > 1 ? (
                  <nav aria-label="Phân trang khách đặt trước" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <button type="button" className="min-h-11 rounded-lg border border-slate-200 px-3 disabled:opacity-50" disabled={arrivalsLoading || arrivalsPage <= 1} onClick={() => setArrivalsPage(arrivalsPage - 1)}>Trang trước</button>
                    <span>Trang {arrivalsPage}/{arrivalsPageCount} · {scopedArrivalsQuery.data?.total ?? 0} đặt phòng</span>
                    <button type="button" className="min-h-11 rounded-lg border border-slate-200 px-3 disabled:opacity-50" disabled={arrivalsLoading || arrivalsPage >= arrivalsPageCount} onClick={() => setArrivalsPage(arrivalsPage + 1)}>Trang sau</button>
                  </nav>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Future Reservation Modal Portal */}
      {isReservationOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/50 p-4 sm:p-6"
              role="dialog"
              aria-modal="true"
              aria-labelledby="future-reservation-title"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget && !reservationSubmitting) {
                  setIsReservationOpen(false);
                }
              }}
            >
              <div className="my-auto w-full max-w-4xl lg:max-w-5xl rounded-3xl bg-white p-6 sm:p-7 shadow-2xl text-left max-h-[92vh] flex flex-col">
                <div className="flex items-start justify-between gap-4 border-b border-[var(--outline-variant)] pb-4 shrink-0">
                  <div>
                    <p className="text-xs sm:text-sm font-bold uppercase tracking-[0.16em] text-emerald-700">
                      {selectedReservationRoom?.type
                        ? `Đặt phòng trước · Hạng ${selectedReservationRoom.type}`
                        : "Đặt phòng trước"}
                    </p>
                    <h2
                      id="future-reservation-title"
                      className="vs-display mt-1 text-2xl sm:text-3xl font-bold text-[var(--primary)] text-balance"
                    >
                      {selectedReservationRoom
                        ? `Tạo lịch đặt trước phòng ${getRoomNumber(selectedReservationRoom)}`
                        : "Tạo lịch đặt phòng mới"}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!reservationSubmitting) setIsReservationOpen(false);
                    }}
                    disabled={reservationSubmitting}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 min-h-[44px] transition cursor-pointer"
                  >
                    <VsIcon name="close" />
                  </button>
                </div>

                <form
                  onSubmit={submitFutureReservation}
                  className="mt-4 flex-1 overflow-y-auto space-y-4 pr-1 min-h-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-purple-50 px-3.5 py-2.5 border border-purple-200/80">
                    <span className="text-xs font-semibold text-purple-900 text-pretty">
                      Cần đặt nhiều phòng hoặc theo đoàn cùng lúc?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsReservationOpen(false);
                        openBulkReservationModal();
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-purple-700 hover:text-purple-900 underline cursor-pointer whitespace-nowrap"
                    >
                      <span>Mở Đặt trước nhanh / Đoàn</span>
                      <VsIcon name="arrow_forward" className="text-xs" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Họ và tên khách lưu trú{" "}
                        <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={reservationGuestName}
                        onChange={(e) => setReservationGuestName(e.target.value)}
                        placeholder="Ví dụ: Nguyễn Văn An"
                        className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 outline-none transition"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Số điện thoại
                      </label>
                      <input
                        type="tel"
                        value={reservationGuestPhone}
                        onChange={(e) =>
                          setReservationGuestPhone(e.target.value)
                        }
                        placeholder="Ví dụ: 0912 345 678"
                        className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 outline-none transition"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="reservation-external-code" className="block text-sm font-semibold text-slate-800">
                          Mã online
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const selectedName = resolvePartnerDisplayName(
                              reservationSourceCategory,
                              reservationSourcePartnerId,
                              reservationIsAddingNewPartner,
                              reservationCustomPartnerName,
                            );
                            setReservationExternalBookingCode(
                              generateManualOnlineBookingCode(selectedName, reservationSourceCategory),
                            );
                          }}
                          className="text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:underline whitespace-nowrap cursor-pointer"
                        >
                          Tạo mã
                        </button>
                      </div>
                      <input
                        id="reservation-external-code"
                        type="text"
                        maxLength={120}
                        value={reservationExternalBookingCode}
                        onChange={(e) => setReservationExternalBookingCode(e.target.value)}
                        placeholder={`Ví dụ: ${resolveOnlineCodePrefix(
                          resolvePartnerDisplayName(
                            reservationSourceCategory,
                            reservationSourcePartnerId,
                            reservationIsAddingNewPartner,
                            reservationCustomPartnerName,
                          ),
                          reservationSourceCategory,
                        )}-778899`}
                        className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 outline-none transition"
                      />
                    </div>
                  </div>

                  {selectedReservationRoom ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label className="block text-sm font-bold text-slate-800">
                          Giá phòng mỗi đêm (₫)
                        </label>
                        <div className="flex items-center gap-3">
                          {initialReservationRoom &&
                          selectedReservationRoom.id !==
                            initialReservationRoom.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                setReservationRoomId(
                                  initialReservationRoom.id,
                                );
                                if (initialReservationRoom.price) {
                                  setReservationNightlyRate(
                                    String(initialReservationRoom.price),
                                  );
                                }
                              }}
                              className="text-xs font-semibold text-amber-700 hover:text-amber-800 hover:underline cursor-pointer flex items-center gap-1"
                              title={`Khôi phục lại phòng ${getRoomNumber(initialReservationRoom)}`}
                            >
                              <VsIcon name="undo" className="text-sm" />
                              <span>
                                Về phòng{" "}
                                {getRoomNumber(initialReservationRoom)}
                              </span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setReservationRoomId("")}
                            className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                          >
                            Đổi phòng
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                        {/* Cột trái: Ô nhập giá + Giá niêm yết + Nút Reset về giá gốc */}
                        <div className="md:col-span-5 space-y-2">
                          <div className="relative">
                            <input
                              ref={reservationPriceInputRef}
                              type="text"
                              inputMode="numeric"
                              value={formatPriceInput(reservationNightlyRate)}
                              onChange={handleReservationNightlyRateChange}
                              onKeyDown={handleReservationPriceKeyDown}
                              placeholder="Ví dụ: 900.000"
                              className="w-full h-11 rounded-xl border border-slate-300 bg-white pl-3.5 pr-16 text-base font-bold text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20 outline-none transition"
                            />
                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5">
                              <span className="text-xs font-bold text-slate-400">
                                ₫ / đêm
                              </span>
                            </div>
                          </div>

                          {/* Giá niêm yết + Nút Reset về giá gốc */}
                          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                            <span className="text-slate-600">
                              Giá niêm yết:{" "}
                              <strong className="font-bold text-slate-900">
                                {new Intl.NumberFormat("vi-VN").format(reservationBaseRate)} ₫
                              </strong>
                            </span>
                            {reservationHasPriceDiff ? (
                              <button
                                type="button"
                                onClick={handleResetReservationBaseRate}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold rounded-lg border bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 transition cursor-pointer whitespace-nowrap"
                                title="Khôi phục về giá niêm yết ban đầu"
                              >
                                <VsIcon name="restart_alt" className="text-xs" />
                                <span>Về giá gốc</span>
                              </button>
                            ) : null}
                          </div>

                          {reservationHasPriceDiff ? (
                            <div>
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md text-xs font-bold ${
                                  reservationRateDiffPercent < 0
                                    ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                    : "bg-amber-100 text-amber-900 border border-amber-300"
                                }`}
                              >
                                {reservationRateDiffPercent < 0
                                  ? `Giảm ${Math.abs(reservationRateDiffPercent)}%`
                                  : `Tăng ${reservationRateDiffPercent}%`}
                                {" "}({reservationRateDiffPercent < 0 ? "−" : "+"}
                                {new Intl.NumberFormat("vi-VN").format(
                                  Math.abs(reservationBaseRate - reservationCurrentNumericRate),
                                )}{" "}
                                ₫/đêm)
                              </span>
                            </div>
                          ) : null}
                        </div>

                        {/* Cột phải: Tùy chỉnh % & chọn nhanh (không lồng box) */}
                        <div className="md:col-span-7 space-y-2 md:border-l md:border-slate-200/80 md:pl-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-700">
                              Tùy chỉnh %:
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const val = Number(reservationCustomPercent) || 0;
                                  if (val > 0) handleApplyReservationRatePercent(-val);
                                }}
                                disabled={!reservationCustomPercent || Number(reservationCustomPercent) <= 0}
                                className="h-7 px-2 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                                title={`Giảm ${reservationCustomPercent}% so với giá niêm yết`}
                              >
                                − Giảm
                              </button>
                              <div className="relative flex items-center">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={reservationCustomPercent}
                                  onChange={(e) =>
                                    setReservationCustomPercent(
                                      e.target.value.replace(/\D/g, "").slice(0, 3),
                                    )
                                  }
                                  placeholder="10"
                                  className="w-11 h-7 rounded-lg border border-slate-300 bg-white px-1 text-center text-xs font-bold text-slate-900 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none"
                                />
                                <span className="ml-1 text-xs font-bold text-slate-500">%</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const val = Number(reservationCustomPercent) || 0;
                                  if (val > 0) handleApplyReservationRatePercent(val);
                                }}
                                disabled={!reservationCustomPercent || Number(reservationCustomPercent) <= 0}
                                className="h-7 px-2 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-50 text-emerald-700 text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                                title={`Tăng ${reservationCustomPercent}% so với giá niêm yết`}
                              >
                                + Tăng
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-rose-700 w-12 shrink-0">
                                Giảm:
                              </span>
                              <div className="flex-1 grid grid-cols-4 gap-1.5">
                                {[-5, -10, -15, -20].map((pct) => {
                                  const isActive = reservationRateDiffPercent === pct;
                                  return (
                                    <button
                                      key={pct}
                                      type="button"
                                      onClick={() => handleApplyReservationRatePercent(pct)}
                                      className={`w-full py-1 text-xs font-bold rounded-lg border transition cursor-pointer whitespace-nowrap text-center ${
                                        isActive
                                          ? "bg-rose-600 text-white border-rose-600"
                                          : "bg-white hover:bg-rose-50 text-rose-700 border-rose-200"
                                      }`}
                                      title={`Giảm ${Math.abs(pct)}% so với giá niêm yết`}
                                    >
                                      {pct}%
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-emerald-700 w-12 shrink-0">
                                Tăng:
                              </span>
                              <div className="flex-1 grid grid-cols-4 gap-1.5">
                                {[5, 10, 15, 20].map((pct) => {
                                  const isActive = reservationRateDiffPercent === pct;
                                  return (
                                    <button
                                      key={pct}
                                      type="button"
                                      onClick={() => handleApplyReservationRatePercent(pct)}
                                      className={`w-full py-1 text-xs font-bold rounded-lg border transition cursor-pointer whitespace-nowrap text-center ${
                                        isActive
                                          ? "bg-emerald-700 text-white border-emerald-700"
                                          : "bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-200"
                                      }`}
                                      title={`Tăng ${pct}% so với giá niêm yết`}
                                    >
                                      +{pct}%
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="block text-sm font-semibold text-slate-800">
                              Chọn phòng
                            </label>
                            {initialReservationRoom ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setReservationRoomId(
                                    initialReservationRoom.id,
                                  );
                                  if (initialReservationRoom.price) {
                                    setReservationNightlyRate(
                                      String(initialReservationRoom.price),
                                    );
                                  }
                                }}
                                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer flex items-center gap-1"
                                title={`Khôi phục lại phòng ${getRoomNumber(initialReservationRoom)}`}
                              >
                                <VsIcon name="undo" className="text-sm" />
                                <span>
                                  Quay lại phòng{" "}
                                  {getRoomNumber(initialReservationRoom)}
                                </span>
                              </button>
                            ) : null}
                          </div>
                          <select
                            value={reservationRoomId}
                            onChange={(e) => {
                              setReservationRoomId(e.target.value);
                              const selected = rooms.find(
                                (r) => r.id === e.target.value,
                              );
                              if (selected?.price) {
                                setReservationNightlyRate(
                                  String(selected.price),
                                );
                              }
                            }}
                            className="w-full h-12 rounded-xl border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 outline-none transition min-h-[48px] cursor-pointer"
                          >
                            <option value="">Chưa gán phòng (Xếp sau)</option>
                            {availableReservationRooms.length === 0 ? (
                              <option value="" disabled>
                                Không có phòng trống khả dụng để đặt trước
                              </option>
                            ) : (
                              availableReservationRooms.map((r) => {
                                const isConflicting = isRoomConflictingForDates(
                                  r,
                                  reservationCheckIn,
                                  reservationCheckOut,
                                  singleReservationPlanData?.blocks,
                                );
                                const priceFormatted =
                                  r.price && Number(r.price) > 0
                                    ? ` - ${new Intl.NumberFormat("vi-VN").format(Number(r.price))} ₫`
                                    : "";
                                const isInitial =
                                  initialReservationRoom &&
                                  r.id === initialReservationRoom.id;
                                return (
                                  <option
                                    key={r.id}
                                    value={r.id}
                                    disabled={isConflicting}
                                    className={
                                      isConflicting
                                        ? "text-slate-400 bg-slate-50"
                                        : ""
                                    }
                                  >
                                    Phòng {getRoomNumber(r)} (
                                    {r.type || "Tiêu chuẩn"}){priceFormatted}
                                    {isInitial ? " (Phòng ban đầu)" : ""}
                                    {isConflicting
                                      ? " · ⚠️ Đã có lịch trùng"
                                      : ""}
                                  </option>
                                );
                              })
                            )}
                          </select>
                        </div>

                        <div>
                          <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                            Giá phòng mỗi đêm (₫)
                          </label>
                          <div className="relative">
                            <input
                              ref={reservationPriceInputRef}
                              type="text"
                              inputMode="numeric"
                              value={formatPriceInput(reservationNightlyRate)}
                              onChange={handleReservationNightlyRateChange}
                              onKeyDown={handleReservationPriceKeyDown}
                              placeholder="Ví dụ: 900.000"
                              className="w-full h-12 rounded-xl border border-slate-300 bg-white pl-4 pr-18 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 outline-none transition min-h-[48px]"
                            />
                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-4">
                              <span className="text-sm font-medium text-slate-500">
                                ₫ / đêm
                              </span>
                            </div>
                          </div>
                          {renderReservationPriceAdjustmentControls()}
                        </div>
                      </div>
                    </>
                  )}

                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          Thời gian nhận phòng{" "}
                          <span className="text-red-500">*</span>
                        </label>
                        <ViDateTimeInput
                          required
                          ariaLabel="Thời gian nhận phòng"
                          value={reservationCheckIn}
                          onChange={(newIn) => {
                            setReservationCheckIn(newIn);
                            if (newIn && reservationCheckOut) {
                              const inD = new Date(newIn);
                              const outD = new Date(reservationCheckOut);
                              if (outD <= inD) {
                                const outTime = reservationCheckOut.split("T")[1]?.slice(0, 5) || "12:00";
                                const newOut = new Date(inD.getFullYear(), inD.getMonth(), inD.getDate() + Math.max(1, reservationNightsCount));
                                const y = newOut.getFullYear();
                                const m = String(newOut.getMonth() + 1).padStart(2, "0");
                                const d = String(newOut.getDate()).padStart(2, "0");
                                setReservationCheckOut(`${y}-${m}-${d}T${outTime}`);
                              }
                            }
                          }}
                          className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-base font-medium text-slate-900 focus-within:border-[var(--primary)] focus-within:ring-2 focus-within:ring-[var(--primary)]/20 outline-none transition cursor-pointer"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          Thời gian trả phòng{" "}
                          <span className="text-red-500">*</span>
                        </label>
                        <ViDateTimeInput
                          required
                          ariaLabel="Thời gian trả phòng"
                          value={reservationCheckOut}
                          onChange={setReservationCheckOut}
                          className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-base font-medium text-slate-900 focus-within:border-[var(--primary)] focus-within:ring-2 focus-within:ring-[var(--primary)]/20 outline-none transition cursor-pointer"
                        />
                      </div>
                    </div>

                    {/* Chọn nhanh số đêm lưu trú - gọn inline không đóng khung box thừa */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-600 mr-0.5">
                          Số đêm ({reservationNightsCount}):
                        </span>
                        {[1, 2, 3, 4, 5, 7, 10].map((n) => {
                          const isActive = reservationNightsCount === n;
                          return (
                            <button
                              key={n}
                              type="button"
                              onClick={() => handleApplyReservationNights(n)}
                              className={`px-2.5 py-1 text-xs rounded-lg transition cursor-pointer whitespace-nowrap ${
                                isActive
                                  ? "bg-emerald-700 text-white font-bold shadow-2xs"
                                  : "bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-semibold"
                              }`}
                              title={`Đặt ${n} đêm tính từ ngày nhận phòng`}
                            >
                              {n} đêm
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => handleApplyReservationNights(reservationNightsCount + 1)}
                          className="px-2 py-1 text-xs rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold border border-emerald-200 transition cursor-pointer whitespace-nowrap"
                          title="Tăng thêm 1 đêm"
                        >
                          +1 đêm
                        </button>
                        {reservationNightsCount > 1 ? (
                          <button
                            type="button"
                            onClick={() => handleApplyReservationNights(reservationNightsCount - 1)}
                            className="px-2 py-1 text-xs rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold border border-rose-200 transition cursor-pointer whitespace-nowrap"
                            title="Bớt 1 đêm"
                          >
                            −1 đêm
                          </button>
                        ) : null}
                      </div>
                      <span className="text-xs text-slate-500 font-medium whitespace-nowrap">
                        Trả phòng 12:00
                      </span>
                    </div>
                  </div>

                  {/* Booking Source (TA/OTA/CO/DIRECT) & Partner - gọn trực tiếp trên form */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Nguồn đặt phòng (Kênh bán) <span className="text-red-500">*</span>
                      </label>
                      <select
                        value={reservationSourceCategory}
                        onChange={(e) => {
                          const val = e.target.value as "DIRECT" | "OTA" | "TA" | "CORPORATE" | "OTHER";
                          setReservationSourceCategory(val);
                          setReservationSourcePartnerId("");
                          setReservationCustomPartnerName("");
                          setReservationIsAddingNewPartner(false);
                        }}
                        className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-base font-medium text-slate-900 focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 outline-none cursor-pointer"
                      >
                        <option value="DIRECT">Khách trực tiếp / Vãng lai</option>
                        <option value="TA">Đại lý du lịch / Lữ hành</option>
                        <option value="OTA">Kênh trực tuyến OTA</option>
                        <option value="CORPORATE">Doanh nghiệp / Công ty</option>
                        <option value="OTHER">Nguồn khác</option>
                      </select>
                    </div>

                    {reservationSourceCategory !== "DIRECT" ? (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-sm font-semibold text-slate-800">
                          {reservationSourceCategory === "TA"
                            ? "Công ty lữ hành / Đại lý (TA)"
                            : reservationSourceCategory === "OTA"
                              ? "Nền tảng OTA cụ thể"
                              : reservationSourceCategory === "CORPORATE"
                                ? "Công ty / Doanh nghiệp đối tác"
                                : "Đối tác / Ghi chú nguồn"}
                        </label>
                        {!reservationIsAddingNewPartner ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReservationIsAddingNewPartner(true);
                              setReservationSourcePartnerId("");
                            }}
                            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                          >
                            + Thêm đối tác mới
                          </button>
                        ) : null}
                      </div>

                      {reservationIsAddingNewPartner ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={reservationCustomPartnerName}
                            onChange={(e) => setReservationCustomPartnerName(e.target.value)}
                            placeholder={
                              reservationSourceCategory === "TA"
                                ? "VD: Vietravel, Saigontourist..."
                                : reservationSourceCategory === "OTA"
                                  ? "VD: Agoda, Booking.com..."
                                  : "VD: FPT Telecom, Viettel..."
                            }
                            className="flex-1 h-11 rounded-xl border border-emerald-300 bg-white px-3.5 text-base font-medium text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setReservationIsAddingNewPartner(false);
                              setReservationCustomPartnerName("");
                            }}
                            className="h-11 px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                            title="Quay lại danh sách có sẵn"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <select
                          value={reservationSourcePartnerId}
                          onChange={(e) => {
                            if (e.target.value === "NEW") {
                              setReservationIsAddingNewPartner(true);
                              setReservationSourcePartnerId("");
                            } else {
                              setReservationSourcePartnerId(e.target.value);
                            }
                          }}
                          className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-base font-medium text-slate-900 focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 outline-none cursor-pointer"
                        >
                          <option value="">-- Chọn công ty / đối tác --</option>
                          {reservationSourceCategory === "OTA"
                            ? otaPartnerOptions.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.name}
                                </option>
                              ))
                            : bookingPartnersList
                                .filter(
                                  (p) =>
                                    !p.category ||
                                    p.category === reservationSourceCategory ||
                                    (reservationSourceCategory === "TA" && p.category === "TRAVEL_AGENCY"),
                                )
                                .map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                          <option value="NEW">+ Nhập tên công ty / đối tác mới...</option>
                        </select>
                      )}
                    </div>
                    ) : null}
                  </div>

                  {/* Nightly Rates for Different Nights */}
                  {renderReservationNightlyRatesSection()}

                  {/* Prebooked Services & Surcharges */}
                  {renderReservationPrebookedServicesSection()}

                  {/* Tiền đặt cọc giữ phòng */}
                  {renderReservationDepositSection()}

                  {/* Conflict Alert & Alternative Rooms Recommendation */}
                  {reservationConflict ? (
                    <div className="rounded-2xl border-2 border-rose-300 bg-rose-50/90 p-4 sm:p-5 text-left transition-all shadow-xs">
                      <div className="flex items-start gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-xs">
                          <VsIcon name="warning" className="text-xl" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="text-sm sm:text-base font-black text-rose-950">
                            Xung đột lịch đặt phòng: Phòng{" "}
                            {getRoomNumber(reservationConflict.room)} đã có lịch
                          </h4>
                          <p className="mt-1 text-xs sm:text-sm text-rose-800 leading-relaxed">
                            {reservationConflict.message}
                          </p>

                          {suggestedAlternativeRooms.length > 0 ? (
                            <div className="mt-3.5 border-t border-rose-200/80 pt-3">
                              <p className="text-xs font-bold text-rose-900 mb-2">
                                💡 Gợi ý phòng còn trống trong khoảng ngày này
                                (bấm để đổi ngay):
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {suggestedAlternativeRooms.map((alt) => (
                                  <button
                                    key={alt.id}
                                    type="button"
                                    onClick={() => {
                                      setReservationRoomId(alt.id);
                                      if (alt.price)
                                        setReservationNightlyRate(
                                          String(alt.price),
                                        );
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-300 hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-950 text-xs font-extrabold text-slate-800 transition shadow-2xs cursor-pointer"
                                  >
                                    <VsIcon
                                      name="meeting_room"
                                      className="text-sm text-emerald-600 shrink-0"
                                    />
                                    <span>
                                      Phòng {getRoomNumber(alt)} (
                                      {alt.type || "Tiêu chuẩn"})
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {/* Summary & Footer Actions */}
                  <div className="mt-4 pt-3 border-t border-[var(--outline-variant)] flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                      <span>
                        Tiền phòng: <strong>{formatMoney({ price: reservationEstimatedRoomsTotal, currency: "VND" })}</strong>
                        {reservationEstimatedServicesTotal > 0 ? (
                          <> · Phụ thu: <strong>{formatMoney({ price: reservationEstimatedServicesTotal, currency: "VND" })}</strong></>
                        ) : null}
                      </span>
                      <span className="font-bold text-emerald-900 bg-emerald-100/90 px-2.5 py-1 rounded-lg border border-emerald-300">
                        Tổng tạm tính: {formatMoney({ price: reservationEstimatedTotalPrice, currency: "VND" })}
                      </span>
                      {reservationDepositNumeric > 0 ? (
                        <span className="font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                          Tiền cọc: {formatMoney({ price: reservationDepositNumeric, currency: "VND" })}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2.5">
                      <button
                        type="button"
                        onClick={() => setIsReservationOpen(false)}
                        disabled={reservationSubmitting}
                        className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-100 transition min-h-[42px] cursor-pointer"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        disabled={
                          reservationSubmitting || Boolean(reservationConflict)
                        }
                        className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-sm font-bold text-white shadow-sm hover:shadow transition min-h-[42px] cursor-pointer flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        title={
                          reservationConflict
                            ? "Vui lòng chọn ngày khác hoặc chọn phòng còn trống"
                            : undefined
                        }
                      >
                        {reservationSubmitting ? (
                          <>
                            <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                            <span>Đang xử lý...</span>
                          </>
                        ) : (
                          <span>Xác nhận đặt phòng</span>
                        )}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Bulk Reservation Modal Portal */}
      {isBulkModalOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/50 p-4 sm:p-6"
              role="dialog"
              aria-modal="true"
              aria-labelledby="bulk-reservation-title"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget && !isBulkSubmitting) {
                  setIsBulkModalOpen(false);
                  setBulkCheckInImmediately(false);
                }
              }}
            >
              <div className="my-auto w-[98vw] max-w-6xl 2xl:max-w-7xl rounded-2xl bg-white shadow-2xl text-left h-[92vh] max-h-[94vh] flex flex-col overflow-hidden">
                {/* Modal Header */}
                <div className="flex items-center justify-between px-5 sm:px-6 py-3 border-b border-slate-200 shrink-0 bg-white">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-100 text-purple-700 shrink-0">
                      <VsIcon name="groups" className="text-lg" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2
                          id="bulk-reservation-title"
                          className="vs-display text-lg sm:text-xl font-bold text-slate-900 text-balance"
                        >
                          {bulkCheckInImmediately
                            ? "Nhận phòng đoàn ngay"
                            : "Đặt trước nhanh / Theo đoàn"}
                        </h2>
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 whitespace-nowrap">
                          Tối đa 50 phòng
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 text-pretty">
                        {bulkCheckInImmediately
                          ? "Chọn các phòng và tiến hành làm thủ tục nhận phòng ngay cho đoàn khách vừa đến."
                          : "Tự động gán theo loại phòng hoặc chọn từng phòng cụ thể và tùy chỉnh giá cho đoàn khách."}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isBulkSubmitting) {
                        setIsBulkModalOpen(false);
                        setBulkCheckInImmediately(false);
                      }
                    }}
                    disabled={isBulkSubmitting}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                    aria-label="Đóng"
                  >
                    <VsIcon name="close" className="text-lg" />
                  </button>
                </div>

                <form
                  onSubmit={submitBulkReservations}
                  className="flex-1 flex flex-col min-h-0 overflow-hidden"
                >
                  {/* Top Controls: Lead Name + Dates + Duration + Channel (Full Width Layout) */}
                  <div className="px-5 sm:px-6 pt-3.5 pb-3 border-b border-slate-100 bg-slate-50/70 shrink-0 space-y-2.5">
                    {/* Row 1: Lead name, dates and external booking code */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label
                          htmlFor="bulk-lead-name"
                          className="block text-xs font-bold text-slate-700 mb-1.5"
                        >
                          Trưởng đoàn / Đại diện <span className="text-red-500">*</span>
                        </label>
                        <input
                          id="bulk-lead-name"
                          type="text"
                          required
                          value={bulkLeadName}
                          onChange={(e) => setBulkLeadName(e.target.value)}
                          placeholder="VD: Nguyễn Văn A..."
                          className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-purple-600 focus:ring-2 focus:ring-purple-600/20 outline-none transition"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="bulk-checkin-date"
                          className="block text-xs font-bold text-slate-700 mb-1.5"
                        >
                          Ngày nhận phòng <span className="text-red-500">*</span>
                        </label>
                        <ViDateInput
                          id="bulk-checkin-date"
                          name="bulkCheckInDate"
                          ariaLabel="Ngày nhận phòng"
                          required
                          min={todayYmd}
                          value={bulkCheckInDate}
                          onChange={handleBulkCheckInChange}
                          className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 focus-within:border-purple-600 focus-within:ring-2 focus-within:ring-purple-600/20 outline-none transition"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="bulk-checkout-date"
                          className="block text-xs font-bold text-slate-700 mb-1.5"
                        >
                          Ngày trả phòng <span className="text-red-500">*</span>
                        </label>
                        <ViDateInput
                          id="bulk-checkout-date"
                          name="bulkCheckOutDate"
                          ariaLabel="Ngày trả phòng"
                          required
                          min={bulkCheckInDate || todayYmd}
                          value={bulkCheckOutDate}
                          onChange={setBulkCheckOutDate}
                          className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 focus-within:border-purple-600 focus-within:ring-2 focus-within:ring-purple-600/20 outline-none transition"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="bulk-external-booking-code"
                            className="block text-xs font-bold text-slate-700"
                          >
                            Mã online
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const selectedName = resolvePartnerDisplayName(
                                bulkSourceCategory,
                                bulkSourcePartnerId,
                                bulkIsAddingNewPartner,
                                bulkCustomPartnerName,
                              );
                              setBulkExternalBookingCode(
                                generateManualOnlineBookingCode(selectedName, bulkSourceCategory),
                              );
                            }}
                            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:underline whitespace-nowrap cursor-pointer"
                          >
                            Tạo mã
                          </button>
                        </div>
                        <input
                          id="bulk-external-booking-code"
                          type="text"
                          maxLength={120}
                          value={bulkExternalBookingCode}
                          onChange={(e) => setBulkExternalBookingCode(e.target.value)}
                          placeholder={`Ví dụ: ${resolveOnlineCodePrefix(
                            resolvePartnerDisplayName(
                              bulkSourceCategory,
                              bulkSourcePartnerId,
                              bulkIsAddingNewPartner,
                              bulkCustomPartnerName,
                            ),
                            bulkSourceCategory,
                          )}-778899`}
                          className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-purple-600 focus:ring-2 focus:ring-purple-600/20 outline-none transition"
                        />
                      </div>
                    </div>

                    {/* Row 2: Booking Channel Source + Quick Duration Selector */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-0.5">
                      {/* Channel / Source */}
                      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
                        <label className="text-xs font-bold text-slate-700 whitespace-nowrap">
                          Nguồn đặt phòng <span className="text-red-500">*</span>:
                        </label>
                        <select
                          value={bulkSourceCategory}
                          onChange={(e) => {
                            const val = e.target.value as "DIRECT" | "OTA" | "TA" | "CORPORATE" | "OTHER";
                            setBulkSourceCategory(val);
                            setBulkSourcePartnerId("");
                            setBulkCustomPartnerName("");
                            setBulkIsAddingNewPartner(false);
                          }}
                          className="h-9 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-medium text-slate-900 focus:border-purple-600 focus:ring-2 focus:ring-purple-600/20 outline-none cursor-pointer flex-1 min-w-[190px] max-w-xs"
                        >
                          <option value="DIRECT">Khách trực tiếp / Vãng lai</option>
                          <option value="TA">Đại lý du lịch / Lữ hành</option>
                          <option value="OTA">Kênh trực tuyến OTA</option>
                          <option value="CORPORATE">Doanh nghiệp / Công ty</option>
                          <option value="OTHER">Nguồn khác</option>
                        </select>

                        {bulkSourceCategory !== "DIRECT" && (
                          <div className="flex-1 min-w-[180px] max-w-sm">
                            {(bulkSourceCategory === "OTA"
                              ? otaPartnerOptions.length > 0
                              : bookingPartnersList.filter((p) => p.category === bulkSourceCategory).length > 0) &&
                            !bulkIsAddingNewPartner ? (
                              <select
                                value={bulkSourcePartnerId}
                                onChange={(e) => {
                                  if (e.target.value === "NEW") {
                                    setBulkIsAddingNewPartner(true);
                                    setBulkSourcePartnerId("NEW");
                                  } else {
                                    setBulkSourcePartnerId(e.target.value);
                                  }
                                }}
                                className="w-full h-8.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 outline-none cursor-pointer"
                              >
                                <option value="">-- Chọn đối tác --</option>
                                {bulkSourceCategory === "OTA"
                                  ? otaPartnerOptions.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.name}
                                      </option>
                                    ))
                                  : bookingPartnersList
                                      .filter((p) => p.category === bulkSourceCategory)
                                      .map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {p.name}
                                        </option>
                                      ))}
                                <option value="NEW">+ Thêm đối tác mới...</option>
                              </select>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={bulkCustomPartnerName}
                                  onChange={(e) => setBulkCustomPartnerName(e.target.value)}
                                  placeholder="Tên đối tác / công ty..."
                                  className="w-full h-8.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 outline-none"
                                />
                                {(bulkSourceCategory === "OTA"
                                  ? otaPartnerOptions.length > 0
                                  : bookingPartnersList.filter((p) => p.category === bulkSourceCategory).length > 0) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBulkIsAddingNewPartner(false);
                                      setBulkSourcePartnerId("");
                                    }}
                                    className="text-xs text-slate-500 hover:text-slate-800 underline whitespace-nowrap cursor-pointer"
                                  >
                                    Chọn có sẵn
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Stay Duration Quick Selector */}
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold text-slate-600 whitespace-nowrap">
                          Thời gian lưu trú:
                        </span>
                        {![1, 2, 3, 4, 5, 7].includes(bulkNightsCount) ? (
                          <span className="text-xs font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200 whitespace-nowrap">
                            {bulkNightsCount} đêm
                          </span>
                        ) : null}
                        <div className="inline-flex items-center gap-1">
                          {[1, 2, 3, 4, 5, 7].map((nights) => (
                            <button
                              key={nights}
                              type="button"
                              onClick={() => handleSelectBulkStayDuration(nights)}
                              className={`py-1 px-2 text-xs font-bold rounded-lg transition cursor-pointer text-center whitespace-nowrap ${
                                bulkNightsCount === nights
                                  ? "bg-purple-700 text-white shadow-2xs ring-1 ring-purple-600"
                                  : "bg-white hover:bg-purple-50 text-slate-700 hover:text-purple-900 border border-slate-200"
                              }`}
                            >
                              {nights} đêm
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mode Selector Tabs (Full Width) */}
                  <div className="px-5 sm:px-6 py-2 border-b border-slate-200 shrink-0 bg-white flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkMode("auto")}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-bold rounded-xl transition whitespace-nowrap cursor-pointer ${
                          bulkMode === "auto"
                            ? "bg-purple-100 text-purple-900 border border-purple-300 shadow-2xs"
                            : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
                        }`}
                      >
                        <VsIcon name="auto_awesome" className="text-base text-purple-700" />
                        <span>Tự động gán phòng nhanh</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkMode("manual")}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-bold rounded-xl transition whitespace-nowrap cursor-pointer ${
                          bulkMode === "manual"
                            ? "bg-purple-100 text-purple-900 border border-purple-300 shadow-2xs"
                            : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent"
                        }`}
                      >
                        <VsIcon name="checklist" className="text-base text-purple-700" />
                        <span>Chọn từng phòng</span>
                      </button>
                    </div>
                  </div>

                  {/* Main Modal Content */}
                  {bulkMode === "auto" ? (
                    <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-3 space-y-3.5 min-h-0">
                      <div className="p-3 bg-purple-50/60 border border-purple-200/80 rounded-xl text-xs sm:text-sm text-purple-900 flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <VsIcon name="info" className="text-base text-purple-700 shrink-0 mt-0.5" />
                          <span className="text-pretty">
                             Chọn số lượng theo từng loại phòng; một đoàn có thể kết hợp nhiều loại phòng và mức giá riêng. Hệ thống sẽ tự động gán các phòng còn trống phù hợp.
                          </span>
                        </div>
                        {isBulkPlanFetching ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-700 bg-purple-100/90 border border-purple-200 px-2.5 py-1 rounded-lg shrink-0 whitespace-nowrap">
                            <div className="h-3 w-3 animate-spin rounded-full border-2 border-purple-700 border-t-transparent" />
                            Đang kiểm tra lịch trống...
                          </span>
                        ) : null}
                      </div>

                      {roomTypeSummaryList.length === 0 ? (
                        <div className="py-12 text-center text-slate-400 text-sm">
                          Không có thông tin loại phòng nào.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {/* Thanh điều chỉnh giá nhanh toàn đoàn */}
                          {bulkTotalAutoCount > 0 && (
                            <div className="py-2 px-3 bg-purple-50/80 border border-purple-200/90 rounded-xl flex flex-wrap items-center justify-between gap-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-purple-950 flex items-center gap-1 whitespace-nowrap">
                                  <VsIcon name="tune" className="text-xs text-purple-700" />
                                  <span>Chỉnh giá nhanh toàn đoàn:</span>
                                </span>
                                {/* Nhóm % */}
                                <div className="inline-flex items-center gap-0.5 bg-white p-0.5 rounded-lg border border-purple-200">
                                  <button
                                    type="button"
                                    onClick={() => adjustAllRoomTypesPrice("percent", -10)}
                                    className="px-2 py-0.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded transition cursor-pointer"
                                    title="Giảm 10% giá gốc cho tất cả loại phòng"
                                  >
                                    -10%
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => adjustAllRoomTypesPrice("percent", -5)}
                                    className="px-2 py-0.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded transition cursor-pointer"
                                    title="Giảm 5% giá gốc cho tất cả loại phòng"
                                  >
                                    -5%
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => adjustAllRoomTypesPrice("percent", 5)}
                                    className="px-2 py-0.5 text-xs font-bold text-amber-700 hover:bg-amber-50 rounded transition cursor-pointer"
                                    title="Tăng 5% giá gốc cho tất cả loại phòng"
                                  >
                                    +5%
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => adjustAllRoomTypesPrice("percent", 10)}
                                    className="px-2 py-0.5 text-xs font-bold text-amber-700 hover:bg-amber-50 rounded transition cursor-pointer"
                                    title="Tăng 10% giá gốc cho tất cả loại phòng"
                                  >
                                    +10%
                                  </button>
                                </div>

                                {/* Nhóm tiền */}
                                <div className="inline-flex items-center gap-0.5 bg-white p-0.5 rounded-lg border border-purple-200">
                                  <button
                                    type="button"
                                    onClick={() => adjustAllRoomTypesPrice("amount", -50000)}
                                    className="px-2 py-0.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded transition cursor-pointer"
                                    title="Giảm 50.000 ₫ mỗi phòng/đêm cho tất cả loại phòng"
                                  >
                                    -50k
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => adjustAllRoomTypesPrice("amount", -100000)}
                                    className="px-2 py-0.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded transition cursor-pointer"
                                    title="Giảm 100.000 ₫ mỗi phòng/đêm cho tất cả loại phòng"
                                  >
                                    -100k
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => adjustAllRoomTypesPrice("amount", 50000)}
                                    className="px-2 py-0.5 text-xs font-bold text-amber-700 hover:bg-amber-50 rounded transition cursor-pointer"
                                    title="Tăng 50.000 ₫ mỗi phòng/đêm cho tất cả loại phòng"
                                  >
                                    +50k
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => adjustAllRoomTypesPrice("amount", 100000)}
                                    className="px-2 py-0.5 text-xs font-bold text-amber-700 hover:bg-amber-50 rounded transition cursor-pointer"
                                    title="Tăng 100.000 ₫ mỗi phòng/đêm cho tất cả loại phòng"
                                  >
                                    +100k
                                  </button>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => adjustAllRoomTypesPrice("reset")}
                                className="text-xs font-semibold text-purple-700 hover:text-purple-900 hover:underline cursor-pointer flex items-center gap-1 whitespace-nowrap"
                                title="Khôi phục giá niêm yết ban đầu cho tất cả loại phòng"
                              >
                                <VsIcon name="undo" className="text-xs" />
                                <span>Về giá gốc tất cả</span>
                              </button>
                            </div>
                          )}

                          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
                            {roomTypeSummaryList.map((rt) => {
                              const count = bulkRoomTypeCounts[rt.roomTypeId] || 0;
                              const basePrice = rt.price ?? 0;
                              const customPrice = bulkRoomTypeCustomPrices[rt.roomTypeId];
                              const effectivePrice =
                                customPrice !== undefined && customPrice !== null
                                  ? customPrice
                                  : basePrice;
                              const hasChanged = basePrice > 0 && effectivePrice !== basePrice;
                              const diffAmount = effectivePrice - basePrice;
                              const diffPercent =
                                basePrice > 0 ? ((diffAmount / basePrice) * 100).toFixed(1) : "0";
                              const isDiscount = diffAmount < 0;

                              return (
                                <div
                                  key={rt.roomTypeId}
                                  className={`p-3.5 transition space-y-2.5 ${
                                    count > 0 ? "bg-purple-50/20" : "hover:bg-slate-50/80"
                                  }`}
                                >
                                  {/* Hàng 1: Tên loại phòng, Giá gốc, Phòng trống & Nút số lượng */}
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-bold text-sm text-slate-900 truncate">
                                          {rt.name}
                                        </span>
                                        <span className="text-xs font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                                          Giá gốc:{" "}
                                          <strong className="text-slate-800 font-bold">
                                            {basePrice > 0
                                              ? `${formatMoney({ price: basePrice, currency: "VND" })} / đêm`
                                              : "Chưa cài đặt"}
                                          </strong>
                                        </span>
                                        {hasChanged && (
                                          <span
                                            className={`text-xs font-bold px-2 py-0.5 rounded-md border whitespace-nowrap inline-flex items-center gap-1 ${
                                              isDiscount
                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                : "bg-amber-50 text-amber-700 border-amber-200"
                                            }`}
                                          >
                                            <span>{isDiscount ? "↓" : "↑"}</span>
                                            <span>
                                              {isDiscount ? "Giảm" : "Tăng"}{" "}
                                              {formatMoney({ price: Math.abs(diffAmount), currency: "VND" })}{" "}
                                              ({diffAmount > 0 ? `+${diffPercent}%` : `${diffPercent}%`})
                                            </span>
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-xs text-slate-500 block mt-0.5">
                                        Hiện còn{" "}
                                        <strong
                                          className={`font-bold ${
                                            rt.availableCount > 0
                                              ? "text-emerald-700"
                                              : "text-rose-600"
                                          }`}
                                        >
                                          {rt.availableCount}
                                        </strong>{" "}
                                        phòng trống
                                      </span>
                                    </div>

                                    {/* Nút chọn số lượng phòng */}
                                    <div className="flex items-center gap-2 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => decrementRoomTypeCount(rt.roomTypeId)}
                                        disabled={count <= 0}
                                        className="w-8 h-8 rounded-lg border border-slate-300 hover:bg-slate-100 flex items-center justify-center text-slate-700 font-black disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
                                        aria-label={`Giảm số lượng phòng ${rt.name}`}
                                      >
                                        -
                                      </button>
                                      <span className="w-8 text-center text-sm font-black text-slate-900">
                                        {count}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          incrementRoomTypeCount(rt.roomTypeId, rt.availableCount)
                                        }
                                        disabled={
                                          count >= rt.availableCount || bulkTotalAutoCount >= 50
                                        }
                                        className="w-8 h-8 rounded-lg bg-purple-700 hover:bg-purple-800 text-white flex items-center justify-center font-black disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
                                        aria-label={`Tăng số lượng phòng ${rt.name}`}
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>

                                  {/* Hàng 2: Thanh chỉnh giá, tăng giảm tiền / % và hiển thị giá đã đổi (khi count > 0) */}
                                  {count > 0 && (
                                    <div className="pt-2.5 border-t border-purple-100 flex flex-wrap items-center justify-between gap-2.5 bg-purple-50/60 p-2.5 rounded-xl">
                                      {/* Ô nhập tiền + hiển thị giá đổi */}
                                      <div className="flex flex-wrap items-center gap-2">
                                        <label className="text-xs font-bold text-purple-950 whitespace-nowrap">
                                          Giá đặt / đêm:
                                        </label>
                                        <div className="relative flex items-center w-36 sm:w-40">
                                          <input
                                            type="text"
                                            inputMode="numeric"
                                            value={formatPriceInput(effectivePrice)}
                                            onChange={(e) =>
                                              handleBulkRoomTypePriceChange(
                                                rt.roomTypeId,
                                                e.target.value,
                                              )
                                            }
                                            placeholder="0"
                                            className="w-full text-xs font-bold text-purple-950 bg-white border border-purple-300 rounded-lg pl-2.5 pr-11 py-1.5 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 outline-none"
                                          />
                                          <span className="absolute right-2 text-xs font-semibold text-slate-500 pointer-events-none">
                                            đ/đêm
                                          </span>
                                        </div>

                                        {hasChanged ? (
                                          <span
                                            className={`text-xs font-bold px-2 py-1 rounded-lg border whitespace-nowrap inline-flex items-center gap-1 ${
                                              isDiscount
                                                ? "bg-emerald-100/80 text-emerald-800 border-emerald-300"
                                                : "bg-amber-100/80 text-amber-800 border-amber-300"
                                            }`}
                                          >
                                            <span>
                                              Đã đổi: {formatMoney({ price: effectivePrice, currency: "VND" })}
                                            </span>
                                            <span className="font-normal">
                                              ({isDiscount ? "tiết kiệm" : "phụ thu"}{" "}
                                              {formatMoney({ price: Math.abs(diffAmount), currency: "VND" })})
                                            </span>
                                          </span>
                                        ) : (
                                          <span className="text-xs text-slate-500 whitespace-nowrap">
                                            (Đang dùng giá gốc)
                                          </span>
                                        )}
                                      </div>

                                      {/* Thao tác tăng giảm tiền, % và nút về giá gốc */}
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {/* Nhóm phần trăm % */}
                                        <div className="inline-flex items-center gap-0.5 bg-white p-0.5 rounded-lg border border-purple-200">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              adjustRoomTypePrice(rt.roomTypeId, "percent", -10, basePrice)
                                            }
                                            className="px-2 py-0.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded transition cursor-pointer"
                                            title={`Giảm 10% (${basePrice > 0 ? formatMoney({ price: Math.round(basePrice * 0.1), currency: "VND" }) : ""})`}
                                          >
                                            -10%
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              adjustRoomTypePrice(rt.roomTypeId, "percent", -5, basePrice)
                                            }
                                            className="px-2 py-0.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded transition cursor-pointer"
                                            title={`Giảm 5% (${basePrice > 0 ? formatMoney({ price: Math.round(basePrice * 0.05), currency: "VND" }) : ""})`}
                                          >
                                            -5%
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              adjustRoomTypePrice(rt.roomTypeId, "percent", 5, basePrice)
                                            }
                                            className="px-2 py-0.5 text-xs font-bold text-amber-700 hover:bg-amber-50 rounded transition cursor-pointer"
                                            title={`Tăng 5% (${basePrice > 0 ? formatMoney({ price: Math.round(basePrice * 0.05), currency: "VND" }) : ""})`}
                                          >
                                            +5%
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              adjustRoomTypePrice(rt.roomTypeId, "percent", 10, basePrice)
                                            }
                                            className="px-2 py-0.5 text-xs font-bold text-amber-700 hover:bg-amber-50 rounded transition cursor-pointer"
                                            title={`Tăng 10% (${basePrice > 0 ? formatMoney({ price: Math.round(basePrice * 0.1), currency: "VND" }) : ""})`}
                                          >
                                            +10%
                                          </button>
                                        </div>

                                        {/* Nhóm số tiền */}
                                        <div className="inline-flex items-center gap-0.5 bg-white p-0.5 rounded-lg border border-purple-200">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              adjustRoomTypePrice(rt.roomTypeId, "amount", -50000, basePrice)
                                            }
                                            className="px-2 py-0.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded transition cursor-pointer"
                                            title="Giảm 50.000 ₫/đêm"
                                          >
                                            -50k
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              adjustRoomTypePrice(rt.roomTypeId, "amount", -100000, basePrice)
                                            }
                                            className="px-2 py-0.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded transition cursor-pointer"
                                            title="Giảm 100.000 ₫/đêm"
                                          >
                                            -100k
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              adjustRoomTypePrice(rt.roomTypeId, "amount", 50000, basePrice)
                                            }
                                            className="px-2 py-0.5 text-xs font-bold text-amber-700 hover:bg-amber-50 rounded transition cursor-pointer"
                                            title="Tăng 50.000 ₫/đêm"
                                          >
                                            +50k
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              adjustRoomTypePrice(rt.roomTypeId, "amount", 100000, basePrice)
                                            }
                                            className="px-2 py-0.5 text-xs font-bold text-amber-700 hover:bg-amber-50 rounded transition cursor-pointer"
                                            title="Tăng 100.000 ₫/đêm"
                                          >
                                            +100k
                                          </button>
                                        </div>

                                        {/* Nút về giá gốc */}
                                        {hasChanged && (
                                          <button
                                            type="button"
                                            onClick={() => resetRoomTypePrice(rt.roomTypeId)}
                                            className="px-2 py-0.5 text-xs font-bold text-purple-700 hover:text-purple-900 bg-white hover:bg-purple-100/70 border border-purple-300 rounded-lg transition cursor-pointer whitespace-nowrap shadow-2xs flex items-center gap-1"
                                            title="Khôi phục lại giá gốc niêm yết ban đầu"
                                          >
                                            <VsIcon name="undo" className="text-xs" />
                                            <span>Về giá gốc</span>
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Nightly Rates, Prebooked Services & Deposit at bottom of auto mode */}
                      <div className="mt-3.5 space-y-3 pb-2">
                        {renderBulkNightlyRatesSection()}
                        {renderBulkPrebookedServicesSection()}
                        {renderBulkDepositSection()}
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col min-h-0 px-5 sm:px-6 pt-2.5 pb-2 overflow-hidden bg-white">
                      {/* Row 1: Bulk Uniform Price Toolbar (full width!) */}
                      <div className="bg-purple-50/80 px-3.5 py-2 rounded-xl border border-purple-200/90 flex flex-wrap items-center justify-between gap-2.5 shrink-0 mb-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-purple-950 whitespace-nowrap">
                            Giá thỏa thuận đoàn:
                          </span>
                          <div className="relative flex items-center w-36 sm:w-40">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={formatPriceInput(bulkUniformPrice)}
                              onChange={(e) => setBulkUniformPrice(e.target.value)}
                              placeholder="VD: 600.000"
                              className="w-full text-xs font-bold text-purple-950 bg-white border border-purple-300 rounded-lg pl-2.5 pr-11 py-1.5 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 outline-none"
                            />
                            <span className="absolute right-2 text-xs font-semibold text-slate-500 pointer-events-none">
                              đ/đêm
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={applyUniformPriceToAllSelected}
                            disabled={
                              bulkSelectedRoomIds.size === 0 ||
                              !bulkUniformPrice.replace(/\D/g, "")
                            }
                            className="px-3 py-1.5 text-xs font-bold text-white bg-purple-700 hover:bg-purple-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition cursor-pointer whitespace-nowrap shadow-2xs"
                            title="Áp dụng giá này cho các phòng đang chọn"
                          >
                            Áp dụng cho {bulkSelectedRoomIds.size} phòng đã chọn
                          </button>
                        </div>
                        <span className="text-xs text-purple-900/80 text-pretty">
                          Có thể tùy chỉnh giá riêng cho từng phòng ngay trên thẻ phòng bên dưới.
                        </span>
                      </div>

                      {/* Row 2: Search, Filters, View Mode & Batch Buttons */}
                      <div className="pb-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
                        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
                          <div className="relative flex-1 min-w-[140px] max-w-xs">
                            <input
                              type="text"
                              placeholder="Tìm số phòng, loại phòng..."
                              value={bulkSearchQuery}
                              onChange={(e) => setBulkSearchQuery(e.target.value)}
                              className="w-full pl-8 pr-3 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-200 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 outline-none"
                            />
                            <VsIcon
                              name="search"
                              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm"
                            />
                          </div>
                          <select
                            value={bulkFloorFilter}
                            onChange={(e) => setBulkFloorFilter(e.target.value)}
                            className="py-1.5 px-2 text-xs sm:text-sm rounded-lg border border-slate-200 text-slate-700 bg-white cursor-pointer"
                          >
                            <option value="all">Tất cả tầng</option>
                            {floors.map((f) => (
                              <option key={f} value={f}>
                                Tầng {f}
                              </option>
                            ))}
                          </select>
                          <select
                            value={bulkTypeFilter}
                            onChange={(e) => setBulkTypeFilter(e.target.value)}
                            className="py-1.5 px-2 text-xs sm:text-sm rounded-lg border border-slate-200 text-slate-700 bg-white cursor-pointer"
                          >
                            <option value="all">Tất cả loại phòng</option>
                            {types.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          {/* View Mode Toggle */}
                          <div className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0">
                            <button
                              type="button"
                              onClick={() => setBulkManualViewMode("grid")}
                              className={`px-2 py-1 text-xs font-bold rounded-md flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                                bulkManualViewMode === "grid"
                                  ? "bg-white text-purple-900 shadow-2xs"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                              title="Hiển thị dạng thẻ chi tiết"
                            >
                              <VsIcon name="grid_view" className="text-xs" />
                              <span className="hidden sm:inline">Lưới thẻ</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setBulkManualViewMode("compact")}
                              className={`px-2 py-1 text-xs font-bold rounded-md flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                                bulkManualViewMode === "compact"
                                  ? "bg-white text-purple-900 shadow-2xs"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                              title="Hiển thị dạng ô thu gọn (xem được nhiều phòng cùng lúc)"
                            >
                              <VsIcon name="apps" className="text-xs" />
                              <span className="hidden sm:inline">Thu gọn</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              selectAllAvailableBulkRooms(
                                filteredBulkRooms
                                  .filter((c) => c.isSelectable)
                                  .map((c) => c.room),
                              )
                            }
                            className="px-2.5 py-1.5 text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg border border-purple-200 transition cursor-pointer whitespace-nowrap"
                          >
                            Chọn tất cả trống
                          </button>
                          <button
                            type="button"
                            onClick={clearAllBulkRooms}
                            className="px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg border border-slate-200 transition cursor-pointer whitespace-nowrap"
                          >
                            Bỏ chọn
                          </button>
                        </div>
                      </div>

                      {/* Row 3: Status & Legend */}
                      <div className="flex flex-wrap items-center justify-between px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs gap-2 shrink-0 mb-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-700">
                            Đã chọn:{" "}
                            <span
                              className={`font-black ${
                                bulkSelectedRoomIds.size >= 1 &&
                                bulkSelectedRoomIds.size <= 50
                                  ? "text-purple-700"
                                  : "text-amber-600"
                              }`}
                            >
                              {bulkSelectedRoomIds.size} / 50 phòng
                            </span>
                          </span>
                          {bulkSelectedRoomIds.size < 1 ? (
                            <span className="text-amber-600 font-medium whitespace-nowrap">
                              (Cần chọn tối thiểu 1 phòng)
                            </span>
                          ) : null}
                          {bulkConflictRoomIds.size > 0 ? (
                            <span className="text-rose-600 font-bold whitespace-nowrap">
                              ({bulkConflictRoomIds.size} phòng bị xung đột)
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 text-xs font-semibold text-slate-600 whitespace-nowrap">
                          <span className="flex items-center gap-1" title="Phòng trống sẵn sàng đón khách">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block ring-2 ring-emerald-200" />
                            <span>Sẵn sàng</span>
                          </span>
                          <span className="flex items-center gap-1" title="Phòng đang có khách lưu trú">
                            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block ring-2 ring-blue-200" />
                            <span>Đang ở</span>
                          </span>
                          <span className="flex items-center gap-1" title="Phòng đã có lịch đặt trước">
                            <span className="w-2.5 h-2.5 rounded-full bg-purple-500 inline-block ring-2 ring-purple-200" />
                            <span>Đã đặt</span>
                          </span>
                          <span className="flex items-center gap-1" title="Phòng đang chờ dọn buồng">
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block ring-2 ring-amber-200" />
                            <span>Chờ dọn</span>
                          </span>
                          <span className="flex items-center gap-1" title="Phòng quá hạn trả hoặc xung đột lịch">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block ring-2 ring-rose-200" />
                            <span>Quá hạn / Xung đột</span>
                          </span>
                          <span className="flex items-center gap-1" title="Phòng đang bị khóa, tạm ngưng đón khách">
                            <span className="w-2.5 h-2.5 rounded-full bg-slate-400 inline-block ring-2 ring-slate-200" />
                            <span>Đã khóa</span>
                          </span>
                        </div>
                      </div>

                      {/* Room Cards Canvas (Scrollable) */}
                      <div className="flex-1 overflow-y-auto min-h-0 pr-1 pb-2">
                        {filteredBulkRooms.length === 0 ? (
                          <div className="py-16 text-center text-slate-400 text-sm">
                            Không tìm thấy phòng nào phù hợp với bộ lọc hiện tại.
                          </div>
                        ) : bulkManualViewMode === "compact" ? (
                          /* Compact Matrix View */
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-2 pb-2">
                            {filteredBulkRooms.map(
                              ({
                                room,
                                isSelectable,
                                detailedStatus,
                              }) => {
                                const isSelected = bulkSelectedRoomIds.has(room.id);
                                const typeFallbackPrice =
                                  roomTypeSummaryList.find(
                                    (rt) =>
                                      rt.name === (room.type || "Tiêu chuẩn") ||
                                      rt.roomTypeId === room.roomTypeId,
                                  )?.price ?? null;

                                const roomBasePrice = extractRoomBasePrice(room);
                                const defaultRoomPrice =
                                  roomBasePrice ??
                                  (typeof typeFallbackPrice === "number" && typeFallbackPrice > 0
                                    ? typeFallbackPrice
                                    : 0);

                                const customPrice = bulkRoomCustomPrices[room.id];
                                const currentPrice =
                                  customPrice !== undefined && customPrice !== null
                                    ? customPrice
                                    : defaultRoomPrice;

                                return (
                                  <div
                                    key={room.id}
                                    onClick={() => {
                                      if (isSelectable) toggleBulkRoom(room.id);
                                    }}
                                    title={detailedStatus.tooltip}
                                    className={`relative rounded-xl border p-2 flex flex-col justify-between transition text-left select-none ${
                                      isSelected
                                        ? "border-purple-600 bg-purple-50/70 ring-2 ring-purple-600 shadow-xs"
                                        : isSelectable
                                          ? "border-slate-200 hover:border-purple-300 hover:bg-slate-50/80 cursor-pointer"
                                          : `${detailedStatus.cardClass} cursor-not-allowed`
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-sm font-black text-slate-900">
                                          P.{getRoomNumber(room)}
                                        </span>
                                        <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-1 py-0.5 rounded whitespace-nowrap">
                                          T{room.floor || 1}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <span
                                          className={`px-1.5 py-0.2 rounded text-xs font-bold border whitespace-nowrap ${detailedStatus.badgeClass}`}
                                        >
                                          {detailedStatus.label}
                                        </span>
                                        <input
                                          type="checkbox"
                                          checked={isSelected}
                                          disabled={!isSelectable && !isSelected}
                                          onChange={() => toggleBulkRoom(room.id)}
                                          className="h-3.5 w-3.5 rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer shrink-0"
                                        />
                                      </div>
                                    </div>

                                    <div className="mt-1 flex items-center justify-between text-xs text-slate-600 gap-1">
                                      <span
                                        className="truncate text-xs text-slate-500"
                                        title={room.type || "Tiêu chuẩn"}
                                      >
                                        {room.type || "Tiêu chuẩn"}
                                      </span>
                                      <span className="font-bold text-slate-800 text-xs whitespace-nowrap">
                                        {currentPrice > 0
                                          ? `${formatMoney({ price: currentPrice, currency: "VND" })}`
                                          : "Chưa giá"}
                                      </span>
                                    </div>
                                  </div>
                                );
                              },
                            )}
                          </div>
                        ) : (
                          /* Detailed Grid View (Spacious Full Width) */
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-3.5 pb-2">
                            {filteredBulkRooms.map(
                              ({
                                room,
                                isConflicting,
                                isUnavailable,
                                isSelectable,
                                detailedStatus,
                              }) => {
                                const isSelected = bulkSelectedRoomIds.has(room.id);
                                const isConflictRoom = bulkConflictRoomIds.has(
                                  room.id,
                                );
                                const isPhysicallyOverdue =
                                  getRoomStatus(room) === "overdue" ||
                                  Boolean(room.statusConflictCode?.toUpperCase().includes("OVERDUE"));

                                const typeFallbackPrice =
                                  roomTypeSummaryList.find(
                                    (rt) =>
                                      rt.name === (room.type || "Tiêu chuẩn") ||
                                      rt.roomTypeId === room.roomTypeId,
                                  )?.price ?? null;

                                const roomBasePrice = extractRoomBasePrice(room);
                                const defaultRoomPrice =
                                  roomBasePrice ??
                                  (typeof typeFallbackPrice === "number" && typeFallbackPrice > 0
                                    ? typeFallbackPrice
                                    : 0);

                                const customPrice = bulkRoomCustomPrices[room.id];
                                const currentPrice =
                                  customPrice !== undefined && customPrice !== null
                                    ? customPrice
                                    : defaultRoomPrice;
                                const isPriceCustomized =
                                  customPrice !== undefined &&
                                  customPrice !== null &&
                                  customPrice !== defaultRoomPrice;

                                return (
                                  <div
                                    key={room.id}
                                    onClick={() => {
                                      if (isSelectable) toggleBulkRoom(room.id);
                                    }}
                                    title={detailedStatus.tooltip}
                                    className={`relative rounded-xl border p-3 flex flex-col justify-between transition text-left ${
                                      isSelected
                                        ? "border-purple-600 bg-purple-50/50 ring-2 ring-purple-600 shadow-xs"
                                        : isSelectable
                                          ? "border-slate-200 hover:border-purple-300 hover:bg-slate-50/80 cursor-pointer"
                                          : `${detailedStatus.cardClass} cursor-not-allowed`
                                    }`}
                                  >
                                    <div>
                                      <div className="flex items-start justify-between gap-1.5">
                                        <div>
                                          <div className="flex items-center gap-1.5">
                                            <span className="text-base font-black text-slate-900">
                                              P.{getRoomNumber(room)}
                                            </span>
                                            <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded whitespace-nowrap">
                                              Tầng {room.floor || 1}
                                            </span>
                                          </div>
                                          <span
                                            className="text-xs text-slate-600 block truncate mt-0.5"
                                            title={room.type || "Tiêu chuẩn"}
                                          >
                                            {room.type || "Tiêu chuẩn"}
                                          </span>
                                        </div>
                                        <input
                                          type="checkbox"
                                          checked={isSelected}
                                          disabled={!isSelectable && !isSelected}
                                          onChange={() => toggleBulkRoom(room.id)}
                                          className="h-4 w-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer shrink-0 mt-0.5"
                                        />
                                      </div>

                                      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                                        <span className="text-slate-500 whitespace-nowrap">
                                          Trạng thái:
                                        </span>
                                        <span
                                          className={`px-1.5 py-0.5 rounded text-xs font-bold border whitespace-nowrap ${detailedStatus.badgeClass}`}
                                          title={detailedStatus.tooltip}
                                        >
                                          {detailedStatus.label}
                                        </span>
                                      </div>
                                    </div>

                                    <div className="mt-2.5 pt-2 border-t border-slate-200/70 text-xs">
                                      {isSelected ? (
                                        <div
                                          onClick={(e) => e.stopPropagation()}
                                          className="space-y-1"
                                        >
                                          <div className="flex items-center justify-between text-purple-900 font-bold">
                                            <span className="whitespace-nowrap">
                                              Giá đặt / đêm:
                                            </span>
                                            {isPriceCustomized && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  resetBulkRoomPrice(room.id)
                                                }
                                                className="text-xs text-purple-600 hover:text-purple-800 underline cursor-pointer whitespace-nowrap"
                                                title="Khôi phục giá mặc định"
                                              >
                                                Giá gốc
                                              </button>
                                            )}
                                          </div>
                                          <div className="relative flex items-center">
                                            <input
                                              type="text"
                                              inputMode="numeric"
                                              value={currentPrice === 0 ? "0" : formatPriceInput(currentPrice)}
                                              aria-label={`Giá phòng ${room.roomNumber} mỗi đêm`}
                                              onChange={(e) =>
                                                handleBulkRoomPriceChange(
                                                  room.id,
                                                  e.target.value,
                                                )
                                              }
                                              className="w-full text-xs font-bold text-purple-950 bg-white border border-purple-300 rounded-lg pl-2 pr-11 py-1.5 focus:border-purple-600 focus:ring-1 focus:ring-purple-600 outline-none"
                                              placeholder="0"
                                            />
                                            <span className="absolute right-2 text-xs font-semibold text-slate-500 pointer-events-none">
                                              đ/đêm
                                            </span>
                                          </div>
                                        </div>
                                      ) : (
                                        <div className="flex items-center justify-between text-slate-500">
                                          <span className="whitespace-nowrap">
                                            Giá gốc:
                                          </span>
                                          <span className="font-semibold text-slate-700 whitespace-nowrap">
                                            {roomBasePrice === 0 || defaultRoomPrice > 0
                                              ? `${formatMoney({ price: defaultRoomPrice, currency: "VND" })}/đêm`
                                              : "Chưa có giá"}
                                          </span>
                                        </div>
                                      )}

                                      {isPhysicallyOverdue ? (
                                        <div className="mt-1 text-xs text-amber-700 font-semibold flex items-center gap-1">
                                          <VsIcon
                                            name="warning"
                                            className="text-xs"
                                          />
                                          <span>Đang quá hạn trả hôm nay</span>
                                        </div>
                                      ) : null}
                                    </div>
                                  </div>
                                );
                              },
                            )}
                          </div>
                        )}

                        {/* Nightly Rates, Prebooked Services & Deposit at bottom of manual mode */}
                        <div className="mt-3.5 space-y-3 pb-2">
                          {renderBulkNightlyRatesSection()}
                          {renderBulkPrebookedServicesSection()}
                          {renderBulkDepositSection()}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Shared Modal Footer */}
                  <div className="px-5 sm:px-6 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div className="text-xs text-slate-600">
                      {bulkMode === "auto" ? (
                        (() => {
                          const total = Object.values(bulkRoomTypeCounts).reduce(
                            (a, b) => a + b,
                            0,
                          );
                          return total > 0 ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span>
                                Đã chọn <strong>{total}</strong> phòng ·{" "}
                                <strong>{bulkNightsCount}</strong> đêm
                                (Tiền phòng: <strong>{formatMoney({ price: bulkEstimatedRoomsTotal, currency: "VND" })}</strong>
                                {bulkEstimatedServicesTotal > 0 ? (
                                  <> · Phụ thu: <strong>{formatMoney({ price: bulkEstimatedServicesTotal, currency: "VND" })}</strong></>
                                ) : null})
                              </span>
                              <span className="font-bold text-purple-900 bg-purple-100/90 px-2.5 py-1 rounded-lg border border-purple-300">
                                Tổng tạm tính:{" "}
                                {formatMoney({
                                  price: bulkEstimatedTotalPrice,
                                  currency: "VND",
                                })}
                              </span>
                              {bulkDepositNumeric > 0 ? (
                                <span className="font-bold text-purple-900 bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-200">
                                  Tiền cọc: {formatMoney({ price: bulkDepositNumeric, currency: "VND" })}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <span>Vui lòng chọn số lượng phòng để tiếp tục.</span>
                          );
                        })()
                      ) : bulkSelectedRoomIds.size > 0 ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span>
                            Đã chọn <strong>{bulkSelectedRoomIds.size}</strong>{" "}
                            phòng · <strong>{bulkNightsCount}</strong> đêm
                            (Tiền phòng: <strong>{formatMoney({ price: bulkEstimatedRoomsTotal, currency: "VND" })}</strong>
                            {bulkEstimatedServicesTotal > 0 ? (
                              <> · Phụ thu: <strong>{formatMoney({ price: bulkEstimatedServicesTotal, currency: "VND" })}</strong></>
                            ) : null})
                          </span>
                          <span className="font-bold text-purple-900 bg-purple-100/90 px-2.5 py-1 rounded-lg border border-purple-300">
                            Tổng tạm tính:{" "}
                            {formatMoney({
                              price: bulkEstimatedTotalPrice,
                              currency: "VND",
                            })}
                          </span>
                          {bulkDepositNumeric > 0 ? (
                            <span className="font-bold text-purple-900 bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-200">
                              Tiền cọc: {formatMoney({ price: bulkDepositNumeric, currency: "VND" })}
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <span>Vui lòng chọn tối thiểu 1 phòng để tiếp tục.</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (!isBulkSubmitting) {
                            setIsBulkModalOpen(false);
                            setBulkCheckInImmediately(false);
                          }
                        }}
                        disabled={isBulkSubmitting}
                        className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-100 transition min-h-[42px] cursor-pointer"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        disabled={
                          isBulkSubmitting ||
                          !bulkLeadName.trim() ||
                          !bulkCheckInDate ||
                          !bulkCheckOutDate ||
                          bulkCheckInDate >= bulkCheckOutDate ||
                          (bulkMode === "auto"
                            ? bulkTotalAutoCount < 1 ||
                              bulkTotalAutoCount > 50 ||
                              hasOverallocatedRoomType
                            : bulkSelectedRoomIds.size < 1 ||
                              bulkSelectedRoomIds.size > 50)
                        }
                        className={
                          bulkCheckInImmediately
                            ? "px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-sm font-bold text-white shadow-sm hover:shadow transition min-h-[42px] cursor-pointer flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                            : "px-5 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-sm font-bold text-white shadow-sm hover:shadow transition min-h-[42px] cursor-pointer flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                        }
                      >
                        {isBulkSubmitting ? (
                          <>
                            <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                            <span>Đang xử lý...</span>
                          </>
                        ) : bulkCheckInImmediately ? (
                          <>
                            <VsIcon name="how_to_reg" className="text-base" />
                            <span>
                              Nhận phòng đoàn ngay (
                              {bulkMode === "auto" ? bulkTotalAutoCount : bulkSelectedRoomIds.size}{" "}
                              phòng)
                            </span>
                          </>
                        ) : bulkMode === "auto" ? (
                          <span>
                            Tự động gán & Đặt (
                            {bulkTotalAutoCount}{" "}
                            phòng)
                          </span>
                        ) : (
                          <span>
                            Xác nhận đặt ({bulkSelectedRoomIds.size} phòng)
                          </span>
                        )}
                      </button>
                      {canCheckInStay && !bulkCheckInImmediately ? (
                        <button
                          type="button"
                          onClick={(e) => submitBulkReservations(e, true)}
                          disabled={
                            isBulkSubmitting ||
                            !bulkLeadName.trim() ||
                            !bulkCheckInDate ||
                            !bulkCheckOutDate ||
                            bulkCheckInDate >= bulkCheckOutDate ||
                            (bulkMode === "auto"
                              ? bulkTotalAutoCount < 1 ||
                                bulkTotalAutoCount > 50 ||
                                hasOverallocatedRoomType
                              : bulkSelectedRoomIds.size < 1 ||
                                bulkSelectedRoomIds.size > 50)
                          }
                          className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-sm font-bold text-white shadow-sm hover:shadow transition min-h-[42px] cursor-pointer flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                          title="Tạo đặt trước và mở ngay giao diện làm thủ tục nhận phòng cho đoàn"
                        >
                          <VsIcon name="how_to_reg" className="text-base" />
                          <span>Đặt trước & Nhận phòng ngay</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </form>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Available Room Action Choice Modal */}
      {availableRoomChoice && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="available-room-modal-title"
              className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-900/60 backdrop-blur-xs p-4 sm:p-6"
              onClick={() => setAvailableRoomChoice(null)}
            >
              <div
                className="relative w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 sm:p-7 shadow-2xl transition-all animate-in fade-in zoom-in-95 my-auto"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Decorative ambient header background */}
                {(() => {
                  const modalResDetails =
                    getRoomReservationDetails(availableRoomChoice);
                  return (
                    <>
                      <div
                        className={`pointer-events-none absolute inset-x-0 top-0 h-28 overflow-hidden rounded-t-3xl ${
                          modalResDetails
                            ? "bg-gradient-to-b from-purple-50/80 to-transparent"
                            : "bg-gradient-to-b from-emerald-50/80 to-transparent"
                        }`}
                      />

                      {/* Header */}
                      <div className="relative flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-2xs ${
                              modalResDetails
                                ? "bg-purple-100 text-purple-800 border border-purple-200"
                                : "bg-emerald-100 text-emerald-800 border border-emerald-200"
                            }`}
                          >
                            <VsIcon
                              name={
                                modalResDetails
                                  ? "event_available"
                                  : "meeting_room"
                              }
                              className="text-2xl"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h2
                                id="available-room-modal-title"
                                className="vs-display text-2xl font-black text-slate-950"
                              >
                                Phòng {getRoomNumber(availableRoomChoice)}
                              </h2>
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                                  modalResDetails
                                    ? "bg-purple-100 text-purple-900 border-purple-300"
                                    : "bg-emerald-100 text-emerald-900 border-emerald-300"
                                }`}
                              >
                                {modalResDetails
                                  ? "Đã đặt trước"
                                  : "Sẵn sàng đón khách"}
                              </span>
                            </div>
                            <p className="text-sm font-semibold text-slate-600 mt-0.5">
                              {availableRoomChoice.type || "Tiêu chuẩn"} ·{" "}
                              {availableRoomChoice.floor
                                ? `Tầng ${availableRoomChoice.floor}`
                                : "Không gian nghỉ"}
                              {availableRoomChoice.price &&
                              Number(availableRoomChoice.price) > 0 ? (
                                <span className="ml-1.5 font-bold text-slate-900 whitespace-nowrap">
                                  ·{" "}
                                  {formatMoney({
                                    price: availableRoomChoice.price,
                                    currency: "VND",
                                  })}{" "}
                                  / đêm
                                </span>
                              ) : null}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setAvailableRoomChoice(null)}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                          title="Đóng"
                        >
                          <VsIcon name="close" className="text-xl" />
                        </button>
                      </div>
                    </>
                  );
                })()}

                {/* Action Choices */}
                <div className="relative mt-5 space-y-3">
                  {(() => {
                    const resDetails =
                      getRoomReservationDetails(availableRoomChoice);
                    if (!resDetails) return null;
                    return (
                      <div className="rounded-2xl border-2 border-purple-300 bg-purple-50/90 p-4 text-left transition-all shadow-xs mb-3">
                        <div className="flex items-start gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-700 text-white shadow-xs">
                            <VsIcon
                              name="event_available"
                              className="text-xl"
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <h4 className="text-sm font-black text-purple-950">
                              Phòng này đã có khách đặt trước:{" "}
                              {resDetails.guestDisplayName}
                            </h4>
                            <p className="mt-0.5 text-xs text-purple-800">
                              Thời gian nhận phòng dự kiến:{" "}
                              {formatDateTime(resDetails.plannedCheckInAt)}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                const target = availableRoomChoice;
                                setAvailableRoomChoice(null);
                                if (resDetails.arrival) {
                                  handleCheckInArrival(resDetails.arrival);
                                } else {
                                  handleCheckInReservationGeneric(
                                    target,
                                    resDetails,
                                  );
                                }
                              }}
                              className="mt-3 inline-flex items-center gap-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white px-4 py-2 text-xs font-black shadow-xs transition active:scale-[0.98] cursor-pointer"
                            >
                              <VsIcon name="login" className="text-base" />
                              <span>
                                Nhận phòng cho khách đặt trước này ngay
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {(() => {
                    const holdInfo = unassignedHoldByRoomId.get(
                      availableRoomChoice.id,
                    );
                    if (!holdInfo) return null;
                    const sampleNames = holdInfo.categoryUnassigned
                      .slice(0, 3)
                      .map((item) => cleanGuestDisplayName(item.guestDisplayName) || "Khách đặt trước")
                      .join(", ");
                    const extraCount = Math.max(0, holdInfo.totalHolds - 3);
                    return (
                      <div className="rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/90 p-3.5 text-left shadow-xs mb-3">
                        <div className="flex items-start gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-700 text-white shadow-xs">
                            <VsIcon name="event" className="text-lg" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <h4 className="text-sm font-black text-indigo-950 text-balance">
                              Phòng đang giữ suất cho {holdInfo.totalHolds} khách đặt trước chưa gán
                            </h4>
                            <p className="mt-0.5 text-xs text-indigo-900/90 text-pretty">
                              {sampleNames}
                              {extraCount > 0 ? ` và ${extraCount} khách khác` : ""}
                              {" · "}
                              {holdInfo.remainingFreeCount > 0
                                ? `Hạng phòng còn ${holdInfo.remainingFreeCount} phòng trống khác.`
                                : "Hạng phòng không còn phòng trống dự phòng."}
                              {" "}Bạn vẫn có thể nhận phòng bình thường bên dưới.
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Chọn thao tác cho phòng này
                  </p>

                  {/* Choice 1: Check-in (Walk-in) */}
                  {!isFutureDate && canManageStays ? (
                    <button
                      type="button"
                      onClick={() => {
                        const target = availableRoomChoice;
                        setAvailableRoomChoice(null);
                        openWalkIn(target);
                      }}
                      className="group flex w-full items-start gap-3.5 rounded-2xl border-2 border-emerald-200 bg-emerald-50/40 p-4 text-left transition-all hover:border-emerald-500 hover:bg-emerald-50/90 hover:shadow-md cursor-pointer"
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs transition-transform group-hover:scale-105">
                        <VsIcon name="login" className="text-xl" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-base font-black text-emerald-950 group-hover:text-emerald-900">
                            Nhận phòng ngay
                          </span>
                          <span className="rounded-lg bg-emerald-700 text-white px-2.5 py-0.5 text-xs font-bold">
                            Nhận ngay
                          </span>
                        </div>
                        <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                          Khách vãng lai đến nhận phòng trực tiếp. Mở giao diện
                          lưu trú và kích hoạt QR GuestOS ngay.
                        </p>
                      </div>
                    </button>
                  ) : null}

                  {/* Choice 2: Đặt trước (Reservation) */}
                  {canManageReservations ? (
                    <button
                      type="button"
                      onClick={() => {
                        const target = availableRoomChoice;
                        setAvailableRoomChoice(null);
                        openFutureReservationModal(target);
                      }}
                      className="group flex w-full items-start gap-3.5 rounded-2xl border-2 border-blue-200 bg-blue-50/40 p-4 text-left transition-all hover:border-blue-500 hover:bg-blue-50/90 hover:shadow-md cursor-pointer"
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white shadow-xs transition-transform group-hover:scale-105">
                        <VsIcon name="event" className="text-xl" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-base font-black text-blue-950 group-hover:text-blue-900">
                            Đặt phòng trước
                          </span>
                          <span className="rounded-lg bg-blue-700 text-white px-2.5 py-0.5 text-xs font-bold">
                            Đặt trước
                          </span>
                        </div>
                        <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                          Tạo lịch đặt phòng tương lai, thiết lập thời gian
                          check-in/out và thông tin khách đặt phòng.
                        </p>
                      </div>
                    </button>
                  ) : null}

                  {/* Choice 3: OTA Incoming (if any) */}
                  {(() => {
                    const ota = incomingOtaByRoomNumber.get(
                      getRoomNumber(availableRoomChoice).toUpperCase(),
                    );
                    if (!ota || !canManageStays) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          const target = availableRoomChoice;
                          setAvailableRoomChoice(null);
                          void handleOtaFastCheckIn(ota, target);
                        }}
                        className="group flex w-full items-start gap-3.5 rounded-2xl border-2 border-sky-300 bg-sky-50/50 p-4 text-left transition-all hover:border-sky-500 hover:bg-sky-50/90 hover:shadow-md cursor-pointer"
                      >
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-700 text-white shadow-xs transition-transform group-hover:scale-105">
                          <VsIcon name="book_online" className="text-xl" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-base font-black text-sky-950">
                              Nhận phòng cho khách OTA ({ota.otaName})
                            </span>
                            <span className="rounded-lg bg-sky-700 text-white px-2.5 py-0.5 text-xs font-bold">
                              Kênh OTA
                            </span>
                          </div>
                          <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                            Khách{" "}
                            <strong className="text-slate-900">
                              {ota.guestName}
                            </strong>{" "}
                            đã đặt trước từ {ota.otaName}.
                          </p>
                        </div>
                      </button>
                    );
                  })()}
                  {/* Choice 4: Đổi trạng thái phòng (Chuyển đang dọn / Khóa phòng) */}
                  {!isFutureDate && !isHousekeeping && canManageRooms ? (
                    <div className="pt-2 border-t border-slate-100">
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                        Điều chỉnh trạng thái phòng
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            const target = availableRoomChoice;
                            setAvailableRoomChoice(null);
                            void updateRoomStatus(target, "PROCESSING");
                          }}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-amber-300 bg-amber-50/80 hover:bg-amber-100 px-3 py-2.5 text-sm font-bold text-amber-900 transition cursor-pointer whitespace-nowrap"
                        >
                          Chuyển đang dọn
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = availableRoomChoice;
                            setAvailableRoomChoice(null);
                            void handleCreateScheduledRoomBlock(target);
                          }}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3 py-2.5 text-sm font-bold text-slate-900 transition cursor-pointer whitespace-nowrap"
                        >
                          Khóa theo ngày
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = availableRoomChoice;
                            setAvailableRoomChoice(null);
                            void toggleRoomBlocked(target);
                          }}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-rose-300 bg-rose-50/80 hover:bg-rose-100 px-3 py-2.5 text-sm font-bold text-rose-800 transition cursor-pointer whitespace-nowrap"
                        >
                          Khóa phòng ngay
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="mt-6 flex items-center justify-end border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setAvailableRoomChoice(null)}
                    className="px-5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-100 transition min-h-[44px] cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      <FrontDeskRoomDetailPanel
        isOpen={Boolean(selectedContextRoom)}
        onClose={() => {
          setSelectedContextRoom(null);
          if (returnToDailyMovements) {
            setReturnToDailyMovements(false);
            setIsDailyMovementsOpen(true);
          }
        }}
        hotelId={hotelId}
        room={
          selectedContextRoom && isFutureDate
            ? {
                ...selectedContextRoom,
                activeStay: null,
              }
            : selectedContextRoom
        }
        arrival={
          selectedContextRoom
            ? todayArrivalByRoomId.get(selectedContextRoom.id) ||
              (!isFutureDate ? overdueArrivalByRoomId.get(selectedContextRoom.id) : undefined) ||
              upcomingArrivalByRoomId.get(selectedContextRoom.id) ||
              null
            : null
        }
        businessDate={businessDate}
        isHousekeeping={isHousekeeping}
        onProcessingRoomAction={(r) => {
          setSelectedContextRoom(null);
          void handleProcessingRoomClick(r);
        }}
        onUpdateRoomStatus={
          !isHousekeeping && canManageRooms
            ? (r, targetStatus) => {
                setSelectedContextRoom(null);
                void updateRoomStatus(r, targetStatus);
              }
            : undefined
        }
        onToggleRoomBlocked={
          canManageRooms
            ? (r) => {
                setSelectedContextRoom(null);
                void toggleRoomBlocked(r);
              }
            : undefined
        }
        canViewBilling={canViewBilling}
        canCheckoutBilling={canCheckoutBilling}
        canManageStays={canManageStays}
        canCheckOutStay={canCheckOutStay}
        canCheckInStay={canCheckInStay}
        canCancelReservation={effectiveCanCancelReservation}
        onCancelReservationComplete={async () => {
          await Promise.all([refetch(), loadArrivals(arrivalsRange)]);
        }}
        onOpenQrPreview={(r) => {
          setRoomQrPreview({
            room: r,
            guestUrl: getGuestQrUrl(r, window.location.origin),
          });
        }}
        onExtendStay={(r) => {
          void handleExtendStayModal(r);
        }}
        onOpenFutureReservation={openFutureReservationModal}
        onCreateRoomBlock={
          canManageRooms
            ? (r) => {
                setSelectedContextRoom(null);
                void handleCreateScheduledRoomBlock(r);
              }
            : undefined
        }
        onReleaseRoomBlock={
          canManageRooms
            ? (r, block) => {
                void handleReleaseScheduledRoomBlock(r, block);
              }
            : undefined
        }
        onCheckInReservation={async (reservationId, arrival) => {
          const arr = arrival as HotelArrival | undefined;
          const targetRoom =
            selectedContextRoom ?? rooms.find((r) => r.id === arr?.roomId);
          if (!targetRoom) {
            await showWarningAlert(
              "Chưa gán phòng",
              "Vui lòng gán phòng cho khách trước khi làm thủ tục nhận phòng.",
            );
            return false;
          }
          setSelectedContextRoom(null);
          openUnifiedCheckInModal({
            room: targetRoom,
            reservationId,
            reservationCode: arr?.reservationCode,
            groupCode: arr?.groupCode || null,
            guestDisplayName: arr?.guestDisplayName,
            guestPhone: arr?.guestPhone || null,
            plannedCheckInAt: arr?.plannedCheckInAt,
            plannedCheckOutAt: arr?.plannedCheckOutAt,
            updatedAt: arr?.updatedAt,
          });
        }}
        triggerElementRef={activeTriggerRef}
      />

      <BookingConfirmationModal
        isOpen={confirmationModalState.isOpen}
        onClose={() => {
          setConfirmationModalState((prev) => ({ ...prev, isOpen: false }));
          if (returnToDailyMovements) {
            setReturnToDailyMovements(false);
            setIsDailyMovementsOpen(true);
          }
        }}
        hotelId={hotelId}
        mode={confirmationModalState.mode}
        reservationId={confirmationModalState.reservationId}
        groupCode={confirmationModalState.groupCode}
        autoPrint={confirmationModalState.autoPrint}
      />

      <DailyMovementsModal
        isOpen={isDailyMovementsOpen}
        onClose={() => setIsDailyMovementsOpen(false)}
        hotelId={hotelId}
        businessDate={businessDate}
        todayYmd={todayYmd}
        initialTab={dailyMovementsTab}
        rooms={rooms}
        arrivalsList={arrivalsList}
        onRefreshData={async () => {
          await Promise.all([refetch(), loadArrivals(arrivalsRange)]);
        }}
        onCheckInArrival={(arr) => {
          setIsDailyMovementsOpen(false);
          handleCheckInArrival(arr);
        }}
        onCheckInGroup={(code) => {
          setReturnToDailyMovements(true);
          setIsDailyMovementsOpen(false);
          openGroupCheckIn(code);
        }}
        onOpenGroupDetail={(code) => {
          setReturnToDailyMovements(true);
          setIsDailyMovementsOpen(false);
          setGroupOperationsCode(code);
          setIsGroupOperationsOpen(true);
        }}
        onPrintGroupConfirmation={(code) => {
          setReturnToDailyMovements(true);
          setIsDailyMovementsOpen(false);
          setConfirmationModalState({ isOpen: true, mode: "group", groupCode: code });
        }}
        onExtendStay={(r) => {
          setIsDailyMovementsOpen(false);
          void handleExtendStayModal(r);
        }}
        onOpenRoomDetail={(r) => {
          setReturnToDailyMovements(true);
          setIsDailyMovementsOpen(false);
          setSelectedContextRoom(r);
        }}
        onOpenArrivalDetail={(arr) => {
          setReturnToDailyMovements(true);
          setIsDailyMovementsOpen(false);
          setSelectedArrivalForDetail(arr);
        }}
        onPrintActiveStays={printActiveStayList}
        canCheckInStay={canCheckInStay}
        canCheckOutStay={canCheckOutStay}
        canManageReservations={canManageReservations}
        canViewBilling={canViewBilling}
        canCheckoutBilling={canCheckoutBilling}
      />

      <FrontDeskArrivalDetailPanel
        isOpen={Boolean(selectedArrivalForDetail)}
        onClose={() => {
          setSelectedArrivalForDetail(null);
          if (returnToDailyMovements) {
            setReturnToDailyMovements(false);
            setIsDailyMovementsOpen(true);
          }
        }}
        hotelId={hotelId}
        arrival={selectedArrivalForDetail}
        todayYmd={todayYmd}
        canCheckInStay={canCheckInStay}
        canManageReservations={canManageReservations}
        canOperateArrivals={Boolean(canManageReservations || canCheckInStay)}
        canViewBilling={canViewBilling}
        canCheckoutBilling={canCheckoutBilling}
        canCheckOutStay={canCheckOutStay}
        onCheckIn={(arr) => void handleCheckInArrival(arr)}
      />

      <EditReservationModal
        isOpen={Boolean(reassignReservation)}
        onClose={() => {
          setReassignReservation(null);
          setReassignOriginalRoom(null);
        }}
        hotelId={hotelId}
        reservation={
          reassignReservation
            ? {
                id: reassignReservation.id,
                reservationCode: reassignReservation.reservationCode,
                externalBookingCode: reassignReservation.externalBookingCode,
                guestDisplayName: reassignReservation.guestDisplayName,
                guestPhone: reassignReservation.guestPhone,
                guestCount: reassignReservation.guestCount,
                notes: reassignReservation.notes,
                roomId: reassignReservation.roomId,
                roomNumber: reassignReservation.room?.roomNumber,
                roomTypeName: reassignReservation.room?.type,
                plannedCheckInAt: reassignReservation.plannedCheckInAt,
                plannedCheckOutAt: reassignReservation.plannedCheckOutAt,
                nightlyRateSnapshot:
                  reassignReservation.nightlyRateSnapshot ?? reassignReservation.rate,
                roomSubtotal: reassignReservation.roomSubtotal,
                totalAmount: reassignReservation.totalAmount,
                expectedUpdatedAt: reassignReservation.updatedAt,
                status: reassignReservation.status,
                groupCode: reassignReservation.groupCode,
              }
            : null
        }
        availableRooms={rooms}
        canCancelReservation={effectiveCanCancelReservation}
        onCancelled={async () => {
          setReassignReservation(null);
          setReassignOriginalRoom(null);
          await Promise.all([refetch(), loadArrivals(arrivalsRange)]);
        }}
        onSuccess={async (updated) => {
          const targetRoom = reassignOriginalRoom;
          setReassignReservation(null);
          setReassignOriginalRoom(null);
          await invalidateHotelRealtimeQueries(queryClient, hotelId);
          await Promise.all([refetch(), loadArrivals(arrivalsRange)]);

          if (targetRoom) {
            const targetRoomNum = getRoomNumber(targetRoom);
            const resumeRes = await SwalVietSage.fire({
              title: "Đã đổi phòng đơn đặt trước!",
              html: `Đơn đặt của khách <strong>${escapeHtml(updated.guestDisplayName)}</strong> đã được chuyển sang phòng <strong>${escapeHtml(updated.room?.roomNumber || "mới")}</strong>.<br/><br/>Bạn có muốn tiếp tục gia hạn phòng <strong>${targetRoomNum}</strong> ngay bây giờ không?`,
              icon: "success",
              showCancelButton: true,
              confirmButtonText: "Tiếp tục gia hạn ngay",
              cancelButtonText: "Để sau",
              confirmButtonColor: "#059669",
              cancelButtonColor: "#64748b",
            });
            if (resumeRes.isConfirmed) {
              const freshRoom = rooms.find((r) => r.id === targetRoom.id) || targetRoom;
              void handleExtendStayModal(freshRoom);
            }
          }
        }}
      />

      <GroupOperationsDrawer
        isOpen={isGroupOperationsOpen}
        onClose={() => {
          setIsGroupOperationsOpen(false);
          setGroupOperationsCode(null);
          if (returnToDailyMovements) {
            setReturnToDailyMovements(false);
            setIsDailyMovementsOpen(true);
          }
        }}
        hotelId={hotelId}
        groupCode={groupOperationsCode}
        initialArrivals={arrivalsList}
        todayYmd={todayYmd}
        canOperateArrivals={Boolean(canManageReservations || canCheckInStay)}
        canCheckInStay={canCheckInStay}
        canCheckOutStay={canCheckOutStay}
        onSuccess={async () => {
          await invalidateHotelRealtimeQueries(queryClient, hotelId);
          await Promise.all([refetch(), loadArrivals(arrivalsRange)]);
        }}
      />

      {/* Group Arrivals List (Danh sách đoàn đặt trước + phân trang) Modal */}
      <GroupArrivalsListModal
        isOpen={isGroupListModalOpen}
        onClose={() => setIsGroupListModalOpen(false)}
        hotelId={hotelId}
        arrivals={groupArrivalsList}
        todayYmd={todayYmd}
        onSelectGroup={(code) => {
          setIsGroupListModalOpen(false);
          openGroupCheckIn(code);
        }}
        onDirectWalkInGroup={() => {
          setIsGroupListModalOpen(false);
          setGroupCheckInCode(null);
          setGroupCheckInRooms([]);
          setIsGroupCheckInWalkIn(true);
          setIsGroupCheckInOpen(true);
        }}
        onCreateBulkReservation={() => {
          setIsGroupListModalOpen(false);
          openBulkReservationModal({ checkInImmediately: false });
        }}
      />

      {/* Dedicated Group Check-in with CCCD/Passport Verification Modal */}
      {isGroupCheckInOpen && (groupCheckInCode || isGroupCheckInWalkIn) && (
        <GroupCheckInModal
          isOpen={isGroupCheckInOpen}
          onClose={() => {
            setIsGroupCheckInOpen(false);
            setGroupCheckInCode(null);
            setGroupCheckInRooms([]);
            setIsGroupCheckInWalkIn(false);
            if (returnToDailyMovements) {
              setReturnToDailyMovements(false);
              setIsDailyMovementsOpen(true);
            }
          }}
          hotelId={hotelId}
          groupCode={groupCheckInCode}
          isWalkIn={isGroupCheckInWalkIn}
          rooms={groupCheckInRooms}
          initialArrivals={groupArrivalsList}
          enabledFeatures={enabledFeatures}
          onSuccess={async () => {
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
            await Promise.all([refetch(), loadArrivals(arrivalsRange)]);
          }}
        />
      )}

      {tapeCheckoutTarget && (
        <RoomCheckoutSettlementModal
          isOpen
          onClose={() => setTapeCheckoutTarget(null)}
          hotelId={hotelId}
          room={tapeCheckoutTarget.room}
          stay={tapeCheckoutTarget.stay}
          onCheckoutSuccess={async () => {
            setTapeCheckoutTarget(null);
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
            await Promise.all([refetch(), loadArrivals(arrivalsRange)]);
          }}
        />
      )}
    </div>
  );
}
