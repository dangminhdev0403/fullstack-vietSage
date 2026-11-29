"use client";

import { useState } from "react";
import { buildScannerLoopbackUrl } from "../utils/loopback-uri";

export type AccessibleHotelItem = {
  id: string;
  name: string;
  code?: string | null;
  address?: string | null;
};

export type ScannerConnectFormProps = {
  port: number;
  state: string;
  challenge: string;
  hotels: AccessibleHotelItem[];
  userName: string;
  userRole?: string;
};

export function ScannerConnectForm({
  port,
  state,
  challenge,
  hotels,
  userName,
  userRole,
}: ScannerConnectFormProps) {
  const [selectedHotelId, setSelectedHotelId] = useState<string>(
    hotels[0]?.id ?? "",
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null);
  const [isCompleted, setIsCompleted] = useState(false);

  const selectedHotel = hotels.find((h) => h.id === selectedHotelId) ?? hotels[0];

  const handleConfirm = async () => {
    if (!selectedHotelId) {
      setErrorMessage("Vui lòng chọn khách sạn để kết nối máy quét");
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/api/biometric-workstations/hotels/${encodeURIComponent(selectedHotelId)}/pairing`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ challenge }),
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(
          errorData?.error ?? "Không thể cấp quyền kết nối máy quét. Vui lòng thử lại sau.",
        );
      }

      const data = (await response.json()) as { code: string };
      const loopbackUri = buildScannerLoopbackUrl(port, data.code, state);

      setRedirectUrl(loopbackUri);
      setIsCompleted(true);

      // Perform loopback redirect to approved desktop scanner app
      window.location.href = loopbackUri;
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Đã xảy ra lỗi khi kết nối. Vui lòng thử lại.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isCompleted && redirectUrl) {
    return (
      <div className="flex flex-col items-center justify-center p-6 sm:p-8 text-center space-y-5">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
          <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>

        <div className="space-y-2">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 text-balance">
            Ủy quyền kết nối thành công!
          </h2>
          <p className="text-sm sm:text-base text-slate-600 max-w-md text-pretty">
            Đã cấp quyền kết nối máy quét CCCD cho khách sạn{" "}
            <span className="font-semibold text-slate-900">{selectedHotel?.name}</span>.
            Trình duyệt đang chuyển tiếp thông tin tới ứng dụng máy quét trên máy tính.
          </p>
        </div>

        <div className="pt-2">
          <a
            href={redirectUrl}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-6 py-2.5 text-sm sm:text-base font-semibold text-white shadow-sm transition hover:bg-blue-800"
          >
            Mở ứng dụng máy quét ngay
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
        </div>
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 text-balance">
            Xác nhận kết nối trạm máy quét CCCD
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 text-pretty">
            Ứng dụng máy quét trên máy tính này đang yêu cầu quyền kết nối với khách sạn của bạn.
          </p>
        </div>
      </div>

      {/* Operator Info */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Tài khoản ủy quyền
          </span>
          {userRole ? (
            <span className="inline-flex items-center rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-800 whitespace-nowrap">
              {userRole}
            </span>
          ) : null}
        </div>
        <p className="text-sm font-semibold text-slate-800">{userName}</p>
        <p className="text-xs text-slate-500 font-mono">
          Cổng kết nối nội bộ: 127.0.0.1:{port}
        </p>
      </div>

      {/* Hotel Selection */}
      <div className="space-y-2">
        <label htmlFor="scanner-hotel-select" className="block text-xs sm:text-sm font-semibold text-slate-700">
          Khách sạn áp dụng
        </label>
        {hotels.length > 1 ? (
          <select
            id="scanner-hotel-select"
            value={selectedHotelId}
            onChange={(e) => setSelectedHotelId(e.target.value)}
            disabled={isSubmitting}
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-900 shadow-xs focus:border-blue-600 focus:outline-hidden focus:ring-1 focus:ring-blue-600"
          >
            {hotels.map((hotel) => (
              <option key={hotel.id} value={hotel.id}>
                {hotel.name} {hotel.code ? `(${hotel.code})` : ""}
              </option>
            ))}
          </select>
        ) : selectedHotel ? (
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex items-center justify-between">
            <div>
              <p className="text-xs sm:text-sm font-bold text-slate-900">{selectedHotel.name}</p>
              {selectedHotel.code ? (
                <p className="text-xs text-slate-500">Mã: {selectedHotel.code}</p>
              ) : null}
            </div>
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
              Chỉ định
            </span>
          </div>
        ) : null}
      </div>

      {errorMessage ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs sm:text-sm text-rose-700">
          {errorMessage}
        </div>
      ) : null}

      <div className="pt-2 flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          disabled={isSubmitting || !selectedHotelId}
          onClick={handleConfirm}
          className="flex-1 inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:opacity-60"
        >
          {isSubmitting ? "Đang xử lý kết nối..." : "Xác nhận kết nối máy quét"}
        </button>
      </div>
    </div>
  );
}
