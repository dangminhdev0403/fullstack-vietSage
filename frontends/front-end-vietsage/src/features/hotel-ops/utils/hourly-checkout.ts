export const HOURLY_ROUND_DOWN_THRESHOLD_MINUTES = 15;

export type HourlyCheckoutMode = "ON_TIME" | "ADJUSTED";

export type HourlyTimingStatus = "EARLY" | "ON_TIME" | "GRACE_ROUNDED_DOWN" | "LATE";

export type HourlyCheckoutAnalysis = {
  plannedHours: number;
  elapsedMinutes: number;
  deltaMinutes: number;
  roundedActualHours: number;
  suggestedHourDelta: number;
  timingStatus: HourlyTimingStatus;
};

/**
 * Làm tròn thời lượng lưu trú theo giờ:
 * - Tối thiểu 1 giờ.
 * - Phần phút lẻ < 15 phút thì làm tròn xuống; >= 15 phút làm tròn lên 1 giờ.
 */
export function roundHourlyDurationMinutes(elapsedMinutes: number): number {
  const safeMinutes = Number.isFinite(elapsedMinutes) ? Math.max(0, Math.floor(elapsedMinutes)) : 0;
  const wholeHours = Math.floor(safeMinutes / 60);
  const remainderMinutes = safeMinutes % 60;
  if (wholeHours === 0) {
    return 1;
  }
  return remainderMinutes < HOURLY_ROUND_DOWN_THRESHOLD_MINUTES ? wholeHours : wholeHours + 1;
}

export function resolvePlannedHours(input: {
  plannedHours?: number | null;
  checkedInAt: Date;
  plannedCheckOutAt: Date;
}): number {
  if (
    typeof input.plannedHours === "number" &&
    Number.isFinite(input.plannedHours) &&
    input.plannedHours >= 1
  ) {
    return Math.round(input.plannedHours);
  }
  const plannedMinutes = Math.max(
    0,
    Math.round((input.plannedCheckOutAt.getTime() - input.checkedInAt.getTime()) / 60_000),
  );
  return Math.max(1, roundHourlyDurationMinutes(plannedMinutes));
}

export function analyzeHourlyCheckout(input: {
  checkedInAt: Date;
  plannedCheckOutAt: Date;
  referenceCheckOutAt: Date;
  plannedHours?: number | null;
}): HourlyCheckoutAnalysis {
  const plannedHours = resolvePlannedHours({
    plannedHours: input.plannedHours,
    checkedInAt: input.checkedInAt,
    plannedCheckOutAt: input.plannedCheckOutAt,
  });

  const elapsedMinutes = Math.max(
    0,
    Math.floor((input.referenceCheckOutAt.getTime() - input.checkedInAt.getTime()) / 60_000),
  );
  const deltaMinutes = Math.round(
    (input.referenceCheckOutAt.getTime() - input.plannedCheckOutAt.getTime()) / 60_000,
  );
  const roundedActualHours = roundHourlyDurationMinutes(elapsedMinutes);
  const suggestedHourDelta = roundedActualHours - plannedHours;

  let timingStatus: HourlyTimingStatus = "ON_TIME";
  if (suggestedHourDelta < 0) {
    timingStatus = "EARLY";
  } else if (suggestedHourDelta > 0) {
    timingStatus = "LATE";
  } else if (deltaMinutes > 0 && deltaMinutes < HOURLY_ROUND_DOWN_THRESHOLD_MINUTES) {
    timingStatus = "GRACE_ROUNDED_DOWN";
  }

  return {
    plannedHours,
    elapsedMinutes,
    deltaMinutes,
    roundedActualHours,
    suggestedHourDelta,
    timingStatus,
  };
}

/**
 * Xác định mốc effectiveCheckOutAt gửi lên backend:
 * - Chế độ ON_TIME (mặc định khi lễ tân thanh toán ngay không thao tác nút điều chỉnh):
 *   + Nếu quá giờ (plannedCheckOutAt <= now): chốt đúng mốc giờ dự kiến (tránh lệch báo cáo khi lễ tân quên bấm).
 *   + Nếu trả sớm hơn giờ dự kiến (plannedCheckOutAt > now): để backend dùng now để trả phòng trống ngay, vẫn tính tiền đúng giờ đặt.
 * - Chế độ ADJUSTED:
 *   + Dùng mốc giờ lễ tân tùy chỉnh nếu hợp lệ (> checkedInAt và <= now + 5 phút).
 */
export function resolveHourlyEffectiveCheckOutAt(input: {
  mode: HourlyCheckoutMode;
  checkedInAt: Date;
  plannedCheckOutAt: Date;
  customCheckOutAt?: Date | null;
  now: Date;
}): Date | undefined {
  const maxAllowedMs = input.now.getTime() + 5 * 60_000;
  const startMs = input.checkedInAt.getTime();

  if (input.mode === "ON_TIME") {
    const plannedMs = input.plannedCheckOutAt.getTime();
    if (
      Number.isFinite(plannedMs) &&
      Number.isFinite(startMs) &&
      plannedMs > startMs &&
      plannedMs <= maxAllowedMs
    ) {
      return input.plannedCheckOutAt;
    }
    return undefined;
  }

  if (input.customCheckOutAt) {
    const customMs = input.customCheckOutAt.getTime();
    if (
      Number.isFinite(customMs) &&
      Number.isFinite(startMs) &&
      customMs > startMs &&
      customMs <= maxAllowedMs
    ) {
      return input.customCheckOutAt;
    }
  }

  return undefined;
}

export function suggestHourlyUnitRate(baseRoomCharge: number, plannedHours: number): number {
  if (
    !Number.isFinite(baseRoomCharge) ||
    baseRoomCharge <= 0 ||
    !Number.isFinite(plannedHours) ||
    plannedHours <= 0
  ) {
    return 0;
  }
  const perHour = baseRoomCharge / plannedHours;
  return Math.max(0, Math.round(perHour / 1000) * 1000);
}

export function buildHourlyAdjustmentNote(input: {
  deltaHours: number;
  plannedHours: number;
}): string {
  const { deltaHours, plannedHours } = input;
  if (deltaHours > 0) {
    return `Phát sinh thêm ${deltaHours} giờ (tổng ${plannedHours + deltaHours} giờ)`;
  }
  if (deltaHours < 0) {
    const absDelta = Math.abs(deltaHours);
    const actualHours = Math.max(1, plannedHours - absDelta);
    return `Trả phòng sớm ${absDelta} giờ (thực tế ${actualHours} giờ / đặt ${plannedHours} giờ)`;
  }
  return "";
}

export function formatDurationVi(totalMinutes: number): string {
  const safe = Number.isFinite(totalMinutes) ? Math.max(0, Math.round(totalMinutes)) : 0;
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  if (hours === 0) return `${minutes} phút`;
  if (minutes === 0) return `${hours} giờ`;
  return `${hours} giờ ${minutes} phút`;
}

export function toVietnamDateTimeLocalValue(date: Date): string {
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

export function parseVietnamDateTimeLocalValue(value: string): Date | null {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}:00+07:00`);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}
