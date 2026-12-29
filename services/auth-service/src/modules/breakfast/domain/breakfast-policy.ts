import { BadRequestException } from "@nestjs/common";
import { BreakfastCutoffMode, BreakfastOrderStatus } from "@prisma/client";
import {
  addDaysYmd,
  listYmdRange,
  plainDateAtTime,
  resolveTimeZone,
  toYmd,
} from "../../../common/time/vietnam-temporal";

export const DEFAULT_BREAKFAST_TIME_SLOTS = [
  "06:30-07:30",
  "07:30-08:30",
  "08:30-09:30",
] as const;

export interface NormalizedBreakfastConfig {
  hotelId: string;
  isActive: boolean;
  serviceStartTime: string;
  serviceEndTime: string;
  timeSlots: string[];
  cutoffMode: BreakfastCutoffMode;
  cutoffTime: string;
  allowRestaurantDineIn: boolean;
  allowRoomDelivery: boolean;
  defaultNotice: string | null;
}

export function normalizeBreakfastConfig(
  hotelId: string,
  row?: {
    isActive: boolean;
    serviceStartTime: string;
    serviceEndTime: string;
    timeSlotsJson: unknown;
    cutoffMode: BreakfastCutoffMode;
    cutoffTime: string;
    allowRestaurantDineIn: boolean;
    allowRoomDelivery: boolean;
    defaultNotice: string | null;
  } | null,
): NormalizedBreakfastConfig {
  if (!row) {
    return {
      hotelId,
      isActive: true,
      serviceStartTime: "06:30",
      serviceEndTime: "09:30",
      timeSlots: [...DEFAULT_BREAKFAST_TIME_SLOTS],
      cutoffMode: BreakfastCutoffMode.PREVIOUS_DAY,
      cutoffTime: "21:00",
      allowRestaurantDineIn: true,
      allowRoomDelivery: false,
      defaultNotice: null,
    };
  }

  const parsedSlots = Array.isArray(row.timeSlotsJson)
    ? row.timeSlotsJson
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .map((s) => s.trim())
    : [];

  return {
    hotelId,
    isActive: row.isActive,
    serviceStartTime: row.serviceStartTime || "06:30",
    serviceEndTime: row.serviceEndTime || "09:30",
    timeSlots: parsedSlots.length > 0 ? parsedSlots : [...DEFAULT_BREAKFAST_TIME_SLOTS],
    cutoffMode: row.cutoffMode ?? BreakfastCutoffMode.PREVIOUS_DAY,
    cutoffTime: row.cutoffTime || "21:00",
    allowRestaurantDineIn: row.allowRestaurantDineIn,
    allowRoomDelivery: row.allowRoomDelivery,
    defaultNotice: row.defaultNotice ?? null,
  };
}

export function computeBreakfastCutoffInstant(
  serviceDate: string,
  config: Pick<NormalizedBreakfastConfig, "cutoffMode" | "cutoffTime">,
  timeZone?: string | null,
): Date {
  const tz = resolveTimeZone(timeZone);
  const cutoffDate =
    config.cutoffMode === BreakfastCutoffMode.PREVIOUS_DAY
      ? addDaysYmd(serviceDate, -1)
      : serviceDate;
  return plainDateAtTime(cutoffDate, config.cutoffTime, tz);
}

export function isBeforeBreakfastCutoff(
  now: Date,
  serviceDate: string,
  config: Pick<NormalizedBreakfastConfig, "cutoffMode" | "cutoffTime">,
  timeZone?: string | null,
): boolean {
  const cutoffAt = computeBreakfastCutoffInstant(serviceDate, config, timeZone);
  return now.getTime() < cutoffAt.getTime();
}

export interface EligibleBreakfastDateOption {
  serviceDate: string;
  cutoffAt: string;
  canOrder: boolean;
}

/**
 * Computes breakfast dates for an active stay (bounded to at most 14 days ahead).
 * Guests typically eat breakfast on mornings after check-in through planned check-out day.
 */
export function computeEligibleBreakfastDates(input: {
  checkedInAt: Date | null;
  plannedCheckInAt: Date;
  plannedCheckOutAt: Date;
  config: NormalizedBreakfastConfig;
  timeZone?: string | null;
  now?: Date;
}): EligibleBreakfastDateOption[] {
  const tz = resolveTimeZone(input.timeZone);
  const now = input.now ?? new Date();
  const today = toYmd(now, tz);
  const tomorrow = addDaysYmd(today, 1);
  const checkInDate = toYmd(input.checkedInAt ?? input.plannedCheckInAt, tz);
  const checkOutDate = toYmd(input.plannedCheckOutAt, tz);

  // First breakfast morning is the day after check-in (or today if guest checked in earlier)
  const earliestBreakfast = checkInDate < today ? today : addDaysYmd(checkInDate, 1);
  // If same-day stay / early check-in where checkOutDate === today, include today if before cutoff
  const startDate = earliestBreakfast > checkOutDate ? checkOutDate : earliestBreakfast;
  const maxDate = addDaysYmd(today, 14);
  const endDate = checkOutDate > maxDate ? maxDate : checkOutDate;

  if (startDate > endDate) {
    // Fallback: offer tomorrow only if stay ends in future, else empty
    if (checkOutDate >= tomorrow) {
      const cutoffAt = computeBreakfastCutoffInstant(tomorrow, input.config, tz);
      return [
        {
          serviceDate: tomorrow,
          cutoffAt: cutoffAt.toISOString(),
          canOrder: input.config.isActive && now.getTime() < cutoffAt.getTime(),
        },
      ];
    }
    return [];
  }

  return listYmdRange(startDate, endDate).map((serviceDate) => {
    const cutoffAt = computeBreakfastCutoffInstant(serviceDate, input.config, tz);
    return {
      serviceDate,
      cutoffAt: cutoffAt.toISOString(),
      canOrder: input.config.isActive && now.getTime() < cutoffAt.getTime(),
    };
  });
}

const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<
  BreakfastOrderStatus,
  readonly BreakfastOrderStatus[]
> = {
  [BreakfastOrderStatus.SUBMITTED]: [
    BreakfastOrderStatus.CONFIRMED,
    BreakfastOrderStatus.PREPARING,
    BreakfastOrderStatus.SERVED,
    BreakfastOrderStatus.CANCELLED,
    BreakfastOrderStatus.NO_SHOW,
  ],
  [BreakfastOrderStatus.CONFIRMED]: [
    BreakfastOrderStatus.PREPARING,
    BreakfastOrderStatus.SERVED,
    BreakfastOrderStatus.CANCELLED,
    BreakfastOrderStatus.NO_SHOW,
  ],
  [BreakfastOrderStatus.PREPARING]: [
    BreakfastOrderStatus.SERVED,
    BreakfastOrderStatus.CANCELLED,
    BreakfastOrderStatus.NO_SHOW,
  ],
  [BreakfastOrderStatus.SERVED]: [],
  [BreakfastOrderStatus.CANCELLED]: [],
  [BreakfastOrderStatus.NO_SHOW]: [],
};

export function assertBreakfastOrderStatusTransition(
  from: BreakfastOrderStatus,
  to: BreakfastOrderStatus,
): void {
  if (from === to) return;
  const allowed = ALLOWED_ORDER_STATUS_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new BadRequestException(
      `Không thể chuyển trạng thái đơn bữa sáng từ ${from} sang ${to}`,
    );
  }
}

export function canGuestModifyBreakfastOrder(status: BreakfastOrderStatus): boolean {
  return status === BreakfastOrderStatus.SUBMITTED || status === BreakfastOrderStatus.CONFIRMED;
}
