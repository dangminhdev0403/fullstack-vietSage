"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { showConfirmDialog } from "@/libs/swal";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { BookingSourceBadge } from "@/features/hotel-ops/components/booking-source-badge";
import { FOLIO_STATUSES, type BillingPage, type FolioListItem, type FolioStatus } from "@/features/billing/types/billing-contract";
import { formatDateTime, formatMoney } from "@/features/billing/utils/money";
import { VIETNAM_TIME_ZONE } from "@/libs/vietnam-temporal";

type BillingFolioTableClientProps = {
  hotelId: string;
  foliosPage: BillingPage<FolioListItem>;
  apiBasePath?: string;
  invoiceBasePath?: string;
};

const statusLabels: Record<FolioStatus, string> = {
  OPEN: "Đang mở",
  CHECKOUT_PENDING: "Chờ thanh toán",
  CLOSED: "Đã thanh toán",
  VOID: "Đã hủy",
};

function toDisplayStatus(status?: string) {
  return FOLIO_STATUSES.find((value) => value === status);
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      timeZone: VIETNAM_TIME_ZONE,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getFolioInvoiceId(folio: FolioListItem): string | null {
  return folio.invoiceId ?? folio.billId ?? folio.invoice?.id ?? null;
}

export function BillingFolioTableClient({
  hotelId,
  foliosPage,
  invoiceBasePath: _invoiceBasePath,
}: BillingFolioTableClientProps) {
  const folios = foliosPage.items;
  const page = foliosPage.page;
  const totalItems = foliosPage.total;
  const totalPages = Math.max(1, Math.ceil(totalItems / foliosPage.limit));

  const [selectedFolio, setSelectedFolio] = useState<FolioListItem | null>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const statusFilter = toDisplayStatus(searchParams?.get("folioStatus") ?? undefined) ?? "";
  const query = searchParams?.get("folioQuery") ?? "";
  const billingPath = `/owner/hotels/${encodeURIComponent(hotelId)}/billing`;

  function pageHref(nextPage: number) {
    const params = new URLSearchParams(searchParams?.toString());
    params.set("tab", "folios");
    params.set("folioPage", String(nextPage));
    return `${billingPath}?${params}`;
  }

  const totals = useMemo(() => {
    const serverSummary = foliosPage.summary;
    if (serverSummary) {
      return {
        totalFolios: serverSummary.totalFolios,
        openFolios: serverSummary.openFolios,
        closedFolios: serverSummary.closedFolios,
        totalValue: serverSummary.totalValue,
        collectedAmount: serverSummary.collectedAmount,
        outstandingAmount: serverSummary.outstandingAmount,
      };
    }
    return folios.reduce(
      (acc, folio) => {
        const val = Number(folio.total ?? 0);
        const paid = Number(folio.paidAmount ?? folio.invoice?.paidAmount ?? 0);
        const balance = Number(folio.balanceAmount ?? folio.invoice?.balanceAmount ?? Math.max(0, val - paid));
        acc.totalFolios += 1;
        acc.totalValue += val;
        acc.collectedAmount += paid;
        acc.outstandingAmount += balance;
        acc.openFolios += folio.status === "OPEN" ? 1 : 0;
        acc.closedFolios += toDisplayStatus(folio.status) === "CLOSED" ? 1 : 0;
        return acc;
      },
      {
        totalFolios: totalItems,
        openFolios: 0,
        closedFolios: 0,
        totalValue: 0,
        collectedAmount: 0,
        outstandingAmount: 0,
      },
    );
  }, [folios, foliosPage.summary, totalItems]);
  const summaryCurrency = folios[0]?.currency || "VND";

  function openFolio(folio: FolioListItem) {
    setSelectedFolio(folio);
  }

  function openFolioDetail(folio: FolioListItem) {
    openFolio(folio);
  }

  async function exportOrder(folio: FolioListItem) {
    const confirmation = await showConfirmDialog({
      icon: "question",
      title: "Xuất phiếu thanh toán?",
      text: `Xuất phiếu thanh toán cho hóa đơn ${folio.folioNumber ?? folio.id}.`,
      confirmText: "Đồng ý xuất",
      cancelText: "Hủy",
    });

    if (!confirmation.isConfirmed) return;

    openFolio(folio);
    window.requestAnimationFrame(() => {
      window.print();
    });
  }

  return (
    <>
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
        {/* Readonly Folio Metrics Strip Grouped Above Table */}
        <div className="border-b border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Metric label="Tổng giá trị hóa đơn" value={formatMoney(totals.totalValue, summaryCurrency)} icon="payments" />
            <Metric label="Đã thực thu" value={formatMoney(totals.collectedAmount, summaryCurrency)} tone="emerald" icon="account_balance_wallet" />
            <Metric label="Đang mở / Chưa thu" value={formatMoney(totals.outstandingAmount, summaryCurrency)} tone="amber" icon="hourglass_top" />
            <Metric label="Tổng hóa đơn" value={String(totals.totalFolios)} icon="receipt_long" />
            <Metric label="Đang mở" value={String(totals.openFolios)} tone="amber" icon="pending_actions" />
            <Metric label="Đã phát hành/đóng" value={String(totals.closedFolios)} tone="emerald" icon="task_alt" />
          </div>
        </div>

        <form
          key={`${query}:${statusFilter}`}
          className="flex flex-wrap items-stretch gap-3 border-b border-slate-100 bg-white p-4 sm:p-5"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const next = new URLSearchParams(searchParams?.toString());
            next.set("tab", "folios");
            next.delete("folioPage");
            for (const name of ["folioQuery", "folioStatus"]) {
              const value = String(form.get(name) ?? "").trim();
              if (value) next.set(name, value);
              else next.delete(name);
            }
            router.replace(`${billingPath}?${next}`, { scroll: false });
          }}
        >
          <input
            aria-label="Mã hóa đơn, phòng hoặc khách"
            name="folioQuery"
            defaultValue={query}
            maxLength={120}
            placeholder="Mã hóa đơn, phòng hoặc khách"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-base"
          />
          <select
            aria-label="Trạng thái hóa đơn"
            name="folioStatus"
            defaultValue={statusFilter}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-base"
          >
            <option value="">Mọi trạng thái</option>
            {FOLIO_STATUSES.map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}
          </select>
          <button type="submit" className="min-h-11 rounded-xl bg-emerald-700 px-4 text-base font-semibold text-white">
            Tìm
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-base">
            <thead className="border-b border-slate-200/80 bg-slate-50/90 text-sm font-extrabold uppercase tracking-wider text-slate-600 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-300">
              <tr>
                <th scope="col" className="px-3 py-3 sm:px-5">Hóa đơn</th>
                <th scope="col" className="hidden px-5 py-3 sm:table-cell">Phòng / Khách</th>
                <th scope="col" className="px-3 py-3 text-center">Trạng thái</th>
                <th scope="col" className="px-3 py-3 text-right sm:px-5">Tổng tiền</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {folios.map((folio) => {
                const paid = Number(folio.paidAmount ?? folio.invoice?.paidAmount ?? 0);
                const balance = Number(folio.balanceAmount ?? folio.invoice?.balanceAmount ?? 0);
                const hasDebtor = Boolean(folio.debtor);

                return (
                  <tr
                    key={folio.id}
                    tabIndex={0}
                    onClick={(e) => {
                      const target = e.target as HTMLElement | null;
                      if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                        return;
                      }
                      openFolioDetail(folio);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        const target = e.target as HTMLElement | null;
                        if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                          return;
                        }
                        e.preventDefault();
                        openFolioDetail(folio);
                      }
                    }}
                    className="cursor-pointer transition-colors hover:bg-emerald-50/50 dark:hover:bg-slate-800/50 focus-visible:outline-2 focus-visible:outline-emerald-700"
                  >
                    <td className="px-3 py-3 align-middle sm:px-5">
                      <button
                        type="button"
                        className="min-h-11 break-all text-left font-semibold text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
                        onClick={() => openFolioDetail(folio)}
                      >
                        {folio.folioNumber || "Chi tiết hóa đơn"}
                      </button>
                      <div className="text-sm text-slate-600 sm:hidden">
                        {folio.room?.roomNumber ? `Phòng ${folio.room.roomNumber} · ` : ""}
                        {folio.stay?.guestDisplayName ?? folio.stay?.guestNameSnapshot ?? "Khách lưu trú"}
                      </div>
                    </td>
                    <td className="hidden px-5 py-3 align-middle sm:table-cell">
                      <div className="font-semibold">Phòng {folio.room?.roomNumber ?? "—"}</div>
                      <div className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
                        <span>{folio.stay?.guestDisplayName ?? folio.stay?.guestNameSnapshot ?? "Khách lưu trú"}</span>
                        <BookingSourceBadge
                          bookingChannel={
                            folio.bookingChannel ??
                            folio.stay?.bookingChannel ??
                            folio.stay?.reservation?.bookingChannel
                          }
                        />
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center align-middle">
                      <StatusBadge status={folio.status} />
                    </td>
                    <td className="px-5 py-4 text-right align-middle">
                      <div className="font-mono text-sm font-black tabular-nums whitespace-nowrap text-slate-900 dark:text-white">
                        {formatMoney(folio.total, folio.currency)}
                      </div>
                      {balance > 0 ? (
                        <div className="text-sm font-semibold tabular-nums whitespace-nowrap text-amber-700 dark:text-amber-400">
                          {hasDebtor ? "Ghi nợ" : "Còn thiếu"}: {formatMoney(balance, folio.currency)}
                        </div>
                      ) : paid > 0 ? (
                        <div className="text-sm font-semibold tabular-nums whitespace-nowrap text-emerald-700 dark:text-emerald-400">
                          Đã thu đủ
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {folios.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500 space-y-2">
              <div className="text-3xl">📋</div>
              <div className="font-medium text-pretty">Không tìm thấy hóa đơn lưu trú phù hợp.</div>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--outline-variant)] bg-slate-50/50 p-4 text-sm font-semibold text-slate-600 dark:bg-slate-900/50 dark:text-slate-400">
          <div>
            Trang <span className="font-bold text-slate-900 dark:text-white">{page}</span> / <span className="font-bold text-slate-900 dark:text-white">{totalPages}</span> ({totalItems} hóa đơn)
          </div>
          <div className="flex items-center gap-2">
            {page > 1 ? (
              <Link
                href={pageHref(page - 1)}
                scroll={false}
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 whitespace-nowrap shadow-sm transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200"
              >
                Trang trước
              </Link>
            ) : (
              <span className="inline-flex items-center justify-center rounded-xl border border-slate-100 bg-slate-100 px-3 py-1.5 text-sm font-bold text-slate-400 whitespace-nowrap cursor-not-allowed dark:border-slate-800/40 dark:bg-slate-800/40 dark:text-slate-600">
                Trang trước
              </span>
            )}
            {page < totalPages ? (
              <Link
                href={pageHref(page + 1)}
                scroll={false}
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 whitespace-nowrap shadow-sm transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200"
              >
                Trang sau
              </Link>
            ) : (
              <span className="inline-flex items-center justify-center rounded-xl border border-slate-100 bg-slate-100 px-3 py-1.5 text-sm font-bold text-slate-400 whitespace-nowrap cursor-not-allowed dark:border-slate-800/40 dark:bg-slate-800/40 dark:text-slate-600">
                Trang sau
              </span>
            )}
          </div>
        </div>
      </section>

      {selectedFolio ? (
        <FolioModal
          folio={selectedFolio}
          onClose={() => setSelectedFolio(null)}
          onExportOrder={() => exportOrder(selectedFolio)}
        />
      ) : null}
    </>
  );
}

function Metric({
  label,
  value,
  tone = "primary",
  icon,
}: {
  label: string;
  value: string;
  tone?: "primary" | "amber" | "emerald" | "cyan";
  icon?: string;
}) {
  const toneClass =
    tone === "amber"
      ? "bg-amber-50/90 border-amber-200/80 text-amber-950"
      : tone === "emerald" || tone === "cyan"
      ? "bg-emerald-50/90 border-emerald-200/80 text-emerald-950"
      : "bg-white/90 border-slate-200/80 text-slate-900";

  const numClass =
    tone === "amber"
      ? "text-amber-700"
      : tone === "emerald" || tone === "cyan"
      ? "text-emerald-700"
      : "text-slate-900";

  return (
    <div className={`flex flex-col justify-between rounded-xl border p-3.5 sm:p-4 shadow-2xs min-w-0 ${toneClass}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-semibold uppercase tracking-wider text-balance">{label}</div>
        {icon ? <VsIcon name={icon} className="shrink-0 text-base opacity-60" /> : null}
      </div>
      <div className={`mt-1.5 text-lg sm:text-xl font-extrabold tabular-nums tracking-tight break-words ${numClass}`}>{value}</div>
    </div>
  );
}

function StatusBadge({ status }: { status?: string }) {
  const displayStatus = toDisplayStatus(status);
  const tone =
    displayStatus === "OPEN"
      ? "bg-emerald-100 text-emerald-800 border border-emerald-200/60"
      : "bg-slate-100 text-slate-700 border border-slate-200/60";

  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-sm font-bold whitespace-nowrap ${tone}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${displayStatus === "OPEN" ? "bg-emerald-600 animate-pulse" : "bg-slate-400"}`} />
      <span>{displayStatus ? statusLabels[displayStatus] : "Chưa xác định"}</span>
    </span>
  );
}

function FolioModal({
  folio,
  onClose,
  onExportOrder,
}: {
  folio: FolioListItem;
  onClose: () => void;
  onExportOrder: () => void;
}) {
  const status = toDisplayStatus(folio.status);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-[2rem] bg-white shadow-2xl">
        <div className="relative overflow-hidden bg-[linear-gradient(135deg,#0f766e_0%,#f97316_100%)] p-6 text-white">
          <div className="absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/20 blur-2xl" />
          <div className="relative flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-black uppercase tracking-[0.24em] text-white/80">Chi tiết hóa đơn lưu trú</p>
              <h2 className="mt-2 text-3xl font-black text-balance">{folio.folioNumber ?? folio.id}</h2>
              <p className="mt-1 text-sm text-white/80 text-pretty">
                Phòng {folio.room?.roomNumber ?? "-"} · {folio.stay?.guestNameSnapshot ?? "Khách lưu trú"}
              </p>
            </div>
            <button type="button" onClick={onClose} className="rounded-full bg-white/15 px-4 py-2 text-sm font-black text-white whitespace-nowrap hover:bg-white/25">
              Đóng
            </button>
          </div>
        </div>

        <div className="grid gap-4 p-6 md:grid-cols-3">
          <Info label="Trạng thái" value={status ? statusLabels[status] : "Chưa xác định"} />
          <Info label="Người trả" value={folio.debtor?.debtorName ?? folio.stay?.guestDisplayName ?? "Khách lẻ"} />
          <Info label="Lưu trú" value={folio.stayDates?.checkIn
            ? `${formatShortDate(folio.stayDates.checkIn)} – ${formatShortDate(folio.stayDates.checkOut)}`
            : "—"} />
          <Info label="Mở lúc" value={formatDateTime(folio.openedAt ?? folio.createdAt)} />
          <Info label="Tổng" value={formatMoney(folio.total, folio.currency)} strong />
          <Info label="Tạm tính" value={formatMoney(folio.subtotal, folio.currency)} />
          <Info label="Thuế" value={formatMoney(folio.tax, folio.currency)} />
          <Info label="Giảm giá" value={formatMoney(folio.discount, folio.currency)} />
        </div>

        <div className="space-y-4 border-t border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--on-surface-variant)] text-pretty">
              Thông tin đối soát doanh thu chi tiết cho hóa đơn lưu trú.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onExportOrder}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--outline-variant)] bg-white px-4 text-sm font-black text-[var(--primary)] whitespace-nowrap"
              >
                Xuất phiếu thanh toán
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Info({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-2xl border border-[var(--outline-variant)] bg-white p-4 shadow-sm">
      <div className="text-sm font-black uppercase tracking-[0.16em] text-[var(--on-surface-variant)]">{label}</div>
      <div className={`mt-2 ${strong ? "text-2xl font-black text-[var(--primary)]" : "text-lg font-bold text-[var(--on-surface)]"}`}>{value}</div>
    </div>
  );
}
