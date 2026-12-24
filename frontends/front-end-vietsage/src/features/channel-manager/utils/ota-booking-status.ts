import type { SimulatedBookingItem } from "../types/channel-manager.types";

export function needsCheckIn(booking: Pick<SimulatedBookingItem, "stayStatus" | "status">) {
  return !booking.stayStatus && ["CONFIRMED", "ARRIVAL_READY"].includes(booking.status.toUpperCase());
}

export function isActiveStay(booking: Pick<SimulatedBookingItem, "stayStatus" | "stayId">) {
  return Boolean(booking.stayId && ["ACTIVE", "CHECKED_IN", "CHECKOUT_PENDING"].includes(booking.stayStatus ?? ""));
}

export function bookingStatus(booking: SimulatedBookingItem) {
  const rooms = booking.segments?.length ? booking.segments : [booking];
  const hasPending = rooms.some(needsCheckIn);
  if (rooms.some(isActiveStay)) return hasPending ? "Đang nhận phòng" : "Đang lưu trú";
  if (hasPending) return "Đang giữ phòng";
  if (rooms.every((room) => room.status === "CANCELLED")) return "Đã hủy";
  if (rooms.every((room) => room.status === "NO_SHOW")) return "Không đến";
  if (rooms.some((room) => room.stayStatus === "CHECKED_OUT")) return "Đã trả phòng";
  return "Đã kết thúc";
}
