import type { RadarLead } from "../types/radar-contract";

export const statusLabels = {
  NEW: "Chưa nhận",
  CLAIMED: "Đã nhận",
  CONTACTED: "Đã liên hệ",
  DEMO_BOOKED: "Đã hẹn giới thiệu",
  WON: "Đã ký hợp đồng",
  CLOSED: "Đã đóng",
} satisfies Record<RadarLead["status"], string>;

export const markets = [
  "Sa Pa",
  "Hà Nội",
  "Đà Nẵng",
  "Hội An",
  "TP.HCM",
  "Phú Quốc",
];

export function assignee(lead: RadarLead) {
  return lead.ownedByMe
    ? "Bạn"
    : lead.assigneeName ||
        (lead.assigneeId ? "Đã phân công" : "Chưa phân công");
}

export function followUpTime(value: string | null) {
  if (!value) return "Chưa hẹn";
  return new Date(value).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
