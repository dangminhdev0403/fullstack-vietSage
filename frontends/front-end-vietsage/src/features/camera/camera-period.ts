import { Temporal } from "@js-temporal/polyfill";
// @ts-expect-error Node strip-types requires an explicit extension.
import { VIETNAM_TIME_ZONE } from "../../libs/vietnam-temporal.ts";
import type { CameraEventsQuery } from "./types/camera-contract";

export type CameraPeriod = "today" | "yesterday" | "week";

export function normalizeCameraTimeZone(timezone?: string | null): string {
  const value = timezone?.trim();
  if (!value || value === "Asia/Saigon") return VIETNAM_TIME_ZONE;

  try {
    new Intl.DateTimeFormat("vi-VN", { timeZone: value });
    return value;
  } catch {
    return VIETNAM_TIME_ZONE;
  }
}

export function getCameraPeriodWindow(
  period: CameraPeriod,
  timeZone: string,
  now: number,
): { query: CameraEventsQuery; nextDayStart: number } {
  const today = Temporal.Instant.fromEpochMilliseconds(now)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();
  const daysBack = period === "week" ? 6 : period === "yesterday" ? 1 : 0;
  const start = today.subtract({ days: daysBack }).toZonedDateTime(timeZone).toInstant();
  const tomorrow = today.add({ days: 1 }).toZonedDateTime(timeZone).toInstant();
  const endExclusive = period === "yesterday"
    ? today.toZonedDateTime(timeZone).toInstant()
    : tomorrow;

  return {
    query: {
      from: start.toString(),
      to: endExclusive.subtract({ milliseconds: 1 }).toString(),
      limit: 200,
    },
    nextDayStart: tomorrow.epochMilliseconds,
  };
}
