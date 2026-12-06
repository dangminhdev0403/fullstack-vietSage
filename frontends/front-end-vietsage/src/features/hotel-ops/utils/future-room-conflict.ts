import {
  addDaysYmd,
  diffDaysYmd,
  parseHotelDatetimeToIso,
  toVietnamYmd,
} from "@/libs/vietnam-temporal";
import type { RoomPlanBlock } from "@/features/hotel-ops/types/hotel-ops-contract";

export type ParsedHotelDateRange = {
  inYmd: string;
  outYmd: string;
  checkInMs: number;
  checkOutMs: number;
};

const NON_SELLABLE_PHYSICAL_STATUSES = new Set([
  "BLOCKED",
  "MAINTENANCE",
  "OUT_OF_SERVICE",
]);

export function isNonSellablePhysicalStatus(status?: string | null): boolean {
  if (!status) return false;
  return NON_SELLABLE_PHYSICAL_STATUSES.has(status.trim().toUpperCase());
}

export function safeToVietnamYmd(value?: string | Date | null): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const iso = parseHotelDatetimeToIso(trimmed) ?? trimmed;
    const ms = new Date(iso).getTime();
    if (Number.isNaN(ms)) return null;
    try {
      return toVietnamYmd(new Date(ms));
    } catch {
      return null;
    }
  }
  const ms = value.getTime();
  if (Number.isNaN(ms)) return null;
  try {
    return toVietnamYmd(value);
  } catch {
    return null;
  }
}

export function clampRoomPlanRange(
  fromYmd?: string | null,
  toYmd?: string | null,
  maxDays = 30,
): { from: string; to: string } | null {
  if (!fromYmd || !toYmd) return null;
  const from = fromYmd.slice(0, 10);
  const to = toYmd.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return null;
  }
  if (from >= to) return null;
  const diff = diffDaysYmd(from, to);
  if (diff > maxDays) {
    return { from, to: addDaysYmd(from, maxDays) };
  }
  return { from, to };
}

export function parseHotelDateRange(
  checkInStr?: string | null,
  checkOutStr?: string | null,
): ParsedHotelDateRange | null {
  if (!checkInStr || !checkOutStr) return null;
  const trimmedIn = checkInStr.trim();
  const trimmedOut = checkOutStr.trim();
  if (!trimmedIn || !trimmedOut) return null;

  const inYmd = trimmedIn.includes("T")
    ? (safeToVietnamYmd(trimmedIn) ?? trimmedIn.slice(0, 10))
    : trimmedIn.slice(0, 10);
  const outYmd = trimmedOut.includes("T")
    ? (safeToVietnamYmd(trimmedOut) ?? trimmedOut.slice(0, 10))
    : trimmedOut.slice(0, 10);

  if (!inYmd || !outYmd || inYmd >= outYmd) return null;

  const checkInIso = trimmedIn.includes("T")
    ? parseHotelDatetimeToIso(trimmedIn)
    : parseHotelDatetimeToIso(`${inYmd}T14:00`);
  const checkOutIso = trimmedOut.includes("T")
    ? parseHotelDatetimeToIso(trimmedOut)
    : parseHotelDatetimeToIso(`${outYmd}T12:00`);

  const checkInMs = checkInIso ? new Date(checkInIso).getTime() : Number.NaN;
  const checkOutMs = checkOutIso ? new Date(checkOutIso).getTime() : Number.NaN;

  if (
    Number.isNaN(checkInMs) ||
    Number.isNaN(checkOutMs) ||
    checkOutMs <= checkInMs
  ) {
    return null;
  }

  return { inYmd, outYmd, checkInMs, checkOutMs };
}

export function parseIsoTimestampMs(value?: string | null): number {
  if (!value) return Number.NaN;
  const iso = parseHotelDatetimeToIso(value) ?? value;
  return new Date(iso).getTime();
}

export function isTimestampOrDateOverlapping(
  startAt: string | null | undefined,
  endAt: string | null | undefined,
  range: ParsedHotelDateRange,
  startDateFallback?: string | null,
  endDateFallback?: string | null,
): boolean {
  const startMs = parseIsoTimestampMs(startAt);
  const endMs = parseIsoTimestampMs(endAt);

  if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
    return startMs < range.checkOutMs && endMs > range.checkInMs;
  }

  const bStart = startDateFallback?.slice(0, 10) || safeToVietnamYmd(startAt);
  const bEnd = endDateFallback?.slice(0, 10) || safeToVietnamYmd(endAt);
  return Boolean(bStart && bEnd && range.inYmd < bEnd && range.outYmd > bStart);
}

export function isRoomPlanBlockConflicting(
  block: RoomPlanBlock,
  roomId: string,
  range: ParsedHotelDateRange,
  excludeReservationId?: string | null,
): boolean {
  if (block.roomId !== roomId) return false;
  const blockStatus = (block.status || "").toUpperCase();
  if (block.kind === "ROOM_BLOCK") {
    if (blockStatus === "RELEASED" || blockStatus === "CANCELLED") return false;
    return isTimestampOrDateOverlapping(
      block.startAt,
      block.endAt,
      range,
      block.startDate,
      block.endDate,
    );
  }
  if (blockStatus === "CANCELLED" || blockStatus === "NO_SHOW") return false;
  if (excludeReservationId && block.reservationId === excludeReservationId) {
    return false;
  }

  return isTimestampOrDateOverlapping(
    block.startAt,
    block.endAt,
    range,
    block.startDate,
    block.endDate,
  );
}

export function hasRoomPlanConflictForRoom(
  blocks: readonly RoomPlanBlock[] | undefined,
  roomId: string,
  range: ParsedHotelDateRange,
  excludeReservationId?: string | null,
): boolean {
  if (!blocks || blocks.length === 0) return false;
  return blocks.some((block) =>
    isRoomPlanBlockConflicting(block, roomId, range, excludeReservationId),
  );
}

export function mapRoomStatusConflictLabel(
  rawConflictCode?: string | null,
): string {
  if (!rawConflictCode) return "Phát hiện xung đột trạng thái";
  const ucCode = rawConflictCode.trim().toUpperCase();
  if (ucCode === "NON_SELLABLE_OCCUPIED_CONFLICT") {
    return "Xung đột: Phòng đang khóa/bảo trì nhưng có lịch khách";
  }
  if (ucCode === "AVAILABLE_WITH_ACTIVE_STAY_CONFLICT") {
    return "Xung đột: Phòng báo trống nhưng đang có khách lưu trú";
  }
  if (ucCode === "OCCUPIED_WITHOUT_ACTIVE_STAY_CONFLICT") {
    return "Xung đột: Phòng báo đang ở nhưng thiếu lượt lưu trú";
  }
  if (ucCode.includes("DIRTY") && ucCode.includes("OCCUPIED")) {
    return "Xung đột: Phòng đang ở nhưng chưa dọn";
  }
  if (ucCode.includes("CLEAN") && ucCode.includes("OCCUPIED")) {
    return "Xung đột: Phòng báo sạch nhưng có khách ở";
  }
  if (ucCode.includes("OVERDUE")) {
    return "Xung đột: Quá hạn trả phòng";
  }
  return "Phát hiện xung đột trạng thái phòng";
}
