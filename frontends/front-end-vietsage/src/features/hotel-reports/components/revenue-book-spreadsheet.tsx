"use client";

import { Fragment, useMemo, useState } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { useRevenueBookCustomStore } from "../store/revenue-book-custom-store";
import { RevenueBookDialog } from "./revenue-book-dialog";
import type {
  EditRevenueBookCellField,
  EditRevenueBookCellInput,
  RevenueBook,
  RevenueBookEntry,
} from "../types/revenue-book-contract";
import {
  a21HotelId,
  BREAKFAST_REVENUE_ID,
  activityRefundAmount,
  addMoney,
  compactA21ImportedActivities,
  buildActivities,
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

function formatMonthLabel(ym: string): string {
  const [year, month] = ym.split("-");
  return year && month ? `${month}/${year}` : ym;
}

interface RevenueBookSpreadsheetProps {
  book: RevenueBook;
  currency: string;
  filter: string;
  onFilterChange?: (value: string) => void;
  canManage: boolean;
  canOwnerEdit: boolean;
  canToggleFrontdeskEdit?: boolean;
  allowFrontdeskEdit?: boolean;
  togglingFrontdeskEdit?: boolean;
  onToggleFrontdeskEdit?: (nextValue: boolean) => void;
  onSelectEntry: (id: string) => void;
  onCancelDeferEntry?: (entry: RevenueBookEntry) => void;
  onClickGrandDebtTotal?: (entries: RevenueBookEntry[]) => void;
  onClickGrandDeferredTotal?: (entries: RevenueBookEntry[]) => void;
  onUpdateNote?: (
    accountKey: string,
    notes: string,
    roomId?: string | null,
    expectedPriorNote?: string | null,
  ) => Promise<void>;
  onUpdateDescription?: (
    entry: RevenueBookEntry,
    description: string,
  ) => Promise<void>;
  onEditCell?: (input: EditRevenueBookCellInput) => Promise<void>;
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
    changeAmount: number;
    refund: number;
    closingBalance: number;
    priorDebtCollected: number;
    deferredOutAmount: number;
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

  const refund = activityRefundAmount(act);
  const changeAmount = payment?.changeAmount ?? collection?.changeAmount ?? 0;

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
    changeAmount,
    refund,
  };
}

type RevenueSubtotal = Pick<
  DayGroup["subtotal"],
  "roomRevenue" | "channelRevenue" | "serviceCategoryRevenues" | "otherRevenue" | "revenueTotal"
>;

function addRevenueSubtotal(target: RevenueSubtotal, amounts: RevenueSubtotal) {
  target.roomRevenue = addMoney(target.roomRevenue, amounts.roomRevenue);
  target.channelRevenue = addMoney(target.channelRevenue, amounts.channelRevenue);
  for (const [categoryId, amount] of Object.entries(amounts.serviceCategoryRevenues)) {
    target.serviceCategoryRevenues[categoryId] = addMoney(
      target.serviceCategoryRevenues[categoryId] ?? 0,
      amount,
    );
  }
  target.otherRevenue = addMoney(target.otherRevenue, amounts.otherRevenue);
  target.revenueTotal = addMoney(target.revenueTotal, amounts.revenueTotal);
}

