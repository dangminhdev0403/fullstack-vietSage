"use client";

import { useEffect, useState } from "react";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { useAdminHotelReportDetail } from "../hooks/use-admin-hotel-reports";
import { useAdminHotelReportsStore } from "../store/admin-hotel-reports-store";
import type {
  AdminHotelReportDetailRange,
  HotelActivityLevel,
} from "../types/admin-hotel-reports-contract";

type DetailSection = "operations" | "health";

const DETAIL_RANGE_OPTIONS: Array<{
  value: AdminHotelReportDetailRange;
  label: string;
}> = [
  { value: "7d", label: "7 ngày" },
  { value: "14d", label: "14 ngày" },
  { value: "30d", label: "30 ngày" },
];

const FEATURE_LABELS: Record<string, string> = {
  HOTEL_CHANNEL_MANAGER: "Kênh bán & OTA",
  FRONTDESK_HN2N_CCCD_SCANNER: "Quét CCCD lễ tân",
  HOTEL_KBTT_AUTO_SUBMIT: "Khai báo tạm trú tự động",
  HOTEL_GUEST_OS: "GuestOS QR tại phòng",
};

function formatShortDate(ymd: string): string {
  const parts = ymd.split("-");
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Chưa ghi nhận";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Chưa ghi nhận";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(parsed);
}

