export const businessStatusOptions = {
  OPERATIONAL: "Đang hoạt động",
  FUTURE_OPENING: "Sắp khai trương",
  CLOSED_TEMPORARILY: "Tạm đóng",
  CLOSED_PERMANENTLY: "Đã đóng",
  UNKNOWN: "Chưa xác định",
} as const;

export type BusinessStatusKey = keyof typeof businessStatusOptions;

export const markets = [
  "Sa Pa",
  "Hà Nội",
  "Đà Nẵng",
  "Hội An",
  "TP.HCM",
  "Phú Quốc",
];

export function formatBusinessStatus(value: string | null | undefined): string {
  const raw = value?.trim();
  if (!raw) return businessStatusOptions.UNKNOWN;
  const upper = raw.toUpperCase() as BusinessStatusKey;
  if (Object.hasOwn(businessStatusOptions, upper)) {
    return businessStatusOptions[upper];
  }
  if ((Object.values(businessStatusOptions) as string[]).includes(raw)) {
    return raw;
  }
  return businessStatusOptions.UNKNOWN;
}

export function businessStatusStyle(value: string | null | undefined): string {
  const label = formatBusinessStatus(value);
  switch (label) {
    case businessStatusOptions.OPERATIONAL:
      return "border border-emerald-200 bg-emerald-50 text-emerald-800";
    case businessStatusOptions.FUTURE_OPENING:
      return "border border-sky-200 bg-sky-50 text-sky-800";
    case businessStatusOptions.CLOSED_TEMPORARILY:
      return "border border-amber-200 bg-amber-50 text-amber-800";
    case businessStatusOptions.CLOSED_PERMANENTLY:
      return "border border-rose-200 bg-rose-50 text-rose-800";
    default:
      return "border border-slate-200 bg-slate-100 text-slate-700";
  }
}

export function formatScanDate(value: string | null | undefined): string {
  if (!value) return "—";
  const parts = value.slice(0, 10).split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : value;
}
