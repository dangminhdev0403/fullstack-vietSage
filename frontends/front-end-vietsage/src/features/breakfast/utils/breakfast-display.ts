import type {
  BreakfastDeliveryMode,
  BreakfastMenuCategoryType,
  BreakfastOrderStatus,
} from "../types/breakfast-contract";

export const BREAKFAST_CATEGORY_LABELS: Record<BreakfastMenuCategoryType, string> = {
  MAIN: "Món chính",
  COMBO: "Combo",
  DRINK: "Đồ uống",
  SIDE: "Món phụ",
  DESSERT: "Tráng miệng",
};

export const BREAKFAST_CATEGORY_ORDER: readonly BreakfastMenuCategoryType[] = [
  "MAIN",
  "COMBO",
  "DRINK",
  "SIDE",
  "DESSERT",
];

export const BREAKFAST_DELIVERY_LABELS: Record<BreakfastDeliveryMode, string> = {
  RESTAURANT: "Tại nhà hàng",
  ROOM_DELIVERY: "Giao tận phòng",
};

export const BREAKFAST_STATUS_LABELS: Record<BreakfastOrderStatus | "UNORDERED", string> = {
  SUBMITTED: "Chờ xác nhận",
  CONFIRMED: "Đã duyệt",
  SERVED: "Hoàn tất",
  CANCELLED: "Từ chối",
  NO_SHOW: "Thất bại",
  UNORDERED: "Chưa đặt",
};

export const BREAKFAST_STATUS_TONES: Record<BreakfastOrderStatus | "UNORDERED", string> = {
  SUBMITTED: "border-amber-200 bg-amber-50 text-amber-900",
  CONFIRMED: "border-sky-200 bg-sky-50 text-sky-700",
  SERVED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  CANCELLED: "border-rose-200 bg-rose-50 text-rose-800",
  NO_SHOW: "border-rose-200 bg-rose-50 text-rose-700",
  UNORDERED: "border-slate-200 bg-slate-100 text-slate-700",
};

export function formatBreakfastPrice(
  amount: number,
  currency = "VND",
  freeLabel = "Kèm phòng (0đ)",
): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return freeLabel;
  }
  const formatted = Math.round(amount).toLocaleString("vi-VN");
  return currency === "VND" ? `${formatted}đ` : `${formatted} ${currency}`;
}

export function formatYmdDisplay(ymd: string): string {
  const parts = ymd.split("-");
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatYmdShort(ymd: string): string {
  const parts = ymd.split("-");
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}`;
}
