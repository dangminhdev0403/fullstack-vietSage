"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { Clock3, Copy, RefreshCw, X } from "lucide-react";
import type { PublicBookingView } from "../types/direct-booking-contract";
import { formatVnd } from "../utils/formatters";
import { paymentCopy as copy } from "../i18n/payment";

export function PaymentPanel({
  booking,
  busy,
  error,
  onCheck,
  onCancel,
}: {
  booking: PublicBookingView;
  busy?: boolean;
  error?: boolean;
  onCheck: () => void;
  onCancel: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const onCheckRef = useRef(onCheck);
  const expiryCheckRef = useRef<string | null>(null);
  const expiresAt = booking.paymentExpiresAt ? new Date(booking.paymentExpiresAt).getTime() : 0;
  useEffect(() => {
    onCheckRef.current = onCheck;
  }, [onCheck]);
  useEffect(() => {
    if (!expiresAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);
  useEffect(() => {
    if (!expiresAt || booking.status !== "PAYMENT_PENDING") return;
    const delay = Math.max(0, expiresAt - Date.now() + 250);
    const id = window.setTimeout(() => {
      setNow(Date.now());
      if (expiryCheckRef.current !== booking.bookingCode) {
        expiryCheckRef.current = booking.bookingCode;
        onCheckRef.current();
      }
    }, delay);
    return () => window.clearTimeout(id);
  }, [booking.bookingCode, booking.status, expiresAt]);
  const remaining = Math.max(0, expiresAt - now);
  const remainingLabel = useMemo(() => {
    const seconds = Math.ceil(remaining / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }, [remaining]);
  const serverExpired = booking.status === "PAYMENT_EXPIRED";
  const expired = serverExpired || (Boolean(expiresAt) && remaining <= 0);
  const cancelled = booking.status === "CANCELLED";
  const active = !expired && !cancelled;
  const urgent = active && remaining <= 2 * 60 * 1000;

  async function copyCode() {
    if (!booking.paymentCode) return;
    try {
      await navigator.clipboard.writeText(booking.paymentCode);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
    window.setTimeout(() => setCopyStatus("idle"), 2000);
  }

  return (
    <section className="space-y-4 rounded-2xl border border-outline-variant bg-surface p-4 shadow-sm sm:p-8">
      <header className="flex flex-col items-start gap-3 border-b border-outline-variant pb-4 sm:flex-row sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            {cancelled ? "Đã hủy" : expired ? copy.expired : copy.pending}
          </p>
          <h1 className="text-balance text-xl font-extrabold text-on-surface sm:text-2xl">
            {cancelled
              ? "Đã hủy giữ phòng"
              : expired
                ? copy.expired
                : booking.depositPercent === 100
                  ? "Hoàn tất thanh toán để xác nhận phòng"
                  : "Hoàn tất cọc để giữ phòng"}
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            {copy.code} <strong className="text-on-surface">{booking.bookingCode}</strong>
          </p>
        </div>
        {active && (
          <div
            role="status"
            aria-live="polite"
            aria-label={`${copy.release} ${remainingLabel}`}
            className={`flex w-full items-center gap-3 rounded-xl border-2 px-4 py-2.5 sm:w-auto sm:min-w-[210px] ${
              urgent
                ? "border-rose-300 bg-rose-50 text-rose-800"
                : "border-amber-200 bg-amber-50 text-amber-800"
            }`}
          >
            <Clock3 className="h-5 w-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide">Thời hạn thanh toán</p>
              <p className="text-2xl font-extrabold leading-none tabular-nums sm:text-3xl">{remainingLabel}</p>
            </div>
          </div>
        )}
      </header>

      {booking.sandbox ? (
        <p
          role="note"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 text-pretty"
        >
          {copy.sandbox}
        </p>
      ) : null}

      {active ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
          <div className="rounded-2xl border border-primary/20 bg-primary-container/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
              <span className="text-on-surface-variant">{copy.amount}</span>
              <strong className="text-xl text-primary">{formatVnd(booking.depositAmount)}</strong>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-on-surface-variant">
              <span>
                {copy.total} {formatVnd(booking.totalAmount)}
              </span>
              <span>•</span>
              <span>
                {booking.depositPercent === 100
                  ? "Thanh toán đủ 100%"
                  : `Thanh toán trước ${booking.depositPercent}%`}
              </span>
            </div>
          </div>
          {booking.qrUrl && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-outline-variant bg-white p-3 md:col-start-2 md:row-span-2 md:row-start-1">
              <Image unoptimized width={224} height={224} src={booking.qrUrl} alt="Mã QR chuyển khoản cọc" className="aspect-square h-auto w-full max-w-56 object-contain" />
              <p className="mt-2 text-center text-pretty text-xs text-on-surface-variant">{copy.qr}</p>
            </div>
          )}
          {booking.paymentAccount ? (
            <dl className="space-y-2 rounded-2xl border border-outline-variant bg-surface-container-low p-4 text-sm">
              <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
                <dt className="text-on-surface-variant">Ngân hàng</dt>
                <dd className="min-w-0 break-words text-right font-bold text-on-surface">{booking.paymentAccount.bankCode}</dd>
              </div>
              <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
                <dt className="text-on-surface-variant">{copy.account}</dt>
                <dd className="min-w-0 break-all text-right font-bold text-on-surface">{booking.paymentAccount.accountNumber}</dd>
              </div>
              <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
                <dt className="text-on-surface-variant">Chủ tài khoản</dt>
                <dd className="min-w-0 break-words text-right font-bold text-on-surface">{booking.paymentAccount.accountName}</dd>
              </div>
              <div className="border-t border-outline-variant/60 pt-2">
                <dt className="text-on-surface-variant">{copy.memo}</dt>
                <dd className="mt-1 flex flex-wrap items-center justify-between gap-2 font-bold text-primary">
                  <span className="min-w-0 break-all">{booking.paymentCode}</span>
                  <button
                    type="button"
                    onClick={copyCode}
                    className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-sm"
                    aria-label="Sao chép mã chuyển khoản"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copyStatus === "copied"
                      ? copy.copied
                      : copyStatus === "failed"
                        ? copy.copyFailed
                        : copy.copy}
                  </button>
                </dd>
              </div>
            </dl>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-on-surface-variant">{cancelled ? "Giữ phòng đã được hủy." : copy.late}</p>
      )}

      {error ? (
        <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-pretty text-sm font-medium text-rose-700">
          {copy.failed}
        </p>
      ) : null}
      {!serverExpired && !cancelled && <div className="flex flex-col-reverse gap-3 border-t border-outline-variant pt-4 sm:flex-row sm:flex-wrap sm:justify-end">
        {booking.canSelfCancel && !expired && !cancelled ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-rose-200 px-4 py-2 font-semibold text-rose-700 disabled:opacity-50 sm:w-auto"
          >
            <X className="h-4 w-4 shrink-0" />
            {copy.cancel}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onCheck}
          disabled={busy || serverExpired || cancelled}
          aria-busy={Boolean(busy)}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-5 py-2 font-semibold text-on-primary disabled:opacity-50 sm:w-auto"
        >
          <RefreshCw className={`h-4 w-4 shrink-0 ${busy ? "motion-safe:animate-spin" : ""}`} />
          <span className="inline-grid place-items-center">
            <span className={busy ? "invisible col-start-1 row-start-1" : "col-start-1 row-start-1"}>
              {copy.check}
            </span>
            <span className={busy ? "col-start-1 row-start-1" : "invisible col-start-1 row-start-1"}>
              Đang kiểm tra...
            </span>
          </span>
        </button>
      </div>}
      {active && <p className="text-pretty text-sm text-on-surface-variant">{copy.wait}</p>}
    </section>
  );
}