function getActivityMeta(level: HotelActivityLevel): {
  label: string;
  badgeClass: string;
} {
  switch (level) {
    case "busy":
      return {
        label: "Đông khách",
        badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    case "normal":
      return {
        label: "Ổn định",
        badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
      };
    case "quiet":
      return {
        label: "Vắng khách",
        badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "inactive":
    default:
      return {
        label: "Chưa phát sinh",
        badgeClass: "bg-stone-100 text-stone-700 border-stone-200",
      };
  }
}

function formatKbttStatus(status: string): { label: string; className: string } {
  switch (status) {
    case "CONNECTED":
      return {
        label: "Đã kết nối",
        className: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    case "ERROR":
    case "DISCONNECTED":
      return {
        label: "Mất kết nối",
        className: "bg-rose-50 text-rose-800 border-rose-200",
      };
    default:
      return {
        label: "Chưa thiết lập",
        className: "bg-stone-100 text-stone-700 border-stone-200",
      };
  }
}

function formatOtaStatus(status: string): { label: string; className: string } {
  switch (status) {
    case "ACTIVE":
      return {
        label: "Đang đồng bộ",
        className: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    case "ERROR":
      return {
        label: "Lỗi đồng bộ",
        className: "bg-rose-50 text-rose-800 border-rose-200",
      };
    case "PAUSED":
      return {
        label: "Tạm dừng",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    default:
      return {
        label: "Chưa rõ",
        className: "bg-stone-100 text-stone-700 border-stone-200",
      };
  }
}

export interface HotelReportDetailPanelProps {
  hotelId: string;
}

export function HotelReportDetailPanel({
  hotelId,
}: HotelReportDetailPanelProps) {
  const [activeSection, setActiveSection] = useState<DetailSection>("operations");
  const detailRange = useAdminHotelReportsStore((s) => s.detailRange);
  const setDetailRange = useAdminHotelReportsStore((s) => s.setDetailRange);

  const { data, isLoading, isFetching, isError, refetch } =
    useAdminHotelReportDetail(hotelId, { range: detailRange });

  const snapshot = data?.todaySnapshot;
  const health = data?.systemHealth;
  const activityMeta = snapshot ? getActivityMeta(snapshot.activityLevel) : null;
  const maxTrendCheckIns = Math.max(
    1,
    ...(data?.dailyTrend.map((d) => Math.max(d.checkIns, d.checkOuts)) ?? [1]),
  );

  return (
    <div className="space-y-5">
      {/* Sub-navigation & Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Phân mục báo cáo vận hành">
          {(
            [
              { id: "operations", label: "Báo cáo vận hành" },
              { id: "health", label: "Sức khỏe KBTT & OTA" },
            ] as const
          ).map((tab) => {
            const isSelected = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveSection(tab.id)}
                className={`min-h-10 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  isSelected
                    ? "bg-emerald-600 text-white shadow-xs shadow-emerald-600/20"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activityMeta && (
            <span
              className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${activityMeta.badgeClass}`}
            >
              {activityMeta.label}
            </span>
          )}
          <span className="whitespace-nowrap rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600">
            Chỉ đọc · Ẩn danh khách
          </span>
          {data?.period.generatedAt && (
            <span className="hidden whitespace-nowrap text-xs text-slate-500 sm:inline">
              Cập nhật {formatDateTime(data.period.generatedAt)}
            </span>
          )}
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
          >
            <VsIcon name="refresh" className="h-4 w-4" />
            Làm mới
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl bg-slate-100"
              />
            ))}
          </div>
          <div className="h-56 animate-pulse rounded-xl bg-slate-100" />
        </div>
      ) : isError || !data || !snapshot || !health ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
          <p className="text-pretty text-base font-medium text-rose-800">
            Không thể tải báo cáo chi tiết cho khách sạn này.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-3 inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
          >
            Thử tải lại
          </button>
        </div>
      ) : activeSection === "operations" ? (
        <div className="space-y-6">
          {/* Operational KPI Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-sm font-medium text-slate-600">
                Công suất hiện tại
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">
                {snapshot.occupancyRate}%
              </p>
              <p className="mt-0.5 text-sm text-slate-600">
                {snapshot.occupiedRooms} / {snapshot.totalRooms} phòng
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-sm font-medium text-slate-600">
                Check-in hôm nay
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">
                {snapshot.checkInsToday}
              </p>
              <p className="mt-0.5 text-sm text-slate-600">
                {snapshot.expectedArrivalsToday} dự kiến đến
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-sm font-medium text-slate-600">
                Check-out hôm nay
              </p>
              <p className="mt-1 text-2xl font-bold text-sky-700">
                {snapshot.checkOutsToday}
              </p>
              <p className="mt-0.5 text-sm text-slate-600">
                {snapshot.expectedDeparturesToday} sắp trả phòng
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-sm font-medium text-slate-600">
                Phòng trống sạch
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {snapshot.availableCleanRooms}
              </p>
              <p className="mt-0.5 text-sm text-slate-600">
                {snapshot.processingRooms} chờ dọn · {snapshot.maintenanceRooms} bảo trì
              </p>
            </div>
          </div>

          {/* Room Status Distribution Bar */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-balance text-base font-semibold text-slate-900">
                Phân bổ trạng thái quỹ phòng
              </h3>
              <span className="text-sm text-slate-600">
                Tổng {snapshot.totalRooms} phòng
              </span>
            </div>
            <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
              {snapshot.totalRooms > 0 && (
                <>
                  <div
                    style={{
                      width: `${(snapshot.occupiedRooms / snapshot.totalRooms) * 100}%`,
                    }}
                    className="bg-emerald-600"
                    title={`Đang có khách: ${snapshot.occupiedRooms}`}
                  />
                  <div
                    style={{
                      width: `${(snapshot.availableCleanRooms / snapshot.totalRooms) * 100}%`,
                    }}
                    className="bg-sky-400"
                    title={`Trống sạch: ${snapshot.availableCleanRooms}`}
                  />
                  <div
                    style={{
                      width: `${(snapshot.processingRooms / snapshot.totalRooms) * 100}%`,
                    }}
                    className="bg-amber-400"
                    title={`Đang xử lý/dọn: ${snapshot.processingRooms}`}
                  />
                  <div
                    style={{
                      width: `${(snapshot.maintenanceRooms / snapshot.totalRooms) * 100}%`,
                    }}
                    className="bg-slate-400"
                    title={`Bảo trì/khóa: ${snapshot.maintenanceRooms}`}
                  />
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-sm text-slate-700">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                Đang ở: <strong>{snapshot.occupiedRooms}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                Trống sạch: <strong>{snapshot.availableCleanRooms}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                Đang dọn / xử lý: <strong>{snapshot.processingRooms}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
                Bảo trì / khóa: <strong>{snapshot.maintenanceRooms}</strong>
              </span>
            </div>
          </div>

          {/* Room Type Breakdown Table */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-balance text-base font-semibold text-slate-900">
                Công suất theo hạng phòng
              </h3>
              <div className="flex flex-wrap gap-3 text-sm text-slate-600">
                <span>Hủy trong kỳ: <strong>{snapshot.cancelledInPeriod}</strong></span>
                <span>Không đến: <strong>{snapshot.noShowInPeriod}</strong></span>
                <span>Yêu cầu khách đang mở: <strong>{snapshot.openGuestRequestsCount}</strong></span>
              </div>
            </div>

            {data.roomTypeBreakdown.length === 0 ? (
              <p className="rounded-xl border border-slate-200 p-4 text-sm text-slate-600">
                Khách sạn chưa thiết lập danh sách phòng.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[560px] text-center text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Hạng phòng</th>
                      <th className="px-4 py-3 font-semibold">Tổng phòng</th>
                      <th className="px-4 py-3 font-semibold">Đang ở</th>
                      <th className="px-4 py-3 font-semibold">Trống sạch</th>
                      <th className="px-4 py-3 font-semibold">Bảo trì</th>
                      <th className="px-4 py-3 font-semibold">Công suất</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.roomTypeBreakdown.map((rt) => (
                      <tr key={rt.roomTypeKey} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {rt.roomTypeName}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {rt.totalRooms}
                        </td>
                        <td className="px-4 py-3 font-semibold text-emerald-700">
                          {rt.occupiedRooms}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {rt.availableCleanRooms}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {rt.maintenanceOrBlockedRooms}
                        </td>
                        <td className="px-4 py-3">
                          <span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
                            {rt.occupancyRate}%
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Daily Trend Section (Merged into Operations Report) */}
          <div className="space-y-4 rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-balance text-base font-semibold text-slate-900">
                  Xu hướng theo ngày ({formatShortDate(data.period.from)} – {formatShortDate(data.period.to)})
                </h3>
                <div className="flex items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-700" />
                    Công suất (%)
                  </span>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />
                    Check-in
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
                {DETAIL_RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setDetailRange(opt.value)}
                    className={`min-h-9 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition ${
                      detailRange === opt.value
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "text-slate-600 hover:bg-white hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={`overflow-x-auto pb-2 transition-opacity ${isFetching ? "opacity-65" : ""}`}>
              <div className="flex min-w-[540px] items-end gap-2 pt-4">
                {data.dailyTrend.map((day) => {
                  const occHeight = Math.max(4, Math.round(day.occupancyRate * 1.4));
                  const ciHeight = Math.max(
                    4,
                    Math.round((day.checkIns / maxTrendCheckIns) * 140),
                  );
                  return (
                    <div
                      key={day.date}
                      className="flex flex-1 flex-col items-center gap-1.5"
                      title={`${formatShortDate(day.date)}: Công suất ${day.occupancyRate}% (${day.occupiedRooms} phòng) · Check-in: ${day.checkIns} · Check-out: ${day.checkOuts}`}
                    >
                      <span className="text-xs font-semibold text-slate-700">
                        {day.occupancyRate}%
                      </span>
                      <div className="flex h-[148px] items-end gap-1">
                        <div
                          style={{ height: `${occHeight}px` }}
                          className="w-3 rounded-t-md bg-emerald-700 transition-all"
                        />
                        <div
                          style={{ height: `${ciHeight}px` }}
                          className="w-2.5 rounded-t-md bg-emerald-400 transition-all"
                        />
                      </div>
                      <span className="whitespace-nowrap text-xs text-slate-600">
                        {formatShortDate(day.date)}
                      </span>
                      <span className="whitespace-nowrap text-xs font-medium text-emerald-700">
                        +{day.checkIns}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Booking Source Breakdown */}
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <h3 className="text-balance text-base font-semibold text-slate-900">
              Cơ cấu nguồn đặt phòng trong kỳ
            </h3>
            {data.bookingSourceBreakdown.length === 0 ? (
              <p className="text-pretty text-sm text-slate-600">
                Chưa có đặt phòng mới phát sinh trong khoảng thời gian đã chọn.
              </p>
            ) : (
              <div className="space-y-3">
                {data.bookingSourceBreakdown.map((item) => (
                  <div key={item.source} className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-800">
                        {item.label}
                      </span>
                      <span className="whitespace-nowrap text-slate-600">
                        <strong>{item.count}</strong> lượt ({item.sharePercent}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${item.sharePercent}%` }}
                        className="h-full rounded-full bg-[var(--secondary)]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Activity & Feature Adoption */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-slate-200 p-4">
              <h3 className="text-balance text-base font-semibold text-slate-900">
                Tín hiệu sử dụng PMS &amp; GuestOS
              </h3>
              <p className="text-sm text-slate-600">
                Thao tác lưu trú gần nhất:{" "}
                <strong className="text-slate-900">
                  {formatDateTime(health.lastStaffActivityAt)}
                </strong>
              </p>
              <p className="text-sm text-slate-600">
                Yêu cầu khách đang mở:{" "}
                <strong className="text-slate-900">
                  {health.guestOs.openRequestsCount}
                </strong>{" "}
                ({health.guestOs.pendingRequestsCount} chờ tiếp nhận ·{" "}
                {health.guestOs.acknowledgedRequestsCount} đang xử lý)
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                {health.enabledFeatures.length === 0 ? (
                  <span className="text-sm text-slate-500">
                    Đang dùng gói tiêu chuẩn
                  </span>
                ) : (
                  health.enabledFeatures.map((key) => (
                    <span
                      key={key}
                      className="whitespace-nowrap rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
                    >
                      {FEATURE_LABELS[key] ?? key}
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* KBTT / BCA Health */}
            <div className="space-y-2 rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-balance text-base font-semibold text-slate-900">
                  Khai báo tạm trú (KBTT)
                </h3>
                <span
                  className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${formatKbttStatus(health.kbtt.status).className}`}
                >
                  {formatKbttStatus(health.kbtt.status).label}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                <div className="rounded-lg bg-emerald-50 p-2.5">
                  <p className="text-xs font-medium text-emerald-700">Thành công</p>
                  <p className="text-lg font-bold text-emerald-900">
                    {health.kbtt.successCount}
                  </p>
                </div>
                <div className="rounded-lg bg-amber-50 p-2.5">
                  <p className="text-xs font-medium text-amber-700">Chờ gửi</p>
                  <p className="text-lg font-bold text-amber-900">
                    {health.kbtt.pendingCount}
                  </p>
                </div>
                <div className="rounded-lg bg-rose-50 p-2.5">
                  <p className="text-xs font-medium text-rose-700">Lỗi / Xem lại</p>
                  <p className="text-lg font-bold text-rose-900">
                    {health.kbtt.failedOrReviewCount}
                  </p>
                </div>
              </div>
              <p className="text-sm text-slate-600">
                Gửi tự động:{" "}
                <strong>{health.kbtt.autoSubmitEnabled ? "Đang bật" : "Đang tắt"}</strong>
                {health.kbtt.lastCheckedAt
                  ? ` · Kiểm tra ${formatDateTime(health.kbtt.lastCheckedAt)}`
                  : ""}
              </p>
              {health.kbtt.lastErrorMessage && (
                <p className="text-pretty rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  Cảnh báo gần nhất: {health.kbtt.lastErrorMessage}
                </p>
              )}
            </div>
          </div>

          {/* OTA Channel Health */}
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-balance text-base font-semibold text-slate-900">
                Kết nối Kênh bán &amp; OTA ({health.ota.activeConnections}/{health.ota.totalConnections} đang chạy)
              </h3>
              <span className="text-sm text-slate-600">
                Đồng bộ gần nhất: {formatDateTime(health.ota.lastSyncAt)}
              </span>
            </div>

            {health.ota.channels.length === 0 ? (
              <p className="text-pretty text-sm text-slate-600">
                Khách sạn chưa kết nối kênh bán OTA nào.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[520px] text-center text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Kênh bán</th>
                      <th className="px-4 py-2.5 font-semibold">Trạng thái</th>
                      <th className="px-4 py-2.5 font-semibold">Đồng bộ gần nhất</th>
                      <th className="px-4 py-2.5 font-semibold">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {health.ota.channels.map((ch) => {
                      const meta = formatOtaStatus(ch.status);
                      return (
                        <tr key={ch.id}>
                          <td className="px-4 py-2.5 font-medium text-slate-900">
                            {ch.title}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.className}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {formatDateTime(ch.lastSyncAt)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {ch.syncErrorMessage ?? "Bình thường"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface HotelReportDetailModalProps {
  hotelId: string | null;
  hotelName?: string;
  hotelCode?: string;
  onClose: () => void;
}

export function HotelReportDetailModal({
  hotelId,
  hotelName,
  hotelCode,
  onClose,
}: HotelReportDetailModalProps) {
  useEffect(() => {
    if (!hotelId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hotelId, onClose]);

  if (!hotelId) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hotel-report-detail-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-5 py-4 sm:px-6">
          <div className="space-y-1">
            {hotelCode && (
              <span className="whitespace-nowrap rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {hotelCode}
              </span>
            )}
            <h2
              id="hotel-report-detail-title"
              className="text-balance text-xl font-semibold text-[var(--primary)] sm:text-2xl"
            >
              {hotelName ?? "Báo cáo vận hành khách sạn"}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ chi tiết"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-100"
          >
            <VsIcon name="close" className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          <HotelReportDetailPanel hotelId={hotelId} />
        </div>
      </div>
    </div>
  );
}
