"use client";

import { useMemo, useState } from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { useAdminHotelReportsOverview } from "../hooks/use-admin-hotel-reports";
import { useAdminHotelReportsStore } from "../store/admin-hotel-reports-store";
import type {
  AdminHotelReportOverviewItem,
  AdminHotelReportsActivityFilter,
  AdminHotelReportsRange,
  AdminHotelReportsOverviewResponse,
  AdminHotelReportsSortBy,
  HotelActivityLevel,
} from "../types/admin-hotel-reports-contract";
import { HotelReportDetailModal } from "./hotel-report-detail-modal";

const RANGE_OPTIONS: Array<{ value: AdminHotelReportsRange; label: string }> = [
  { value: "today", label: "Hôm nay" },
  { value: "yesterday", label: "Hôm qua" },
  { value: "7d", label: "7 ngày" },
  { value: "30d", label: "30 ngày" },
  { value: "this_month", label: "Tháng này" },
];

const ACTIVITY_OPTIONS: Array<{
  value: AdminHotelReportsActivityFilter;
  label: string;
}> = [
  { value: "all", label: "Tất cả trạng thái" },
  { value: "busy", label: "Đông khách (≥ 70%)" },
  { value: "normal", label: "Ổn định (30–69%)" },
  { value: "quiet", label: "Vắng khách (< 30%)" },
  { value: "inactive", label: "Chưa phát sinh" },
];

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "Chưa có";
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return "Chưa có";
  const diffMs = Date.now() - time.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "Vừa xong";
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(time);
}

