"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { HttpError } from "@/core/http/http-error";
import { showConfirmDialog } from "@/libs/swal";
import {
  getCameraDestination,
  getChangedCameraAssignments,
  getSyncedCameras,
  type CameraDestination,
} from "../camera-mapping";
import { getCameraPeriodWindow, normalizeCameraTimeZone, type CameraPeriod } from "../camera-period";
import { useCameraIntegration } from "../hooks/use-camera-integration";
import { CameraLivePlayerModal } from "./camera-live-player-modal";
import { CameraEventDetailModal } from "./camera-event-detail-modal";
import { CameraTelegramModal } from "./camera-telegram-modal";
import type {
  CameraConnectionStatus,
  CameraEventRow,
  CameraOccupancyStatus,
  CameraStats,
  ConfiguredCamera,
} from "../types/camera-contract";

const LIVE_CAMERA_ENABLED = process.env.NODE_ENV !== "production";
const EMPTY_EVENTS: CameraEventRow[] = [];
const CAMERA_MAPPING_COLUMNS = LIVE_CAMERA_ENABLED
  ? "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_5rem]"
  : "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem]";

const PERIOD_OPTIONS: readonly { value: CameraPeriod; label: string; suffix: string }[] = [
  { value: "today", label: "Hôm nay", suffix: "hôm nay" },
  { value: "yesterday", label: "Hôm qua", suffix: "hôm qua" },
  { value: "week", label: "7 ngày qua", suffix: "7 ngày qua" },
];

const EMPTY_STATS: CameraStats = {
  inTotal: 0,
  outTotal: 0,
  appearanceTotal: 0,
  checkedInCount: 0,
  notCheckedInCount: 0,
  areaCount: 0,
  totalEvents: 0,
  camerasCount: 0,
  onlineCamerasCount: 0,
  workstationBound: false,
  workstationOnline: false,
  lastUpdatedAt: null,
};

function formatDateTime(value: string | null, timeZone: string): string {
  if (!value) return "Chưa có dữ liệu";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Chưa có dữ liệu";
  return parsed.toLocaleString("vi-VN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "2-digit",
    month: "2-digit",
    hour12: false,
  });
}

function formatEventTime(value: string, showDate: boolean, timeZone: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  if (showDate) {
    return parsed.toLocaleString("vi-VN", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      day: "2-digit",
      month: "2-digit",
      hour12: false,
    });
  }
  return parsed.toLocaleTimeString("vi-VN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function getErrorStatus(error: unknown): number | null {
  if (error instanceof HttpError) return error.status;
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === "number" ? status : null;
  }
  return null;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

const cameraStatusLabels = {
  RUNNING: { label: "Hoạt động", color: "text-emerald-800" },
  CONNECTING: { label: "Đang kết nối", color: "text-sky-800" },
  STOPPED: { label: "Đã dừng", color: "text-slate-600" },
  ERROR: { label: "Lỗi camera · Kiểm tra app", color: "text-rose-800" },
  OFFLINE: { label: "Trạm ngoại tuyến · Kiểm tra app", color: "text-amber-800" },
} satisfies Record<Exclude<CameraConnectionStatus, null>, { label: string; color: string }>;

