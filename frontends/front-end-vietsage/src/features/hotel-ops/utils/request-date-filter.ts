import type { ListHotelRequestsQuery } from "../types/hotel-ops-contract";

export function normalizeDayFilter(value: string | undefined, boundary: "start" | "end"): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const displayMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  const day = displayMatch ? `${displayMatch[3]}-${displayMatch[2]}-${displayMatch[1]}` : trimmed;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return trimmed;
  const time = boundary === "start" ? "00:00:00.000" : "23:59:59.999";
  const parsed = new Date(`${day}T${time}+07:00`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function parseRequestPage(value: string | undefined, fallback: number): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

export function parseRequestSort(field: string | undefined, direction: string | undefined) {
  const fields = ["room", "guest", "service", "priority", "status", "created"] as const;
  return {
    sortBy: fields.find((candidate) => candidate === field) ?? "created",
    sortDirection: direction === "asc" ? "asc" : "desc",
  } satisfies Pick<ListHotelRequestsQuery, "sortBy" | "sortDirection">;
}
