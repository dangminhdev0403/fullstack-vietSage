"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { BookingSourceBadge } from "@/features/hotel-ops/components/booking-source-badge";
import { staffRoomsRepository } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import type { HotelArrival, UpdateReservationInput } from "@/features/hotel-ops/types/hotel-ops-contract";
import {
  formatFriendlyCheckInError,
  isEarlyCheckInError,
  isLateCheckInError,
} from "@/features/hotel-ops/utils/check-in-error";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import { PaymentMethodSplitInput } from "@/features/billing/components/payment-method-split-input";
import {
  createPaymentSplitState,
  resolvePaymentSplit,
  type PaymentSplitState,
} from "@/features/billing/utils/payment-split";
import {
  resolveReservationRoomConflict,
  type ReservationStayConflict,
} from "@/features/hotel-ops/utils/reservation-room-conflict";
import {
  formatVnDateInput,
  toDisplayVnDate,
  toIsoDate,
} from "@/features/local-biometric/components/check-in-workspace";
import {
  extractVietnamMinuteString,
  parseHotelDatetimeToIso,
  toVietnamDatetimeLocal,
  toVietnamYmd,
} from "@/libs/vietnam-temporal";
import {
  SwalVietSage,
  formatEarlyCheckInConfirmHtml,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
  showWarningAlert,
} from "@/libs/swal";
import { promptAndCancelReservation } from "@/features/hotel-ops/utils/cancel-reservation-action";

export type EditReservationModalProps = {
  isOpen: boolean;
  onClose: () => void;
  hotelId: string;
  reservation: {
    id: string;
    reservationCode?: string | null;
    externalBookingCode?: string | null;
    guestDisplayName: string;
    guestPhone?: string | null;
    guestCount?: number | null;
    notes?: string | null;
    roomId?: string | null;
    roomNumber?: string | null;
    roomTypeName?: string | null;
    plannedCheckInAt: string;
    plannedCheckOutAt: string;
    nightlyRateSnapshot?: number | string | null;
    rate?: number | string | null;
    roomSubtotal?: number | null;
    totalAmount?: number | null;
    expectedUpdatedAt?: string | null;
    status?: string | null;
    channel?: string | null;
    bookingChannel?: string | null;
    source?: string | null;
    sourcePartnerName?: string | null;
    groupCode?: string | null;
  } | null;
  availableRooms?: Array<{
    id: string;
    roomNumber?: string | null;
    type?: string | null;
    status?: string | null;
    price?: number | string | null;
    basePrice?: number | string | null;
  }>;
  conflictingStay?: ReservationStayConflict | null;
  onCheckOutConflictingStay?: (
    stayId: string,
    roomNumber: string,
  ) => void | Promise<void>;
  canCheckIn?: boolean;
  onCheckIn?: (updated: HotelArrival) => void | Promise<void>;
  canCheckOut?: boolean;
  onCheckOut?: () => void | Promise<void>;
  canCancelReservation?: boolean;
  onCancelled?: () => void | Promise<void>;
  onViewDetails?: () => void;
  onOpenGroupOperations?: (groupCode: string) => void;
  onSelectReservation?: (res: { id: string; reservationCode?: string | null; roomNumber?: string | null }) => void;
  onSuccess?: (updated: HotelArrival) => void | Promise<void>;
};

function formatReservationStatusMeta(status?: string | null): {
  label: string;
  badgeClass: string;
} {
  const normalized = (status || "").trim().toUpperCase();
  switch (normalized) {
    case "ARRIVAL_READY":
      return {
        label: "Sẵn sàng nhận phòng",
        badgeClass: "text-emerald-800 bg-emerald-50 border-emerald-200",
      };
    case "CONFIRMED":
      return {
        label: "Đã xác nhận",
        badgeClass: "text-blue-800 bg-blue-50 border-blue-200",
      };
    case "RESERVED":
      return {
        label: "Đã giữ chỗ",
        badgeClass: "text-indigo-800 bg-indigo-50 border-indigo-200",
      };
    case "PENDING":
      return {
        label: "Chờ xác nhận",
        badgeClass: "text-amber-800 bg-amber-50 border-amber-200",
      };
    case "CHECKED_IN":
    case "OCCUPIED":
      return {
        label: "Đang lưu trú",
        badgeClass: "text-emerald-900 bg-emerald-100 border-emerald-300",
      };
    case "OVERDUE":
      return {
        label: "Quá hạn trả phòng",
        badgeClass: "text-rose-900 bg-rose-100 border-rose-300",
      };
    case "CHECKED_OUT":
      return {
        label: "Đã trả phòng",
        badgeClass: "text-slate-700 bg-slate-100 border-slate-200",
      };
    case "CANCELLED":
      return {
        label: "Đã hủy",
        badgeClass: "text-rose-800 bg-rose-50 border-rose-200",
      };
    case "NO_SHOW":
      return {
        label: "Vắng mặt",
        badgeClass: "text-slate-700 bg-slate-100 border-slate-300",
      };
    default:
      return {
        label: "Đã đặt trước",
        badgeClass: "text-slate-700 bg-white border-slate-200",
      };
  }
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

function getVnDayOfWeek(isoDateStr?: string): string {
  if (!isoDateStr) return "";
  try {
    const raw = isoDateStr.split("T")[0];
    const parts = raw.split("-");
    if (parts.length !== 3) return "";
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(d.getTime())) return "";
    const days = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
    return days[d.getDay()] || "";
  } catch {
    return "";
  }
}

