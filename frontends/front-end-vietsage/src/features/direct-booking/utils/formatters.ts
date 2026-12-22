import type { PublicBookingView } from "../types/direct-booking-contract";
import { paymentCopy } from "../i18n/payment";

export function canIssueVoucher(booking: PublicBookingView): boolean {
  if (!["CONFIRMED", "ARRIVAL_READY", "CHECKED_IN", "CHECKED_OUT"].includes(booking.status)) return false;
  if (booking.paymentMode === "PAY_AT_HOTEL") return true;
  return booking.depositAmount > 0 && booking.paidAmount >= booking.depositAmount;
}

export function formatHotelLocation(
  address?: string | null,
  city?: string | null,
): string {
  const cleanAddress = address?.trim() || "";
  const cleanCity = city?.trim() || "";
  if (cleanAddress && cleanCity) {
    const normalizedAddress = cleanAddress.toLowerCase();
    const normalizedCity = cleanCity.toLowerCase();
    if (
      normalizedAddress === normalizedCity ||
      normalizedAddress.endsWith(`, ${normalizedCity}`) ||
      normalizedAddress.endsWith(normalizedCity)
    ) {
      return cleanAddress;
    }
    return `${cleanAddress}, ${cleanCity}`;
  }
  return cleanAddress || cleanCity;
}

export function formatVnd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return "Liên hệ";
  }
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(amount))} ₫`;
}

export function formatDateVi(ymd: string): string {
  if (!ymd) return "";
  const [y, m, d] = ymd.split("-");
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

export function calculateNights(checkInDate: string, checkOutDate: string): number {
  if (!checkInDate || !checkOutDate) return 0;
  const start = new Date(`${checkInDate}T00:00:00Z`).getTime();
  const end = new Date(`${checkOutDate}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  return Math.round((end - start) / (24 * 60 * 60 * 1000));
}

export function getTodayYmd(): string {
  const now = new Date();
  const vnOffsetMs = 7 * 60 * 60 * 1000;
  const vnDate = new Date(now.getTime() + vnOffsetMs);
  return vnDate.toISOString().slice(0, 10);
}

export function getBookingStatusLabel(status: string): string {
  switch (status) {
    case "PAYMENT_PENDING":
      return paymentCopy.pending;
    case "PAYMENT_EXPIRED":
      return paymentCopy.expired;
    case "CONFIRMED":
      return "Đã xác nhận";
    case "ARRIVAL_READY":
      return "Sẵn sàng đón khách";
    case "CHECKED_IN":
      return "Đã nhận phòng";
    case "CHECKED_OUT":
      return "Đã trả phòng";
    case "CANCELLED":
      return "Đã hủy";
    case "NO_SHOW":
      return "Không đến";
    default:
      return paymentCopy.unknown;
  }
}
