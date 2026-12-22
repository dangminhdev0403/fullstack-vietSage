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

  return (
    <div className="print-only-card rounded-2xl border border-outline-variant bg-surface p-3 sm:p-6 shadow-sm space-y-4 sm:space-y-6 [overflow-wrap:anywhere]">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-outline-variant pb-5 md:flex-row md:items-start md:justify-between">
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

        <div className="flex flex-wrap items-center gap-2 md:max-w-[50%] md:justify-end">
          {booking.isNearestUpcoming && !isCancelled ? (
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 border border-amber-200">
              Gần ngày nhận phòng nhất
            </span>
          ) : null}
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
              isCancelled
                ? "bg-rose-50 text-rose-700 border border-rose-200"
                : "bg-tertiary-container text-on-tertiary-container border border-tertiary/20"
            }`}
          >
            {getBookingStatusLabel(booking.status)}
          </span>
          <span className="inline-flex items-center rounded-full bg-primary-container px-2.5 py-1 text-xs font-semibold text-on-primary-container">
            {booking.paymentStatusLabel || "Thanh toán tại quầy"}
          </span>
        </div>
      </div>

      {/* Booking Code & Quick Actions */}
      <div className="flex flex-col gap-3 rounded-2xl border border-outline-variant bg-surface-container-low p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="shrink-0">
          <p className="text-xs font-medium text-on-surface-variant">Mã đặt phòng</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="text-lg sm:text-2xl font-extrabold tracking-wide text-primary">
              {booking.bookingCode}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="no-print inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-container transition-colors cursor-pointer "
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
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary/90 disabled:opacity-50 sm:w-auto sm:text-sm"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>{isDownloading ? "Đang tạo hóa đơn..." : "Tải hóa đơn (PDF)"}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-outline-variant bg-surface px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container sm:w-auto sm:text-sm"
          >
            <Printer className="h-4 w-4 text-primary shrink-0" />
            <span>In phiếu</span>
          </button>
          {onCancelBooking && booking.paymentMode === "PAY_AT_HOTEL" && booking.canSelfCancel && !isCancelled ? (
            <button
              type="button"
              disabled={isCancelling}
              onClick={onCancelBooking}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50 sm:w-auto sm:text-sm"
            >
              <span>{isCancelling ? "Đang hủy..." : "Hủy đặt phòng"}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Stay & Guest Details */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-outline-variant p-3 sm:p-5 space-y-3">
          <h2 className="text-base font-bold text-on-surface text-balance flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-primary" />
            <span>Chi tiết lưu trú</span>
          </h2>
          <dl className="space-y-2 text-sm">
            <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
              <dt className="text-on-surface-variant">Nhận phòng</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-on-surface">{formatDateVi(booking.checkInDate)}</dd>
            </div>
            <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
              <dt className="text-on-surface-variant">Trả phòng</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-on-surface">{formatDateVi(booking.checkOutDate)}</dd>
            </div>
            <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
              <dt className="text-on-surface-variant">Thời gian lưu trú</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-on-surface">
                {booking.nights} đêm • {booking.roomsCount} phòng
              </dd>
            </div>
            <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
              <dt className="text-on-surface-variant">Hạng phòng</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-on-surface">
                {roomItems.map((item) => `${item.roomsCount} × ${item.roomTypeName}`).join(", ")}
              </dd>
            </div>
            <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2 pt-1 border-t border-outline-variant/50">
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

        <div className="rounded-2xl border border-outline-variant p-3 sm:p-5 space-y-3">
          <h2 className="text-base font-bold text-on-surface text-balance flex items-center gap-2">
            <User className="h-4 w-4 text-primary" />
            <span>Thông tin khách lưu trú</span>
          </h2>
          <dl className="space-y-2 text-sm">
            <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
              <dt className="text-on-surface-variant">Khách đại diện</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-on-surface">{booking.guestName}</dd>
            </div>
            <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
              <dt className="text-on-surface-variant flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5" />
                <span>Điện thoại</span>
              </dt>
              <dd className="min-w-0 break-words text-right font-semibold text-on-surface">{booking.guestPhone}</dd>
            </div>
            {booking.guestEmail ? (
              <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
                <dt className="text-on-surface-variant flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" />
                  <span>Email</span>
                </dt>
                <dd className="min-w-0 break-all text-right font-semibold text-on-surface">
                  {booking.guestEmail}
                </dd>
              </div>
            ) : null}
            <div className="grid grid-cols-[40%_minmax(0,1fr)] items-start gap-x-2">
              <dt className="text-on-surface-variant">Số khách</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-on-surface">{booking.guestCount} khách</dd>
            </div>
            {booking.notes ? (
              <div className="pt-1 border-t border-outline-variant/50">
                <dt className="text-xs text-on-surface-variant">Ghi chú đặc biệt</dt>
                <dd className="mt-1 text-sm text-on-surface text-pretty">{booking.notes}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>

      {/* Invoice Items Table */}
      {tpl.showPriceBreakdown !== false ? (
        <div className="rounded-2xl border border-outline-variant overflow-hidden">
          <div className="bg-surface-container-low px-5 py-3 border-b border-outline-variant flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-on-surface text-balance">
              Chi tiết hóa đơn đặt phòng
            </h2>
            <span className="text-xs font-medium text-on-surface-variant">
              Đơn vị: VND
            </span>
          </div>

          <div className="overflow-x-auto max-md:[&_table]:block max-md:[&_thead]:sr-only max-md:[&_tbody]:block max-md:[&_tr]:block max-md:[&_tr]:p-3 max-md:[&_td]:block max-md:[&_td]:px-0 max-md:[&_td]:py-1 max-md:[&_td]:text-left">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-outline-variant/70 bg-surface-container-lowest text-xs font-semibold text-on-surface-variant">
                  <th className="px-5 py-2.5">Hạng phòng</th>
                  <th className="px-3 py-2.5 text-center">Số lượng</th>
                  <th className="px-3 py-2.5 text-right">Đơn giá / phòng</th>
                  <th className="px-5 py-2.5 text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {roomItems.map((item) => {
                  const assignedLabels = booking.assignedRooms
                    .filter((r) => !r.roomTypeId || r.roomTypeId === item.roomTypeId)
                    .map((r) => (r.roomNumber ? `P.${r.roomNumber}` : "Chờ xếp"))
                    .join(", ");

                  return (
                    <tr key={item.roomTypeId}>
                      <td className="px-5 py-3 align-top">
                        <p className="font-semibold text-on-surface">{item.roomTypeName}</p>
                        <p className="mt-0.5 text-xs text-on-surface-variant">
                          {assignedLabels ? `Phòng: ${assignedLabels} • ` : ""}
                          {item.nightlyBreakdown.length > 0
                            ? item.nightlyBreakdown
                                .map(
                                  (night) =>
                                    `Đêm ${formatDateVi(night.date)} (${formatVnd(night.unitRate)})`,
                                )
                                .join(", ")
                            : `${booking.nights} đêm`}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-center align-top font-medium text-on-surface">
                        {item.roomsCount} phòng × {booking.nights} đêm
                      </td>
                      <td className="px-3 py-3 text-right align-top text-on-surface-variant">
                        <span className="md:hidden">Đơn giá / phòng · </span>
                        {formatVnd(item.perRoomTotal)}
                      </td>
                      <td className="px-5 py-3 text-right align-top font-semibold text-on-surface">
                        <span className="md:hidden">Thành tiền · </span>
                        {formatVnd(item.subtotalAmount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-primary-container/60 px-5 py-3.5 border-t border-outline-variant">
            <div>
              <p className="text-base font-bold text-on-surface">Tổng tiền đặt phòng</p>
            </div>
            <span className="text-xl sm:text-2xl font-extrabold text-primary">
              {formatVnd(booking.totalAmount)}
            </span>
          </div>
        </div>
      ) : null}

      {/* Policies from HotelConfirmationTemplate */}
      <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-5 space-y-3 text-sm">
        <h2 className="text-base font-bold text-on-surface text-balance flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-tertiary" />
          <span>Chính sách &amp; thông tin khách sạn</span>
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs sm:text-sm text-on-surface-variant">
          <div>
            <p className="font-semibold text-on-surface">Địa chỉ khách sạn</p>
            <p className="mt-0.5 text-pretty">
              {formatHotelLocation(booking.hotel.address, booking.hotel.city) || "Đang cập nhật"}
            </p>
          </div>
          <div>
            <p className="font-semibold text-on-surface">Liên hệ lễ tân</p>
            <p className="mt-0.5 text-pretty">
              {tpl.contactInfo || booking.hotel.hotlinePhone || "Quầy lễ tân trực 24/7"}
            </p>
          </div>
          {tpl.checkInPolicy ? (
            <div>
              <p className="font-semibold text-on-surface">Chính sách nhận phòng</p>
              <p className="mt-0.5 text-pretty">{tpl.checkInPolicy}</p>
            </div>
          ) : null}
          {tpl.checkOutPolicy ? (
            <div>
              <p className="font-semibold text-on-surface">Chính sách trả phòng</p>
              <p className="mt-0.5 text-pretty">{tpl.checkOutPolicy}</p>
            </div>
          ) : null}
        </div>
        {booking.paymentMode === "BANK_DEPOSIT" && (
          <div className="space-y-2 text-base">
            <p className="flex flex-wrap justify-between gap-2"><span>{copy.paid}</span><strong>{formatVnd(booking.paidAmount)}</strong></p>
            <p className="flex flex-wrap justify-between gap-2"><span>{copy.due}</span><strong>{formatVnd(booking.totalAmount - booking.paidAmount)}</strong></p>
            <p className="text-pretty text-on-surface-variant">{copy.refund}</p>
          </div>
        )}
        {tpl.paymentTerms ? (
          <p className="whitespace-pre-line break-words border-t border-outline-variant/60 pt-2 text-base text-on-surface">
            <strong className="text-on-surface">Điều khoản thanh toán: </strong>
            {tpl.paymentTerms}
          </p>
        ) : null}
        {tpl.footerNotes ? (
          <p className="text-xs text-on-surface-variant text-pretty">{tpl.footerNotes}</p>
        ) : null}
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-3 pt-2 text-sm">
        <Link
          href={`/hotels/${encodeURIComponent(booking.hotel.slug)}`}
          className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
        >
          <Building2 className="h-4 w-4" />
          <span>Xem lại trang khách sạn</span>
        </Link>
        <Link
          href="/booking/lookup"
          className="font-semibold text-on-surface-variant hover:text-on-surface"
        >
          Tra cứu đơn đặt phòng khác →
        </Link>
      </div>
    </div>
  );
}
