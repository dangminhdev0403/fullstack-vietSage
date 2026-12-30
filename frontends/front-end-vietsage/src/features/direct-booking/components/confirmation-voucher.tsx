"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import {
  Building2,
  CalendarDays,
  Check,
  Copy,
  DoorOpen,
  Download,
  Mail,
  Phone,
  Printer,
  ShieldCheck,
  User,
} from "lucide-react";
import type { PublicBookingView } from "../types/direct-booking-contract";
import {
  canIssueVoucher,
  formatDateVi,
  formatHotelLocation,
  formatVnd,
  getBookingStatusLabel,
} from "../utils/formatters";
import { paymentCopy as copy } from "../i18n/payment";
import { downloadBookingInvoice, resolveBookingRoomItems } from "../utils/invoice-download";

interface ConfirmationVoucherProps {
  booking: PublicBookingView;
  onCancelBooking?: () => void;
  isCancelling?: boolean;
}

export function ConfirmationVoucher({
  booking,
  onCancelBooking,
  isCancelling = false,
}: ConfirmationVoucherProps) {
  const [copied, setCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  if (!canIssueVoucher(booking)) return null;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(booking.bookingCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const handleDownloadInvoice = async () => {
    setIsDownloading(true);
    try {
      await downloadBookingInvoice(booking);
    } finally {
      setIsDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const tpl = booking.confirmationTemplate;
  const isCancelled = booking.status === "CANCELLED" || booking.status === "NO_SHOW";
  const roomItems = resolveBookingRoomItems(booking);
  const checkInText = tpl.checkInPolicy
    ? tpl.checkInPolicy
        .replace(/\.?\s*Vui lòng xuất trình CMND\/CCCD hoặc hộ chiếu khi nhận phòng\.?/gi, "")
        .trim()
    : "";

  return (
    <div className="print-only-card rounded-2xl border border-outline-variant bg-surface p-4 sm:p-6 shadow-sm space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-outline-variant/70 pb-4 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-3">
          {tpl.showLogo !== false ? (
            <Image
              src="/images/vietsage-logo-mark.png"
              alt="VietSage Booking"
              width={40}
              height={40}
              className="h-10 w-10 rounded-xl object-contain shrink-0"
            />
          ) : null}
          <div className="space-y-0.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              {tpl.title || "HÓA ĐƠN XÁC NHẬN ĐẶT PHÒNG"}
            </p>
            <h1 className="text-lg sm:text-xl font-bold text-on-surface text-balance">
              {booking.hotel.name}
            </h1>
            {tpl.subtitle ? (
              <p className="text-xs sm:text-sm text-on-surface-variant text-pretty">{tpl.subtitle}</p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
          {booking.isNearestUpcoming && !isCancelled ? (
            <span className="inline-flex items-center whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 border border-amber-200">
              Gần ngày nhận phòng nhất
            </span>
          ) : null}
          <span
            className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${
              isCancelled
                ? "bg-rose-50 text-rose-700 border border-rose-200"
                : "bg-tertiary-container text-on-tertiary-container border border-tertiary/20"
            }`}
          >
            {getBookingStatusLabel(booking.status)}
          </span>
          <span className="inline-flex items-center whitespace-nowrap rounded-full bg-primary-container px-2.5 py-1 text-xs font-semibold text-on-primary-container">
            {booking.paymentStatusLabel || "Thanh toán tại quầy"}
          </span>
        </div>
      </div>

      {/* Booking Code & Quick Actions */}
      <div className="flex flex-col gap-3 rounded-xl bg-surface-container-low px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="shrink-0">
          <p className="text-xs font-medium text-on-surface-variant">Mã đặt phòng</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <span className="text-xl sm:text-2xl font-extrabold tracking-wide text-primary tabular-nums">
              {booking.bookingCode}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="no-print inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-tertiary" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Đã sao chép" : "Sao chép"}</span>
            </button>
          </div>
        </div>

        <div className="no-print flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <button
            type="button"
            disabled={isDownloading}
            onClick={handleDownloadInvoice}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary/90 disabled:opacity-50 sm:w-auto sm:text-sm cursor-pointer"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>{isDownloading ? "Đang tạo hóa đơn..." : "Tải hóa đơn (PDF)"}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-outline-variant bg-surface px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container sm:w-auto sm:text-sm cursor-pointer"
          >
            <Printer className="h-4 w-4 text-primary shrink-0" />
            <span>In phiếu</span>
          </button>
          {onCancelBooking && booking.paymentMode === "PAY_AT_HOTEL" && booking.canSelfCancel && !isCancelled ? (
            <button
              type="button"
              disabled={isCancelling}
              onClick={onCancelBooking}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50 sm:w-auto sm:text-sm cursor-pointer"
            >
              <span>{isCancelling ? "Đang hủy..." : "Hủy đặt phòng"}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Stay & Guest Details */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-0 md:divide-x md:divide-outline-variant/60">
        <div className="space-y-2.5 md:pr-6">
          <h2 className="text-sm font-bold text-on-surface text-balance flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-primary shrink-0" />
            <span>Chi tiết lưu trú</span>
          </h2>
          <dl className="space-y-1.5 text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-on-surface-variant shrink-0">Nhận phòng</dt>
              <dd className="text-right font-semibold text-on-surface tabular-nums">{formatDateVi(booking.checkInDate)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-on-surface-variant shrink-0">Trả phòng</dt>
              <dd className="text-right font-semibold text-on-surface tabular-nums">{formatDateVi(booking.checkOutDate)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-on-surface-variant shrink-0">Thời gian lưu trú</dt>
              <dd className="text-right font-semibold text-on-surface tabular-nums">
                {tpl.showPriceBreakdown === false
                  ? `${booking.nights} đêm • ${booking.roomsCount} phòng`
                  : `${booking.nights} đêm`}
              </dd>
            </div>
            {tpl.showPriceBreakdown === false ? (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-on-surface-variant shrink-0">Hạng phòng</dt>
                <dd className="min-w-0 break-words text-right font-semibold text-on-surface">
                  {roomItems.map((item) => `${item.roomsCount} × ${item.roomTypeName}`).join(", ")}
                </dd>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-4 pt-1.5 border-t border-outline-variant/50">
              <dt className="text-on-surface-variant flex items-center gap-1.5 shrink-0">
                <DoorOpen className="h-4 w-4 text-primary" />
                <span>Số phòng</span>
              </dt>
              <dd className="min-w-0 break-words text-right font-semibold text-tertiary">
                {booking.assignedRooms.some((r) => r.roomNumber)
                  ? booking.assignedRooms
                      .map((r) => (r.roomNumber ? `Phòng ${r.roomNumber}` : "Chờ xếp"))
                      .join(", ")
                  : "Sẽ xếp khi nhận phòng"}
              </dd>
            </div>
          </dl>
        </div>

        <div className="space-y-2.5 md:pl-6">
          <h2 className="text-sm font-bold text-on-surface text-balance flex items-center gap-2">
            <User className="h-4 w-4 text-primary shrink-0" />
            <span>Thông tin khách lưu trú</span>
          </h2>
          <dl className="space-y-1.5 text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-on-surface-variant shrink-0">Khách đại diện</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-on-surface">{booking.guestName}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-on-surface-variant flex items-center gap-1.5 shrink-0">
                <Phone className="h-3.5 w-3.5" />
                <span>Điện thoại</span>
              </dt>
              <dd className="text-right font-semibold text-on-surface tabular-nums">{booking.guestPhone}</dd>
            </div>
            {booking.guestEmail ? (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-on-surface-variant flex items-center gap-1.5 shrink-0">
                  <Mail className="h-3.5 w-3.5" />
                  <span>Email</span>
                </dt>
                <dd className="min-w-0 break-all text-right font-semibold text-on-surface">
                  {booking.guestEmail}
                </dd>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-on-surface-variant shrink-0">Số khách</dt>
              <dd className="text-right font-semibold text-on-surface tabular-nums">{booking.guestCount} khách</dd>
            </div>
            {booking.notes ? (
              <div className="pt-1.5 border-t border-outline-variant/50">
                <dt className="text-xs text-on-surface-variant">Ghi chú đặc biệt</dt>
                <dd className="mt-0.5 text-sm text-on-surface text-pretty">{booking.notes}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>

      {/* Invoice Items Table */}
      {tpl.showPriceBreakdown !== false ? (
        <div className="rounded-xl border border-outline-variant/80 overflow-hidden">
          <div className="bg-surface-container-low px-4 py-2.5 border-b border-outline-variant/80 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-on-surface text-balance">
              Chi tiết hóa đơn đặt phòng
            </h2>
            <span className="text-xs font-medium text-on-surface-variant whitespace-nowrap">
              Đơn vị: VND
            </span>
          </div>

          <div className="overflow-x-auto max-md:[&_table]:block max-md:[&_thead]:sr-only max-md:[&_tbody]:block max-md:[&_tr]:block max-md:[&_tr]:p-3 max-md:[&_td]:block max-md:[&_td]:px-0 max-md:[&_td]:py-1 max-md:[&_td]:text-left">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-outline-variant/70 bg-surface-container-lowest text-xs font-semibold text-on-surface-variant">
                  <th className="px-4 py-2.5">Hạng phòng</th>
                  <th className="px-3 py-2.5 text-center whitespace-nowrap">Số phòng</th>
                  <th className="px-3 py-2.5 text-center whitespace-nowrap">Số đêm</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Đơn giá / phòng</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {roomItems.map((item) => {
                  const allSameRate =
                    item.nightlyBreakdown.length > 0 &&
                    item.nightlyBreakdown.every(
                      (night) => night.unitRate === item.nightlyBreakdown[0].unitRate,
                    );
                  const rateSummary =
                    item.nightlyBreakdown.length === 0
                      ? null
                      : allSameRate
                        ? `${formatVnd(item.nightlyBreakdown[0].unitRate)} / đêm`
                        : item.nightlyBreakdown
                            .map(
                              (night) =>
                                `${formatDateVi(night.date).slice(0, 5)}: ${formatVnd(night.unitRate)}`,
                            )
                            .join(" • ");

                  return (
                    <tr key={item.roomTypeId}>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-on-surface">{item.roomTypeName}</p>
                        {rateSummary ? (
                          <p className="mt-0.5 text-xs text-on-surface-variant tabular-nums">
                            {rateSummary}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-center align-top font-medium text-on-surface whitespace-nowrap tabular-nums">
                        <span className="md:hidden text-on-surface-variant font-normal">Số phòng · </span>
                        {item.roomsCount} phòng
                      </td>
                      <td className="px-3 py-3 text-center align-top font-medium text-on-surface whitespace-nowrap tabular-nums">
                        <span className="md:hidden text-on-surface-variant font-normal">Số đêm · </span>
                        {booking.nights} đêm
                      </td>
                      <td className="px-3 py-3 text-right align-top text-on-surface-variant whitespace-nowrap tabular-nums">
                        <span className="md:hidden">Đơn giá / phòng · </span>
                        {formatVnd(item.perRoomTotal)}
                      </td>
                      <td className="px-4 py-3 text-right align-top font-semibold text-on-surface whitespace-nowrap tabular-nums">
                        <span className="md:hidden">Thành tiền · </span>
                        {formatVnd(item.subtotalAmount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="bg-primary-container/60 px-4 py-3 border-t border-outline-variant/80 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm sm:text-base font-bold text-on-surface">Tổng tiền đặt phòng</p>
              <span className="text-lg sm:text-xl font-extrabold text-primary whitespace-nowrap tabular-nums">
                {formatVnd(booking.totalAmount)}
              </span>
            </div>
            {booking.paymentMode === "BANK_DEPOSIT" ? (
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-outline-variant/40 pt-1.5 text-xs sm:text-sm text-on-surface-variant">
                <span>
                  {copy.paid}: <strong className="text-on-surface tabular-nums">{formatVnd(booking.paidAmount)}</strong>
                </span>
                <span>
                  {copy.due}: <strong className="text-on-surface tabular-nums">{formatVnd(booking.totalAmount - booking.paidAmount)}</strong>
                </span>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Hotel Info & Policies */}
      <div className="border-t border-outline-variant/70 pt-4 space-y-2.5 text-sm">
        <h2 className="text-sm font-bold text-on-surface text-balance flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-tertiary shrink-0" />
          <span>Thông tin khách sạn</span>
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-0 md:divide-x md:divide-outline-variant/60">
          <dl className="space-y-1.5 text-sm md:pr-6">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-on-surface-variant shrink-0">Địa chỉ</dt>
              <dd className="min-w-0 break-words text-right font-medium text-on-surface">
                {formatHotelLocation(booking.hotel.address, booking.hotel.city) || "Đang cập nhật"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-on-surface-variant shrink-0">SĐT lễ tân</dt>
              <dd className="min-w-0 break-words text-right font-medium text-on-surface tabular-nums">
                {booking.hotel.hotlinePhone?.trim() || tpl.contactInfo?.trim() || "Đang cập nhật"}
              </dd>
            </div>
            {checkInText ? (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-on-surface-variant shrink-0">Nhận phòng</dt>
                <dd className="min-w-0 break-words text-right font-medium text-on-surface">{checkInText}</dd>
              </div>
            ) : null}
          </dl>

          {booking.paymentMode === "BANK_DEPOSIT" || tpl.paymentTerms || tpl.footerNotes ? (
            <div className="space-y-1.5 text-xs sm:text-sm text-on-surface-variant md:pl-6">
              {booking.paymentMode === "BANK_DEPOSIT" ? (
                <p className="text-pretty">{copy.refund}</p>
              ) : tpl.footerNotes ? (
                <p className="text-pretty">{tpl.footerNotes}</p>
              ) : null}
              {tpl.paymentTerms ? (
                <p className="whitespace-pre-line break-words text-on-surface">
                  <strong>Điều khoản thanh toán: </strong>
                  {tpl.paymentTerms}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="rounded-xl border border-outline-variant/60 bg-surface-container-low/70 px-4 py-2.5 text-center">
          <p className="text-sm font-medium text-on-surface text-pretty">
            Vui lòng xuất trình CMND/CCCD hoặc hộ chiếu khi nhận phòng.
          </p>
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/60 pt-3 text-sm">
        <Link
          href={`/hotels/${encodeURIComponent(booking.hotel.slug)}`}
          className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-primary hover:underline"
        >
          <Building2 className="h-4 w-4 shrink-0" />
          <span>Xem lại trang khách sạn</span>
        </Link>
        <Link
          href="/booking/lookup"
          className="whitespace-nowrap font-semibold text-on-surface-variant hover:text-on-surface"
        >
          Tra cứu đơn đặt phòng khác →
        </Link>
      </div>
    </div>
  );
}
