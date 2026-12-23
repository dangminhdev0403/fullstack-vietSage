"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ChevronRight, Radar, RefreshCw } from "lucide-react";

import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { assignee, followUpTime, markets, statusLabels } from "../i18n/vi";
import { useRadar } from "../queries/use-radar";
import type { RadarLead, RadarScope } from "../types/radar-contract";
import { LeadDialog, fieldStyle, radarError } from "./lead-dialog";

const statusStyle = {
  NEW: "vs-status-accepted",
  CLAIMED: "vs-status-progress",
  CONTACTED: "vs-status-progress",
  DEMO_BOOKED: "bg-primary-fixed text-on-primary-fixed",
  WON: "vs-status-done",
  CLOSED: "vs-status-pending",
};

const columns: DataTableColumn<RadarLead>[] = [
  {
    key: "hotelName",
    header: "Khách sạn",
    cell: (lead) => (
      <div className="space-y-1">
        <div className="break-words font-bold text-primary">
          {lead.hotelName}
        </div>
        <div className="text-sm text-on-surface-variant">{lead.market}</div>
      </div>
    ),
  },
  {
    key: "roomCount",
    header: "Số phòng",
    width: "hidden w-28 lg:table-cell",
    align: "center",
    cell: (lead) => lead.roomCount ?? "—",
  },
  {
    key: "status",
    header: "Trạng thái",
    width: "w-[44%] sm:w-48",
    cell: (lead) => (
      <span
        className={`inline-block rounded-full px-3 py-1 text-sm font-bold ${statusStyle[lead.status]}`}
      >
        {statusLabels[lead.status]}
      </span>
    ),
  },
  {
    key: "assignee",
    header: "Phụ trách",
    width: "hidden w-40 xl:table-cell",
    cell: (lead) => <span className="break-words">{assignee(lead)}</span>,
  },
  {
    key: "followUp",
    header: "Liên hệ tiếp",
    width: "hidden w-44 sm:table-cell",
    cell: (lead) => followUpTime(lead.nextFollowUpAt),
  },
  {
    key: "details",
    header: <span className="sr-only">Chi tiết</span>,
    width: "hidden w-14 lg:table-cell",
    cell: () => <ChevronRight aria-hidden className="size-5 text-primary" />,
  },
];

const actionStyle =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-4 text-base font-semibold text-primary hover:bg-primary-fixed focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50";

export function RadarWorkspace(scope: RadarScope) {
  const batchId = useSearchParams().get("batchId") ?? "";
  return (
    <RadarList
      key={JSON.stringify([scope.userId, scope.role, scope.canManage, batchId])}
      scope={scope}
      batchId={batchId}
    />
  );
}

function RadarList({ scope, batchId }: { scope: RadarScope; batchId: string }) {
  const { search, setSearch, filters, filter, goToPage, leads, change } =
    useRadar(scope, batchId);
  const [selected, setSelected] = useState<RadarLead | null>(null);
  const total = leads.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / filters.limit));
  const filtered = Boolean(filters.q || filters.market || filters.status);

  return (
    <section
      className="mx-auto max-w-[1200px] space-y-5 text-base text-on-surface"
      aria-labelledby="radar-title"
    >
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 font-bold text-secondary">
            <Radar className="size-5" aria-hidden /> VietRadar
          </p>
          <h1
            id="radar-title"
            className="mt-1 text-2xl font-bold text-primary sm:text-3xl"
          >
            Khách sạn tiềm năng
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
          <span>Đang xem đợt khách sạn trong liên kết</span>
          <Link
            href="/sales/radar"
            className="inline-flex min-h-11 items-center font-bold underline underline-offset-4"
          >
            Xem tất cả các đợt
          </Link>
        </div>
      )}

      <div
        className="[&_th]:text-sm [&_td]:text-base [&_td_p]:text-base [&_td_button]:text-base"
        aria-busy={leads.isFetching}
      >
        <DataTable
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
              : "Chưa có khách sạn",
            description: filtered
              ? "Thử đổi từ khóa, thị trường hoặc trạng thái."
              : "Danh sách sẽ hiển thị khi có khách sạn mới.",
          }}
          toolbar={
            <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_1fr_1fr]">
              <label className="font-semibold">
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
              <label className="font-semibold">
                Thị trường
                <select
                  className={fieldStyle}
                  value={filters.market}
                  onChange={(event) => filter({ market: event.target.value })}
                >
                  <option value="">Tất cả thị trường</option>
                  {markets.map((market) => (
                    <option key={market}>{market}</option>
                  ))}
                </select>
              </label>
              <label className="font-semibold">
                Trạng thái
                <select
                  className={fieldStyle}
                  value={filters.status}
                  onChange={(event) => filter({ status: event.target.value })}
                >
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(statusLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="font-medium">
                {leads.isFetching
                  ? "Đang tải danh sách…"
                  : leads.isError
                    ? ""
                    : `${total.toLocaleString("vi-VN")} khách sạn`}
              </p>
              {(pages > 1 || filters.page > 1) && (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    className={actionStyle}
                    disabled={leads.isFetching || filters.page <= 1}
                    onClick={() => goToPage(filters.page - 1)}
                  >
                    Trước
                  </button>
                  <span>
                    Trang {filters.page} / {Math.max(pages, filters.page)}
                  </span>
                  <button
                    className={actionStyle}
                    disabled={leads.isFetching || filters.page >= pages}
                    onClick={() => goToPage(filters.page + 1)}
                  >
                    Sau
                  </button>
                </div>
              )}
            </div>
          }
        />
      </div>
      {selected && (
        <LeadDialog
          lead={selected}
          canManage={scope.canManage}
          busy={change.isPending}
          error={change.isError ? radarError(change.error) : null}
          saved={change.isSuccess}
          onSubmit={(body) =>
            change.mutate({ id: selected.id, body }, { onSuccess: setSelected })
          }
          onClose={() => {
            change.reset();
            setSelected(null);
          }}
        />
      )}
    </section>
  );
}
