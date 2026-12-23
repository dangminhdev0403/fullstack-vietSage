import { BookingSourceBadge } from "./booking-source-badge";

export function getRecordedChannelCode(
  externalBookingCode?: string | null,
  groupCode?: string | null,
): string | null {
  const code = externalBookingCode?.trim();
  if (!code) return null;

  // Older Channex imports saved a short internal ID when the OTA supplied no code.
  const channexPrefix = "CHANNEX:";
  if (groupCode?.startsWith(channexPrefix)) {
    const channexId = groupCode.slice(channexPrefix.length);
    if (code === channexId.slice(0, 8)) return null;
  }
  return code;
}

export function BookingReferenceCode({
  reservationCode,
  channelCode,
  bookingChannel,
}: {
  reservationCode?: string | null;
  channelCode?: string | null;
  bookingChannel?: string | null;
}) {
  const code = channelCode || reservationCode?.trim();
  if (!code) return null;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="min-w-0 font-mono text-sm font-medium text-slate-800 [overflow-wrap:anywhere]">
        <span className="sr-only">{channelCode ? "Mã kênh " : "Mã PMS "}</span>
        {code}
      </span>
      {channelCode && bookingChannel ? (
        <BookingSourceBadge bookingChannel={bookingChannel} />
      ) : null}
    </div>
  );
}
