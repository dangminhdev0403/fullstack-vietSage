export const MARKETS = ["Sa Pa", "Hà Nội", "Đà Nẵng", "Hội An", "TP.HCM", "Phú Quốc"] as const;

type DigestRow = { market: string; phone: string | null; roomCount: number | null };

export function salesOrigin(): string | null {
  try {
    const url = new URL(process.env.VIETRADAR_SALES_ORIGIN ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

export function nextDigestTime(now: Date): Date {
  // Vietnam observes UTC+7 year round. 08:30 local is 01:30 UTC.
  const due = new Date(now);
  due.setUTCHours(1, 30, 0, 0);
  if (due.getTime() < now.getTime()) due.setUTCDate(due.getUTCDate() + 1);
  return due;
}

export function digest(
  batch: { id: string; release: string; newCount: number },
  rows: DigestRow[],
  origin: string,
): string | null {
  if (
    !rows.length ||
    rows.length !== batch.newCount ||
    !/^\d{4}-\d{2}-\d{2}\.\d+$/.test(batch.release)
  )
    return null;
  const groups = MARKETS.map((name) => ({
    name,
    count: rows.filter((row) => row.market === name).length,
  }));
  if (groups.reduce((sum, group) => sum + group.count, 0) !== rows.length) return null;
  const url = new URL("/sales/radar", origin);
  url.searchParams.set("batchId", batch.id);
  return [
    "VietRadar · Overture " + batch.release,
    rows.length + " cơ sở lưu trú mới được ghi nhận",
    "",
    ...groups.filter((g) => g.count > 0).map((g) => g.name + " · " + g.count),
    "",
    rows.filter((row) => row.phone?.trim()).length +
      " có số điện thoại · " +
      rows.filter((row) => row.roomCount !== null).length +
      " có thông tin số phòng",
    "Xem và nhận phụ trách trên VietSage",
    url.toString(),
  ].join("\n");
}
