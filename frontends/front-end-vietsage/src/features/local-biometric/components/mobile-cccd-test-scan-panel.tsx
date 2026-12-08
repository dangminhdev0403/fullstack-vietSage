"use client";

import { useCallback, useMemo, useState } from "react";
import type { CccdCheckInCapture } from "./cccd-check-in-panel";
import { buildCccdPreviewModel } from "../utils/cccd-preview";
import {
  normalizeIncomingCapture,
  validateGuestForBca,
} from "../utils/bca-capture-validation";
import { CccdPreview } from "./cccd-preview";
import { MobileCccdScan } from "./mobile-cccd-scan";

function formatPreviewDate(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  return trimmed;
}

export function MobileCccdTestScanPanel({ hotelId }: { hotelId: string }) {
  const [capture, setCapture] = useState<CccdCheckInCapture | null>(null);

  const handleCapture = useCallback((nextCapture: CccdCheckInCapture | null) => {
    setCapture(nextCapture ? normalizeIncomingCapture(nextCapture) : null);
  }, []);

  const loadSamplePayload = () => {
    const samplePayload = {
      schemaVersion: 2 as const,
      transferId: "00000000-0000-4000-8000-000000000002",
      capturedAt: new Date().toISOString(),
      guest: {
        displayName: "TRẦN THỊ HƯƠNG",
        identityNumber: "034195009890",
        dateOfBirth: "1995-11-22",
        gender: "Nữ",
        nationality: "Việt Nam",
        race: "Kinh",
        residencePlace: "128 Lê Lợi, Phường Bến Thành, Quận 1, TP. Hồ Chí Minh",
        identityIssueDate: "2022-04-18",
        identityExpiryDate: "2035-11-22",
      },
      verification: {
        chipAuthenticated: false,
        sodVerified: false,
      },
    };
    setCapture({
      guestDisplayName: samplePayload.guest.displayName,
      guestIdentityNumber: samplePayload.guest.identityNumber,
      guestDateOfBirth: samplePayload.guest.dateOfBirth,
      guestGender: samplePayload.guest.gender,
      guestNationality: samplePayload.guest.nationality,
      guestResidencePlace: samplePayload.guest.residencePlace,
      payload: samplePayload,
    });
  };

  const bcaValidation = useMemo(() => {
    if (!capture) return null;
    return validateGuestForBca({
      fullName: capture.guestDisplayName,
      identityNumber: capture.guestIdentityNumber,
      dateOfBirth: capture.guestDateOfBirth,
      nationality: capture.guestNationality,
      gender: capture.guestGender,
      documentKind: capture.documentKind,
      requireAllForBca: true,
    });
  }, [capture]);

  return (
    <section className="flex h-full flex-col justify-between rounded-3xl border border-stone-200/90 bg-white p-6 sm:p-8 shadow-xs">
      <div className="flex flex-1 flex-col">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-100 pb-6">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#735c00]/10 text-[#735c00]">
              <svg
                className="h-7 w-7"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#00003c] text-balance">
                Kiểm tra quét từ ứng dụng điện thoại
              </h2>
              <p className="mt-1 text-sm sm:text-base text-stone-500 text-pretty">
                Kết quả chỉ hiển thị tạm thời, không tạo check-in.
              </p>
            </div>
          </div>
          <span className="shrink-0 inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-amber-800 whitespace-nowrap">
            Thử nghiệm
          </span>
        </div>

        {/* Content Body */}
        <div className="flex flex-1 flex-col justify-between space-y-6 py-6">
          <MobileCccdScan
            hotelId={hotelId}
            active
            targetContext="biometric-test"
            targetLabel="Kiểm tra quét từ ứng dụng điện thoại"
            showSetupLink={false}
            onCapture={handleCapture}
          />

          {capture ? (
            <div className="space-y-4 pt-2">
              {capture.payload ? (
                <div className="rounded-2xl border border-emerald-200 bg-[#f8faf8] p-4 shadow-2xs">
                  <CccdPreview model={buildCccdPreviewModel(capture.payload)} />
                </div>
              ) : (
                <article
                  aria-label="Thông tin giấy tờ đọc được từ ứng dụng điện thoại"
                  className="rounded-2xl border border-amber-200 bg-white p-5 shadow-2xs space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                    <h3 className="text-base font-bold text-stone-900 text-balance">
                      Dữ liệu giấy tờ vừa nhận
                    </h3>
                    <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 whitespace-nowrap">
                      Cần bổ sung trường thiếu
                    </span>
                  </div>

                  <dl className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-stone-500">Họ và tên</dt>
                      <dd
                        className={`mt-1 text-sm font-semibold ${
                          bcaValidation?.nameError ? "text-red-700" : "text-stone-950"
                        }`}
                      >
                        {capture.guestDisplayName || "Chưa đọc được"}
                      </dd>
                    </div>

                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-stone-500">Số CCCD / Hộ chiếu</dt>
                      <dd
                        className={`mt-1 text-sm font-semibold whitespace-nowrap ${
                          bcaValidation?.idError ? "text-red-700" : "text-stone-950"
                        }`}
                      >
                        {capture.guestIdentityNumber || "Chưa đọc được"}
                      </dd>
                    </div>

                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-stone-500">Ngày sinh</dt>
                      <dd
                        className={`mt-1 text-sm font-semibold whitespace-nowrap ${
                          bcaValidation?.dobError ? "text-red-700" : "text-stone-950"
                        }`}
                      >
                        {capture.guestDateOfBirth
                          ? formatPreviewDate(capture.guestDateOfBirth)
                          : "Chưa đọc được"}
                      </dd>
                    </div>

                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-stone-500">Giới tính</dt>
                      <dd className="mt-1 text-sm font-semibold text-stone-950">
                        {capture.guestGender || "Chưa có"}
                      </dd>
                    </div>

                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-stone-500">Quốc tịch</dt>
                      <dd className="mt-1 text-sm font-semibold text-stone-950">
                        {capture.guestNationality || "Chưa có"}
                      </dd>
                    </div>

                    {capture.guestResidencePlace ? (
                      <div className="min-w-0 sm:col-span-2">
                        <dt className="text-xs font-semibold text-stone-500">Địa chỉ</dt>
                        <dd className="mt-1 text-sm font-semibold text-stone-950 text-pretty">
                          {capture.guestResidencePlace}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </article>
              )}

              {bcaValidation?.hasErrors ? (
                <div
                  role="alert"
                  className="rounded-2xl border border-red-200 bg-red-50/80 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-red-900">
                      Các ô sẽ viền đỏ khi Check-in:
                    </span>
                    {bcaValidation.missingSummary.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center rounded-full border border-red-300 bg-white px-2.5 py-0.5 text-xs font-bold text-red-800 whitespace-nowrap"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                  <p className="text-xs text-red-800 text-pretty">
                    Khi mở Check-in thực tế, thông tin đã đọc vẫn được tự điền sẵn để lễ tân chỉ cần bổ sung phần còn thiếu.
                  </p>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => setCapture(null)}
                className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-stone-300 bg-white px-6 py-3 text-sm sm:text-base font-bold text-stone-700 shadow-2xs transition-colors hover:bg-stone-50 cursor-pointer whitespace-nowrap"
              >
                <svg
                  className="h-4 w-4 shrink-0 text-stone-500"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
                <span>Xóa kết quả quét thử</span>
              </button>
            </div>
          ) : (
            <div className="rounded-3xl border-2 border-dashed border-stone-200 bg-stone-50/50 p-6 sm:p-8 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-stone-200 bg-white text-[#000080] shadow-2xs">
                <svg
                  className="h-8 w-8"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.8}
                >
                  <rect x="5" y="2" width="14" height="20" rx="3" strokeWidth={2} />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 18h.01" />
                </svg>
              </div>
              <p className="mt-3 text-base font-bold text-stone-800 text-balance">
                Sẵn sàng nhận giấy tờ từ ứng dụng VietSage Mobile
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs sm:text-sm text-stone-500 text-pretty">
                Mở ứng dụng VietSage Mobile trên điện thoại và quét CCCD hoặc hộ chiếu để xem kết quả hiển thị ngay.
              </p>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={loadSamplePayload}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-stone-700 shadow-2xs hover:bg-stone-50 hover:text-[#000080] cursor-pointer whitespace-nowrap"
                >
                  <svg
                    className="h-4 w-4 shrink-0 text-stone-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                    />
                  </svg>
                  <span>Mô phỏng dữ liệu thẻ mẫu</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
