"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { CccdCheckInCapture } from "./cccd-check-in-panel";
import { useMobileIntake } from "../hooks/use-mobile-intake";

type Props = {
  hotelId: string;
  onCapture: (capture: CccdCheckInCapture | null) => void;
  targetContext: string;
  targetLabel: string;
  active?: boolean;
  showSetupLink?: boolean;
  onOpenSetup?: () => void;
};

export function MobileCccdScan(props: Props) {
  const isActive = props.active ?? true;
  const { connected, lastReceived } = useMobileIntake({
    hotelId: props.hotelId,
    active: isActive,
    targetContext: props.targetContext,
    targetLabel: props.targetLabel,
    onCaptures: (captures) => {
      if (captures[0]) {
        props.onCapture(captures[0]);
      }
    },
  });

  const pathname = usePathname();
  const setupHref = pathname?.startsWith("/owner/")
    ? `/owner/hotels/${props.hotelId}/biometric`
    : `/hotels/${props.hotelId}/biometric`;

  const statusText = !isActive
    ? "Tạm dừng nhận quét từ ứng dụng điện thoại"
    : connected
      ? "Sẵn sàng nhận quét từ ứng dụng điện thoại"
      : "Đang kết nối kênh nhận...";

  const lastReceivedNames = lastReceived?.guestNames.length
    ? lastReceived.guestNames.join(", ")
    : lastReceived
      ? `${lastReceived.count} khách`
      : "";

  const lastReceivedTime = lastReceived
    ? new Date(lastReceived.at).toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "";

  return (
    <section
      className="rounded-2xl border border-stone-200/90 bg-stone-50/70 px-4 py-3"
      aria-label="Ứng dụng VietSage Mobile"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {connected ? (
              <>
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-600" />
              </>
            ) : (
              <span
                className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                  isActive ? "bg-amber-400 animate-pulse" : "bg-stone-300"
                }`}
              />
            )}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-stone-900 text-balance">
                {statusText}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
                  connected
                    ? "border-emerald-200 bg-emerald-100/90 text-emerald-800"
                    : isActive
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-stone-200 bg-stone-100 text-stone-600"
                }`}
              >
                {connected ? "Đang lắng nghe" : isActive ? "Đang kết nối" : "Tạm dừng"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-stone-600 text-pretty">
              Ứng dụng VietSage Mobile tự động gửi thông tin giấy tờ vào mục đang mở.
            </p>
          </div>
        </div>

        {(props.onOpenSetup || props.showSetupLink) ? (
          <div className="flex shrink-0 items-center gap-2">
            {props.onOpenSetup ? (
              <button
                type="button"
                onClick={props.onOpenSetup}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-700 shadow-2xs transition hover:bg-stone-50 cursor-pointer whitespace-nowrap"
              >
                <span>Hướng dẫn</span>
              </button>
            ) : null}
            {props.showSetupLink ? (
              <Link
                href={setupHref}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-700 shadow-2xs transition hover:bg-stone-50 whitespace-nowrap"
              >
                <span>Mở hướng dẫn</span>
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      {lastReceived ? (
        <div
          role="status"
          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-900"
        >
          <span className="font-semibold text-pretty">
            Vừa nhận: <strong className="font-bold">{lastReceivedNames}</strong>
            {lastReceived.deviceName ? ` · ${lastReceived.deviceName}` : ""}
          </span>
          <span className="font-medium text-emerald-700 whitespace-nowrap">
            {lastReceivedTime}
          </span>
        </div>
      ) : null}
    </section>
  );
}
