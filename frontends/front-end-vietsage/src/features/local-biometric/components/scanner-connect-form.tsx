"use client";

import { useEffect, useRef, useState } from "react";
import { SwalVietSage } from "@/libs/swal";
import { workstationRepository } from "../repositories/workstation-repository";
import { buildScannerLoopbackUrl } from "../utils/loopback-uri";
import {
  SCANNER_CONNECT_TIMEOUT_SECONDS,
  useScannerConnectGuardStore,
} from "../store/scanner-connect-guard-store";

export type WorkstationStatusInfo = {
  bound: boolean;
  online: boolean;
  linkedBy?: { email: string; roleName: string };
};

export type AccessibleHotelItem = {
  id: string;
  name: string;
  code?: string | null;
  address?: string | null;
  workstationStatus?: WorkstationStatusInfo;
};

export type ScannerConnectFormProps = {
  port: number;
  state: string;
  challenge: string;
  hotels: AccessibleHotelItem[];
};

const TIMEOUT_MS = SCANNER_CONNECT_TIMEOUT_SECONDS * 1_000;

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function ScannerConnectForm({
  port,
  state,
  challenge,
  hotels,
}: ScannerConnectFormProps) {
  const sessionKey = `${state}:${challenge}`;
  const registerSession = useScannerConnectGuardStore((s) => s.registerSession);
  const markConsumed = useScannerConnectGuardStore((s) => s.markConsumed);
  const storedSession = useScannerConnectGuardStore(
    (s) => s.sessions[sessionKey],
  );

  const [selectedHotelId, setSelectedHotelId] = useState<string>(
    hotels.length === 1 ? hotels[0].id : "",
  );
  const [hotelStatuses, setHotelStatuses] = useState<
    Record<string, WorkstationStatusInfo>
  >(() =>
    Object.fromEntries(
      hotels
        .filter((hotel) => hotel.workstationStatus)
        .map((hotel) => [hotel.id, hotel.workstationStatus!]),
    ),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null);
  const [isCompleted, setIsCompleted] = useState(false);
  const [isConsumedBeforeMount, setIsConsumedBeforeMount] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(
    SCANNER_CONNECT_TIMEOUT_SECONDS,
  );
  const submittingLockRef = useRef(false);

  const selectedHotel = hotels.find((hotel) => hotel.id === selectedHotelId);
  const selectedStatus = selectedHotelId ? hotelStatuses[selectedHotelId] : undefined;
  const isSelectedBound = Boolean(selectedStatus?.bound);

  useEffect(() => {
    const syncSession = () => {
      const record = registerSession(sessionKey);
      if (record.consumedAt) {
        setIsConsumedBeforeMount(true);
        window.history.replaceState(null, "", "/scanner/connect?status=done");
        return null;
      }
      const updateRemaining = () => {
        const elapsed = Date.now() - record.startedAt;
        const nextRemaining = Math.max(
          0,
          Math.ceil((TIMEOUT_MS - elapsed) / 1_000),
        );
        setRemainingSeconds(nextRemaining);
      };
      updateRemaining();
      return window.setInterval(updateRemaining, 1_000);
    };

    let timerId: number | null = null;
    if (useScannerConnectGuardStore.persist.hasHydrated()) {
      timerId = syncSession();
    } else {
      const unsubscribe =
        useScannerConnectGuardStore.persist.onFinishHydration(() => {
          timerId = syncSession();
        });
      return () => {
        unsubscribe();
        if (timerId !== null) window.clearInterval(timerId);
      };
    }

    return () => {
      if (timerId !== null) window.clearInterval(timerId);
    };
  }, [registerSession, sessionKey]);

  const isExpired = remainingSeconds <= 0;
  const isPreviouslyConsumed =
    !isCompleted && (isConsumedBeforeMount || Boolean(storedSession?.consumedAt));
  const isBusy = isSubmitting;

  const pairSelectedHotel = async (hotelId: string) => {
    const response = await fetch(
      `/api/biometric-workstations/hotels/${encodeURIComponent(hotelId)}/pairing`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challenge }),
      },
    );

    if (!response.ok) {
      const errorData = (await response.json().catch(() => null)) as {
        code?: string;
        error?: string;
      } | null;

      if (response.status === 409 && errorData?.code === "CHALLENGE_ALREADY_USED") {
        markConsumed(sessionKey, selectedHotel?.name);
        setIsConsumedBeforeMount(true);
        window.history.replaceState(null, "", "/scanner/connect?status=done");
        return;
      }

      if (response.status === 409) {
        setHotelStatuses((prev) => ({
          ...prev,
          [hotelId]: {
            bound: true,
            online: prev[hotelId]?.online ?? false,
            linkedBy: prev[hotelId]?.linkedBy,
          },
        }));
      }

      throw new Error(
        errorData?.error ?? "Không thể cấp quyền kết nối. Vui lòng thử lại sau.",
      );
    }

    const data = (await response.json()) as { code: string };
    const loopbackUri = buildScannerLoopbackUrl(port, data.code, state);

    markConsumed(sessionKey, selectedHotel?.name);
    setRedirectUrl(loopbackUri);
    setIsCompleted(true);
    window.history.replaceState(null, "", "/scanner/connect?status=done");

    // Perform loopback redirect to approved desktop scanner app
    window.location.href = loopbackUri;
  };

  const handleConfirm = async () => {
    if (submittingLockRef.current || isBusy || isExpired || isPreviouslyConsumed) {
      return;
    }
    if (!selectedHotelId) {
      setErrorMessage("Vui lòng chọn khách sạn để kết nối");
      return;
    }

    submittingLockRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await pairSelectedHotel(selectedHotelId);
    } catch (err) {
      submittingLockRef.current = false;
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Đã xảy ra lỗi khi kết nối. Vui lòng thử lại.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReplaceStation = async () => {
    if (submittingLockRef.current || isBusy || isExpired || isPreviouslyConsumed || !selectedHotelId) {
      return;
    }

    const confirm = await SwalVietSage.fire({
      title: "Thay thế bằng trạm mới?",
      text: selectedStatus?.online
        ? "Trạm cũ đang trực tuyến sẽ bị ngắt kết nối và máy này sẽ trở thành trạm lễ tân của khách sạn."
        : "Trạm cũ sẽ bị ngắt kết nối và máy này sẽ được ghép làm trạm lễ tân mới.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Thay trạm mới",
      cancelButtonText: "Hủy bỏ",
      reverseButtons: false,
    });
    if (!confirm.isConfirmed) return;

    submittingLockRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await workstationRepository.disconnect(selectedHotelId);
      setHotelStatuses((prev) => ({
        ...prev,
        [selectedHotelId]: { bound: false, online: false },
      }));
      await pairSelectedHotel(selectedHotelId);
    } catch (err) {
      submittingLockRef.current = false;
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Đã xảy ra lỗi khi thay thế trạm. Vui lòng thử lại.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isCompleted && redirectUrl) {
    return (
      <div className="flex flex-col items-center justify-center py-4 sm:py-6 text-center space-y-6">
        <div className="flex h-18 w-18 items-center justify-center rounded-2xl bg-primary-fixed text-primary ring-1 ring-primary/15">
          <svg
            className="h-9 w-9"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>

        <div className="space-y-3">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-on-surface text-balance">
            Đang chuyển về Trạm lễ tân
          </h1>
          <p className="text-base sm:text-lg leading-relaxed text-on-surface-variant max-w-md text-pretty">
            Kiểm tra kết quả ghép trạm trong ứng dụng VietSage Trạm lễ tân.
          </p>
        </div>

        <div className="pt-2 w-full sm:w-auto">
          <a
            href={redirectUrl}
            className="inline-flex min-h-[54px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-2xl bg-primary px-8 py-3.5 text-base sm:text-lg font-semibold text-on-primary shadow-[0_12px_28px_-10px_rgba(28,84,67,0.55)] transition-colors duration-200 hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary whitespace-nowrap motion-reduce:transition-none"
          >
            <span>Hoàn tất trong ứng dụng</span>
            <svg
              className="h-5 w-5 shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
              />
            </svg>
          </a>
        </div>
      </div>
    );
  }

  if (isPreviouslyConsumed) {
    return (
      <div className="flex flex-col items-center justify-center py-4 sm:py-6 text-center space-y-5">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-fixed text-primary ring-1 ring-primary/15">
          <svg
            className="h-8 w-8"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>

        <div className="space-y-2.5">
          <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-on-surface text-balance">
            Phiên ghép trạm đã được sử dụng
          </h1>
          <p className="text-base leading-relaxed text-on-surface-variant max-w-md text-pretty">
            Kiểm tra kết quả trong ứng dụng VietSage Trạm lễ tân.
          </p>
        </div>
      </div>
    );
  }

  if (isExpired) {
    return (
      <div className="flex flex-col items-center justify-center py-4 sm:py-6 text-center space-y-5">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-secondary-fixed/65 text-secondary ring-1 ring-secondary/15">
          <svg
            className="h-8 w-8"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.9}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z"
            />
          </svg>
        </div>

        <div className="space-y-2.5">
          <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-on-surface text-balance">
            Phiên ghép trạm đã hết hạn
          </h1>
          <p className="text-base leading-relaxed text-on-surface-variant max-w-md text-pretty">
            Trong VietSage Trạm lễ tân, chọn Ghép trạm với khách sạn để thử lại.
          </p>
        </div>
      </div>
    );
  }

  const isLowTime = remainingSeconds <= 30;

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex items-start gap-4 sm:gap-5">
        <div className="flex h-14 w-14 sm:h-15 sm:w-15 shrink-0 items-center justify-center rounded-2xl bg-primary-fixed text-primary ring-1 ring-primary/15">
          <svg
            className="h-7 w-7 sm:h-8 sm:w-8"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.8}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3.75 7.5V6a2.25 2.25 0 012.25-2.25h1.5m9 0h1.5A2.25 2.25 0 0120.25 6v1.5m0 9V18a2.25 2.25 0 01-2.25 2.25h-1.5m-9 0H6A2.25 2.25 0 013.75 18v-1.5M7.5 11.25h9m-7.5 3h6M8.25 8.25h3"
            />
          </svg>
        </div>
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight leading-snug text-on-surface text-balance">
            Ghép trạm với khách sạn
          </h1>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-outline-variant/55 bg-surface-container-low/65">
        <div className="flex items-start sm:items-center gap-4 p-5 sm:p-6">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-outline-variant/45 bg-surface-container-lowest text-primary">
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.9}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21"
              />
            </svg>
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <label
              htmlFor={hotels.length > 1 ? "scanner-hotel-select" : undefined}
              className="block text-sm font-medium text-on-surface-variant"
            >
              Khách sạn
            </label>

            {hotels.length > 1 ? (
              <div className="relative">
                <select
                  id="scanner-hotel-select"
                  value={selectedHotelId}
                  onChange={(e) => {
                    setSelectedHotelId(e.target.value);
                    setErrorMessage(null);
                  }}
                  disabled={isBusy}
                  className="min-h-[48px] w-full appearance-none rounded-xl border border-outline-variant/75 bg-surface-container-lowest py-2.5 pl-4 pr-11 text-base sm:text-lg font-semibold text-on-surface shadow-xs transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                >
                  <option value="" disabled>Chọn khách sạn</option>
                  {hotels.map((hotel) => (
                    <option key={hotel.id} value={hotel.id}>
                      {hotelStatuses[hotel.id]?.bound
                        ? `${hotel.name} (Đã có trạm)`
                        : hotel.name}
                    </option>
                  ))}
                </select>
                <svg
                  className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-on-surface-variant"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19.5 8.25l-7.5 7.5-7.5-7.5"
                  />
                </svg>
              </div>
            ) : selectedHotel ? (
              <p className="text-lg sm:text-xl font-bold leading-snug text-on-surface">
                {selectedHotel.name}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {isSelectedBound && selectedStatus ? (
        <div
          role="status"
          className="rounded-2xl border border-secondary/30 bg-secondary-fixed/40 px-4 py-4 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-base font-bold text-on-surface text-balance">
              Khách sạn đã có trạm lễ tân
            </p>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant/50 bg-surface-container-lowest px-3 py-1 text-sm font-semibold text-on-surface-variant whitespace-nowrap">
              <span
                className={`h-2 w-2 rounded-full ${
                  selectedStatus.online ? "bg-emerald-500" : "bg-amber-400"
                }`}
              />
              {selectedStatus.online ? "Đang trực tuyến" : "Ngoại tuyến"}
            </span>
          </div>
          <p className="text-sm sm:text-base leading-relaxed text-on-surface-variant text-pretty">
            Nếu hai bên chưa đồng bộ hoặc muốn đổi máy quầy, bạn có thể thay bằng máy này.
          </p>
          {selectedStatus.linkedBy ? (
            <p className="text-sm text-on-surface-variant text-pretty">
              Liên kết bởi:{" "}
              <span className="font-semibold text-on-surface">
                {selectedStatus.linkedBy.email}
              </span>
              {selectedStatus.linkedBy.roleName
                ? ` (${selectedStatus.linkedBy.roleName})`
                : ""}
            </p>
          ) : null}
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-error/25 bg-error-container/65 px-4 py-3.5 text-base font-medium text-on-error-container"
        >
          <svg
            className="mt-0.5 h-5 w-5 shrink-0 text-error"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
            />
          </svg>
          <span className="text-pretty">{errorMessage}</span>
        </div>
      ) : null}

      <div className="space-y-3 pt-1">
        {isSelectedBound ? (
          <button
            type="button"
            disabled={isBusy || !selectedHotelId}
            onClick={handleReplaceStation}
            className="inline-flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl bg-primary px-6 py-3.5 text-base sm:text-lg font-semibold text-on-primary shadow-[0_12px_28px_-10px_rgba(28,84,67,0.55)] transition-all duration-200 hover:bg-primary-container active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            {isSubmitting ? (
              <>
                <svg
                  className="h-5 w-5 animate-spin motion-reduce:animate-none"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="3.5"
                  />
                  <path
                    className="opacity-85"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8v3.5a4.5 4.5 0 00-4.5 4.5H4z"
                  />
                </svg>
                <span>Đang thay trạm mới…</span>
              </>
            ) : (
              <>
                <svg
                  className="h-5 w-5 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.1}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99"
                  />
                </svg>
                <span>Thay trạm mới</span>
              </>
            )}
          </button>
        ) : (
          <button
            type="button"
            disabled={isBusy || !selectedHotelId}
            onClick={handleConfirm}
            className="inline-flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl bg-primary px-6 py-3.5 text-base sm:text-lg font-semibold text-on-primary shadow-[0_12px_28px_-10px_rgba(28,84,67,0.55)] transition-all duration-200 hover:bg-primary-container active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            {isSubmitting ? (
              <>
                <svg
                  className="h-5 w-5 animate-spin motion-reduce:animate-none"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="3.5"
                  />
                  <path
                    className="opacity-85"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8v3.5a4.5 4.5 0 00-4.5 4.5H4z"
                  />
                </svg>
                <span>Đang ghép trạm…</span>
              </>
            ) : (
              <>
                <svg
                  className="h-5 w-5 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.1}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"
                  />
                </svg>
                <span>Ghép trạm</span>
              </>
            )}
          </button>
        )}

        <div className="flex items-center justify-center gap-2 text-sm text-on-surface-variant">
          <svg
            className={`h-4 w-4 shrink-0 ${isLowTime ? "text-secondary" : "text-on-surface-variant"}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 6v6l3.5 2m6.5-2a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span className={isLowTime ? "font-semibold text-secondary" : undefined}>
            Phiên ghép trạm còn {formatCountdown(remainingSeconds)}
          </span>
        </div>
      </div>
    </div>
  );
}
