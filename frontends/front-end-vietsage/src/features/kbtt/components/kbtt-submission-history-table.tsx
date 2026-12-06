"use client";

import { useCallback, useMemo, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { useKbttSubmissions } from "../hooks/use-kbtt-submission-config";
import {
  BCA_QUEUE_STATUS_META,
  type BcaSubmissionListItem,
  type BcaSubmissionQueueStatus,
} from "../types/bca-submission-contract";
import { errorText, formatDateTime } from "./kbtt-connection-format";
import { KbttSubmissionDetailModal } from "./kbtt-submission-detail-modal";

const STATUS_FILTERS: Array<{ value: BcaSubmissionQueueStatus | "ALL"; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "PENDING", label: "Chờ gửi" },
  { value: "RETRY_WAIT", label: "Chờ thử lại" },
  { value: "PROCESSING", label: "Đang gửi" },
  { value: "SUCCESS", label: "Thành công" },
  { value: "MANUAL_REVIEW", label: "Cần đối soát" },
  { value: "FAILED", label: "Thất bại" },
  { value: "SKIPPED_EXEMPT", label: "Miễn khai báo" },
];

type Props = {
  hotelId: string;
  canManage: boolean;
  quotaReached: boolean;
  statusFilter: BcaSubmissionQueueStatus | "ALL";
  expiredOnly: boolean;
  onStatusFilterChange: (next: BcaSubmissionQueueStatus | "ALL") => void;
  onExpiredOnlyChange: (next: boolean) => void;
};

