"use client";

import { useMemo, useState, type FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { useInventoryLedger } from "../hooks/use-inventory-ledger";
import type {
  InventoryLedgerRow,
  InventoryTransactionType,
} from "../types/inventory-ledger-contract";
import { exportS2dLedgerCsv } from "../utils/inventory-ledger-export";
import { InventoryItemDialog } from "./inventory-item-dialog";
import { InventorySummaryTable, S2dLedgerTable } from "./inventory-ledger-table";
import { InventoryTxDialog } from "./inventory-tx-dialog";
import {
  ReportsPrimaryMobileNav,
  ReportsWorkspaceHeader,
  type ReportQuickRange,
} from "./reports-navigation-bars";

function getQuickRangeDates(range: ReportQuickRange): { from: string; to: string } {
  const today = Temporal.Now.plainDateISO("Asia/Ho_Chi_Minh");
  if (range === "7d") {
    return { from: today.subtract({ days: 6 }).toString(), to: today.toString() };
  }
  if (range === "last_month") {
    const first = today.with({ day: 1 }).subtract({ months: 1 });
    return {
      from: first.toString(),
      to: first.with({ day: first.daysInMonth }).toString(),
    };
  }
  if (range === "this_year") {
    return {
      from: today.with({ month: 1, day: 1 }).toString(),
      to: today.toString(),
    };
  }
  return { from: today.with({ day: 1 }).toString(), to: today.toString() };
}

export function InventoryLedgerWorkspace({ hotelId }: { hotelId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const defaultMonth = useMemo(() => getQuickRangeDates("this_month"), []);
  const todayStr = useMemo(
    () => Temporal.Now.plainDateISO("Asia/Ho_Chi_Minh").toString(),
    [],
  );

  const [from, setFrom] = useState(
    () => searchParams.get("from") || defaultMonth.from,
  );
  const [to, setTo] = useState(() => searchParams.get("to") || defaultMonth.to);
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [activeRange, setActiveRange] = useState<ReportQuickRange | null>(
    "this_month",
  );
  const [selectedItemId, setSelectedItemId] = useState<string | undefined>(
    undefined,
  );
  const [viewMode, setViewMode] = useState<"s2d" | "summary">("s2d");

  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [txDefaultType, setTxDefaultType] =
    useState<InventoryTransactionType>("EXPORT_SALE");
  const [editingRow, setEditingRow] = useState<InventoryLedgerRow | null>(null);

  const {
    data,
    isLoading,
    isFetching,
    error,
    busy,
    createCategory,
    updateCategory,
    deleteCategory,
    createItem,
    updateItem,
    deleteItem,
    createBatchTransactions,
    updateTransaction,
    voidTransaction,
    upsertOpeningBalance,
  } = useInventoryLedger(hotelId, {
    from,
    to,
    itemId: selectedItemId,
  });

  function syncUrl(nextFrom: string, nextTo: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", "inventory");
    params.set("from", nextFrom);
    params.set("to", nextTo);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function handleSelectRange(range: ReportQuickRange) {
    const next = getQuickRangeDates(range);
    setActiveRange(range);
    setFrom(next.from);
    setTo(next.to);
    setDraftFrom(next.from);
    setDraftTo(next.to);
    syncUrl(next.from, next.to);
  }

  function handleSubmitCustomRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draftFrom || !draftTo) return;
    setActiveRange(null);
    setFrom(draftFrom);
    setTo(draftTo);
    syncUrl(draftFrom, draftTo);
  }

  function openInsertDialog(type: InventoryTransactionType) {
    if (!data?.items.length) {
      setItemDialogOpen(true);
      return;
    }
    setEditingRow(null);
    setTxDefaultType(type);
    setTxDialogOpen(true);
  }

  async function handleVoidRow(row: InventoryLedgerRow) {
    const confirmed = await showConfirmDialog({
      title: "Hủy bút toán kho?",
      text: `Xác nhận hủy dòng "${row.description}"? Dữ liệu tồn kho sẽ được tính lại tự động.`,
      confirmButtonText: "Xác nhận hủy",
      cancelButtonText: "Đóng",
    });
    if (!confirmed) return;
    try {
      await voidTransaction(row.id, {
        reason: "Hủy thao tác nhập nhầm",
        version: row.version,
      });
      await showSuccessAlert("Đã hủy", "Đã hủy bút toán và cập nhật lại tồn kho.");
    } catch (err) {
      await showErrorAlert(
        "Không thể hủy",
        err instanceof Error ? err.message : "Vui lòng thử lại.",
      );
    }
  }

  const lowStockCount =
    data?.items.filter((item) => item.isLowStock).length ?? 0;
  const totalClosingAmount =
    data?.items.reduce((sum, item) => sum + item.closingAmount, 0) ?? 0;
  const totalImportAmount =
    data?.items.reduce((sum, item) => sum + item.periodImportAmount, 0) ?? 0;
  const totalExportAmount =
    data?.items.reduce((sum, item) => sum + item.periodExportAmount, 0) ?? 0;

  return (
    <div className="space-y-5">
      <ReportsWorkspaceHeader
        title="Sổ xuất nhập kho"
        hotelName={data?.hotelName}
        periodLabel={`${from} → ${to}`}
        isUpdating={isFetching && !isLoading}
        activeRange={activeRange}
        onSelectRange={handleSelectRange}
        fromValue={draftFrom}
        toValue={draftTo}
        onFromChange={setDraftFrom}
        onToChange={setDraftTo}
        onSubmitCustomRange={handleSubmitCustomRange}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data?.canInsertTransactions && (
              <>
                <button
                  type="button"
                  onClick={() => openInsertDialog("IMPORT")}
                  className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-emerald-700 bg-white px-4 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-500 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950"
                >
                  <VsIcon name="add_box" className="text-lg" />
                  <span>Nhập kho</span>
                </button>
                <button
                  type="button"
                  onClick={() => openInsertDialog("EXPORT_SALE")}
                  className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-800 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-900"
                >
                  <VsIcon name="outbox" className="text-lg" />
                  <span>Xuất kho</span>
                </button>
              </>
            )}
            {data?.canManageItems && (
              <button
                type="button"
                onClick={() => setItemDialogOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <VsIcon name="inventory_2" className="text-lg" />
                <span>Mặt hàng &amp; Đầu kỳ</span>
              </button>
            )}
            {data?.ledger && (
              <button
                type="button"
                onClick={() => exportS2dLedgerCsv(data)}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <VsIcon name="download" className="text-lg" />
                <span>Xuất S2d-HKD</span>
              </button>
            )}
          </div>
        }
      />

      <ReportsPrimaryMobileNav
        activeTab="inventory"
        pathname={pathname}
        from={from}
        to={to}
      />

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          {error instanceof Error
            ? error.message
            : "Không thể tải dữ liệu Sổ xuất nhập kho."}
        </div>
      )}

      {isLoading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Đang tải Sổ xuất nhập kho...
        </div>
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tổng giá trị tồn kho
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {totalClosingAmount.toLocaleString("vi-VN")}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tổng tiền nhập trong kỳ
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-800 dark:text-emerald-400">
                {totalImportAmount.toLocaleString("vi-VN")}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Doanh thu xuất bán trong kỳ
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-amber-800 dark:text-amber-400">
                {totalExportAmount.toLocaleString("vi-VN")}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Mặt hàng cần nhập thêm
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-400">
                {lowStockCount} / {data.items.length}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-1.5">
              {data.items.map((item) => {
                const isSelected =
                  (selectedItemId ?? data.selectedItemId) === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedItemId(item.id);
                      setViewMode("s2d");
                    }}
                    className={`inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-sm font-bold transition-colors ${
                      isSelected && viewMode === "s2d"
                        ? "bg-emerald-800 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                    }`}
                  >
                    <span>{item.name}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums ${
                        isSelected && viewMode === "s2d"
                          ? "bg-emerald-950/50 text-white"
                          : "bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      }`}
                    >
                      {item.closingQty}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewMode("s2d")}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap ${
                  viewMode === "s2d"
                    ? "bg-white text-emerald-900 shadow-xs dark:bg-slate-900 dark:text-emerald-300"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                Sổ S2d-HKD
              </button>
              <button
                type="button"
                onClick={() => setViewMode("summary")}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap ${
                  viewMode === "summary"
                    ? "bg-white text-emerald-900 shadow-xs dark:bg-slate-900 dark:text-emerald-300"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                Tổng hợp tồn kho
              </button>
            </div>
          </div>

          {viewMode === "summary" ? (
            <InventorySummaryTable
              items={data.items}
              selectedItemId={selectedItemId ?? data.selectedItemId}
              onSelectItem={(id) => {
                setSelectedItemId(id);
                setViewMode("s2d");
              }}
            />
          ) : (
            <S2dLedgerTable
              data={data}
              canEdit={data.canInsertTransactions && !data.ledger?.isLocked}
              onEditRow={(row) => {
                setEditingRow(row);
                setTxDialogOpen(true);
              }}
              onVoidRow={handleVoidRow}
            />
          )}

          {itemDialogOpen && (
            <InventoryItemDialog
              open={itemDialogOpen}
              onClose={() => setItemDialogOpen(false)}
              categories={data.categories}
              items={data.items}
              periodMonth={data.periodMonth}
              canLockPeriod={data.canLockPeriod}
              busy={busy}
              onCreateCategory={createCategory}
              onUpdateCategory={updateCategory}
              onDeleteCategory={deleteCategory}
              onCreateItem={createItem}
              onUpdateItem={updateItem}
              onDeleteItem={deleteItem}
              onSaveOpeningBalance={upsertOpeningBalance}
            />
          )}

          {txDialogOpen && (
            <InventoryTxDialog
              key={editingRow?.id ?? `new-${txDefaultType}`}
              open={txDialogOpen}
              onClose={() => {
                setTxDialogOpen(false);
                setEditingRow(null);
              }}
              defaultType={txDefaultType}
              defaultItemId={selectedItemId ?? data.selectedItemId}
              today={todayStr}
              items={data.items}
              rooms={data.rooms}
              editingRow={editingRow}
              busy={busy}
              onCreateBatch={createBatchTransactions}
              onUpdateTx={updateTransaction}
            />
          )}
        </>
      ) : null}
    </div>
  );
}
