"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock3, Copy, QrCode, RefreshCw, ShieldCheck, X } from "lucide-react";
import type { PublicBookingView } from "../types/direct-booking-contract";
import { formatDateVi, formatVnd, getBookingStatusLabel } from "../utils/formatters";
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
  const [now, setNow] = useState(Date.now());
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const expiresAt = booking.paymentExpiresAt ? new Date(booking.paymentExpiresAt).getTime() : 0;
  useEffect(() => {
    if (!expiresAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);
  const remaining = Math.max(0, expiresAt - now);
  const remainingLabel = useMemo(() => {
    const seconds = Math.ceil(remaining / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }, [remaining]);
  const serverExpired = booking.status === "PAYMENT_EXPIRED";
  const expired = serverExpired || (Boolean(expiresAt) && remaining <= 0);
  const cancelled = booking.status === "CANCELLED";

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
    <section className="space-y-5 rounded-3xl border border-outline-variant bg-surface p-5 shadow-sm sm:p-8">
      <header className="flex items-start justify-between gap-4 border-b border-outline-variant pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            {cancelled ? "Đã hủy" : expired ? copy.expired : copy.pending}
          </p>
          <h1 className="mt-1 text-balance text-2xl font-extrabold text-on-surface">
            Hoàn tất cọc để giữ phòng
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            {copy.code} <strong className="text-on-surface">{booking.bookingCode}</strong>
          </p>
        </div>
        <span
          className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold ${
            expired || cancelled ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"
          }`}
        >
          {getBookingStatusLabel(expired && !cancelled ? "PAYMENT_EXPIRED" : booking.status)}
        </span>
      </header>

      {booking.sandbox ? (
        <p
          role="note"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 text-pretty"
        >
          {copy.sandbox}
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-4">
          <div className="rounded-2xl border border-primary/20 bg-primary-container/40 p-4">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-on-surface-variant">{copy.amount}</span>
              <strong className="text-xl text-primary">{formatVnd(booking.depositAmount)}</strong>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-on-surface-variant">
              <span>
                {copy.total} {formatVnd(booking.totalAmount)}
              </span>
              <span>•</span>
              <span>Cọc {booking.depositPercent}%</span>
            </div>
          </div>
          {booking.paymentAccount ? (
            <dl className="space-y-2 rounded-2xl border border-outline-variant bg-surface-container-low p-4 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-on-surface-variant">Ngân hàng</dt>
                <dd className="font-bold text-on-surface">{booking.paymentAccount.bankCode}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-on-surface-variant">{copy.account}</dt>
                <dd className="font-bold text-on-surface">{booking.paymentAccount.accountNumber}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-on-surface-variant">Chủ tài khoản</dt>
                <dd className="text-right font-bold text-on-surface">{booking.paymentAccount.accountName}</dd>
              </div>
              <div className="border-t border-outline-variant/60 pt-2">
                <dt className="text-on-surface-variant">{copy.memo}</dt>
                <dd className="mt-1 flex items-center justify-between gap-2 font-bold text-primary">
                  <span className="break-all">{booking.paymentCode}</span>
                  <button
                    type="button"
                    onClick={copyCode}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs"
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
          <div className="flex items-center gap-2 text-sm text-on-surface-variant">
            <Clock3 className="h-4 w-4 shrink-0" />
            <span>
              {expired
                ? copy.late
                : cancelled
                  ? "Giữ phòng đã được hủy."
                  : `${copy.release} ${remainingLabel}`}
            </span>
          </div>
          <p className="text-pretty text-sm text-on-surface-variant">
            Chỉ khi hệ thống xác nhận đúng số tiền và nội dung chuyển khoản, VietSage mới chuyển đơn sang khách sạn và phát hành phiếu xác nhận.
          </p>
        </div>

        <div className="flex flex-col items-center justify-center rounded-2xl border border-outline-variant bg-white p-4">
          {booking.qrUrl && !expired && !cancelled ? (
            <img src={booking.qrUrl} alt="Mã QR chuyển khoản cọc" className="h-56 w-56 rounded-xl object-contain" />
          ) : (
            <QrCode className="h-24 w-24 text-outline" />
          )}
          <p className="mt-3 text-center text-pretty text-xs text-on-surface-variant">{copy.qr}</p>
        </div>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-pretty text-sm font-medium text-rose-700">
          {copy.failed}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-3 border-t border-outline-variant pt-4">
        {booking.canSelfCancel && !expired && !cancelled ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-rose-200 px-4 py-2 font-semibold text-rose-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
            {copy.cancel}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onCheck}
          disabled={busy || serverExpired || cancelled}
          className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-primary px-5 py-2 font-semibold text-on-primary disabled:opacity-50"
        >
          <RefreshCw className="h-4 w-4" />
          {busy ? "Đang kiểm tra..." : copy.check}
        </button>
      </div>
      <div className="flex items-center gap-2 text-xs text-on-surface-variant">
        <ShieldCheck className="h-4 w-4 shrink-0 text-tertiary" />
        <span>Không phát hành phiếu xác nhận trước khi giao dịch được đối soát thành công.</span>
      </div>
    </section>
  );
}
