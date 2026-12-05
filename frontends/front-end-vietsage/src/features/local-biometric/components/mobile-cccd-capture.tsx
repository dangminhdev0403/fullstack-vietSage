"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import QrScanner from "qr-scanner";
import { parseCccdQr, VneidDynamicQrError } from "../utils/cccd-qr-parser";
import { safeRandomUuid } from "../utils/safe-uuid";
import type { PhoneCommand } from "../workstation/mobile-shift-security";
import type { ShiftResult } from "../repositories/mobile-shift-repository";

if (typeof window !== "undefined") {
  QrScanner.WORKER_PATH = "/qr-scanner-worker.min.js";
}

type Props = {
  requestId: string;
  expiresAt: number;
  send: (body: PhoneCommand) => Promise<ShiftResult>;
  sendDocument?: (requestId: string, transferId: string, file: File) => Promise<ShiftResult>;
};
type CaptureData = ReturnType<typeof parseCccdQr> & { nationality?: string };

export function MobileCccdCapture({ requestId, expiresAt, send }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const mounted = useRef(true);
  const sending = useRef(false);
  const transfer = useRef<string | null>(null);

  const [raw, setRaw] = useState("");
  const [data, setData] = useState<CaptureData | null>(null);
  const [status, setStatus] = useState<"idle" | "starting" | "scanning" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const [errorTitle, setErrorTitle] = useState("");
  const [hasFlash, setHasFlash] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [hardwareZoomMax, setHardwareZoomMax] = useState<number | null>(null);
  const zoomRef = useRef(1);
  const hardwareZoomRef = useRef<number | null>(null);


  const stopCamera = useCallback(() => {
    if (scannerRef.current) {
      try {
        scannerRef.current.destroy();
      } catch {}
      scannerRef.current = null;
    }
    setFlashOn(false);
    setZoom(1);
    zoomRef.current = 1;
    setHardwareZoomMax(null);
    hardwareZoomRef.current = null;
    const stream = videoRef.current?.srcObject;
    if (stream instanceof MediaStream) stream.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    mounted.current = true;
    const pause = () => {
      // Don't stop camera during "starting", because on mobile OS, the browser's permission prompt triggers visibilitychange/document.hidden!
      if (document.hidden && statusRef.current === "scanning") {
        stopCamera();
        setStatus("idle");
      }
    };
    document.addEventListener("visibilitychange", pause);
    const expiry = setTimeout(() => {
      stopCamera();
      setStatus("idle");
      setRaw("");
      setData(null);
      transfer.current = null;
      setError("Lượt nhận đã hết hạn. Chọn lượt mới trên máy lễ tân.");
    }, Math.max(0, expiresAt - Date.now()));

    return () => {
      mounted.current = false;
      stopCamera();
      clearTimeout(expiry);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [expiresAt, stopCamera]);

  const accept = (value: string) => {
    if (Date.now() >= expiresAt || sending.current || transfer.current) return false;
    try {
      const decoded = parseCccdQr(value);
      setData(decoded);
      setRaw(value);
      transfer.current = safeRandomUuid();
      setError("");
      setErrorTitle("");
      stopCamera();
      setStatus("idle");
      return true;
    } catch (err) {
      if (err instanceof VneidDynamicQrError) {
        setErrorTitle("Quét sai loại mã QR");
        setError(err.message);
      } else {
        const msg = err instanceof Error ? err.message : "QR không đúng cấu trúc CCCD";
        setErrorTitle("Không nhận diện được QR hợp lệ");
        setError(msg);
      }
      return false;
    }
  };

  const start = async () => {
    if (status === "starting" || status === "scanning" || sending.current || data || Date.now() >= expiresAt) return;
    stopCamera();
    setStatus("starting");
    setError("");

    // Allow DOM to unhide video container before starting camera/video playback
    await new Promise((resolve) => setTimeout(resolve, 50));

    const video = videoRef.current;
    if (!video) {
      setStatus("idle");
      return;
    }

    try {
      const scanner = new QrScanner(video, (result) => {
        if (result?.data) accept(result.data);
      }, {
        preferredCamera: "environment",
        highlightScanRegion: true,
        highlightCodeOutline: true,
        maxScansPerSecond: 12,
        returnDetailedScanResult: true,
        calculateScanRegion: (v) => {
          const vw = v.videoWidth || 640;
          const vh = v.videoHeight || 480;
          const minDim = Math.min(vw, vh);
          const digitalFactor = hardwareZoomRef.current ? 1 : zoomRef.current;
          const regionSize = Math.max(180, Math.round((minDim * 0.72) / digitalFactor));
          const x = Math.max(0, Math.round((vw - regionSize) / 2));
          const y = Math.max(0, Math.round((vh - regionSize) / 2));
          const targetSize = Math.min(960, Math.max(480, regionSize));
          return {
            x,
            y,
            width: regionSize,
            height: regionSize,
            downScaledWidth: targetSize,
            downScaledHeight: targetSize,
          };
        },
      });
      await scanner.start();
      if (!mounted.current) {
        scanner.destroy();
        return;
      }
      scannerRef.current = scanner;
      setStatus("scanning");

      // Optimize camera track: continuous autofocus + detect hardware zoom
      const activeStream = video.srcObject;
      const track = activeStream instanceof MediaStream ? activeStream.getVideoTracks()[0] : null;
      if (track && typeof track.getCapabilities === "function") {
        try {
          const caps = track.getCapabilities() as MediaTrackCapabilities & {
            focusMode?: string[];
            zoom?: { min?: number; max?: number; step?: number };
          };
          const advanced: Record<string, unknown>[] = [];
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
            advanced.push({ focusMode: "continuous" });
          }
          if (caps.zoom && typeof caps.zoom.max === "number" && caps.zoom.max > 1) {
            const maxZ = Math.min(4, caps.zoom.max);
            setHardwareZoomMax(maxZ);
            hardwareZoomRef.current = maxZ;
            const defaultZ = Math.min(maxZ, 1.5);
            setZoom(defaultZ);
            zoomRef.current = defaultZ;
            advanced.push({ zoom: defaultZ });
          }
          if (advanced.length > 0) {
            await track.applyConstraints({ advanced } as unknown as MediaTrackConstraints);
          }
        } catch {}
      }

      try {
        setHasFlash(await scanner.hasFlash());
      } catch {
        setHasFlash(false);
      }
    } catch (err) {
      stopCamera();
      setStatus("idle");
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg && msg !== "Camera not found."
        ? `Không mở được camera: ${msg}. Kiểm tra quyền truy cập camera.`
        : "Không mở được camera. Vui lòng kiểm tra quyền camera trong cài đặt trình duyệt và thử lại.");
    }
  };

  const toggleFlash = async () => {
    if (!scannerRef.current) return;
    try {
      await scannerRef.current.toggleFlash();
      setFlashOn(scannerRef.current.isFlashOn());
    } catch {}
  };

  const applyZoom = async (nextZoom: number) => {
    setZoom(nextZoom);
    zoomRef.current = nextZoom;
    if (!hardwareZoomRef.current) return;
    const stream = videoRef.current?.srcObject;
    const track = stream instanceof MediaStream ? stream.getVideoTracks()[0] : null;
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: Math.min(hardwareZoomRef.current, nextZoom) }],
      } as unknown as MediaTrackConstraints);
    } catch {}
  };

  const resetScan = () => {
    stopCamera();
    setData(null);
    setRaw("");
    transfer.current = null;
    setError("");
    setErrorTitle("");
    setStatus("idle");
  };

  const submit = async () => {
    if (!data || !transfer.current || sending.current || Date.now() >= expiresAt) return;
    sending.current = true;
    setStatus("sending");
    setError("");
    try {
      await send({ action: "submit", requestId, transferId: transfer.current, raw });
      if (mounted.current) {
        setRaw("");
        setData(null);
        setStatus("sent");
      }
    } catch (e) {
      if (mounted.current) {
        setStatus("idle");
        setError(e instanceof Error ? e.message : "Mất mạng. Thử gửi lại cùng lượt.");
      }
    } finally {
      sending.current = false;
    }
  };

  if (status === "sent") {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center shadow-xs">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <p className="text-xl font-bold text-emerald-950">Đã gửi thông tin cho lễ tân!</p>
        <p className="mt-1.5 text-base text-emerald-800">
          Lễ tân đang kiểm tra và điền vào phiếu nhận phòng.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!data && (
        <div className="space-y-3">
          <p className="text-center text-sm font-semibold text-stone-700">Hướng camera vào mã QR ở góc trên thẻ CCCD.</p>
          <button
            type="button"
            disabled={status !== "idle"}
            onClick={() => void start()}
            className="flex min-h-14 w-full items-center justify-center gap-3 rounded-2xl bg-[#000080] px-6 py-3.5 text-lg font-bold text-white shadow-md active:scale-[0.98] disabled:opacity-60"
          >
            {status === "starting" ? "Đang mở camera…" : "Mở camera quét QR"}
          </button>
        </div>
      )}

      {/* QR video viewfinder */}
      <div className={`relative overflow-hidden rounded-2xl bg-black shadow-inner ${status === "scanning" || status === "starting" ? "block" : "hidden"}`}>
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          style={!hardwareZoomMax && zoom > 1 ? { transform: `scale(${zoom})`, transformOrigin: "center center" } : undefined}
          className="aspect-[3/4] w-full object-cover transition-transform duration-150"
          aria-label="Camera quét QR căn cước"
        />

        {status === "scanning" && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-between p-6">
            <div className="rounded-full bg-black/60 px-5 py-2 text-center text-sm font-semibold text-white backdrop-blur-md">
              Đặt mã QR vào giữa khung
            </div>

            <div className="relative aspect-square w-4/5 max-w-[300px]">
              <div className="absolute top-0 left-0 h-9 w-9 rounded-tl-xl border-t-4 border-l-4 border-[#fed65b]" />
              <div className="absolute top-0 right-0 h-9 w-9 rounded-tr-xl border-t-4 border-r-4 border-[#fed65b]" />
              <div className="absolute bottom-0 left-0 h-9 w-9 rounded-bl-xl border-b-4 border-l-4 border-[#fed65b]" />
              <div className="absolute bottom-0 right-0 h-9 w-9 rounded-br-xl border-b-4 border-r-4 border-[#fed65b]" />

              <div className="absolute inset-x-2 top-1/2 h-0.5 -translate-y-1/2 bg-gradient-to-r from-transparent via-[#fed65b] to-transparent shadow-[0_0_10px_#fed65b] opacity-80" />
            </div>

            <p className="rounded-full bg-black/55 px-4 py-1.5 text-center text-xs font-medium text-white/95 backdrop-blur-sm">
              Giữ cách 15–20 cm, bật 2x nếu mã QR nhỏ
            </p>
          </div>
        )}

        {status === "scanning" && (
          <div className="absolute bottom-3 inset-x-3 flex flex-col gap-2">
            {/* Zoom presets for small QR codes */}
            <div className="flex items-center justify-center gap-1.5">
              {(hardwareZoomMax ? [1, 1.5, 2, 3].filter((z) => z <= hardwareZoomMax + 0.05) : [1, 1.5, 2]).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => void applyZoom(level)}
                  className={`min-h-9 rounded-lg px-3 py-1 text-xs font-bold whitespace-nowrap transition-all backdrop-blur-md ${
                    Math.abs(zoom - level) < 0.15
                      ? "bg-[#fed65b] text-stone-900 shadow-md"
                      : "bg-black/60 text-white hover:bg-black/80"
                  }`}
                >
                  {level}x
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              {hasFlash && (
                <button
                  type="button"
                  onClick={() => void toggleFlash()}
                  className={`flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold whitespace-nowrap transition-all backdrop-blur-md ${
                    flashOn
                      ? "bg-[#fed65b] text-stone-900 shadow-lg"
                      : "bg-black/60 text-white hover:bg-black/80"
                  }`}
                >
                  <span>⚡</span>
                  <span>{flashOn ? "Tắt Flash" : "Bật Flash"}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setStatus("idle");
                }}
                className="ml-auto flex min-h-11 items-center gap-1.5 rounded-xl bg-black/60 px-4 py-2 text-sm font-bold whitespace-nowrap text-white backdrop-blur-md hover:bg-black/80"
              >
                <span>✕</span>
                <span>Dừng camera</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 3. Simplified & Clear Guest Identity Card */}
      {data && (
        <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white p-5 shadow-md space-y-4">
          <div className="border-b border-stone-100 pb-2.5">
            <span className="text-xs font-bold uppercase tracking-widest text-[#735c00]">
              THÔNG TIN CĂN CƯỚC
            </span>
          </div>

          {/* Guest Identity Information - Large & Clear */}
          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium text-stone-500">Họ và tên khách</p>
              <p className="text-2xl font-black tracking-tight text-[#00003c]">
                {data.displayName}
              </p>
            </div>

            <div>
              <p className="text-sm font-medium text-stone-500">Số CCCD / Hộ chiếu</p>
              <p className="font-mono text-lg font-black tracking-wider text-emerald-950 bg-emerald-50 px-3.5 py-1 rounded-xl inline-block border border-emerald-200 mt-0.5">
                {data.identityNumber}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1 border-t border-stone-100">
              <div>
                <p className="text-sm font-medium text-stone-500">Ngày sinh</p>
                <p className="text-base font-bold text-stone-800">{data.dateOfBirth}</p>
              </div>
              <div>
                <p className="text-sm font-medium text-stone-500">Giới tính</p>
                <p className="text-base font-bold text-stone-800">{data.gender || "—"}</p>
              </div>
            </div>

            {data.nationality ? (
              <div className="pt-1 border-t border-stone-100">
                <p className="text-sm font-medium text-stone-500">Quốc tịch</p>
                <p className="text-base font-bold text-stone-800">{data.nationality}</p>
              </div>
            ) : null}

            <div className="pt-1 border-t border-stone-100">
              <p className="text-sm font-medium text-stone-500">Quê quán / Nơi thường trú</p>
              <p className="text-sm leading-relaxed font-semibold text-stone-800">
                {data.residencePlace}
              </p>
            </div>
          </div>

          {/* Card Action Buttons */}
          <div className="pt-2 space-y-2.5">
            <button
              type="button"
              disabled={status === "sending"}
              onClick={() => void submit()}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#166534] px-6 py-3.5 text-lg font-bold text-white shadow-md transition-all hover:bg-[#14532d] active:scale-[0.98] disabled:opacity-50"
            >
              {status === "sending" ? (
                <>
                  <svg className="h-6 w-6 animate-spin text-white/80" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>
                  <span>Đang gửi cho lễ tân…</span>
                </>
              ) : (
                <>
                  <svg className="h-6 w-6 text-[#fed65b]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span>Xác nhận gửi cho lễ tân</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={status === "sending"}
              onClick={resetScan}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-base font-semibold text-stone-700 transition-colors hover:bg-stone-50 active:bg-stone-100"
            >
              <svg className="h-5 w-5 text-stone-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              <span>Quét lại thẻ khác</span>
            </button>
          </div>
        </section>
      )}



      {/* 5. Error Feedback Banner */}
      {error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 shadow-xs">
          <svg className="h-5 w-5 shrink-0 text-red-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <div className="flex-1 space-y-1">
            {errorTitle && (
              <p className="font-bold text-red-950 text-balance">{errorTitle}</p>
            )}
            <p className="text-sm leading-relaxed text-red-800 text-pretty">{error}</p>
          </div>
        </div>
      )}
    </div>
  );
}

