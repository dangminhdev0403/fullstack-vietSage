"use client";

import { useEffect } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { useCameraLiveStream } from "../hooks/use-camera-live-stream";
import type { ConfiguredCamera } from "../types/camera-contract";

type CameraLivePlayerModalProps = {
  hotelId: string;
  camera: ConfiguredCamera | null;
  isOpen: boolean;
  onClose: () => void;
};

export function CameraLivePlayerModal({
  hotelId,
  camera,
  isOpen,
  onClose,
}: CameraLivePlayerModalProps) {
  const {
    state,
    errorMessage,
    isReceivingFrames,
    videoRef,
    start,
    stop,
    onVideoFrame,
  } = useCameraLiveStream({
    hotelId,
    camera,
    autoStart: isOpen,
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isOpen) {
        void stop();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, stop]);

  if (!isOpen || !camera) return null;

  const isConnecting =
    state === "starting" || state === "waiting_station" || state === "connecting";
  const isLive = state === "connected" && isReceivingFrames;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-live-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-[#003B2A]">
              <VsIcon name="videocam" className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="camera-live-title"
                  className="text-base font-bold text-slate-900 text-balance"
                >
                  {camera.name}
                </h2>
                {isLive ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 whitespace-nowrap">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>Trực tiếp</span>
                  </span>
                ) : isConnecting ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
                    <span className="h-2 w-2 rounded-full bg-amber-500 animate-ping" />
                    <span>Đang kết nối</span>
                  </span>
                ) : state === "failed" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-700 whitespace-nowrap">
                    <span>Lỗi kết nối</span>
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-slate-500 text-pretty">
                Mã camera: <span className="font-mono font-medium">{camera.code}</span>
                {camera.room?.roomNumber
                  ? ` • Phòng ${camera.room.roomNumber}`
                  : camera.zone
                    ? ` • ${camera.zone}`
                    : ""}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void stop();
              onClose();
            }}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition"
            aria-label="Đóng cửa sổ xem trực tiếp"
          >
            <VsIcon name="close" className="h-5 w-5" />
          </button>
        </div>

        {/* Video Canvas Container */}
        <div className="relative flex-1 p-5">
          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-950 shadow-inner flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onPlaying={onVideoFrame}
              className={`h-full w-full object-contain transition-opacity duration-300 ${
                isReceivingFrames ? "opacity-100" : "opacity-0"
              }`}
            />

            {/* Connecting State Overlay */}
            {isConnecting && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/80 p-6 text-center text-white">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                  <VsIcon name="refresh" className="h-6 w-6 animate-spin" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-balance">
                    {state === "starting"
                      ? "Đang chuẩn bị phiên WebRTC..."
                      : state === "waiting_station"
                        ? "Đang chờ Trạm lễ tân phản hồi tín hiệu..."
                        : "Đang kết nối trực tiếp P2P với máy trạm..."}
                  </p>
                  <p className="text-xs text-slate-400 text-pretty">
                    Video truyền thẳng giữa PC trạm và trình duyệt. Không đi qua máy chủ.
                  </p>
                </div>
              </div>
            )}

            {/* Failed State Overlay */}
            {state === "failed" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/90 p-6 text-center text-white">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
                  <VsIcon name="warning" className="h-6 w-6" />
                </div>
                <div className="max-w-md space-y-1">
                  <p className="text-sm font-bold text-rose-400 text-balance">
                    Không thể xem trực tiếp camera này
                  </p>
                  <p className="text-xs text-slate-300 text-pretty">
                    {errorMessage ??
                      "Đã xảy ra lỗi khi thiết lập kết nối WebRTC trực tiếp với Trạm lễ tân."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void start()}
                  className="mt-2 inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-800 transition cursor-pointer whitespace-nowrap"
                >
                  <VsIcon name="refresh" className="h-4 w-4" />
                  <span>Thử kết nối lại</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 rounded-b-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-200/80 px-2 py-0.5 text-xs font-medium text-slate-700 whitespace-nowrap">
              <VsIcon name="lock" className="h-3.5 w-3.5 text-slate-500" />
              <span>WebRTC P2P Direct</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100/70 px-2 py-0.5 text-xs font-medium text-emerald-800 whitespace-nowrap">
              <VsIcon name="check_circle" className="h-3.5 w-3.5 text-emerald-600" />
              <span>Zero VPS Video</span>
            </span>
            <span className="text-xs text-slate-500 hidden sm:inline">
              H.264 • Tối ưu độ trễ thấp
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              void stop();
              onClose();
            }}
            className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
