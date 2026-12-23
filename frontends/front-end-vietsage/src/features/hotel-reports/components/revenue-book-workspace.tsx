"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";
import { HttpError } from "@/core/http/http-error";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import {
  extractErrorRequestId,
  showConfirmDialog,
  showErrorAlert,
  showSuccessAlert,
} from "@/libs/swal";
import { useRevenueBook } from "../hooks/use-revenue-book";
import { useRevenueBookCustomStore } from "../store/revenue-book-custom-store";
import type {
  EditRevenueBookCellInput,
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
import { ReportExcelImportDialog } from "./report-excel-import-dialog";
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
function revenueBookAlert(error: unknown) {
  return { message: errorMessage(error), requestId: extractErrorRequestId(error) };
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
  const [importExcelOpen, setImportExcelOpen] = useState(false);
  const [bulkDebtModal, setBulkDebtModal] = useState<{
    mode: "open" | "deferred";
    entries: RevenueBookEntry[];
  } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [togglingFrontdeskEdit, setTogglingFrontdeskEdit] = useState(false);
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
      setBulkDebtModal((prev) => {
        if (!prev || prev.mode !== "open") return prev;
        const remaining = prev.entries.filter((item) => item.id !== entry.id);
        return remaining.length > 0 ? { ...prev, entries: remaining } : null;
      });
      await showSuccessAlert(
        `Đã chuyển công nợ sang tháng ${formatMonthLabel(targetMonth)}`,
        `${entry.description} (${money(amount, currency)})`,
      );
    } catch (error) {
      await showErrorAlert("Không thể chuyển công nợ", revenueBookAlert(error));
    }
  }
  async function handleSettleReceivable(
    entry: RevenueBookEntry,
    paymentMethod: "CASH" | "BANK_TRANSFER" = "CASH",
  ) {
    if (!book) return;
    const folioId =
      !entry.receivableId &&
      entry.source === "FOLIO" &&
      entry.id.startsWith("folio:")
        ? entry.id.slice("folio:".length)
        : null;
    if (!entry.receivableId && !folioId) return;
    const amount = Math.max(0, entry.carryForwardBalance ?? entry.closingBalance);
    if (amount <= 0) return;
    const methodLabel = REVENUE_METHODS[paymentMethod] ?? paymentMethod;
    const confirmation = await showConfirmDialog({
      title: "Xác nhận tất toán công nợ",
      confirmText: "Tất toán ngay",
      cancelText: "Hủy",
      details: [
        { label: "Diễn giải", value: entry.description },
        { label: "Phòng", value: entry.roomNumber || "Không gắn phòng" },
        { label: "Chứng từ", value: entry.documentNumber || "—" },
        { label: "Phương thức", value: methodLabel },
        { label: "Số tiền tất toán", value: money(amount, currency) },
      ],
    });
    if (!confirmation.isConfirmed) return;
    try {
      if (entry.receivableId) {
        await query.collectReceivable(entry.receivableId, {
          collectedAmount: amount,
          paymentMethod,
        });
      } else if (folioId) {
        await query.settleFolio(folioId, {
          amount,
          paymentMethod,
        });
      }
      await appendAccountNote(entry, "Đã tất toán công nợ");
      setSelectedId(null);
      await showSuccessAlert(
        "Đã tất toán công nợ",
        `${entry.description} (${money(amount, currency)} · ${methodLabel})`,
      );
    } catch (error) {
      await showErrorAlert("Không thể tất toán công nợ", revenueBookAlert(error));
    }
  }
  async function handleCancelDeferDebt(entry: RevenueBookEntry) {
    if (!book) return;
    const sourceMonth = book.to.slice(0, 7);
    const deferredAmount = entry.deferredOutAmount ?? 0;
    const confirmation = await showConfirmDialog({
      title: entry.deferredToMonth
        ? `Hủy chuyển nợ sang tháng ${formatMonthLabel(entry.deferredToMonth)}`
        : "Xác nhận hủy chuyển công nợ",
      confirmText: "Hủy chuyển & đưa về Còn nợ",
      cancelText: "Đóng",
      details: [
        { label: "Ngày", value: entry.date },
        { label: "Phòng", value: entry.roomNumber || "Không gắn phòng" },
        { label: "Diễn giải", value: entry.description },
        ...(deferredAmount > 0
          ? [{ label: "Hoàn về Còn nợ", value: money(deferredAmount, currency) }]
          : []),
      ],
    });
    if (!confirmation.isConfirmed) return;
    try {
      await query.cancelDeferDebt({
        accountKey: entry.id,
        sourceMonth,
      });
      setSelectedId(null);
      setBulkDebtModal((prev) => {
        if (!prev || prev.mode !== "deferred") return prev;
        const remaining = prev.entries.filter((item) => item.id !== entry.id);
        return remaining.length > 0 ? { ...prev, entries: remaining } : null;
      });
      await showSuccessAlert(
        "Đã hủy chuyển công nợ",
        deferredAmount > 0
          ? `${entry.description} (${money(deferredAmount, currency)}) đã hoàn về Còn nợ.`
          : entry.description,
      );
    } catch (error) {
      await showErrorAlert("Không thể hủy chuyển công nợ", revenueBookAlert(error));
    }
  }

  async function handleBulkCancelDeferDebt(entries: RevenueBookEntry[]) {
    if (!book || entries.length === 0) return;
    const sourceMonth = book.to.slice(0, 7);
    const totalAmount = entries.reduce(
      (sum, e) => addMoney(sum, Math.max(0, e.deferredOutAmount ?? 0)),
      0,
    );
    const confirmation = await showConfirmDialog({
      title: "Hủy chuyển toàn bộ công nợ đã chuyển",
      confirmText: `Hủy chuyển ${entries.length} khoản`,
      cancelText: "Đóng",
      details: [
        { label: "Số khoản hủy chuyển", value: `${entries.length} khoản` },
        { label: "Tổng tiền hoàn về Còn nợ", value: money(totalAmount, currency) },
      ],
    });
    if (!confirmation.isConfirmed) return;
    try {
      setBulkBusy(true);
      const results = await Promise.allSettled(
        entries.map((entry) =>
          query.cancelDeferDebt({
            accountKey: entry.id,
            sourceMonth,
          }),
        ),
      );
      const failed = results.filter((r) => r.status === "rejected");
      const succeededCount = results.length - failed.length;
      setBulkDebtModal(null);
      if (failed.length === 0) {
        await showSuccessAlert(
          `Đã hủy chuyển ${succeededCount} khoản công nợ`,
          `Tổng số tiền hoàn về Còn nợ: ${money(totalAmount, currency)}`,
        );
      } else if (succeededCount > 0) {
        await showErrorAlert(
          `Đã hủy chuyển ${succeededCount}/${entries.length} khoản`,
          `${failed.length} khoản chưa thể hủy chuyển. Vui lòng thử lại.`,
        );
      } else {
        const firstReason = (failed[0] as PromiseRejectedResult).reason;
        await showErrorAlert(
          "Không thể hủy chuyển công nợ hàng loạt",
          revenueBookAlert(firstReason),
        );
      }
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkDeferDebt(entries: RevenueBookEntry[]) {
    if (!book || entries.length === 0) return;
    const sourceMonth = book.to.slice(0, 7);
    const targetMonth = nextYearMonth(sourceMonth);
    const totalAmount = entries.reduce(
      (sum, e) => addMoney(sum, Math.max(0, e.carryForwardBalance ?? e.closingBalance)),
      0,
    );
    const confirmation = await showConfirmDialog({
      title: `Chuyển toàn bộ công nợ sang tháng ${formatMonthLabel(targetMonth)}`,
      confirmText: `Chuyển ${entries.length} khoản sang ${formatMonthLabel(targetMonth)}`,
      cancelText: "Hủy",
      details: [
        { label: "Số khoản nợ", value: `${entries.length} khoản` },
        { label: "Tổng số tiền chuyển", value: money(totalAmount, currency) },
      ],
    });
    if (!confirmation.isConfirmed) return;
    try {
      setBulkBusy(true);
      const result = await query.bulkDeferDebt({
        from: book.from,
        to: book.to,
        ...(filter.trim() ? { accountKeys: entries.map((e) => e.id) } : {}),
      });
      setBulkDebtModal(null);
      await showSuccessAlert(
        `Đã chuyển ${result.count} khoản nợ sang tháng ${formatMonthLabel(result.targetMonth)}`,
        `Tổng số tiền: ${money(result.totalAmount, currency)}`,
      );
    } catch (error) {
      await showErrorAlert("Không thể chuyển công nợ hàng loạt", revenueBookAlert(error));
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkSettleDebt(
    entries: RevenueBookEntry[],
    method: RevenuePaymentMethod,
  ) {
    if (!book || entries.length === 0) return;
    const manualEntries = entries.filter(
      (e) => e.source === "MANUAL" && e.version != null,
    );
    const receivableEntries = entries.filter(
      (e) => e.source !== "MANUAL" && Boolean(e.receivableId),
    );
    const folioEntries = entries.filter(
      (e) =>
        e.source === "FOLIO" &&
        !e.receivableId &&
        e.id.startsWith("folio:"),
    );
    const eligible = [...manualEntries, ...receivableEntries, ...folioEntries];
    if (eligible.length === 0) {
      await showErrorAlert(
        "Không có khoản nợ hợp lệ",
        "Không tìm thấy khoản công nợ nào có thể tất toán trực tiếp.",
      );
      return;
    }
    const settleTotal = eligible.reduce(
      (sum, e) => addMoney(sum, Math.max(0, e.carryForwardBalance ?? e.closingBalance)),
      0,
    );
    const methodLabel = REVENUE_METHODS[method] ?? method;
    const confirmation = await showConfirmDialog({
      title: "Xác nhận tất toán toàn bộ công nợ",
      confirmText: "Tất toán ngay",
      cancelText: "Hủy",
      details: [
        { label: "Số khoản tất toán", value: `${eligible.length} khoản` },
        { label: "Phương thức", value: methodLabel },
        { label: "Tổng tiền thu", value: money(settleTotal, currency) },
      ],
    });
    if (!confirmation.isConfirmed) return;
    try {
      setBulkBusy(true);
      let settledCount = 0;
      let totalAmount = 0;
      const failedLabels: string[] = [];

      if (manualEntries.length > 0) {
        const result = await query.bulkSettleDebt({
          from: book.from,
          to: book.to,
          accountKeys: manualEntries.map((e) => e.id),
          method,
          idempotencyKey: crypto.randomUUID(),
        });
        settledCount += result.settledCount;
        totalAmount = addMoney(totalAmount, result.totalAmount);
      }

      const billingMethod: "CASH" | "BANK_TRANSFER" | "MANUAL" =
        method === "BANK_TRANSFER"
          ? "BANK_TRANSFER"
          : method === "CASH"
            ? "CASH"
            : "MANUAL";

      for (const entry of receivableEntries) {
        const amount = Math.max(
          0,
          entry.carryForwardBalance ?? entry.closingBalance,
        );
        if (!entry.receivableId || amount <= 0) continue;
        try {
          await query.collectReceivable(entry.receivableId, {
            collectedAmount: amount,
            paymentMethod: billingMethod,
          });
          await appendAccountNote(entry, "Đã tất toán công nợ");
          settledCount += 1;
          totalAmount = addMoney(totalAmount, amount);
        } catch (err) {
          failedLabels.push(`${entry.description}: ${errorMessage(err)}`);
        }
      }

      for (const entry of folioEntries) {
        const amount = Math.max(
          0,
          entry.carryForwardBalance ?? entry.closingBalance,
        );
        const folioId = entry.id.slice("folio:".length);
        if (!folioId || amount <= 0) continue;
        try {
          await query.settleFolio(folioId, {
            amount,
            paymentMethod: billingMethod,
          });
          await appendAccountNote(entry, "Đã tất toán công nợ");
          settledCount += 1;
          totalAmount = addMoney(totalAmount, amount);
        } catch (err) {
          failedLabels.push(`${entry.description}: ${errorMessage(err)}`);
        }
      }

      if (failedLabels.length === 0) {
        setBulkDebtModal(null);
      }
      if (settledCount > 0 && failedLabels.length === 0) {
        await showSuccessAlert(
          `Đã tất toán ${settledCount} khoản công nợ`,
          `Tổng thu: ${money(totalAmount, currency)} (${methodLabel})`,
        );
      } else if (settledCount > 0) {
        await showErrorAlert(
          `Đã tất toán ${settledCount} khoản, còn ${failedLabels.length} khoản chưa hoàn tất`,
          failedLabels.join(" · "),
        );
      } else {
        await showErrorAlert(
          "Không thể tất toán hàng loạt",
          failedLabels.join(" · ") || "Không có khoản nợ nào được tất toán.",
        );
      }
    } catch (error) {
      await showErrorAlert("Không thể tất toán hàng loạt", revenueBookAlert(error));
    } finally {
      setBulkBusy(false);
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
  async function handleEditInlineCell(input: EditRevenueBookCellInput) {
    try {
      await query.editInlineCell(input);
    } catch (error) {
      await showErrorAlert("Không thể cập nhật số tiền", errorMessage(error));
      await query.refetch();
    }
  }
  async function handleToggleFrontdeskEdit(nextValue: boolean) {
    if (togglingFrontdeskEdit) return;
    try {
      setTogglingFrontdeskEdit(true);
      await query.toggleFrontdeskEdit(nextValue);
    } catch (error) {
      await showErrorAlert(
        "Không thể cập nhật quyền lễ tân",
        errorMessage(error),
      );
      await query.refetch();
    } finally {
      setTogglingFrontdeskEdit(false);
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
                Tổng doanh thu
              </dt>
              <dd className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {money(book.summary.revenueTotal, currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-600">
                Tổng thanh toán
              </dt>
              <dd className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {money(book.summary.collectedTotal, currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-600">
                Còn nợ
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
            {book?.canImportExcel && (
              <button
                type="button"
                disabled={query.busy || query.isFetching}
                onClick={() => setImportExcelOpen(true)}
                className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-emerald-700 bg-emerald-50/70 px-4 py-2 text-sm font-semibold text-emerald-900 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                <VsIcon name="upload_file" className="text-lg" />
                Nhập Excel
              </button>
            )}
            {book?.canOwnerEdit && (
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
          <dl
            aria-label="Tổng hợp sổ doanh thu"
            className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200/90 bg-slate-200/80 shadow-xs sm:grid-cols-3 lg:grid-flow-col lg:auto-cols-fr print:hidden"
          >
            <div className="bg-white px-3.5 py-2.5">
              <dt className="text-sm font-medium text-slate-600 whitespace-nowrap">
                Tổng doanh thu
              </dt>
              <dd className="mt-0.5 text-lg font-bold tracking-tight text-slate-900 tabular-nums">
                {money(book.summary.revenueTotal, currency)}
              </dd>
            </div>

            <div className="bg-white px-3.5 py-2.5">
              <dt className="text-sm font-medium text-slate-600 whitespace-nowrap">
                Tổng thanh toán
              </dt>
              <dd className="mt-0.5 text-lg font-bold tracking-tight text-emerald-700 tabular-nums">
                <span>{money(book.summary.collectedTotal, currency)}</span>
                {(book.summary.refundTotal ?? 0) > 0 && (
                  <span className="block text-xs font-normal text-sky-700">
                    KS đã trả lại: {money(book.summary.refundTotal ?? 0, currency)}
                  </span>
                )}
              </dd>
            </div>

            <div className="bg-white px-3.5 py-2.5">
              <dt className="text-sm font-medium text-slate-600 whitespace-nowrap">
                Tiền mặt
              </dt>
              <dd className="mt-0.5 text-lg font-bold tracking-tight text-emerald-800 tabular-nums">
                {money(book.summary.cashTotal, currency)}
              </dd>
            </div>

            <div className="bg-white px-3.5 py-2.5">
              <dt className="text-sm font-medium text-slate-600 whitespace-nowrap">
                Chuyển khoản
              </dt>
              <dd className="mt-0.5 text-lg font-bold tracking-tight text-sky-800 tabular-nums">
                {money(book.summary.bankTransferTotal, currency)}
              </dd>
            </div>

            {book.summary.otherCollectedTotal > 0 && (
              <div className="bg-white px-3.5 py-2.5">
                <dt className="text-sm font-medium text-slate-600 whitespace-nowrap">
                  Thanh toán khác
                </dt>
                <dd className="mt-0.5 text-lg font-bold tracking-tight text-slate-900 tabular-nums">
                  {money(book.summary.otherCollectedTotal, currency)}
                </dd>
              </div>
            )}

            <div className="bg-white px-3.5 py-2.5">
              <dt className="text-sm font-medium text-slate-600 whitespace-nowrap">
                Còn nợ
              </dt>
              <dd
                className={`mt-0.5 text-lg font-bold tracking-tight tabular-nums ${
                  book.summary.closingBalance > 0
                    ? "text-amber-800"
                    : book.summary.closingBalance < 0
                      ? "text-sky-800"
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
            canOwnerEdit={Boolean(book.canOwnerEdit)}
            canToggleFrontdeskEdit={Boolean(book.canToggleFrontdeskEdit)}
            allowFrontdeskEdit={Boolean(book.allowFrontdeskEdit)}
            togglingFrontdeskEdit={togglingFrontdeskEdit}
            onToggleFrontdeskEdit={(nextValue) =>
              void handleToggleFrontdeskEdit(nextValue)
            }
            onSelectEntry={(id) => setSelectedId(id)}
            onCancelDeferEntry={(entry) => void handleCancelDeferDebt(entry)}
            onClickGrandDebtTotal={(entries) =>
              setBulkDebtModal({ mode: "open", entries })
            }
            onClickGrandDeferredTotal={(entries) =>
              setBulkDebtModal({ mode: "deferred", entries })
            }
            onUpdateNote={handleUpdateNote}
            onUpdateDescription={handleUpdateDescription}
            onEditCell={handleEditInlineCell}
          />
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
          onSettleReceivable={(paymentMethod) =>
            void handleSettleReceivable(selected, paymentMethod)
          }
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
      {book && importExcelOpen && book.canImportExcel && (
        <ReportExcelImportDialog
          mode="revenue"
          open={importExcelOpen}
          onClose={() => setImportExcelOpen(false)}
          onDownloadTemplate={query.downloadImportTemplate}
          onPreview={query.previewExcelImport}
          onCommit={query.commitExcelImport}
        />
      )}
      {book && bulkDebtModal && (
        <BulkDebtDialog
          book={book}
          mode={bulkDebtModal.mode}
          entries={bulkDebtModal.entries}
          busy={bulkBusy || query.busy}
          onClose={() => setBulkDebtModal(null)}
          onDeferSingle={(entry) => void handleDeferDebt(entry)}
          onDeferAll={() => void handleBulkDeferDebt(bulkDebtModal.entries)}
          onSettleAll={(method) =>
            void handleBulkSettleDebt(bulkDebtModal.entries, method)
          }
          onCancelDeferSingle={(entry) => void handleCancelDeferDebt(entry)}
          onCancelDeferAll={() =>
            void handleBulkCancelDeferDebt(bulkDebtModal.entries)
          }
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
  onSettleReceivable: (paymentMethod: "CASH" | "BANK_TRANSFER") => void;
}) {
  const [reason, setReason] = useState("");
  const [settleMethod, setSettleMethod] = useState<"CASH" | "BANK_TRANSFER">(
    "CASH",
  );
  const editable =
    Boolean(book.canOwnerEdit) && entry.source === "MANUAL" && !entry.voidedAt;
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
              ) : entry.receivableId ||
                (entry.source === "FOLIO" && entry.id.startsWith("folio:")) ? (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor="receivable-settle-method">
                    Phương thức tất toán
                  </label>
                  <select
                    id="receivable-settle-method"
                    aria-label="Phương thức tất toán"
                    value={settleMethod}
                    disabled={busy}
                    onChange={(event) =>
                      setSettleMethod(
                        event.target.value as "CASH" | "BANK_TRANSFER",
                      )
                    }
                    className={`${revenueInputClass} w-auto min-w-40`}
                  >
                    <option value="CASH">{REVENUE_METHODS.CASH}</option>
                    <option value="BANK_TRANSFER">
                      {REVENUE_METHODS.BANK_TRANSFER}
                    </option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSettleReceivable(settleMethod)}
                    className={revenuePrimaryClass}
                  >
                    Tất toán số nợ
                  </button>
                </div>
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

function BulkDebtDialog({
  book,
  mode,
  entries,
  busy,
  onClose,
  onDeferSingle,
  onDeferAll,
  onSettleAll,
  onCancelDeferSingle,
  onCancelDeferAll,
}: {
  book: RevenueBook;
  mode: "open" | "deferred";
  entries: RevenueBookEntry[];
  busy: boolean;
  onClose: () => void;
  onDeferSingle: (entry: RevenueBookEntry) => void;
  onDeferAll: () => void;
  onSettleAll: (method: RevenuePaymentMethod) => void;
  onCancelDeferSingle: (entry: RevenueBookEntry) => void;
  onCancelDeferAll: () => void;
}) {
  const [method, setMethod] = useState<RevenuePaymentMethod>("CASH");
  const isDeferredMode = mode === "deferred";
  const totalAmount = entries.reduce(
    (sum, entry) =>
      addMoney(
        sum,
        Math.max(
          0,
          isDeferredMode
            ? (entry.deferredOutAmount ?? 0)
            : (entry.carryForwardBalance ?? entry.closingBalance),
        ),
      ),
    0,
  );
  const nextMonth = nextYearMonth(book.to.slice(0, 7));

  return (
    <RevenueBookDialog
      title={
        isDeferredMode
          ? "Công nợ đã chuyển sang tháng sau"
          : "Xử lý toàn bộ công nợ trong kỳ"
      }
      busy={busy}
      onClose={onClose}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="text-xs font-medium text-slate-600">
            {isDeferredMode ? "Số khoản đã chuyển" : "Số khoản đang nợ"}
          </div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {entries.length} khoản
          </div>
        </div>
        <div
          className={`rounded-xl border px-4 py-3 ${
            isDeferredMode
              ? "border-amber-200 bg-amber-50/70"
              : "border-rose-200 bg-rose-50/70"
          }`}
        >
          <div
            className={`text-xs font-medium ${
              isDeferredMode ? "text-amber-900" : "text-rose-800"
            }`}
          >
            {isDeferredMode
              ? "Tổng tiền đã chuyển tháng sau"
              : "Tổng công nợ cần xử lý"}
          </div>
          <div
            className={`mt-1 text-lg font-bold tabular-nums ${
              isDeferredMode ? "text-amber-900" : "text-rose-700"
            }`}
          >
            {money(totalAmount, book.currency)}
          </div>
        </div>
      </div>

      <div className="mt-4 max-h-64 overflow-y-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-100 text-slate-700">
            <tr className="border-b border-slate-200">
              <th className="px-3 py-2 font-semibold">Ngày</th>
              <th className="px-3 py-2 font-semibold">Phòng</th>
              <th className="px-3 py-2 font-semibold">Diễn giải</th>
              {isDeferredMode && (
                <th className="px-3 py-2 font-semibold whitespace-nowrap">
                  Chuyển sang
                </th>
              )}
              <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">
                {isDeferredMode ? "Đã chuyển" : "Còn nợ"}
              </th>
              <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">
                Thao tác
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {entries.map((entry) => {
              const amount = Math.max(
                0,
                isDeferredMode
                  ? (entry.deferredOutAmount ?? 0)
                  : (entry.carryForwardBalance ?? entry.closingBalance),
              );
              return (
                <tr key={entry.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 tabular-nums whitespace-nowrap text-slate-600">
                    {entry.date}
                  </td>
                  <td className="px-3 py-2 font-medium whitespace-nowrap text-slate-900">
                    {entry.roomNumber || "—"}
                  </td>
                  <td className="px-3 py-2 text-slate-900">{entry.description}</td>
                  {isDeferredMode && (
                    <td className="px-3 py-2 whitespace-nowrap text-amber-800 font-medium">
                      {entry.deferredToMonth
                        ? `→ ${formatMonthLabel(entry.deferredToMonth)}`
                        : "—"}
                    </td>
                  )}
                  <td
                    className={`px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap ${
                      isDeferredMode ? "text-amber-900" : "text-rose-700"
                    }`}
                  >
                    {money(amount, book.currency)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {isDeferredMode ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCancelDeferSingle(entry)}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        Hủy chuyển
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDeferSingle(entry)}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        Chuyển nợ
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {isDeferredMode ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <p className="text-xs text-pretty text-amber-950">
            Hủy chuyển sẽ hoàn toàn bộ số tiền đã chuyển về cột Còn nợ của kỳ hiện tại để bạn đối soát hoặc tất toán.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={onCancelDeferAll}
            className={`${revenueButtonClass} border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200 whitespace-nowrap`}
          >
            Hủy chuyển toàn bộ ({money(totalAmount, book.currency)})
          </button>
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="block text-xs font-semibold text-slate-700">
              Phương thức tất toán toàn bộ
              <select
                value={method}
                disabled={busy}
                onChange={(event) =>
                  setMethod(event.target.value as RevenuePaymentMethod)
                }
                className={`${revenueInputClass} mt-1 min-w-44`}
              >
                {(
                  Object.entries(REVENUE_METHODS) as Array<
                    [RevenuePaymentMethod, string]
                  >
                ).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onDeferAll}
                className={`${revenueButtonClass} border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 whitespace-nowrap`}
              >
                Chuyển tất cả sang tháng {formatMonthLabel(nextMonth)}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onSettleAll(method)}
                className={`${revenuePrimaryClass} whitespace-nowrap`}
              >
                Tất toán toàn bộ ({money(totalAmount, book.currency)})
              </button>
            </div>
          </div>
        </div>
      )}

      <footer className="mt-5 flex justify-end">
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
