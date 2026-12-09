"use client";

import { useCallback, useMemo, useState, type FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showConfirmDialog, showErrorAlert, showSuccessAlert } from "@/libs/swal";
import { useInventoryLedger } from "../hooks/use-inventory-ledger";
import {
  useInventoryLedgerRollbackStore,
  type InventoryRowSnapshot,
} from "../store/inventory-ledger-rollback-store";
import type {
  InventoryLedgerRow,
  InventoryTransactionType,
  UpdateInventoryTransactionInput,
} from "../types/inventory-ledger-contract";
import { inventoryLedgerRepository } from "../repositories/inventory-ledger-repository";
import { exportS2dLedgerExcel } from "../utils/inventory-ledger-export";
import { InventoryItemDialog } from "./inventory-item-dialog";
import { S2dLedgerTable } from "./inventory-ledger-table";
import { InventoryTxDialog } from "./inventory-tx-dialog";
import { ReportExcelImportDialog } from "./report-excel-import-dialog";
import {
  ReportsPrimaryMobileNav,
  ReportsWorkspaceHeader,
  type ReportQuickRange,
} from "./reports-navigation-bars";

function fmtVnd(amount: number): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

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

  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [importExcelOpen, setImportExcelOpen] = useState(false);
  const [txDefaultType, setTxDefaultType] =
    useState<InventoryTransactionType>("EXPORT_SALE");
  const [editingRow, setEditingRow] = useState<InventoryLedgerRow | null>(null);
  const checkpointsForHotel = useInventoryLedgerRollbackStore(
    (state) => state.checkpointsByHotel[hotelId],
  );
  const pushCheckpoint = useInventoryLedgerRollbackStore(
    (state) => state.pushCheckpoint,
  );
  const popCheckpoint = useInventoryLedgerRollbackStore(
    (state) => state.popCheckpoint,
  );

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
    restoreTransaction,
    upsertOpeningBalance,
    downloadImportTemplate,
    previewExcelImport,
    commitExcelImport,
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

  const getLatestCheckpoint = useCallback(
    (txId: string) => {
      const list = checkpointsForHotel?.[txId];
      if (!list || list.length === 0) return null;
      return list[list.length - 1] ?? null;
    },
    [checkpointsForHotel],
  );

  const [isExporting, setIsExporting] = useState(false);

  const handleExportExcel = useCallback(async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      let fullData = await inventoryLedgerRepository.getLedger(hotelId, {
        from,
        to,
        itemId: selectedItemId,
        includeAllLedgers: true,
      });
      if (!fullData.ledgers && fullData.items.length > 0) {
        const responses = await Promise.all(
          fullData.items.map((item) =>
            item.id === fullData.ledger?.itemId
              ? Promise.resolve(fullData)
              : inventoryLedgerRepository.getLedger(hotelId, {
                  from,
                  to,
                  itemId: item.id,
                }),
          ),
        );
        const ledgers = responses.flatMap((res) => (res.ledger ? [res.ledger] : []));
        if (ledgers.length > 0) {
          fullData = { ...fullData, ledgers };
        }
      }
      exportS2dLedgerExcel(fullData);
    } catch (err) {
      await showErrorAlert(
        "Xuất Excel thất bại",
        err instanceof Error ? err.message : "Không thể xuất file Excel Sổ kho.",
      );
    } finally {
      setIsExporting(false);
    }
  }, [from, hotelId, isExporting, selectedItemId, to]);

  const handleAutoSaveRow = useCallback(
    async (
      row: InventoryLedgerRow,
      patch: Partial<InventoryRowSnapshot>,
    ) => {
      const previousSnapshot: InventoryRowSnapshot = {
        type: row.type,
        recordDate: row.recordDate,
        voucherNo: row.importVoucherNo ?? row.exportVoucherNo ?? null,
        voucherDate: row.voucherDate ?? null,
        roomId: row.roomId ?? null,
        description: row.description,
        quantity: row.importQty ?? row.exportQty ?? 0,
        unitPrice: row.importUnitPrice ?? row.exportUnitPrice ?? 0,
        notes: row.notes ?? null,
      };
      const nextPayload: UpdateInventoryTransactionInput = {
        ...previousSnapshot,
        ...patch,
        version: row.version,
      };

      if (!nextPayload.description.trim()) {
        await showErrorAlert("Dữ liệu không hợp lệ", "Diễn giải không được để trống.");
        throw new Error("Diễn giải không được để trống");
      }
      if (!Number.isFinite(nextPayload.quantity) || nextPayload.quantity <= 0) {
        await showErrorAlert("Dữ liệu không hợp lệ", "Số lượng phải lớn hơn 0.");
        throw new Error("Số lượng phải lớn hơn 0");
      }
      if (!Number.isFinite(nextPayload.unitPrice) || nextPayload.unitPrice < 0) {
        await showErrorAlert("Dữ liệu không hợp lệ", "Đơn giá không được âm.");
        throw new Error("Đơn giá không được âm");
      }

      try {
        await updateTransaction(row.id, nextPayload);
        pushCheckpoint(hotelId, row.id, previousSnapshot);
      } catch (err) {
        await showErrorAlert(
          "Không thể tự động lưu",
          err instanceof Error ? err.message : "Vui lòng thử lại.",
        );
        throw err;
      }
    },
    [hotelId, pushCheckpoint, updateTransaction],
  );

  const handleRollbackRow = useCallback(
    async (row: InventoryLedgerRow) => {
      if (row.voidedAt) {
        try {
          await restoreTransaction(row.id, { version: row.version });
          await showSuccessAlert("Đã hoàn tác", "Đã khôi phục bút toán kho.");
        } catch (err) {
          await showErrorAlert(
            "Không thể hoàn tác",
            err instanceof Error ? err.message : "Vui lòng thử lại.",
          );
        }
        return;
      }

      const latestCheckpoint = getLatestCheckpoint(row.id);
      if (latestCheckpoint) {
        try {
          await updateTransaction(row.id, {
            ...latestCheckpoint.snapshot,
            version: row.version,
          });
          popCheckpoint(hotelId, row.id);
          const timeLabel = new Date(latestCheckpoint.savedAt).toLocaleTimeString(
            "vi-VN",
            { hour: "2-digit", minute: "2-digit", second: "2-digit" },
          );
          await showSuccessAlert(
            "Đã hoàn tác",
            `Đã khôi phục về trạng thái trước đợt lưu ${timeLabel}.`,
          );
        } catch (err) {
          await showErrorAlert(
            "Không thể hoàn tác",
            err instanceof Error ? err.message : "Vui lòng thử lại.",
          );
        }
        return;
      }

      const confirmed = await showConfirmDialog({
        title: "Hoàn tác bút toán kho?",
        text: `Xác nhận hủy dòng "${row.description}"? Dữ liệu tồn kho sẽ được tính lại tự động.`,
        confirmText: "Xác nhận hoàn tác",
        cancelText: "Đóng",
      });
      if (!confirmed) return;
      try {
        await voidTransaction(row.id, {
          reason: "Hoàn tác thao tác nhập nhầm",
          version: row.version,
        });
        await showSuccessAlert("Đã hoàn tác", "Đã hủy bút toán và cập nhật lại tồn kho.");
      } catch (err) {
        await showErrorAlert(
          "Không thể hoàn tác",
          err instanceof Error ? err.message : "Vui lòng thử lại.",
        );
      }
    },
    [
      getLatestCheckpoint,
      hotelId,
      popCheckpoint,
      restoreTransaction,
      updateTransaction,
      voidTransaction,
    ],
  );

  const selectedDataItemId = data?.selectedItemId;
  const handleQuickDeleteItem = useCallback(
    async (item: { id: string; name: string }) => {
      const confirmed = await showConfirmDialog({
        title: `Xóa mặt hàng "${item.name}"?`,
        text: "Mặt hàng đang có tồn kho bằng 0. Nếu chưa có phát sinh xuất nhập, hệ thống sẽ xóa hẳn; nếu đã có phát sinh, hệ thống sẽ ngưng sử dụng để bảo toàn sổ kế toán.",
        confirmText: "Xác nhận xóa",
        cancelText: "Hủy",
      });
      if (!confirmed) return;
      try {
        await deleteItem(item.id);
        if (selectedItemId === item.id || selectedDataItemId === item.id) {
          setSelectedItemId(undefined);
        }
        await showSuccessAlert(
          "Đã xử lý",
          `Đã xóa hoặc ngưng sử dụng mặt hàng "${item.name}".`,
        );
      } catch (err) {
        await showErrorAlert(
          "Không thể xóa",
          err instanceof Error ? err.message : "Vui lòng thử lại.",
        );
      }
    },
    [selectedDataItemId, deleteItem, selectedItemId],
  );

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
            {data?.canImportExcel && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setImportExcelOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-emerald-700 bg-emerald-50/70 px-4 py-2 text-sm font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70"
              >
                <VsIcon name="upload_file" className="text-lg" />
                <span>Nhập Excel</span>
              </button>
            )}
            {data && (data.items.length > 0 || data.ledger) && (
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleExportExcel()}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <VsIcon name="download" className="text-lg" />
                <span>{isExporting ? "Đang xuất..." : "Xuất Excel"}</span>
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
                {fmtVnd(totalClosingAmount)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tổng tiền nhập trong kỳ
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-800 dark:text-emerald-400">
                {fmtVnd(totalImportAmount)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Doanh thu xuất bán trong kỳ
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-amber-800 dark:text-amber-400">
                {fmtVnd(totalExportAmount)}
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
                const isActivePill = isSelected;
                const canQuickDelete =
                  data.canManageItems && item.closingQty === 0 && !item.isLocked;
                return (
                  <div
                    key={item.id}
                    className={`inline-flex min-h-10 items-center rounded-xl transition-colors ${
                      isActivePill
                        ? "bg-emerald-800 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedItemId(item.id);
                      }}
                      className={`inline-flex min-h-10 items-center gap-2 whitespace-nowrap py-1.5 text-sm font-bold ${
                        canQuickDelete ? "pl-3.5 pr-1.5" : "px-3.5"
                      }`}
                    >
                      <span>{item.name}</span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums ${
                          isActivePill
                            ? "bg-emerald-950/50 text-white"
                            : item.closingQty === 0
                              ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              : "bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        }`}
                      >
                        {item.closingQty}
                      </span>
                    </button>
                    {canQuickDelete && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleQuickDeleteItem(item)}
                        aria-label={`Xóa mặt hàng ${item.name}`}
                        title={`Xóa mặt hàng "${item.name}" (tồn kho bằng 0)`}
                        className={`mr-1 inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors disabled:opacity-50 ${
                          isActivePill
                            ? "text-white/80 hover:bg-white/20 hover:text-white"
                            : "text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                        }`}
                      >
                        <VsIcon name="close" className="text-sm" />
                      </button>
                    )}
                  </div>
                );
              })}
              {data.canManageItems && (
                <button
                  type="button"
                  onClick={() => setItemDialogOpen(true)}
                  aria-label="Thêm mặt hàng mới"
                  title="Thêm mặt hàng mới"
                  className="inline-flex min-h-10 min-w-10 items-center justify-center whitespace-nowrap rounded-xl border border-dashed border-emerald-700/60 bg-emerald-50/70 px-2.5 py-1.5 text-sm font-bold text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-500/50 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                >
                  <VsIcon name="add" className="text-lg" />
                </button>
              )}
            </div>

          </div>

          <S2dLedgerTable
            data={data}
            canEdit={data.canInsertTransactions && !data.ledger?.isLocked}
            busy={busy}
            getLatestCheckpoint={getLatestCheckpoint}
            onAutoSaveRow={handleAutoSaveRow}
            onRollbackRow={handleRollbackRow}
          />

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
          {importExcelOpen && data?.canImportExcel && (
            <ReportExcelImportDialog
              mode="inventory"
              open={importExcelOpen}
              onClose={() => setImportExcelOpen(false)}
              periodMonth={data.periodMonth}
              onDownloadTemplate={downloadImportTemplate}
              onPreview={previewExcelImport}
              onCommit={commitExcelImport}
            />
          )}
        </>
      ) : null}
    </div>
  );
}
