"use client";

import { useEffect, useState } from "react";
import { WorkstationConnectionPanel } from "./workstation-connection-panel";
import { MobileCccdConnectionPanel } from "./mobile-cccd-connection-panel";
import { useWorkstationScan } from "../hooks/use-workstation-scan";

type DeviceConnectionModalProps = {
  isOpen: boolean;
  onClose: () => void;
  hotelId: string;
  defaultTab?: "scanner" | "mobile";
};

export function DeviceConnectionModal({
  isOpen,
  onClose,
  hotelId,
  defaultTab = "scanner",
}: DeviceConnectionModalProps) {
  const [activeTab, setActiveTab] = useState<"scanner" | "mobile">(defaultTab);

  useEffect(() => {
    queueMicrotask(() => setActiveTab(defaultTab));
  }, [defaultTab]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const { state: workstationState } = useWorkstationScan(hotelId);
  const workstationOnline = [
    "ready",
    "requested",
    "receiving",
    "received",
    "expired",
  ].includes(workstationState.phase);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-60 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs animate-in fade-in duration-150 sm:p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-connection-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/90 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                <svg
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"
                  />
                </svg>
              </span>
              <h2
                id="device-connection-modal-title"
                className="text-lg sm:text-xl font-bold text-slate-900 text-balance"
              >
                Thiết lập thiết bị quét giấy tờ
              </h2>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-500 text-pretty">
              Thiết lập đầu đọc CCCD chuyên dụng hoặc xem hướng dẫn quét bằng ứng dụng VietSage Mobile ngay tại quầy lễ tân.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-2xs transition hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
              aria-label="Đóng cửa sổ"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Tab Selection */}
        <div className="flex border-b border-slate-200 bg-white px-5 pt-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("scanner")}
              className={`flex min-h-11 items-center gap-2 rounded-t-xl border-b-2 px-4 py-2.5 text-xs sm:text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                activeTab === "scanner"
                  ? "border-blue-600 bg-blue-50/50 text-blue-700"
                  : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <svg
                className="h-4 w-4 shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"
                />
              </svg>
              <span className="whitespace-nowrap">Máy quét chuyên dụng HN-212</span>
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  workstationOnline ? "bg-emerald-500" : "bg-amber-400"
                }`}
                title={workstationOnline ? "Đã kết nối" : "Ngoại tuyến"}
              />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("mobile")}
              className={`flex min-h-11 items-center gap-2 rounded-t-xl border-b-2 px-4 py-2.5 text-xs sm:text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                activeTab === "mobile"
                  ? "border-blue-600 bg-blue-50/50 text-blue-700"
                  : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <svg
                className="h-4 w-4 shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <rect x="5" y="2" width="14" height="20" rx="3" strokeWidth={2} />
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 18h.01" />
              </svg>
              <span className="whitespace-nowrap">Ứng dụng điện thoại</span>
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"
                title="Luôn sẵn sàng"
              />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto bg-slate-50/40 p-4 sm:p-6">
          {activeTab === "scanner" ? (
            <WorkstationConnectionPanel hotelId={hotelId} />
          ) : (
            <MobileCccdConnectionPanel hotelId={hotelId} inModal />
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3">
          <p className="text-xs text-slate-500 text-pretty">
            Máy quét HN-212 và ứng dụng VietSage Mobile tự động điền thông tin ngay khi mở màn hình Check-in.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl bg-blue-700 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-2xs transition hover:bg-blue-800 cursor-pointer whitespace-nowrap"
          >
            Hoàn tất & Quay lại check-in
          </button>
        </div>
      </div>
    </div>
  );
}
