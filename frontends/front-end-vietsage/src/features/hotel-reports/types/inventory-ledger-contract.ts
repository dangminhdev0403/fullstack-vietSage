export interface InventoryCategorySummary {
  id: string;
  name: string;
  sortOrder: number;
}

export type InventoryTransactionType =
  | "IMPORT"
  | "EXPORT_SALE"
  | "EXPORT_FREE"
  | "ADJUSTMENT";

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

export interface InventoryItemLedger {
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: string;
  openingQty: number;
  openingAmount: number;
  rows: InventoryLedgerRow[];
  periodImportQty: number;
  periodImportAmount: number;
  periodExportQty: number;
  periodExportAmount: number;
  closingQty: number;
  closingAmount: number;
  isLocked: boolean;
}

export interface InventoryLedgerResponse {
  hotelId: string;
  hotelName: string;
  timeZone: string;
  currency: "VND";
  from: string;
  to: string;
  periodMonth: string;
  canManageItems: boolean;
  canLockPeriod: boolean;
  canInsertTransactions: boolean;
  canImportExcel?: boolean;
  selectedItemId: string | null;
  categories: InventoryCategorySummary[];
  items: InventoryItemSummary[];
  rooms: Array<{ id: string; number: string }>;
  ledger: InventoryItemLedger | null;
  ledgers?: InventoryItemLedger[];
}

export interface InventoryLedgerQuery {
  from?: string;
  to?: string;
  itemId?: string;
  type?: InventoryTransactionType;
  includeInactive?: boolean;
  includeAllLedgers?: boolean;
}

export interface CreateInventoryCategoryInput {
  name: string;
  sortOrder?: number;
}

export interface UpdateInventoryCategoryInput {
  name?: string;
  sortOrder?: number;
}

export interface CreateInventoryItemInput {
  code?: string;
  name: string;
  unit: string;
  categoryId?: string | null;
  category?: string;
  defaultImportPrice: number;
  defaultExportPrice: number;
  minStockAlert: number;
  sortOrder?: number;
}

export interface UpdateInventoryItemInput extends Partial<CreateInventoryItemInput> {
  isActive?: boolean;
}

export interface CreateInventoryBatchInput {
  recordDate: string;
  voucherNo?: string | null;
  voucherDate?: string | null;
  roomId?: string | null;
  idempotencyKey: string;
  lines: Array<{
    itemId: string;
    type: InventoryTransactionType;
    description: string;
    quantity: number;
    unitPrice: number;
    notes?: string | null;
  }>;
}

export interface UpdateInventoryTransactionInput {
  type: InventoryTransactionType;
  recordDate: string;
  voucherNo?: string | null;
  voucherDate?: string | null;
  roomId?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  notes?: string | null;
  version: number;
}

export interface VoidInventoryTransactionInput {
  reason: string;
  version: number;
}

export interface RestoreInventoryTransactionInput {
  version: number;
}

export interface UpsertInventoryOpeningBalanceInput {
  itemId: string;
  periodMonth: string;
  openingQty: number;
  openingAmount: number;
  isLocked?: boolean;
}

export interface ReportExcelTemplateResponse {
  fileName: string;
  mimeType: string;
  base64: string;
}

export interface ReportExcelIssue {
  severity: "error" | "warning";
  sheet: string;
  row?: number;
  column?: string;
  code: string;
  message: string;
}

export interface ExcelImportFileInput {
  fileName: string;
  fileBase64: string;
}

export interface InventoryExcelPreviewRow {
  kind: "ITEM" | "OPENING_BALANCE" | "TRANSACTION";
  action: "create" | "update" | "skipped";
  sheet: string;
  rowNumber: number;
  itemCode: string;
  itemName: string;
  dateOrPeriod: string;
  typeLabel: string;
  quantity: number | null;
  amount: number | null;
  description: string;
}

export interface InventoryExcelImportSummary {
  create: number;
  update: number;
  skipped: number;
  errors: number;
  warnings: number;
  itemsCreate: number;
  itemsUpdate: number;
  openingBalancesUpsert: number;
  transactionsCreate: number;
  transactionsSkipped: number;
}

export interface InventoryExcelPreviewResponse {
  detectedFormat: "TEMPLATE" | "VIETSAGE_S2D_EXPORT";
  fileName: string;
  summary: InventoryExcelImportSummary;
  issues: ReportExcelIssue[];
  previewRows: InventoryExcelPreviewRow[];
  totalPreviewRows: number;
}

export interface InventoryExcelCommitResponse {
  detectedFormat: "TEMPLATE" | "VIETSAGE_S2D_EXPORT";
  fileName: string;
  summary: InventoryExcelImportSummary;
}
