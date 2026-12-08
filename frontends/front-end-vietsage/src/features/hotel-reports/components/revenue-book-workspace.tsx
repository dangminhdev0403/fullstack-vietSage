"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";
import { HttpError } from "@/core/http/http-error";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import { useRevenueBook } from "../hooks/use-revenue-book";
import { useRevenueBookCustomStore } from "../store/revenue-book-custom-store";
import type {
  RevenueBook,
  RevenueBookCategoryFilter,
  RevenueBookEntry,
  RevenueBookQuery,
  RevenueBookSource,
  RevenuePaymentMethod,
  RevenueSettlementStatus,
} from "../types/revenue-book-contract";
import {
  ReportsGroupSegmentedBar,
  ReportsPrimaryMobileNav,
  ReportsWorkspaceHeader,
  type ReportQuickRange,
} from "./reports-navigation-bars";
import { addMoney, otherServiceAmount } from "../utils/revenue-book-export";
import { RevenueBookDialog } from "./revenue-book-dialog";
import { RevenueBookSpreadsheet } from "./revenue-book-spreadsheet";
import {
  RevenueEntryDialog,
  REVENUE_METHODS,
  revenueButtonClass,
  revenueInputClass,
  revenuePrimaryClass,
} from "./revenue-entry-dialog";

function money(amount: number, currency = "VND") {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency,
    minimumFractionDigits: currency === "VND" ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
function formatDateVi(value?: string) {
  if (!value) return "—";
  const parts = value.split("-");
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}
function errorMessage(error: unknown) {
  if (error instanceof HttpError && error.status >= 500)
    return "Không thể tải hoặc lưu sổ doanh thu. Vui lòng thử lại sau.";
  return error instanceof Error
    ? error.message
    : "Không thể thực hiện thao tác. Vui lòng thử lại.";
}
const sourceLabels: Record<RevenueBookSource, string> = {
  FOLIO: "Hóa đơn tự động",
  MANUAL: "Bổ sung",
  DEPOSIT: "Tiền cọc",
  RECEIVABLE: "Công nợ",
};

const CATEGORY_FILTER_OPTIONS: ReadonlyArray<{
  value: "" | RevenueBookCategoryFilter;
  label: string;
}> = [
  { value: "", label: "Tất cả" },
  { value: "ROOM", label: "Tiền phòng" },
  { value: "CHANNEL", label: "Doanh thu kênh bán" },
  { value: "MINIBAR", label: "Minibar" },
  { value: "LAUNDRY", label: "Giặt ủi" },
  { value: "OTHER", label: "Dịch vụ khác" },
];

const PAYMENT_METHOD_FILTER_OPTIONS: ReadonlyArray<{
  value: "" | RevenuePaymentMethod;
  label: string;
}> = [
  { value: "", label: "Tất cả" },
  { value: "CASH", label: "Tiền mặt" },
  { value: "BANK_TRANSFER", label: "Chuyển khoản" },
  { value: "OTHER", label: "Khác" },
];

const SOURCE_FILTER_OPTIONS: ReadonlyArray<{
  value: "" | RevenueBookSource;
  label: string;
}> = [
  { value: "", label: "Tất cả" },
  { value: "FOLIO", label: "Hóa đơn tự động" },
  { value: "MANUAL", label: "Bổ sung" },
  { value: "DEPOSIT", label: "Tiền cọc" },
  { value: "RECEIVABLE", label: "Công nợ" },
];

const SETTLEMENT_FILTER_OPTIONS: ReadonlyArray<{
  value: "" | RevenueSettlementStatus;
  label: string;
}> = [
  { value: "", label: "Tất cả" },
  { value: "SETTLED", label: "Đã quyết toán" },
  { value: "UNPAID", label: "Còn phải thu" },
  { value: "OVERPAID", label: "Trả trước · Dư cọc" },
];

function parseFilterParam<T extends string>(
  raw: string | null,
  options: ReadonlyArray<{ value: "" | T }>,
): T | undefined {
  if (!raw) return undefined;
  return options.some((opt) => opt.value === raw) ? (raw as T) : undefined;
}

function resolveQuickRangeDates(range: ReportQuickRange): {
  from: string;
  to: string;
} {
  const today = Temporal.Now.plainDateISO("Asia/Ho_Chi_Minh");
  if (range === "7d") {
    return {
      from: today.subtract({ days: 6 }).toString(),
      to: today.toString(),
    };
  }
  if (range === "last_month") {
    const prevMonth = today.subtract({ months: 1 });
    return {
      from: prevMonth.with({ day: 1 }).toString(),
      to: prevMonth.with({ day: prevMonth.daysInMonth }).toString(),
    };
  }
  if (range === "this_year") {
    return {
      from: today.with({ month: 1, day: 1 }).toString(),
      to: today.toString(),
    };
  }
  return {
    from: today.with({ day: 1 }).toString(),
    to: today.toString(),
  };
}

function nextYearMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  return `${nextY}-${String(nextM).padStart(2, "0")}`;
}

function formatMonthLabel(ym: string): string {
  const [year, month] = ym.split("-");
  return year && month ? `${month}/${year}` : ym;
}

