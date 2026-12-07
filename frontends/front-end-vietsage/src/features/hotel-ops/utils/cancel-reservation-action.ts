import type { QueryClient } from "@tanstack/react-query";
import { staffRoomsRepository } from "@/features/hotel-ops/repositories/staff-rooms-repository";
import { formatFriendlyHotelOpsError } from "@/features/hotel-ops/utils/check-in-error";
import { invalidateHotelRealtimeQueries } from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import {
  escapeHtml,
  SWAL_CANCEL_BTN_CLASS,
  SWAL_DANGER_BTN_CLASS,
  SwalVietSage,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";

export type CancelReservationReasonKind = "GUEST_CANCELLED" | "NO_SHOW";

export type PromptAndCancelReservationInput = {
  hotelId: string;
  reservationId: string;
  guestName?: string | null;
  reservationCode?: string | null;
  roomNumber?: string | null;
  defaultReasonKind?: CancelReservationReasonKind;
  depositPaidAmount?: number | null;
  queryClient: QueryClient;
  onAfterCancel?: () => void | Promise<void>;
};

function formatVnd(amount: number): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Prompts the receptionist with room-release and deposit-retention details,
 * then cancels or marks the reservation as no-show via backend APIs.
 */
export async function promptAndCancelReservation(
  input: PromptAndCancelReservationInput,
): Promise<boolean> {
  const {
    hotelId,
    reservationId,
    guestName,
    reservationCode,
    roomNumber,
    defaultReasonKind = "GUEST_CANCELLED",
    queryClient,
    onAfterCancel,
  } = input;

  if (!hotelId || !reservationId) return false;

  let depositPaidAmount: number | null =
    typeof input.depositPaidAmount === "number" && Number.isFinite(input.depositPaidAmount)
      ? input.depositPaidAmount
      : null;

  if (depositPaidAmount === null) {
    try {
      const paymentRes = await staffRoomsRepository.listBookingPayments(hotelId, {
        reservationId,
      });
      depositPaidAmount = (paymentRes?.items || []).reduce((sum: number, payment) => {
        const raw =
          "receivedAmount" in payment && payment.receivedAmount != null
            ? payment.receivedAmount
            : payment.amount ?? 0;
        const val = Number(raw);
        return sum + (Number.isFinite(val) ? val : 0);
      }, 0);
    } catch {
      // Proceed without failing when deposit lookup is unavailable or unpermitted
      depositPaidAmount = null;
    }
  }

  const displayGuest = guestName?.trim() || "Khách đặt trước";
  const displayCode = reservationCode?.trim() || "";
  const displayRoom = roomNumber?.trim() || "";

  const summaryHtml = `
    <div class="space-y-2.5 text-left text-sm text-pretty">
      <div><span class="font-semibold text-slate-600">Đặt phòng:</span> <span class="font-bold text-slate-900">${escapeHtml(displayGuest)}${displayCode ? ` · #${escapeHtml(displayCode)}` : ""}</span></div>
      <div><span class="font-semibold text-slate-600">Phòng:</span> <span class="font-bold text-slate-900">${escapeHtml(displayRoom ? `P.${displayRoom}` : "Chưa gán phòng")}</span>${displayRoom ? ' <span class="text-xs text-emerald-700 font-semibold">(sẽ được đưa về trạng thái TRỐNG)</span>' : ""}</div>
      ${depositPaidAmount !== null && depositPaidAmount > 0 ? `<div><span class="font-semibold text-slate-600">Tiền cọc thực nhận:</span> <span class="font-bold text-emerald-700">${escapeHtml(formatVnd(depositPaidAmount))}</span></div>` : ""}
      <div class="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900 border border-amber-200">
        <p class="font-semibold">Quy tắc hủy đặt phòng:</p>
        <ul class="list-disc list-inside mt-1 space-y-0.5">
          <li>Trạng thái phòng ${escapeHtml(displayRoom ? `P.${displayRoom} ` : "")}sẽ được đưa về <strong class="text-emerald-800">TRỐNG</strong> sẵn sàng đón khách khác.</li>
          <li>Khoản tiền cọc ${depositPaidAmount !== null && depositPaidAmount > 0 ? `(${escapeHtml(formatVnd(depositPaidAmount))}) ` : "(nếu có) "}<strong class="text-emerald-800">vẫn được tính</strong> và bảo toàn trong báo cáo doanh thu / sổ thu chi (không hoàn cọc).</li>
        </ul>
      </div>
      <div class="pt-1 space-y-2">
        <div>
          <label for="vs-cancel-reason-select" class="block text-left text-sm font-semibold text-slate-800">Lý do hủy <span class="text-rose-600">*</span></label>
          <div class="relative mt-1.5">
            <select id="vs-cancel-reason-select" data-cancel-reason-select class="block h-12 min-h-[44px] w-full appearance-none rounded-xl border-2 border-slate-300 bg-white px-3.5 pr-10 text-base font-medium text-slate-900 shadow-xs transition-colors hover:border-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 cursor-pointer">
              <option value="GUEST_CANCELLED" ${defaultReasonKind === "GUEST_CANCELLED" ? "selected" : ""}>Khách báo hủy</option>
              <option value="NO_SHOW" ${defaultReasonKind === "NO_SHOW" ? "selected" : ""}>Khách không đến (No-show)</option>
            </select>
            <svg class="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clip-rule="evenodd" />
            </svg>
          </div>
        </div>
        <div>
          <label for="vs-cancel-reason-detail" class="block text-left text-sm font-semibold text-slate-800">Chi tiết lý do (tùy chọn)</label>
          <textarea id="vs-cancel-reason-detail" data-cancel-reason-detail maxlength="470" rows="2" placeholder="VD: Khách đổi lịch công tác, đã thông báo qua điện thoại" class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-pretty"></textarea>
        </div>
      </div>
    </div>
  `;

  const confirm = await SwalVietSage.fire<{
    reasonKind: CancelReservationReasonKind;
    reason: string;
  }>({
    icon: "warning",
    title: displayRoom ? "Hủy đặt phòng & Trả phòng trống" : "Hủy đặt phòng",
    html: summaryHtml,
    position: "center",
    showCancelButton: true,
    confirmButtonText: displayRoom ? "Hủy đặt phòng & Về trống" : "Hủy đặt phòng",
    cancelButtonText: "Giữ đặt phòng",
    reverseButtons: false,
    customClass: {
      confirmButton: `${SWAL_DANGER_BTN_CLASS} whitespace-nowrap`,
      cancelButton: `${SWAL_CANCEL_BTN_CLASS} whitespace-nowrap`,
    },
    preConfirm: () => {
      const popup = SwalVietSage.getPopup();
      const reasonKind = popup?.querySelector<HTMLSelectElement>(
        "[data-cancel-reason-select]",
      )?.value;
      if (reasonKind !== "NO_SHOW" && reasonKind !== "GUEST_CANCELLED") {
        SwalVietSage.showValidationMessage("Chọn lý do hủy đặt phòng.");
        return false;
      }
      const details = popup
        ?.querySelector<HTMLTextAreaElement>("[data-cancel-reason-detail]")
        ?.value.trim();
      const baseLabel =
        reasonKind === "NO_SHOW" ? "Khách không đến" : "Khách báo hủy";
      const reason = details ? `${baseLabel}: ${details}` : baseLabel;
      if (reason.length > 500) {
        SwalVietSage.showValidationMessage("Lý do hủy tối đa 500 ký tự.");
        return false;
      }
      return { reasonKind, reason };
    },
  });

  if (!confirm.isConfirmed || !confirm.value) return false;

  try {
    const { reasonKind, reason } = confirm.value;
    if (reasonKind === "NO_SHOW") {
      await staffRoomsRepository.markNoShowReservation(hotelId, reservationId, {
        reason,
      });
    } else {
      await staffRoomsRepository.cancelReservation(hotelId, reservationId, {
        reason,
      });
    }
    await invalidateHotelRealtimeQueries(queryClient, hotelId);
    await onAfterCancel?.();
    await showSuccessAlert(
      "Đã hủy đặt phòng",
      `Đã hủy đặt phòng ${displayCode ? `#${displayCode}` : displayGuest}. ${
        displayRoom
          ? `Phòng P.${displayRoom} đã được đưa về trạng thái TRỐNG`
          : "Đặt phòng đã được giải phóng"
      } và tiền cọc được bảo toàn trong doanh thu.`,
    );
    return true;
  } catch (err) {
    await showErrorAlert(
      "Không thể hủy đặt phòng",
      formatFriendlyHotelOpsError(err),
    );
    return false;
  }
}
