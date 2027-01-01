"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ChevronRight, Radar, RefreshCw, RotateCcw } from "lucide-react";

import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import {
  businessStatusOptions,
  businessStatusStyle,
  formatBusinessStatus,
  formatScanDate,
  markets,
} from "../i18n/vi";
import { useRadar } from "../queries/use-radar";
import type { RadarLead, RadarScope } from "../types/radar-contract";
import { LeadDialog, fieldStyle, radarError } from "./lead-dialog";

const columns: DataTableColumn<RadarLead>[] = [
  {
    key: "hotelName",
    header: "Khách sạn",
    width: "w-[24%] min-w-[200px]",
    cell: (lead) => (
      <div className="space-y-0.5">
        <div className="break-words font-bold text-primary">
          {lead.hotelName}
        </div>
        <div className="text-sm text-on-surface-variant">{lead.market}</div>
      </div>
    ),
  },
  {
    key: "address",
    header: "Địa chỉ",
    width: "hidden w-[28%] min-w-[200px] md:table-cell",
    cell: (lead) => (
      <span
        className="block max-w-[300px] truncate text-sm text-slate-700"
        title={lead.address ?? undefined}
      >
        {lead.address || "—"}
      </span>
    ),
  },
  {
    key: "businessStatus",
    header: "Trạng thái",
    width: "w-[14%] min-w-[148px]",
    headerClassName: "whitespace-nowrap",
    cell: (lead) => (
      <span
        className={`inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold ${businessStatusStyle(lead.businessStatus)}`}
      >
        {formatBusinessStatus(lead.businessStatus)}
      </span>
    ),
  },
  {
    key: "phone",
    header: "Điện thoại",
    width: "hidden w-[14%] min-w-[136px] sm:table-cell",
    headerClassName: "whitespace-nowrap",
    cell: (lead) => (
      <span className="whitespace-nowrap font-medium tabular-nums">
        {lead.phone || "—"}
      </span>
    ),
  },
  {
    key: "roomCount",
    header: "Số phòng",
    width: "hidden w-[9%] min-w-[92px] lg:table-cell",
    headerClassName: "whitespace-nowrap",
    align: "center",
    cell: (lead) => lead.roomCount ?? "—",
  },
  {
    key: "firstSeen",
    header: "Ghi nhận",
    width: "hidden w-[10%] min-w-[110px] xl:table-cell",
    headerClassName: "whitespace-nowrap",
    cell: (lead) => (
      <span className="whitespace-nowrap tabular-nums text-on-surface-variant">
        {formatScanDate(lead.firstSeen)}
      </span>
    ),
  },
  {
    key: "details",
    header: <span className="sr-only">Chi tiết</span>,
    width: "w-10",
    align: "right",
    cell: () => <ChevronRight aria-hidden className="size-5 text-primary" />,
  },
];

const actionStyle =
  "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 text-base font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50";

const pageBtnBase =
  "inline-flex min-h-10 min-w-10 items-center justify-center whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-45";

function buildPageRange(current: number, total: number): (number | "ellipsis")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const items: (number | "ellipsis")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) items.push("ellipsis");
  for (let p = start; p <= end; p++) items.push(p);
  if (end < total - 1) items.push("ellipsis");
  items.push(total);
  return items;
}

export function RadarWorkspace(scope: RadarScope) {
  const batchId = useSearchParams().get("batchId") ?? "";
  return (
    <RadarList
      key={JSON.stringify([scope.userId, scope.role, batchId])}
      scope={scope}
      batchId={batchId}
    />
  );
}

