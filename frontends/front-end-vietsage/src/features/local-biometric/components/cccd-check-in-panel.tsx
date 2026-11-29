"use client";

import { useEffect, useRef, useState } from "react";
import { useWorkstationScan } from "../hooks/use-workstation-scan";
import { MobileCccdScan } from "./mobile-cccd-scan";
import { DeviceConnectionModal } from "./device-connection-modal";

export type CccdCheckInCapture = {
  guestDisplayName: string;
  guestIdentityNumber: string;
  guestDateOfBirth?: string;
  guestGender?: string;
  guestNationality?: string;
  guestResidencePlace?: string;
  documentKind?: "passport" | "visa";
  mrzValid?: boolean;
  payload?: import("../intake/intake-contract").IntakePayloadV2;
};

type Props = {
  hotelId: string;
  onCapture: (capture: CccdCheckInCapture | null) => void;
  active?: boolean;
  activeGuestLabel?: string;
  autoRequestScanKey?: string | number;
  mobileTargetContext?: string;
  mobileTargetLabel?: string;
  onOpenDeviceSetup?: () => void;
};

export function CccdCheckInPanel({
  hotelId,
  onCapture,
  active = true,
  activeGuestLabel,
  autoRequestScanKey,
  mobileTargetContext,
  mobileTargetLabel,
  onOpenDeviceSetup,
}: Props) {
  const { state, requestScan, cancelScan, workstationStatus } = useWorkstationScan(hotelId);
  const [now, setNow] = useState(() => Date.now());
  const [cancelling, setCancelling] = useState(false);
  const [internalModalOpen, setInternalModalOpen] = useState(false);
  const handleOpenSetup = onOpenDeviceSetup ?? (() => setInternalModalOpen(true));
  const emittedTransferId = useRef<string | null>(null);
  const prevScanKeyRef = useRef<string | number | undefined>(undefined);
  const autoRequestedForRef = useRef<string | number | undefined>(undefined);

  useEffect(() => {
    if (state.phase !== "requested") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state.phase]);

  useEffect(() => {
    if (state.phase !== "received") return;
    const payload = state.payload;
    if (emittedTransferId.current === payload.transferId) return;
    emittedTransferId.current = payload.transferId;
    onCapture({
      guestDisplayName: payload.guest.displayName,
      guestIdentityNumber: payload.guest.identityNumber,
      guestDateOfBirth: payload.guest.dateOfBirth,
      guestGender: payload.guest.gender,
      guestNationality: payload.guest.nationality,
      guestResidencePlace: payload.guest.residencePlace,
      payload,
    });
  }, [onCapture, state]);

  // Auto-cancel pending scan whenever the check-in panel is hidden/closed
  useEffect(() => {
    if (!active) {
      autoRequestedForRef.current = undefined;
      void cancelScan();
    }
  }, [active, cancelScan]);

  // Continuous auto-scan stream when active guest slot changes or scanner becomes ready
  useEffect(() => {
    if (!active || autoRequestScanKey === undefined) return;
    if (prevScanKeyRef.current !== autoRequestScanKey) {
      prevScanKeyRef.current = autoRequestScanKey;
      emittedTransferId.current = null;
      onCapture(null);
    }
    if (state.phase === "ready" && autoRequestedForRef.current !== autoRequestScanKey) {
      autoRequestedForRef.current = autoRequestScanKey;
      void requestScan();
    }
  }, [active, autoRequestScanKey, onCapture, requestScan, state.phase]);

  const timeLeft = state.phase === "requested" ? Math.max(0, Math.ceil((state.expiresAt - now) / 1000)) : 0;
  const online = (state.phase === "error" && workstationStatus?.online) ||
    ["ready", "requested", "receiving", "received", "expired"].includes(state.phase);
  const busy = state.phase === "requested" || state.phase === "receiving";
  const received = state.phase === "received";

  const guestSuffix = activeGuestLabel ? ` (${activeGuestLabel})` : "";

  let title = "Đang kiểm tra máy quét";
  let message = "Vui lòng chờ trong giây lát.";
  if (state.phase === "offline") { title = "Máy quét chưa kết nối"; message = "Thiết lập kết nối trạm đọc HN-212 ngay tại đây mà không cần rời màn hình check-in."; }
  if (state.phase === "ready") { title = `Máy quét sẵn sàng${guestSuffix}`; message = "Đặt thẻ CCCD lên máy đọc HN-212 để tự động quét."; }
  if (busy) { title = `Đang đọc chip CCCD${guestSuffix}`; message = `Giữ nguyên thẻ trên máy. Còn ${timeLeft} giây.`; }
  if (received) { title = `Đã đọc CCCD${guestSuffix}`; message = "Tự động nạp thông tin vị trí này. Đang chờ thẻ tiếp theo..."; }
  if (state.phase === "expired") { title = `Lượt quét đã hết hạn${guestSuffix}`; message = "Bấm 'Quét CCCD' để bắt đầu lượt quét mới."; }
  if (state.phase === "error") { title = "Chưa bắt đầu quét CCCD"; message = ""; }

  const error = state.phase === "error" ? state.message : null;

  const handleCancelScan = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await cancelScan();
    } finally {
      setCancelling(false);
    }
  };

  return (
    <section className={`rounded-2xl border p-4 md:p-5 ${received ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"}`} aria-live="polite">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-bold text-slate-950">{title}</p>
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${online ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>{online ? "Đã kết nối" : "Ngoại tuyến"}</span>
          </div>
          <p className="mt-1.5 text-sm leading-6 text-slate-700">{message}</p>
        </div>

        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          {!online ? (
            <button
              type="button"
              onClick={handleOpenSetup}
              className="min-h-[44px] rounded-xl border border-blue-600 bg-blue-50 px-4 py-2 text-sm font-bold text-blue-700 hover:bg-blue-100 transition shadow-2xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
              </svg>
              <span>Thiết lập thiết bị</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleOpenSetup}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition shadow-2xs inline-flex items-center justify-center gap-1 cursor-pointer"
              title="Quản lý kết nối trạm quét hoặc đổi thiết bị"
            >
              <svg className="h-3.5 w-3.5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <span>Cấu hình</span>
            </button>
          )}
          {busy ? (
            <button
              type="button"
              onClick={() => void handleCancelScan()}
              disabled={cancelling}
              className="min-h-[44px] rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-100 transition disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {cancelling ? "Đang hủy..." : "Hủy"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => { onCapture(null); autoRequestedForRef.current = undefined; void requestScan(); }}
            disabled={!online || busy || cancelling}
            className={`min-h-[44px] rounded-xl px-4 py-2 text-base font-bold transition disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer whitespace-nowrap ${received ? "border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100" : "bg-blue-700 text-white hover:bg-blue-800"}`}
          >
            {busy ? "Đang chờ CCCD..." : received ? "Quét lại slot này" : "Quét CCCD"}
          </button>
        </div>
      </div>

      {busy ? <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-blue-100"><div className="h-full w-2/3 animate-pulse rounded-full bg-blue-600" /></div> : null}
      {error ? <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p> : null}
      {state.phase === "expired" ? <p role="alert" className="mt-3 text-sm font-semibold text-amber-800">Lượt quét đã hết hạn. Hãy quét lại.</p> : null}
      {mobileTargetContext ? <MobileCccdScan hotelId={hotelId} onCapture={onCapture} targetContext={mobileTargetContext} targetLabel={mobileTargetLabel ?? activeGuestLabel ?? "Khách đang chọn"} /> : null}
      {internalModalOpen ? (
        <DeviceConnectionModal
          isOpen={internalModalOpen}
          onClose={() => setInternalModalOpen(false)}
          hotelId={hotelId}
          defaultTab="scanner"
        />
      ) : null}
    </section>
  );
}
