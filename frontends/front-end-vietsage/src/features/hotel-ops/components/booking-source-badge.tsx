"use client";

export interface BookingSourceBadgeProps {
  bookingChannel?: string | null;
  sourceCategory?: string | null;
  groupCode?: string | null;
  reservationCode?: string | null;
  className?: string;
}

function resolveOtaLabel(reservationCode?: string | null): string {
  const code = reservationCode?.trim();
  if (code) {
    const dashIndex = code.indexOf("-");
    if (dashIndex > 0) {
      const prefix = code.slice(0, dashIndex).trim();
      if (prefix && !/^(VS|BK|RES|GRP)$/i.test(prefix)) {
        return prefix;
      }
    }
  }
  return "OTA";
}

export function BookingSourceBadge({
  bookingChannel,
  sourceCategory,
  groupCode,
  reservationCode,
  className = "",
}: BookingSourceBadgeProps) {
  const normalizedChannel = bookingChannel?.trim().toLowerCase() ?? "";
  if (
    bookingChannel === "VIETSAGE_BOOKING" ||
    normalizedChannel === "vietsage_booking" ||
    normalizedChannel === "vietsagebooking" ||
    normalizedChannel === "vietsage booking" ||
    normalizedChannel === "website"
  ) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border border-[#e4c497] bg-[#f5ebe0] px-2.5 py-0.5 text-xs font-bold text-[#473318] whitespace-nowrap ${className}`.trim()}
      >
        VietSageBooking
      </span>
    );
  }

  if (bookingChannel === "Tự đặt") {
    return (
      <span className={`inline-flex whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-sm font-semibold text-emerald-800 ${className}`.trim()}>
        Tự đặt
      </span>
    );
  }
  const isOta = Boolean(bookingChannel) || sourceCategory === "OTA" || Boolean(groupCode?.startsWith("CHANNEX:"));
  if (!isOta) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-bold text-sky-800 whitespace-nowrap ${className}`.trim()}
    >
      {bookingChannel || resolveOtaLabel(reservationCode)}
    </span>
  );
}
