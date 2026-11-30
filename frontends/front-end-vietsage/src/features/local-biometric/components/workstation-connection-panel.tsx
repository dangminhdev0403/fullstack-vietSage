"use client";

import { useState } from "react";
import { SwalVietSage } from "@/libs/swal";
import { useWorkstationScan } from "../hooks/use-workstation-scan";

export function WorkstationConnectionPanel({ hotelId }: { hotelId: string }) {
  const { state, disconnect, workstationStatus } = useWorkstationScan(hotelId);
  const [actionError, setActionError] = useState<string | null>(null);
  const online = workstationStatus?.online ?? false;
  const bound = workstationStatus?.bound ?? false;

  return (
    <section
      className="flex h-full flex-col justify-between rounded-3xl border border-stone-200/90 bg-white p-6 sm:p-8 shadow-xs"
      aria-live="polite"
    >
      <div className="flex flex-1 flex-col">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-stone-100">
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#000080]/10 text-[#000080]">
              <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#00003c] text-balance">
                Kết nối máy quét CCCD
              </h2>
            </div>
          </div>

          <div className="shrink-0">
            {online ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-emerald-800 whitespace-nowrap">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                Đã kết nối
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-amber-900 whitespace-nowrap">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                {bound ? "Ngoại tuyến" : workstationStatus ? "Chưa kết nối" : "Chưa xác định"}
              </span>
            )}
          </div>
        </div>

        {/* Content Body */}
        <div className="flex flex-1 flex-col justify-center py-6">
          {!workstationStatus ? (
            <p className="text-base text-stone-700 text-pretty">
              {state.phase === "checking" ? "Đang kiểm tra máy quét…" : "Chưa kiểm tra được trạng thái máy quét."}
            </p>
          ) : !bound ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center py-4 space-y-6">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-blue-50 text-[#000080]">
                <svg className="h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              </div>

              <div className="max-w-md space-y-2">
                <p className="text-lg sm:text-xl font-bold text-stone-900 text-balance">
                  Trạm đọc chuyên dụng HN-212
                </p>
                <p className="text-sm sm:text-base text-stone-600 text-pretty">
                  Trên máy tính quầy, mở VietSage Trạm lễ tân, đăng nhập tài khoản (Chủ KS hoặc Lễ tân) và chọn <strong>Kết nối trạm</strong>.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col justify-center space-y-6 py-2">
              {online ? <div className="flex items-center gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
                  <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div>
                  <p className="text-base sm:text-lg font-bold text-emerald-950">
                    Máy quét HN-212 đã kết nối và đang trực tuyến
                  </p>
                  <p className="mt-0.5 text-sm sm:text-base text-emerald-800">
                    Trạm đang nhận yêu cầu quét từ VietSage.
                  </p>
                  {workstationStatus.linkedBy ? (
                    <p className="mt-1 text-xs sm:text-sm text-emerald-900/90">
                      Liên kết bởi: <strong>{workstationStatus.linkedBy.email}</strong>
                      {workstationStatus.linkedBy.roleName
                        ? ` (${workstationStatus.linkedBy.roleName})`
                        : ""}
                    </p>
                  ) : null}
                </div>
              </div> : (
                <div className="space-y-1">
                  <p className="text-base text-stone-700">
                    Trạm vẫn gắn với khách sạn. Mở VietSage Trạm lễ tân trên máy quầy để kết nối lại.
                  </p>
                  {workstationStatus.linkedBy ? (
                    <p className="text-sm text-stone-600">
                      Liên kết bởi: <strong>{workstationStatus.linkedBy.email}</strong>
                      {workstationStatus.linkedBy.roleName
                        ? ` (${workstationStatus.linkedBy.roleName})`
                        : ""}
                    </p>
                  ) : null}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={async () => {
                    const result = await SwalVietSage.fire({
                      title: "Hủy kết nối máy quét?",
                      text: "Dữ liệu thiết bị và dữ liệu đã quét không bị xóa. Bạn có thể kết nối lại sau.",
                      icon: "warning",
                      showCancelButton: true,
                      confirmButtonText: "Hủy kết nối",
                      cancelButtonText: "Hủy bỏ",
                      reverseButtons: false,
                    });
                    if (!result.isConfirmed) return;
                    setActionError(null);
                    try {
                      await disconnect();
                    } catch (error) {
                      setActionError(error instanceof Error ? error.message : "Không thể hủy kết nối máy quét");
                    }
                  }}
                  className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-red-200 bg-white px-6 py-3 text-base font-semibold text-red-800 shadow-2xs transition-colors hover:border-red-300 hover:bg-red-50"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                  </svg>
                  <span>Hủy kết nối</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {actionError ? (
          <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-semibold text-red-800">
            {actionError}
          </p>
        ) : null}
      </div>
    </section>
  );
}
