"use client";

import { useId } from "react";
import { HttpError } from "@/core/http/http-error";
import { showErrorAlert } from "@/libs/swal";
import { sanitizeErrorMessage, sanitizeProviderDetail } from "../types/kbtt-contract";
import { useKbttAutoSubmitEnabled } from "../hooks/use-kbtt-auto-submit-enabled";

export function KbttAutoSubmitSwitch({ hotelId, canManage, isConnected }: {
  hotelId: string;
  canManage: boolean;
  isConnected: boolean;
}) {
  const labelId = useId();
  const { enabled, updating, setEnabled } = useKbttAutoSubmitEnabled(hotelId);
  const isEnabled = enabled.data?.autoSubmitEnabled ?? false;
  const unavailable = !enabled.isSuccess || (!isEnabled && !isConnected);

  async function toggle() {
    if (!canManage || updating || unavailable) return;
    try {
      await setEnabled(!isEnabled);
    } catch (error) {
      await showErrorAlert("Không thể đổi tự động gửi BCA", sanitizeProviderDetail(error instanceof HttpError ? error.data : null) ?? sanitizeErrorMessage(error instanceof Error ? error.message : null));
    }
  }

  return (
    <div className="inline-flex items-center gap-2 shrink-0">
      <button
        type="button"
        role="switch"
        aria-labelledby={labelId}
        aria-checked={isEnabled}
        aria-busy={updating || enabled.isPending}
        disabled={!canManage || updating || unavailable}
        onClick={() => void toggle()}
        className={`inline-flex min-h-11 items-center gap-3 rounded-xl border px-4 py-2 shadow-xs transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9F1239]/30 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap ${
          isEnabled
            ? "border-[#003B2A]/30 bg-white hover:bg-slate-50 hover:border-[#003B2A]/45"
            : "border-[#9F1239]/30 bg-[#FFF5F7]/85 hover:bg-[#FFF0F3] hover:border-[#9F1239]/45"
        }`}
      >
        <span id={labelId} className="text-lg sm:text-[19px] leading-none font-extrabold tracking-tight text-[#9F1239]">
          Tự động gửi BCA
        </span>
        <span
          aria-hidden="true"
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors duration-200 ease-in-out ${
            isEnabled ? "bg-[#003B2A]" : "bg-slate-300"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out mt-0.5 ml-0.5 ${
              isEnabled ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </span>
        <span
          className={`text-sm sm:text-base font-bold ${isEnabled ? "text-[#003B2A]" : "text-slate-600"}`}
          aria-live="polite"
        >
          {updating ? "Đang lưu…" : enabled.isPending ? "Đang tải…" : enabled.isError ? "Chưa rõ" : isEnabled ? "Bật" : "Tắt"}
        </span>
      </button>
      {enabled.isError ? (
        <span role="alert" className="text-xs text-rose-700">Lỗi tải tự động gửi</span>
      ) : null}
    </div>
  );
}