function getActivityBadge(level: HotelActivityLevel): {
  label: string;
  className: string;
} {
  switch (level) {
    case "busy":
      return {
        label: "Đông khách",
        className: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    case "normal":
      return {
        label: "Ổn định",
        className: "bg-sky-50 text-sky-800 border-sky-200",
      };
    case "quiet":
      return {
        label: "Vắng khách",
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "inactive":
    default:
      return {
        label: "Chưa phát sinh",
        className: "bg-stone-100 text-stone-700 border-stone-200",
      };
  }
}

function exportOverviewCsv(
  items: AdminHotelReportOverviewItem[],
  from: string,
  to: string,
) {
  const headers = [
    "Mã KS",
    "Tên khách sạn",
    "Tổng phòng",
    "Đang có khách",
    "Công suất (%)",
    "Check-in",
    "Dự kiến đến",
    "Check-out",
    "Sắp trả",
    "Phòng trống sạch",
    "Cảnh báo KBTT",
    "Lỗi OTA",
  ];
  const rows = items.map((item) => [
    item.code,
    item.name,
    item.totalRooms,
    item.occupiedRooms,
    item.occupancyRate,
    item.checkInsCount,
    item.expectedArrivalsCount,
    item.checkOutsCount,
    item.expectedDeparturesCount,
    item.availableCleanRooms,
    item.kbttAlertCount,
    item.otaErrorCount,
  ]);
  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) =>
        row
          .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
          .join(","),
      )
      .join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bao-cao-khach-san-${from}-den-${to}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const columnHelper = createColumnHelper<AdminHotelReportOverviewItem>();

interface AdminHotelReportsClientProps {
  initialOverview: AdminHotelReportsOverviewResponse;
}

export function AdminHotelReportsClient({
  initialOverview,
}: AdminHotelReportsClientProps) {
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [selectedHotel, setSelectedHotel] = useState<{
    id: string;
    name: string;
    code: string;
  } | null>(null);

  const range = useAdminHotelReportsStore((s) => s.range);
  const activityLevel = useAdminHotelReportsStore((s) => s.activityLevel);
  const sortBy = useAdminHotelReportsStore((s) => s.sortBy);
  const sortDir = useAdminHotelReportsStore((s) => s.sortDir);
  const setRange = useAdminHotelReportsStore((s) => s.setRange);
  const setActivityLevel = useAdminHotelReportsStore((s) => s.setActivityLevel);
  const setSort = useAdminHotelReportsStore((s) => s.setSort);

  const query = useMemo(
    () => ({
      range,
      search: searchInput.trim() || undefined,
      activityLevel,
      sortBy,
      sortDir,
      page,
      limit: 25,
    }),
    [range, searchInput, activityLevel, sortBy, sortDir, page],
  );

  const isDefaultInitialQuery =
    range === "today" &&
    !searchInput.trim() &&
    activityLevel === "all" &&
    sortBy === "occupancy" &&
    sortDir === "desc" &&
    page === 1;

  const { data, isFetching, isError, refetch } = useAdminHotelReportsOverview(
    query,
    isDefaultInitialQuery ? initialOverview : undefined,
  );

  const report = data ?? initialOverview;
  const { summary, items, pagination, period } = report;

  const handleSort = (column: AdminHotelReportsSortBy) => {
    setPage(1);
    setSort(column);
  };

  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: () => (
          <button
            type="button"
            onClick={() => handleSort("name")}
            className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-[var(--primary)]"
          >
            Khách sạn
          </button>
        ),
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="flex items-center gap-2.5">
              <span className="whitespace-nowrap rounded-lg border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs font-semibold text-stone-700">
                {row.code}
              </span>
              <span className="font-semibold text-stone-900">{row.name}</span>
            </div>
          );
        },
      }),
      columnHelper.accessor("occupancyRate", {
        header: () => (
          <button
            type="button"
            onClick={() => handleSort("occupancy")}
            className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-[var(--primary)]"
          >
            Đang lưu trú
          </button>
        ),
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="flex items-center gap-2.5">
              <span className="whitespace-nowrap font-semibold text-stone-900">
                {row.occupiedRooms}/{row.totalRooms}
              </span>
              <span className="whitespace-nowrap rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-800">
                {row.occupancyRate}%
              </span>
            </div>
          );
        },
      }),
      columnHelper.accessor("checkInsCount", {
        header: () => (
          <button
            type="button"
            onClick={() => handleSort("checkIns")}
            className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-[var(--primary)]"
          >
            Check-in
          </button>
        ),
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="flex items-center gap-2">
              <span className="font-semibold text-emerald-700">
                {row.checkInsCount}
              </span>
              {row.expectedArrivalsCount > 0 && (
                <span className="whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                  +{row.expectedArrivalsCount} dự kiến
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor("checkOutsCount", {
        header: () => (
          <button
            type="button"
            onClick={() => handleSort("checkOuts")}
            className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-[var(--primary)]"
          >
            Check-out
          </button>
        ),
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sky-700">
                {row.checkOutsCount}
              </span>
              {row.expectedDeparturesCount > 0 && (
                <span className="whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">
                  {row.expectedDeparturesCount} sắp trả
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor("availableCleanRooms", {
        header: "Trống sạch",
        cell: (info) => (
          <span className="whitespace-nowrap font-medium text-stone-700">
            {info.getValue()} phòng
          </span>
        ),
      }),
      columnHelper.accessor("activityLevel", {
        header: "Trạng thái",
        cell: (info) => {
          const row = info.row.original;
          const badge = getActivityBadge(row.activityLevel);
          const hasAlert = row.kbttAlertCount > 0 || row.otaErrorCount > 0;
          return (
            <div className="flex items-center gap-1.5">
              <span
                className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
              >
                {badge.label}
              </span>
              {hasAlert && (
                <span
                  className="whitespace-nowrap rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700"
                  title={`KBTT lỗi: ${row.kbttAlertCount} · OTA lỗi: ${row.otaErrorCount}`}
                >
                  Cảnh báo
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        header: "",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="text-right">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedHotel({
                    id: row.hotelId,
                    name: row.name,
                    code: row.code,
                  });
                }}
                className="inline-flex min-h-[38px] items-center gap-1 whitespace-nowrap rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-800 transition hover:border-[var(--primary)] hover:text-[var(--primary)]"
              >
                Xem chi tiết
              </button>
            </div>
          );
        },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sortBy, sortDir],
  );

  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="space-y-5">
      {/* Sticky Quick-Search & Filter Toolbar (Optimized for Mobile Quick-Check) */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Search Input */}
          <div className="relative flex-1 lg:max-w-md">
            <label htmlFor="admin-hotel-report-search" className="sr-only">
              Tìm nhanh khách sạn theo tên hoặc mã
            </label>
            <input
              id="admin-hotel-report-search"
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm nhanh khách sạn (VD: A21, Grand Saigon...)"
              className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50/60 px-4 py-2 text-base text-stone-900 placeholder:text-stone-500 focus:border-[var(--primary)] focus:bg-white focus:outline-none"
            />
          </div>

          {/* Range Pills & Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 p-1">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setRange(opt.value);
                    setPage(1);
                  }}
                  className={`min-h-[38px] whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition ${
                    range === opt.value
                      ? "bg-[var(--primary)] text-white shadow-xs"
                      : "text-stone-700 hover:bg-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Lọc theo mức độ hoạt động"
              value={activityLevel}
              onChange={(e) => {
                setActivityLevel(
                  e.target.value as AdminHotelReportsActivityFilter,
                );
                setPage(1);
              }}
              className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-800 focus:border-[var(--primary)] focus:outline-none"
            >
              {ACTIVITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 transition hover:bg-stone-50 disabled:opacity-60"
            >
              <VsIcon name="refresh" className="h-4 w-4" />
              Làm mới
            </button>

            <button
              type="button"
              onClick={() =>
                exportOverviewCsv(items, period.from, period.to)
              }
              disabled={items.length === 0}
              className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 transition hover:bg-stone-50 disabled:opacity-50"
            >
              <VsIcon name="download" className="h-4 w-4" />
              Xuất CSV
            </button>
          </div>
        </div>
      </section>

      {/* 4 Platform KPI Cards */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-sm font-medium text-stone-600">
            Công suất toàn hệ thống
          </p>
          <p className="mt-1.5 text-2xl font-bold text-[var(--primary)] sm:text-3xl">
            {summary.averageOccupancyRate}%
          </p>
          <p className="mt-1 text-sm text-stone-600">
            {summary.occupiedRooms} / {summary.totalRooms} phòng đang có khách
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-sm font-medium text-stone-600">
            Lượt Check-in
          </p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700 sm:text-3xl">
            {summary.totalCheckIns}
          </p>
          <p className="mt-1 text-sm text-stone-600">
            {summary.expectedArrivals} lượt dự kiến đến
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-sm font-medium text-stone-600">
            Lượt Check-out
          </p>
          <p className="mt-1.5 text-2xl font-bold text-sky-700 sm:text-3xl">
            {summary.totalCheckOuts}
          </p>
          <p className="mt-1 text-sm text-stone-600">
            {summary.expectedDepartures} phòng sắp trả
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-sm font-medium text-stone-600">
            Cơ sở đang hoạt động
          </p>
          <p className="mt-1.5 text-2xl font-bold text-stone-900 sm:text-3xl">
            {summary.activeHotels} / {summary.totalHotels}
          </p>
          <p className="mt-1 text-sm text-stone-600">
            {summary.hotelsWithSystemAlerts > 0
              ? `${summary.hotelsWithSystemAlerts} cơ sở có cảnh báo KBTT/OTA`
              : `${summary.busyHotels} cơ sở đang đông khách`}
          </p>
        </div>
      </section>

      {isError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          Không thể cập nhật dữ liệu mới nhất. Đang hiển thị dữ liệu gần nhất.
        </div>
      )}

      {/* Desktop Lean Table */}
      <section className="hidden overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-50/80 text-stone-700">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      className="whitespace-nowrap px-4 py-3.5 font-semibold"
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-stone-100">
              {items.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-4 py-10 text-center text-base text-stone-600"
                  >
                    Không tìm thấy khách sạn nào phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => {
                  const hotel = row.original;
                  return (
                    <tr
                      key={row.id}
                      onClick={() =>
                        setSelectedHotel({
                          id: hotel.hotelId,
                          name: hotel.name,
                          code: hotel.code,
                        })
                      }
                      className="cursor-pointer transition hover:bg-stone-50/80"
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-4 py-3.5">
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mobile Quick-Check Compact Cards */}
      <section className="space-y-3 md:hidden">
        {items.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-base text-stone-600">
            Không tìm thấy khách sạn nào phù hợp.
          </div>
        ) : (
          items.map((hotel) => {
            const badge = getActivityBadge(hotel.activityLevel);
            const hasAlert = hotel.kbttAlertCount > 0 || hotel.otaErrorCount > 0;
            return (
              <button
                key={hotel.hotelId}
                type="button"
                onClick={() =>
                  setSelectedHotel({
                    id: hotel.hotelId,
                    name: hotel.name,
                    code: hotel.code,
                  })
                }
                className="w-full rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-xs transition active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="whitespace-nowrap rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs font-semibold text-stone-700">
                        {hotel.code}
                      </span>
                      <span
                        className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <h2 className="mt-1 text-balance text-lg font-semibold text-stone-900">
                      {hotel.name}
                    </h2>
                  </div>
                  <span className="whitespace-nowrap text-xs text-stone-500">
                    {formatRelativeTime(hotel.lastActivityAt)}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-stone-50 p-2.5">
                    <p className="text-xs font-medium text-stone-600">Đang ở</p>
                    <p className="text-base font-bold text-[var(--primary)]">
                      {hotel.occupiedRooms}/{hotel.totalRooms} ({hotel.occupancyRate}%)
                    </p>
                  </div>
                  <div className="rounded-xl bg-emerald-50/70 p-2.5">
                    <p className="text-xs font-medium text-emerald-800">Check-in</p>
                    <p className="text-base font-bold text-emerald-900">
                      {hotel.checkInsCount}
                      {hotel.expectedArrivalsCount > 0
                        ? ` (+${hotel.expectedArrivalsCount} dự kiến)`
                        : ""}
                    </p>
                  </div>
                  <div className="rounded-xl bg-sky-50/70 p-2.5">
                    <p className="text-xs font-medium text-sky-800">Check-out</p>
                    <p className="text-base font-bold text-sky-900">
                      {hotel.checkOutsCount}
                    </p>
                  </div>
                  <div className="rounded-xl bg-stone-50 p-2.5">
                    <p className="text-xs font-medium text-stone-600">Trống sạch</p>
                    <p className="text-base font-bold text-stone-900">
                      {hotel.availableCleanRooms} phòng
                    </p>
                  </div>
                </div>

                {hasAlert && (
                  <p className="mt-2.5 text-xs font-semibold text-rose-700">
                    Cần kiểm tra: {hotel.kbttAlertCount > 0 ? `${hotel.kbttAlertCount} KBTT lỗi` : ""}
                    {hotel.kbttAlertCount > 0 && hotel.otaErrorCount > 0 ? " · " : ""}
                    {hotel.otaErrorCount > 0 ? `${hotel.otaErrorCount} kênh OTA lỗi` : ""}
                  </p>
                )}
              </button>
            );
          })
        )}
      </section>

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm">
          <span className="text-stone-600">
            Trang <strong>{pagination.page}</strong> / {pagination.totalPages} ({pagination.total} khách sạn)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[40px] whitespace-nowrap rounded-xl border border-stone-300 px-3.5 font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() =>
                setPage((p) => Math.min(pagination.totalPages, p + 1))
              }
              className="min-h-[40px] whitespace-nowrap rounded-xl border border-stone-300 px-3.5 font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
            >
              Trang sau
            </button>
          </div>
        </div>
      )}

      {/* Centered Horizontal Detail Modal */}
      <HotelReportDetailModal
        hotelId={selectedHotel?.id ?? null}
        hotelName={selectedHotel?.name}
        hotelCode={selectedHotel?.code}
        onClose={() => setSelectedHotel(null)}
      />
    </div>
  );
}