function addDaysToDate(baseDateStr: string, daysToAdd: number): string {
  if (!baseDateStr) return "";
  const raw = baseDateStr.split("T")[0];
  const parts = raw.split("-");
  if (parts.length !== 3) return "";
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const d = new Date(year, month, day + daysToAdd);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dt = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dt}`;
}

function calculateDiffNights(startIso?: string, endIso?: string): number {
  if (!startIso || !endIso) return 1;
  const d1 = new Date(startIso).getTime();
  const d2 = new Date(endIso).getTime();
  if (isNaN(d1) || isNaN(d2) || d2 <= d1) return 1;
  return Math.max(1, Math.round((d2 - d1) / (1000 * 60 * 60 * 24)));
}

function VnDateTimeInput({
  id,
  label,
  value,
  onChange,
  required,
  defaultTime = "14:00",
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (isoString: string) => void;
  required?: boolean;
  defaultTime?: string;
}) {
  const parseValue = (val: string) => {
    if (!val) return { dateStr: "", timeStr: defaultTime };
    const parts = val.split("T");
    const dateStr = parts[0] || "";
    let timeStr = defaultTime;
    if (parts[1]) {
      timeStr = parts[1].slice(0, 5);
    }
    return { dateStr, timeStr };
  };

  const initial = parseValue(value);
  const [dateText, setDateText] = useState(() => toDisplayVnDate(initial.dateStr));
  const [timeText, setTimeText] = useState(() => initial.timeStr);
  const pickerRef = useRef<HTMLInputElement>(null);

  const [previousValue, setPreviousValue] = useState(value);
  if (previousValue !== value) {
    setPreviousValue(value);
    const { dateStr, timeStr } = parseValue(value);
    setDateText(toDisplayVnDate(dateStr));
    setTimeText(timeStr);
  }

  const emitCombined = (nextDateText: string, nextTime: string) => {
    const isoDate = toIsoDate(nextDateText);
    if (isoDate) {
      const time = nextTime || defaultTime;
      onChange(`${isoDate}T${time}:00+07:00`);
    } else if (!nextDateText.trim()) {
      onChange("");
    }
  };

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const formatted = formatVnDateInput(e.target.value, dateText);
    setDateText(formatted);
    emitCombined(formatted, timeText);
  };

  const handleDateBlur = () => {
    const digitsOnly = dateText.replace(/\D/g, "");
    if (digitsOnly.length === 4 && Number(digitsOnly) >= 1900 && Number(digitsOnly) <= new Date().getFullYear()) {
      const year = Number(digitsOnly);
      const iso = `${year}-01-01`;
      setDateText(`01/01/${year}`);
      emitCombined(`01/01/${year}`, timeText);
      return;
    }
    const iso = toIsoDate(dateText);
    if (iso) {
      const display = toDisplayVnDate(iso);
      setDateText(display);
      emitCombined(display, timeText);
    } else if (!dateText.trim()) {
      setDateText("");
      emitCombined("", timeText);
    }
  };

  const handlePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const iso = e.target.value;
    if (iso) {
      const display = toDisplayVnDate(iso);
      setDateText(display);
      emitCombined(display, timeText);
    }
  };

  const handleTimeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = e.target.value;
    setTimeText(nextTime);
    emitCombined(dateText, nextTime);
  };

  const dayOfWeek = getVnDayOfWeek(toIsoDate(dateText));

  return (
    <div className="space-y-1.5 flex-1 min-w-0">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-xs font-bold text-slate-700 block">
          {label} {required && <span className="text-rose-600">*</span>}
        </label>
        {dayOfWeek && (
          <span className="text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200/60 px-2 py-0.5 rounded-md whitespace-nowrap">
            {dayOfWeek}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-[130px]">
          <input
            id={id}
            type="text"
            inputMode="numeric"
            maxLength={10}
            required={required}
            value={dateText}
            onChange={handleDateChange}
            onBlur={handleDateBlur}
            placeholder="dd/mm/yyyy"
            className="w-full rounded-xl border border-slate-300 bg-white pl-3 pr-8 py-2 text-xs sm:text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-hidden focus:ring-1 focus:ring-blue-700 transition"
          />
          <input
            ref={pickerRef}
            type="date"
            tabIndex={-1}
            value={toIsoDate(dateText) || ""}
            onChange={handlePickerChange}
            className="sr-only"
            aria-hidden="true"
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              try {
                pickerRef.current?.showPicker();
              } catch {
                pickerRef.current?.focus();
              }
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-700 transition cursor-pointer p-0.5"
            aria-label="Chọn ngày từ lịch"
            title="Mở lịch chọn ngày"
          >
            <VsIcon name="calendar_today" className="text-sm" />
          </button>
        </div>

        <div className="w-24 shrink-0">
          <input
            type="time"
            value={timeText}
            onChange={handleTimeChange}
            className="w-full rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-700 focus:outline-hidden focus:ring-1 focus:ring-blue-700 transition text-center"
            title="Giờ nhận / trả phòng"
          />
        </div>
      </div>
    </div>
  );
}

const QUICK_NIGHT_OPTIONS = [1, 2, 3, 4, 5, 7, 10, 14];
const QUICK_DEPOSIT_PERCENT_OPTIONS = [0, 20, 30, 50, 100];

export function EditReservationModal({
  isOpen,
  onClose,
  hotelId,
  reservation,
  availableRooms: propRooms,
  conflictingStay,
  onCheckOutConflictingStay,
  canCheckIn,
  onCheckIn,
  canCheckOut,
  onCheckOut,
  canCancelReservation = false,
  onCancelled,
  onViewDetails,
  onOpenGroupOperations,
  onSelectReservation,
  onSuccess,
}: EditReservationModalProps) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const descId = useId();
  const modalRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);

  // Form states
  const [guestDisplayName, setGuestDisplayName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [externalBookingCode, setExternalBookingCode] = useState("");
  const [guestCount, setGuestCount] = useState<number>(1);
  const [roomId, setRoomId] = useState<string>("");
  const [plannedCheckInAt, setPlannedCheckInAt] = useState("");
  const [plannedCheckOutAt, setPlannedCheckOutAt] = useState("");
  const [nightlyRate, setNightlyRate] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [depositAmountInput, setDepositAmount] = useState<string | null>(null);
  const [depositPercentInput, setDepositPercent] = useState<string | null>(null);
  const [depositInputMode, setDepositInputMode] = useState<"AMOUNT" | "PERCENT" | null>(null);
  const [depositSplit, setDepositSplit] = useState<PaymentSplitState>(() =>
    createPaymentSplitState("CASH"),
  );
  const [showRoomOverride, setShowRoomOverride] = useState(false);
  const [editScope, setEditScope] = useState<"SINGLE" | "GROUP">("SINGLE");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isMarkingRoomReady, setIsMarkingRoomReady] = useState(false);
  const [cleanedRoomIds, setCleanedRoomIds] = useState<string[]>([]);

  const [originalQuote, setOriginalQuote] = useState({
    checkInInstant: "",
    checkInLocal: "",
    checkOutInstant: "",
    checkOutLocal: "",
    rateInput: "",
  });
  const [isRateDirty, setIsRateDirty] = useState(false);

  const continuationBusyRef = useRef(false);
  const checkoutOpeningRef = useRef(false);
  const savedVersionRef = useRef<{ id: string; updatedAt: string | null | undefined } | null>(null);
  useEffect(() => {
    savedVersionRef.current = null;
  }, [isOpen, reservation?.id]);

  // Always query full rooms list when modal is open so we know live status & activeStay of every room
  const { data: roomsPage, dataUpdatedAt: roomsUpdatedAt, isPending: isPendingRooms, isFetching: isRefreshingRooms, isError: isRoomsError } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.allRooms.options(),
    enabled: Boolean(isOpen && hotelId),
    staleTime: 8_000,
  });
  const isLoadingRooms = isPendingRooms || isRefreshingRooms;

  useEffect(() => {
    queueMicrotask(() => setCleanedRoomIds([]));
  }, [roomsUpdatedAt]);

  // Query group arrivals if reservation has groupCode
  const { data: groupArrivalsData } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.groupArrivals.options(reservation?.groupCode ?? ""),
    enabled: Boolean(isOpen && reservation?.groupCode),
    staleTime: 5000,
  });

  const groupReservations = useMemo(() => {
    return groupArrivalsData || [];
  }, [groupArrivalsData]);

  const { data: bookingPaymentsPage } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.bookingPayments.options({
      reservationId: reservation?.id,
    }),
    enabled: Boolean(isOpen && reservation?.id),
    staleTime: 5000,
  });

  const paidDeposits = useMemo(() => {
    const items = bookingPaymentsPage?.items || [];
    return items.reduce(
      (acc, item) => {
        const val = Number(("receivedAmount" in item && (typeof item.receivedAmount === "number" || typeof item.receivedAmount === "string") ? item.receivedAmount : undefined) ?? item.amount ?? 0);
        acc.total += val;
        const method = (item.paymentMethod || "CASH").toUpperCase();
        if (method === "CASH") acc.cash += val;
        else if (method === "BANK_TRANSFER" || method === "QR") acc.bankTransfer += val;
        return acc;
      },
      { total: 0, cash: 0, bankTransfer: 0 },
    );
  }, [bookingPaymentsPage?.items]);

  const roomsList = useMemo(() => {
    const apiItems = roomsPage?.items || [];
    const apiById = new Map(apiItems.map((r) => [r.id, r]));
    if (propRooms && propRooms.length > 0) {
      const merged = propRooms.map((pr) => {
        const live = apiById.get(pr.id);
        return {
          id: pr.id,
          roomNumber: pr.roomNumber ?? live?.roomNumber,
          type: pr.type ?? live?.type,
          status: cleanedRoomIds.includes(pr.id)
            ? "AVAILABLE"
            : (live?.status ?? pr.status ?? "AVAILABLE"),
          price: pr.price ?? pr.basePrice ?? live?.price ?? live?.basePrice,
          basePrice: pr.basePrice ?? live?.basePrice,
          activeStay: live?.activeStay ?? null,
        };
      });
      const seenIds = new Set(merged.map((m) => m.id));
      for (const r of apiItems) {
        if (!seenIds.has(r.id)) {
          merged.push({
            id: r.id,
            roomNumber: r.roomNumber,
            type: r.type,
            status: cleanedRoomIds.includes(r.id) ? "AVAILABLE" : (r.status ?? ""),
            price: r.price ?? r.basePrice,
            basePrice: r.basePrice,
            activeStay: r.activeStay ?? null,
          });
        }
      }
      return merged;
    }
    return apiItems.map((r) => ({
      id: r.id,
      roomNumber: r.roomNumber,
      type: r.type,
      status: cleanedRoomIds.includes(r.id) ? "AVAILABLE" : (r.status ?? ""),
      price: r.price ?? r.basePrice,
      basePrice: r.basePrice,
      activeStay: r.activeStay ?? null,
    }));
  }, [propRooms, roomsPage?.items, cleanedRoomIds]);

  // Selected room object & live conflict detection
  const effectiveRoomId = roomId || reservation?.roomId || "";
  const selectedRoom = useMemo(() => {
    return roomsList.find((r) => r.id === effectiveRoomId);
  }, [roomsList, effectiveRoomId]);

  const selectedRoomNumber =
    selectedRoom?.roomNumber ||
    (effectiveRoomId === reservation?.roomId ? reservation?.roomNumber : "") ||
    effectiveRoomId;

  const selectedRoomTypeName =
    selectedRoom?.type ||
    (effectiveRoomId === reservation?.roomId ? reservation?.roomTypeName : "") ||
    "Tiêu chuẩn";

  const selectedRoomStatus = useMemo(() => {
    if (effectiveRoomId && cleanedRoomIds.includes(effectiveRoomId)) {
      return "AVAILABLE";
    }
    return (selectedRoom?.status || "").toUpperCase();
  }, [effectiveRoomId, cleanedRoomIds, selectedRoom?.status]);

  const effectiveConflictingStay = useMemo(() => {
    return resolveReservationRoomConflict({
      roomId: effectiveRoomId,
      reservationRoomId: reservation?.roomId,
      liveRoom: roomsPage?.items.find((room) => room.id === effectiveRoomId),
      fallbackStay: conflictingStay,
      checkInDate: plannedCheckInAt || reservation?.plannedCheckInAt,
      checkOutDate: plannedCheckOutAt || reservation?.plannedCheckOutAt,
    });
  }, [
    effectiveRoomId,
    reservation?.roomId,
    conflictingStay,
    roomsPage?.items,
    plannedCheckInAt,
    plannedCheckOutAt,
    reservation?.plannedCheckInAt,
    reservation?.plannedCheckOutAt,
  ]);

  const isCheckInTodayOrPast = useMemo(() => {
    const today = toVietnamYmd(new Date());
    const effectiveIn = plannedCheckInAt || reservation?.plannedCheckInAt;
    if (!effectiveIn) return true;
    const inYmd = effectiveIn.includes("T") ? effectiveIn.slice(0, 10) : effectiveIn;
    return Boolean(inYmd && inYmd <= today);
  }, [plannedCheckInAt, reservation?.plannedCheckInAt]);

  const isRoomOccupiedConflict = Boolean(
    effectiveRoomId &&
      (Boolean(effectiveConflictingStay) ||
        (isCheckInTodayOrPast && selectedRoomStatus === "OCCUPIED") ||
        selectedRoomStatus === "OVERDUE"),
  );

  const isRoomCleaningConflict = Boolean(
    effectiveRoomId &&
      !isRoomOccupiedConflict &&
      (selectedRoomStatus === "PROCESSING" ||
        selectedRoomStatus === "DIRTY" ||
        selectedRoomStatus === "CLEANING"),
  );

  // Clean available rooms for 1-click turnaround reassignment
  const { sameTypeCleanRooms, otherCleanRooms } = useMemo(() => {
    const targetTypeNorm = (reservation?.roomTypeName || selectedRoomTypeName || "")
      .trim()
      .toLowerCase();
    const same: typeof roomsList = [];
    const other: typeof roomsList = [];

    for (const r of roomsList) {
      if (r.id === effectiveRoomId) continue;
      const st = (r.status || "AVAILABLE").toUpperCase();
      if (st !== "AVAILABLE") continue;
      const rTypeNorm = (r.type || "").trim().toLowerCase();
      if (targetTypeNorm && rTypeNorm === targetTypeNorm) {
        same.push(r);
      } else {
        other.push(r);
      }
    }
    return { sameTypeCleanRooms: same, otherCleanRooms: other };
  }, [roomsList, effectiveRoomId, reservation?.roomTypeName, selectedRoomTypeName]);

  const baseRate = useMemo(() => {
    return Number(
      selectedRoom?.price ??
      selectedRoom?.basePrice ??
      reservation?.nightlyRateSnapshot ??
      reservation?.rate ??
      0
    );
  }, [selectedRoom, reservation]);

  // Sync state whenever reservation opens
  const [previousInput, setPreviousInput] = useState<{ isOpen: boolean; reservation: EditReservationModalProps["reservation"] } | null>(null);
  if (previousInput?.isOpen !== isOpen || previousInput?.reservation?.id !== reservation?.id) {
    setPreviousInput({ isOpen, reservation });
    if (isOpen && reservation) {
      setCleanedRoomIds([]);

    setGuestDisplayName(reservation.guestDisplayName || "");
    setGuestPhone(reservation.guestPhone || "");
    setExternalBookingCode(reservation.externalBookingCode || "");
    setGuestCount(reservation.guestCount ?? 1);
    setRoomId(reservation.roomId || "");
    const inLocal = toVietnamDatetimeLocal(reservation.plannedCheckInAt);
    const outLocal = toVietnamDatetimeLocal(reservation.plannedCheckOutAt);
    setPlannedCheckInAt(inLocal);
    setPlannedCheckOutAt(outLocal);

    const existingRate =
      reservation.nightlyRateSnapshot ??
      reservation.rate ??
      (reservation.roomSubtotal && reservation.plannedCheckInAt && reservation.plannedCheckOutAt
        ? Math.round(
            reservation.roomSubtotal /
              calculateDiffNights(reservation.plannedCheckInAt, reservation.plannedCheckOutAt),
          )
        : "");
    const rateStr = existingRate !== "" && existingRate !== null ? String(existingRate) : "";
    setOriginalQuote({
      checkInInstant: reservation.plannedCheckInAt || "",
      checkInLocal: inLocal,
      checkOutInstant: reservation.plannedCheckOutAt || "",
      checkOutLocal: outLocal,
      rateInput: rateStr,
    });
    setNightlyRate(rateStr);
    setIsRateDirty(false);
    setNotes(reservation.notes || "");
    setShowRoomOverride(false);
    setEditScope("SINGLE");
    setIsSubmitting(false);
    setIsCancelling(false);
    setDepositAmount(null);
    setDepositPercent(null);
    setDepositInputMode(null);
    setDepositSplit(createPaymentSplitState("CASH"));
    }
  }

  const nights = calculateDiffNights(plannedCheckInAt, plannedCheckOutAt);
  const numericRate = nightlyRate !== "" ? (Number(nightlyRate.replace(/\D/g, "")) || 0) : baseRate;
  const originalRoomTotal = reservation?.roomSubtotal;
  const originalTotal = reservation?.totalAmount;
  const hasRoomTotal = typeof originalRoomTotal === "number" && Number.isFinite(originalRoomTotal);
  const hasTotal = typeof originalTotal === "number" && Number.isFinite(originalTotal);
  const isQuoteUnchanged = !isRateDirty && nightlyRate === originalQuote.rateInput &&
    plannedCheckInAt.slice(0, 10) === originalQuote.checkInLocal.slice(0, 10) &&
    plannedCheckOutAt.slice(0, 10) === originalQuote.checkOutLocal.slice(0, 10);
  const estimatedRoomTotal = isQuoteUnchanged && hasRoomTotal ? originalRoomTotal : numericRate * nights;
  const extraTotal = hasTotal && hasRoomTotal ? originalTotal - originalRoomTotal : 0;
  const estimatedTotal = isQuoteUnchanged && hasTotal ? originalTotal : estimatedRoomTotal + extraTotal;

  const explicitPercent = Number(depositPercentInput);
  const depositAmount = depositInputMode === "PERCENT" && depositPercentInput !== "" &&
    depositPercentInput !== null && Number.isFinite(explicitPercent) && explicitPercent >= 0 && explicitPercent <= 100
    ? String(Math.round((estimatedTotal * explicitPercent) / 100))
    : depositAmountInput ?? (paidDeposits.total > 0 ? String(paidDeposits.total) : "");
  const defaultDepositPercent = estimatedTotal > 0 ? Math.round((paidDeposits.total / estimatedTotal) * 100) : 0;
  const depositPercent = depositPercentInput ?? (paidDeposits.total > 0 && defaultDepositPercent <= 100 ? String(defaultDepositPercent) : "");
  const numericDeposit = depositAmount ? Number(depositAmount.replace(/\D/g, "")) : paidDeposits.total;
  const remainingDue = Math.max(0, estimatedTotal - numericDeposit);

  // Focus trap and Escape key listener
  useEffect(() => {
    if (!isOpen) return;
    firstInputRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (SwalVietSage.isVisible()) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !reservation) return null;

  // Quick nights handler
  const handleApplyQuickNights = (n: number) => {
    if (!plannedCheckInAt) return;
    const inDate = plannedCheckInAt.split("T")[0];
    const newOutDate = addDaysToDate(inDate, n);
    const outTime = plannedCheckOutAt.split("T")[1]?.slice(0, 5) || "12:00";
    if (newOutDate) {
      setPlannedCheckOutAt(`${newOutDate}T${outTime}:00+07:00`);
    }
  };

  // Price adjustment handlers
  const handlePercentRateChange = (percentDelta: number) => {
    const anchor = baseRate > 0 ? baseRate : numericRate;
    if (anchor <= 0) return;
    const factor = 1 + percentDelta / 100;
    const newRate = Math.round((anchor * factor) / 1000) * 1000;
    setNightlyRate(String(Math.max(0, newRate)));
    setIsRateDirty(true);
  };

  const handleAmountRateChange = (amountDelta: number) => {
    const cur = typeof numericRate === "number" && numericRate >= 0 ? numericRate : baseRate;
    const newRate = Math.max(0, cur + amountDelta);
    setNightlyRate(String(newRate));
    setIsRateDirty(true);
  };

  const handleResetBaseRate = () => {
    if (baseRate > 0) {
      setNightlyRate(String(baseRate));
      setIsRateDirty(true);
    }
  };

  // Quick deposit percent handlers & auto calculation
  const handleApplyDepositPercent = (pct: number) => {
    setDepositInputMode("PERCENT");
    setDepositPercent(String(pct));
    if (pct === 0) {
      setDepositAmount("0");
      return;
    }
    if (estimatedTotal <= 0) return;
    const dep = Math.round((estimatedTotal * pct) / 100);
    setDepositAmount(String(dep));
  };

  const handleCustomDepositPercentChange = (valStr: string) => {
    setDepositInputMode("PERCENT");
    setDepositPercent(valStr);
    if (valStr === "") {
      setDepositAmount("");
      return;
    }
    const num = Number(valStr);
    if (!isNaN(num) && num >= 0 && num <= 100) {
      if (num === 0) {
        setDepositAmount("0");
        return;
      }
      if (estimatedTotal > 0) {
        const dep = Math.round((estimatedTotal * num) / 100);
        setDepositAmount(String(dep));
      }
    }
  };

  const handleDepositAmountChange = (rawText: string) => {
    setDepositInputMode("AMOUNT");
    const rawDigits = rawText.replace(/\D/g, "");
    setDepositAmount(rawDigits);
    if (estimatedTotal > 0 && rawDigits) {
      const num = Number(rawDigits);
      const pct = Math.round((num / estimatedTotal) * 100);
      setDepositPercent(pct >= 0 && pct <= 100 ? String(pct) : "");
    } else {
      setDepositPercent("");
    }
  };

  async function saveReservationCore(options?: {
    silentSuccessAlert?: boolean;
    overrideRoomId?: string;
  }): Promise<HotelArrival | null> {
    if (!reservation) return null;

    const trimmedName = guestDisplayName.trim();
    if (!trimmedName) {
      await showWarningAlert("Thiếu thông tin", "Vui lòng nhập họ và tên khách đại diện.");
      firstInputRef.current?.focus();
      return null;
    }

    if (!plannedCheckInAt || !plannedCheckOutAt) {
      await showWarningAlert("Thiếu thông tin", "Vui lòng chọn ngày nhận và trả phòng hợp lệ.");
      return null;
    }

    // Preserve untouched check-in/out instants exactly; use hotel timezone parse when intentionally edited
    const isCheckInUnchanged =
      Boolean(originalQuote.checkInInstant) &&
      extractVietnamMinuteString(plannedCheckInAt) === originalQuote.checkInLocal;

    const isCheckOutUnchanged =
      Boolean(originalQuote.checkOutInstant) &&
      extractVietnamMinuteString(plannedCheckOutAt) === originalQuote.checkOutLocal;

    const effectiveCheckInIso = isCheckInUnchanged
      ? originalQuote.checkInInstant
      : parseHotelDatetimeToIso(plannedCheckInAt) || new Date(plannedCheckInAt).toISOString();

    const effectiveCheckOutIso = isCheckOutUnchanged
      ? originalQuote.checkOutInstant
      : parseHotelDatetimeToIso(plannedCheckOutAt) || new Date(plannedCheckOutAt).toISOString();

    const checkInDate = new Date(effectiveCheckInIso);
    const checkOutDate = new Date(effectiveCheckOutIso);
    if (checkOutDate <= checkInDate) {
      await showWarningAlert("Lịch trình không hợp lệ", "Ngày trả phòng phải sau ngày nhận phòng.");
      return null;
    }

    const enteredDepositNum = depositAmount ? Number(depositAmount.replace(/\D/g, "")) : 0;
    const depositDelta = enteredDepositNum > paidDeposits.total ? enteredDepositNum - paidDeposits.total : 0;
    const depositSplitCheck =
      depositDelta > 0 ? resolvePaymentSplit(depositSplit, depositDelta, "VND") : null;
    if (depositSplitCheck && !depositSplitCheck.ok) {
      await showWarningAlert("Kiểm tra phân bổ tiền cọc", depositSplitCheck.error);
      return null;
    }

    const isRateEdited = isRateDirty || (nightlyRate.trim() !== originalQuote.rateInput.trim());
    const finalRoomId = (options?.overrideRoomId ?? roomId).trim() || null;

    setIsSubmitting(true);
    try {
      const payload: UpdateReservationInput = {
        guestDisplayName: trimmedName,
        guestPhone: guestPhone.trim() || null,
        externalBookingCode: externalBookingCode.trim() || null,
        guestCount: guestCount > 0 ? guestCount : 1,
        notes: notes.trim() || null,
        roomId: finalRoomId,
        plannedCheckInAt: effectiveCheckInIso,
        plannedCheckOutAt: effectiveCheckOutIso,
        startDate: toVietnamYmd(effectiveCheckInIso),
        endDate: toVietnamYmd(effectiveCheckOutIso),
        ...(isRateEdited
          ? {
              nightlyRateSnapshot:
                typeof numericRate === "number" && !isNaN(numericRate) && numericRate >= 0
                  ? numericRate
                  : null,
            }
          : {}),
        expectedUpdatedAt: (savedVersionRef.current?.id === reservation.id ? savedVersionRef.current.updatedAt : reservation.expectedUpdatedAt) || undefined,
      };

      const updated = await staffRoomsRepository.updateReservation(
        hotelId,
        reservation.id,
        payload,
      );

      savedVersionRef.current = { id: updated.id, updatedAt: updated.updatedAt };

      // If user chose to apply to the entire group
      if (editScope === "GROUP" && reservation.groupCode) {
        try {
          await staffRoomsRepository.updateGroupSharedFields(hotelId, reservation.groupCode, {
            groupName: trimmedName,
            leadGuestName: trimmedName,
            leadGuestPhone: guestPhone.trim() || null,
            notes: notes.trim() || null,
          });
        } catch (_grpErr) {
          // Silent swallow per hotel-ops failure containment
        }
      }

      // Record deposit if entered and higher than previously recorded DB deposit
      if (depositDelta > 0 && depositSplitCheck && depositSplitCheck.ok) {
        try {
          await staffRoomsRepository.createBookingPayment(hotelId, {
            reservationId: reservation.id,
            amount: depositDelta,
            receivedAmount: depositDelta,
            paymentMethod: depositSplitCheck.method === "OTHER" ? "MANUAL" : depositSplitCheck.method,
            ...(depositSplitCheck.splits ? { splits: depositSplitCheck.splits } : {}),
            paymentType: "DEPOSIT",
            intent: "DEPOSIT",
            notes: "Ghi nhận tiền cọc khi cập nhật đơn đặt phòng",
          });
        } catch (_payErr) {
          // Silent swallow per hotel-ops failure containment
        }
      }

      if (!options?.silentSuccessAlert) {
        await showSuccessAlert(
          "Đã lưu thay đổi",
          editScope === "GROUP" && reservation.groupCode
            ? `Đoàn #${reservation.groupCode}`
            : reservation.reservationCode ? `#${reservation.reservationCode}` : "",
        );
      }

      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      return updated;
    } catch (err) {
      await showErrorAlert(
        "Không thể lưu thay đổi",
        err instanceof Error ? err.message : "Đã có lỗi xảy ra khi cập nhật đơn đặt phòng.",
      );
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const updated = await saveReservationCore();
    if (updated) {
      await onSuccess?.(updated);
      onClose();
    }
  }

  async function handleOpenConflictingCheckout(stayId: string, roomNumber: string) {
    if (!onCheckOutConflictingStay || checkoutOpeningRef.current) return;
    checkoutOpeningRef.current = true;
    setIsSubmitting(true);
    try {
      await onCheckOutConflictingStay(stayId, roomNumber);
    } catch (err) {
      await showErrorAlert(
        "Không thể mở trả phòng",
        err instanceof Error ? err.message : "Vui lòng thử lại.",
      );
    } finally {
      checkoutOpeningRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleMarkRoomReadyInPlace(andCheckIn?: boolean) {
    if (!effectiveRoomId || isMarkingRoomReady || isSubmitting || isLoadingRooms || isRoomsError) return;
    setIsMarkingRoomReady(true);
    try {
      await staffRoomsRepository.markRoomReady(hotelId, effectiveRoomId, roomsPage?.items.find((r) => r.id === effectiveRoomId)?.updatedAt);
      setCleanedRoomIds((prev) =>
        prev.includes(effectiveRoomId) ? prev : [...prev, effectiveRoomId],
      );
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      if (andCheckIn && canCheckIn) {
        await handleExpressCheckIn({ skipCleaningPrompt: true });
      } else {
        await showSuccessAlert(
          "Phòng đã sẵn sàng",
          `Phòng ${selectedRoomNumber}`,
        );
      }
    } catch (err) {
      await showErrorAlert(
        "Không thể cập nhật trạng thái phòng",
        err instanceof Error ? err.message : "Đã có lỗi xảy ra khi xác nhận phòng sạch.",
      );
    } finally {
      setIsMarkingRoomReady(false);
    }
  }

  async function handleSaveAndCheckIn() {
    if (!canCheckIn || !onCheckIn || isSubmitting || isLoadingRooms || isRoomsError) return;
    if (isRoomOccupiedConflict) {
      if (effectiveConflictingStay && onCheckOutConflictingStay) {
        const ask = await showConfirmDialog({
          icon: "warning",
          title: `Phòng ${selectedRoomNumber} đang có khách`,
          text: `${effectiveConflictingStay.guestName} chưa trả phòng.`,
          confirmText: "Trả phòng khách cũ",
          cancelText: "Đổi phòng",
          reverseButtons: false,
        });
        if (ask.isConfirmed) {
          await handleOpenConflictingCheckout(
            effectiveConflictingStay.stayId,
            String(selectedRoomNumber),
          );
          return;
        }
        setShowRoomOverride(true);
        return;
      }
      setShowRoomOverride(true);
      await showWarningAlert(
        `Phòng ${selectedRoomNumber} đang có khách`,
        "Trả phòng khách cũ hoặc chọn phòng trống khác.",
      );
      return;
    }

    const updated = await saveReservationCore({ silentSuccessAlert: true });
    if (updated) {
      await onCheckIn(updated);
    }
  }

  async function handleExpressCheckIn(options?: { overrideRoomId?: string; skipCleaningPrompt?: boolean }) {
    if (continuationBusyRef.current) return;
    continuationBusyRef.current = true;
    try {
      await executeExpressCheckIn(options);
    } finally {
      continuationBusyRef.current = false;
    }
  }

  async function executeExpressCheckIn(options?: {
    overrideRoomId?: string;
    skipCleaningPrompt?: boolean;
  }) {
    if (!reservation || !canCheckIn || isSubmitting) return;
    if (isLoadingRooms || isRoomsError || !roomsPage) {
      await showWarningAlert("Chưa xác minh được phòng", "Vui lòng cập nhật trạng thái phòng trước khi nhận phòng.");
      return;
    }
    const targetRoomId =
      options?.overrideRoomId?.trim() || roomId.trim() || reservation.roomId || "";
    if (!targetRoomId) {
      await showWarningAlert(
        "Chưa phân bổ phòng",
        "Vui lòng chọn số phòng cụ thể trước khi thực hiện Nhận phòng nhanh 1 chạm.",
      );
      return;
    }

    const targetRoomObj = roomsList.find((r) => r.id === targetRoomId);
    if (!roomsPage.items.some((r) => r.id === targetRoomId)) {
      await showWarningAlert("Chưa xác minh được phòng", "Vui lòng cập nhật danh sách phòng trước khi tiếp tục.");
      return;
    }
    const displayRoomNumber =
      targetRoomObj?.roomNumber || reservation.roomNumber || targetRoomId;
    const targetStatus = (
      cleanedRoomIds.includes(targetRoomId)
        ? "AVAILABLE"
        : targetRoomObj?.status || ""
    ).toUpperCase();

    const targetHasOccupiedConflict =
      !options?.overrideRoomId && isRoomOccupiedConflict;

    if (targetHasOccupiedConflict || targetRoomObj?.activeStay || targetStatus === "OCCUPIED" || targetStatus === "OVERDUE") {
      if (effectiveConflictingStay && onCheckOutConflictingStay) {
        const ask = await showConfirmDialog({
          icon: "warning",
          title: `Phòng ${displayRoomNumber} đang có khách`,
          text: `${effectiveConflictingStay.guestName} chưa trả phòng.`,
          confirmText: "Trả phòng khách cũ",
          cancelText: "Đổi phòng",
          reverseButtons: false,
        });
        if (ask.isConfirmed) {
          await handleOpenConflictingCheckout(
            effectiveConflictingStay.stayId,
            String(displayRoomNumber),
          );
          return;
        }
        setShowRoomOverride(true);
        return;
      }

      setShowRoomOverride(true);
      await showWarningAlert(
        `Phòng ${displayRoomNumber} đang có khách`,
        "Trả phòng khách cũ hoặc chọn phòng trống khác.",
      );
      return;
    }

    if (
      !options?.skipCleaningPrompt &&
      (targetStatus === "PROCESSING" || targetStatus === "DIRTY" || targetStatus === "CLEANING")
    ) {
      const confirmClean = await showConfirmDialog({
        icon: "question",
        title: `Phòng ${displayRoomNumber} chờ dọn`,
        text: `Xác nhận đã sạch để nhận phòng cho ${guestDisplayName.trim() || reservation.guestDisplayName}.`,
        confirmText: "Đã sạch, nhận phòng",
        cancelText: "Hủy bỏ",
        reverseButtons: false,
      });
      if (!confirmClean.isConfirmed) return;
      try {
        await staffRoomsRepository.markRoomReady(hotelId, targetRoomId, roomsPage?.items.find((r) => r.id === targetRoomId)?.updatedAt);
        setCleanedRoomIds((prev) =>
          prev.includes(targetRoomId) ? prev : [...prev, targetRoomId],
        );
      } catch (cleanErr) {
        await showErrorAlert(
          "Không thể xác nhận phòng sạch",
          cleanErr instanceof Error ? cleanErr.message : "Đã có lỗi xảy ra khi mở khóa phòng chờ dọn.",
        );
        return;
      }
    }

    const updated = await saveReservationCore({
      silentSuccessAlert: true,
      overrideRoomId: options?.overrideRoomId,
    });
    if (!updated) return;

    const basePayload: Record<string, unknown> = {
      guestDisplayName: guestDisplayName.trim() || reservation.guestDisplayName,
      ...(guestPhone.trim() ? { guestPhone: guestPhone.trim() } : {}),
      ...(updated.plannedCheckOutAt
        ? { plannedCheckOutAt: updated.plannedCheckOutAt }
        : {}),
      expectedRoomId: targetRoomId,
      ...(updated.updatedAt ? { expectedUpdatedAt: updated.updatedAt } : {}),
    };

    setIsSubmitting(true);
    try {
      const resData = await staffRoomsRepository.checkInReservation(
        hotelId,
        reservation.id,
        basePayload,
      );
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await showSuccessAlert(
        `Đã nhận phòng P.${displayRoomNumber}`,
        `${guestDisplayName.trim() || reservation.guestDisplayName}${resData?.accessCode ? ` · Mã truy cập: ${resData.accessCode}` : ""}`,
      );
      await onSuccess?.({ ...updated, status: "CHECKED_IN" });
      onClose();
    } catch (err) {
      if (isEarlyCheckInError(err) || isLateCheckInError(err)) {
        const isEarly = isEarlyCheckInError(err);
        const warningConfirm = await showConfirmDialog({
          icon: "warning",
          title: isEarly ? "Nhận phòng sớm?" : "Nhận phòng muộn?",
          html: formatEarlyCheckInConfirmHtml({
            guestName: guestDisplayName.trim() || reservation.guestDisplayName,
            roomNumber: String(displayRoomNumber),
            scheduledDate: updated.plannedCheckInAt
              ? updated.plannedCheckInAt.slice(0, 10)
              : "Theo lịch hẹn",
            reservationCode: reservation.reservationCode ?? undefined,
            isEarly,
          }),
          confirmText: isEarly ? "Nhận phòng sớm" : "Nhận phòng muộn",
          cancelText: "Hủy bỏ",
          reverseButtons: false,
        });

        if (warningConfirm.isConfirmed) {
          try {
            const retryData = await staffRoomsRepository.checkInReservation(
              hotelId,
              reservation.id,
              {
                ...basePayload,
                ...(isEarly
                  ? { confirmEarlyCheckIn: true }
                  : { confirmLateCheckIn: true }),
              },
            );
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
            await showSuccessAlert(
              `Đã nhận phòng P.${displayRoomNumber}`,
              `${guestDisplayName.trim() || reservation.guestDisplayName}${retryData?.accessCode ? ` · Mã truy cập: ${retryData.accessCode}` : ""}`,
            );
            await onSuccess?.({ ...updated, status: "CHECKED_IN" });
            onClose();
            return;
          } catch (retryErr) {
            await invalidateHotelRealtimeQueries(queryClient, hotelId);
            await showErrorAlert(
              "Không thể nhận phòng nhanh",
              formatFriendlyCheckInError(retryErr),
            );
            return;
          }
        }
        return;
      }

      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await showErrorAlert(
        "Không thể nhận phòng nhanh",
        formatFriendlyCheckInError(err),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const normalizedResStatus = (reservation.status || "").trim().toUpperCase();
  const isReservationCancellable = Boolean(
    canCancelReservation &&
      reservation.id &&
      (!normalizedResStatus ||
        normalizedResStatus === "CONFIRMED" ||
        normalizedResStatus === "ARRIVAL_READY" ||
        normalizedResStatus === "RESERVED" ||
        normalizedResStatus === "PENDING"),
  );

  async function handleCancelReservation() {
    if (!reservation || !isReservationCancellable || isSubmitting || isCancelling) return;
    setIsCancelling(true);
    try {
      const cancelled = await promptAndCancelReservation({
        hotelId,
        reservationId: reservation.id,
        guestName: guestDisplayName.trim() || reservation.guestDisplayName,
        reservationCode: reservation.reservationCode,
        roomNumber: selectedRoomNumber || reservation.roomNumber || null,
        depositPaidAmount: bookingPaymentsPage ? paidDeposits.total : undefined,
        queryClient,
        onAfterCancel: onCancelled,
      });
      if (cancelled) {
        onClose();
      }
    } finally {
      setIsCancelling(false);
    }
  }

  const statusMeta = formatReservationStatusMeta(reservation.status);
  const hasQuickReceptionActions = Boolean(
    (canCheckIn && onCheckIn) ||
      (canCheckOut && onCheckOut) ||
      (reservation.groupCode && onOpenGroupOperations) ||
      onViewDetails,
  );

  // Rate difference badge calculation
  const rateDiffPercent =
    baseRate > 0 && numericRate !== baseRate
      ? Math.round(((numericRate - baseRate) / baseRate) * 100)
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5 md:p-6 animate-in fade-in duration-150"
      onClick={() => onClose()}
    >
      <div
        ref={modalRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl xl:max-w-6xl rounded-2xl bg-white shadow-2xl border border-slate-200 text-slate-900 overflow-hidden max-h-[calc(100dvh-1.5rem)] sm:max-h-[94dvh] flex flex-col animate-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between border-b border-slate-200 px-4 sm:px-6 py-3 bg-slate-50/90 shrink-0 gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="hidden sm:flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 text-blue-900 border border-blue-200">
              <VsIcon name="edit_calendar" className="text-xl" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id={titleId} className="text-base sm:text-lg font-black text-slate-900 text-balance">
                  Chỉnh sửa đơn đặt phòng
                </h2>
                {reservation.reservationCode && (
                  <span className="font-mono text-xs font-bold bg-white text-blue-900 border border-blue-200 px-2 py-0.5 rounded-md shadow-2xs">
                    #{reservation.reservationCode}
                  </span>
                )}
                <BookingSourceBadge bookingChannel={reservation.bookingChannel} />
                {reservation.channel && reservation.bookingChannel !== "VIETSAGE_BOOKING" && (
                  <span className="text-xs font-bold bg-indigo-50 text-indigo-900 border border-indigo-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                    {reservation.channel}
                  </span>
                )}
                {reservation.groupCode && (
                  <span className="text-xs font-bold bg-purple-50 text-purple-900 border border-purple-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                    Đoàn #{reservation.groupCode}
                  </span>
                )}
                {reservation.status && (
                  <span
                    className={`text-xs font-bold border px-2 py-0.5 rounded-md whitespace-nowrap ${statusMeta.badgeClass}`}
                  >
                    {statusMeta.label}
                  </span>
                )}
              </div>
              <p id={descId} className="text-xs text-slate-500 font-medium mt-0.5">
                {reservation.roomNumber
                  ? `Phòng ${reservation.roomNumber} (${reservation.roomTypeName || "Tiêu chuẩn"})`
                  : "Chưa phân bổ số phòng cụ thể"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onViewDetails && (
              <button
                type="button"
                onClick={onViewDetails}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer whitespace-nowrap shadow-2xs"
                title="Xem chi tiết lưu trú & dịch vụ"
              >
                <VsIcon name="receipt_long" className="text-sm text-slate-600" />
                <span>Chi tiết & Dịch vụ</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
              aria-label="Đóng"
            >
              <VsIcon name="close" className="text-base" />
            </button>
          </div>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {/* Thanh thao tác nhanh Lễ tân (Check-in / Check-out / Đoàn ngay trên đầu) */}
        {hasQuickReceptionActions && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-emerald-200/80 bg-emerald-50/60 px-4 sm:px-6 py-2.5 shrink-0">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-950">
              <VsIcon name="bolt" className="text-base text-emerald-700 shrink-0" />
              <span>
                Thao tác lễ tân nhanh{" "}
                {selectedRoomNumber ? `cho Phòng ${selectedRoomNumber}` : ""}:
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canCheckIn && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleExpressCheckIn()}
                    disabled={isSubmitting || isMarkingRoomReady}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 py-1.5 text-sm font-black text-white shadow-xs transition active:scale-[0.98] cursor-pointer disabled:opacity-50 whitespace-normal text-left"
                    title="Lưu thông tin hiện tại và chuyển trạng thái phòng sang Đang ở ngay lập tức (1 chạm)"
                  >
                    <VsIcon name="bolt" className="text-sm text-amber-300" />
                    <span>
                      {selectedRoomNumber
                        ? `Nhận phòng nhanh P.${selectedRoomNumber} (1 chạm)`
                        : "Nhận phòng nhanh (1 chạm)"}
                    </span>
                  </button>
                  {onCheckIn && (
                    <button
                      type="button"
                      onClick={() => void handleSaveAndCheckIn()}
                      disabled={isSubmitting || isMarkingRoomReady}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100 px-3 py-1.5 text-sm font-bold text-emerald-900 shadow-2xs transition active:scale-[0.98] cursor-pointer disabled:opacity-50 whitespace-normal text-left"
                      title="Lưu thông tin và mở cửa sổ quét CCCD / Hộ chiếu"
                    >
                      <VsIcon name="badge" className="text-sm text-emerald-700" />
                      <span>Nhận phòng & Quét CCCD</span>
                    </button>
                  )}
                </>
              )}

              {reservation.groupCode && onOpenGroupOperations && (
                <button
                  type="button"
                  onClick={() => {
                    const code = reservation.groupCode!.replace(/^#+/, "").trim();
                    onClose();
                    onOpenGroupOperations(code);
                  }}
                  disabled={isSubmitting}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 px-3.5 py-1.5 text-sm font-bold text-white shadow-xs transition active:scale-[0.98] cursor-pointer disabled:opacity-50 whitespace-normal text-left"
                >
                  <VsIcon name="groups" className="text-sm" />
                  <span>Check-in / Quản lý đoàn #{reservation.groupCode}</span>
                </button>
              )}

              {canCheckOut && onCheckOut && (
                <button
                  type="button"
                  onClick={onCheckOut}
                  disabled={isSubmitting}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 px-3.5 py-1.5 text-sm font-black text-white shadow-xs transition active:scale-[0.98] cursor-pointer disabled:opacity-50 whitespace-normal text-left"
                >
                  <VsIcon name="payments" className="text-sm" />
                  <span>Trả phòng</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Khung Điều phối Nhanh Xung đột Phòng đang ở / Chờ dọn (Turnaround & Conflict Resolution) */}
        {isRoomOccupiedConflict && (
          <div className="border-b border-rose-200 bg-rose-50/90 px-4 sm:px-6 py-3 shrink-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-rose-950">
                <VsIcon name="warning" className="text-base text-rose-600 shrink-0" />
                <span className="text-pretty">
                  Phòng <strong>P.{selectedRoomNumber}</strong> đang có khách lưu trú{" "}
                  {effectiveConflictingStay?.guestName ? (
                    <>
                      (<strong>{effectiveConflictingStay.guestName}</strong>
                      {effectiveConflictingStay.endDate
                        ? ` · Trả dự kiến: ${toDisplayVnDate(effectiveConflictingStay.endDate.slice(0, 10))}`
                        : ""}
                      )
                    </>
                  ) : null}{" "}
                  chưa làm thủ tục trả phòng.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {effectiveConflictingStay?.stayId && onCheckOutConflictingStay && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleOpenConflictingCheckout(
                        effectiveConflictingStay.stayId,
                        String(selectedRoomNumber),
                      )
                    }
                    disabled={isSubmitting || isLoadingRooms || isRoomsError}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 px-3 py-1.5 text-sm font-black text-white shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-normal text-left"
                    title="Mở quyết toán & trả phòng cho khách đang ở để giải phóng phòng này"
                  >
                    <VsIcon name="payments" className="text-sm" />
                    <span>Trả phòng khách cũ P.{selectedRoomNumber} ngay</span>
                  </button>
                )}

                {(sameTypeCleanRooms[0] || otherCleanRooms[0]) && canCheckIn && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = sameTypeCleanRooms[0] || otherCleanRooms[0];
                      if (target) {
                        setRoomId(target.id);
                        void handleExpressCheckIn({ overrideRoomId: target.id });
                      }
                    }}
                    disabled={isSubmitting}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-sm font-black text-white shadow-xs transition active:scale-[0.98] cursor-pointer whitespace-normal text-left"
                    title="Đổi sang phòng trống sẵn sàng và hoàn tất nhận phòng trong 1 chạm"
                  >
                    <VsIcon name="swap_horiz" className="text-sm text-amber-300" />
                    <span>
                      Đổi sang P.{(sameTypeCleanRooms[0] || otherCleanRooms[0])?.roomNumber} & Nhận phòng ngay
                    </span>
                  </button>
                )}
              </div>
            </div>

            {(sameTypeCleanRooms.length > 0 || otherCleanRooms.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-rose-200/70">
                <span className="text-sm font-bold text-rose-900 mr-1">
                  Đổi nhanh sang phòng trống sẵn sàng (1 chạm):
                </span>
                {sameTypeCleanRooms.slice(0, 6).map((rm) => (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() => setRoomId(rm.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-900 shadow-2xs transition cursor-pointer whitespace-normal text-left"
                    title={`Đổi sang Phòng ${rm.roomNumber} (${rm.type || "Cùng hạng"} - Đang trống)`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                    <span>P.{rm.roomNumber} (Cùng hạng)</span>
                  </button>
                ))}
                {otherCleanRooms.slice(0, 4).map((rm) => (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() => setRoomId(rm.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-sm font-semibold text-slate-800 shadow-2xs transition cursor-pointer whitespace-normal text-left"
                    title={`Đổi sang Phòng ${rm.roomNumber} (${rm.type || "Khác hạng"} - Đang trống)`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    <span>
                      P.{rm.roomNumber} {rm.type ? `· ${rm.type}` : ""}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {isRoomCleaningConflict && (
          <div className="border-b border-amber-200 bg-amber-50/90 px-4 sm:px-6 py-3 shrink-0 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
              <VsIcon name="cleaning_services" className="text-base text-amber-700 shrink-0" />
              <span className="text-pretty">
                Phòng <strong>P.{selectedRoomNumber}</strong> khách cũ vừa trả, đang ở trạng thái{" "}
                <strong>Chờ dọn phòng</strong>.
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canCheckIn && (
                <button
                  type="button"
                  onClick={() => void handleMarkRoomReadyInPlace(true)}
                  disabled={isSubmitting || isMarkingRoomReady}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-sm font-black text-white shadow-xs transition active:scale-[0.98] cursor-pointer disabled:opacity-50 whitespace-normal text-left"
                >
                  <VsIcon name="bolt" className="text-sm text-amber-300" />
                  <span>
                    {isMarkingRoomReady
                      ? "Đang xử lý..."
                      : `Xác nhận P.${selectedRoomNumber} sạch & Nhận phòng ngay`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleMarkRoomReadyInPlace(false)}
                disabled={isSubmitting || isMarkingRoomReady}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-amber-300 bg-white hover:bg-amber-100 px-3 py-1.5 text-sm font-bold text-amber-950 shadow-2xs transition cursor-pointer disabled:opacity-50 whitespace-normal text-left"
              >
                <VsIcon name="check_circle" className="text-sm text-emerald-700" />
                <span>Xác nhận P.{selectedRoomNumber} đã sạch</span>
              </button>
            </div>
          </div>
        )}

        {/* Form Body */}
          <div className="p-4 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Cột 1: Thông tin khách hàng, Phòng lưu trú & Đoàn khách (lg:col-span-5) */}
            <div className="lg:col-span-5 flex flex-col space-y-4">
              {/* Box 1: Khách hàng & Phòng lưu trú */}
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/40 p-4 sm:p-5 space-y-3.5 shadow-2xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <VsIcon name="person" className="text-sm text-blue-700" />
                    <span>{reservation.groupCode ? "Thông tin khách / Trưởng đoàn" : "Thông tin khách đại diện"}</span>
                  </h3>
                  {reservation.status && (
                    <span
                      className={`text-xs font-bold border px-2 py-0.5 rounded-md whitespace-nowrap ${statusMeta.badgeClass}`}
                    >
                      {statusMeta.label}
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">
                    {reservation.groupCode ? "Tên đoàn / Trưởng đoàn" : "Họ và tên khách"} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    ref={firstInputRef}
                    type="text"
                    required
                    value={guestDisplayName}
                    onChange={(e) => setGuestDisplayName(e.target.value)}
                    placeholder="VD: Nguyễn Văn An"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-hidden focus:ring-1 focus:ring-blue-700 transition"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      Số điện thoại
                    </label>
                    <input
                      type="tel"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      placeholder="VD: 0901234567"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-hidden focus:ring-1 focus:ring-blue-700 transition"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      Số lượng khách
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={guestCount}
                      onChange={(e) => setGuestCount(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-900 focus:border-blue-700 focus:outline-hidden focus:ring-1 focus:ring-blue-700 transition"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-reservation-external-code" className="text-xs font-bold text-slate-700 block">
                    Mã online
                  </label>
                  <input
                    id="edit-reservation-external-code"
                    type="text"
                    value={externalBookingCode}
                    onChange={(e) => setExternalBookingCode(e.target.value)}
                    placeholder="VD: BK-778899"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-hidden focus:ring-1 focus:ring-blue-700 transition"
                  />
                </div>

                {/* Phòng lưu trú (Chuẩn tinh gọn: Hiển thị trạng thái + đổi tại check-in) */}
                <div
                  className={`rounded-xl border p-3 space-y-2 shadow-2xs ${
                    isRoomOccupiedConflict
                      ? "border-rose-300 bg-rose-50/40"
                      : isRoomCleaningConflict
                        ? "border-amber-300 bg-amber-50/40"
                        : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <VsIcon name="meeting_room" className="text-sm text-blue-700" />
                      <span>Phòng lưu trú</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-black text-blue-900 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md whitespace-nowrap">
                        {selectedRoomNumber
                          ? `Phòng ${selectedRoomNumber} (${selectedRoomTypeName})`
                          : "Chưa phân bổ cụ thể"}
                      </span>
                      {effectiveRoomId && (
                        isRoomOccupiedConflict ? (
                          <span className="text-xs font-bold text-rose-800 bg-rose-100 border border-rose-300 px-2 py-0.5 rounded-md whitespace-nowrap">
                            Đang có khách
                          </span>
                        ) : isRoomCleaningConflict ? (
                          <span className="text-xs font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md whitespace-nowrap">
                            Chờ dọn
                          </span>
                        ) : (
                          <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                            {isLoadingRooms || isRoomsError || !selectedRoom ? "Chưa xác minh" : selectedRoomStatus === "AVAILABLE" ? "Trống sẵn sàng" : "Chưa sẵn sàng"}
                          </span>
                        )
                      )}
                    </div>
                  </div>

                  {roomId && reservation.roomId && roomId !== reservation.roomId && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/90 px-2.5 py-1.5 text-xs text-emerald-950">
                      <span className="font-bold">
                        Đã chọn đổi: P.{reservation.roomNumber} ➔ P.{selectedRoomNumber}
                      </span>
                      {canCheckIn && (
                        <button
                          type="button"
                          onClick={() => void handleExpressCheckIn({ overrideRoomId: roomId })}
                          disabled={isSubmitting}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-xs font-black text-white shadow-2xs transition cursor-pointer whitespace-nowrap"
                        >
                          <VsIcon name="bolt" className="text-xs text-amber-300" />
                          <span>Lưu & Nhận P.{selectedRoomNumber} ngay</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-slate-500 font-medium pt-1 border-t border-slate-100">
                    <span className="flex items-center gap-1 text-slate-500">
                      <VsIcon name="info" className="text-xs text-blue-600 shrink-0" />
                      <span>Đổi phòng linh hoạt khi Check-in hoặc kéo thả Tape Chart</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowRoomOverride((prev) => !prev)}
                      className="text-xs font-bold text-blue-700 hover:text-blue-900 hover:underline transition cursor-pointer whitespace-nowrap"
                    >
                      {showRoomOverride ? "Ẩn đổi phòng" : "Đổi phòng..."}
                    </button>
                  </div>

                  {(showRoomOverride || isRoomOccupiedConflict || isRoomCleaningConflict) && (
                    <div className="pt-2 border-t border-slate-100 animate-in fade-in duration-150 space-y-1.5">
                      <label htmlFor="edit-reservation-room-select" className="text-xs font-semibold text-slate-600 block">
                        Chọn phòng khác (ưu tiên phòng trống cùng hạng):
                      </label>
                      <select
                        id="edit-reservation-room-select"
                        value={roomId}
                        onChange={(e) => {
                          const chosenId = e.target.value;
                          setRoomId(chosenId);
                        }}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-700 focus:outline-hidden focus:ring-1 focus:ring-blue-700 transition cursor-pointer"
                      >
                        <option value="">— Chưa gán phòng cụ thể —</option>
                        {reservation.roomId && !roomsList.some((r) => r.id === reservation.roomId) ? (
                          <option value={reservation.roomId}>
                            Phòng {reservation.roomNumber || reservation.roomId} (Phòng hiện tại)
                          </option>
                        ) : null}
                        {roomsList.map((room) => {
                          const st = (room.status || "AVAILABLE").toUpperCase();
                          const statusLabel =
                            st === "AVAILABLE"
                              ? "Trống sẵn sàng"
                              : st === "OCCUPIED" || st === "OVERDUE"
                                ? "Đang có khách"
                                : st === "PROCESSING" || st === "DIRTY" || st === "CLEANING"
                                  ? "Chờ dọn"
                                  : st;
                          return (
                            <option key={room.id} value={room.id}>
                              Phòng {room.roomNumber} [{statusLabel}]
                              {room.type ? ` · ${room.type}` : ""}{" "}
                              {room.price ? `(${formatVnd(room.price)}/đêm)` : ""}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Box 2 (Nếu là đoàn khách): Thông tin đoàn khách */}
              {reservation.groupCode && (
                <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-4 space-y-3 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-purple-200/80">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-200 text-purple-900">
                        <VsIcon name="groups" className="text-base" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-wider text-purple-950 flex items-center gap-1.5">
                          <span>Đoàn khách #{reservation.groupCode}</span>
                        </h4>
                        <span className="text-xs font-semibold text-purple-800">
                          {groupReservations.length > 0 ? `${groupReservations.length} phòng trong đoàn` : "Đơn thuộc đoàn khách"}
                        </span>
                      </div>
                    </div>
                    {onOpenGroupOperations && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenGroupOperations(reservation.groupCode!);
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-800 hover:text-purple-950 bg-white border border-purple-300 hover:bg-purple-100 px-3 py-1.5 rounded-lg shadow-2xs transition cursor-pointer whitespace-nowrap"
                      >
                        <VsIcon name="open_in_new" className="text-xs" />
                        <span>Quản lý cả đoàn</span>
                      </button>
                    )}
                  </div>

                  {/* Interactive Room chips in the group */}
                  {groupReservations.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-xs font-bold text-purple-900 block">
                        Các phòng thuộc đoàn (nhấn để chuyển phòng):
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {groupReservations.map((item) => {
                          const isCurrent = item.id === reservation.id;
                          const rNum = item.assignedRoomNumber || item.room?.roomNumber || "Chưa xếp";
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                if (!isCurrent && onSelectReservation) {
                                  onSelectReservation({
                                    id: item.id,
                                    reservationCode: item.reservationCode,
                                    roomNumber: rNum,
                                  });
                                }
                              }}
                              disabled={isCurrent}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                                isCurrent
                                  ? "bg-purple-700 text-white shadow-xs ring-2 ring-purple-300 cursor-default"
                                  : "bg-white hover:bg-purple-100 text-purple-900 border border-purple-200"
                              }`}
                            >
                              P.{rNum} {isCurrent && "★"}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Scope selector */}
                  <div className="space-y-1.5 pt-2 border-t border-purple-200/80">
                    <span className="text-xs font-bold text-purple-900 block">
                      Phạm vi áp dụng khi lưu:
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <label
                        className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition ${
                          editScope === "SINGLE"
                            ? "border-purple-600 bg-white shadow-2xs text-purple-950 font-bold"
                            : "border-purple-200/60 bg-purple-50/50 text-purple-900 font-medium"
                        }`}
                      >
                        <input
                          type="radio"
                          name="edit-scope"
                          checked={editScope === "SINGLE"}
                          onChange={() => setEditScope("SINGLE")}
                          className="text-purple-700 focus:ring-purple-700"
                        />
                        <span>Chỉ sửa phòng này (P.{reservation.roomNumber || ""})</span>
                      </label>

                      <label
                        className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition ${
                          editScope === "GROUP"
                            ? "border-purple-600 bg-white shadow-2xs text-purple-950 font-bold"
                            : "border-purple-200/60 bg-purple-50/50 text-purple-900 font-medium"
                        }`}
                      >
                        <input
                          type="radio"
                          name="edit-scope"
                          checked={editScope === "GROUP"}
                          onChange={() => setEditScope("GROUP")}
                          className="text-purple-700 focus:ring-purple-700"
                        />
                        <span>Cập nhật cho cả đoàn ({groupReservations.length} phòng)</span>
                      </label>
                    </div>
                    {editScope === "GROUP" && (
                      <p className="text-xs text-purple-900 font-medium pt-1">
                        💡 Tên trưởng đoàn, SĐT, ghi chú sẽ được đồng bộ cập nhật cho toàn bộ {groupReservations.length} phòng của đoàn.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Box 3 (hoặc Box 2 nếu khách lẻ): Ghi chú & Yêu cầu lưu trú */}
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/40 p-4 sm:p-5 flex-1 flex flex-col space-y-3.5 shadow-2xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <VsIcon name="edit_note" className="text-sm text-blue-700" />
                    <span>Ghi chú / Yêu cầu lưu trú</span>
                  </h3>
                  {reservation.channel && (
                    <span className="text-xs font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                      Kênh: {reservation.channel}
                    </span>
                  )}
                </div>

                <div className="flex-1 flex flex-col space-y-1.5">
                  <textarea
                    rows={4}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="VD: Khách yêu cầu tầng cao, đón khách lúc 15:00, xuất hóa đơn công ty..."
                    className="w-full flex-1 min-h-[110px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-hidden focus:ring-1 focus:ring-blue-700 transition resize-none"
                  />
                </div>
              </div>
            </div>

            {/* Cột 2: Lịch trình, Giá phòng & Đặt cọc (lg:col-span-7) */}
            <div className="lg:col-span-7 space-y-4">
              {/* Khối Lịch trình lưu trú */}
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/40 p-4 sm:p-5 space-y-3.5 shadow-2xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <VsIcon name="calendar_month" className="text-sm text-blue-700" />
                    <span>Lịch lưu trú ({nights} đêm)</span>
                  </h3>
                  <span className="text-xs font-bold text-slate-600 bg-white border border-slate-200 px-2.5 py-0.5 rounded-full shadow-2xs">
                    {nights} đêm lưu trú
                  </span>
                </div>

                {/* Nhận phòng & Trả phòng */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <VnDateTimeInput
                    id="edit-res-checkin"
                    label="Nhận phòng dự kiến"
                    required
                    value={plannedCheckInAt}
                    onChange={(iso) => setPlannedCheckInAt(iso)}
                    defaultTime="14:00"
                  />

                  <VnDateTimeInput
                    id="edit-res-checkout"
                    label="Trả phòng dự kiến"
                    required
                    value={plannedCheckOutAt}
                    onChange={(iso) => setPlannedCheckOutAt(iso)}
                    defaultTime="12:00"
                  />
                </div>

                {/* Dải nút chọn nhanh số đêm (Quick Night Pills) */}
                <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
                  <span className="text-xs font-bold text-slate-600 block">
                    Chọn nhanh số đêm tính từ ngày nhận:
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_NIGHT_OPTIONS.map((n) => {
                      const isActive = nights === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          onClick={() => handleApplyQuickNights(n)}
                          className={`px-3 py-1 text-xs rounded-lg transition cursor-pointer whitespace-nowrap ${
                            isActive
                              ? "bg-blue-600 text-white font-bold shadow-xs ring-2 ring-blue-200"
                              : "bg-white hover:bg-slate-100 text-slate-700 font-semibold border border-slate-300"
                          }`}
                        >
                          {n} đêm
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Khối Đơn giá phòng & Tùy chọn tăng giảm */}
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/40 p-4 sm:p-5 space-y-3.5 shadow-2xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <VsIcon name="payments" className="text-sm text-blue-700" />
                    <span>Đơn giá phòng mỗi đêm</span>
                  </h3>
                  {baseRate > 0 && (
                    <button
                      type="button"
                      onClick={handleResetBaseRate}
                      className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:text-blue-900 bg-white border border-blue-200 hover:bg-blue-50 px-2 py-0.5 rounded-md transition cursor-pointer shadow-2xs"
                    >
                      <VsIcon name="restart_alt" className="text-xs" />
                      <span>Giá gốc: {formatVnd(baseRate)}</span>
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="relative">
                    <input
                      type="text"
                      value={
                        nightlyRate !== ""
                          ? (nightlyRate === "0" ? "0" : Number(nightlyRate).toLocaleString("vi-VN"))
                          : (numericRate !== null && numericRate >= 0 ? numericRate.toLocaleString("vi-VN") : "")
                      }
                      onChange={(e) => {
                        const raw = e.target.value.replace(/\D/g, "");
                        setNightlyRate(raw);
                        setIsRateDirty(true);
                      }}
                      placeholder="VD: 900.000"
                      className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2 text-xs sm:text-sm font-black text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-hidden focus:ring-1 focus:ring-blue-700 transition"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                      ₫/đêm
                    </span>
                  </div>

                  {/* Diff indicator */}
                  {rateDiffPercent !== 0 && (
                    <div className="flex items-center gap-2 pt-0.5 text-xs">
                      {rateDiffPercent < 0 ? (
                        <span className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                          Giảm {Math.abs(rateDiffPercent)}% (-{formatVnd(baseRate - numericRate)}/đêm so với giá niêm yết)
                        </span>
                      ) : (
                        <span className="font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                          Tăng {rateDiffPercent}% (+{formatVnd(numericRate - baseRate)}/đêm so với giá niêm yết)
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Quick adjustment buttons */}
                <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                    <span>Điều chỉnh nhanh đơn giá:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handlePercentRateChange(-15)}
                      className="px-2.5 py-1 text-xs rounded-lg bg-white hover:bg-rose-50 text-rose-700 font-bold border border-rose-200 transition cursor-pointer"
                    >
                      -15%
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePercentRateChange(-10)}
                      className="px-2.5 py-1 text-xs rounded-lg bg-white hover:bg-rose-50 text-rose-700 font-bold border border-rose-200 transition cursor-pointer"
                    >
                      -10%
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePercentRateChange(-5)}
                      className="px-2.5 py-1 text-xs rounded-lg bg-white hover:bg-rose-50 text-rose-700 font-bold border border-rose-200 transition cursor-pointer"
                    >
                      -5%
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePercentRateChange(5)}
                      className="px-2.5 py-1 text-xs rounded-lg bg-white hover:bg-blue-50 text-blue-700 font-bold border border-blue-200 transition cursor-pointer"
                    >
                      +5%
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePercentRateChange(10)}
                      className="px-2.5 py-1 text-xs rounded-lg bg-white hover:bg-blue-50 text-blue-700 font-bold border border-blue-200 transition cursor-pointer"
                    >
                      +10%
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => handleAmountRateChange(-50000)}
                      className="px-2.5 py-1 text-xs rounded-lg bg-white hover:bg-slate-100 text-slate-700 font-bold border border-slate-300 transition cursor-pointer"
                    >
                      -50.000 ₫
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAmountRateChange(-100000)}
                      className="px-2.5 py-1 text-xs rounded-lg bg-white hover:bg-slate-100 text-slate-700 font-bold border border-slate-300 transition cursor-pointer"
                    >
                      -100.000 ₫
                    </button>
                  </div>
                </div>
              </div>

              {/* Khối Tiền đặt cọc (Đã cọc bao nhiêu) */}
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/40 p-4 sm:p-5 space-y-3.5 shadow-2xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <VsIcon name="account_balance_wallet" className="text-sm text-emerald-700" />
                    <span>Tiền đặt cọc của khách</span>
                  </h3>
                  {paidDeposits.total > 0 && (
                    <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                      Đã ghi nhận cọc: {formatVnd(paidDeposits.total)}
                    </span>
                  )}
                </div>

                <div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      Số tiền đã đặt cọc (₫)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={numericDeposit > 0 ? numericDeposit.toLocaleString("vi-VN") : ""}
                        onChange={(e) => handleDepositAmountChange(e.target.value)}
                        placeholder="VD: 500.000"
                        className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2 text-xs sm:text-sm font-bold text-emerald-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-hidden focus:ring-1 focus:ring-emerald-700 transition"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                        ₫
                      </span>
                    </div>
                  </div>
                </div>

                {/* Dải nút chọn nhanh % cọc & ô tuỳ chỉnh % */}
                <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                    <span>Mức đặt cọc theo %:</span>
                    {numericDeposit > 0 && (
                      <span className="font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                        = {formatVnd(numericDeposit)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_DEPOSIT_PERCENT_OPTIONS.map((pct) => {
                      const isActive = depositPercent !== "" && Number(depositPercent) === pct;
                      return (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => handleApplyDepositPercent(pct)}
                          className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                            isActive
                              ? pct === 0
                                ? "bg-primary text-on-primary shadow-xs ring-2 ring-primary-fixed-dim"
                                : "bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-200"
                              : pct === 0
                                ? "bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-semibold"
                                : "bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300"
                          }`}
                        >
                          {pct}%
                        </button>
                      );
                    })}

                    {/* Ô nhập % tuỳ chỉnh kèm auto tính toán và fill vào box */}
                    <div className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-xs focus-within:border-emerald-600 focus-within:ring-1 focus-within:ring-emerald-600 shadow-2xs">
                      <span className="text-slate-500 font-semibold whitespace-nowrap">Tuỳ chỉnh:</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={depositPercent}
                        onChange={(e) => handleCustomDepositPercentChange(e.target.value)}
                        placeholder="%"
                        className="w-10 text-center font-bold text-emerald-900 outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <span className="text-slate-500 font-bold">%</span>
                    </div>
                  </div>
                </div>

                {numericDeposit > paidDeposits.total ? (
                  <div className="pt-2 border-t border-slate-200/70">
                    <PaymentMethodSplitInput
                      label={
                        paidDeposits.total > 0
                          ? `Phương thức nhận cọc bổ sung (${formatVnd(numericDeposit - paidDeposits.total)})`
                          : "Phương thức nhận tiền cọc"
                      }
                      value={depositSplit}
                      onChange={setDepositSplit}
                      totalAmount={numericDeposit - paidDeposits.total}
                      allowedMethods={["CASH", "BANK_TRANSFER"]}
                      disabled={isSubmitting}
                      idPrefix="edit-reservation-deposit"
                    />
                  </div>
                ) : null}
              </div>

              {/* Khối Tóm tắt thanh toán trực quan */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2.5 text-xs shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-blue-200/60 pb-2">
                  <div className="flex items-center gap-2">
                    <VsIcon name="receipt_long" className="text-blue-700 text-base" />
                    <span className="text-slate-700 font-medium">
                      Thời gian: <strong className="text-slate-900">{nights} đêm</strong> · Đơn giá:{" "}
                      <strong className="text-slate-900">{formatVnd(numericRate)}/đêm</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-600 font-semibold">Tổng tiền phòng:</span>
                    <span className="text-base font-black text-slate-900 tabular-nums">
                      {formatVnd(estimatedRoomTotal)}
                    </span>
                  </div>
                </div>

                {extraTotal !== 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-700">
                    <span>Dịch vụ / điều chỉnh: {formatVnd(extraTotal)}</span>
                    <span>Tổng cộng: <strong className="text-slate-900 tabular-nums">{formatVnd(estimatedTotal)}</strong></span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-2 font-semibold">
                    <span className="text-emerald-800">
                      Tiền cọc ghi nhận: <strong className="font-bold tabular-nums">{formatVnd(numericDeposit)}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-bold">
                    <span className="text-slate-600">Còn lại phải thu khi nhận phòng:</span>
                    <span
                      className={`text-sm sm:text-base font-black tabular-nums ${
                        remainingDue <= 0 ? "text-emerald-700" : "text-amber-800"
                      }`}
                    >
                      {formatVnd(remainingDue)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </div>

          </div>

          {/* Sticky Footer buttons */}
          <footer className="shrink-0 grid grid-cols-2 sm:flex sm:flex-wrap items-center sm:justify-between gap-2 px-4 sm:px-6 py-3 border-t border-slate-200 bg-slate-50/95">
            <div className="col-span-2 flex flex-wrap items-center gap-2">
              {canCheckIn && (
                <button
                  type="button"
                  onClick={() => void handleExpressCheckIn()}
                  disabled={isSubmitting || isCancelling}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-base font-bold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <VsIcon name="bolt" className="text-lg" />
                  <span>{selectedRoomNumber ? `Nhận phòng P.${selectedRoomNumber}` : "Nhận phòng nhanh"}</span>
                </button>
              )}

              {isReservationCancellable && (
                <button
                  type="button"
                  onClick={() => void handleCancelReservation()}
                  disabled={isSubmitting || isCancelling}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 px-4 py-2 text-base font-bold text-rose-700 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <VsIcon name="cancel" className="text-base text-rose-600" />
                  <span>{isCancelling ? "Đang hủy..." : "Hủy đặt phòng"}</span>
                </button>
              )}
            </div>

            <div className="col-span-2 grid grid-cols-2 sm:ml-auto sm:flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting || isCancelling}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-base font-bold text-slate-700 transition hover:bg-slate-100 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <span>Đóng</span>
              </button>
              <button
                type="submit"
                disabled={isSubmitting || isCancelling}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 px-5 py-2 text-base font-bold text-white shadow-xs transition active:scale-[0.98] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isSubmitting ? (
                  <>
                    <VsIcon name="progress_activity" className="animate-spin text-base" />
                    <span>Đang lưu...</span>
                  </>
                ) : (
                  <>
                    <VsIcon name="save" className="text-base" />
                    <span>Lưu thay đổi</span>
                  </>
                )}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
