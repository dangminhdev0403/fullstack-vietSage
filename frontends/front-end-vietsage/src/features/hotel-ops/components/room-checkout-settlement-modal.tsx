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

  // Form states for Payment, Refund, and Unpaid Guest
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
    const start = new Date(stay.checkedInAt || stay.plannedCheckInAt || "");
    const end = new Date(stay.plannedCheckOutAt || "");
    const nights =
      Number.isFinite(start.getTime()) && Number.isFinite(end.getTime())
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
    invoice: currentInvoice, total: folioTotal, deposits: paidDepositsTotal,
  });
  const refundDue = checkoutRefundDue({
    invoice: currentInvoice, total: folioTotal, deposits: paidDepositsTotal,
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

    const reconciliations = activeServiceRequests.map((req) => ({
      requestId: req.id,
      action: serviceDecisions[req.id] ?? "provided",
    }));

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
        className="my-auto flex flex-col w-full max-w-4xl lg:max-w-5xl rounded-2xl bg-white shadow-2xl border border-slate-200 text-slate-900 overflow-hidden max-h-[92vh] animate-in fade-in zoom-in-95 duration-200"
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
        <div className="p-6 overflow-y-auto space-y-5">
          <dl className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3">
            <div className="min-w-0 px-2.5 py-2">
              <dt className="text-sm sm:text-base font-semibold text-slate-700">Tổng tiền phòng &amp; dịch vụ</dt>
              <dd className="mt-0.5 text-xl sm:text-2xl font-black tabular-nums text-slate-900 wrap-anywhere">
                {formatVnd(folioTotal)}
              </dd>
            </div>
            <div className="min-w-0 px-2.5 py-2">
              <dt className="text-sm sm:text-base font-semibold text-slate-700">
                {currentInvoice ? "Đã thanh toán" : "Đã đặt cọc / Trả trước"}
              </dt>
              <dd className="mt-0.5 text-xl sm:text-2xl font-black tabular-nums text-emerald-700 wrap-anywhere">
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
              <dt className="text-sm sm:text-base font-semibold">
                {refundDue > 0 ? "Cần trả lại khách" : "Còn phải thu"}
              </dt>
              <dd className="mt-0.5 text-2xl sm:text-[26px] font-black tabular-nums wrap-anywhere">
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
                  <span className="rounded-md bg-slate-200/80 px-2.5 py-0.5 text-sm font-mono font-bold text-slate-700 whitespace-nowrap">
                    Hóa đơn: {effectiveFolioContext.folio.folioNumber}
                  </span>
                )}
              </div>
              {Number(effectiveFolioContext?.summary?.discount ?? 0) > 0 ? (
                <span className="rounded-md bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-sm font-bold text-rose-700 whitespace-nowrap">
                  Giảm trừ: -{formatVnd(effectiveFolioContext?.summary?.discount)}
                </span>
              ) : null}
            </div>

            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
              {isFolioLoading ? (
                <div className="py-5 text-center text-sm text-slate-500 font-medium">
                  Đang tải chi tiết bảng kê chi phí...
                </div>
              ) : effectiveFolioContext?.items && effectiveFolioContext.items.length > 0 ? (
                effectiveFolioContext.items.map((item, idx) => (
                  <div key={item.id || idx} className="flex items-center justify-between px-4 py-3 text-base">
                    <div className="min-w-0 pr-3">
                      <p className="font-semibold text-slate-900 truncate">{item.nameSnapshot || "Dịch vụ"}</p>
                      <p className="text-slate-500 text-sm">
                        Số lượng: {item.quantity} · Đơn giá: {formatVnd(item.unitPriceSnapshot)}
                      </p>
                    </div>
                    <div className="font-bold text-slate-900 tabular-nums shrink-0">
                      {formatVnd(item.totalSnapshot)}
                    </div>
                  </div>
                ))
              ) : (
                <div className="flex items-center justify-between px-4 py-3 text-base">
                  <div>
                    <p className="font-semibold text-slate-900">Tiền phòng lưu trú</p>
                    <p className="text-slate-500 text-sm">Giá niêm yết theo lượt đặt phòng</p>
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
                        <p className="text-base font-semibold text-slate-900">
                          {req.name} × {req.quantity}
                        </p>
                        <p className="text-sm text-slate-600 tabular-nums">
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
                          className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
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
                          className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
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

          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/50 p-5">
              {remainingDue === 0 ? (
                <div className="space-y-4">
                  {refundDue > 0 ? (
                    <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm sm:text-base font-semibold text-sky-900 flex items-center gap-2.5 text-pretty">
                      <VsIcon name="account_balance_wallet" className="text-xl text-sky-600 shrink-0" />
                      <span>
                        Khách đã đặt cọc/trả trước dư {formatVnd(refundDue)} so với tổng chi phí.
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm sm:text-base font-semibold text-emerald-800 flex items-center gap-2.5 text-pretty">
                      <VsIcon name="check_circle" className="text-xl text-emerald-600 shrink-0" />
                      <span>Khách đã thanh toán đủ 100% tiền cọc/trả trước. Không còn số dư nợ cần thu thêm.</span>
                    </div>
                  )}

                  <label className="inline-flex items-center gap-2.5 cursor-pointer text-sm sm:text-base font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={isRefundToGuest}
                      onChange={(e) => {
                        paymentAttempt.current = null;
                        setRefundOverride(e.target.checked);
                      }}
                      disabled={isSubmitting}
                      className="h-5 w-5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    <span>Trả lại khách</span>
                  </label>

                  {isRefundToGuest && (
                    <div className="grid grid-cols-1 gap-4 rounded-xl border border-sky-200 bg-white p-4">
                      <div>
                        <label className="block text-sm sm:text-base font-bold text-slate-800 mb-1.5">
                          Số tiền trả lại khách (VND) <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1000"
                          value={refundAmount ?? (refundDue > 0 ? String(refundDue) : "")}
                          onChange={(e) => {
                            paymentAttempt.current = null;
                            setRefundAmount(e.target.value);
                          }}
                          placeholder={refundDue > 0 ? String(refundDue) : "Nhập số tiền hoàn trả"}
                          className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-lg font-bold tabular-nums text-slate-900 focus:border-sky-600 focus:outline-hidden"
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
                        disabled={isSubmitting}
                        idPrefix="checkout-refund-payment"
                      />

                      <div>
                        <label className="block text-sm sm:text-base font-bold text-slate-800 mb-1.5">
                          Ghi chú hoàn tiền
                        </label>
                        <input
                          type="text"
                          value={paymentNote}
                          onChange={(e) => setPaymentNote(e.target.value)}
                          placeholder="VD: Trả lại tiền cọc dư tại quầy"
                          className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-hidden"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer text-sm sm:text-base font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={isGuestUnpaid}
                      onChange={(e) => {
                        paymentAttempt.current = null;
                        setIsGuestUnpaid(e.target.checked);
                      }}
                      disabled={isSubmitting}
                      className="h-5 w-5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span>Khách không trả tiền (ghi nhận công nợ)</span>
                  </label>

                  {isGuestUnpaid ? (
                    <div className="grid grid-cols-1 gap-4 rounded-xl border border-rose-200 bg-rose-50/60 p-4">
                      <p className="text-sm sm:text-base font-semibold text-rose-900 text-pretty">
                        Số tiền chưa thanh toán ({formatVnd(remainingDue)}) sẽ được ghi nhận vào công nợ khách hàng và đồng bộ lên Sổ doanh thu.
                      </p>
                      <div>
                        <label className="block text-sm sm:text-base font-bold text-slate-800 mb-1.5">
                          Ghi chú lý do
                        </label>
                        <input
                          type="text"
                          value={unpaidNote}
                          onChange={(e) => setUnpaidNote(e.target.value)}
                          placeholder="VD: Khách rời đi chưa thanh toán, hẹn chuyển khoản sau"
                          className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-rose-600 focus:outline-hidden"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4">
                      <div>
                        <label className="block text-sm sm:text-base font-bold text-slate-800 mb-1.5">
                          Số tiền thực thu (VND) <span className="text-rose-600">*</span>
                        </label>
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
                          className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-lg font-bold tabular-nums text-slate-900 focus:border-blue-600 focus:outline-hidden"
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
                        disabled={isSubmitting}
                        idPrefix="checkout-settlement-payment"
                      />

                      <div>
                        <label className="block text-sm sm:text-base font-bold text-slate-800 mb-1.5">
                          Ghi chú thanh toán
                        </label>
                        <input
                          type="text"
                          value={paymentNote}
                          onChange={(e) => setPaymentNote(e.target.value)}
                          placeholder="VD: Thu tiền tại quầy"
                          className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-hidden"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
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
