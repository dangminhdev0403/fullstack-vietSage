"use client";

export interface BookingSourceBadgeProps {
  bookingChannel?: string | null;
  className?: string;
}

export function BookingSourceBadge({
  bookingChannel,
  className = "",
}: BookingSourceBadgeProps) {
  if (bookingChannel !== "VIETSAGE_BOOKING") return null;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-[#e4c497] bg-[#f5ebe0] px-2.5 py-0.5 text-xs font-bold text-[#473318] whitespace-nowrap ${className}`.trim()}
    >
      VietSage Booking
    </span>
  );
}
