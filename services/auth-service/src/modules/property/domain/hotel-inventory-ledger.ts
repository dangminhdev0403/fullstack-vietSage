import type { InventoryTransactionType } from "./schemas/hotel-inventory-ledger.schema";

export function roundInventoryMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface InventoryCategorySummary {
  id: string;
  name: string;
  sortOrder: number;
}

export interface InventoryItemSummary {
  id: string;
  code: string;
  name: string;
  unit: string;
  categoryId: string | null;
  category: string;
  defaultImportPrice: number;
  defaultExportPrice: number;
  minStockAlert: number;
  sortOrder: number;
  isActive: boolean;
  openingQty: number;
  openingAmount: number;
  periodImportQty: number;
  periodImportAmount: number;
  periodExportQty: number;
  periodExportAmount: number;
  closingQty: number;
  closingAmount: number;
  isLowStock: boolean;
  isLocked: boolean;
}

export interface InventoryLedgerRow {
  id: string;
  stt: number;
  itemId: string;
  itemName: string;
  itemCode: string;
  type: InventoryTransactionType;
  recordDate: string;
  importVoucherNo: string | null;
  exportVoucherNo: string | null;
  voucherDate: string | null;
  roomId: string | null;
  roomNumber: string | null;
  description: string;
  unit: string;
  importQty: number | null;
  importUnitPrice: number | null;
  importAmount: number | null;
  exportQty: number | null;
  exportUnitPrice: number | null;
  exportAmount: number | null;
  balanceQty: number;
  balanceAmount: number;
  notes: string | null;
  createdByName: string | null;
  version: number;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface RawInventoryTxForLedger {
  id: string;
  itemId: string;
  itemName: string;
  itemCode: string;
  defaultImportPrice: number;
  type: InventoryTransactionType;
  recordDate: string;
  voucherNo: string | null;
  voucherDate: string | null;
  roomId: string | null;
  roomNumber: string | null;
  description: string;
  unitSnapshot: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  notes: string | null;
  createdByName: string | null;
  version: number;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface S2dLedgerComputationResult {
  openingQty: number;
  openingAmount: number;
  rows: InventoryLedgerRow[];
  periodImportQty: number;
  periodImportAmount: number;
  periodExportQty: number;
  periodExportAmount: number;
  closingQty: number;
  closingAmount: number;
}

/**
 * Computes S2d-HKD running quantity & weighted-average inventory valuation.
 * Pre-period transactions (before `from`) roll forward the opening balance,
 * while in-period transactions produce numbered S2d-HKD rows.
 */
export function computeS2dLedger(params: {
  openingQty: number;
  openingAmount: number;
  from: string;
  defaultImportPrice: number;
  transactions: RawInventoryTxForLedger[];
  typeFilter?: InventoryTransactionType;
}): S2dLedgerComputationResult {
  let runningQty = roundInventoryMoney(params.openingQty);
  let runningAmount = roundInventoryMoney(params.openingAmount);

  let periodOpeningQty = runningQty;
  let periodOpeningAmount = runningAmount;
  let crossedIntoPeriod = false;

  let periodImportQty = 0;
  let periodImportAmount = 0;
  let periodExportQty = 0;
  let periodExportAmount = 0;

  const rows: InventoryLedgerRow[] = [];
  let stt = 0;

  for (const tx of params.transactions) {
    if (tx.voidedAt) {
      if (tx.recordDate >= params.from && (!params.typeFilter || tx.type === params.typeFilter)) {
        rows.push({
          id: tx.id,
          stt: 0,
          itemId: tx.itemId,
          itemName: tx.itemName,
          itemCode: tx.itemCode,
          type: tx.type,
          recordDate: tx.recordDate,
          importVoucherNo: tx.type === "IMPORT" ? tx.voucherNo : null,
          exportVoucherNo: tx.type !== "IMPORT" ? tx.voucherNo : null,
          voucherDate: tx.voucherDate,
          roomId: tx.roomId,
          roomNumber: tx.roomNumber,
          description: tx.description,
          unit: tx.unitSnapshot,
          importQty: tx.type === "IMPORT" ? tx.quantity : null,
          importUnitPrice: tx.type === "IMPORT" ? tx.unitPrice : null,
          importAmount: tx.type === "IMPORT" ? tx.totalAmount : null,
          exportQty: tx.type !== "IMPORT" ? tx.quantity : null,
          exportUnitPrice: tx.type !== "IMPORT" ? tx.unitPrice : null,
          exportAmount: tx.type !== "IMPORT" ? tx.totalAmount : null,
          balanceQty: runningQty,
          balanceAmount: runningAmount,
          notes: tx.notes,
          createdByName: tx.createdByName,
          version: tx.version,
          voidedAt: tx.voidedAt,
          voidReason: tx.voidReason,
        });
      }
      continue;
    }

    if (!crossedIntoPeriod && tx.recordDate >= params.from) {
      crossedIntoPeriod = true;
      periodOpeningQty = runningQty;
      periodOpeningAmount = runningAmount;
    }

    const isImport = tx.type === "IMPORT";
    const isExport = tx.type === "EXPORT_SALE" || tx.type === "EXPORT_FREE";

    let importQty: number | null = null;
    let importUnitPrice: number | null = null;
    let importAmount: number | null = null;
    let exportQty: number | null = null;
    let exportUnitPrice: number | null = null;
    let exportAmount: number | null = null;

    if (isImport) {
      importQty = roundInventoryMoney(tx.quantity);
      importUnitPrice = roundInventoryMoney(tx.unitPrice);
      importAmount = roundInventoryMoney(importQty * importUnitPrice);
      runningQty = roundInventoryMoney(runningQty + importQty);
      runningAmount = roundInventoryMoney(runningAmount + importAmount);
    } else if (isExport) {
      const avgCost =
        runningQty > 0 ? runningAmount / runningQty : params.defaultImportPrice;
      exportQty = roundInventoryMoney(tx.quantity);
      exportUnitPrice =
        tx.type === "EXPORT_FREE" ? 0 : roundInventoryMoney(tx.unitPrice);
      exportAmount = roundInventoryMoney(exportQty * exportUnitPrice);
      const costOut = roundInventoryMoney(exportQty * avgCost);
      runningQty = roundInventoryMoney(runningQty - exportQty);
      runningAmount =
        runningQty <= 0
          ? 0
          : roundInventoryMoney(Math.max(0, runningAmount - costOut));
    } else {
      // ADJUSTMENT: adds quantity at unitPrice (or 0)
      importQty = roundInventoryMoney(tx.quantity);
      importUnitPrice = roundInventoryMoney(tx.unitPrice);
      importAmount = roundInventoryMoney(importQty * importUnitPrice);
      runningQty = roundInventoryMoney(runningQty + importQty);
      runningAmount = roundInventoryMoney(runningAmount + importAmount);
    }

    if (tx.recordDate >= params.from) {
      if (isImport || tx.type === "ADJUSTMENT") {
        periodImportQty = roundInventoryMoney(periodImportQty + (importQty ?? 0));
        periodImportAmount = roundInventoryMoney(periodImportAmount + (importAmount ?? 0));
      } else {
        periodExportQty = roundInventoryMoney(periodExportQty + (exportQty ?? 0));
        periodExportAmount = roundInventoryMoney(periodExportAmount + (exportAmount ?? 0));
      }

      if (!params.typeFilter || tx.type === params.typeFilter) {
        stt += 1;
        rows.push({
          id: tx.id,
          stt,
          itemId: tx.itemId,
          itemName: tx.itemName,
          itemCode: tx.itemCode,
          type: tx.type,
          recordDate: tx.recordDate,
          importVoucherNo: isImport ? tx.voucherNo : null,
          exportVoucherNo: !isImport ? tx.voucherNo : null,
          voucherDate: tx.voucherDate,
          roomId: tx.roomId,
          roomNumber: tx.roomNumber,
          description: tx.description,
          unit: tx.unitSnapshot,
          importQty,
          importUnitPrice,
          importAmount,
          exportQty,
          exportUnitPrice,
          exportAmount,
          balanceQty: runningQty,
          balanceAmount: runningAmount,
          notes: tx.notes,
          createdByName: tx.createdByName,
          version: tx.version,
          voidedAt: null,
          voidReason: null,
        });
      }
    }
  }

  if (!crossedIntoPeriod) {
    periodOpeningQty = runningQty;
    periodOpeningAmount = runningAmount;
  }

  return {
    openingQty: periodOpeningQty,
    openingAmount: periodOpeningAmount,
    rows,
    periodImportQty,
    periodImportAmount,
    periodExportQty,
    periodExportAmount,
    closingQty: runningQty,
    closingAmount: runningAmount,
  };
}