export function KbttSubmissionHistoryTable({
  hotelId,
  canManage,
  quotaReached,
  statusFilter,
  expiredOnly,
  onStatusFilterChange,
  onExpiredOnlyChange,
}: Props) {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const queryParams = useMemo(
    () => ({
      page,
      limit: 15,
      status: statusFilter === "ALL" ? undefined : statusFilter,
      expiredOnly: expiredOnly || undefined,
      q: searchInput.trim() || undefined,
    }),
    [page, statusFilter, expiredOnly, searchInput],
  );

  const { list, retrying, reconciling, retry, reconcile } = useKbttSubmissions(
    hotelId,
    queryParams,
  );

  const quickRetry = useCallback(
    async (row: BcaSubmissionListItem) => {
      if (row.requiresAmbiguousConfirmation || !row.withinBcaWindow) {
        setSelectedId(row.id);
        return;
      }
      const confirmed = await showConfirmDialog({
        title: "Gửi lại hồ sơ BCA?",
        text: `Đưa hồ sơ khách ${row.guestName} (Phòng ${row.roomNumber}) trở lại hàng đợi gửi tự động?`,
        confirmText: "Gửi lại",
        cancelText: "Hủy bỏ",
        reverseButtons: false,
      });
      if (!confirmed.isConfirmed) return;
      try {
        const res = await retry({ id: row.id });
        await showSuccessAlert("Đã xếp hàng gửi lại", res.message);
      } catch (error) {
        await showErrorAlert("Không thể gửi lại hồ sơ", errorText(error));
      }
    },
    [retry],
  );

  const columns = useMemo<ColumnDef<BcaSubmissionListItem>[]>(
    () => [
      {
        id: "room",
        header: "Phòng",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-semibold text-slate-900">
            {row.original.roomNumber}
          </span>
        ),
      },
      {
        id: "guest",
        header: "Khách lưu trú",
        cell: ({ row }) => (
          <span className="font-medium text-slate-900">{row.original.guestName}</span>
        ),
      },
      {
        id: "checkIn",
        header: "Nhận phòng gốc",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs text-slate-700 tabular-nums">
            {formatDateTime(row.original.originalCheckInAt)}
          </span>
        ),
      },
      {
        id: "status",
        header: "Trạng thái",
        cell: ({ row }) => {
          const meta = BCA_QUEUE_STATUS_META[row.original.submissionStatus];
          return (
            <span
              className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold ${meta.badgeClass}`}
            >
              {meta.label}
            </span>
          );
        },
      },
      {
        id: "window",
        header: "Hiệu lực ngày",
        cell: ({ row }) =>
          row.original.eligibilityWarningCode === "OUT_OF_DATE_WINDOW" ||
          (!row.original.withinBcaWindow &&
            row.original.submissionStatus !== "SUCCESS" &&
            row.original.submissionStatus !== "SKIPPED_EXEMPT") ? (
            <span className="inline-flex items-center whitespace-nowrap rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-orange-800">
              Ngoài khung ngày
            </span>
          ) : row.original.eligibilityWarningCode === "DAILY_LIMIT_DEFERRED" ? (
            <span className="inline-flex items-center whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              Chờ ngày tiếp theo
            </span>
          ) : (
            <span className="text-xs text-slate-500">Bình thường</span>
          ),
      },
      {
        id: "attempts",
        header: "Lần thử",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs font-semibold text-slate-700 tabular-nums">
            {row.original.attemptCount}/{row.original.maxAttempts}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Thao tác",
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setSelectedId(row.original.id);
              }}
              className="min-h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Chi tiết
            </button>
            {canManage && row.original.canRetry ? (
              <button
                type="button"
                disabled={retrying}
                onClick={(event) => {
                  event.stopPropagation();
                  void quickRetry(row.original);
                }}
                className="min-h-9 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
              >
                {row.original.requiresAmbiguousConfirmation || !row.original.withinBcaWindow
                  ? "Đối soát"
                  : "Thử lại"}
              </button>
            ) : null}
          </div>
        ),
      },
    ],
    [canManage, quickRetry, retrying],
  );

  const items = list.data?.items ?? [];
  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const totalPages = list.data?.totalPages ?? 1;
  const total = list.data?.total ?? 0;

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-balance text-base font-bold text-slate-900">
            Hàng đợi &amp; lịch sử gửi BCA
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 text-pretty">
            Nhấn vào từng dòng để xem mốc thời gian gốc, lỗi chi tiết, nhật ký và đối soát thủ công.
          </p>
        </div>
        <button
          type="button"
          disabled={list.isFetching}
          onClick={() => void list.refetch()}
          className="min-h-10 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {list.isFetching ? "Đang tải…" : "Làm mới"}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc trạng thái gửi BCA">
          {STATUS_FILTERS.map((opt) => {
            const active = statusFilter === opt.value && !expiredOnly;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onExpiredOnlyChange(false);
                  onStatusFilterChange(opt.value);
                  setPage(1);
                }}
                className={`min-h-9 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  active
                    ? "border-[#0f6756] bg-[#0f6756] text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              onExpiredOnlyChange(!expiredOnly);
              if (!expiredOnly) onStatusFilterChange("ALL");
              setPage(1);
            }}
            className={`min-h-9 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition-colors ${
              expiredOnly
                ? "border-orange-600 bg-orange-600 text-white"
                : "border-orange-200 bg-orange-50 text-orange-800 hover:bg-orange-100"
            }`}
          >
            Quá hạn khung ngày
          </button>
        </div>

        <input
          type="search"
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setPage(1);
          }}
          placeholder="Tìm tên khách, số phòng, mã đặt phòng…"
          aria-label="Tìm hồ sơ gửi BCA"
          className="min-h-10 w-full sm:w-64 rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0f6756] focus:outline-none focus:ring-1 focus:ring-[#0f6756]"
        />
      </div>

      {list.isPending ? (
        <p className="py-6 text-center text-sm text-slate-500" role="status">
          Đang tải danh sách hồ sơ…
        </p>
      ) : list.isError ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800" role="alert">
          {errorText(list.error)}
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
          Chưa có hồ sơ nào phù hợp với bộ lọc hiện tại.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-sm text-slate-700">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-600">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      className={`whitespace-nowrap px-4 py-3 ${
                        header.id === "actions" ? "text-right" : "text-left"
                      }`}
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-slate-100">
              {table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setSelectedId(row.original.id)}
                  className="cursor-pointer transition-colors hover:bg-slate-50/80"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-4 py-3">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            Tổng <strong className="text-slate-900 tabular-nums">{total}</strong> hồ sơ · Trang{" "}
            <strong className="text-slate-900 tabular-nums">
              {page}/{totalPages}
            </strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Trước
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Sau
            </button>
          </div>
        </div>
      ) : null}

      <KbttSubmissionDetailModal
        key={selectedId ?? "closed"}
        hotelId={hotelId}
        submissionId={selectedId}
        canManage={canManage}
        quotaReached={quotaReached}
        onClose={() => setSelectedId(null)}
        onRetry={retry}
        onReconcile={reconcile}
        retrying={retrying}
        reconciling={reconciling}
      />
    </section>
  );
}
