"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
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
  const [discountInput, setDiscountInput] = useState("");
  const [discountNote, setDiscountNote] = useState("");
  const adjustmentAttemptIdsRef = useRef<Record<string, string>>({});
  const [paymentAmount, setPaymentAmount] = useState<string | undefined>(undefined);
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
  const [serviceDecisions, setServiceDecisions] = useState<
    Record<string, "provided" | "cancelled">
  >({});

  // Option to auto-mark room as clean/ready after checkout to immediately receive next guest
  const [autoMarkReady, setAutoMarkReady] = useState(true);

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

  const surchargeParsed = useMemo(
    () => (currentInvoice ? { amount: 0, isPercentage: false, percentage: 0 } : parseAmountOrPercentage(surchargeInput, folioTotal)),
    [currentInvoice, surchargeInput, folioTotal],
  );
  const discountParsed = useMemo(
    () => (currentInvoice ? { amount: 0, isPercentage: false, percentage: 0 } : parseAmountOrPercentage(discountInput, folioTotal)),
    [currentInvoice, discountInput, folioTotal],
  );
  const adjustedFolioTotal = useMemo(() => {
    if (currentInvoice?.totalAmount != null) return Number(currentInvoice.totalAmount);
    return Math.max(0, folioTotal + surchargeParsed.amount - discountParsed.amount);
  }, [currentInvoice, folioTotal, surchargeParsed.amount, discountParsed.amount]);

  const folioMissingRoomCharge = useMemo(() => {
    const items = effectiveFolioContext?.items ?? [];
    if (isFolioLoading || isFolioError) return false;
    const roomRate = Number(
      stay.nightlyRateSnapshot ??
        room.effectivePrice ??
        room.price ??
        room.basePrice ??
        room.roomType?.basePrice ??
        0,
    );
    const isHourlyStay = stay.billingMode === "HOURLY";
    const start = new Date(stay.checkedInAt || stay.plannedCheckInAt || "");
    const end = new Date(stay.plannedCheckOutAt || "");
    const nights = isHourlyStay
      ? 1
      : Number.isFinite(start.getTime()) && Number.isFinite(end.getTime())
        ? Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000))
        : 1;
    const expectedRoomCharge = Number.isFinite(roomRate) && roomRate > 0 ? roomRate * nights : 0;
    return isFolioMissingRoomCharge({ items, folioTotal: baseFolioTotal, expectedRoomCharge });
  }, [baseFolioTotal, effectiveFolioContext?.items, isFolioError, isFolioLoading, room, stay]);

  const isCheckoutBlocked =
    isFolioLoading ||
    isFolioError ||
    isFolioQueryFetching ||
    folioMissingRoomCharge ||
    unresolvedServiceCount > 0;

  // Remaining balance & excess deposit refund due
  const remainingDue = checkoutRemainingBalance({
    invoice: currentInvoice, total: adjustedFolioTotal, deposits: paidDepositsTotal,
  });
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

  // Handler for Option 1: Thu nốt tiền / Trả lại khách / Khách không trả tiền & Trả phòng
  async function handleSettlePaymentAndCheckout() {
    if (submittingRef.current || isCheckoutBlocked || !effectiveFolioContext) return;

    if (!currentInvoice && folioTotal + surchargeParsed.amount - discountParsed.amount < 0) {
      await showWarningAlert(
        "Giảm giá vượt quá tổng tiền",
        "Số tiền giảm giá không được làm tổng tiền trở thành số âm.",
      );
      return;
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
    }> = [];
    if (!currentInvoice) {
      if (surchargeParsed.amount > 0) {
        const noteText = surchargeNote.trim();
        const key = `${folioIdForAdjustments}:surcharge:${surchargeParsed.amount}:${noteText}`;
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
        });
      }
      if (discountParsed.amount > 0) {
        const noteText = discountNote.trim();
        const key = `${folioIdForAdjustments}:discount:${discountParsed.amount}:${noteText}`;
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
        });
      }
    }

    if (remainingDue > 0 && isGuestUnpaid) {
      submittingRef.current = true;
      setIsSubmitting(true);
      try {
        const result = await settleUnpaidCheckout({
          folioId: effectiveFolioContext.folio?.id,
          hasInvoice: Boolean(currentInvoice),
          hasPendingReconciliations: reconciliations.length > 0,
          autoMarkReady,
          issueInvoice: () =>
            staffRoomsRepository.issueCheckoutInvoice(
              hotelId,
              effectiveFolioContext.folio!.id,
              remainingDue,
              reconciliations,
              adjustments,
            ),
          transferToReceivable: () =>
            staffRoomsRepository.transferStayToReceivable(hotelId, stay.id, {
              debtorName: stay.guestDisplayName || "Khách lưu trú",
              amount: remainingDue,
              notes: unpaidNote.trim() || "Khách không trả tiền khi trả phòng",
            }),
          markRoomReady: async () => {
            const { items } = await staffRoomsRepository.list(hotelId, { q: room.roomNumber ?? undefined, limit: 100 });
            const currentRoom = items.find((item) => item.id === room.id);
            if (!currentRoom?.updatedAt) throw new Error("CHECKOUT_ROOM_VERSION_UNAVAILABLE");
            await staffRoomsRepository.markRoomReady(hotelId, room.id, currentRoom.updatedAt);
          },
        });
        submittingRef.current = false;
        setIsSubmitting(false);
        await showSuccessAlert(
          "Đã ghi nhận công nợ & Trả phòng",
          result.roomReady
            ? `Phòng ${room.roomNumber} đã chuyển công nợ (${formatVnd(remainingDue)}) và sẵn sàng đón khách mới.`
            : `Phòng ${room.roomNumber} đã chuyển công nợ (${formatVnd(remainingDue)}) và đang chờ dọn.`,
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
              : staffRoomsRepository.checkOutStay(hotelId, stay.id, { nextRoomStatus: "PROCESSING" }),
          markRoomReady: async () => {
            const { items } = await staffRoomsRepository.list(hotelId, { q: room.roomNumber ?? undefined, limit: 100 });
            const currentRoom = items.find((item) => item.id === room.id);
            if (!currentRoom?.updatedAt) throw new Error("CHECKOUT_ROOM_VERSION_UNAVAILABLE");
            await staffRoomsRepository.markRoomReady(hotelId, room.id, currentRoom.updatedAt);
          },
        });
        submittingRef.current = false;
        setIsSubmitting(false);
        await showSuccessAlert(
          "Trả lại khách & Trả phòng thành công",
          result.roomReady
            ? `Đã hoàn ${formatVnd(targetRefundAmount)} cho khách. Phòng ${room.roomNumber} đã sẵn sàng đón khách mới.`
            : `Đã hoàn ${formatVnd(targetRefundAmount)} cho khách. Phòng ${room.roomNumber} đang chờ dọn.`,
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
          ),
        confirmPayment: (invoiceId, amount) => staffRoomsRepository.confirmCheckoutPayment(hotelId, invoiceId, {
          method: amount ? resolvedMethod : "MANUAL",
          amount,
          ...(amount && resolvedSplits ? { splits: resolvedSplits } : {}),
          note: paymentNote.trim() || "Thanh toán trả phòng tại quầy",
          clientRequestId: paymentAttempt.current!,
        }),
        checkOutStay: () => stay.status === "CHECKED_OUT" ? Promise.resolve() :
          staffRoomsRepository.checkOutStay(hotelId, stay.id, { nextRoomStatus: "PROCESSING" }),
        markRoomReady: async () => {
          const { items } = await staffRoomsRepository.list(hotelId, { q: room.roomNumber ?? undefined, limit: 100 });
          const currentRoom = items.find((item) => item.id === room.id);
          if (!currentRoom?.updatedAt) throw new Error("CHECKOUT_ROOM_VERSION_UNAVAILABLE");
          await staffRoomsRepository.markRoomReady(hotelId, room.id, currentRoom.updatedAt);
        },
      });
      submittingRef.current = false;
      setIsSubmitting(false);
      await showSuccessAlert("Trả phòng thành công", result.roomReady
        ? `Phòng ${room.roomNumber} đã sẵn sàng đón khách mới.`
        : autoMarkReady ? "Đã trả phòng. Chưa thể xác nhận phòng sẵn sàng; vui lòng kiểm tra trạng thái phòng."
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
                          paymentAttempt.current = null;
                          setSurchargeInput(formatNumberOrPercentInput(e.target.value));
                        }}
                        placeholder="0 hoặc 10%"
                        disabled={isSubmitting}
                        className="h-9 w-36 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-2.5 py-1 text-right text-sm font-black text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                      />
                    </div>
                    <input
                      type="text"
                      value={surchargeNote}
                      onChange={(e) => setSurchargeNote(e.target.value)}
                      placeholder="Lý do phụ thu..."
                      disabled={isSubmitting}
                      className="h-8 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-2.5 py-1 text-xs font-medium text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                    />
                    <div className="flex flex-nowrap gap-1 justify-end overflow-x-auto no-scrollbar pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSurchargeInput("5%");
                          if (!surchargeNote) setSurchargeNote("Phụ thu 5%");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                      >
                        +5%
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSurchargeInput("10%");
                          if (!surchargeNote) setSurchargeNote("Phụ thu 10%");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                      >
                        +10%
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSurchargeInput(formatNumberInput("50000"));
                          setSurchargeNote("Phụ thu nhận phòng sớm");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                      >
                        +50k Sớm
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSurchargeInput(formatNumberInput("100000"));
                          setSurchargeNote("Phụ thu trả phòng muộn");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#ffe270] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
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
                          paymentAttempt.current = null;
                          setDiscountInput(formatNumberOrPercentInput(e.target.value));
                        }}
                        placeholder="0 hoặc 10%"
                        disabled={isSubmitting}
                        className="h-9 w-36 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-2.5 py-1 text-right text-sm font-black text-[#fef08a] placeholder-[#fef08a]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                      />
                    </div>
                    <input
                      type="text"
                      value={discountNote}
                      onChange={(e) => setDiscountNote(e.target.value)}
                      placeholder="Lý do giảm giá..."
                      disabled={isSubmitting}
                      className="h-8 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-2.5 py-1 text-xs font-medium text-[#fef08a] placeholder-[#fef08a]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                    />
                    <div className="flex flex-nowrap gap-1 justify-end overflow-x-auto no-scrollbar pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setDiscountInput("5%");
                          setDiscountNote("Giảm giá 5% Khách VIP");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                      >
                        -5% VIP
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDiscountInput("10%");
                          setDiscountNote("Giảm giá 10% Khách VIP");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
                      >
                        -10% VIP
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDiscountInput("15%");
                          setDiscountNote("Ưu đãi voucher -15%");
                        }}
                        className="rounded-lg bg-[#d4af37]/30 px-2 py-0.5 text-xs font-bold text-[#fef08a] hover:bg-[#d4af37]/50 border border-[#d4af37]/50 transition shrink-0 whitespace-nowrap cursor-pointer"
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
                            className="h-9 w-36 rounded-xl border border-sky-400/70 bg-[#1c1204] px-2.5 py-1 text-right text-sm font-black tabular-nums text-sky-200 placeholder-sky-200/50 outline-none focus:border-sky-400 focus:ring-1 focus:ring-sky-400"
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
                          className="h-8 w-full rounded-xl border border-sky-400/40 bg-[#1c1204]/90 px-2.5 py-1 text-xs font-medium text-sky-100 placeholder-sky-200/60 outline-none focus:border-sky-400 focus:ring-1 focus:ring-sky-400"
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
                        checked={isGuestUnpaid}
                        onChange={(e) => {
                          paymentAttempt.current = null;
                          setIsGuestUnpaid(e.target.checked);
                        }}
                        disabled={isSubmitting}
                        className="h-4 w-4 rounded border-rose-400/70 bg-[#1c1204] text-rose-500 focus:ring-rose-400"
                      />
                      <span>Khách chưa trả tiền (ghi nhận công nợ)</span>
                    </label>

                    {isGuestUnpaid ? (
                      <div className="space-y-2 rounded-xl border border-rose-400/50 bg-rose-950/50 p-3">
                        <p className="text-xs font-semibold text-rose-200 text-pretty">
                          Số tiền chưa thanh toán ({formatVnd(remainingDue)}) sẽ được ghi nhận vào công nợ khách hàng và đồng bộ lên Sổ doanh thu.
                        </p>
                        <input
                          type="text"
                          value={unpaidNote}
                          onChange={(e) => setUnpaidNote(e.target.value)}
                          placeholder="Lý do chưa trả (VD: Hẹn chuyển khoản sau)..."
                          className="h-9 w-full rounded-xl border border-rose-400/50 bg-[#1c1204]/90 px-2.5 py-1 text-xs font-medium text-rose-100 placeholder-rose-200/60 outline-none focus:border-rose-400 focus:ring-1 focus:ring-rose-400"
                        />
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-amber-100">
                            Số tiền thực thu (VND)
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="1000"
                            value={paymentAmount ?? (remainingDue > 0 ? String(remainingDue) : "0")}
                            onChange={(e) => {
                              paymentAttempt.current = null;
                              setPaymentAmount(e.target.value);
                            }}
                            placeholder={remainingDue > 0 ? String(remainingDue) : "0"}
                            className="h-9 w-36 rounded-xl border border-[#d4af37]/70 bg-[#1c1204] px-2.5 py-1 text-right text-sm font-black tabular-nums text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
                          />
                        </div>

                        <PaymentMethodSplitInput
                          label="Phương thức thanh toán"
                          required
                          value={paymentSplit}
                          onChange={(next) => {
                            paymentAttempt.current = null;
                            setPaymentSplit(next);
                          }}
                          totalAmount={Number(paymentAmount ?? remainingDue) || 0}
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
                          className="h-8 w-full rounded-xl border border-[#d4af37]/40 bg-[#1c1204]/90 px-2.5 py-1 text-xs font-medium text-[#ffe270] placeholder-[#ffe270]/60 outline-none focus:border-[#fbbf24] focus:ring-1 focus:ring-[#fbbf24]"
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
                remainingDue > 0 && isGuestUnpaid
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
                  : remainingDue > 0 && isGuestUnpaid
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
