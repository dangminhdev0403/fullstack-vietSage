import { SwalVietSage as BaseSwalVietSage } from "@/libs/swal";

const CODE_MESSAGES: Record<string, string> = {
  HOTEL_NOT_FOUND:
    "Không tìm thấy khách sạn hoặc khách sạn hiện tạm ngưng nhận đặt phòng trực tuyến.",
  ROOM_TYPE_NOT_FOUND: "Hạng phòng đã chọn hiện không mở bán trực tuyến.",
  NO_ROOMS_SELECTED: "Vui lòng chọn ít nhất một phòng trước khi xác nhận đặt phòng.",
  ROOM_NOT_AVAILABLE:
    "Một hoặc nhiều hạng phòng đã chọn không còn đủ số lượng trống cho khoảng ngày này.",
  STOP_SELL_ACTIVE: "Hạng phòng tạm thời ngừng nhận đặt trong khoảng ngày đã chọn.",
  RESTRICTION_VIOLATION:
    "Khoảng ngày lưu trú chưa đáp ứng điều kiện nhận/trả phòng hoặc số đêm tối thiểu.",
  MAX_ROOMS_EXCEEDED: "Tổng số phòng vượt quá giới hạn tối đa cho mỗi đơn đặt trực tuyến.",
  CHECK_IN_DATE_IN_THE_PAST: "Ngày nhận phòng không thể ở trong quá khứ.",
  INVALID_DATE_RANGE: "Ngày trả phòng phải sau ngày nhận phòng.",
  MAX_NIGHTS_EXCEEDED: "Thời gian lưu trú tối đa là 30 đêm cho mỗi đơn đặt.",
  INVALID_LOOKUP_PHONE:
    "Vui lòng nhập đầy đủ số điện thoại (tối thiểu 8 chữ số) để tra cứu.",
  BOOKING_NOT_FOUND:
    "Không tìm thấy đơn đặt phòng khớp với số điện thoại hoặc mã đã nhập.",
  RESERVATION_ALREADY_CHECKED_IN:
    "Đơn đặt phòng đã làm thủ tục nhận phòng nên không thể tự hủy trực tuyến.",
  RESERVATION_ALREADY_CANCELLED: "Đơn đặt phòng này đã được hủy trước đó.",
  ACTIVE_PAYMENT_HOLD_EXISTS:
    "Số điện thoại này đang có yêu cầu giữ phòng chờ thanh toán cọc. Vui lòng hoàn tất thanh toán hoặc hủy giữ phòng cũ trong mục Tra cứu trước khi đặt mới.",
  CONFLICT:
    "Bạn đang có một yêu cầu đặt phòng chưa hoàn tất. Vui lòng hoàn tất thanh toán hoặc hủy yêu cầu cũ trong mục Tra cứu trước khi đặt mới.",
  DEPOSIT_PAYMENT_NOT_READY:
    "Hệ thống thanh toán cọc trực tuyến hiện tạm ngưng. Vui lòng liên hệ khách sạn hoặc thử lại sau.",
  PAYMENT_MODE_CHANGED:
    "Hình thức thanh toán của khách sạn vừa được cập nhật. Vui lòng tải lại trang để xem thông tin mới nhất.",
  QUOTE_CHANGED:
    "Giá phòng vừa thay đổi theo tình trạng phòng thực tế. Vui lòng kiểm tra lại báo giá trước khi đặt.",
  DEPOSIT_AMOUNT_CHANGED:
    "Số tiền cọc yêu cầu vừa được cập nhật. Vui lòng kiểm tra lại báo giá trước khi tiếp tục.",
  ONLINE_FULL_PAYMENT_NOT_SUPPORTED:
    "Hình thức thanh toán toàn bộ trực tuyến hiện chưa mở trên kênh này. Vui lòng liên hệ khách sạn.",
  PAID_BOOKING_CANNOT_SELF_CANCEL:
    "Đơn đặt phòng đã thanh toán cọc không thể tự hủy trực tuyến. Vui lòng liên hệ trực tiếp khách sạn để được hỗ trợ hủy hoặc hoàn tiền.",
  RATE_LIMIT_EXCEEDED: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
  BAD_REQUEST: "Thông tin đặt phòng chưa hợp lệ. Vui lòng kiểm tra lại.",
};

