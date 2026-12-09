"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function MobileCccdConnectionPanel({
  hotelId,
  inModal = false,
}: {
  hotelId: string;
  autoCreate?: boolean;
  inModal?: boolean;
}) {
  const pathname = usePathname();
  const roomsHref = pathname?.startsWith("/owner/")
    ? `/owner/hotels/${hotelId}/rooms`
    : `/hotels/${hotelId}/rooms`;

  return (
    <section
      className="flex h-full flex-col justify-between rounded-3xl border border-stone-200/90 bg-white p-6 sm:p-8 shadow-xs"
      aria-live="polite"
    >
      <div className="flex flex-1 flex-col">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-100 pb-6">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#000080]/10 text-[#000080]">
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
                  d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#00003c] text-balance">
                Ứng dụng điện thoại quét giấy tờ
              </h2>
              <p className="mt-1 text-sm sm:text-base text-stone-600 text-pretty">
                Đăng nhập một lần trên ứng dụng VietSage Mobile, không cần quét QR kết nối lại mỗi ca.
              </p>
            </div>
          </div>

          <span className="shrink-0 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-emerald-800 whitespace-nowrap">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Luôn sẵn sàng
          </span>
        </div>

        {/* 2-Step Hospitality Guide */}
        <div className="flex flex-1 flex-col justify-between gap-6 py-6">
          <ol className="space-y-4">
            <li className="flex items-start gap-4 rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 sm:p-5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#000080] text-sm font-black text-white">
                1
              </span>
              <div className="min-w-0 space-y-1">
                <h3 className="text-base font-bold text-stone-900 text-balance">
                  Đăng nhập ứng dụng VietSage Mobile
                </h3>
                <p className="text-sm sm:text-base text-stone-600 text-pretty">
                  Đăng nhập tài khoản lễ tân trên ứng dụng VietSage Mobile và chọn khách sạn đang trực.
                </p>
              </div>
            </li>

            <li className="flex items-start gap-4 rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 sm:p-5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#000080] text-sm font-black text-white">
                2
              </span>
              <div className="min-w-0 space-y-1">
                <h3 className="text-base font-bold text-stone-900 text-balance">
                  Quét giấy tờ và tự điền ngay vào Check-in
                </h3>
                <p className="text-sm sm:text-base text-stone-600 text-pretty">
                  Mở hộp Check-in phòng hoặc Check-in đoàn trên máy tính, sau đó quét CCCD/hộ chiếu trên điện thoại — thông tin tự điền ngay lập tức.
                </p>
              </div>
            </li>
          </ol>

          <div className="flex items-start gap-3 rounded-2xl border border-blue-200/80 bg-blue-50/60 p-4">
            <svg
              className="mt-0.5 h-5 w-5 shrink-0 text-[#000080]"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <p className="text-sm text-slate-700 text-pretty">
              Nếu giấy tờ đọc chưa đủ trường khai báo lưu trú, hệ thống vẫn tự điền phần đã nhận và viền đỏ các ô cần bổ sung.
            </p>
          </div>

          {!inModal ? (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={roomsHref}
                className="inline-flex min-h-12 items-center gap-2.5 rounded-xl bg-[#000080] px-6 py-3 text-sm sm:text-base font-semibold text-white shadow-2xs transition-colors hover:bg-[#000060] whitespace-nowrap"
              >
                <span>Đi tới Phòng & Check-in</span>
                <svg
                  className="h-4 w-4 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