export function CameraIntegrationTab({
  hotelId,
  canManage,
  timezone,
}: {
  hotelId: string;
  canManage: boolean;
  timezone?: string | null;
}) {
  const [period, setPeriod] = useState<CameraPeriod>("today");
  const [dayReference, setDayReference] = useState(Date.now);
  const [filterOccupancy, setFilterOccupancy] = useState<
    "ALL" | CameraOccupancyStatus
  >("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [journalSearch, setJournalSearch] = useState("");
  const [eventPage, setEventPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setJournalSearch(searchQuery.trim());
      setEventPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  function selectOccupancy(value: "ALL" | CameraOccupancyStatus) {
    setFilterOccupancy(value);
    setEventPage(1);
  }
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showTelegramModal, setShowTelegramModal] = useState(false);

  const [modalSearchQuery, setModalSearchQuery] = useState("");
  const [pendingEdits, setPendingEdits] = useState<Record<string, CameraDestination>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [selectedLiveCamera, setSelectedLiveCamera] = useState<ConfiguredCamera | null>(null);
  const [selectedDetailEvent, setSelectedDetailEvent] = useState<CameraEventRow | null>(null);
  const configTitleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!showConfigModal || !canManage) return;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, [showConfigModal, canManage]);

  const closeMapping = () => {
    dialogRef.current?.close();
    setShowConfigModal(false);
  };

  const timeZone = useMemo(() => normalizeCameraTimeZone(timezone), [timezone]);
  const { query: queryRange, nextDayStart } = useMemo(
    () => getCameraPeriodWindow(period, timeZone, dayReference),
    [period, timeZone, dayReference],
  );
  useEffect(() => {
    const timer = setTimeout(
      () => { setDayReference(Date.now()); setEventPage(1); },
      Math.max(0, nextDayStart - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [nextDayStart]);
  const activePeriodMeta =
    PERIOD_OPTIONS.find((item) => item.value === period) ?? PERIOD_OPTIONS[0];

  const {
    summary,
    cameras,
    rooms,
    isLoading,
    isUpdatingJournal,
    isFetching,
    isError,
    error,
    refresh,
    isLoadingCameras,
    cameraLoadError,
    roomLoadError,
    refreshMapping,
    assignRooms,
    isAssigning,
    disconnectStation,
  } = useCameraIntegration(hotelId, {
    query: {
      ...queryRange,
      page: eventPage,
      limit: 20,
      q: journalSearch,
      eventOccupancy: filterOccupancy === "ALL" ? undefined : filterOccupancy,
    },
    loadRooms: showConfigModal && canManage,
    pollCameras: showConfigModal && canManage,
  });

  const stats = summary?.stats ?? EMPTY_STATS;
  const events = summary?.events ?? EMPTY_EVENTS;
  const pageCount = Math.max(1, Math.ceil((summary?.total ?? 0) / (summary?.limit ?? 20)));
  useEffect(() => {
    if (summary && !isUpdatingJournal && eventPage > pageCount) {
      queueMicrotask(() => setEventPage(pageCount));
    }
  }, [eventPage, isUpdatingJournal, pageCount, summary]);

  const connectionStatus = useMemo(() => {
    if (isError) {
      return {
        label: "Chưa cập nhật được trạng thái trạm",
        color: "bg-slate-100 text-slate-700 border-slate-200",
        dotColor: "bg-slate-400",
      };
    }
    if (!stats.workstationBound) {
      return {
        label: "Chưa kết nối trạm lễ tân",
        color: "bg-slate-100 text-slate-700 border-slate-200",
        dotColor: "bg-slate-400",
      };
    }
    if (!stats.workstationOnline) {
      return {
        label: "Trạm ngoại tuyến · Kiểm tra app",
        color: "bg-amber-50 text-amber-800 border-amber-200",
        dotColor: "bg-amber-500",
      };
    }
    if (stats.camerasCount === 0) {
      return {
        label: "Chưa đồng bộ camera",
        color: "bg-blue-50 text-blue-800 border-blue-200",
        dotColor: "bg-blue-500",
      };
    }
    if (stats.onlineCamerasCount === 0) {
      return {
        label: `0/${stats.camerasCount} camera hoạt động`,
        color: "bg-amber-50 text-amber-800 border-amber-200",
        dotColor: "bg-amber-500",
      };
    }
    return {
      label: `${stats.onlineCamerasCount}/${stats.camerasCount} camera hoạt động`,
      color: "bg-emerald-50 text-emerald-800 border-emerald-200",
      dotColor: "bg-emerald-500",
    };
  }, [isError, stats]);

  const errorStatus = isError ? getErrorStatus(error) : null;

  const activeCameras = useMemo(() => getSyncedCameras(cameras), [cameras]);
  const sortedRooms = useMemo(() => (
    [...rooms].sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, "vi", { numeric: true }))
  ), [rooms]);
  const roomNumbers = useMemo(() => new Map(rooms.map((room) => [room.id, room.roomNumber])), [rooms]);
  const normalizedModalSearch = activeCameras.length > 5 ? modalSearchQuery.trim().toLocaleLowerCase("vi") : "";
  const displayedCameras = activeCameras.filter((camera) => {
    const destination = pendingEdits[camera.id] ?? getCameraDestination(camera);
    const roomLabel = destination.startsWith("ROOM:")
      ? roomNumbers.get(destination.slice(5)) ?? camera.room?.roomNumber
      : destination === "AREA" ? "Khu vực chung" : "";
    return !normalizedModalSearch || [camera.name, roomLabel].some((label) =>
      label?.toLocaleLowerCase("vi").includes(normalizedModalSearch),
    );
  });
  const changedRows = getChangedCameraAssignments(activeCameras, pendingEdits);

  const handleSaveAssignments = async () => {
    if (changedRows.length === 0) return;
    setSaveError(null);
    setSaved(false);
    try {
      await assignRooms({ assignments: changedRows });
      setPendingEdits({});
      setSaved(true);
    } catch (saveErr) {
      setSaveError(getErrorMessage(saveErr, "Không thể lưu gán phòng."));
    }
  };

  if (isLoading) {
    return (
      <div
        role="status"
        className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-medium text-slate-600 shadow-xs"
      >
        Đang tải dữ liệu lượt ra vào từ camera...
      </div>
    );
  }

  if (isError && (!summary || errorStatus === 403 || errorStatus === 401)) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 text-amber-950 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-amber-950 text-balance">
              {errorStatus === 401
                ? "Phiên đăng nhập đã hết hạn"
                : errorStatus === 403
                  ? "Bạn không có quyền xem dữ liệu Camera"
                : "Không thể tải dữ liệu Camera"}
            </h3>
            <p className="text-sm text-amber-900 text-pretty">
              {getErrorMessage(
                error,
                "Vui lòng kiểm tra kết nối máy chủ hoặc quyền kích hoạt tính năng của khách sạn.",
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#123d2a] px-4 py-2 text-sm font-bold text-white shadow-xs hover:bg-[#0e3021] cursor-pointer whitespace-nowrap"
          >
            Thử tải lại
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5 text-slate-800">
      {/* Period Selector & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/90 p-1"
          role="group"
          aria-label="Khoảng thời gian thống kê lượt ra vào"
        >
          {PERIOD_OPTIONS.map((option) => {
            const active = period === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => { setPeriod(option.value); setEventPage(1); }}
                className={`inline-flex min-h-9 items-center justify-center rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-white text-[#003B2A] shadow-2xs border border-slate-200/80"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isFetching}
            onClick={() => void refresh()}
            className="inline-flex min-h-9 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 hover:border-slate-300 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <VsIcon
              name="refresh"
              className={`h-4 w-4 text-slate-600 ${isFetching ? "animate-spin" : ""}`}
            />
            <span>{isFetching ? "Đang tải..." : "Làm mới"}</span>
          </button>
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setShowTelegramModal(true)}
                className="inline-flex min-h-9 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 hover:border-slate-300 cursor-pointer whitespace-nowrap"
              >
                <VsIcon name="notifications" className="h-4 w-4 text-slate-600" />
                <span>Telegram ảnh</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSaveError(null);
                  setSaved(false);
                  setShowConfigModal(true);
                }}
                className="inline-flex min-h-9 items-center justify-center gap-2 rounded-xl border border-emerald-800/20 bg-emerald-50/90 px-3.5 text-sm font-bold text-[#003B2A] shadow-2xs transition hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
              >
                <VsIcon name="settings" className="h-4 w-4" />
                <span>Gán phòng</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Overview Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Tổng lượt */}
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
          <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
            Tổng lượt vào/ra
          </span>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-2xl font-bold tabular-nums leading-none text-slate-900">
              {stats.totalEvents}
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700 whitespace-nowrap">
                1 lần/ngày
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: Lượt phòng chưa check-in */}
        <div className="rounded-xl border border-rose-200 bg-rose-50/40 px-4 py-3 shadow-2xs">
          <span className="block text-xs font-semibold uppercase tracking-wider text-rose-700">
            Phòng chưa check-in
          </span>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tabular-nums leading-none text-rose-900">
              {stats.notCheckedInCount}
            </span>
            <span className="text-xs font-medium text-rose-700">lượt</span>
          </div>
        </div>

        {/* Card 3: Lượt phòng có khách */}
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
          <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
            Phòng có khách
          </span>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tabular-nums leading-none text-slate-900">
              {stats.checkedInCount}
            </span>
            <span className="text-xs font-medium text-slate-600">lượt</span>
          </div>
        </div>

        {/* Card 4: Trạng thái trạm */}
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Kết nối
            </span>
            {stats.lastUpdatedAt ? (
              <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                {formatDateTime(stats.lastUpdatedAt, timeZone)}
              </span>
            ) : null}
          </div>
          <div className="mt-1.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold whitespace-nowrap ${connectionStatus.color}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${connectionStatus.dotColor}`}
              />
              <span>{connectionStatus.label}</span>
            </span>
          </div>
          {canManage && summary && !isError && !isUpdatingJournal ? (
            stats.workstationBound ? (
              <button
                type="button"
                disabled={disconnectStation.isPending}
                onClick={async () => {
                  const result = await showConfirmDialog({
                    title: "Ngắt kết nối trạm?",
                    text: "Trạm sẽ ngừng gửi lượt Camera và nhận yêu cầu quét CCCD cho khách sạn này.",
                    icon: "warning",
                    confirmText: "Ngắt kết nối",
                  });
                  if (result.isConfirmed) disconnectStation.mutate();
                }}
                className="mt-2 min-h-11 rounded-lg border border-rose-200 px-3 text-base font-semibold text-rose-800 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700 disabled:opacity-50"
              >
                {disconnectStation.isPending ? "Đang ngắt kết nối…" : "Ngắt kết nối trạm"}
              </button>
            ) : (
              <p className="mt-2 text-sm text-slate-700">
                Trong VietSage Trạm lễ tân, chọn Ghép trạm với khách sạn.
              </p>
            )
          ) : null}
          {disconnectStation.error ? (
            <p role="alert" className="mt-2 text-base text-rose-800">
              {disconnectStation.error.message}
            </p>
          ) : null}
        </div>
      </div>

      {/* Active Workstation Cameras Strip / Cards */}
      {activeCameras.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 text-balance">
                Camera trạm lễ tân ({activeCameras.length})
              </h3>
              <p className="text-xs text-slate-500 text-pretty">
                Xem video trực tiếp thời gian thực P2P giữa trạm và trình duyệt
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span>WebRTC Direct</span>
            </span>
          </div>

          <div className="mt-3 flex flex-wrap gap-2.5">
            {activeCameras.map((cam) => {
              const dest = getCameraDestination(cam);
              const destLabel = dest.startsWith("ROOM:")
                ? `Phòng ${roomNumbers.get(dest.slice(5)) ?? cam.room?.roomNumber ?? ""}`
                : dest === "AREA"
                  ? "Khu vực chung"
                  : "Chưa gán";
              const isOnline = !cameraLoadError && cam.connectionStatus === "RUNNING";

              return (
                <div
                  key={cam.id}
                  className="inline-flex w-full sm:w-auto max-w-full items-center justify-between gap-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3 py-2 hover:border-slate-300 transition"
                >
                  <div className="min-w-0 max-w-[200px]">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-bold text-slate-900">
                        {cam.name}
                      </span>
                      {isOnline ? (
                        <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" title="Trực tuyến" />
                      ) : (
                        <span
                          className="h-2 w-2 rounded-full bg-slate-300 shrink-0"
                          title={cameraLoadError ? "Chưa cập nhật trạng thái" : "Ngoại tuyến"}
                        />
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                      <span className="truncate text-slate-700 font-medium">{destLabel}</span>
                    </div>
                  </div>

                  {LIVE_CAMERA_ENABLED && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => setSelectedLiveCamera(cam)}
                      className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-xl bg-[#003B2A] px-3.5 py-1.5 text-sm font-semibold text-white shadow-2xs hover:bg-[#002b1f] transition cursor-pointer whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Xem Trực Tiếp
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter and Event Log Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 text-balance">
              Nhật ký lượt vào/ra {activePeriodMeta.suffix}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={filterOccupancy === "ALL"}
              onClick={() => selectOccupancy("ALL")}
              className={`min-h-9 rounded-xl px-3.5 py-1.5 text-sm font-semibold transition cursor-pointer whitespace-nowrap ${
                filterOccupancy === "ALL"
                  ? "bg-[#123d2a] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Tất cả ({stats.totalEvents})
            </button>
            <button
              type="button"
              aria-pressed={filterOccupancy === "NOT_CHECKED_IN"}
              onClick={() => selectOccupancy("NOT_CHECKED_IN")}
              className={`min-h-9 rounded-xl px-3.5 py-1.5 text-sm font-semibold transition cursor-pointer whitespace-nowrap ${
                filterOccupancy === "NOT_CHECKED_IN"
                  ? "bg-rose-700 text-white"
                  : "bg-rose-50 text-rose-800 hover:bg-rose-100"
              }`}
            >
              Phòng chưa check-in ({stats.notCheckedInCount})
            </button>
            <button
              type="button"
              aria-pressed={filterOccupancy === "CHECKED_IN"}
              onClick={() => selectOccupancy("CHECKED_IN")}
              className={`min-h-9 rounded-xl px-3.5 py-1.5 text-sm font-semibold transition cursor-pointer whitespace-nowrap ${
                filterOccupancy === "CHECKED_IN"
                  ? "bg-[#123d2a] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Phòng có khách ({stats.checkedInCount})
            </button>
            <button
              type="button"
              aria-pressed={filterOccupancy === "AREA"}
              onClick={() => selectOccupancy("AREA")}
              className={`min-h-9 rounded-xl px-3.5 py-1.5 text-sm font-semibold transition cursor-pointer whitespace-nowrap ${
                filterOccupancy === "AREA"
                  ? "bg-[#123d2a] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Khu vực chung ({stats.areaCount})
            </button>

            <div className="relative min-w-[200px] sm:w-64">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                <VsIcon name="search" className="h-4 w-4" />
              </div>
              <input
                type="search"
                maxLength={120}
                aria-label="Tìm phòng, khách hoặc camera"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Tìm phòng, khách, camera…"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-300 focus:bg-white focus:border-[#003B2A] focus:outline-none focus:ring-1 focus:ring-[#003B2A]"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 hover:text-slate-600 focus:outline-none"
                  aria-label="Xóa tìm kiếm lượt ra vào"
                >
                  <VsIcon name="close" className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            {searchQuery || filterOccupancy !== "ALL" ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  selectOccupancy("ALL");
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/80 px-3 text-sm font-semibold text-rose-700 shadow-2xs hover:bg-rose-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                <VsIcon name="filter_alt_off" className="h-4 w-4" />
                <span>Xóa bộ lọc</span>
              </button>
            ) : null}
          </div>
        </div>

        <table className="w-full table-fixed text-left text-sm" aria-busy={isUpdatingJournal}>
          <thead className="border-b border-slate-200 bg-slate-50 text-sm font-semibold text-slate-700">
            <tr>
              <th scope="col" className="w-[26%] px-2 py-3 sm:w-[21%] sm:px-5">Thời gian</th>
              <th scope="col" className="w-[32%] px-2 py-3 sm:w-[39%] sm:px-5">Vị trí</th>
              <th scope="col" className="w-[17%] px-2 py-3 sm:px-5">Lượt</th>
              <th scope="col" className="px-2 py-3 sm:px-5">Đối soát</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isUpdatingJournal || events.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-9 text-center text-sm text-slate-600" role="status">
                  {isUpdatingJournal
                    ? "Đang tải sự kiện…"
                    : journalSearch || filterOccupancy !== "ALL"
                      ? "Không tìm thấy sự kiện phù hợp."
                      : `Chưa có sự kiện ${activePeriodMeta.suffix}.`}
                </td>
              </tr>
            ) : events.map((item) => {
              const location = item.roomNumber ? `Phòng ${item.roomNumber}` : "Khu vực chung";
              const eventTime = formatEventTime(item.occurredAt, period !== "today", timeZone);
              const direction = { IN: "Vào", OUT: "Ra", APPEARANCE: "Xuất hiện", UNKNOWN: "Chưa rõ" }[item.direction];
              const occupancy = {
                NOT_CHECKED_IN: "Chưa check-in",
                CHECKED_IN: "Đang lưu trú",
                AREA: "Khu vực chung",
              }[item.occupancyAtEvent];
              return (
                <tr key={item.id} className="align-middle hover:bg-slate-50/70">
                  <td className="px-2 py-2 font-medium tabular-nums text-slate-900 sm:px-5">{eventTime}</td>
                  <td className="px-2 py-2 sm:px-5">
                    <button
                      type="button"
                      aria-label={`Xem sự kiện ${location}, ${eventTime}`}
                      onClick={() => setSelectedDetailEvent(item)}
                      className="flex min-h-11 w-full flex-col justify-center rounded-md text-left font-semibold text-[#003B2A] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      <span className="break-words">{location}</span>
                      <span className="break-words font-normal text-slate-600">{item.cameraName}</span>
                    </button>
                  </td>
                  <td className="px-2 py-2 tabular-nums sm:px-5">{direction} ({item.delta})</td>
                  <td className={`px-2 py-2 sm:px-5 ${item.occupancyAtEvent === "NOT_CHECKED_IN" ? "font-semibold text-rose-800" : "text-slate-700"}`}>
                    {occupancy}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {pageCount > 1 || eventPage > 1 ? (
          <nav aria-label="Phân trang nhật ký camera" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-sm sm:px-5">
            <span aria-live="polite">Trang {eventPage}/{pageCount} · {summary?.total ?? 0} sự kiện</span>
            <div className="flex gap-2">
              <button
                type="button"
                className="min-h-11 rounded-lg border border-slate-200 px-3 font-semibold disabled:opacity-50"
                disabled={isUpdatingJournal || eventPage <= 1}
                onClick={() => setEventPage(eventPage - 1)}
              >
                Trang trước
              </button>
              <button
                type="button"
                className="min-h-11 rounded-lg border border-slate-200 px-3 font-semibold disabled:opacity-50"
                disabled={isUpdatingJournal || eventPage >= pageCount}
                onClick={() => setEventPage(eventPage + 1)}
              >
                Trang sau
              </button>
            </div>
          </nav>
        ) : null}
      </div>

      {showConfigModal && canManage && (
        <dialog
          ref={dialogRef}
          aria-labelledby={configTitleId}
          onCancel={(event) => {
            event.preventDefault();
            if (!isAssigning) closeMapping();
          }}
          className="m-auto w-[calc(100%_-_1.5rem)] max-w-3xl overflow-hidden rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/60"
        >
          <div className="flex max-h-[90dvh] flex-col">
            <header className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3 sm:px-6">
              <h3 id={configTitleId} className="text-lg font-semibold text-balance">
                Gán phòng cho camera
              </h3>
              <button
                type="button"
                aria-label="Đóng cửa sổ"
                onClick={closeMapping}
                disabled={isAssigning}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <VsIcon name="close" className="text-xl" />
              </button>
            </header>

            <div className="space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
              {saveError && (
                <p role="alert" className="text-sm font-medium text-rose-800">{saveError}</p>
              )}
              {saved && (
                <p role="status" className="text-sm text-emerald-800">Đã lưu gán phòng.</p>
              )}

              {(cameraLoadError || roomLoadError) && (
                <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-rose-800">
                  <span>{cameraLoadError ? "Không tải được camera." : "Không tải được danh sách phòng."}</span>
                  <button
                    type="button"
                    onClick={() => void refreshMapping()}
                    className="min-h-9 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-800"
                  >
                    Tải lại
                  </button>
                </div>
              )}

              {isLoadingCameras ? (
                <p role="status" className="py-4 text-sm text-slate-600">Đang tải camera…</p>
              ) : activeCameras.length === 0 ? (
                !cameraLoadError && (
                  <p className="py-4 text-sm text-slate-600">
                    {stats.workstationBound ? "Chưa đồng bộ camera." : "Chưa kết nối trạm."} Kiểm tra app Trạm lễ tân.
                  </p>
                )
              ) : (
                <>
                  {activeCameras.length > 5 && (
                    <input
                      type="search"
                      aria-label="Tìm camera hoặc phòng"
                      value={modalSearchQuery}
                      onChange={(event) => setModalSearchQuery(event.target.value)}
                      placeholder="Tìm camera hoặc phòng"
                      className="min-h-10 w-full max-w-sm rounded-lg border border-slate-300 px-3 text-base"
                    />
                  )}
                  {displayedCameras.length === 0 ? (
                    <p className="text-sm text-slate-600">Không tìm thấy camera.</p>
                  ) : (
                    <div className="rounded-xl border border-slate-200">
                      <div
                        aria-hidden="true"
                        className={`hidden gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-600 sm:grid ${CAMERA_MAPPING_COLUMNS}`}
                      >
                        <span>Camera</span>
                        <span>Phòng hoặc khu vực</span>
                        <span>Trạng thái</span>
                        {LIVE_CAMERA_ENABLED && <span className="text-right">Trực tiếp</span>}
                      </div>
                      <ul className="divide-y divide-slate-100">
                        {displayedCameras.map((camera) => {
                          const destination = pendingEdits[camera.id] ?? getCameraDestination(camera);
                          const selectedRoomId = destination.startsWith("ROOM:") ? destination.slice(5) : null;
                          const status = camera.connectionStatus ? cameraStatusLabels[camera.connectionStatus] : null;

                          return (
                            <li key={camera.id} className={`grid items-center gap-2 px-3 py-3 sm:gap-3 ${CAMERA_MAPPING_COLUMNS}`}>
                              <span className="break-words text-base font-medium">{camera.name}</span>
                              <select
                                aria-label={`Phòng hoặc khu vực cho ${camera.name}`}
                                value={destination}
                                disabled={isAssigning || cameraLoadError}
                                onChange={(event) => {
                                  setSaved(false);
                                  setSaveError(null);
                                  const value = event.target.value as CameraDestination;
                                  setPendingEdits((edits) => ({ ...edits, [camera.id]: value }));
                                }}
                                className="min-h-10 min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-base disabled:opacity-60"
                              >
                                <option value="UNASSIGNED">Chưa gán</option>
                                <option value="AREA">Khu vực chung</option>
                                {sortedRooms.map((room) => (
                                  <option key={room.id} value={`ROOM:${room.id}`}>{room.roomNumber}</option>
                                ))}
                                {selectedRoomId && !roomNumbers.has(selectedRoomId) && (
                                  <option value={destination}>
                                    {camera.room?.roomNumber ? `Phòng ${camera.room.roomNumber}` : "Phòng đã chọn"}
                                  </option>
                                )}
                              </select>
                              {status && <span className={`text-sm ${status.color}`}>{status.label}</span>}
                              {LIVE_CAMERA_ENABLED && (
                                <div className="text-right">
                                  <button
                                    type="button"
                                    disabled={cameraLoadError || camera.connectionStatus !== "RUNNING"}
                                    onClick={() => {
                                      closeMapping();
                                      setSelectedLiveCamera(camera);
                                    }}
                                    className="inline-flex min-h-9 items-center justify-center rounded-lg border border-emerald-700/20 bg-emerald-50 px-3 text-sm font-bold text-[#003B2A] hover:bg-emerald-100 transition whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <span>Xem</span>
                                  </button>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>

            {activeCameras.length > 0 && (
              <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 sm:px-6">
                {changedRows.length > 0 && (
                  <button
                    type="button"
                    disabled={isAssigning}
                    onClick={() => {
                      setPendingEdits({});
                      setSaveError(null);
                    }}
                    className="min-h-10 rounded-lg px-3 text-sm font-medium text-slate-700 disabled:opacity-50"
                  >
                    Hoàn tác
                  </button>
                )}
                <button
                  type="button"
                  disabled={changedRows.length === 0 || isAssigning || cameraLoadError}
                  onClick={() => void handleSaveAssignments()}
                  className="min-h-10 rounded-lg bg-[#123d2a] px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {isAssigning ? "Đang lưu…" : "Lưu gán phòng"}
                </button>
              </footer>
            )}
          </div>
        </dialog>
      )}

      {LIVE_CAMERA_ENABLED && (
        <CameraLivePlayerModal
          hotelId={hotelId}
          camera={selectedLiveCamera}
          isOpen={Boolean(selectedLiveCamera)}
          onClose={() => setSelectedLiveCamera(null)}
        />
      )}

      {selectedDetailEvent && (
        <CameraEventDetailModal
          key={`${hotelId}:${selectedDetailEvent.eventId}`}
          hotelId={hotelId}
          event={selectedDetailEvent}
          isOpen={Boolean(selectedDetailEvent)}
          onClose={() => setSelectedDetailEvent(null)}
          timeZone={timeZone}
        />
      )}

      {canManage && (
        <CameraTelegramModal
          hotelId={hotelId}
          isOpen={showTelegramModal}
          onClose={() => setShowTelegramModal(false)}
        />
      )}
    </div>
  );
}
