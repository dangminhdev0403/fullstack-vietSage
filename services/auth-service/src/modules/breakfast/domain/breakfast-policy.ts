import { BadRequestException } from "@nestjs/common";
import { BreakfastCutoffMode, BreakfastOrderStatus } from "@prisma/client";
import {
  addDaysYmd,
  listYmdRange,
  plainDateAtTime,
  resolveTimeZone,
  toYmd,
} from "../../../common/time/vietnam-temporal";

export const DEFAULT_BREAKFAST_TIME_SLOTS = ["06:30-07:30", "07:30-08:30", "08:30-09:30"] as const;

export interface NormalizedBreakfastConfig {
  hotelId: string;
  isActive: boolean;
  serviceStartTime: string;
  serviceEndTime: string;
  timeSlots: string[];
  cutoffMode: BreakfastCutoffMode;
  cutoffTime: string;
  preparationMinutes: number;
  includePerGuest: boolean;
  includedValue: number;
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
    preparationMinutes?: number;
    includePerGuest?: boolean;
    includedValue?: number;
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
      preparationMinutes: 30,
      includePerGuest: false,
      includedValue: 0,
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
    preparationMinutes: row.preparationMinutes ?? 30,
    includePerGuest: row.includePerGuest ?? false,
    includedValue: row.includedValue ?? 0,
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

export function normalizedStatus(status: BreakfastOrderStatus) {
  return status === BreakfastOrderStatus.PREPARING ? BreakfastOrderStatus.CONFIRMED : status;
}

export function slotLock(
  serviceDate: string,
  slot: string,
  config: NormalizedBreakfastConfig,
  timeZone?: string | null,
  savedLock?: Date | null,
): Date {
  const start = plainDateAtTime(serviceDate, slot.slice(0, 5), timeZone);
  return new Date(
    Math.min(
      computeBreakfastCutoffInstant(serviceDate, config, timeZone).getTime(),
      start.getTime() - config.preparationMinutes * 60_000,
      savedLock?.getTime() ?? Infinity,
    ),
  );
}

type StayWindow = { checkedInAt: Date | null; plannedCheckInAt: Date; plannedCheckOutAt: Date };

export function availableStaySlots(
  stay: StayWindow,
  date: string,
  config: NormalizedBreakfastConfig,
  timeZone?: string | null,
) {
  const arrival = stay.checkedInAt ?? stay.plannedCheckInAt;
  const first = toYmd(arrival, timeZone);
  const last = toYmd(stay.plannedCheckOutAt, timeZone);
  if (date > last || date < first || (date === first && first !== last)) return [];
  return config.timeSlots.filter((slot) => {
    const start = plainDateAtTime(date, slot.slice(0, 5), timeZone);
    return start >= arrival && start < stay.plannedCheckOutAt;
  });
}

export function slotCutoffs(date: string, config: NormalizedBreakfastConfig, tz?: string | null) {
  return Object.fromEntries(
    config.timeSlots.map((slot) => [slot, slotLock(date, slot, config, tz).toISOString()]),
  );
}

export function computeEligibleBreakfastDates(
  input: StayWindow & {
    config: NormalizedBreakfastConfig;
    timeZone?: string | null;
    now?: Date;
  },
) {
  const tz = resolveTimeZone(input.timeZone);
  const now = input.now ?? new Date();
  const today = toYmd(now, tz);
  const checkout = toYmd(input.plannedCheckOutAt, tz);
  const maxDate = addDaysYmd(today, 14);
  return listYmdRange(today, checkout > maxDate ? maxDate : checkout).flatMap((serviceDate) => {
    const slots = availableStaySlots(input, serviceDate, input.config, tz);
    if (!slots.length) return [];
    const cutoffs = slotCutoffs(serviceDate, input.config, tz);
    const cutoffAt = slots
      .map((slot) => cutoffs[slot])
      .sort()
      .at(-1)!;
    return [
      {
        serviceDate,
        cutoffAt,
        slots,
        canOrder: input.config.isActive && now.toISOString() < cutoffAt,
      },
    ];
  });
}

export function assertBreakfastOrderStatusTransition(
  from: BreakfastOrderStatus,
  to: BreakfastOrderStatus,
) {
  const current = normalizedStatus(from);
  if (current === "SUBMITTED" && (to === "CONFIRMED" || to === "CANCELLED")) return;
  if (current === "CONFIRMED" && (to === "SERVED" || to === "NO_SHOW")) return;
  throw new BadRequestException("Đơn đã thay đổi hoặc thao tác không phù hợp. Vui lòng tải lại.");
}

export function canGuestModifyBreakfastOrder(status: BreakfastOrderStatus) {
  return status === "SUBMITTED" || status === "CONFIRMED";
}

// A dated reservation extra covers that morning. Undated extras apply once, on the first morning.
export function breakfastAllowance(
  stay: StayWindow & {
    reservation: { guestCount: number | null } | null;
    _count: { occupants: number };
    folioItems: Array<{ quantity: number; billingSourceSnapshot: unknown }>;
  },
  serviceDate: string,
  config: NormalizedBreakfastConfig,
  tz?: string | null,
) {
  const arrival = toYmd(stay.checkedInAt ?? stay.plannedCheckInAt, tz);
  const first = arrival === toYmd(stay.plannedCheckOutAt, tz) ? arrival : addDaysYmd(arrival, 1);
  const base = config.includePerGuest
    ? Math.max(1, stay._count.occupants || stay.reservation?.guestCount || 1)
    : 0;
  return (stay.folioItems ?? []).reduce((sum, item) => {
    const meta = item.billingSourceSnapshot;
    if (
      !meta ||
      typeof meta !== "object" ||
      !("breakfastEntitlement" in meta) ||
      meta.breakfastEntitlement !== true
    )
      return sum;
    const date =
      "serviceDate" in meta && typeof meta.serviceDate === "string" ? meta.serviceDate : first;
    return sum + (date === serviceDate ? item.quantity : 0);
  }, base);
}

// Apply the allowance to the highest value main dishes first, independently of selection order.
export function breakfastCredit(
  items: Array<{
    categoryTypeSnapshot: string;
    unitPriceSnapshot: { toNumber(): number };
    quantity: number;
  }>,
  allowance: number,
  includedValue: number,
) {
  let includedAmount = 0;
  let includedPortions = 0;
  for (const row of [...items].sort(
    (a, b) => b.unitPriceSnapshot.toNumber() - a.unitPriceSnapshot.toNumber(),
  )) {
    if (!["MAIN", "COMBO"].includes(row.categoryTypeSnapshot)) continue;
    const price = row.unitPriceSnapshot.toNumber();
    if (!price) continue;
    const qty = Math.min(allowance - includedPortions, row.quantity);
    includedPortions += qty;
    includedAmount += qty * Math.min(includedValue || price, price);
  }
  return { includedAmount, includedPortions };
}