export function RevenueBookWorkspace({ hotelId }: { hotelId: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const queryInput = useMemo<RevenueBookQuery>(
    () => ({
      from: params.get("from") || undefined,
      to: params.get("to") || undefined,
      category: parseFilterParam(
        params.get("category"),
        CATEGORY_FILTER_OPTIONS,
      ),
      serviceCategoryId: params.get("serviceCategoryId") || undefined,
      paymentMethod: parseFilterParam(
        params.get("paymentMethod"),
        PAYMENT_METHOD_FILTER_OPTIONS,
      ),
      source: parseFilterParam(params.get("source"), SOURCE_FILTER_OPTIONS),
      settlementStatus: parseFilterParam(
        params.get("settlementStatus"),
        SETTLEMENT_FILTER_OPTIONS,
      ),
    }),
    [params],
  );
  const query = useRevenueBook(hotelId, queryInput);
  const showChannelRevenue = useRevenueBookCustomStore((state) =>
    Boolean(state.showChannelRevenueByHotel[hotelId]),
  );
  const hiddenServiceCategoryIds = useRevenueBookCustomStore(
    (state) => state.hiddenServiceCategoryIdsByHotel[hotelId],
  );
  const book = query.data;
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const rangeKey = `${queryInput.from ?? ""}:${queryInput.to ?? ""}`;
  const [previousRangeKey, setPreviousRangeKey] = useState(rangeKey);
  if (previousRangeKey !== rangeKey) {
    setPreviousRangeKey(rangeKey);
    setFrom(null);
    setTo(null);
  }
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<{
    mode: "create" | "edit" | "collect";
    entry?: RevenueBookEntry;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [rangeError, setRangeError] = useState("");
  const selected = book?.entries.find((entry) => entry.id === selectedId);
  const currency = book?.currency ?? "VND";
  const navFrom = queryInput.from ?? book?.from;
  const navTo = queryInput.to ?? book?.to;
  const effectiveFrom = from ?? queryInput.from ?? book?.from ?? "";
  const effectiveTo = to ?? queryInput.to ?? book?.to ?? "";
  const activeQuickRange = useMemo<ReportQuickRange | null>(() => {
    const currentFrom = queryInput.from ?? book?.from;
    const currentTo = queryInput.to ?? book?.to;
    if (!currentFrom || !currentTo) return null;
    for (const key of ["7d", "this_month", "last_month", "this_year"] as const) {
      const candidate = resolveQuickRangeDates(key);
      if (candidate.from === currentFrom && candidate.to === currentTo) {
        return key;
      }
    }
    return null;
  }, [queryInput.from, queryInput.to, book?.from, book?.to]);

  const activeFilterSummary = useMemo(() => {
    const labels: string[] = [];
    if (queryInput.serviceCategoryId) {
      const catLabel = book?.serviceCategories?.find(
        (cat) => cat.id === queryInput.serviceCategoryId,
      )?.name;
      labels.push(`Nhóm dịch vụ: ${catLabel ?? queryInput.serviceCategoryId}`);
    } else if (queryInput.category) {
      const label = CATEGORY_FILTER_OPTIONS.find(
        (opt) => opt.value === queryInput.category,
      )?.label;
      if (label) labels.push(`Loại: ${label}`);
    }
    if (queryInput.paymentMethod) {
      const label = PAYMENT_METHOD_FILTER_OPTIONS.find(
        (opt) => opt.value === queryInput.paymentMethod,
      )?.label;
      if (label) labels.push(`Kênh TT: ${label}`);
    }
    if (queryInput.source) {
      const label = SOURCE_FILTER_OPTIONS.find(
        (opt) => opt.value === queryInput.source,
      )?.label;
      if (label) labels.push(`Nguồn: ${label}`);
    }
    if (queryInput.settlementStatus) {
      const label = SETTLEMENT_FILTER_OPTIONS.find(
        (opt) => opt.value === queryInput.settlementStatus,
      )?.label;
      if (label) labels.push(`Quyết toán: ${label}`);
    }
    return labels;
  }, [
    book?.serviceCategories,
    queryInput.category,
    queryInput.serviceCategoryId,
    queryInput.paymentMethod,
    queryInput.source,
    queryInput.settlementStatus,
  ]);
  const hasActiveServerFilters = activeFilterSummary.length > 0;

  function updateCategoryFilter(value: string) {
    const next = new URLSearchParams(params.toString());
    next.set("tab", "book");
    next.delete("category");
    next.delete("serviceCategoryId");
    if (value.startsWith("svc:")) {
      next.set("serviceCategoryId", value.slice(4));
    } else if (value) {
      next.set("category", value);
    }
    setSelectedId(null);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  function updateServerFilter(
    key: "category" | "paymentMethod" | "source" | "settlementStatus",
    value: string,
  ) {
    const next = new URLSearchParams(params.toString());
    next.set("tab", "book");
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    setSelectedId(null);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  function clearServerFilters() {
    const next = new URLSearchParams(params.toString());
    next.set("tab", "book");
    next.delete("category");
    next.delete("serviceCategoryId");
    next.delete("paymentMethod");
    next.delete("source");
    next.delete("settlementStatus");
    setSelectedId(null);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  function applyQuickRange(range: ReportQuickRange) {
    const { from: nextFrom, to: nextTo } = resolveQuickRangeDates(range);
    setRangeError("");
    setFrom(null);
    setTo(null);
    const next = new URLSearchParams(params.toString());
    next.set("tab", "book");
    next.set("range", range);
    next.set("from", nextFrom);
    next.set("to", nextTo);
    setSelectedId(null);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  function applyRange(event: FormEvent) {
    event.preventDefault();
    const nextFrom = from ?? book?.from ?? queryInput.from ?? "";
    const nextTo = to ?? book?.to ?? queryInput.to ?? "";
    if (!nextFrom || !nextTo || nextFrom > nextTo) {
      setRangeError("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
      return;
    }
    setRangeError("");
    const next = new URLSearchParams(params.toString());
    next.set("tab", "book");
    next.delete("range");
    next.set("from", nextFrom);
    next.set("to", nextTo);
    setSelectedId(null);
    router.replace(`${pathname}?${next}`, { scroll: false });
  }
  async function download() {
    if (!book || exporting) return;
    try {
      setExporting(true);
      const { exportRevenueBook } =
        await import("../utils/revenue-book-export");
      exportRevenueBook(book, {
        showChannelRevenue,
        hiddenServiceCategoryIds,
      });
    } catch (error) {
      await showErrorAlert("Không thể xuất Excel", errorMessage(error));
    } finally {
      setExporting(false);
    }
  }
  async function cancelEntry(entry: RevenueBookEntry, reason: string) {
    setSelectedId(null);
    const confirmation = await showConfirmDialog({
      title: "Hủy khoản bổ sung",
      confirmText: "Hủy khoản",
      cancelText: "Giữ lại",
      confirmVariant: "danger",
      details: [
        { label: "Khoản phát sinh", value: entry.description },
        { label: "Số tiền", value: money(entry.amount ?? 0, currency) },
        { label: "Lý do", value: reason },
      ],
    });
    if (!confirmation.isConfirmed) return;
    try {
      await query.voidEntry(entry.id, { reason, version: entry.version! });
      await showSuccessAlert(
        "Đã hủy khoản bổ sung",
        "Lịch sử khoản phát sinh được giữ lại.",
      );
    } catch (error) {
      await showErrorAlert("Không thể hủy khoản", errorMessage(error));
    }
  }
  async function appendAccountNote(entry: RevenueBookEntry, addition: string) {
    const current = entry.notes?.trim() ?? "";
    if (current.includes(addition)) return;
    const nextNote = current ? `${current} · ${addition}` : addition;
    await query.updateNote(
      entry.id,
      nextNote,
      entry.roomId,
      entry.notes ?? null,
    );
  }
  async function handleDeferDebt(entry: RevenueBookEntry) {
    if (!book) return;
    const sourceMonth = book.to.slice(0, 7);
    const targetMonth = nextYearMonth(sourceMonth);
    const amount = Math.max(0, entry.carryForwardBalance ?? entry.closingBalance);
    if (amount <= 0) return;
    const confirmation = await showConfirmDialog({
      title: `Chuyển công nợ sang tháng ${formatMonthLabel(targetMonth)}`,
      confirmText: `Chuyển sang ${formatMonthLabel(targetMonth)}`,
      cancelText: "Hủy",
      details: [
        { label: "Khoản công nợ", value: entry.description },
        { label: "Phòng", value: entry.roomNumber || "Không gắn phòng" },
        { label: "Số tiền chuyển", value: money(amount, currency) },
      ],
    });
    if (!confirmation.isConfirmed) return;
    try {
      await query.deferDebt({
        accountKey: entry.id,
        sourceMonth,
        targetMonth,
        amount,
        roomId: entry.roomId,
      });
      await appendAccountNote(
        entry,
        `Chuyển công nợ sang T${formatMonthLabel(targetMonth)}`,
      );
      setSelectedId(null);
      await showSuccessAlert(
        `Đã chuyển công nợ sang tháng ${formatMonthLabel(targetMonth)}`,
        `${entry.description} (${money(amount, currency)})`,
      );
    } catch (error) {
      await showErrorAlert("Không thể chuyển công nợ", errorMessage(error));
    }
  }
  async function handleSettleReceivable(entry: RevenueBookEntry) {
    if (!book || !entry.receivableId) return;
    const amount = Math.max(0, entry.carryForwardBalance ?? entry.closingBalance);
    if (amount <= 0) return;
    const confirmation = await showConfirmDialog({
      title: "Xác nhận tất toán công nợ",
      confirmText: "Tất toán ngay",
      cancelText: "Hủy",
      details: [
        { label: "Diễn giải", value: entry.description },
        { label: "Phòng", value: entry.roomNumber || "Không gắn phòng" },
        { label: "Chứng từ", value: entry.documentNumber || "—" },
        { label: "Số tiền tất toán", value: money(amount, currency) },
      ],
    });
    if (!confirmation.isConfirmed) return;
    try {
      await query.collectReceivable(entry.receivableId, {
        collectedAmount: amount,
        paymentMethod: "CASH",
      });
      await appendAccountNote(entry, "Đã tất toán công nợ");
      setSelectedId(null);
      await showSuccessAlert(
        "Đã tất toán công nợ",
        `${entry.description} (${money(amount, currency)})`,
      );
    } catch (error) {
      await showErrorAlert("Không thể tất toán công nợ", errorMessage(error));
    }
  }
  async function handleCancelDeferDebt(entry: RevenueBookEntry) {
    if (!book) return;
    const sourceMonth = book.to.slice(0, 7);
    try {
      await query.cancelDeferDebt({
        accountKey: entry.id,
        sourceMonth,
      });
      setSelectedId(null);
      await showSuccessAlert("Đã hủy chuyển công nợ", entry.description);
    } catch (error) {
      await showErrorAlert("Không thể hủy chuyển công nợ", errorMessage(error));
    }
  }

  async function handleUpdateNote(
    accountKey: string,
    notes: string,
    roomId?: string | null,
    expectedPriorNote?: string | null,
  ) {
    try {
      await query.updateNote(accountKey, notes, roomId, expectedPriorNote);
    } catch (error) {
      await showErrorAlert("Không thể lưu ghi chú", errorMessage(error));
      await query.refetch();
    }
  }
  async function handleUpdateDescription(
    entry: RevenueBookEntry,
    description: string,
  ) {
    if (
      entry.source !== "MANUAL" ||
      typeof entry.version !== "number" ||
      !entry.category ||
      typeof entry.amount !== "number"
    ) {
      return;
    }
    try {
      await query.updateEntry(entry.id, {
        date: entry.date,
        description,
        category: entry.category as "ROOM" | "MINIBAR" | "LAUNDRY" | "OTHER",
        amount: entry.amount,
        roomId: entry.roomId ?? null,
        documentNumber: entry.documentNumber ?? null,
        notes: entry.notes ?? null,
        version: entry.version,
      });
    } catch (error) {
      await showErrorAlert("Không thể cập nhật diễn giải", errorMessage(error));
      await query.refetch();
    }
  }
  return (
    <section className="space-y-5">
      {book && (
        <div className="hidden border-b-2 border-slate-900 pb-4 print:block">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                {book.hotelName}
              </p>
              <h1 className="text-2xl font-bold text-slate-900 text-balance">
                Sổ doanh thu
              </h1>
            </div>
            <p className="text-sm font-semibold text-slate-800 tabular-nums">
              Kỳ báo cáo: {formatDateVi(book.from)} – {formatDateVi(book.to)}
            </p>
          </div>
          <p className="mt-1.5 text-sm text-slate-700 text-pretty">
            Bộ lọc áp dụng:{" "}
            <strong className="font-semibold text-slate-900">
              {hasActiveServerFilters
                ? activeFilterSummary.join(" · ")
                : "Toàn bộ bút toán trong kỳ"}
            </strong>
          </p>
          <dl className="mt-3 grid grid-cols-3 gap-4 border-t border-slate-200 pt-3 text-sm">
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-600">
                Tổng phát sinh trong kỳ
              </dt>
              <dd className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {money(book.summary.revenueTotal, currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-600">
                Đã thu trong kỳ
              </dt>
              <dd className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {money(book.summary.collectedTotal, currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-600">
                Số dư cuối kỳ
              </dt>
              <dd className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {money(book.summary.closingBalance, currency)}
              </dd>
            </div>
          </dl>
        </div>
      )}

      <ReportsWorkspaceHeader
        title="Sổ doanh thu"
        hotelName={book?.hotelName}
        periodLabel={
          navFrom && navTo
            ? `${formatDateVi(navFrom)} – ${formatDateVi(navTo)}`
            : undefined
        }
        isUpdating={query.isFetching && !query.isPending}
        activeRange={activeQuickRange}
        onSelectRange={applyQuickRange}
        fromValue={effectiveFrom}
        toValue={effectiveTo}
        onFromChange={setFrom}
        onToChange={setTo}
        onSubmitCustomRange={applyRange}
        isSubmitting={query.isFetching}
        extraFilterAction={
          <button
            type="button"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            aria-label="Cập nhật sổ doanh thu"
            title="Cập nhật dữ liệu"
          >
            <VsIcon name="refresh" className="text-lg" />
          </button>
        }
        actions={
          <>
            <button
              type="button"
              disabled={!book || query.isFetching}
              onClick={() => window.print()}
              className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              <VsIcon name="print" className="text-lg" />
              In / Xuất PDF
            </button>
            <button
              type="button"
              disabled={!book || query.isFetching || exporting}
              onClick={() => void download()}
              className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              <VsIcon name="download" className="text-lg" />
              {exporting ? "Đang xuất…" : "Xuất Excel"}
            </button>
            {book?.canManage && (
              <button
                type="button"
                disabled={query.busy || query.isFetching}
                onClick={() => setEditor({ mode: "create" })}
                className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                <VsIcon name="add" className="text-lg" />
                Thêm khoản phát sinh
              </button>
            )}
          </>
        }
      />

      <ReportsPrimaryMobileNav
        activeTab="book"
        pathname={pathname}
        from={navFrom}
        to={navTo}
      />
      <ReportsGroupSegmentedBar
        activeTab="book"
        pathname={pathname}
        from={navFrom}
        to={navTo}
      />

      {/* Server-Backed Filter Bar */}
      <section
        aria-label="Bộ lọc sổ doanh thu"
        className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs print:hidden"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1">
            <span className="block text-sm font-medium text-slate-700">
              Loại doanh thu
            </span>
            <select
              value={
                queryInput.serviceCategoryId
                  ? `svc:${queryInput.serviceCategoryId}`
                  : (queryInput.category ?? "")
              }
              disabled={query.isFetching}
              onChange={(event) => updateCategoryFilter(event.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-600/20 disabled:bg-slate-100"
            >
              <option value="">Tất cả</option>
              <option value="ROOM">Tiền phòng</option>
              <option value="CHANNEL">Doanh thu kênh bán</option>
              {(book?.serviceCategories ?? []).map((cat) => (
                <option key={cat.id} value={`svc:${cat.id}`}>
                  {cat.name}
                </option>
              ))}
              <option value="OTHER">Dịch vụ khác</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-sm font-medium text-slate-700">
              Kênh thanh toán
            </span>
            <select
              value={queryInput.paymentMethod ?? ""}
              disabled={query.isFetching}
              onChange={(event) =>
                updateServerFilter("paymentMethod", event.target.value)
              }
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-600/20 disabled:bg-slate-100"
            >
              {PAYMENT_METHOD_FILTER_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-sm font-medium text-slate-700">
              Nguồn chứng từ
            </span>
            <select
              value={queryInput.source ?? ""}
              disabled={query.isFetching}
              onChange={(event) =>
                updateServerFilter("source", event.target.value)
              }
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-600/20 disabled:bg-slate-100"
            >
              {SOURCE_FILTER_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-sm font-medium text-slate-700">
              Quyết toán
            </span>
            <select
              value={queryInput.settlementStatus ?? ""}
              disabled={query.isFetching}
              onChange={(event) =>
                updateServerFilter("settlementStatus", event.target.value)
              }
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-600/20 disabled:bg-slate-100"
            >
              {SETTLEMENT_FILTER_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {hasActiveServerFilters && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs font-semibold text-emerald-800 whitespace-nowrap">
              Đang lọc: {activeFilterSummary.join(" · ")}
            </span>
            <button
              type="button"
              disabled={query.isFetching}
              onClick={clearServerFilters}
              className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50"
            >
              <VsIcon name="filter_alt_off" className="text-base" />
              Xóa bộ lọc
            </button>
          </div>
        )}
      </section>

      {rangeError && (
        <p role="alert" className="text-base text-red-700 text-pretty">
          {rangeError}
        </p>
      )}
      {query.isPending && (
        <p
          role="status"
          className="py-10 text-base text-[var(--on-surface-variant)]"
        >
          Đang tải sổ doanh thu…
        </p>
      )}
      {query.isError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-base text-red-800"
        >
          <p className="text-pretty">{errorMessage(query.error)}</p>
          <button
            type="button"
            onClick={() => void query.refetch()}
            className={`${revenueButtonClass} mt-3`}
          >
            Thử lại
          </button>
        </div>
      )}
      {book && !query.isError && (
        <>
          {/* Executive Stat Summary (Compact DL) */}
          <dl
            aria-label="Tổng hợp sổ doanh thu toàn kỳ"
            className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200/90 bg-white shadow-xs sm:grid-cols-3 sm:divide-y-0 sm:divide-x print:hidden"
          >
            {/* Stat 1: Doanh thu phát sinh */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-3 py-2 sm:block sm:py-1">
              <dt className="text-sm font-medium text-slate-600">
                Phát sinh toàn kỳ
              </dt>
              <dd className="text-lg font-bold tracking-tight text-slate-900 tabular-nums sm:mt-0.5 sm:text-xl">
                {money(book.summary.revenueTotal, currency)}
              </dd>
            </div>

            {/* Stat 2: Đã thu trong kỳ */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-3 py-2 sm:block sm:py-1">
              <dt className="text-sm font-medium text-slate-600">
                Đã thu toàn kỳ
              </dt>
              <dd className="text-lg font-bold tracking-tight text-emerald-700 tabular-nums sm:mt-0.5 sm:text-xl">
                <span>{money(book.summary.collectedTotal, currency)}</span>
                {(book.summary.refundTotal ?? 0) > 0 && (
                  <span className="block text-xs font-normal text-sky-700">
                    KS đã trả lại: {money(book.summary.refundTotal ?? 0, currency)}
                  </span>
                )}
              </dd>
            </div>

            {/* Stat 3: Số dư cuối kỳ */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-3 py-2 sm:block sm:py-1">
              <dt className="text-sm font-medium text-slate-600">
                Số dư công nợ cuối kỳ
              </dt>
              <dd
                className={`text-lg font-bold tracking-tight tabular-nums sm:mt-0.5 sm:text-xl ${
                  book.summary.closingBalance < 0
                    ? "text-amber-800"
                    : "text-slate-900"
                }`}
              >
                <span>{money(book.summary.closingBalance, currency)}</span>
                {(() => {
                  const customerDebt = book.entries.reduce(
                    (sum, item) =>
                      item.closingBalance > 0
                        ? addMoney(sum, item.closingBalance)
                        : sum,
                    0,
                  );
                  const hotelOwed = book.entries.reduce(
                    (sum, item) =>
                      item.closingBalance < 0
                        ? addMoney(sum, Math.abs(item.closingBalance))
                        : sum,
                    0,
                  );
                  if (hotelOwed <= 0) return null;
                  return (
                    <span className="block text-xs font-normal text-amber-700">
                      {customerDebt > 0
                        ? `Khách nợ: ${money(customerDebt, currency)} · KS nợ khách: ${money(hotelOwed, currency)}`
                        : "Khách trả trước hoặc dư đặt cọc"}
                    </span>
                  );
                })()}
              </dd>
            </div>
          </dl>

          <RevenueBookSpreadsheet
            book={book}
            currency={currency}
            filter={filter}
            onFilterChange={setFilter}
            canManage={Boolean(book.canManage)}
            onSelectEntry={(id) => setSelectedId(id)}
            onUpdateNote={handleUpdateNote}
            onUpdateDescription={handleUpdateDescription}
          />
          <dl
            aria-label="Cơ cấu phương thức thu tiền"
            className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200/90 bg-white shadow-xs sm:grid-cols-3 sm:divide-y-0 sm:divide-x dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900 print:hidden"
          >
            {[
              {
                key: "cash",
                label: "Tiền mặt",
                amount: book.summary.cashTotal,
                icon: "payments",
                badgeClass:
                  "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
                amountClass: "text-emerald-800 dark:text-emerald-300",
              },
              {
                key: "bank",
                label: "Chuyển khoản",
                amount: book.summary.bankTransferTotal,
                icon: "account_balance",
                badgeClass:
                  "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
                amountClass: "text-sky-800 dark:text-sky-300",
              },
              {
                key: "other",
                label: "Thẻ / Khác",
                amount: book.summary.otherCollectedTotal,
                icon: "credit_card",
                badgeClass:
                  "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
                amountClass: "text-slate-900 dark:text-white",
              },
            ].map((item) => {
              const totalCollected = book.summary.collectedTotal;
              const pct =
                totalCollected > 0
                  ? Math.round((item.amount / totalCollected) * 1000) / 10
                  : null;
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${item.badgeClass}`}
                    >
                      <VsIcon name={item.icon} className="text-lg" />
                    </span>
                    <div>
                      <dt className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        {item.label}
                      </dt>
                      <dd
                        className={`text-base font-bold tabular-nums ${item.amountClass}`}
                      >
                        {money(item.amount, currency)}
                      </dd>
                    </div>
                  </div>
                  {pct !== null && (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-700 whitespace-nowrap dark:bg-slate-800 dark:text-slate-300">
                      {pct.toLocaleString("vi-VN")}%
                    </span>
                  )}
                </div>
              );
            })}
          </dl>
        </>
      )}
      {book && selected && !editor && (
        <RevenueEntryDetail
          book={book}
          entry={selected}
          showChannelRevenue={showChannelRevenue}
          busy={query.busy}
          onClose={() => setSelectedId(null)}
          onEdit={(mode) => {
            setSelectedId(null);
            setEditor({ mode, entry: selected });
          }}
          onVoid={(reason) => void cancelEntry(selected, reason)}
          onDeferDebt={() => void handleDeferDebt(selected)}
          onCancelDeferDebt={() => void handleCancelDeferDebt(selected)}
          onSettleReceivable={() => void handleSettleReceivable(selected)}
        />
      )}
      {book && editor && (
        <RevenueEntryDialog
          key={`${editor.mode}:${editor.entry?.id ?? "new"}`}
          book={book}
          entry={editor.entry}
          mode={editor.mode}
          busy={query.busy}
          onClose={() => setEditor(null)}
          onCreate={query.createEntry}
          onUpdate={query.updateEntry}
          onCollect={async (id, body) => {
            await query.collectEntry(id, body);
            if (editor.entry) {
              const remaining =
                editor.entry.carryForwardBalance ?? editor.entry.closingBalance;
              const paid =
                body.amount ??
                (body.splits?.reduce((sum, leg) => sum + leg.amount, 0) ?? 0);
              const label =
                paid >= remaining
                  ? "Đã tất toán công nợ"
                  : "Đã thu công nợ";
              await appendAccountNote(editor.entry, label);
            }
          }}
        />
      )}
    </section>
  );
}

function RevenueEntryDetail({
  book,
  entry,
  showChannelRevenue,
  busy,
  onClose,
  onEdit,
  onVoid,
  onDeferDebt,
  onCancelDeferDebt,
  onSettleReceivable,
}: {
  book: RevenueBook;
  entry: RevenueBookEntry;
  showChannelRevenue: boolean;
  busy: boolean;
  onClose: () => void;
  onEdit: (mode: "edit" | "collect") => void;
  onVoid: (reason: string) => void;
  onDeferDebt: () => void;
  onCancelDeferDebt: () => void;
  onSettleReceivable: () => void;
}) {
  const [reason, setReason] = useState("");
  const editable =
    book.canManage && entry.source === "MANUAL" && !entry.voidedAt;
  const collectedTotal = entry.collections.reduce(
    (sum, payment) => addMoney(sum, payment.amount),
    0,
  );
  const remainingDebt = entry.carryForwardBalance ?? entry.closingBalance;
  const sourceMonth = book.to.slice(0, 7);
  const nextMonth = nextYearMonth(sourceMonth);
  const canActOnDebt =
    book.canManage &&
    !entry.voidedAt &&
    (remainingDebt > 0 || Boolean(entry.deferredToMonth)) &&
    entry.source !== "DEPOSIT";
  const showRevenueBreakdown =
    entry.revenueTotal !== 0 && entry.source !== "DEPOSIT";
  const pathname = usePathname();
  const billingHref = pathname?.startsWith("/owner/hotels/")
    ? `/owner/hotels/${encodeURIComponent(book.hotelId)}/checkout`
    : `/hotels/${encodeURIComponent(book.hotelId)}/billing`;
  const balanceStatus =
    remainingDebt < 0
      ? {
          label: "Khách trả trước / Dư cọc",
          badgeClass: "bg-amber-100 text-amber-900",
          valueClass: "text-amber-800",
        }
      : remainingDebt > 0
        ? {
            label: entry.deferredToMonth
              ? `Đã chuyển → ${formatMonthLabel(entry.deferredToMonth)}`
              : entry.hasOpenReceivable
                ? entry.receivableNotes?.toLowerCase().includes("không trả tiền")
                  ? "Khách không trả tiền · Còn phải thu"
                  : "Công nợ · Còn phải thu"
                : "Còn phải thu",
            badgeClass: entry.deferredToMonth
              ? "bg-amber-100 text-amber-900"
              : "bg-rose-100 text-rose-800",
            valueClass: "text-rose-700",
          }
        : {
            label: "Đã tất toán",
            badgeClass: "bg-emerald-100 text-emerald-800",
            valueClass: "text-emerald-700",
          };
  const values: Array<{ label: string; value: string; valueClass?: string }> = [
    { label: "Phòng", value: entry.roomNumber || "Không gắn phòng" },
    { label: "Chứng từ", value: entry.documentNumber || "—" },
    { label: "Nguồn", value: sourceLabels[entry.source] },
    ...(showRevenueBreakdown
      ? [
          {
            label: "Tiền phòng",
            value: money(entry.roomRevenue, book.currency),
          },
          ...(showChannelRevenue || entry.channelRevenue !== 0
            ? [
                {
                  label: "Doanh thu kênh bán",
                  value: money(entry.channelRevenue, book.currency),
                },
              ]
            : []),
          ...(book.serviceCategories ?? []).map((cat) => ({
            label: cat.name,
            value: money(
              entry.serviceCategoryRevenues?.[cat.id] ?? 0,
              book.currency,
            ),
          })),
          {
            label: "Dịch vụ khác",
            value: money(otherServiceAmount(entry), book.currency),
          },
        ]
      : []),
    ...((entry.openingBalance ?? 0) > 0
      ? [
          {
            label: entry.deferredFromMonth
              ? `Nợ từ tháng ${formatMonthLabel(entry.deferredFromMonth)}`
              : "Nợ từ kỳ trước",
            value: money(entry.openingBalance ?? 0, book.currency),
            valueClass: "text-amber-900",
          },
        ]
      : []),
    {
      label: "Doanh thu trong kỳ",
      value: money(entry.revenueTotal, book.currency),
    },
    {
      label: "Đã thu trong kỳ",
      value: money(collectedTotal, book.currency),
      valueClass: "text-emerald-800",
    },
    ...((entry.priorDebtCollected ?? 0) > 0
      ? [
          {
            label: "Thu nợ tháng trước",
            value: money(entry.priorDebtCollected ?? 0, book.currency),
            valueClass: "text-emerald-800",
          },
        ]
      : []),
    ...(entry.balanceAdjustment !== 0
      ? [
          {
            label: "Phân bổ cọc / Điều chỉnh",
            value: money(entry.balanceAdjustment, book.currency),
          },
        ]
      : []),
    {
      label: "Còn nợ",
      value: money(remainingDebt, book.currency),
      valueClass: `font-semibold ${balanceStatus.valueClass}`,
    },
  ];
  return (
    <RevenueBookDialog title={entry.description} busy={busy} onClose={onClose}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-[var(--on-surface-variant)]">
          Trạng thái công nợ
        </span>
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${balanceStatus.badgeClass}`}
        >
          {balanceStatus.label}
        </span>
      </div>
      {canActOnDebt && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            {remainingDebt > 0 ? (
              <>
                <p className="text-xs font-medium text-slate-600">Số tiền còn nợ</p>
                <p className="text-lg font-bold tabular-nums text-rose-700">
                  {money(remainingDebt, book.currency)}
                </p>
              </>
            ) : entry.deferredToMonth ? (
              <>
                <p className="text-xs font-medium text-amber-800">
                  Đã chuyển sang T{formatMonthLabel(entry.deferredToMonth)}
                </p>
                <p className="text-lg font-bold tabular-nums text-amber-900">
                  {money(entry.deferredOutAmount ?? 0, book.currency)}
                </p>
              </>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {remainingDebt > 0 &&
              (entry.source === "MANUAL" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onEdit("collect")}
                  className={revenuePrimaryClass}
                >
                  Tất toán số nợ
                </button>
              ) : entry.receivableId ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onSettleReceivable}
                  className={revenuePrimaryClass}
                >
                  Tất toán số nợ
                </button>
              ) : (
                <Link
                  href={billingHref}
                  className={revenuePrimaryClass}
                >
                  Tất toán tại Thu ngân
                </Link>
              ))}
            {entry.deferredToMonth ? (
              <button
                type="button"
                disabled={busy}
                onClick={onCancelDeferDebt}
                className={`${revenueButtonClass} border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100`}
              >
                Hủy chuyển T{formatMonthLabel(entry.deferredToMonth)}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={onDeferDebt}
                className={`${revenueButtonClass} border-amber-300 bg-white text-amber-900 hover:bg-amber-50`}
              >
                Chuyển sang tháng {formatMonthLabel(nextMonth)}
              </button>
            )}
          </div>
        </div>
      )}
      {remainingDebt < 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950 text-pretty">
          <p className="flex-1 min-w-[200px]">
            {entry.source === "DEPOSIT"
              ? "Khoản đặt cọc này đã được tính vào tổng tiền đã thu trong kỳ nhưng chưa phân bổ vào hóa đơn phòng. Khi phân bổ vào hồ sơ lưu trú hoặc tất toán lúc trả phòng, số dư âm sẽ tự động cấn trừ về 0."
              : "Số tiền đã thu trong kỳ lọc đang lớn hơn doanh thu phát sinh trong kỳ (thường do thu công nợ từ kỳ trước hoặc khách thanh toán dư cần hoàn lại)."}
          </p>
          {book.canManage && entry.source === "FOLIO" && (
            <Link href={billingHref} className={revenuePrimaryClass}>
              Hoàn tiền tại Thu ngân
            </Link>
          )}
        </div>
      )}
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {values.map(({ label, value, valueClass }) => (
          <div
            key={label}
            className="flex flex-wrap justify-between gap-2 border-b border-[var(--outline-variant)] py-2"
          >
            <dt className="text-sm text-[var(--on-surface-variant)]">
              {label}
            </dt>
            <dd
              className={`text-base font-medium tabular-nums ${valueClass ?? ""}`}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {(entry.notes || entry.receivableNotes) && (
        <div className="mt-4 space-y-2">
          {entry.receivableNotes && (
            <p className="rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-sm font-medium text-rose-900 text-pretty">
              Công nợ: {entry.receivableNotes}
            </p>
          )}
          {entry.notes && (
            <p className="whitespace-pre-wrap text-base text-pretty">
              {entry.notes}
            </p>
          )}
        </div>
      )}
      <h3 className="mt-6 text-lg font-semibold text-balance">
        Thanh toán trong kỳ
      </h3>
      {entry.collections.length ? (
        <ul className="mt-3 divide-y divide-[var(--outline-variant)]">
          {entry.collections.map((payment) => (
            <li
              key={payment.id}
              className="flex flex-wrap justify-between gap-2 py-3 text-base"
            >
              <div>
                <p className="flex flex-wrap items-center gap-2">
                  <span>
                    {new Intl.DateTimeFormat("vi-VN", {
                      dateStyle: "short",
                      timeStyle: "short",
                      timeZone: book.timeZone,
                    }).format(new Date(payment.receivedAt))}{" "}
                    ·{" "}
                    {REVENUE_METHODS[
                      payment.method as keyof typeof REVENUE_METHODS
                    ] ?? "Khác"}
                  </span>
                  {(payment.isRefund || payment.amount < 0) && (
                    <span className="inline-flex items-center rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800 whitespace-nowrap">
                      Trả lại khách
                    </span>
                  )}
                </p>
                {payment.reference && (
                  <p className="break-all text-sm text-[var(--on-surface-variant)]">
                    {payment.reference}
                  </p>
                )}
              </div>
              <span
                className={`font-medium tabular-nums ${
                  payment.isRefund || payment.amount < 0 ? "text-rose-700" : ""
                }`}
              >
                {money(payment.amount, book.currency)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-base text-[var(--on-surface-variant)]">
          Chưa thu tiền trong kỳ.
        </p>
      )}
      {editable && (
        <div className="mt-6 space-y-4 border-t border-[var(--outline-variant)] pt-4">
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => onEdit("edit")}
              className={revenueButtonClass}
            >
              Sửa khoản bổ sung
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-0 flex-1 space-y-1">
              <span className="block text-sm font-medium">Lý do hủy khoản</span>
              <input
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                className={revenueInputClass}
              />
            </label>
            <button
              type="button"
              disabled={busy || !reason.trim()}
              onClick={() => onVoid(reason.trim())}
              className={`${revenueButtonClass} text-red-700`}
            >
              Hủy khoản
            </button>
          </div>
        </div>
      )}
      <footer className="mt-6 flex justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className={revenueButtonClass}
        >
          Đóng
        </button>
      </footer>
    </RevenueBookDialog>
  );
}