export function extractErrorMessage(
  error: unknown,
  fallback = "Đã có lỗi xảy ra. Vui lòng thử lại.",
): string {
  const resolveCandidate = (candidate: unknown): string | undefined => {
    if (candidate && typeof candidate === "object") {
      const nested = candidate as Record<string, unknown>;
      return (
        resolveCandidate(nested.code) ||
        resolveCandidate(nested.detail) ||
        resolveCandidate(nested.message) ||
        resolveCandidate(nested.error)
      );
    }
    if (typeof candidate !== "string" || candidate.trim().length === 0) return undefined;

    const value = candidate.trim();
    if (CODE_MESSAGES[value]) return CODE_MESSAGES[value];

    // Some API gateways wrap the business code in a short message. Localize
    // the known code token instead of showing an internal enum to guests.
    const embeddedCode = Object.keys(CODE_MESSAGES).find((code) =>
      value.toUpperCase().includes(code),
    );
    if (embeddedCode) return CODE_MESSAGES[embeddedCode];

    // Do not expose backend enum/code names that have not been localized yet.
    if (/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(value)) return undefined;

    return value;
  };

  if (typeof error === "string") {
    return resolveCandidate(error) ?? fallback;
  }

  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    const response = record.response && typeof record.response === "object"
      ? (record.response as Record<string, unknown>)
      : undefined;
    const responseData = response?.data && typeof response.data === "object"
      ? (response.data as Record<string, unknown>)
      : undefined;
    const nestedData = record.data && typeof record.data === "object"
      ? (record.data as Record<string, unknown>)
      : undefined;
    const candidates = [
      record.code,
      nestedData?.code,
      nestedData?.error,
      nestedData?.message,
      ...(Array.isArray(record.detail) ? record.detail : [record.detail]),
      ...(Array.isArray(nestedData?.detail) ? nestedData.detail : [nestedData?.detail]),
      record.error,
      record.message,
      record.data,
      response?.data,
      responseData?.code,
      responseData?.error,
      responseData?.message,
      error instanceof Error ? error.message : undefined,
    ];
    for (const candidate of candidates) {
      const message = resolveCandidate(candidate);
      if (message) return message;
    }
  }

  return fallback;
}

export const SwalBooking = BaseSwalVietSage.mixin({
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
    actions:
      "flex items-center justify-center gap-3 pt-4 mt-4 border-t border-[#f2eee7] w-full",
  },
  buttonsStyling: false,
  reverseButtons: false,
  focusConfirm: false,
  backdrop: "rgba(30, 27, 24, 0.35)",
});

export const SwalVietSage = SwalBooking;

export async function showSuccessAlert(title: string, text?: string) {
  return SwalBooking.fire({
    icon: "success",
    title,
    text,
    showConfirmButton: true,
    confirmButtonText: "OK",
  });
}

export async function showErrorAlert(
  error: unknown,
  title = "Không thể thực hiện",
) {
  const record = error && typeof error === "object" ? (error as Record<string, unknown>) : undefined;
  const canResumePayment =
    record?.code === "ACTIVE_PAYMENT_HOLD_EXISTS" &&
    typeof record.bookingCode === "string" &&
    record.bookingCode.trim().length > 0;
  return SwalBooking.fire({
    icon: "error",
    title,
    text: extractErrorMessage(error),
    showConfirmButton: true,
    showCancelButton: canResumePayment,
    confirmButtonText: canResumePayment ? "Tiếp tục thanh toán" : "OK",
    cancelButtonText: "Đóng",
  });
}

export async function showConfirmDialog(options: {
  title: string;
  text: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}) {
  return SwalBooking.fire({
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