function RadarList({ scope, batchId }: { scope: RadarScope; batchId: string }) {
  const { search, setSearch, filters, filter, resetFilters, goToPage, leads } =
    useRadar(scope, batchId);
  const [selected, setSelected] = useState<RadarLead | null>(null);
  const [jumpInput, setJumpInput] = useState("");
  const total = leads.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / filters.limit));
  const startItem = total === 0 ? 0 : (filters.page - 1) * filters.limit + 1;
  const endItem = Math.min(total, filters.page * filters.limit);
  const filtered = Boolean(
    filters.q ||
      filters.market ||
      filters.businessStatus ||
      filters.firstSeenFrom ||
      filters.firstSeenTo,
  );
  const pageRange = buildPageRange(filters.page, pages);

  function submitJump(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = Number(jumpInput.trim());
    if (!Number.isInteger(target) || target < 1 || target > pages) return;
    goToPage(target);
    setJumpInput("");
  }

  return (
    <section
      className="w-full space-y-4 text-base text-on-surface"
      aria-labelledby="radar-title"
    >
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-sm font-bold text-secondary">
            <Radar className="size-5" aria-hidden /> VietRadar
          </p>
          <h1
            id="radar-title"
            className="mt-1 text-balance text-2xl font-bold text-primary sm:text-3xl"
          >
            Danh bạ khách sạn
          </h1>
        </div>
        <button
          type="button"
          className={actionStyle}
          disabled={leads.isFetching}
          onClick={() => void leads.refetch()}
        >
          <RefreshCw
            className={`size-4 ${leads.isFetching ? "motion-safe:animate-spin" : ""}`}
            aria-hidden
          />
          Làm mới
        </button>
      </header>

      {batchId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary-fixed px-4 text-on-primary-fixed">
          <span>Đang xem đợt quét khách sạn theo liên kết</span>
          <Link
            href="/sales/radar"
            className="inline-flex min-h-11 items-center whitespace-nowrap font-bold underline underline-offset-4"
          >
            Xem toàn bộ danh bạ
          </Link>
        </div>
      )}

      <div
        className="[&_th]:text-sm [&_td]:text-base [&_td_p]:text-base [&_td_button]:text-base"
        aria-busy={leads.isFetching}
      >
        <DataTable
          density="compact"
          minWidth="100%"
          columns={columns}
          data={leads.data?.items ?? []}
          loading={leads.isPending}
          error={leads.isError ? radarError(leads.error) : null}
          onRetry={() => void leads.refetch()}
          getRowKey={(lead) => lead.id}
          onRowClick={leads.isPlaceholderData ? undefined : setSelected}
          rowClassName={() => (leads.isPlaceholderData ? "opacity-60" : "")}
          emptyState={{
            title: filtered
              ? "Không tìm thấy khách sạn phù hợp"
              : "Chưa có dữ liệu khách sạn",
            description: filtered
              ? "Thử đổi từ khóa, thị trường, trạng thái hoặc khoảng thời gian."
              : "Danh sách sẽ tự động hiển thị sau khi đồng bộ BigQuery.",
          }}
          toolbar={
            <div className="space-y-3">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_1fr]">
                <label className="text-sm font-semibold">
                  Tìm khách sạn
                  <input
                    type="search"
                    className={fieldStyle}
                    placeholder="Tên, địa chỉ hoặc số điện thoại"
                    value={search}
                    maxLength={120}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <label className="text-sm font-semibold">
                  Thị trường
                  <select
                    className={fieldStyle}
                    value={filters.market}
                    onChange={(event) => filter({ market: event.target.value })}
                  >
                    <option value="">Tất cả thị trường</option>
                    {markets.map((market) => (
                      <option key={market} value={market}>
                        {market}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-semibold">
                  Trạng thái
                  <select
                    className={fieldStyle}
                    value={filters.businessStatus}
                    onChange={(event) =>
                      filter({ businessStatus: event.target.value })
                    }
                  >
                    <option value="">Tất cả trạng thái</option>
                    {Object.entries(businessStatusOptions).map(
                      ([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label className="text-sm font-semibold">
                  Ghi nhận từ ngày
                  <input
                    type="date"
                    className={fieldStyle}
                    value={filters.firstSeenFrom}
                    max={filters.firstSeenTo || undefined}
                    onChange={(event) =>
                      filter({ firstSeenFrom: event.target.value })
                    }
                  />
                </label>
                <label className="text-sm font-semibold">
                  Đến ngày
                  <input
                    type="date"
                    className={fieldStyle}
                    value={filters.firstSeenTo}
                    min={filters.firstSeenFrom || undefined}
                    onChange={(event) =>
                      filter({ firstSeenTo: event.target.value })
                    }
                  />
                </label>
              </div>
              {filtered && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <RotateCcw className="size-3.5" aria-hidden />
                    Xóa bộ lọc
                  </button>
                </div>
              )}
            </div>
          }
          footer={
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                <label className="flex items-center gap-2 font-medium">
                  <span>Hiển thị</span>
                  <select
                    aria-label="Số dòng mỗi trang"
                    value={filters.limit}
                    disabled={leads.isFetching}
                    onChange={(event) =>
                      filter({ limit: Number(event.target.value) })
                    }
                    className="min-h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-800 focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {[25, 50, 100].map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
                <span role="status" className="font-medium text-slate-700">
                  {leads.isFetching
                    ? "Đang tải danh sách…"
                    : leads.isError
                      ? ""
                      : total === 0
                        ? "0 khách sạn"
                        : `${startItem.toLocaleString("vi-VN")}–${endItem.toLocaleString("vi-VN")} trên ${total.toLocaleString("vi-VN")} khách sạn`}
                </span>
              </div>

              {(pages > 1 || filters.page > 1) && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={`${pageBtnBase} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
                    disabled={leads.isFetching || filters.page <= 1}
                    onClick={() => goToPage(filters.page - 1)}
                  >
                    Trước
                  </button>

                  {pageRange.map((entry, idx) =>
                    entry === "ellipsis" ? (
                      <span
                        key={`ellipsis-${idx}`}
                        className="px-1.5 text-sm font-semibold text-slate-400"
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={entry}
                        type="button"
                        aria-current={entry === filters.page ? "page" : undefined}
                        disabled={leads.isFetching}
                        onClick={() => goToPage(entry)}
                        className={`${pageBtnBase} ${
                          entry === filters.page
                            ? "bg-emerald-600 text-white shadow-xs shadow-emerald-600/20 hover:bg-emerald-500"
                            : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {entry}
                      </button>
                    ),
                  )}

                  <button
                    type="button"
                    className={`${pageBtnBase} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
                    disabled={leads.isFetching || filters.page >= pages}
                    onClick={() => goToPage(filters.page + 1)}
                  >
                    Sau
                  </button>

                  <form
                    onSubmit={submitJump}
                    className="ml-1 flex items-center gap-1.5"
                  >
                    <input
                      type="number"
                      min={1}
                      max={pages}
                      inputMode="numeric"
                      aria-label="Đi tới trang"
                      placeholder="Trang…"
                      value={jumpInput}
                      onChange={(event) => setJumpInput(event.target.value)}
                      className="h-10 w-20 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus-visible:outline-2 focus-visible:outline-primary"
                    />
                    <button
                      type="submit"
                      disabled={leads.isFetching || !jumpInput.trim()}
                      className={`${pageBtnBase} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
                    >
                      Đi
                    </button>
                  </form>
                </div>
              )}
            </div>
          }
        />
      </div>
      {selected && (
        <LeadDialog lead={selected} onClose={() => setSelected(null)} />
      )}
    </section>
  );
}
