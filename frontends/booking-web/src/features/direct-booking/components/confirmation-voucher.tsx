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
  formatDateVi,
  formatHotelLocation,
  formatVnd,
  getBookingStatusLabel,
} from "../utils/formatters";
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
    <div className="print-only-card rounded-2xl border border-outline-variant bg-surface p-6 sm:p-8 shadow-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-outline-variant pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          {tpl.showLogo !== false ? (
            <Image
              src="/images/vietsage-logo-mark.png"
              alt="VietSage Booking"
              width={44}
              height={44}
              className="h-11 w-11 rounded-xl object-contain shrink-0"
            />
          ) : null}
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              {tpl.title || "PHIẾU XÁC NHẬN ĐẶT PHÒNG"}
            </p>
            <h1 className="text-2xl font-bold text-on-surface text-balance">
              {booking.hotel.name}
            </h1>
            {tpl.subtitle ? (
              <p className="text-sm text-on-surface-variant text-pretty">{tpl.subtitle}</p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {booking.isNearestUpcoming && !isCancelled ? (
            <span className="inline-flex items-center rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 border border-amber-200 whitespace-nowrap">
              Gần ngày nhận phòng nhất
            </span>
          ) : null}
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ${
              isCancelled
                ? "bg-rose-50 text-rose-700 border border-rose-200"
                : "bg-tertiary-container text-on-tertiary-container border border-tertiary/20"
            }`}
          >
            {getBookingStatusLabel(booking.status)}
          </span>
          <span className="inline-flex items-center rounded-full bg-primary-container px-3 py-1 text-xs font-semibold text-on-primary-container whitespace-nowrap">
            {booking.paymentStatusLabel || "Thanh toán tại quầy khi nhận phòng"}
          </span>
        </div>
      </div>

      {/* Booking Code & Quick Actions */}
      <div className="flex flex-col gap-4 rounded-2xl border border-outline-variant bg-surface-container-low p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-on-surface-variant">Mã đặt phòng của bạn</p>
          <div className="mt-1 flex items-center gap-2.5">
            <span className="text-2xl font-extrabold tracking-wide text-primary">
              {booking.bookingCode}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="no-print inline-flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-container transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-tertiary" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Đã sao chép" : "Sao chép mã"}</span>
            </button>
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isDownloading}
            onClick={handleDownloadInvoice}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>{isDownloading ? "Đang tạo hóa đơn..." : "Tải hóa đơn (PDF)"}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-outline-variant bg-surface px-4 py-2 text-sm font-semibold text-on-surface hover:bg-surface-container transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-4 w-4 text-primary" />
            <span>In phiếu</span>
          </button>
          {onCancelBooking && booking.canSelfCancel && !isCancelled ? (
            <button
              type="button"
              disabled={isCancelling}
              onClick={onCancelBooking}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <span>{isCancelling ? "Đang hủy..." : "Hủy đặt phòng"}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Stay & Guest Details */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-outline-variant p-5 space-y-3">
          <h2 className="text-base font-bold text-on-surface text-balance flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-primary" />
            <span>Chi tiết lưu trú</span>
          </h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-on-surface-variant">Nhận phòng</dt>
              <dd className="font-semibold text-on-surface">{formatDateVi(booking.checkInDate)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-on-surface-variant">Trả phòng</dt>
              <dd className="font-semibold text-on-surface">{formatDateVi(booking.checkOutDate)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-on-surface-variant">Thời gian lưu trú</dt>
              <dd className="font-semibold text-on-surface">
                {booking.nights} đêm • {booking.roomsCount} phòng
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-on-surface-variant">Hạng phòng</dt>
              <dd className="font-semibold text-on-surface text-right">
                {roomItems.map((item) => `${item.roomsCount} × ${item.roomTypeName}`).join(", ")}
              </dd>
            </div>
            <div className="flex justify-between gap-4 pt-1 border-t border-outline-variant/50">
              <dt className="text-on-surface-variant flex items-center gap-1.5">
                <DoorOpen className="h-4 w-4 text-primary" />
                <span>Số phòng</span>
              </dt>
              <dd className="font-semibold text-tertiary text-right">
                {booking.assignedRooms.some((r) => r.roomNumber)
                  ? booking.assignedRooms
                      .map((r) =>
                        r.roomNumber
                          ? `Phòng ${r.roomNumber}${r.roomTypeName ? ` (${r.roomTypeName})` : ""}`
                          : "Chờ xếp",
                      )
                      .join(", ")
                  : "Sẽ sắp xếp phòng khi nhận phòng"}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-outline-variant p-5 space-y-3">
          <h2 className="text-base font-bold text-on-surface text-balance flex items-center gap-2">
            <User className="h-4 w-4 text-primary" />
            <span>Thông tin khách lưu trú</span>
          </h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-on-surface-variant">Khách đại diện</dt>
              <dd className="font-semibold text-on-surface text-right">{booking.guestName}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-on-surface-variant flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5" />
                <span>Điện thoại</span>
              </dt>
              <dd className="font-semibold text-on-surface">{booking.guestPhone}</dd>
            </div>
            {booking.guestEmail ? (
              <div className="flex justify-between gap-4">
                <dt className="text-on-surface-variant flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" />
                  <span>Email</span>
                </dt>
                <dd className="font-semibold text-on-surface break-all text-right">
                  {booking.guestEmail}
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-4">
              <dt className="text-on-surface-variant">Số khách</dt>
              <dd className="font-semibold text-on-surface">{booking.guestCount} khách</dd>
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

      {/* Price Breakdown */}
      {tpl.showPriceBreakdown !== false ? (
        <div className="rounded-2xl border border-outline-variant overflow-hidden">
          <div className="bg-surface-container-low px-5 py-3 border-b border-outline-variant flex items-center justify-between">
            <h2 className="text-sm font-bold text-on-surface text-balance">
              {roomItems.length > 1 ? "Chi tiết theo hạng phòng & từng đêm" : "Bảng giá chi tiết từng đêm"}
            </h2>
            <span className="text-xs font-medium text-on-surface-variant">Đơn vị: VND</span>
          </div>
          <div className="divide-y divide-outline-variant/60 px-5">
            {roomItems.length > 1
              ? roomItems.map((item) => (
                  <div key={item.roomTypeId} className="py-3 space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-on-surface">
                        {item.roomsCount} × {item.roomTypeName}
                      </span>
                      <span className="font-bold text-on-surface">
                        {formatVnd(item.subtotalAmount)}
                      </span>
                    </div>
                    {item.nightlyBreakdown.length > 0 ? (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-on-surface-variant">
                        {item.nightlyBreakdown.map((night) => (
                          <span key={`${item.roomTypeId}-${night.date}`}>
                            Đêm {formatDateVi(night.date)}: {night.roomsCount} ×{" "}
                            {formatVnd(night.unitRate)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))
              : booking.nightlyBreakdown.map((night) => (
                  <div
                    key={night.date}
                    className="flex items-center justify-between py-3 text-sm"
                  >
                    <span className="text-on-surface-variant">
                      Đêm {formatDateVi(night.date)} ({night.roomsCount} phòng ×{" "}
                      {formatVnd(night.unitRate)})
                    </span>
                    <span className="font-semibold text-on-surface">{formatVnd(night.lineTotal)}</span>
                  </div>
                ))}
          </div>
          <div className="flex items-center justify-between bg-primary-container/60 px-5 py-4 border-t border-outline-variant">
            <div>
              <p className="text-sm font-bold text-on-surface">Tổng tiền thanh toán tại quầy</p>
              <p className="text-xs text-on-surface-variant">
                Không thu tiền trước trực tuyến
              </p>
            </div>
            <span className="text-2xl font-extrabold text-primary">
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
        {tpl.paymentTerms ? (
          <p className="text-xs sm:text-sm text-on-surface-variant text-pretty pt-2 border-t border-outline-variant/60">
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
