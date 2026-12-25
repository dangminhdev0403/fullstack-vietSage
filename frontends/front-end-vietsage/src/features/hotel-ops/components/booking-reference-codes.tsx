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
  const pmsCode = reservationCode?.trim() || null;
  const otaCode = channelCode?.trim() || null;
  const primaryCode = pmsCode || otaCode;
  if (!primaryCode) return null;

  const hasDistinctOtaCode = Boolean(otaCode && pmsCode && otaCode !== pmsCode);

  return (
    <div className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 font-mono text-sm font-medium text-slate-800 [overflow-wrap:anywhere]">
          <span className="sr-only">{!pmsCode && otaCode ? "Mã kênh " : "Mã đặt phòng "}</span>
          {primaryCode}
        </span>
        {bookingChannel ? (
          <BookingSourceBadge bookingChannel={bookingChannel} />
        ) : null}
      </div>
      {hasDistinctOtaCode ? (
        <div className="mt-0.5 flex min-w-0 items-center">
          <span
            title={otaCode!}
            className="max-w-[190px] truncate font-mono text-xs font-medium text-slate-500"
          >
            <span className="sr-only">Mã OTA </span>
            {otaCode}
          </span>
        </div>
      ) : null}
    </div>
  );
}