export function RevenueBookSpreadsheet({
  book,
  currency,
  filter,
  onFilterChange,
  canManage,
  canOwnerEdit,
  canToggleFrontdeskEdit = false,
  allowFrontdeskEdit = false,
  togglingFrontdeskEdit = false,
  onToggleFrontdeskEdit,
  onSelectEntry,
  onCancelDeferEntry,
  onClickGrandDebtTotal,
  onClickGrandDeferredTotal,
  onUpdateNote,
  onUpdateDescription,
  onEditCell,
}: RevenueBookSpreadsheetProps) {
  const showChannelRevenue = useRevenueBookCustomStore((state) =>
    Boolean(state.showChannelRevenueByHotel[book.hotelId]),
  );
  const setShowChannelRevenue = useRevenueBookCustomStore(
    (state) => state.setShowChannelRevenue,
  );
  const showPriorDebt = useMemo(
    () => book.entries.some((entry) => (entry.priorDebtCollected ?? 0) > 0),
    [book.entries],
  );
  const showDeferredOut = useMemo(
    () =>
      book.entries.some(
        (entry) =>
          Boolean(entry.deferredToMonth) || (entry.deferredOutAmount ?? 0) > 0,
      ),
    [book.entries],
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
        (category) =>
          category.id === BREAKFAST_REVENUE_ID || !hiddenServiceCategorySet.has(category.id),
      ),
    [activeServiceCategories, hiddenServiceCategorySet],
  );
  const visibleServiceCategoryIds = useMemo(
    () => new Set(visibleServiceCategories.map((category) => category.id)),
    [visibleServiceCategories],
  );
  const [visibleColumns, setVisibleColumns] = useState({
    docNumber: book.hotelId !== a21HotelId,
    otherRevenue: true,
    otherPayment: true,
    declaration: false,
  });

  // Active inline editor state for durable notes, manual descriptions, and owner Excel cells.
  const [activeNoteKey, setActiveNoteKey] = useState<string | null>(null);
  const [tempNoteInput, setTempNoteInput] = useState("");
  const [savingNoteKey, setSavingNoteKey] = useState<string | null>(null);
  const [activeDescKey, setActiveDescKey] = useState<string | null>(null);
  const [tempDescInput, setTempDescInput] = useState("");
  const [savingDescKey, setSavingDescKey] = useState<string | null>(null);
  const [activeMoneyCellKey, setActiveMoneyCellKey] = useState<string | null>(null);
  const [tempMoneyInput, setTempMoneyInput] = useState("");
  const [savingMoneyCellKey, setSavingMoneyCellKey] = useState<string | null>(null);

  const allActivities = useMemo(() => buildActivities(book), [book]);
  const [selectedBreakfast, setSelectedBreakfast] = useState<{
    entryId: string;
    date: string;
  } | null>(null);
  const breakfastActivity = selectedBreakfast
    ? allActivities.find((activity) =>
        activity.entry.id === selectedBreakfast.entryId &&
        activity.date === selectedBreakfast.date &&
        activity.revenue?.breakfastDetails?.length,
      )
    : undefined;

  const filteredActivities = useMemo(() => {
    if (!filter.trim()) return allActivities;
    const lower = filter.trim().toLocaleLowerCase("vi");
    return allActivities.filter((act) => {
      const { entry } = act;
      const text =
        `${entry.description} ${entry.roomNumber ?? ""} ${entry.documentNumber ?? ""} ${entry.notes ?? ""} ${act.date}`.toLocaleLowerCase(
          "vi",
        );
      return text.includes(lower);
    });
  }, [allActivities, filter]);

  const { displayRows, subtotalRows } = useMemo(
    () => compactA21ImportedActivities(book.hotelId, filteredActivities),
    [book.hotelId, filteredActivities],
  );

  const dayGroups = useMemo<DayGroup[]>(() => {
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
            changeAmount: 0,
            refund: 0,
            closingBalance: 0,
            priorDebtCollected: 0,
            deferredOutAmount: 0,
            hasClosing: false,
          },
        };
        groups.push(currentGroup);
      }
      currentGroup.activities.push(act);

      const amounts = resolveActivityAmounts(
        subtotalRows.get(act) ?? act,
        showChannelRevenue,
        visibleServiceCategoryIds,
      );
      addRevenueSubtotal(currentGroup.subtotal, amounts);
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
      currentGroup.subtotal.changeAmount = addMoney(
        currentGroup.subtotal.changeAmount,
        amounts.changeAmount,
      );
      currentGroup.subtotal.refund = addMoney(
        currentGroup.subtotal.refund,
        amounts.refund,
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
        currentGroup.subtotal.deferredOutAmount = addMoney(
          currentGroup.subtotal.deferredOutAmount,
          act.entry.deferredOutAmount ?? 0,
        );
      }
    }
    return groups;
  }, [filteredActivities, showChannelRevenue, subtotalRows, visibleServiceCategoryIds]);

  const openDebtEntries = useMemo(() => {
    const seen = new Set<string>();
    const list: RevenueBookEntry[] = [];
    for (const act of filteredActivities) {
      const e = act.entry;
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      const remaining = e.carryForwardBalance ?? e.closingBalance;
      if (remaining > 0) {
        list.push(e);
      }
    }
    return list;
  }, [filteredActivities]);

  const deferredOutEntries = useMemo(() => {
    const seen = new Set<string>();
    const list: RevenueBookEntry[] = [];
    for (const act of filteredActivities) {
      const e = act.entry;
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      if (e.deferredToMonth && (e.deferredOutAmount ?? 0) > 0) {
        list.push(e);
      }
    }
    return list;
  }, [filteredActivities]);

  // Period totals: authoritative backend summary when unfiltered; exact filtered sum when searching.
  const grandTotals = useMemo(() => {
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
      let roomRevenue = showChannelRevenue
        ? s.roomRevenue
        : addMoney(s.roomRevenue, s.channelRevenue);
      let channelRevenue = showChannelRevenue ? s.channelRevenue : 0;
      for (const [source, projected] of subtotalRows) {
        const previous = resolveActivityAmounts(source, showChannelRevenue, visibleServiceCategoryIds);
        const current = resolveActivityAmounts(projected, showChannelRevenue, visibleServiceCategoryIds);
        roomRevenue = addMoney(roomRevenue, current.roomRevenue - previous.roomRevenue);
        channelRevenue = addMoney(channelRevenue, current.channelRevenue - previous.channelRevenue);
        otherRevenue = addMoney(otherRevenue, current.otherRevenue - previous.otherRevenue);
        for (const [categoryId, amount] of Object.entries(previous.serviceCategoryRevenues)) {
          serviceCategoryRevenues[categoryId] = addMoney(serviceCategoryRevenues[categoryId] ?? 0, -amount);
        }
        for (const [categoryId, amount] of Object.entries(current.serviceCategoryRevenues)) {
          serviceCategoryRevenues[categoryId] = addMoney(serviceCategoryRevenues[categoryId] ?? 0, amount);
        }
      }
      return {
        roomRevenue,
        channelRevenue,
        serviceCategoryRevenues,
        otherRevenue,
        revenueTotal: s.revenueTotal,
        cashTotal: s.cashTotal,
        bankTotal: s.bankTransferTotal,
        paidTotal: s.collectedTotal,
        changeAmountTotal: dayGroups.reduce(
          (sum, g) => addMoney(sum, g.subtotal.changeAmount),
          0,
        ),
        otherPaidTotal: s.otherCollectedTotal,
        refundTotal:
          s.refundTotal ??
          dayGroups.reduce((sum, g) => addMoney(sum, g.subtotal.refund), 0),
        closingBalance: s.closingBalance,
        priorDebtCollected: s.priorDebtCollected ?? 0,
        deferredOutTotal: s.deferredOutTotal ?? 0,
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
    let changeAmountTotal = 0;
    let otherPaidTotal = 0;
    let refundTotal = 0;
    let closingBalance = 0;
    let priorDebtCollected = 0;
    let deferredOutTotal = 0;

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
      changeAmountTotal = addMoney(
        changeAmountTotal,
        group.subtotal.changeAmount,
      );
      otherPaidTotal = addMoney(otherPaidTotal, group.subtotal.otherPayment);
      refundTotal = addMoney(refundTotal, group.subtotal.refund);
      closingBalance = addMoney(closingBalance, group.subtotal.closingBalance);
      priorDebtCollected = addMoney(
        priorDebtCollected,
        group.subtotal.priorDebtCollected,
      );
      deferredOutTotal = addMoney(
        deferredOutTotal,
        group.subtotal.deferredOutAmount,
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
      changeAmountTotal,
      otherPaidTotal,
      refundTotal,
      closingBalance,
      priorDebtCollected,
      deferredOutTotal,
    };
  }, [
    filter,
    book.summary,
    dayGroups,
    showChannelRevenue,
    subtotalRows,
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
    5 +
    1 +
    (visibleColumns.otherPayment ? 1 : 0) +
    1 +
    (showPriorDebt ? 1 : 0) +
    (showDeferredOut ? 1 : 0) +
    (visibleColumns.declaration ? 1 : 0) +
    1;

  function startEditingDescription(entry: RevenueBookEntry) {
    if (
      !canOwnerEdit ||
      entry.source !== "MANUAL" ||
      Boolean(entry.voidedAt) ||
      !onUpdateDescription
    ) {
      return;
    }
    setActiveDescKey(entry.id);
    setTempDescInput(entry.description ?? "");
  }

  async function commitDescriptionCell(entry: RevenueBookEntry) {
    const trimmed = tempDescInput.trim();
    setActiveDescKey(null);
    if (!trimmed || trimmed === (entry.description ?? "")) return;
    if (onUpdateDescription) {
      try {
        setSavingDescKey(entry.id);
        await onUpdateDescription(entry, trimmed);
      } finally {
        setSavingDescKey(null);
      }
    }
  }

  function startEditingNote(accountKey: string, currentNote: string) {
    if (!canManage || accountKey.startsWith("vietsage-settlement:")) return;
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

  function startEditingMoneyCell(cellKey: string, currentAmount: number) {
    if (!canOwnerEdit || !onEditCell) return;
    setActiveMoneyCellKey(cellKey);
    setTempMoneyInput(
      currentAmount > 0
        ? new Intl.NumberFormat("vi-VN").format(Math.round(currentAmount))
        : "",
    );
  }

  function formatMoneyInput(value: string) {
    const digits = value.replace(/\D/g, "");
    return digits ? new Intl.NumberFormat("vi-VN").format(Number(digits)) : "";
  }

  async function commitMoneyCell(
    cellKey: string,
    currentAmount: number,
    payload: Omit<EditRevenueBookCellInput, "amount">,
  ) {
    const cleaned = tempMoneyInput.trim().replace(/[.,\s₫đ]/g, "");
    setActiveMoneyCellKey(null);
    const parsed = cleaned === "" ? 0 : Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    if (Math.abs(parsed - currentAmount) < 0.01) return;
    if (onEditCell) {
      try {
        setSavingMoneyCellKey(cellKey);
        await onEditCell({ ...payload, amount: parsed });
      } finally {
        setSavingMoneyCellKey(null);
      }
    }
  }

  function renderEditableMoneyCell(
    cellKey: string,
    amount: number,
    canEditThisCell: boolean,
    payload: Omit<EditRevenueBookCellInput, "amount">,
  ) {
    if (!canOwnerEdit || !canEditThisCell || !onEditCell) {
      return renderReadOnlyMoney(amount);
    }

    const isEditing = activeMoneyCellKey === cellKey;
    const isSaving = savingMoneyCellKey === cellKey;

    if (isEditing) {
      return (
        <input
          type="text"
          inputMode="numeric"
          autoFocus
          value={tempMoneyInput}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTempMoneyInput(formatMoneyInput(e.target.value))}
          onBlur={() => void commitMoneyCell(cellKey, amount, payload)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
            if (e.key === "Escape") {
              setActiveMoneyCellKey(null);
            }
          }}
          placeholder="0"
          className="w-24 rounded border border-emerald-500 bg-white px-1.5 py-0.5 text-right text-xs font-medium tabular-nums text-slate-900 shadow-xs outline-none ring-2 ring-emerald-300"
        />
      );
    }

    if (isSaving) {
      return (
        <span className="text-xs text-emerald-700 italic animate-pulse whitespace-nowrap">
          Đang lưu…
        </span>
      );
    }

    return (
      <button
        type="button"
        onClick={() => startEditingMoneyCell(cellKey, amount)}
        className="w-full rounded px-1 py-0.5 text-right tabular-nums transition-colors hover:bg-emerald-50 hover:ring-1 hover:ring-emerald-300 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-600"
        title="Click để sửa trực tiếp như Excel (Chủ khách sạn)"
      >
        {renderReadOnlyMoney(amount)}
      </button>
    );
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

    if (!canManage || accountKey.startsWith("vietsage-settlement:")) {
      return (
        <div className="px-1.5 py-0.5 text-left text-xs">
          {currentNote ? (
            <span
              className="block truncate max-w-xs text-slate-700 font-medium"
              title={currentNote}
            >
              {currentNote}
            </span>
          ) : (
            <span className="text-slate-300 font-normal">—</span>
          )}
        </div>
      );
    }

    return (
      <button
        type="button"
        onClick={() => startEditingNote(accountKey, currentNote)}
        className="group w-full rounded px-1.5 py-0.5 text-left text-xs transition-colors focus-visible:outline-none hover:bg-amber-100/60 cursor-pointer"
        title="Click để sửa ghi chú cho dòng này (lưu chung mọi ca/thiết bị)"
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
              onChange={(event) => onFilterChange(event.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
              placeholder="Tìm số phòng, tên khách, chứng từ..."
            />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          {canOwnerEdit && (
            <span
              className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 whitespace-nowrap"
              title="Click trực tiếp vào ô tiền để chỉnh sửa như Excel"
            >
              <VsIcon name="edit" className="text-sm" />
              Sửa trực tiếp như Excel
            </span>
          )}
          {canToggleFrontdeskEdit && onToggleFrontdeskEdit && (
            <button
              type="button"
              role="switch"
              aria-checked={allowFrontdeskEdit}
              disabled={togglingFrontdeskEdit}
              onClick={() => onToggleFrontdeskEdit(!allowFrontdeskEdit)}
              className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                allowFrontdeskEdit
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
              title={
                allowFrontdeskEdit
                  ? "Đang bật: Lễ tân được sửa trực tiếp số tiền và khoản phát sinh như chủ khách sạn. Click để tắt."
                  : "Đang tắt: Lễ tân chỉ được sửa ghi chú, tất toán và chuyển công nợ. Click để cho phép lễ tân sửa như chủ khách sạn."
              }
            >
              <span
                aria-hidden="true"
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  allowFrontdeskEdit ? "bg-emerald-600" : "bg-slate-300"
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full bg-white shadow-xs transition-transform ${
                    allowFrontdeskEdit ? "translate-x-3.5" : "translate-x-0.5"
                  }`}
                />
              </span>
              <span>
                {togglingFrontdeskEdit
                  ? "Đang lưu…"
                  : allowFrontdeskEdit
                    ? "Lễ tân được sửa như chủ KS"
                    : "Cho lễ tân sửa như chủ KS"}
              </span>
            </button>
          )}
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
            if (category.id === BREAKFAST_REVENUE_ID) return null;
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
      </div>

      <div className="max-h-[calc(100dvh-8.5rem)] min-h-[320px] overflow-auto rounded-2xl border border-slate-300 bg-white shadow-xs print:max-h-none print:min-h-0 print:overflow-visible">
        <table className="w-full min-w-[1200px] border-collapse text-xs text-left">
          {/* Header 4 Tiers */}
          <thead className="sticky top-0 z-20 bg-slate-100 text-slate-800 shadow-xs print:static print:shadow-none">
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
                colSpan={5}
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
                  title="Số tiền đã thu trong kỳ dùng để giải nợ từ tháng trước"
                  className="px-2 py-2 w-28 bg-emerald-50 text-emerald-950 font-bold"
                >
                  Thu nợ tháng trước
                </th>
              )}
              {showDeferredOut && (
                <th
                  rowSpan={4}
                  title="Khoản công nợ đã được chốt chuyển sang tháng sau"
                  className="px-2 py-2 w-32 bg-amber-50 text-amber-950 font-bold"
                >
                  Chuyển nợ tháng sau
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
              <th
                rowSpan={3}
                title="Tiền trả lại khách khi khách đưa thừa (chỉ để theo dõi, không ảnh hưởng doanh thu)"
                className="px-2 py-1.5 w-24 bg-emerald-50/70 text-emerald-950"
              >
                Khách trả lại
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
                  colSpan={revenueColSpan + 5}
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
                const visibleActivities = group.activities
                  .map((activity) => displayRows.has(activity) ? displayRows.get(activity) : activity)
                  .filter((activity): activity is Activity => Boolean(activity));

                const showVisibleRevenue = book.hotelId === a21HotelId && group.date === "2026-12-18";
                let displayedRevenue: RevenueSubtotal = sub;
                if (showVisibleRevenue) {
                  displayedRevenue = {
                    roomRevenue: 0,
                    channelRevenue: 0,
                    serviceCategoryRevenues: {},
                    otherRevenue: 0,
                    revenueTotal: 0,
                  };
                  for (const activity of visibleActivities) {
                    addRevenueSubtotal(
                      displayedRevenue,
                      resolveActivityAmounts(activity, showChannelRevenue, visibleServiceCategoryIds),
                    );
                  }
                }

                return (
                  <Fragment key={`day-${group.date || "none"}`}>
                    {visibleActivities.map((act, activityIndex) => {
                      const seq = activityIndex + 1;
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

                      const rowKey = `${entry.id}-${act.date}-${payment?.id ?? collection?.id ?? "rev"}-${seq}`;
                      const isRowOwnerEditable =
                        !act.presentationOnly &&
                        (entry.source === "FOLIO" || entry.source === "MANUAL") &&
                        !entry.voidedAt;
                      const canEditRoomRevenue =
                        isRowOwnerEditable &&
                        (entry.source === "FOLIO" ||
                          (entry.source === "MANUAL" && entry.category === "ROOM"));
                      const canEditOtherRevenue =
                        isRowOwnerEditable &&
                        (entry.source === "FOLIO" ||
                          (entry.source === "MANUAL" && entry.category !== "ROOM"));
                      const paymentIdForEdit =
                        entry.source === "FOLIO"
                          ? (payment?.id ?? collection?.id ?? null)
                          : null;
                      const collectionIdForEdit =
                        entry.source === "MANUAL" ? (collection?.id ?? null) : null;
                      const buildCellPayload = (
                        field: EditRevenueBookCellField,
                      ): Omit<EditRevenueBookCellInput, "amount"> => ({
                        accountKey: entry.id,
                        field,
                        date: (field.startsWith("PAYMENT_") ? local?.date : act.revenuePostingDate ?? act.date) || entry.date,
                        paymentId: paymentIdForEdit,
                        collectionId: collectionIdForEdit,
                      });

                      return (
                        <tr
                          key={`act-${rowKey}`}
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
                                {act.presentationOnly ? (
                                  <span className="text-slate-800 truncate" title={entry.description}>
                                    {entry.description}
                                  </span>
                                ) : activeDescKey === entry.id ? (
                                  <input
                                    type="text"
                                    autoFocus
                                    value={tempDescInput}
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) => setTempDescInput(e.target.value)}
                                    onBlur={() => void commitDescriptionCell(entry)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        void commitDescriptionCell(entry);
                                      }
                                      if (e.key === "Escape") {
                                        setActiveDescKey(null);
                                      }
                                    }}
                                    placeholder="Nhập diễn giải..."
                                    className="w-full min-w-[140px] rounded border border-emerald-500 bg-white px-1.5 py-0.5 text-xs text-slate-900 shadow-xs outline-none ring-2 ring-emerald-300"
                                  />
                                ) : savingDescKey === entry.id ? (
                                  <span className="text-xs text-emerald-700 italic animate-pulse">
                                    Đang lưu...
                                  </span>
                                ) : canOwnerEdit &&
                                  entry.source === "MANUAL" &&
                                  !entry.voidedAt &&
                                  onUpdateDescription ? (
                                  <button
                                    type="button"
                                    onClick={() => startEditingDescription(entry)}
                                    className="min-w-0 flex-1 rounded px-1 py-0.5 text-left text-slate-800 truncate hover:bg-emerald-50 cursor-pointer transition-colors"
                                    title="Click để sửa diễn giải"
                                  >
                                    {entry.description || "—"}
                                  </button>
                                ) : (
                                  <span
                                    className="text-slate-800 truncate"
                                    title={entry.description}
                                  >
                                    {entry.description || "—"}
                                  </span>
                                )}
                              </div>
                              {!act.presentationOnly && (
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
                              )}
                            </div>
                          </td>

                          {/* Doanh thu Tiền phòng */}
                          <td className="px-2 py-2 text-right tabular-nums text-slate-800">
                            {renderEditableMoneyCell(
                              `${rowKey}:ROOM_REVENUE`,
                              amounts.roomRevenue,
                              canEditRoomRevenue,
                              buildCellPayload("ROOM_REVENUE"),
                            )}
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
                              {category.id === BREAKFAST_REVENUE_ID && act.revenue?.breakfastDetails?.length ? (
                                <button
                                  type="button"
                                  className="min-h-11 min-w-11 whitespace-nowrap rounded text-base font-semibold text-sky-800 underline underline-offset-4 hover:text-sky-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                                  aria-haspopup="dialog"
                                  aria-label={`Xem chi tiết ăn sáng phòng ${entry.roomNumber ?? "—"} ngày ${dateLabel(act.date)}, ${money(amounts.serviceCategoryRevenues[category.id] ?? 0, currency)}`}
                                  onClick={() => setSelectedBreakfast({ entryId: entry.id, date: act.date })}
                                >
                                  {money(amounts.serviceCategoryRevenues[category.id] ?? 0, currency)}
                                </button>
                              ) : (
                                renderReadOnlyMoney(amounts.serviceCategoryRevenues[category.id] ?? 0)
                              )}
                            </td>
                          ))}

                          {/* Doanh thu Dịch vụ khác */}
                          {visibleColumns.otherRevenue && (
                            <td className="px-2 py-2 text-right tabular-nums text-slate-800">
                              {renderEditableMoneyCell(
                                `${rowKey}:OTHER_REVENUE`,
                                amounts.otherRevenue,
                                canEditOtherRevenue,
                                buildCellPayload("OTHER_REVENUE"),
                              )}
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

                          {/* Tiền mặt */}
                          <td className="px-2 py-2 text-right tabular-nums">
                            {renderEditableMoneyCell(
                              `${rowKey}:PAYMENT_CASH`,
                              amounts.cash,
                              isRowOwnerEditable,
                              buildCellPayload("PAYMENT_CASH"),
                            )}
                          </td>

                          {/* Giờ CK */}
                          <td className="px-2 py-2 text-center font-mono whitespace-nowrap text-slate-700">
                            {bankTimeText || (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          {/* Số tiền CK */}
                          <td className="px-2 py-2 text-right tabular-nums">
                            {renderEditableMoneyCell(
                              `${rowKey}:PAYMENT_BANK_TRANSFER`,
                              amounts.bank,
                              isRowOwnerEditable,
                              buildCellPayload("PAYMENT_BANK_TRANSFER"),
                            )}
                          </td>

                          {/* Khách trả lại (Read-only tracking value) */}
                          <td className="px-2 py-2 text-right tabular-nums text-slate-700">
                            {amounts.changeAmount > 0 ? (
                              money(amounts.changeAmount, currency)
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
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

                          {/* Thanh toán khác */}
                          {visibleColumns.otherPayment && (
                            <td className="px-2 py-2 text-right tabular-nums">
                              {renderEditableMoneyCell(
                                `${rowKey}:PAYMENT_OTHER`,
                                amounts.otherPayment,
                                isRowOwnerEditable,
                                buildCellPayload("PAYMENT_OTHER"),
                              )}
                            </td>
                          )}

                          {/* Còn nợ (Click dòng nợ để tất toán hoặc chuyển sang tháng sau) */}
                          <td
                            title={
                              act.presentationOnly
                                ? undefined
                                : (act.closing ?? 0) < 0
                                  ? "Khách trả trước hoặc dư đặt cọc (click để xem & hoàn trả tại Thu ngân)"
                                  : (entry.carryForwardBalance ?? act.closing ?? 0) > 0
                                    ? "Click để tất toán hoặc chuyển nợ sang tháng sau"
                                    : undefined
                            }
                            className={`px-2 py-2 text-right tabular-nums font-semibold ${
                              (act.closing ?? 0) < 0
                                ? "text-amber-800 font-bold"
                                : (entry.carryForwardBalance ?? act.closing ?? 0) > 0
                                  ? "text-rose-700"
                                  : "text-slate-900"
                            }`}
                          >
                            {act.presentationOnly && act.closing !== undefined ? (
                              money(act.closing, currency)
                            ) : act.closing !== undefined ? (
                              (entry.carryForwardBalance ?? act.closing) > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectEntry(entry.id)}
                                  className="inline-flex items-center justify-end gap-1 rounded px-1.5 py-0.5 font-semibold text-rose-700 hover:bg-rose-50 hover:underline cursor-pointer focus-visible:outline-2"
                                >
                                  {money(
                                    entry.deferredFromMonth && act.closing === 0
                                      ? (entry.carryForwardBalance ?? act.closing)
                                      : act.closing,
                                    currency,
                                  )}
                                </button>
                              ) : act.closing < 0 ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectEntry(entry.id)}
                                  className="inline-flex items-center justify-end gap-1 rounded px-1.5 py-0.5 font-bold text-amber-800 hover:bg-amber-50 hover:underline cursor-pointer focus-visible:outline-2"
                                >
                                  {money(act.closing, currency)}
                                </button>
                              ) : (
                                (
                                  entry.deferredToMonth ||
                                  (entry.deferredOutAmount ?? 0) > 0
                                ) ? (
                                  <button
                                    type="button"
                                    onClick={() => onSelectEntry(entry.id)}
                                    className="inline-flex items-center justify-end gap-1 rounded px-1.5 py-0.5 font-semibold text-slate-700 hover:bg-slate-100 hover:underline cursor-pointer focus-visible:outline-2"
                                  >
                                    {money(act.closing, currency)}
                                  </button>
                                ) : (
                                  money(act.closing, currency)
                                )
                              )
                            ) : (
                              "—"
                            )}
                          </td>

                          {/* Thu nợ tháng trước (tự hiện khi có khoản giải nợ kỳ trước) */}
                          {showPriorDebt && (
                            <td className="px-2 py-2 text-right tabular-nums font-medium text-emerald-800">
                              {act.priorDebtCollected !== undefined &&
                              act.priorDebtCollected !== 0
                                ? money(act.priorDebtCollected, currency)
                                : "—"}
                            </td>
                          )}

                          {/* Chuyển nợ tháng sau (tự hiện khi có khoản đã chuyển sang tháng sau) */}
                          {showDeferredOut && (
                            <td className="px-2 py-2 text-right tabular-nums">
                              {!act.presentationOnly &&
                              act.closing !== undefined &&
                              entry.deferredToMonth &&
                              (entry.deferredOutAmount ?? 0) > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    canManage && onCancelDeferEntry
                                      ? onCancelDeferEntry(entry)
                                      : onSelectEntry(entry.id)
                                  }
                                  className="inline-flex flex-col items-end rounded px-1.5 py-0.5 text-amber-900 hover:bg-amber-50 hover:underline cursor-pointer focus-visible:outline-2"
                                  title={
                                    canManage && onCancelDeferEntry
                                      ? `Click để hủy chuyển nợ sang tháng ${formatMonthLabel(entry.deferredToMonth)} và đưa về Còn nợ`
                                      : `Đã chuyển sang tháng ${formatMonthLabel(entry.deferredToMonth)}`
                                  }
                                >
                                  <span className="font-semibold">
                                    {money(entry.deferredOutAmount ?? 0, currency)}
                                  </span>
                                  <span className="text-xs text-amber-700 whitespace-nowrap">
                                    → {formatMonthLabel(entry.deferredToMonth)}
                                  </span>
                                </button>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          )}

                          {/* Khai báo (BCA) */}
                          {visibleColumns.declaration && (
                            <td className="px-2 py-2 text-center whitespace-nowrap">
                              {entry.declarationStatus === "SUBMITTED" ? (
                                <span
                                  className="font-semibold text-slate-800"
                                  aria-label="Đã khai báo"
                                >
                                  x
                                </span>
                              ) : null}
                            </td>
                          )}

                          {/* Ghi chú (Durable inline editable note) */}
                          <td className="px-2 py-1 text-slate-700 text-xs max-w-xs">
                            {act.presentationOnly ? entry.notes : renderEditableNoteCell(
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
                          title={showVisibleRevenue ? "Doanh thu cộng theo các dòng đang hiển thị" : undefined}
                        >
                          Cộng ngày {dateLabel(group.date)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {money(displayedRevenue.roomRevenue, currency)}
                        </td>
                        {showChannelRevenue && (
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {money(displayedRevenue.channelRevenue, currency)}
                          </td>
                        )}
                        {visibleServiceCategories.map((category) => (
                          <td
                            key={category.id}
                            className="px-2 py-1.5 text-right tabular-nums"
                          >
                            {money(
                              displayedRevenue.serviceCategoryRevenues[category.id] ?? 0,
                              currency,
                            )}
                          </td>
                        ))}
                        {visibleColumns.otherRevenue && (
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {money(displayedRevenue.otherRevenue, currency)}
                          </td>
                        )}
                        <td className="px-2 py-1.5 text-right tabular-nums text-sky-950 font-extrabold bg-sky-200/60">
                          {money(displayedRevenue.revenueTotal, currency)}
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
                        <td className="px-2 py-1.5 text-right tabular-nums text-slate-700">
                          {sub.changeAmount > 0 ? (
                            money(sub.changeAmount, currency)
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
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
                              : sub.hasClosing && sub.closingBalance > 0
                                ? "text-rose-700"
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
                        {showDeferredOut && (
                          <td className="px-2 py-1.5 text-right tabular-nums font-extrabold text-amber-900">
                            {sub.hasClosing && sub.deferredOutAmount > 0
                              ? money(sub.deferredOutAmount, currency)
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
          </tbody>

          {/* Grand Total Row (TỔNG KỲ hoặc TỔNG TÌM KIẾM) */}
          <tfoot className="sticky bottom-0 z-20 bg-slate-200 shadow-[0_-2px_6px_-1px_rgba(15,23,42,0.1)] print:static print:shadow-none">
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
              <td className="px-2 py-2.5 text-right tabular-nums text-slate-700">
                {grandTotals.changeAmountTotal > 0 ? (
                  money(grandTotals.changeAmountTotal, currency)
                ) : (
                  <span className="text-slate-400 font-normal">—</span>
                )}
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
                title={
                  canManage &&
                  onClickGrandDebtTotal &&
                  openDebtEntries.length > 0
                    ? "Click để chuyển tất cả công nợ sang tháng sau hoặc tất toán toàn bộ"
                    : undefined
                }
                className={`px-2 py-2.5 text-right tabular-nums font-black ${
                  grandTotals.closingBalance < 0
                    ? "text-amber-800"
                    : grandTotals.closingBalance > 0
                      ? "text-rose-700"
                      : "text-slate-950"
                }`}
              >
                {canManage &&
                onClickGrandDebtTotal &&
                openDebtEntries.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onClickGrandDebtTotal(openDebtEntries)}
                    className={`inline-flex items-center justify-end gap-1 rounded px-1.5 py-0.5 font-black hover:underline cursor-pointer focus-visible:outline-2 ${
                      grandTotals.closingBalance < 0
                        ? "text-amber-800 hover:bg-amber-100"
                        : "text-rose-700 hover:bg-rose-100"
                    }`}
                  >
                    {money(grandTotals.closingBalance, currency)}
                  </button>
                ) : (
                  money(grandTotals.closingBalance, currency)
                )}
              </td>
              {showPriorDebt && (
                <td className="px-2 py-2.5 text-right tabular-nums font-black text-emerald-800">
                  {money(grandTotals.priorDebtCollected, currency)}
                </td>
              )}
              {showDeferredOut && (
                <td
                  title={
                    canManage &&
                    onClickGrandDeferredTotal &&
                    deferredOutEntries.length > 0
                      ? "Click để xem danh sách đã chuyển nợ và hủy chuyển hàng loạt"
                      : undefined
                  }
                  className="px-2 py-2.5 text-right tabular-nums font-black text-amber-900"
                >
                  {canManage &&
                  onClickGrandDeferredTotal &&
                  deferredOutEntries.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => onClickGrandDeferredTotal(deferredOutEntries)}
                      className="inline-flex items-center justify-end gap-1 rounded px-1.5 py-0.5 font-black text-amber-900 hover:bg-amber-100 hover:underline cursor-pointer focus-visible:outline-2"
                    >
                      {money(grandTotals.deferredOutTotal, currency)}
                    </button>
                  ) : (
                    money(grandTotals.deferredOutTotal, currency)
                  )}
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
          </tfoot>
        </table>
      </div>
      {breakfastActivity?.revenue?.breakfastDetails && (
        <RevenueBookDialog
          title={`Ăn sáng · Phòng ${breakfastActivity.entry.roomNumber ?? "—"} · ${dateLabel(breakfastActivity.date)}`}
          onClose={() => setSelectedBreakfast(null)}
        >
          <ul className="divide-y divide-slate-200 text-base text-slate-900">
            {breakfastActivity.revenue.breakfastDetails.map((detail, index) => {
              const delivery = detail.deliveryMode === "ROOM_DELIVERY"
                ? "Giao tại phòng"
                : detail.deliveryMode === "RESTAURANT" ? "Tại nhà hàng" : null;
              const service = [
                detail.serviceDate && dateLabel(detail.serviceDate),
                detail.servingSlot,
                delivery,
                detail.includedPortions > 0 && `Đã bao gồm ${detail.includedPortions} suất`,
              ].filter(Boolean).join(" · ");
              return (
                <li key={`${detail.occurredAt}-${index}`} className="flex flex-wrap justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1 basis-52">
                    <p className="text-pretty font-semibold">
                      {detail.amount < 0 ? "Hủy ghi tiền" : detail.isPrepaid ? "Mua cùng đặt phòng" : "Đã phục vụ"}
                      {" · "}{localParts(detail.occurredAt, book.timeZone).time}
                    </p>
                    <p className="mt-1 break-words text-pretty">{detail.description}</p>
                    {service && <p className="mt-1 text-pretty text-sm text-slate-700">{service}</p>}
                  </div>
                  <span className="whitespace-nowrap font-semibold tabular-nums">{money(detail.amount, currency)}</span>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap justify-between gap-2 border-t border-slate-300 pt-4 text-base font-bold">
            <span>Tổng tiền ăn sáng</span>
            <span className="whitespace-nowrap tabular-nums">
              {money(breakfastActivity.revenue.serviceCategoryRevenues[BREAKFAST_REVENUE_ID] ?? 0, currency)}
            </span>
          </div>
        </RevenueBookDialog>
      )}
    </div>
  );
}
