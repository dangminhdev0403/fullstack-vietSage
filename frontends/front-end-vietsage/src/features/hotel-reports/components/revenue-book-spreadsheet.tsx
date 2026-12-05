"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useUrlTabState } from "@/core/navigation/use-url-tab-state";

const REVENUE_BOOK_VIEWS = ["summary", "spreadsheet", "unpaid"] as const;
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { useRevenueBookCustomStore } from "../store/revenue-book-custom-store";
import type {
  RevenueBook,
  RevenueBookEntry,
} from "../types/revenue-book-contract";
import {
  addMoney,
  buildActivities,
  declarationLabels,
  localParts,
  otherServiceAmount,
  type Activity,
} from "../utils/revenue-book-export";

function money(amount: number, currency = "VND"): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency,
    minimumFractionDigits: currency === "VND" ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function dateLabel(value: string): string {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

interface RevenueBookSpreadsheetProps {
  book: RevenueBook;
  currency: string;
  filter: string;
  onFilterChange?: (value: string) => void;
  canManage: boolean;
  onSelectEntry: (id: string) => void;
  onCollectEntry?: (entry: RevenueBookEntry) => void;
  onUpdateNote?: (
    accountKey: string,
    notes: string,
    roomId?: string | null,
    expectedPriorNote?: string | null,
  ) => Promise<void>;
}

type DayGroup = {
  date: string;
  activities: Activity[];
  subtotal: {
    roomRevenue: number;
    channelRevenue: number;
    serviceCategoryRevenues: Record<string, number>;
    otherRevenue: number;
    revenueTotal: number;
    cash: number;
    bank: number;
    otherPayment: number;
    paidTotal: number;
    closingBalance: number;
    priorDebtCollected: number;
    carryForwardBalance: number;
    hasClosing: boolean;
  };
};

function resolveActivityAmounts(
  act: Activity,
  showChannelRevenue: boolean,
  visibleServiceCategoryIds: Set<string>,
) {
  const { revenue, collection, payment } = act;
  const rawRoomRevenue = revenue?.roomRevenue ?? 0;
  const rawChannelRevenue = revenue?.channelRevenue ?? 0;
  const roomRevenue = showChannelRevenue
    ? rawRoomRevenue
    : addMoney(rawRoomRevenue, rawChannelRevenue);
  const channelRevenue = showChannelRevenue ? rawChannelRevenue : 0;

  const serviceCategoryRevenues: Record<string, number> = {};
  let otherRevenue = otherServiceAmount(revenue);
  if (revenue?.serviceCategoryRevenues) {
    for (const [categoryId, amount] of Object.entries(
      revenue.serviceCategoryRevenues,
    )) {
      if (visibleServiceCategoryIds.has(categoryId)) {
        serviceCategoryRevenues[categoryId] = amount;
      } else {
        otherRevenue = addMoney(otherRevenue, amount);
      }
    }
  }
  const revenueTotal = revenue?.revenueTotal ?? 0;

  const paidTotal = payment?.totalAmount ?? collection?.amount ?? 0;
  const cash = payment
    ? payment.cashAmount
    : collection?.method === "CASH"
      ? paidTotal
      : 0;
  const bank = payment
    ? payment.bankTransferAmount
    : collection?.method === "BANK_TRANSFER"
      ? paidTotal
      : 0;
  const otherPayment = payment
    ? payment.otherAmount
    : collection &&
        collection.method !== "CASH" &&
        collection.method !== "BANK_TRANSFER"
      ? paidTotal
      : 0;

  return {
    roomRevenue,
    channelRevenue,
    serviceCategoryRevenues,
    otherRevenue,
    revenueTotal,
    cash,
    bank,
    otherPayment,
    paidTotal,
  };
}

export function RevenueBookSpreadsheet({
  book,
  currency,
  filter,
  onFilterChange,
  canManage,
  onSelectEntry,
  onCollectEntry,
  onUpdateNote,
}: RevenueBookSpreadsheetProps) {
  const showChannelRevenue = useRevenueBookCustomStore((state) =>
    Boolean(state.showChannelRevenueByHotel[book.hotelId]),
  );
  const setShowChannelRevenue = useRevenueBookCustomStore(
    (state) => state.setShowChannelRevenue,
  );
  const showPriorDebt = useRevenueBookCustomStore((state) =>
    Boolean(state.showPriorDebtByHotel[book.hotelId]),
  );
  const setShowPriorDebt = useRevenueBookCustomStore(
    (state) => state.setShowPriorDebt,
  );
  const showCarryForward = useRevenueBookCustomStore((state) =>
    Boolean(state.showCarryForwardByHotel[book.hotelId]),
  );
  const setShowCarryForward = useRevenueBookCustomStore(
    (state) => state.setShowCarryForward,
  );
  const showCarryoverAccounts = useRevenueBookCustomStore((state) =>
    Boolean(state.showCarryoverAccountsByHotel[book.hotelId]),
  );
  const setShowCarryoverAccounts = useRevenueBookCustomStore(
    (state) => state.setShowCarryoverAccounts,
  );
  const hiddenServiceCategoryIds = useRevenueBookCustomStore(
    (state) => state.hiddenServiceCategoryIdsByHotel[book.hotelId],
  );
  const toggleServiceCategoryColumn = useRevenueBookCustomStore(
    (state) => state.toggleServiceCategoryColumn,
  );
  const activeServiceCategories = useMemo(
    () => book.serviceCategories ?? [],
    [book.serviceCategories],
  );
  const hiddenServiceCategorySet = useMemo(
    () => new Set(hiddenServiceCategoryIds ?? []),
    [hiddenServiceCategoryIds],
  );
  const visibleServiceCategories = useMemo(
    () =>
      activeServiceCategories.filter(
        (category) => !hiddenServiceCategorySet.has(category.id),
      ),
    [activeServiceCategories, hiddenServiceCategorySet],
  );
  const visibleServiceCategoryIds = useMemo(
    () => new Set(visibleServiceCategories.map((category) => category.id)),
    [visibleServiceCategories],
  );
  const [view, setView] = useUrlTabState<"summary" | "spreadsheet" | "unpaid">({
    param: "bookView",
    values: REVENUE_BOOK_VIEWS,
    defaultValue: "summary",
  });
  const [page, setPage] = useState(1);
  const [visibleColumns, setVisibleColumns] = useState({
    docNumber: true,
    otherRevenue: true,
    otherPayment: true,
    declaration: false,
  });

  // Active inline editor state for durable notes only.
  const [activeNoteKey, setActiveNoteKey] = useState<string | null>(null);
  const [tempNoteInput, setTempNoteInput] = useState("");
  const [savingNoteKey, setSavingNoteKey] = useState<string | null>(null);

  const allActivities = useMemo(() => buildActivities(book), [book]);
  const unpaidEntries = useMemo(() => {
    const list = book.entries.filter(
      (entry) =>
        !entry.voidedAt &&
        (entry.carryForwardBalance ?? entry.closingBalance) > 0,
    );
    const trimmed = filter.trim().toLocaleLowerCase("vi");
    const filtered = trimmed
      ? list.filter((entry) =>
          `${entry.description} ${entry.roomNumber ?? ""} ${entry.documentNumber ?? ""} ${entry.notes ?? ""} ${entry.date}`
            .toLocaleLowerCase("vi")
            .includes(trimmed),
        )
      : list;
    return [...filtered].sort(
      (a, b) =>
        (b.carryForwardBalance ?? b.closingBalance) -
        (a.carryForwardBalance ?? a.closingBalance),
    );
  }, [book.entries, filter]);
  const totalUnpaidAmount = useMemo(
    () =>
      unpaidEntries.reduce(
        (sum, entry) =>
          addMoney(sum, entry.carryForwardBalance ?? entry.closingBalance),
        0,
      ),
    [unpaidEntries],
  );
  const visibleBaseActivities = useMemo(
    () =>
      showCarryoverAccounts
        ? allActivities
        : allActivities.filter((act) => act.hasInPeriodActivity !== false),
    [allActivities, showCarryoverAccounts],
  );

  const filteredActivities = useMemo(() => {
    if (!filter.trim()) return visibleBaseActivities;
    const lower = filter.trim().toLocaleLowerCase("vi");
    return visibleBaseActivities.filter((act) => {
      const { entry } = act;
      const text =
        `${entry.description} ${entry.roomNumber ?? ""} ${entry.documentNumber ?? ""} ${entry.notes ?? ""} ${act.date}`.toLocaleLowerCase(
          "vi",
        );
      return text.includes(lower);
    });
  }, [visibleBaseActivities, filter]);

  const pageCount = Math.max(1, Math.ceil(filteredActivities.length / 25));
  const activePage = Math.min(page, pageCount);
  const visibleActivities = filteredActivities.slice((activePage - 1) * 25, activePage * 25);
  const dayGroups = useMemo<DayGroup[]>(() => {
    if (view !== "spreadsheet" && !filter.trim()) return [];
    const groups: DayGroup[] = [];
    let currentGroup: DayGroup | null = null;

    for (const act of filteredActivities) {
      if (!currentGroup || currentGroup.date !== act.date) {
        currentGroup = {
          date: act.date,
          activities: [],
          subtotal: {
            roomRevenue: 0,
            channelRevenue: 0,
            serviceCategoryRevenues: {},
            otherRevenue: 0,
            revenueTotal: 0,
            cash: 0,
            bank: 0,
            otherPayment: 0,
            paidTotal: 0,
            closingBalance: 0,
            priorDebtCollected: 0,
            carryForwardBalance: 0,
            hasClosing: false,
          },
        };
        groups.push(currentGroup);
      }
      currentGroup.activities.push(act);

      const amounts = resolveActivityAmounts(
        act,
        showChannelRevenue,
        visibleServiceCategoryIds,
      );
      currentGroup.subtotal.roomRevenue = addMoney(
        currentGroup.subtotal.roomRevenue,
        amounts.roomRevenue,
      );
      currentGroup.subtotal.channelRevenue = addMoney(
        currentGroup.subtotal.channelRevenue,
        amounts.channelRevenue,
      );
      for (const [categoryId, amount] of Object.entries(
        amounts.serviceCategoryRevenues,
      )) {
        currentGroup.subtotal.serviceCategoryRevenues[categoryId] = addMoney(
          currentGroup.subtotal.serviceCategoryRevenues[categoryId] ?? 0,
          amount,
        );
      }
      currentGroup.subtotal.otherRevenue = addMoney(
        currentGroup.subtotal.otherRevenue,
        amounts.otherRevenue,
      );
      currentGroup.subtotal.revenueTotal = addMoney(
        currentGroup.subtotal.revenueTotal,
        amounts.revenueTotal,
      );
      currentGroup.subtotal.cash = addMoney(
        currentGroup.subtotal.cash,
        amounts.cash,
      );
      currentGroup.subtotal.bank = addMoney(
        currentGroup.subtotal.bank,
        amounts.bank,
      );
      currentGroup.subtotal.otherPayment = addMoney(
        currentGroup.subtotal.otherPayment,
        amounts.otherPayment,
      );
      currentGroup.subtotal.paidTotal = addMoney(
        currentGroup.subtotal.paidTotal,
        amounts.paidTotal,
      );
      if (act.closing !== undefined) {
        currentGroup.subtotal.hasClosing = true;
        currentGroup.subtotal.closingBalance = addMoney(
          currentGroup.subtotal.closingBalance,
          act.closing,
        );
        currentGroup.subtotal.priorDebtCollected = addMoney(
          currentGroup.subtotal.priorDebtCollected,
          act.priorDebtCollected ?? 0,
        );
        currentGroup.subtotal.carryForwardBalance = addMoney(
          currentGroup.subtotal.carryForwardBalance,
          act.carryForwardBalance ?? act.closing,
        );
      }
    }
    return groups;
  }, [filteredActivities, filter, showChannelRevenue, view, visibleServiceCategoryIds]);

  // Period totals: authoritative backend summary when unfiltered; exact filtered sum when searching.
  const grandTotals = useMemo(() => {
    const visibleCarryForward = visibleBaseActivities.reduce(
      (sum, act) =>
        act.closing !== undefined
          ? addMoney(sum, act.carryForwardBalance ?? act.closing)
          : sum,
      0,
    );
    if (!filter.trim()) {
      const s = book.summary;
      const serviceCategoryRevenues: Record<string, number> = {};
      let otherRevenue = otherServiceAmount(s);
      for (const [categoryId, amount] of Object.entries(
        s.serviceCategoryRevenues ?? {},
      )) {
        if (visibleServiceCategoryIds.has(categoryId)) {
          serviceCategoryRevenues[categoryId] = amount;
        } else {
          otherRevenue = addMoney(otherRevenue, amount);
        }
      }
      return {
        roomRevenue: showChannelRevenue
          ? s.roomRevenue
          : addMoney(s.roomRevenue, s.channelRevenue),
        channelRevenue: showChannelRevenue ? s.channelRevenue : 0,
        serviceCategoryRevenues,
        otherRevenue,
        revenueTotal: s.revenueTotal,
        cashTotal: s.cashTotal,
        bankTotal: s.bankTransferTotal,
        paidTotal: s.collectedTotal,
        otherPaidTotal: s.otherCollectedTotal,
        closingBalance: s.closingBalance,
        priorDebtCollected: s.priorDebtCollected ?? 0,
        carryForwardBalance: showCarryoverAccounts
          ? (s.carryForwardBalance ?? s.closingBalance)
          : visibleCarryForward,
      };
    }

    let roomRevenue = 0;
    let channelRevenue = 0;
    const serviceCategoryRevenues: Record<string, number> = {};
    let otherRevenue = 0;
    let revenueTotal = 0;
    let cashTotal = 0;
    let bankTotal = 0;
    let paidTotal = 0;
    let otherPaidTotal = 0;
    let closingBalance = 0;
    let priorDebtCollected = 0;
    let carryForwardBalance = 0;

    for (const group of dayGroups) {
      roomRevenue = addMoney(roomRevenue, group.subtotal.roomRevenue);
      channelRevenue = addMoney(channelRevenue, group.subtotal.channelRevenue);
      for (const [categoryId, amount] of Object.entries(
        group.subtotal.serviceCategoryRevenues,
      )) {
        serviceCategoryRevenues[categoryId] = addMoney(
          serviceCategoryRevenues[categoryId] ?? 0,
          amount,
        );
      }
      otherRevenue = addMoney(otherRevenue, group.subtotal.otherRevenue);
      revenueTotal = addMoney(revenueTotal, group.subtotal.revenueTotal);
      cashTotal = addMoney(cashTotal, group.subtotal.cash);
      bankTotal = addMoney(bankTotal, group.subtotal.bank);
      paidTotal = addMoney(paidTotal, group.subtotal.paidTotal);
      otherPaidTotal = addMoney(otherPaidTotal, group.subtotal.otherPayment);
      closingBalance = addMoney(closingBalance, group.subtotal.closingBalance);
      priorDebtCollected = addMoney(
        priorDebtCollected,
        group.subtotal.priorDebtCollected,
      );
      carryForwardBalance = addMoney(
        carryForwardBalance,
        group.subtotal.carryForwardBalance,
      );
    }

    return {
      roomRevenue,
      channelRevenue,
      serviceCategoryRevenues,
      otherRevenue,
      revenueTotal,
      cashTotal,
      bankTotal,
      paidTotal,
      otherPaidTotal,
      closingBalance,
      priorDebtCollected,
      carryForwardBalance,
    };
  }, [
    filter,
    book.summary,
    dayGroups,
    showChannelRevenue,
    showCarryoverAccounts,
    visibleBaseActivities,
    visibleServiceCategoryIds,
  ]);

  const revenueColSpan =
    1 +
    (showChannelRevenue ? 1 : 0) +
    visibleServiceCategories.length +
    (visibleColumns.otherRevenue ? 1 : 0) +
    1;

  const totalCols =
    3 +
    (visibleColumns.docNumber ? 1 : 0) +
    1 +
    revenueColSpan +
    4 +
    1 +
    (visibleColumns.otherPayment ? 1 : 0) +
    1 +
    (showPriorDebt ? 1 : 0) +
    (showCarryForward ? 1 : 0) +
    (visibleColumns.declaration ? 1 : 0) +
    1;

  function startEditingNote(accountKey: string, currentNote: string) {
    if (!canManage) return;
    setActiveNoteKey(accountKey);
    setTempNoteInput(currentNote);
  }

  async function commitNoteCell(
    accountKey: string,
    baseNote: string,
    roomId?: string | null,
  ) {
    const trimmed = tempNoteInput.trim();
    setActiveNoteKey(null);
    if (trimmed === (baseNote || "")) return;
    if (onUpdateNote) {
      try {
        setSavingNoteKey(accountKey);
        await onUpdateNote(accountKey, trimmed, roomId, baseNote || null);
      } finally {
        setSavingNoteKey(null);
      }
    }
  }

  function renderReadOnlyMoney(amount: number) {
    if (amount === 0) {
      return <span className="text-slate-300 font-normal">—</span>;
    }
    return (
      <span
        className={`tabular-nums ${
          amount < 0 ? "font-semibold text-rose-600" : "font-medium text-slate-800"
        }`}
      >
        {money(amount, currency)}
      </span>
    );
  }

  function renderEditableNoteCell(
    accountKey: string,
    currentNote: string,
    roomId?: string | null,
  ) {
    const isEditing = activeNoteKey === accountKey;
    const isSaving = savingNoteKey === accountKey;

    if (isEditing) {
      return (
        <input
          type="text"
          autoFocus
          value={tempNoteInput}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTempNoteInput(e.target.value)}
          onBlur={() => commitNoteCell(accountKey, currentNote, roomId)}
          onKeyDown={(e) => {
            if (e.key === "Enter")
              commitNoteCell(accountKey, currentNote, roomId);
            if (e.key === "Escape") setActiveNoteKey(null);
          }}
          placeholder="Nhập ghi chú giao ca..."
          className="w-full min-w-[140px] rounded border border-amber-500 bg-white px-1.5 py-0.5 text-xs text-slate-900 shadow-xs outline-none ring-2 ring-amber-300"
        />
      );
    }

    if (isSaving) {
      return (
        <span className="text-xs text-amber-700 italic animate-pulse">
          Đang lưu...
        </span>
      );
    }

    return (
      <button
        type="button"
        onClick={() => startEditingNote(accountKey, currentNote)}
        className={`group w-full rounded px-1.5 py-0.5 text-left text-xs transition-colors focus-visible:outline-none ${
          canManage ? "hover:bg-amber-100/60 cursor-pointer" : "cursor-default"
        }`}
        title={
          canManage
            ? "Click để sửa ghi chú cho dòng này (lưu chung mọi ca/thiết bị)"
            : undefined
        }
      >
        {currentNote ? (
          <span
            className="block truncate max-w-xs text-slate-700 font-medium"
            title={currentNote}
          >
            {currentNote}
          </span>
        ) : (
          <span className="text-slate-300 group-hover:text-amber-700 font-normal">
            —
          </span>
        )}
      </button>
    );
  }

  let runningSequence = 0;

  return (
    <div className="space-y-3">
      {/* Search & Column Visibility Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between print:hidden">
        {onFilterChange ? (
          <div className="relative w-full lg:max-w-sm">
            <label className="sr-only" htmlFor="revenue-book-search">
              Tìm nội dung, phòng hoặc chứng từ
            </label>
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
              <VsIcon name="search" className="text-lg" />
            </div>
            <input
              id="revenue-book-search"
              type="search"
              value={filter}
              onChange={(event) => { onFilterChange(event.target.value); setPage(1); }}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
              placeholder="Tìm số phòng, tên khách, chứng từ..."
            />
          </div>
        ) : null}

        <div role="group" aria-label="Chế độ sổ doanh thu" className="flex flex-wrap gap-2">
          {([
            ["summary", "Tóm tắt"],
            ["spreadsheet", "Bảng tính"],
            ["unpaid", `Khách chưa trả (${unpaidEntries.length})`],
          ] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
              className={`min-h-11 rounded-lg border px-3 text-sm font-semibold whitespace-nowrap focus-visible:outline-2 ${view === key ? "border-emerald-900 bg-emerald-900 text-white" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
              {label}
            </button>
          ))}
        </div>
        {view === "spreadsheet" ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide whitespace-nowrap">
            Cột:
          </span>

          <button
            type="button"
            onClick={() =>
              setShowChannelRevenue(book.hotelId, !showChannelRevenue)
            }
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              showChannelRevenue
                ? "bg-sky-50 text-sky-800 border border-sky-200 shadow-xs"
                : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
            }`}
            title="Bật/Tắt cột Doanh thu kênh bán (OTA, Đại lý)"
          >
            <span>{showChannelRevenue ? "✓" : "+"}</span>
            <span>Doanh thu kênh bán</span>
          </button>

          {activeServiceCategories.map((category) => {
            const isVisible = !hiddenServiceCategorySet.has(category.id);
            return (
              <button
                key={category.id}
                type="button"
                onClick={() =>
                  toggleServiceCategoryColumn(book.hotelId, category.id)
                }
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  isVisible
                    ? "bg-sky-50 text-sky-800 border border-sky-200 shadow-xs"
                    : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
                }`}
                title={`Bật/Tắt cột nhóm dịch vụ ${category.name}`}
              >
                <span>{isVisible ? "✓" : "+"}</span>
                <span>{category.name}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() =>
              setVisibleColumns((p) => ({
                ...p,
                otherRevenue: !p.otherRevenue,
              }))
            }
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              visibleColumns.otherRevenue
                ? "bg-sky-50 text-sky-800 border border-sky-200 shadow-xs"
                : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <span>{visibleColumns.otherRevenue ? "✓" : "+"}</span>
            <span>Dịch vụ khác</span>
          </button>

          <div className="h-4 w-px bg-slate-300 mx-1" />

          <button
            type="button"
            onClick={() =>
              setVisibleColumns((p) => ({ ...p, docNumber: !p.docNumber }))
            }
            className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              visibleColumns.docNumber
                ? "bg-slate-200 text-slate-800 border border-slate-300 shadow-xs"
                : "bg-white text-slate-400 border border-slate-200 line-through"
            }`}
            title="Bật/Tắt cột Số chứng từ"
          >
            <span>Số chứng từ</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setVisibleColumns((p) => ({
                ...p,
                otherPayment: !p.otherPayment,
              }))
            }
            className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              visibleColumns.otherPayment
                ? "bg-slate-200 text-slate-800 border border-slate-300 shadow-xs"
                : "bg-white text-slate-400 border border-slate-200 line-through"
            }`}
            title="Bật/Tắt cột Thanh toán khác"
          >
            <span>TT khác</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPriorDebt(book.hotelId, !showPriorDebt)}
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              showPriorDebt
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-xs"
                : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
            }`}
            title="Bật/Tắt cột Thu nợ tháng trước"
          >
            <span>{showPriorDebt ? "✓" : "+"}</span>
            <span>Thu nợ tháng trước</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCarryForward(book.hotelId, !showCarryForward)}
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              showCarryForward
                ? "bg-amber-50 text-amber-900 border border-amber-200 shadow-xs"
                : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
            }`}
            title="Bật/Tắt cột + Cộng nợ tháng sau (lũy kế chuyển kỳ)"
          >
            <span>{showCarryForward ? "✓" : "+"}</span>
            <span>+ Cộng nợ tháng sau</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setShowCarryoverAccounts(book.hotelId, !showCarryoverAccounts)
            }
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              showCarryoverAccounts
                ? "bg-amber-100 text-amber-950 border border-amber-300 font-semibold shadow-xs"
                : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
            }`}
            title="Hiện các hồ sơ còn nợ/dư cọc từ các tháng trước chưa có phát sinh mới trong kỳ"
          >
            <span>{showCarryoverAccounts ? "✓" : "+"}</span>
            <span>Cộng dồn nợ các tháng</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setVisibleColumns((p) => ({ ...p, declaration: !p.declaration }))
            }
            className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              visibleColumns.declaration
                ? "bg-amber-100 text-amber-900 border border-amber-300 font-semibold shadow-xs"
                : "bg-white text-slate-400 border border-slate-200 line-through"
            }`}
            title="Bật/Tắt cột Khai báo tạm trú"
          >
            <span>Khai báo tạm trú</span>
          </button>
        </div>
        ) : null}
      </div>

      {view === "summary" ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm text-slate-800">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-3 py-3 sm:px-4">Khoản doanh thu</th>
                <th scope="col" className="px-3 py-3 text-right sm:hidden">Số tiền</th>
                <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">Doanh thu</th>
                <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">Thực thu</th>
                <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">Số dư</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleActivities.map(({ entry, date, revenue, payment, collection, closing }) => {
                const collected = payment?.totalAmount ?? collection?.amount;
                const figures = [
                  ["Doanh thu", revenue?.revenueTotal],
                  ["Thực thu", collected],
                  ["Số dư", closing],
                ] as const;
                return (
                  <tr key={`${entry.id}:${date}:${collection?.id ?? "revenue"}`} className="align-middle hover:bg-slate-50">
                    <td className="min-w-0 px-3 py-2 sm:px-4">
                      <button type="button" onClick={() => onSelectEntry(entry.id)} className="min-h-11 w-full text-left font-semibold text-emerald-900 wrap-anywhere hover:underline focus-visible:outline-2">
                        <span className="block">{entry.description}</span>
                        <span className="block font-normal text-slate-600">{[date ? dateLabel(date) : null, entry.roomNumber ? `P. ${entry.roomNumber}` : null].filter(Boolean).join(" · ")}</span>
                      </button>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums sm:hidden">
                      {figures.filter(([, amount]) => amount !== undefined).map(([label, amount]) => (
                        <span key={label} className="block"><span className="text-slate-600">{label} </span><strong className="whitespace-nowrap">{money(amount ?? 0, currency)}</strong></span>
                      ))}
                    </td>
                    {figures.map(([label, amount]) => (
                      <td key={label} className="hidden whitespace-nowrap px-4 py-2 text-right tabular-nums sm:table-cell">{amount === undefined ? "—" : money(amount, currency)}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visibleActivities.length === 0 ? <p className="p-6 text-center text-sm text-slate-600" role="status">Không có khoản doanh thu phù hợp.</p> : null}
          {filter.trim() && filteredActivities.length > 0 ? (
            <dl className="flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-200 bg-slate-50 px-3 py-3 text-sm sm:px-4">
              <div><dt className="inline text-slate-600">Doanh thu tìm thấy </dt><dd className="inline font-semibold tabular-nums">{money(grandTotals.revenueTotal, currency)}</dd></div>
              <div><dt className="inline text-slate-600">Thực thu </dt><dd className="inline font-semibold tabular-nums">{money(grandTotals.paidTotal, currency)}</dd></div>
              <div><dt className="inline text-slate-600">Số dư </dt><dd className="inline font-semibold tabular-nums">{money(grandTotals.closingBalance, currency)}</dd></div>
            </dl>
          ) : null}
          {pageCount > 1 ? (
            <nav aria-label="Phân trang sổ doanh thu" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2 text-sm">
              <span>Trang {activePage}/{pageCount} · {filteredActivities.length} dòng</span>
              <div className="flex gap-3">
                <button type="button" disabled={activePage <= 1} onClick={() => setPage(activePage - 1)} className="min-h-11 px-2 font-semibold text-emerald-900 disabled:text-slate-500">Trang trước</button>
                <button type="button" disabled={activePage >= pageCount} onClick={() => setPage(activePage + 1)} className="min-h-11 px-2 font-semibold text-emerald-900 disabled:text-slate-500">Trang sau</button>
              </div>
            </nav>
          ) : null}
        </div>
      ) : view === "unpaid" ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-rose-50/60 px-4 py-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 text-balance">
                Danh sách khách chưa thanh toán đủ
              </h2>
              <p className="text-sm text-slate-600 text-pretty">
                Tổng hợp các hồ sơ và khoản bổ sung còn phải thu để lễ tân theo dõi và đánh dấu đã thu.
              </p>
            </div>
            <div className="text-right">
              <span className="block text-xs font-medium text-slate-600">
                Tổng còn phải thu ({unpaidEntries.length} khoản)
              </span>
              <span className="text-lg font-bold tabular-nums text-rose-700">
                {money(totalUnpaidAmount, currency)}
              </span>
            </div>
          </div>

          {unpaidEntries.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-600" role="status">
              Không có khách chưa trả trong khoảng thời gian đã chọn.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {unpaidEntries.map((entry) => {
                const amountDue =
                  entry.carryForwardBalance ?? entry.closingBalance;
                const collectedInPeriod = entry.collections.reduce(
                  (sum, col) => addMoney(sum, col.amount),
                  0,
                );
                const canQuickCollect =
                  canManage &&
                  entry.source === "MANUAL" &&
                  !entry.voidedAt &&
                  Boolean(onCollectEntry);
                return (
                  <li
                    key={entry.id}
                    className="flex flex-col gap-3 px-4 py-3.5 hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800 whitespace-nowrap">
                          {entry.roomNumber ? `P. ${entry.roomNumber}` : "Chưa gắn phòng"}
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectEntry(entry.id)}
                          className="text-left text-base font-semibold text-slate-900 hover:text-emerald-900 hover:underline focus-visible:outline-2"
                        >
                          {entry.description}
                        </button>
                        {entry.documentNumber ? (
                          <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                            {entry.documentNumber}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>Ngày: {dateLabel(entry.date)}</span>
                        {(entry.openingBalance ?? 0) > 0 ? (
                          <span className="font-medium text-amber-800">
                            Nợ kỳ trước: {money(entry.openingBalance ?? 0, currency)}
                          </span>
                        ) : null}
                        <span>
                          Phát sinh kỳ này: {money(entry.revenueTotal, currency)}
                        </span>
                        <span>
                          Đã thu kỳ này: {money(collectedInPeriod, currency)}
                        </span>
                      </div>
                      {entry.notes ? (
                        <p className="text-xs text-slate-500 text-pretty">
                          Ghi chú: {entry.notes}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <span className="block text-xs text-slate-500">
                          Còn phải thu
                        </span>
                        <span className="text-base font-bold tabular-nums text-rose-700">
                          {money(amountDue, currency)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canQuickCollect ? (
                          <button
                            type="button"
                            onClick={() => onCollectEntry?.(entry)}
                            className="inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-800 px-3 text-xs font-semibold text-white whitespace-nowrap hover:bg-emerald-900 focus-visible:outline-2"
                          >
                            Thu tiền ngay
                          </button>
                        ) : entry.source === "FOLIO" && canManage ? (
                          <Link
                            href={`/hotels/${book.hotelId}/billing`}
                            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-emerald-700 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 whitespace-nowrap hover:bg-emerald-100 focus-visible:outline-2"
                          >
                            Thu tại Thu ngân
                          </Link>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onSelectEntry(entry.id)}
                          className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 focus-visible:outline-2"
                        >
                          Chi tiết
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
      <div className="overflow-x-auto rounded-2xl border border-slate-300 bg-white shadow-xs max-h-[75vh]">
        <table className="w-full min-w-[1200px] border-collapse text-xs text-left">
          {/* Header 4 Tiers */}
          <thead className="sticky top-0 z-20 bg-slate-100 text-slate-800 shadow-xs">
            {/* Tier 1 */}
            <tr className="border-b border-slate-300 font-semibold text-center divide-x divide-slate-300">
              <th rowSpan={4} className="px-2 py-2 w-12 bg-slate-100 text-center">
                TT
              </th>
              <th rowSpan={4} className="px-2 py-2 w-24 bg-slate-100">
                Ngày/Tháng
              </th>
              <th rowSpan={4} className="px-2 py-2 w-20 bg-slate-100">
                Số phòng
              </th>
              {visibleColumns.docNumber && (
                <th rowSpan={4} className="px-2 py-2 w-32 bg-slate-100">
                  Số chứng từ (Hóa đơn/Phiếu thu)
                </th>
              )}
              <th rowSpan={4} className="px-3 py-2 min-w-[180px] bg-slate-100">
                Diễn giải
              </th>
              <th
                colSpan={revenueColSpan}
                className="px-2 py-1.5 bg-sky-100/90 text-sky-950 font-bold border-b border-sky-300"
              >
                Doanh thu dịch vụ
              </th>
              <th
                colSpan={4}
                className="px-2 py-1.5 bg-emerald-100/90 text-emerald-950 font-bold border-b border-emerald-300"
              >
                Khách hàng thanh toán
              </th>
              <th
                rowSpan={4}
                className="px-2 py-2 w-28 bg-emerald-50 text-emerald-900 font-bold"
              >
                Tổng thanh toán
              </th>
              {visibleColumns.otherPayment && (
                <th rowSpan={4} className="px-2 py-2 w-24 bg-slate-100">
                  Thanh toán khác
                </th>
              )}
              <th
                rowSpan={4}
                title="Còn nợ = Doanh thu trong kỳ − Đã thu trong kỳ + Điều chỉnh cọc. Số âm là khách trả trước hoặc dư đặt cọc."
                className="px-2 py-2 w-28 bg-amber-100/70 text-amber-950 font-bold"
              >
                Còn nợ
              </th>
              {showPriorDebt && (
                <th
                  rowSpan={4}
                  title="Số tiền đã thu trong kỳ được dùng để giải nợ tồn từ kỳ/tháng trước"
                  className="px-2 py-2 w-28 bg-emerald-50 text-emerald-950 font-bold"
                >
                  Thu nợ tháng trước
                </th>
              )}
              {showCarryForward && (
                <th
                  rowSpan={4}
                  title="Số dư công nợ lũy kế chuyển sang tháng/kỳ sau (= Đầu kỳ + Còn nợ trong kỳ)"
                  className="px-2 py-2 w-28 bg-amber-50 text-amber-950 font-bold"
                >
                  + Cộng nợ tháng sau
                </th>
              )}
              {visibleColumns.declaration && (
                <th rowSpan={4} className="px-2 py-2 w-24 bg-slate-100">
                  Khai báo
                </th>
              )}
              <th rowSpan={4} className="px-2 py-2 min-w-[140px] bg-slate-100">
                Ghi chú
              </th>
            </tr>

            {/* Tier 2 */}
            <tr className="border-b border-slate-300 font-semibold text-center divide-x divide-slate-300">
              <th
                rowSpan={3}
                className="px-2 py-1.5 w-24 bg-sky-50/90 text-sky-900"
              >
                Tiền phòng
              </th>
              {showChannelRevenue && (
                <th
                  rowSpan={3}
                  className="px-2 py-1.5 w-28 bg-sky-50/90 text-sky-900"
                >
                  Doanh thu kênh bán
                </th>
              )}
              {visibleServiceCategories.map((category) => (
                <th
                  key={category.id}
                  rowSpan={3}
                  className="px-2 py-1.5 w-24 bg-sky-50/90 text-sky-900"
                >
                  {category.name}
                </th>
              ))}
              {visibleColumns.otherRevenue && (
                <th
                  rowSpan={3}
                  className="px-2 py-1.5 w-24 bg-sky-50/90 text-sky-900"
                >
                  Dịch vụ khác
                </th>
              )}
              <th
                rowSpan={3}
                className="px-2 py-1.5 w-28 bg-sky-200/80 font-bold text-sky-950"
              >
                Tổng doanh thu
              </th>
              <th
                rowSpan={3}
                className="px-2 py-1.5 w-24 bg-emerald-50/70 text-emerald-950"
              >
                Ngày thanh toán
              </th>
              <th
                colSpan={3}
                className="px-2 py-1 bg-emerald-100/70 font-semibold border-b border-emerald-200 text-emerald-950"
              >
                Số tiền
              </th>
            </tr>

            {/* Tier 3 */}
            <tr className="border-b border-slate-300 font-semibold text-center divide-x divide-slate-300">
              <th
                rowSpan={2}
                className="px-2 py-1.5 w-24 bg-emerald-50/70 text-emerald-950"
              >
                Tiền mặt
              </th>
              <th
                colSpan={2}
                className="px-2 py-1 bg-emerald-100/60 font-semibold border-b border-emerald-200 text-emerald-950"
              >
                Chuyển khoản
              </th>
            </tr>

            {/* Tier 4 */}
            <tr className="border-b border-slate-300 font-semibold text-center divide-x divide-slate-300">
              <th className="px-2 py-1 w-16 bg-emerald-50/50 text-emerald-950 font-mono">
                Giờ CK
              </th>
              <th className="px-2 py-1 w-24 bg-emerald-50/50 text-emerald-950 font-semibold">
                Số tiền
              </th>
            </tr>

            {/* Balance Adjustment Row */}
            {book.summary.balanceAdjustment !== 0 && (
              <tr className="bg-amber-50/50 text-amber-900 border-b border-amber-200 text-xs">
                <td
                  colSpan={3 + (visibleColumns.docNumber ? 1 : 0) + 1}
                  className="px-3 py-1"
                >
                  Điều chỉnh công nợ không qua thu tiền
                </td>
                <td
                  colSpan={revenueColSpan + 4}
                  className="px-3 py-1 text-right text-amber-700"
                >
                  Phân bổ đặt cọc / cấn trừ công nợ:
                </td>
                <td
                  colSpan={visibleColumns.otherPayment ? 2 : 1}
                  className="px-2 py-1 text-right tabular-nums"
                >
                  —
                </td>
                <td className="px-2 py-1 text-right font-semibold tabular-nums">
                  {money(book.summary.balanceAdjustment, currency)}
                </td>
                <td
                  colSpan={1 + (visibleColumns.declaration ? 1 : 0)}
                  className="px-2 py-1 text-xs text-amber-800 text-right"
                >
                  —
                </td>
              </tr>
            )}
          </thead>

          {/* Table Body */}
          <tbody className="divide-y divide-slate-200 bg-white">
            {dayGroups.length === 0 ? (
              <tr>
                <td
                  colSpan={totalCols}
                  className="px-4 py-12 text-center text-slate-500 text-sm"
                >
                  {filter
                    ? "Không có bản ghi nào phù hợp với bộ lọc."
                    : "Chưa có phát sinh trong kỳ này."}
                </td>
              </tr>
            ) : (
              dayGroups.map((group) => {
                const sub = group.subtotal;

                return (
                  <Fragment key={`day-${group.date || "none"}`}>
                    {group.activities.map((act) => {
                      runningSequence++;
                      const seq = runningSequence;
                      const { entry, collection, payment } = act;
                      const local = payment
                        ? localParts(payment.receivedAt, book.timeZone)
                        : collection
                          ? localParts(collection.receivedAt, book.timeZone)
                          : null;

                      const amounts = resolveActivityAmounts(
                        act,
                        showChannelRevenue,
                        visibleServiceCategoryIds,
                      );

                      const bankLocal = payment?.bankTransferAt
                        ? localParts(payment.bankTransferAt, book.timeZone)
                        : amounts.bank !== 0 && local
                          ? local
                          : null;
                      const paymentDateText = local ? dateLabel(local.date) : "";
                      const bankTimeText =
                        amounts.bank !== 0 && bankLocal ? bankLocal.time : "";

                      return (
                        <tr
                          key={`act-${entry.id}-${act.date}-${payment?.id ?? collection?.id ?? "rev"}-${seq}`}
                          className="hover:bg-sky-50/30 transition-colors divide-x divide-slate-100"
                        >
                          <td className="px-2 py-2 text-center text-slate-500 font-mono">
                            {seq}
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap text-slate-700 font-mono text-center">
                            {act.date ? dateLabel(act.date) : "—"}
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap text-center font-medium text-slate-800">
                            {entry.roomNumber ? (
                              `P.${entry.roomNumber}`
                            ) : (
                              <span className="text-slate-300 font-normal">
                                —
                              </span>
                            )}
                          </td>
                          {visibleColumns.docNumber && (
                            <td className="px-2 py-2 text-slate-600 font-mono text-center">
                              {entry.documentNumber || (
                                <span className="text-slate-300 font-normal">
                                  —
                                </span>
                              )}
                            </td>
                          )}
                          <td className="px-2 py-2 font-medium">
                            <div className="group/desc flex items-center justify-between gap-1 w-full">
                              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                                <span
                                  className="text-slate-800 truncate"
                                  title={entry.description}
                                >
                                  {entry.description || "—"}
                                </span>
                                {entry.source === "MANUAL" && (
                                  <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
                                    {entry.voidedAt ? "Đã hủy" : "Bổ sung"}
                                  </span>
                                )}
                                {entry.hasOpenReceivable && entry.closingBalance > 0 && (
                                  <span
                                    title={entry.receivableNotes || undefined}
                                    className="inline-block rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-800 whitespace-nowrap"
                                  >
                                    {entry.receivableNotes?.toLowerCase().includes("không trả tiền")
                                      ? "Khách không trả tiền"
                                      : "Công nợ"}
                                  </span>
                                )}
                                {amounts.paidTotal < 0 && (
                                  <span className="inline-block rounded bg-sky-100 px-1.5 py-0.5 text-xs font-semibold text-sky-800 whitespace-nowrap">
                                    Trả lại khách
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-0.5 opacity-0 group-hover/desc:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectEntry(entry.id);
                                  }}
                                  className="p-1 text-slate-400 hover:text-[var(--primary)] hover:bg-slate-100 rounded transition-all cursor-pointer"
                                  title="Xem chi tiết khoản phát sinh"
                                >
                                  <VsIcon name="visibility" className="text-sm" />
                                </button>
                              </div>
                            </div>
                          </td>

                          {/* Doanh thu Tiền phòng (Read-only system value) */}
                          <td className="px-2 py-2 text-right tabular-nums text-slate-800">
                            {renderReadOnlyMoney(amounts.roomRevenue)}
                          </td>

                          {/* Doanh thu Kênh bán (OTA / Đại lý) */}
                          {showChannelRevenue && (
                            <td className="px-2 py-2 text-right tabular-nums text-slate-800">
                              {renderReadOnlyMoney(amounts.channelRevenue)}
                            </td>
                          )}

                          {/* Doanh thu theo nhóm dịch vụ đang kích hoạt */}
                          {visibleServiceCategories.map((category) => (
                            <td
                              key={category.id}
                              className="px-2 py-2 text-right tabular-nums text-slate-800"
                            >
                              {renderReadOnlyMoney(
                                amounts.serviceCategoryRevenues[category.id] ?? 0,
                              )}
                            </td>
                          ))}

                          {/* Doanh thu Dịch vụ khác (Read-only system value) */}
                          {visibleColumns.otherRevenue && (
                            <td className="px-2 py-2 text-right tabular-nums text-slate-800">
                              {renderReadOnlyMoney(amounts.otherRevenue)}
                            </td>
                          )}

                          {/* Tổng doanh thu (Read-only system calculated) */}
                          <td
                            className={`px-2 py-2 text-right tabular-nums font-semibold bg-sky-50/60 ${
                              amounts.revenueTotal < 0
                                ? "text-rose-600"
                                : "text-sky-950"
                            }`}
                          >
                            {amounts.revenueTotal !== 0
                              ? money(amounts.revenueTotal, currency)
                              : "—"}
                          </td>

                          {/* Ngày tháng thanh toán (Read-only system value) */}
                          <td className="px-2 py-2 text-center font-mono whitespace-nowrap text-slate-700">
                            {paymentDateText || (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          {/* Tiền mặt (Read-only system value) */}
                          <td className="px-2 py-2 text-right tabular-nums">
                            {renderReadOnlyMoney(amounts.cash)}
                          </td>

                          {/* Giờ CK (Read-only system value) */}
                          <td className="px-2 py-2 text-center font-mono whitespace-nowrap text-slate-700">
                            {bankTimeText || (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          {/* Số tiền CK (Read-only system value) */}
                          <td className="px-2 py-2 text-right tabular-nums">
                            {renderReadOnlyMoney(amounts.bank)}
                          </td>

                          {/* Tổng tiền thanh toán (Read-only system calculated) */}
                          <td
                            className={`px-2 py-2 text-right tabular-nums font-bold bg-emerald-50/40 ${
                              amounts.paidTotal < 0
                                ? "text-rose-600"
                                : "text-emerald-900"
                            }`}
                          >
                            {amounts.paidTotal !== 0
                              ? money(amounts.paidTotal, currency)
                              : "—"}
                          </td>

                          {/* Thanh toán khác (Read-only system value) */}
                          {visibleColumns.otherPayment && (
                            <td className="px-2 py-2 text-right tabular-nums">
                              {renderReadOnlyMoney(amounts.otherPayment)}
                            </td>
                          )}

                          {/* Còn nợ (Read-only system calculated) */}
                          <td
                            title={
                              (act.closing ?? 0) < 0
                                ? "Khách trả trước hoặc dư đặt cọc (chưa cấn trừ hết vào doanh thu trong kỳ)"
                                : undefined
                            }
                            className={`px-2 py-2 text-right tabular-nums font-semibold ${
                              (act.closing ?? 0) < 0
                                ? "text-amber-800 font-bold"
                                : "text-slate-900"
                            }`}
                          >
                            {act.closing !== undefined
                              ? money(act.closing, currency)
                              : "—"}
                          </td>

                          {/* Thu nợ tháng trước */}
                          {showPriorDebt && (
                            <td className="px-2 py-2 text-right tabular-nums font-medium text-emerald-800">
                              {act.priorDebtCollected !== undefined &&
                              act.priorDebtCollected !== 0
                                ? money(act.priorDebtCollected, currency)
                                : "—"}
                            </td>
                          )}

                          {/* + Cộng nợ tháng sau */}
                          {showCarryForward && (
                            <td
                              className={`px-2 py-2 text-right tabular-nums font-semibold ${
                                (act.carryForwardBalance ?? 0) < 0
                                  ? "text-amber-800"
                                  : (act.carryForwardBalance ?? 0) > 0
                                    ? "text-rose-700"
                                    : "text-slate-700"
                              }`}
                            >
                              {act.carryForwardBalance !== undefined
                                ? money(act.carryForwardBalance, currency)
                                : "—"}
                            </td>
                          )}

                          {/* Khai báo (BCA) */}
                          {visibleColumns.declaration && (
                            <td className="px-2 py-2 text-center whitespace-nowrap">
                              {entry.declarationStatus ? (
                                <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 whitespace-nowrap">
                                  {declarationLabels[entry.declarationStatus] ??
                                    "Chưa xác định"}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                          )}

                          {/* Ghi chú (Durable inline editable note) */}
                          <td className="px-2 py-1 text-slate-700 text-xs max-w-xs">
                            {renderEditableNoteCell(
                              entry.id,
                              entry.notes ?? "",
                              entry.roomId,
                            )}
                          </td>
                        </tr>
                      );
                    })}

                    {/* Subtotal Row for this Day (Cộng ngày) */}
                    {group.date && (
                      <tr className="bg-slate-100/90 font-bold border-y-2 border-slate-300 text-slate-900 divide-x divide-slate-300">
                        <td
                          colSpan={3 + (visibleColumns.docNumber ? 1 : 0) + 1}
                          className="px-3 py-1.5 text-left text-slate-800"
                        >
                          Cộng ngày {dateLabel(group.date)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {money(sub.roomRevenue, currency)}
                        </td>
                        {showChannelRevenue && (
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {money(sub.channelRevenue, currency)}
                          </td>
                        )}
                        {visibleServiceCategories.map((category) => (
                          <td
                            key={category.id}
                            className="px-2 py-1.5 text-right tabular-nums"
                          >
                            {money(
                              sub.serviceCategoryRevenues[category.id] ?? 0,
                              currency,
                            )}
                          </td>
                        ))}
                        {visibleColumns.otherRevenue && (
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {money(sub.otherRevenue, currency)}
                          </td>
                        )}
                        <td className="px-2 py-1.5 text-right tabular-nums text-sky-950 font-extrabold bg-sky-200/60">
                          {money(sub.revenueTotal, currency)}
                        </td>
                        <td className="px-2 py-1.5 text-center text-slate-400">
                          —
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {money(sub.cash, currency)}
                        </td>
                        <td className="px-2 py-1.5 text-center text-slate-400">
                          —
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {money(sub.bank, currency)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-emerald-900 font-extrabold">
                          {money(sub.paidTotal, currency)}
                        </td>
                        {visibleColumns.otherPayment && (
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {money(sub.otherPayment, currency)}
                          </td>
                        )}
                        <td
                          className={`px-2 py-1.5 text-right tabular-nums font-extrabold ${
                            sub.hasClosing && sub.closingBalance < 0
                              ? "text-amber-800"
                              : ""
                          }`}
                        >
                          {sub.hasClosing
                            ? money(sub.closingBalance, currency)
                            : "—"}
                        </td>
                        {showPriorDebt && (
                          <td className="px-2 py-1.5 text-right tabular-nums font-extrabold text-emerald-800">
                            {sub.hasClosing
                              ? money(sub.priorDebtCollected, currency)
                              : "—"}
                          </td>
                        )}
                        {showCarryForward && (
                          <td
                            className={`px-2 py-1.5 text-right tabular-nums font-extrabold ${
                              sub.hasClosing && sub.carryForwardBalance < 0
                                ? "text-amber-800"
                                : ""
                            }`}
                          >
                            {sub.hasClosing
                              ? money(sub.carryForwardBalance, currency)
                              : "—"}
                          </td>
                        )}
                        {visibleColumns.declaration && (
                          <td className="px-2 py-1.5 text-center text-slate-400">
                            —
                          </td>
                        )}
                        <td className="px-2 py-1.5 text-slate-500 font-normal text-right text-xs">
                          Tổng ngày {dateLabel(group.date)}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}

            {/* Grand Total Row (TỔNG KỲ hoặc TỔNG TÌM KIẾM) */}
            <tr className="bg-slate-200 font-bold border-t-2 border-slate-400 text-slate-950 divide-x divide-slate-300 text-sm">
              <td
                colSpan={3 + (visibleColumns.docNumber ? 1 : 0) + 1}
                className="px-3 py-2.5 text-left uppercase tracking-wider font-extrabold"
              >
                {filter.trim() ? "TỔNG TÌM KIẾM" : "TỔNG KỲ"}
              </td>
              <td className="px-2 py-2.5 text-right tabular-nums">
                {money(grandTotals.roomRevenue, currency)}
              </td>
              {showChannelRevenue && (
                <td className="px-2 py-2.5 text-right tabular-nums">
                  {money(grandTotals.channelRevenue, currency)}
                </td>
              )}
              {visibleServiceCategories.map((category) => (
                <td
                  key={category.id}
                  className="px-2 py-2.5 text-right tabular-nums"
                >
                  {money(
                    grandTotals.serviceCategoryRevenues[category.id] ?? 0,
                    currency,
                  )}
                </td>
              ))}
              {visibleColumns.otherRevenue && (
                <td className="px-2 py-2.5 text-right tabular-nums">
                  {money(grandTotals.otherRevenue, currency)}
                </td>
              )}
              <td className="px-2 py-2.5 text-right tabular-nums font-black bg-sky-300/80 text-sky-950">
                {money(grandTotals.revenueTotal, currency)}
              </td>
              <td className="px-2 py-2.5 text-center text-slate-400 font-normal">
                —
              </td>
              <td className="px-2 py-2.5 text-right tabular-nums">
                {money(grandTotals.cashTotal, currency)}
              </td>
              <td className="px-2 py-2.5 text-center text-slate-400 font-normal">
                —
              </td>
              <td className="px-2 py-2.5 text-right tabular-nums">
                {money(grandTotals.bankTotal, currency)}
              </td>
              <td className="px-2 py-2.5 text-right tabular-nums font-black text-emerald-950">
                {money(grandTotals.paidTotal, currency)}
              </td>
              {visibleColumns.otherPayment && (
                <td className="px-2 py-2.5 text-right tabular-nums">
                  {money(grandTotals.otherPaidTotal, currency)}
                </td>
              )}
              <td
                className={`px-2 py-2.5 text-right tabular-nums font-black ${
                  grandTotals.closingBalance < 0
                    ? "text-amber-800"
                    : "text-slate-950"
                }`}
              >
                {money(grandTotals.closingBalance, currency)}
              </td>
              {showPriorDebt && (
                <td className="px-2 py-2.5 text-right tabular-nums font-black text-emerald-800">
                  {money(grandTotals.priorDebtCollected, currency)}
                </td>
              )}
              {showCarryForward && (
                <td
                  className={`px-2 py-2.5 text-right tabular-nums font-black ${
                    grandTotals.carryForwardBalance < 0
                      ? "text-amber-800"
                      : "text-slate-950"
                  }`}
                >
                  {money(grandTotals.carryForwardBalance, currency)}
                </td>
              )}
              {visibleColumns.declaration && (
                <td className="px-2 py-2.5 text-center text-slate-400 font-normal">
                  —
                </td>
              )}
              <td className="px-2 py-2.5 text-right text-xs text-slate-600 font-normal">
                {book.currency}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}
