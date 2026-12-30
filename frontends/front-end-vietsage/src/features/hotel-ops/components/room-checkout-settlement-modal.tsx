"use client";
/* eslint-disable react-hooks/exhaustive-deps -- settlement calculations use the open folio snapshot. */

import { usePathname } from "next/navigation";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { ViDateTimeInput } from "@/components/ui/vi-date-input";
import { staffRoomsRepository } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import type {
  HotelRoomSummary,
  StayFolioContext,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import { showErrorAlert, showSuccessAlert, showWarningAlert } from "@/libs/swal";
import { PaymentMethodSplitInput } from "@/features/billing/components/payment-method-split-input";
import {
  createPaymentSplitState,
  resolvePaymentSplit,
  type PaymentSplitState,
} from "@/features/billing/utils/payment-split";
import {
  settleCheckout,
  settleCheckoutRefund,
  settleUnpaidCheckout,
  checkoutErrorMessage,
  checkoutRemainingBalance,
  checkoutRefundDue,
  isFolioMissingRoomCharge,
} from "@/features/hotel-ops/utils/checkout-settlement";
import {
  analyzeHourlyCheckout,
  buildHourlyAdjustmentNote,
  formatDurationVi,
  parseVietnamDateTimeLocalValue,
  resolveHourlyEffectiveCheckOutAt,
  suggestHourlyUnitRate,
  toVietnamDateTimeLocalValue,
  type HourlyCheckoutMode,
} from "@/features/hotel-ops/utils/hourly-checkout";

export type RoomCheckoutSettlementModalProps = {
  isOpen: boolean;
  onClose: () => void;
  hotelId: string;
  room: HotelRoomSummary;
  stay: NonNullable<HotelRoomSummary["activeStay"]>;
  folioContext?: StayFolioContext | null;
  onCheckoutSuccess?: () => void | Promise<void>;
};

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

function formatDateTime(value?: string | Date | null): string {
  if (!value) return "Chưa xác định";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Chưa xác định";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatNumberInput(value: string | number): string {
  if (value === "" || value === null || value === undefined) return "";
  const rawDigits = String(value).replace(/\D/g, "");
  if (!rawDigits) return "";
  const num = parseInt(rawDigits, 10);
  if (Number.isNaN(num)) return "";
  return new Intl.NumberFormat("vi-VN").format(num);
}

function formatNumberOrPercentInput(value: string | number): string {
  if (value === "" || value === null || value === undefined) return "";
  const str = String(value).trim();
  if (str.includes("%")) {
    const rawDigits = str.replace(/\D/g, "");
    return rawDigits ? `${rawDigits}%` : "";
  }
  return formatNumberInput(str);
}

function parseAmountOrPercentage(
  input: string | number,
  subtotal: number,
): { amount: number; isPercentage: boolean; percentage: number } {
  if (input === "" || input === null || input === undefined) {
    return { amount: 0, isPercentage: false, percentage: 0 };
  }
  if (typeof input === "number") {
    return { amount: input, isPercentage: false, percentage: 0 };
  }
  const str = input.trim();
  if (str.includes("%")) {
    const rawDigits = str.replace(/\D/g, "");
    const percentage = rawDigits ? parseInt(rawDigits, 10) : 0;
    return {
      amount: Math.round((subtotal * percentage) / 100),
      isPercentage: true,
      percentage,
    };
  }
  const cleanDigits = str.replace(/[^\d]/g, "");
  const amount = cleanDigits ? parseInt(cleanDigits, 10) : 0;
  return {
    amount: Number.isNaN(amount) ? 0 : amount,
    isPercentage: false,
    percentage: 0,
  };
}

export function RoomCheckoutSettlementModal(props: RoomCheckoutSettlementModalProps) {
  return props.isOpen ? <CheckoutSettlementForm key={props.stay.id} {...props} /> : null;
}

function CheckoutSettlementForm({
  isOpen,
  onClose,
  hotelId,
  room,
  stay,
  folioContext,
  onCheckoutSuccess,
}: RoomCheckoutSettlementModalProps) {
  const queryClient = useQueryClient();
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const paymentAttempt = useRef<string | null>(null);

  // Form states for Surcharge, Discount, Payment, Refund, and Unpaid Guest
  const [surchargeInput, setSurchargeInput] = useState("");
  const [surchargeNote, setSurchargeNote] = useState("");
  const [surchargeReportCategory, setSurchargeReportCategory] = useState<"ROOM" | "OTHER">("OTHER");
  const [discountInput, setDiscountInput] = useState("");
  const [discountNote, setDiscountNote] = useState("");
  const [discountReportCategory, setDiscountReportCategory] = useState<"ROOM" | "OTHER">("OTHER");
  const adjustmentAttemptIdsRef = useRef<Record<string, string>>({});
  const [paymentAmount, setPaymentAmount] = useState<string | undefined>(undefined);
  const [changeAmountInput, setChangeAmountInput] = useState("");
  const [paymentSplit, setPaymentSplit] = useState<PaymentSplitState>(() =>
    createPaymentSplitState("CASH"),
  );
  const [paymentNote, setPaymentNote] = useState("");
  const [refundOverride, setRefundOverride] = useState<boolean | null>(null);
  const [refundAmount, setRefundAmount] = useState<string | undefined>(undefined);
  const [refundSplit, setRefundSplit] = useState<PaymentSplitState>(() =>
    createPaymentSplitState("CASH"),
  );
  const [isGuestUnpaid, setIsGuestUnpaid] = useState(false);
  const [unpaidNote, setUnpaidNote] = useState("");
  const [unpaidPaidInput, setUnpaidPaidInput] = useState("");
  const [unpaidPaidMethod, setUnpaidPaidMethod] = useState<"CASH" | "BANK_TRANSFER">("CASH");
  const unpaidPaymentAttempt = useRef<string | null>(null);
  const [serviceDecisions, setServiceDecisions] = useState<
    Record<string, "provided" | "cancelled">
  >({});

  // Option to auto-mark room as clean/ready after checkout; default false so rooms enter PROCESSING (Đang dọn)
  // CheckoutSettlementForm mounts only while isOpen is true with key={props.stay.id}, so useState(false) resets per open.
  const [autoMarkReady, setAutoMarkReady] = useState(false);

  // Hourly stay customization states (defaults to ON_TIME so paying immediately always settles on time)
  const isHourlyStay = stay.billingMode === "HOURLY";
  const [modalOpenedAt] = useState<Date>(() => new Date());
  const [hourlyMode, setHourlyMode] = useState<HourlyCheckoutMode>("ON_TIME");
  const [hourlyDelta, setHourlyDelta] = useState<number>(0);
  const [hourlyAdjustAmountInput, setHourlyAdjustAmountInput] = useState<string>("");
  const [hourlyCustomTimeInput, setHourlyCustomTimeInput] = useState<string>("");
  const [hourlyTimeEditorOpen, setHourlyTimeEditorOpen] = useState<boolean>(false);
  const hourlyAppliedKindRef = useRef<"SURCHARGE" | "DISCOUNT" | null>(null);

  // Always fetch fresh folio context so stale parent props never hide an open/pending invoice or deposit
  const stayId = stay?.id || "";
  const {
    data: fetchedFolioContext,
    isLoading: isFolioQueryLoading,
    isFetching: isFolioQueryFetching,
    isError: isFolioQueryError,
    refetch: refetchStayFolio,
  } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.stayFolio.options(stayId),
    enabled: Boolean(isOpen && Boolean(stayId)),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const effectiveFolioContext = fetchedFolioContext ?? folioContext;
  const isFolioLoading = !effectiveFolioContext && isFolioQueryLoading;
  const isFolioError = !effectiveFolioContext && isFolioQueryError;

  // Query prior booking payments / deposits for this reservation or stay
  const reservationId = "reservationId" in stay && typeof stay.reservationId === "string" ? stay.reservationId : undefined;
  const {
    data: bookingPaymentsPage,
    refetch: refetchBookingPayments,
  } = useQuery({
    ...staffRoomsResource.bind({ hotelId }).queries.bookingPayments.options({
      reservationId,
    }),
    enabled: Boolean(isOpen && reservationId),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const bookingPayments = bookingPaymentsPage?.items ?? [];

  const summaryEstimatedDepositRaw = effectiveFolioContext?.summary?.estimatedDepositAmount;
  const hasAuthoritativeEstimatedDeposit =
    summaryEstimatedDepositRaw != null && Number.isFinite(Number(summaryEstimatedDepositRaw));

  // Calculate deposit summary breakdown: trust backend authoritative unapplied deposit summary when present;
  // fall back to completed/allocated booking payments only if summary estimate is absent.
  const paidDepositsTotal = useMemo(() => {
    if (hasAuthoritativeEstimatedDeposit) {
      return Math.max(0, Number(summaryEstimatedDepositRaw));
    }
    return bookingPayments.reduce((total, payment) => {
      if (payment.status && payment.status !== "COMPLETED" && payment.status !== "ALLOCATED") {
        return total;
      }
      return total + Number(payment.receivedAmount ?? payment.amount ?? 0);
    }, 0);
  }, [bookingPayments, hasAuthoritativeEstimatedDeposit, summaryEstimatedDepositRaw]);

  const currentInvoice = effectiveFolioContext?.summary?.invoice;
  const breakfastBase = usePathname().startsWith("/owner/") ? "/owner/hotels" : "/hotels";
  const breakfast = effectiveFolioContext?.summary?.breakfastCheckout;
  const breakfastDate = breakfast?.serviceDate.split("-").reverse().join("/");
  const activeServiceRequests = useMemo(
    () =>
      !currentInvoice
        ? (effectiveFolioContext?.summary?.activeServiceRequests ?? [])
        : [],
    [currentInvoice, effectiveFolioContext?.summary?.activeServiceRequests],
  );
  const unresolvedServiceCount = useMemo(
    () => activeServiceRequests.filter((req) => !serviceDecisions[req.id]).length,
    [activeServiceRequests, serviceDecisions],
  );
  const reconciledServiceTotal = useMemo(
    () =>
      activeServiceRequests.reduce((sum, req) => {
        if (serviceDecisions[req.id] !== "provided") return sum;
        return sum + Number(req.unitPrice || 0) * Number(req.quantity || 1);
      }, 0),
    [activeServiceRequests, serviceDecisions],
  );

  // Base folio total (without pending service reconciliations) for missing-room-charge check
  const baseFolioTotal = useMemo(() => {
    if (currentInvoice?.totalAmount != null) return Number(currentInvoice.totalAmount);
    if (effectiveFolioContext?.summary?.total != null) {
      return Number(effectiveFolioContext.summary.total);
    }
    if (effectiveFolioContext?.items && effectiveFolioContext.items.length > 0) {
      return effectiveFolioContext.items.reduce(
        (sum, item) => sum + Number(item.totalSnapshot || 0),
        0,
      );
    }
    return Number(stay.nightlyRateSnapshot || 0);
  }, [currentInvoice, effectiveFolioContext, stay]);

  // Total charges from folio including provided pending service requests
  const folioTotal = useMemo(() => {
    if (currentInvoice?.totalAmount != null) return Number(currentInvoice.totalAmount);
    return baseFolioTotal + reconciledServiceTotal;
  }, [baseFolioTotal, currentInvoice, reconciledServiceTotal]);

  const isPriceAdjustmentLocked = Boolean(currentInvoice);

  const surchargeParsed = useMemo(
    () =>
      isPriceAdjustmentLocked
        ? { amount: 0, isPercentage: false, percentage: 0 }
        : parseAmountOrPercentage(surchargeInput, folioTotal),
    [isPriceAdjustmentLocked, surchargeInput, folioTotal],
  );
  const discountParsed = useMemo(
    () =>
      isPriceAdjustmentLocked
        ? { amount: 0, isPercentage: false, percentage: 0 }
        : parseAmountOrPercentage(discountInput, folioTotal),
    [isPriceAdjustmentLocked, discountInput, folioTotal],
  );
  const adjustedFolioTotal = useMemo(() => {
    if (currentInvoice?.totalAmount != null) return Number(currentInvoice.totalAmount);
    return Math.max(0, folioTotal + surchargeParsed.amount - discountParsed.amount);
  }, [
    currentInvoice,
    folioTotal,
    surchargeParsed.amount,
    discountParsed.amount,
  ]);

  const folioMissingRoomCharge = useMemo(() => {
    const items = effectiveFolioContext?.items ?? [];
    if (isFolioLoading || isFolioError) return false;
    const authoritativeRate =
      effectiveFolioContext?.summary?.estimatedRoomCharge?.nightlyRate ??
      effectiveFolioContext?.folio?.stay?.nightlyRateSnapshot ??
      stay.nightlyRateSnapshot ??
      room.effectivePrice ??
      room.price ??
      room.basePrice ??
      room.roomType?.basePrice ??
      0;
    const roomRate = Number(authoritativeRate);
    const isHourlyStay = stay.billingMode === "HOURLY";
    const start = new Date(stay.checkedInAt || stay.plannedCheckInAt || "");
    const end = new Date(stay.plannedCheckOutAt || "");
    const calendarDayDiff =
      Number.isFinite(start.getTime()) && Number.isFinite(end.getTime())
        ? (() => {
            const fmt = new Intl.DateTimeFormat("en-CA", {
              timeZone: "Asia/Ho_Chi_Minh",
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            });
            const startYmd = fmt.format(start);
            const endYmd = fmt.format(end);
            const diffDays = Math.round(
              (Date.parse(`${endYmd}T00:00:00Z`) - Date.parse(`${startYmd}T00:00:00Z`)) / 86_400_000,
            );
            return Math.max(1, diffDays);
          })()
        : 1;
    const nights = isHourlyStay
      ? 1
      : (effectiveFolioContext?.summary?.estimatedRoomCharge?.nights ?? calendarDayDiff);
    const expectedRoomCharge = Number.isFinite(roomRate) && roomRate > 0 ? roomRate * nights : 0;
    return isFolioMissingRoomCharge({
      items,
      folioTotal: baseFolioTotal,
      expectedRoomCharge,
      hasEstimatedRoomCharge: effectiveFolioContext?.summary?.estimatedRoomCharge != null,
      hasInvoice: Boolean(currentInvoice),
    });
  }, [
    baseFolioTotal,
    currentInvoice,
    effectiveFolioContext?.folio?.stay?.nightlyRateSnapshot,
    effectiveFolioContext?.items,
    effectiveFolioContext?.summary?.estimatedRoomCharge,
    isFolioError,
    isFolioLoading,
    room,
    stay,
  ]);

  const isCheckoutBlocked =
    isFolioLoading ||
    isFolioError ||
    isFolioQueryFetching ||
    folioMissingRoomCharge ||
    breakfast?.requiresResolution ||
    unresolvedServiceCount > 0;

  const stayStartDate = useMemo(() => {
    const parsed = new Date(stay.checkedInAt || stay.plannedCheckInAt || modalOpenedAt);
    return Number.isFinite(parsed.getTime()) ? parsed : modalOpenedAt;
  }, [modalOpenedAt, stay.checkedInAt, stay.plannedCheckInAt]);

  const plannedCheckOutDate = useMemo(() => {
    const parsed = new Date(stay.plannedCheckOutAt || modalOpenedAt);
    return Number.isFinite(parsed.getTime()) ? parsed : modalOpenedAt;
  }, [modalOpenedAt, stay.plannedCheckOutAt]);

  const parsedCustomCheckOutDate = useMemo(
    () => (hourlyCustomTimeInput ? parseVietnamDateTimeLocalValue(hourlyCustomTimeInput) : null),
    [hourlyCustomTimeInput],
  );

  const referenceCheckOutDate = parsedCustomCheckOutDate ?? modalOpenedAt;

  const hourlyAnalysis = useMemo(
    () =>
      analyzeHourlyCheckout({
        checkedInAt: stayStartDate,
        plannedCheckOutAt: plannedCheckOutDate,
        referenceCheckOutAt: referenceCheckOutDate,
        plannedHours: stay.hourlyDurationHours,
      }),
    [plannedCheckOutDate, referenceCheckOutDate, stay.hourlyDurationHours, stayStartDate],
  );

  const baseHourlyRoomCharge = useMemo(() => {
    const roomItem = effectiveFolioContext?.items?.find(
      (item) => item.itemType === "ROOM_CHARGE" || item.itemType === "ROOM_NIGHT",
    );
    if (roomItem && Number.isFinite(Number(roomItem.totalSnapshot))) {
      return Number(roomItem.totalSnapshot);
    }
    const estimatedSubtotal = Number(effectiveFolioContext?.summary?.estimatedRoomCharge?.subtotal);
    if (Number.isFinite(estimatedSubtotal) && estimatedSubtotal > 0) return estimatedSubtotal;
    const snapshotRate = Number(
      effectiveFolioContext?.folio?.stay?.nightlyRateSnapshot ?? stay.nightlyRateSnapshot ?? 0,
    );
    if (Number.isFinite(snapshotRate) && snapshotRate > 0) return snapshotRate;
    return Math.max(0, baseFolioTotal);
  }, [
    baseFolioTotal,
    effectiveFolioContext?.folio?.stay?.nightlyRateSnapshot,
    effectiveFolioContext?.items,
    effectiveFolioContext?.summary?.estimatedRoomCharge?.subtotal,
    stay.nightlyRateSnapshot,
  ]);

  const hourlyUnitRef = useMemo(
    () => suggestHourlyUnitRate(baseHourlyRoomCharge, hourlyAnalysis.plannedHours),
    [baseHourlyRoomCharge, hourlyAnalysis.plannedHours],
  );

  function applyHourlyAdjustment(nextDeltaRaw: number, rawAmountOverride?: string) {
    const minDelta = -(hourlyAnalysis.plannedHours - 1);
    const maxDelta = Math.max(1, 72 - hourlyAnalysis.plannedHours);
    const nextDelta = Math.max(minDelta, Math.min(maxDelta, Math.round(nextDeltaRaw)));

    paymentAttempt.current = null;
    setPaymentAmount(undefined);
    setChangeAmountInput("");
    setRefundAmount(undefined);

    if (nextDelta === 0) {
      setHourlyMode("ON_TIME");
      setHourlyDelta(0);
      setHourlyAdjustAmountInput("");
      if (hourlyAppliedKindRef.current === "SURCHARGE") {
        setSurchargeInput("");
        setSurchargeNote("");
      } else if (hourlyAppliedKindRef.current === "DISCOUNT") {
        setDiscountInput("");
        setDiscountNote("");
      }
      hourlyAppliedKindRef.current = null;
      return;
    }

    const formattedAmount = formatNumberInput(
      rawAmountOverride !== undefined ? rawAmountOverride : hourlyAdjustAmountInput,
    );
    const note = buildHourlyAdjustmentNote({
      deltaHours: nextDelta,
      plannedHours: hourlyAnalysis.plannedHours,
    });

    setHourlyMode("ADJUSTED");
    setHourlyDelta(nextDelta);
    setHourlyAdjustAmountInput(formattedAmount);

    if (nextDelta > 0) {
      setSurchargeInput(formattedAmount);
      setSurchargeNote(note);
      if (hourlyAppliedKindRef.current === "DISCOUNT") {
        setDiscountInput("");
        setDiscountNote("");
      }
      hourlyAppliedKindRef.current = "SURCHARGE";
    } else {
      setDiscountInput(formattedAmount);
      setDiscountNote(note);
      if (hourlyAppliedKindRef.current === "SURCHARGE") {
        setSurchargeInput("");
        setSurchargeNote("");
      }
      hourlyAppliedKindRef.current = "DISCOUNT";
    }
  }

  function resetHourlyToOnTime() {
    setHourlyCustomTimeInput("");
    applyHourlyAdjustment(0);
  }

  function handleToggleGuestUnpaid(checked: boolean) {
    paymentAttempt.current = null;
    setPaymentAmount(undefined);
    setChangeAmountInput("");
    setRefundAmount(undefined);
    // Keep surcharge/discount so the receivable reflects the adjusted total.
    unpaidPaymentAttempt.current = null;
    if (!checked) setUnpaidPaidInput("");
    setIsGuestUnpaid(checked);
  }

  // Remaining balance & excess deposit refund due
  const remainingDue = checkoutRemainingBalance({
    invoice: currentInvoice, total: adjustedFolioTotal, deposits: paidDepositsTotal,
  });
  const effectiveIsGuestUnpaid = isGuestUnpaid && remainingDue > 0;
  const unpaidPaidRaw = Number(unpaidPaidInput.replace(/\D/g, ""));
  const unpaidPaidNow =
    effectiveIsGuestUnpaid && Number.isFinite(unpaidPaidRaw) && unpaidPaidRaw > 0
      ? Math.round(unpaidPaidRaw * 100) / 100
      : 0;
  const unpaidDebtAmount = Math.max(0, Math.round((remainingDue - unpaidPaidNow) * 100) / 100);
  const refundDue = checkoutRefundDue({
    invoice: currentInvoice, total: adjustedFolioTotal, deposits: paidDepositsTotal,
  });
  const isRefundToGuest = remainingDue === 0 && (refundOverride ?? refundDue > 0);

  // Focus trap and Escape key listener
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function markRoomReadyAfterCheckout() {
    const { items } = await staffRoomsRepository.list(hotelId, {
      q: room.roomNumber ?? undefined,
      limit: 100,
    });
    let currentRoom = items.find((item) => item.id === room.id);
    if (!currentRoom) {
      const allPage = await staffRoomsRepository.listAll(hotelId);
      currentRoom = allPage.items.find((item) => item.id === room.id);
    }
    if (!currentRoom?.updatedAt) throw new Error("CHECKOUT_ROOM_VERSION_UNAVAILABLE");
    await staffRoomsRepository.markRoomReady(hotelId, room.id, currentRoom.updatedAt);
  }

  // Handler for Option 1: Thu nốt tiền / Trả lại khách / Khách không trả tiền & Trả phòng
  async function handleSettlePaymentAndCheckout() {
    if (submittingRef.current || isCheckoutBlocked || !effectiveFolioContext) return;

    if (
      !currentInvoice &&
      folioTotal + surchargeParsed.amount - discountParsed.amount < 0
    ) {
      await showWarningAlert(
        "Giảm giá vượt quá tổng tiền",
        "Số tiền giảm giá không được làm tổng tiền trở thành số âm.",
      );
      return;
    }

    let checkoutTimingPayload:
      | { effectiveCheckOutAt?: string; hourlyCheckoutMode?: HourlyCheckoutMode }
      | undefined;

    if (isHourlyStay && !currentInvoice) {
      const submitNow = new Date();
      if (hourlyCustomTimeInput.trim()) {
        if (!parsedCustomCheckOutDate) {
          await showWarningAlert(
            "Giờ trả phòng chưa hợp lệ",
            "Vui lòng chọn lại thời gian trả phòng đúng định dạng.",
          );
          return;
        }
        if (parsedCustomCheckOutDate.getTime() <= stayStartDate.getTime()) {
          await showWarningAlert(
            "Giờ trả phòng chưa hợp lệ",
            "Thời gian trả phòng phải sau thời gian nhận phòng.",
          );
          return;
        }
        if (parsedCustomCheckOutDate.getTime() > submitNow.getTime() + 5 * 60_000) {
          await showWarningAlert(
            "Giờ trả phòng chưa hợp lệ",
            "Thời gian trả phòng không được lớn hơn thời điểm hiện tại.",
          );
          return;
        }
      }

      const effectiveHourlyMode: HourlyCheckoutMode = effectiveIsGuestUnpaid
        ? "ON_TIME"
        : hourlyMode;
      const effectiveCheckOutDate =
        parsedCustomCheckOutDate ??
        resolveHourlyEffectiveCheckOutAt({
          mode: effectiveHourlyMode,
          checkedInAt: stayStartDate,
          plannedCheckOutAt: plannedCheckOutDate,
          customCheckOutAt: null,
          now: submitNow,
        });

      checkoutTimingPayload = {
        hourlyCheckoutMode: effectiveHourlyMode,
        ...(effectiveCheckOutDate
          ? { effectiveCheckOutAt: effectiveCheckOutDate.toISOString() }
          : {}),
      };
    }

    const reconciliations = activeServiceRequests.map((req) => ({
      requestId: req.id,
      action: serviceDecisions[req.id] ?? "provided",
    }));

    const folioIdForAdjustments = effectiveFolioContext.folio?.id ?? "no-folio";
    const adjustments: Array<{
      clientRequestId: string;
      itemType: "MANUAL_CHARGE" | "DISCOUNT";
      name: string;
      description?: string;
      amount: number;
      quantity?: number;
      reportCategory?: "ROOM" | "OTHER";
    }> = [];
    if (!currentInvoice) {
      if (surchargeParsed.amount > 0) {
        const noteText = surchargeNote.trim();
        const key = `${folioIdForAdjustments}:surcharge:${surchargeParsed.amount}:${surchargeReportCategory}:${noteText}`;
        if (!adjustmentAttemptIdsRef.current[key]) {
          adjustmentAttemptIdsRef.current[key] = `surcharge-${crypto.randomUUID()}`;
        }
        adjustments.push({
          clientRequestId: adjustmentAttemptIdsRef.current[key],
          itemType: "MANUAL_CHARGE",
          name: noteText
            ? `Phụ thu: ${noteText}`
            : surchargeParsed.isPercentage
              ? `Phụ thu ${surchargeParsed.percentage}%`
              : "Phụ thu thủ công",
          description: surchargeParsed.isPercentage
            ? `Quy đổi ${surchargeParsed.percentage}% từ Tạm tính (${formatVnd(folioTotal)})`
            : noteText || undefined,
          amount: surchargeParsed.amount,
          quantity: 1,
          reportCategory: surchargeReportCategory,
        });
      }
      if (discountParsed.amount > 0) {
        const noteText = discountNote.trim();
        const key = `${folioIdForAdjustments}:discount:${discountParsed.amount}:${discountReportCategory}:${noteText}`;
        if (!adjustmentAttemptIdsRef.current[key]) {
          adjustmentAttemptIdsRef.current[key] = `discount-${crypto.randomUUID()}`;
        }
        adjustments.push({
          clientRequestId: adjustmentAttemptIdsRef.current[key],
          itemType: "DISCOUNT",
          name: noteText
            ? `Giảm giá: ${noteText}`
            : discountParsed.isPercentage
              ? `Giảm giá ${discountParsed.percentage}%`
              : "Giảm giá",
          description: discountParsed.isPercentage
            ? `Quy đổi ${discountParsed.percentage}% từ Tạm tính (${formatVnd(folioTotal)})`
            : noteText || undefined,
          amount: discountParsed.amount,
          quantity: 1,
          reportCategory: discountReportCategory,
        });
      }
    }

    if (remainingDue > 0 && effectiveIsGuestUnpaid) {
      if (unpaidPaidNow >= remainingDue) {
        await showWarningAlert(
          "Khách đã trả đủ",
          "Số tiền khách đã trả bằng hoặc lớn hơn số còn phải thu. Vui lòng bỏ chọn ghi nhận công nợ và thu tiền như bình thường.",
        );
        return;
      }
      if (unpaidPaidNow > 0 && !effectiveFolioContext.folio?.id && !currentInvoice) {
        await showWarningAlert(
          "Chưa thể ghi nhận tiền khách đã trả",
          "Không tìm thấy hóa đơn lưu trú để ghi nhận khoản thanh toán. Vui lòng tải lại và thử lại.",
        );
        return;
      }
      const paidNow = unpaidPaidNow;
      const debtAmount = unpaidDebtAmount;
      const paidLabel = unpaidPaidMethod === "BANK_TRANSFER" ? "chuyển khoản" : "tiền mặt";
      const baseNote = unpaidNote.trim() || "Khách không trả tiền khi trả phòng";
      let upfrontApplied = false;
      if (paidNow > 0) {
        unpaidPaymentAttempt.current ??= `checkout-partial-${stay.id}-${crypto.randomUUID()}`;
      }
      submittingRef.current = true;
      setIsSubmitting(true);
      try {
        const result = await settleUnpaidCheckout({
          folioId: effectiveFolioContext.folio?.id,
          hasInvoice: Boolean(currentInvoice),
          hasPendingReconciliations: reconciliations.length > 0,
          autoMarkReady,
          existingInvoiceId: currentInvoice?.id ?? undefined,
          upfrontPayment:
            paidNow > 0
              ? {
                  amount: paidNow,
                  confirm: async (invoiceId, amount) => {
                    await staffRoomsRepository.confirmCheckoutPayment(hotelId, invoiceId, {
                      method: unpaidPaidMethod,
                      amount,
                      note: `Khách trả trước ${formatVnd(amount)} khi trả phòng (phần còn lại ghi công nợ)`,
                      clientRequestId: unpaidPaymentAttempt.current!,
                    });
                    upfrontApplied = true;
                  },
                }
              : undefined,
          issueInvoice: () =>
            staffRoomsRepository.issueCheckoutInvoice(
              hotelId,
              effectiveFolioContext.folio!.id,
              remainingDue,
              reconciliations,
              adjustments.length > 0 ? adjustments : undefined,
              {
                ...checkoutTimingPayload,
                forReceivable: true,
              },
            ),
          transferToReceivable: () =>
            staffRoomsRepository.transferStayToReceivable(hotelId, stay.id, {
              debtorName: stay.guestDisplayName || "Khách lưu trú",
              amount: debtAmount,
              notes:
                paidNow > 0
                  ? `${baseNote} · Khách đã trả ${formatVnd(paidNow)} (${paidLabel})`
                  : baseNote,
            }),
          markRoomReady: markRoomReadyAfterCheckout,
        });
        submittingRef.current = false;
        setIsSubmitting(false);
        unpaidPaymentAttempt.current = null;
        const paidSummary =
          paidNow > 0 ? ` Khách đã trả ${formatVnd(paidNow)} (${paidLabel}).` : "";
        await showSuccessAlert(
          "Đã ghi nhận công nợ & Trả phòng",
          `Phòng ${room.roomNumber} · Công nợ ${formatVnd(debtAmount)}${paidSummary} (${result.roomReady ? "đã trống" : "chờ dọn"})`,
        );
        await invalidateHotelRealtimeQueries(queryClient, hotelId);
        await onCheckoutSuccess?.();
        onClose();
      } catch (error) {
        submittingRef.current = false;
        setIsSubmitting(false);
        if (upfrontApplied) {
          // The partial payment is already recorded on the invoice; the refreshed balance
          // already excludes it, so clear the input to avoid deducting it twice on retry.
          unpaidPaymentAttempt.current = null;
          setUnpaidPaidInput("");
        }
        void refetchStayFolio();
        void refetchBookingPayments();
        await showErrorAlert(
          "Không thể hoàn tất trả phòng",
          upfrontApplied
            ? `Đã ghi nhận khách trả ${formatVnd(paidNow)}, nhưng chưa chuyển được công nợ. ${checkoutErrorMessage(error)}`
            : checkoutErrorMessage(error),
        );
      }
      return;
    }

    if (isRefundToGuest) {
      const targetRefundAmount = Number(refundAmount ?? (refundDue > 0 ? refundDue : 0));
      if (!Number.isFinite(targetRefundAmount) || targetRefundAmount <= 0) {
        await showWarningAlert("Kiểm tra số tiền trả lại", "Vui lòng nhập số tiền trả lại khách lớn hơn 0.");
        return;
      }
      const splitCheck = resolvePaymentSplit(refundSplit, targetRefundAmount, "VND");
      if (!splitCheck.ok) {
        await showWarningAlert("Kiểm tra phân bổ hoàn tiền", splitCheck.error);
        return;
      }

      submittingRef.current = true;
      setIsSubmitting(true);
      try {
        paymentAttempt.current ??= `checkout-refund-${stay.id}-${crypto.randomUUID()}`;
        const resolvedMethod =
          splitCheck.method !== "OTHER" ? splitCheck.method : "CASH";
        const result = await settleCheckoutRefund({
          folioId: effectiveFolioContext.folio?.id,
          refundAmount: targetRefundAmount,
          autoMarkReady,
          issueInvoice: () =>
            staffRoomsRepository.issueCheckoutInvoice(
              hotelId,
              effectiveFolioContext.folio!.id,
              remainingDue,
              reconciliations,
              adjustments,
              checkoutTimingPayload,
            ),
          refundCheckout: (amount) =>
            staffRoomsRepository.refundCheckout(hotelId, effectiveFolioContext.folio!.id, {
              amount,
              method: resolvedMethod,
              ...(splitCheck.splits ? { splits: splitCheck.splits } : {}),
              note: paymentNote.trim() || "Trả lại khách khi trả phòng",
              clientRequestId: paymentAttempt.current!,
            }),
          checkOutStay: () =>
            stay.status === "CHECKED_OUT"
              ? Promise.resolve()
              : staffRoomsRepository.checkOutStay(hotelId, stay.id, {
                  nextRoomStatus: "PROCESSING",
                  ...(checkoutTimingPayload?.effectiveCheckOutAt
                    ? { effectiveCheckOutAt: checkoutTimingPayload.effectiveCheckOutAt }
                    : {}),
                }),
          markRoomReady: markRoomReadyAfterCheckout,
        });
        submittingRef.current = false;
        setIsSubmitting(false);
        await showSuccessAlert(
          "Đã hoàn tiền & Trả phòng",
          `Phòng ${room.roomNumber} · Hoàn ${formatVnd(targetRefundAmount)} (${result.roomReady ? "đã trống" : "chờ dọn"})`,
        );
        await invalidateHotelRealtimeQueries(queryClient, hotelId);
        await onCheckoutSuccess?.();
        onClose();
      } catch (error) {
        submittingRef.current = false;
        setIsSubmitting(false);
        void refetchStayFolio();
        void refetchBookingPayments();
        await showErrorAlert("Không thể hoàn tất trả phòng", checkoutErrorMessage(error));
      }
      return;
    }

    const targetAmount = Number(paymentAmount ?? remainingDue);
    const rawChangeAmount = Number(changeAmountInput.replace(/\D/g, ""));
    const parsedChangeAmount =
      Number.isFinite(rawChangeAmount) && rawChangeAmount > 0
        ? Math.round(rawChangeAmount * 100) / 100
        : 0;
    const splitCheck =
      remainingDue > 0 ? resolvePaymentSplit(paymentSplit, targetAmount, "VND") : null;
    if (splitCheck && !splitCheck.ok) {
      await showWarningAlert("Kiểm tra phân bổ thanh toán", splitCheck.error);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      paymentAttempt.current ??= `checkout-${stay.id}-${crypto.randomUUID()}`;
      const resolvedMethod =
        splitCheck && splitCheck.ok && splitCheck.method !== "OTHER"
          ? splitCheck.method
          : "MANUAL";
      const resolvedSplits = splitCheck && splitCheck.ok ? splitCheck.splits : undefined;

      const result = await settleCheckout({
        folioId: effectiveFolioContext.folio?.id,
        amount: targetAmount,
        expectedBalanceAmount: remainingDue,
        autoMarkReady,
        issueInvoice: () =>
          staffRoomsRepository.issueCheckoutInvoice(
            hotelId,
            effectiveFolioContext.folio!.id,
            remainingDue,
            reconciliations,
            adjustments,
            checkoutTimingPayload,
          ),
        confirmPayment: (invoiceId, amount) => staffRoomsRepository.confirmCheckoutPayment(hotelId, invoiceId, {
          method: amount ? resolvedMethod : "MANUAL",
          amount,
          ...(amount && parsedChangeAmount > 0 ? { changeAmount: parsedChangeAmount } : {}),
          ...(amount && resolvedSplits ? { splits: resolvedSplits } : {}),
          note: paymentNote.trim() || "Thanh toán trả phòng tại quầy",
          clientRequestId: paymentAttempt.current!,
        }),
        checkOutStay: () => stay.status === "CHECKED_OUT" ? Promise.resolve() :
          staffRoomsRepository.checkOutStay(hotelId, stay.id, {
            nextRoomStatus: "PROCESSING",
            ...(checkoutTimingPayload?.effectiveCheckOutAt
              ? { effectiveCheckOutAt: checkoutTimingPayload.effectiveCheckOutAt }
              : {}),
          }),
        markRoomReady: markRoomReadyAfterCheckout,
      });
      submittingRef.current = false;
      setIsSubmitting(false);
      await showSuccessAlert("Đã trả phòng", result.roomReady
        ? `Phòng ${room.roomNumber} đã trống.`
        : autoMarkReady ? "Đã trả phòng. Vui lòng kiểm tra trạng thái phòng."
        : `Phòng ${room.roomNumber} đang chờ dọn.`);
      await invalidateHotelRealtimeQueries(queryClient, hotelId);
      await onCheckoutSuccess?.();
      onClose();
    } catch (error) {
      submittingRef.current = false;
      setIsSubmitting(false);
      // Preserve paymentAttempt idempotency key on network/5xx/unknown failures so retries replay
      // safely instead of creating duplicate payments; reset only on pre-payment rejections.
      const serialized =
        error instanceof Error
          ? error.message
          : typeof error === "object" && error !== null
            ? JSON.stringify(error)
            : String(error);
      if (
        /CHECKOUT_BALANCE_CHANGED|CHECKOUT_AMOUNT_MISMATCH|FOLIO_STALE_MUST_RECALCULATE_BEFORE_CHECKOUT|COUNTER_PAYMENT_CONFLICT|INVALID_PAYMENT_AMOUNT|PAYMENT_AMOUNT_EXCEEDS_BALANCE|INVOICE_NOT_ISSUED_FOR_PAYMENT_SESSION/.test(
          serialized,
        )
      ) {
        paymentAttempt.current = null;
      }
      void refetchStayFolio();
      void refetchBookingPayments();
      await showErrorAlert("Không thể hoàn tất trả phòng", checkoutErrorMessage(error));
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-slate-900/60 backdrop-blur-xs p-3 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 pointer-events-auto"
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
        ref={modalRef}
        className="my-auto flex flex-col w-full max-w-5xl lg:max-w-6xl rounded-2xl bg-white shadow-2xl border border-slate-200 text-slate-900 overflow-hidden max-h-[92vh] animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <header className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1 rounded-lg bg-blue-100 px-3 py-1 text-sm font-black text-blue-900 uppercase tracking-wide whitespace-nowrap">
                Phòng {room.roomNumber}
              </span>
              {isHourlyStay ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-3 py-1 text-sm font-bold text-amber-900 whitespace-nowrap">
                  Theo giờ · {hourlyAnalysis.plannedHours} giờ
                </span>
              ) : null}
              <h2 id={titleId} className="text-2xl sm:text-[26px] font-black tracking-tight text-slate-900 text-balance leading-tight">
                Quyết toán trả phòng · {stay.guestDisplayName}
              </h2>
            </div>
            <p id={descId} className="mt-1.5 text-sm sm:text-base text-slate-600 font-medium text-pretty">
              Nhận phòng: {formatDateTime(stay.checkedInAt || stay.plannedCheckInAt)} → Trả phòng dự kiến: {formatDateTime(stay.plannedCheckOutAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200 hover:text-slate-800 transition cursor-pointer"
            aria-label="Đóng"
          >
            <VsIcon name="close" className="text-2xl" />
          </button>
        </header>

        {isFolioError ? <p role="alert" className="px-6 py-3 text-sm sm:text-base font-semibold text-red-700 bg-red-50 border-b border-red-200">Không thể tải thông tin thanh toán. Vui lòng đóng và mở lại để thử lại.</p> : null}
        {folioMissingRoomCharge ? (
          <p role="alert" className="px-6 py-3 text-sm sm:text-base font-semibold text-amber-900 bg-amber-50 border-b border-amber-200 text-pretty">
            Bảng kê chưa có đủ tiền phòng. Đã khóa quyết toán để tránh thu sai; vui lòng tải lại hóa đơn lưu trú sau khi cập nhật giá phòng.
          </p>
        ) : null}
        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Cột trái: Tổng quan KPI, bảng kê chi phí & dịch vụ đang chờ */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            {breakfast ? (
              <div
                role={breakfast.requiresResolution ? "alert" : "status"}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-base text-amber-950"
              >
                <p className="min-w-0 flex-1 basis-60 text-pretty">
                  {breakfast.requiresResolution ? (
                    <>
                      <strong>
                        Bữa sáng ngày {breakfastDate}, {breakfast.servingSlot} chưa hoàn tất.
                      </strong>{" "}
                      <a
                        href={`${breakfastBase}/${encodeURIComponent(hotelId)}/breakfast?date=${breakfast.serviceDate}&room=${encodeURIComponent(room.roomNumber ?? "")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold underline underline-offset-2"
                      >
                        Mở đơn ăn sáng
                      </a>{" "}
                      để cập nhật kết quả rồi tải lại bảng kê.
                    </>
                  ) : (
                    <>Khi quyết toán, hệ thống sẽ hủy các đơn bữa sáng từ ngày {breakfastDate} vì khách trả phòng sớm.</>
                  )}
                </p>
                {breakfast.requiresResolution ? (
                  <button
                    type="button"
                    className="min-h-11 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 text-base font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-60"
                    disabled={isFolioQueryFetching || isSubmitting}
                    onClick={async () => {
                      const result = await refetchStayFolio();
                      if (result.isError) {
                        await showErrorAlert("Chưa tải được bảng kê", checkoutErrorMessage(result.error));
                      }
                    }}
                  >
                    {isFolioQueryFetching ? "Đang tải…" : "Tải lại bảng kê"}
                  </button>
                ) : null}
              </div>
            ) : null}
            <dl className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3">
              <div className="min-w-0 px-2.5 py-2">
                <dt className="text-xs sm:text-sm font-semibold text-slate-700">Tổng tiền phòng &amp; dịch vụ</dt>
                <dd className="mt-0.5 text-lg sm:text-xl font-black tabular-nums text-slate-900 wrap-anywhere">
                  {formatVnd(adjustedFolioTotal)}
                </dd>
              </div>
              <div className="min-w-0 px-2.5 py-2">
                <dt className="text-xs sm:text-sm font-semibold text-slate-700">
                  {currentInvoice ? "Đã thanh toán" : "Đã đặt cọc / Trả trước"}
                </dt>
                <dd className="mt-0.5 text-lg sm:text-xl font-black tabular-nums text-emerald-700 wrap-anywhere">
                  {formatVnd(currentInvoice ? currentInvoice.paidAmount : paidDepositsTotal)}
                </dd>
              </div>
              <div
                className={`min-w-0 rounded-lg px-3 py-2 ${
                  refundDue > 0
                    ? "bg-sky-50 text-sky-950"
                    : remainingDue === 0
                      ? "bg-emerald-50 text-emerald-900"
                      : "bg-amber-100 text-amber-950"
                }`}
              >
                <dt className="text-xs sm:text-sm font-semibold">
                  {refundDue > 0 ? "Khách sạn trả lại" : "Còn phải thu"}
                </dt>
                <dd className="mt-0.5 text-xl sm:text-2xl font-black tabular-nums wrap-anywhere">
                  {formatVnd(refundDue > 0 ? refundDue : remainingDue)}
                </dd>
              </div>
            </dl>

            {/* Tùy chỉnh trả phòng theo giờ (chỉ hiện với phòng theo giờ trước khi xuất hóa đơn) */}
            {isHourlyStay && !currentInvoice ? (
              <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <VsIcon name="schedule" className="text-lg text-slate-600 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider text-balance">
                      Thời lượng lưu trú theo giờ
                    </h3>
                    <span
                      className={`rounded-md px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                        hourlyAnalysis.timingStatus === "LATE"
                          ? "bg-amber-100 text-amber-900"
                          : hourlyAnalysis.timingStatus === "EARLY"
                            ? "bg-sky-100 text-sky-900"
                            : "bg-emerald-100 text-emerald-900"
                      }`}
                    >
                      {hourlyAnalysis.timingStatus === "GRACE_ROUNDED_DOWN"
                        ? `Quá ${hourlyAnalysis.deltaMinutes} phút · Làm tròn xuống đủ ${hourlyAnalysis.plannedHours} giờ`
                        : hourlyAnalysis.timingStatus === "LATE"
                          ? `Thực tế ${formatDurationVi(hourlyAnalysis.elapsedMinutes)} · Gợi ý +${hourlyAnalysis.suggestedHourDelta} giờ`
                          : hourlyAnalysis.timingStatus === "EARLY"
                            ? `Thực tế ${formatDurationVi(hourlyAnalysis.elapsedMinutes)} · Sớm ${Math.abs(hourlyAnalysis.suggestedHourDelta)} giờ`
                            : `Đúng giờ · ${formatDurationVi(hourlyAnalysis.elapsedMinutes)}`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHourlyTimeEditorOpen((prev) => !prev)}
                    disabled={isSubmitting}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50 transition cursor-pointer whitespace-nowrap"
                  >
                    <VsIcon name="edit_calendar" className="text-base" />
                    <span>{hourlyTimeEditorOpen ? "Ẩn giờ trả" : "Tùy chỉnh giờ trả"}</span>
                  </button>
                </div>

                <div className="p-4 space-y-3">
                  {/* Các nút chọn nhanh chế độ chốt giờ */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => resetHourlyToOnTime()}
                      disabled={isSubmitting}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                        hourlyMode === "ON_TIME" && hourlyDelta === 0
                          ? "border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600/30"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <VsIcon name="check_circle" className="text-base" />
                      <span>Đúng giờ ({hourlyAnalysis.plannedHours} giờ)</span>
                    </button>

                    {hourlyAnalysis.plannedHours > 1 ? (
                      <button
                        type="button"
                        onClick={() => applyHourlyAdjustment(-1)}
                        disabled={isSubmitting}
                        className={`inline-flex min-h-[40px] items-center rounded-xl border px-3.5 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                          hourlyDelta === -1
                            ? "border-sky-600 bg-sky-50 text-sky-900 ring-1 ring-sky-600/30"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        -1 giờ (Trả sớm)
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => applyHourlyAdjustment(1)}
                      disabled={isSubmitting}
                      className={`inline-flex min-h-[40px] items-center rounded-xl border px-3.5 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                        hourlyDelta === 1
                          ? "border-amber-600 bg-amber-50 text-amber-950 ring-1 ring-amber-600/30"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      +1 giờ (Ở thêm)
                    </button>

                    {Math.abs(hourlyAnalysis.suggestedHourDelta) >= 2 ? (
                      <button
                        type="button"
                        onClick={() => applyHourlyAdjustment(hourlyAnalysis.suggestedHourDelta)}
                        disabled={isSubmitting}
                        className={`inline-flex min-h-[40px] items-center rounded-xl border px-3.5 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                          hourlyDelta === hourlyAnalysis.suggestedHourDelta
                            ? "border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600/30"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        Theo thực tế ({hourlyAnalysis.suggestedHourDelta > 0
                          ? `+${hourlyAnalysis.suggestedHourDelta}`
                          : hourlyAnalysis.suggestedHourDelta}{" "}
                        giờ)
                      </button>
                    ) : null}
                  </div>

                  {hourlyDelta === 0 ? (
                    <p className="text-sm text-slate-600 text-pretty">
                      Thanh toán ngay không bấm điều chỉnh sẽ mặc định chốt{" "}
                      <strong className="text-slate-900">đúng giờ ({hourlyAnalysis.plannedHours} giờ)</strong> theo giá đã thỏa thuận. Phần lẻ dưới 15 phút tự làm tròn xuống.
                    </p>
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-800 whitespace-nowrap">
                            Điều chỉnh giờ:
                          </span>
                          <div className="inline-flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden">
                            <button
                              type="button"
                              aria-label="Giảm 1 giờ"
                              disabled={
                                isSubmitting ||
                                hourlyAnalysis.plannedHours + hourlyDelta <= 1
                              }
                              onClick={() => applyHourlyAdjustment(hourlyDelta - 1)}
                              className="flex h-10 w-10 items-center justify-center text-base font-black text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            >
                              −
                            </button>
                            <span className="min-w-[78px] px-2.5 text-center text-sm font-black tabular-nums text-slate-900 whitespace-nowrap">
                              {hourlyDelta > 0 ? `+${hourlyDelta}` : hourlyDelta} giờ
                            </span>
                            <button
                              type="button"
                              aria-label="Tăng 1 giờ"
                              disabled={
                                isSubmitting ||
                                hourlyAnalysis.plannedHours + hourlyDelta >= 72
                              }
                              onClick={() => applyHourlyAdjustment(hourlyDelta + 1)}
                              className="flex h-10 w-10 items-center justify-center text-base font-black text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                          <span className="rounded-lg bg-slate-200/80 px-2.5 py-1 text-xs font-bold text-slate-800 tabular-nums whitespace-nowrap">
                            Tổng: {hourlyAnalysis.plannedHours + hourlyDelta} giờ
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <label
                            htmlFor="hourly-adjust-amount"
                            className="text-sm font-bold text-slate-800 whitespace-nowrap"
                          >
                            {hourlyDelta > 0 ? "Số tiền thêm:" : "Số tiền giảm:"}
                          </label>
                          <input
                            id="hourly-adjust-amount"
                            type="text"
                            inputMode="numeric"
                            value={hourlyAdjustAmountInput}
                            onChange={(e) => applyHourlyAdjustment(hourlyDelta, e.target.value)}
                            placeholder="VD: 50.000"
                            disabled={isSubmitting}
                            className="h-10 w-36 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-right text-base font-black tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-400 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium text-slate-600 text-pretty">
                          {hourlyDelta > 0
                            ? "Tự đồng bộ vào mục Phụ thu kèm lý do ở cột thanh toán (để trống nếu miễn phí)."
                            : "Tự đồng bộ vào mục Giảm giá kèm lý do ở cột thanh toán."}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyHourlyAdjustment(hourlyDelta, "50000")}
                            disabled={isSubmitting}
                            className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                          >
                            50.000 ₫
                          </button>
                          <button
                            type="button"
                            onClick={() => applyHourlyAdjustment(hourlyDelta, "100000")}
                            disabled={isSubmitting}
                            className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                          >
                            100.000 ₫
                          </button>
                          {hourlyUnitRef > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                applyHourlyAdjustment(
                                  hourlyDelta,
                                  String(hourlyUnitRef * Math.abs(hourlyDelta)),
                                )
                              }
                              disabled={isSubmitting}
                              className="min-h-[34px] rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800 hover:bg-blue-100 transition cursor-pointer whitespace-nowrap"
                            >
                              Gợi ý {formatVnd(hourlyUnitRef * Math.abs(hourlyDelta))}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  )}

                  {hourlyTimeEditorOpen ? (
                    <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-200 pt-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="hourly-custom-checkout-time"
                          className="block text-xs font-bold text-slate-700"
                        >
                          Mốc giờ trả phòng ghi nhận
                        </label>
                        <ViDateTimeInput
                          id="hourly-custom-checkout-time"
                          ariaLabel="Mốc giờ trả phòng ghi nhận"
                          value={
                            hourlyCustomTimeInput ||
                            toVietnamDateTimeLocalValue(referenceCheckOutDate)
                          }
                          onChange={(nextVal) => {
                            paymentAttempt.current = null;
                            setHourlyCustomTimeInput(nextVal);
                          }}
                          disabled={isSubmitting}
                          className="h-10 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold tabular-nums text-slate-900 outline-none focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {plannedCheckOutDate.getTime() <= modalOpenedAt.getTime() ? (
                          <button
                            type="button"
                            onClick={() => {
                              paymentAttempt.current = null;
                              setHourlyCustomTimeInput(
                                toVietnamDateTimeLocalValue(plannedCheckOutDate),
                              );
                            }}
                            disabled={isSubmitting}
                            className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                          >
                            Bằng giờ dự kiến
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            paymentAttempt.current = null;
                            setHourlyCustomTimeInput(toVietnamDateTimeLocalValue(new Date()));
                          }}
                          disabled={isSubmitting}
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                        >
                          Giờ hiện tại
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {/* Bảng rà soát chi tiết bảng kê tiền phòng & dịch vụ */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-3">
                <div className="flex items-center gap-2">
                  <VsIcon name="receipt_long" className="text-lg text-slate-600" />
                  <span className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    Rà soát bảng kê chi phí
                  </span>
                  {effectiveFolioContext?.folio?.folioNumber && (
                    <span className="rounded-md bg-slate-200/80 px-2.5 py-0.5 text-xs font-mono font-bold text-slate-700 whitespace-nowrap">
                      Hóa đơn: {effectiveFolioContext.folio.folioNumber}
                    </span>
                  )}
                </div>
                {Number(effectiveFolioContext?.summary?.discount ?? 0) > 0 ? (
                  <span className="rounded-md bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-xs font-bold text-rose-700 whitespace-nowrap">
                    Giảm trừ: -{formatVnd(effectiveFolioContext?.summary?.discount)}
                  </span>
                ) : null}
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {isFolioLoading ? (
                  <div className="py-5 text-center text-sm text-slate-500 font-medium">
                    Đang tải chi tiết bảng kê chi phí...
                  </div>
                ) : effectiveFolioContext?.items && effectiveFolioContext.items.length > 0 ? (
                  effectiveFolioContext.items.map((item, idx) => (
                    <div key={item.id || idx} className="flex items-center justify-between px-4 py-3 text-sm sm:text-base">
                      <div className="min-w-0 pr-3">
                        <p className="font-semibold text-slate-900 truncate">{item.nameSnapshot || "Dịch vụ"}</p>
                        <p className="text-slate-500 text-xs sm:text-sm">
                          Số lượng: {item.quantity} · Đơn giá: {formatVnd(item.unitPriceSnapshot)}
                        </p>
                      </div>
                      <div className="font-bold text-slate-900 tabular-nums shrink-0">
                        {formatVnd(item.totalSnapshot)}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="flex items-center justify-between px-4 py-3 text-sm sm:text-base">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {stay.billingMode === "HOURLY"
                          ? `Tiền phòng theo giờ${stay.hourlyDurationHours ? ` (${stay.hourlyDurationHours} giờ)` : ""}`
                          : "Tiền phòng lưu trú"}
                      </p>
                      <p className="text-slate-500 text-xs sm:text-sm">
                        {stay.billingMode === "HOURLY"
                          ? "Giá thỏa thuận theo giờ"
                          : "Giá niêm yết theo lượt đặt phòng"}
                      </p>
                    </div>
                    <div className="font-bold text-slate-900 tabular-nums">
                      {formatVnd(
                        effectiveFolioContext?.summary?.total != null
                          ? effectiveFolioContext.summary.total
                          : stay.nightlyRateSnapshot || 0,
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {activeServiceRequests.length > 0 ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-amber-950">
                  <VsIcon name="room_service" className="text-lg text-amber-700 shrink-0" />
                  <span>Xác nhận yêu cầu dịch vụ đang chờ trước khi trả phòng</span>
                </div>
                <div className="space-y-2.5">
                  {activeServiceRequests.map((req) => {
                    const decision = serviceDecisions[req.id];
                    const lineTotal = Number(req.unitPrice || 0) * Number(req.quantity || 1);
                    return (
                      <div
                        key={req.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm sm:text-base font-semibold text-slate-900">
                            {req.name} × {req.quantity}
                          </p>
                          <p className="text-xs sm:text-sm text-slate-600 tabular-nums">
                            Thành tiền: {formatVnd(lineTotal)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              paymentAttempt.current = null;
                              setPaymentAmount(undefined);
    setChangeAmountInput("");
                              setServiceDecisions((prev) => ({ ...prev, [req.id]: "provided" }));
                            }}
                            className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs sm:text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                              decision === "provided"
                                ? "border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600/30"
                                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            Đã cung cấp
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              paymentAttempt.current = null;
                              setPaymentAmount(undefined);
    setChangeAmountInput("");
                              setServiceDecisions((prev) => ({ ...prev, [req.id]: "cancelled" }));
                            }}
                            className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs sm:text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                              decision === "cancelled"
                                ? "border-rose-600 bg-rose-50 text-rose-900 ring-1 ring-rose-600/30"
                                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            Hủy bỏ
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {/* Cột phải: Box Quyết toán Vàng đồng nhất với Thanh toán & Doanh thu */}
          <div className="lg:col-span-5 min-w-0 flex flex-col rounded-2xl border border-[#d4af37]/50 bg-gradient-to-br from-[#2a1b08] via-[#38240b] to-[#1a1004] text-white shadow-2xl overflow-hidden">
            <div className="border-b border-[#d4af37]/30 bg-[#1c1204]/80 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-black uppercase tracking-wider text-[#fce8b3]">
                  {refundDue > 0
                    ? "Khách sạn trả lại"
                    : paidDepositsTotal > 0
                      ? "Còn phải thu"
                      : "Tổng tiền"}
                </p>
                <span className="rounded-full bg-[#f59e0b]/30 px-3 py-1 text-xs font-black text-[#ffe270] border border-[#f59e0b]/60 shadow-xs whitespace-nowrap">
                  VND
                </span>
              </div>
              <p
                className={`vs-display text-3xl font-black tracking-tight drop-shadow-md break-words mt-1 ${
                  refundDue > 0 ? "text-sky-300" : "text-[#ffe270]"
                }`}
              >
                {formatVnd(refundDue > 0 ? refundDue : remainingDue)}
              </p>
            </div>

            <div className="p-4 space-y-3.5">
              <dl className="space-y-2 text-xs sm:text-sm text-[#fff3d1]">
                <div className="flex justify-between items-center">
                  <dt className="text-amber-100 font-bold">🏨 Tạm tính phòng &amp; dịch vụ</dt>
                  <dd className="font-black text-white tabular-nums">{formatVnd(folioTotal)}</dd>
                </div>

                {paidDepositsTotal > 0 ? (
                  <div className="flex justify-between items-center border-t border-[#d4af37]/20 pt-2">
                    <dt className="text-emerald-300 font-extrabold">💳 Đã đặt cọc / Đã trả</dt>
                    <dd className="font-black text-emerald-400 tabular-nums">
                      -{formatVnd(currentInvoice ? currentInvoice.paidAmount : paidDepositsTotal)}
                    </dd>
                  </div>
                ) : null}
              </dl>

              {/* Phụ thu & Giảm giá (chỉ áp dụng trước khi xuất hóa đơn) */}
              {!currentInvoice ? (
                <div className="space-y-3 border-t border-[#d4af37]/25 pt-3">
                  {/* Phụ thu */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-amber-100 font-extrabold text-xs sm:text-sm">
                        Phụ thu (Tăng giá)
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={surchargeInput}
                        onChange={(e) => {
                          const nextVal = formatNumberOrPercentInput(e.target.value);
                          paymentAttempt.current = null;
                          setPaymentAmount(undefined);
    setChangeAmountInput("");
                          setRefundAmount(undefined);
                          setSurchargeInput(nextVal);
                          if (hourlyDelta > 0) {
                            setHourlyAdjustAmountInput(formatNumberInput(nextVal));
                          }
                        }}
                        placeholder="0 hoặc 10%"
                        disabled={isSubmitting}
                        className="h-11 w-40 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                    </div>
                    <input
                      type="text"
                      value={surchargeNote}
                      onChange={(e) => setSurchargeNote(e.target.value)}
                      placeholder="Lý do phụ thu..."
                      disabled={isSubmitting}
                      className="h-11 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-xs font-medium text-amber-100/80 whitespace-nowrap">
                        Tính vào sổ:
                      </span>
                      <div className="inline-flex rounded-lg border border-[#d4af37]/40 bg-[#1c1204]/90 p-0.5">
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => {
                            paymentAttempt.current = null;
                            setSurchargeReportCategory("ROOM");
                          }}
                          className={`rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            surchargeReportCategory === "ROOM"
                              ? "!bg-[#fbbf24] !text-[#1c1204] shadow-sm"
                              : "!bg-transparent text-[#ffe270]/85 hover:text-[#ffe270]"
                          }`}
                        >
                          Tiền phòng
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => {
                            paymentAttempt.current = null;
                            setSurchargeReportCategory("OTHER");
                          }}
                          className={`rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            surchargeReportCategory === "OTHER"
                              ? "!bg-[#fbbf24] !text-[#1c1204] shadow-sm"
                              : "!bg-transparent text-[#ffe270]/85 hover:text-[#ffe270]"
                          }`}
                        >
                          Dịch vụ khác
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-nowrap gap-1 justify-end overflow-x-auto no-scrollbar pt-0.5">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          paymentAttempt.current = null;
                          setPaymentAmount(undefined);
    setChangeAmountInput("");
                          setRefundAmount(undefined);
                          setSurchargeInput("5%");
                          if (!surchargeNote) setSurchargeNote("Phụ thu 5%");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                      >
                        +5%
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          paymentAttempt.current = null;
                          setPaymentAmount(undefined);
    setChangeAmountInput("");
                          setRefundAmount(undefined);
                          setSurchargeInput("10%");
                          if (!surchargeNote) setSurchargeNote("Phụ thu 10%");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                      >
                        +10%
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          paymentAttempt.current = null;
                          setPaymentAmount(undefined);
    setChangeAmountInput("");
                          setRefundAmount(undefined);
                          setSurchargeInput(formatNumberInput("50000"));
                          setSurchargeNote("Phụ thu nhận phòng sớm");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                      >
                        +50k Sớm
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          paymentAttempt.current = null;
                          setPaymentAmount(undefined);
    setChangeAmountInput("");
                          setRefundAmount(undefined);
                          setSurchargeInput(formatNumberInput("100000"));
                          setSurchargeNote("Phụ thu trả phòng muộn");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                      >
                        +100k Muộn
                      </button>
                    </div>
                  </div>

                  {/* Giảm giá */}
                  <div className="space-y-1.5 border-t border-[#d4af37]/25 pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-amber-100 font-extrabold text-xs sm:text-sm">
                        Giảm giá
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={discountInput}
                        onChange={(e) => {
                          const nextVal = formatNumberOrPercentInput(e.target.value);
                          paymentAttempt.current = null;
                          setPaymentAmount(undefined);
    setChangeAmountInput("");
                          setRefundAmount(undefined);
                          setDiscountInput(nextVal);
                          if (hourlyDelta < 0) {
                            setHourlyAdjustAmountInput(formatNumberInput(nextVal));
                          }
                        }}
                        placeholder="0 hoặc 10%"
                        disabled={isSubmitting}
                        className="h-11 w-40 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black text-[#fef08a] placeholder-[#fef08a]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                    </div>
                    <input
                      type="text"
                      value={discountNote}
                      onChange={(e) => setDiscountNote(e.target.value)}
                      placeholder="Lý do giảm giá..."
                      disabled={isSubmitting}
                      className="h-11 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-[#fef08a] placeholder-[#fef08a]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24] disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-xs font-medium text-amber-100/80 whitespace-nowrap">
                        Tính vào sổ:
                      </span>
                      <div className="inline-flex rounded-lg border border-[#d4af37]/40 bg-[#1c1204]/90 p-0.5">
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => {
                            paymentAttempt.current = null;
                            setDiscountReportCategory("ROOM");
                          }}
                          className={`rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            discountReportCategory === "ROOM"
                              ? "!bg-[#fbbf24] !text-[#1c1204] shadow-sm"
                              : "!bg-transparent text-[#fef08a]/85 hover:text-[#fef08a]"
                          }`}
                        >
                          Tiền phòng
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => {
                            paymentAttempt.current = null;
                            setDiscountReportCategory("OTHER");
                          }}
                          className={`rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            discountReportCategory === "OTHER"
                              ? "!bg-[#fbbf24] !text-[#1c1204] shadow-sm"
                              : "!bg-transparent text-[#fef08a]/85 hover:text-[#fef08a]"
                          }`}
                        >
                          Dịch vụ khác
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-nowrap gap-1 justify-end overflow-x-auto no-scrollbar pt-0.5">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          paymentAttempt.current = null;
                          setPaymentAmount(undefined);
    setChangeAmountInput("");
                          setRefundAmount(undefined);
                          setDiscountInput("5%");
                          setDiscountNote("Giảm giá 5% Khách VIP");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                      >
                        -5% VIP
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          paymentAttempt.current = null;
                          setPaymentAmount(undefined);
    setChangeAmountInput("");
                          setRefundAmount(undefined);
                          setDiscountInput("10%");
                          setDiscountNote("Giảm giá 10% Khách VIP");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                      >
                        -10% VIP
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          paymentAttempt.current = null;
                          setPaymentAmount(undefined);
    setChangeAmountInput("");
                          setRefundAmount(undefined);
                          setDiscountInput("15%");
                          setDiscountNote("Ưu đãi voucher -15%");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#d4af37]/30"
                      >
                        -15% Voucher
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Khu vực Thanh toán / Công nợ / Hoàn tiền */}
              <div className="border-t border-[#d4af37]/25 pt-3 space-y-3">
                {remainingDue === 0 ? (
                  <div className="space-y-3">
                    {refundDue > 0 ? (
                      <div className="rounded-xl border border-sky-400/50 bg-sky-950/50 p-3 text-xs font-semibold text-sky-200 flex items-center gap-2 text-pretty">
                        <VsIcon name="account_balance_wallet" className="text-lg text-sky-300 shrink-0" />
                        <span>
                          Khách đã đặt cọc / trả trước dư {formatVnd(refundDue)} so với tổng chi phí.
                        </span>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-3 text-xs font-semibold text-emerald-200 flex items-center gap-2 text-pretty">
                        <VsIcon name="check_circle" className="text-lg text-emerald-300 shrink-0" />
                        <span>Khách đã thanh toán đủ 100% tiền cọc / trả trước. Không còn số dư cần thu thêm.</span>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-bold text-sky-200">
                      <input
                        type="checkbox"
                        checked={isRefundToGuest}
                        onChange={(e) => {
                          paymentAttempt.current = null;
                          setRefundOverride(e.target.checked);
                        }}
                        disabled={isSubmitting}
                        className="h-4 w-4 rounded border-sky-400/70 bg-[#1c1204] text-sky-500 focus:ring-sky-400"
                      />
                      <span>Khách sạn trả lại khách</span>
                    </label>

                    {isRefundToGuest ? (
                      <div className="space-y-2.5 rounded-xl border border-sky-400/50 bg-sky-950/40 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-sky-100">
                            Số tiền trả lại (VND)
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="1000"
                            value={refundAmount ?? (refundDue > 0 ? String(refundDue) : "")}
                            onChange={(e) => {
                              paymentAttempt.current = null;
                              setRefundAmount(e.target.value);
                            }}
                            placeholder={refundDue > 0 ? String(refundDue) : "Nhập số tiền"}
                            className="h-11 w-40 rounded-xl border border-sky-400/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black tabular-nums text-sky-200 placeholder-sky-200/50 outline-none focus:border-sky-400 focus:ring-1 focus:ring-sky-400"
                          />
                        </div>

                        <PaymentMethodSplitInput
                          label="Phương thức trả lại"
                          required
                          value={refundSplit}
                          onChange={(next) => {
                            paymentAttempt.current = null;
                            setRefundSplit(next);
                          }}
                          totalAmount={Number(refundAmount ?? (refundDue > 0 ? refundDue : 0)) || 0}
                          allowedMethods={["CASH", "BANK_TRANSFER"]}
                          variant="gold-dark"
                          compact
                          disabled={isSubmitting}
                          idPrefix="checkout-refund-payment"
                        />

                        <input
                          type="text"
                          value={paymentNote}
                          onChange={(e) => setPaymentNote(e.target.value)}
                          placeholder="Ghi chú hoàn tiền (VD: Trả lại tiền cọc dư)..."
                          className="h-11 w-full rounded-xl border border-sky-400/40 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-sky-100 placeholder-sky-200/60 outline-none focus:border-sky-400 focus:ring-1 focus:ring-sky-400"
                        />
                      </div>
                    ) : refundDue > 0 ? (
                      <div className="rounded-xl border border-amber-400/50 bg-amber-950/50 p-3 text-xs font-semibold text-amber-200 text-pretty">
                        Chưa trả lại ngay: Khoản dư cọc {formatVnd(refundDue)} sẽ được ghi nhận là số âm (-{formatVnd(refundDue)}) ở cột Còn nợ trên Sổ doanh thu với trạng thái KS nợ khách để theo dõi hoàn sau.
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs sm:text-sm font-bold text-rose-200">
                      <input
                        type="checkbox"
                        checked={effectiveIsGuestUnpaid}
                        onChange={(e) => handleToggleGuestUnpaid(e.target.checked)}
                        disabled={isSubmitting}
                        className="h-4 w-4 rounded border-rose-400/70 bg-[#1c1204] text-rose-500 focus:ring-rose-400"
                      />
                      <span>Khách chưa trả tiền (ghi nhận công nợ)</span>
                    </label>

                    {effectiveIsGuestUnpaid ? (
                      <div className="space-y-2 rounded-xl border border-rose-400/50 bg-rose-950/50 p-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor={`${titleId}-unpaid-paid`}
                              className="text-xs font-extrabold text-rose-100"
                            >
                              Khách đã trả (VND)
                            </label>
                            <input
                              id={`${titleId}-unpaid-paid`}
                              type="text"
                              inputMode="numeric"
                              value={unpaidPaidInput}
                              onChange={(e) => {
                                unpaidPaymentAttempt.current = null;
                                setUnpaidPaidInput(formatNumberInput(e.target.value));
                              }}
                              placeholder="0"
                              disabled={isSubmitting}
                              className="h-11 w-40 rounded-xl border border-rose-400/50 bg-[#1c1204]/90 px-3 py-1.5 text-right text-base font-bold tabular-nums text-rose-100 placeholder-rose-200/60 outline-none focus:border-rose-400 focus:ring-1 focus:ring-rose-400"
                            />
                          </div>
                          {unpaidPaidNow > 0 ? (
                            <div className="flex items-center justify-end gap-1.5">
                              {(["CASH", "BANK_TRANSFER"] as const).map((method) => (
                                <button
                                  key={method}
                                  type="button"
                                  disabled={isSubmitting}
                                  aria-pressed={unpaidPaidMethod === method}
                                  onClick={() => {
                                    unpaidPaymentAttempt.current = null;
                                    setUnpaidPaidMethod(method);
                                  }}
                                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                                    unpaidPaidMethod === method
                                      ? "border-rose-300 bg-rose-500/30 text-rose-50"
                                      : "border-rose-400/40 bg-transparent text-rose-200 hover:bg-rose-500/10"
                                  }`}
                                >
                                  {method === "CASH" ? "Tiền mặt" : "Chuyển khoản"}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                        <p className="text-xs font-semibold text-rose-200 text-pretty">
                          {unpaidPaidNow > 0
                            ? unpaidPaidNow >= remainingDue
                              ? `Khách đã trả đủ ${formatVnd(remainingDue)}. Vui lòng bỏ chọn ghi nhận công nợ để thu tiền như bình thường.`
                              : `Khách trả trước ${formatVnd(unpaidPaidNow)}; phần còn lại ${formatVnd(unpaidDebtAmount)} sẽ được ghi nhận vào công nợ khách hàng và đồng bộ lên Sổ doanh thu.`
                            : `Số tiền chưa thanh toán (${formatVnd(remainingDue)}) sẽ được ghi nhận vào công nợ khách hàng và đồng bộ lên Sổ doanh thu.`}
                        </p>
                        <input
                          type="text"
                          value={unpaidNote}
                          onChange={(e) => setUnpaidNote(e.target.value)}
                          placeholder="Lý do chưa trả (VD: Hẹn chuyển khoản sau)..."
                          className="h-11 w-full rounded-xl border border-rose-400/50 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-rose-100 placeholder-rose-200/60 outline-none focus:border-rose-400 focus:ring-1 focus:ring-rose-400"
                        />
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-amber-100">
                              Tiền trả lại khách (VND)
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={changeAmountInput}
                              onChange={(e) => {
                                paymentAttempt.current = null;
                                setChangeAmountInput(formatNumberInput(e.target.value));
                              }}
                              placeholder="0"
                              aria-label="Tiền trả lại khách (VND)"
                              className="h-11 w-40 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-3 py-1.5 text-right text-base font-black tabular-nums text-[#ffe270] placeholder-[#ffe270]/50 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                            />
                          </div>
                          {Number(changeAmountInput.replace(/\D/g, "")) > 0 ? (
                            <p className="text-xs text-amber-200/90 text-pretty">
                              Hiển thị ở cột Khách trả lại trên Sổ doanh thu, không làm thay đổi doanh thu thực tế.
                            </p>
                          ) : null}
                        </div>

                        <PaymentMethodSplitInput
                          label="Phương thức thanh toán"
                          required
                          value={paymentSplit}
                          onChange={(next) => {
                            paymentAttempt.current = null;
                            setPaymentSplit(next);
                          }}
                          totalAmount={remainingDue || 0}
                          allowedMethods={["CASH", "BANK_TRANSFER"]}
                          variant="gold-dark"
                          compact
                          disabled={isSubmitting}
                          idPrefix="checkout-settlement-payment"
                        />

                        <input
                          type="text"
                          value={paymentNote}
                          onChange={(e) => setPaymentNote(e.target.value)}
                          placeholder="Ghi chú thanh toán (VD: Thu tiền tại quầy)..."
                          className="h-11 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-3.5 py-2 text-sm font-medium text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="border-t border-slate-200 px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 bg-slate-50 shrink-0 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2.5 cursor-pointer text-sm sm:text-base font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={autoMarkReady}
              onChange={(e) => setAutoMarkReady(e.target.checked)}
              className="h-5 w-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>Đánh dấu phòng sạch &amp; sẵn sàng đón khách mới ngay</span>
          </label>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="inline-flex min-h-[46px] items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm sm:text-base font-bold text-slate-700 transition hover:bg-slate-100 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <span>Hủy bỏ</span>
            </button>

            <button
              type="button"
              disabled={isSubmitting || isCheckoutBlocked || !effectiveFolioContext}
              onClick={() => void handleSettlePaymentAndCheckout()}
              className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-sm sm:text-base font-bold text-white shadow-md transition active:scale-[0.98] cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                remainingDue > 0 && effectiveIsGuestUnpaid
                  ? "bg-rose-700 hover:bg-rose-800"
                  : isRefundToGuest
                    ? "bg-sky-700 hover:bg-sky-800"
                    : "bg-emerald-700 hover:bg-emerald-800"
              }`}
            >
              <VsIcon name="done_all" className="text-lg" />
              <span>
                {isSubmitting
                  ? "Đang xử lý..."
                  : remainingDue > 0 && effectiveIsGuestUnpaid
                    ? "Xác nhận công nợ & Trả phòng"
                    : isRefundToGuest
                      ? "Xác nhận trả lại khách & Trả phòng"
                      : remainingDue === 0 && refundDue > 0
                        ? "Hoàn tất (giữ lại dư cọc)"
                        : remainingDue === 0
                          ? "Hoàn tất trả phòng"
                          : "Xác nhận thu nốt & Trả phòng"}
              </span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
