import Swal from "sweetalert2";

const CODE_MESSAGES: Record<string, string> = {
  HOTEL_NOT_FOUND: "Không tìm thấy khách sạn hoặc khách sạn hiện tạm ngưng nhận đặt phòng trực tuyến.",
  ROOM_NOT_AVAILABLE: "Hạng phòng đã chọn không còn đủ số lượng trống cho khoảng ngày này.",
  STOP_SELL_ACTIVE: "Hạng phòng tạm thời ngừng nhận đặt trong khoảng ngày đã chọn.",
  RESTRICTION_VIOLATION: "Khoảng ngày lưu trú chưa đáp ứng điều kiện nhận/trả phòng hoặc số đêm tối thiểu.",
  MAX_ROOMS_EXCEEDED: "Số lượng phòng vượt quá giới hạn tối đa cho mỗi đơn đặt trực tuyến.",
  BOOKING_NOT_FOUND: "Không tìm thấy thông tin đặt phòng khớp với mã đặt phòng và thông tin liên hệ.",
  RESERVATION_ALREADY_CHECKED_IN: "Đơn đặt phòng đã làm thủ tục nhận phòng nên không thể tự hủy trực tuyến.",
  RESERVATION_ALREADY_CANCELLED: "Đơn đặt phòng này đã được hủy trước đó.",
  RATE_LIMIT_EXCEEDED: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
};

export function extractErrorMessage(error: unknown, fallback = "Đã có lỗi xảy ra. Vui lòng thử lại."): string {
  if (typeof error === "string" && error.trim().length > 0) {
    return CODE_MESSAGES[error.trim()] ?? error.trim();
  }

  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    const detail = record.detail;
    if (typeof detail === "string" && detail.trim().length > 0) {
      return detail.trim();
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail.find((item) => typeof item === "string" && item.trim().length > 0);
      if (typeof first === "string") return first.trim();
    }
    if (typeof record.code === "string" && CODE_MESSAGES[record.code]) {
      return CODE_MESSAGES[record.code];
    }
    if (typeof record.message === "string" && record.message.trim().length > 0) {
      const msg = record.message.trim();
      return CODE_MESSAGES[msg] ?? msg;
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return CODE_MESSAGES[error.message.trim()] ?? error.message.trim();
  }

  return fallback;
}

export const SwalVietSage = Swal.mixin({
  customClass: {
    popup:
      "rounded-2xl bg-white p-6 sm:p-7 shadow-2xl border border-[#e0d8cc] max-w-md w-[92vw]",
    title:
      "text-xl font-bold text-[#1e1b18] text-balance leading-snug mb-2",
    htmlContainer:
      "text-sm text-[#524d45] text-pretty leading-relaxed m-0 mt-1",
    confirmButton:
      "inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#7d603a] hover:bg-[#664e2e] px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap",
    cancelButton:
      "inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#e0d8cc] bg-[#faf8f5] hover:bg-[#f2eee7] px-5 py-2.5 text-sm font-semibold text-[#1e1b18] transition-colors cursor-pointer whitespace-nowrap",
    actions: "flex items-center justify-center gap-3 pt-4 mt-4 border-t border-[#f2eee7] w-full",
  },
  buttonsStyling: false,
  reverseButtons: false,
  focusConfirm: false,
  backdrop: "rgba(30, 27, 24, 0.35)",
});

export async function showSuccessAlert(title: string, text?: string) {
  return SwalVietSage.fire({
    icon: "success",
    title,
    text,
    showConfirmButton: true,
    confirmButtonText: "OK",
  });
}

export async function showErrorAlert(error: unknown, title = "Không thể thực hiện") {
  return SwalVietSage.fire({
    icon: "error",
    title,
    text: extractErrorMessage(error),
    showConfirmButton: true,
    confirmButtonText: "OK",
  });
}

export async function showConfirmDialog(options: {
  title: string;
  text: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}) {
  return SwalVietSage.fire({
    icon: "warning",
    title: options.title,
    text: options.text,
    showCancelButton: true,
    confirmButtonText: options.confirmText ?? "Xác nhận",
    cancelButtonText: options.cancelText ?? "Đóng",
    reverseButtons: false,
    customClass: {
      confirmButton: options.danger
        ? "inline-flex min-h-[44px] items-center justify-center rounded-xl bg-rose-600 hover:bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
        : "inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#7d603a] hover:bg-[#664e2e] px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap",
    },
  });
}
