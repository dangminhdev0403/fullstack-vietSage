import type { operations } from "@/generated/openapi/v1";

type BookOperation = operations["HotelRevenueBookController_getBook"];
type RawRevenueBook = BookOperation["responses"][200]["content"]["application/json"]["data"];
type RawRevenueBookEntry = RawRevenueBook["entries"][number];
export type RevenueBookCategory = "ROOM" | "MINIBAR" | "LAUNDRY" | "OTHER";
export type RevenueBookCategoryFilter = RevenueBookCategory | "CHANNEL";
export type RevenueBookSource = "FOLIO" | "MANUAL" | "DEPOSIT" | "RECEIVABLE";
export type RevenueSettlementStatus = "SETTLED" | "UNPAID" | "OVERPAID";
export type RevenueBookCollection = RawRevenueBookEntry["collections"][number] & {
  splitGroupId?: string | null;
  isRefund?: boolean;
  changeAmount?: number;
};
export type RevenueBookEntry = Omit<RawRevenueBookEntry, "collections"> & {
  collections: RevenueBookCollection[];
  openingBalance?: number;
  priorDebtCollected?: number;
  carryForwardBalance?: number;
  deferredFromMonth?: string | null;
  deferredToMonth?: string | null;
  deferredOutAmount?: number;
  receivableId?: string | null;
  hasOpenReceivable?: boolean;
  receivableStatus?: string | null;
  receivableNotes?: string | null;
};
export type RevenueBookTotals = RawRevenueBook["summary"] & {
  refundTotal?: number;
  openingBalance?: number;
  priorDebtCollected?: number;
  carryForwardBalance?: number;
  deferredOutTotal?: number;
};
export type RevenueBook = Omit<
  RawRevenueBook,
  "entries" | "summary" | "canImportExcel"
> & {
  entries: RevenueBookEntry[];
  summary: RevenueBookTotals;
  canOwnerEdit?: boolean;
  canToggleFrontdeskEdit?: boolean;
  allowFrontdeskEdit?: boolean;
  canImportExcel?: boolean;
};
export type RevenueBookRevenueLine = RevenueBookEntry["revenueLines"][number];
export type RevenueBookServiceCategory = RevenueBook["serviceCategories"][number];
type RawCreateRevenueEntryInput = operations["HotelRevenueBookController_create"]["requestBody"]["content"]["application/json"];
type RawCollectRevenueInput = operations["HotelRevenueBookController_collect"]["requestBody"]["content"]["application/json"];
export type RevenueCategory = RawCreateRevenueEntryInput["category"];
export type RevenuePaymentMethod = NonNullable<NonNullable<RawCreateRevenueEntryInput["collection"]>["method"]>;
export type RevenueCollectionSplitItem = {
  method: RevenuePaymentMethod;
  amount: number;
  destinationAccount?: string | null;
};
export type RevenueCollectionInput = Omit<NonNullable<RawCreateRevenueEntryInput["collection"]>, "amount" | "method"> & {
  amount?: number;
  method?: RevenuePaymentMethod;
  destinationAccount?: string | null;
  splits?: RevenueCollectionSplitItem[];
};
export type CreateRevenueEntryInput = Omit<RawCreateRevenueEntryInput, "collection"> & {
  collection?: RevenueCollectionInput;
};
export type UpdateRevenueEntryInput = operations["HotelRevenueBookController_update"]["requestBody"]["content"]["application/json"];
export type CollectRevenueInput = Omit<RawCollectRevenueInput, "amount" | "method"> & {
  amount?: number;
  method?: RevenuePaymentMethod;
  destinationAccount?: string | null;
  splits?: RevenueCollectionSplitItem[];
};
export type VoidRevenueEntryInput = operations["HotelRevenueBookController_void"]["requestBody"]["content"]["application/json"];
export type RevenueEntryFields = Omit<UpdateRevenueEntryInput, "version">;
export type RevenueBookQuery = Omit<NonNullable<BookOperation["parameters"]["query"]>, "category"> & {
  category?: RevenueBookCategoryFilter;
  serviceCategoryId?: string;
  paymentMethod?: RevenuePaymentMethod;
  source?: RevenueBookSource;
  settlementStatus?: RevenueSettlementStatus;
};
export type UpsertRevenueTargetInput = {
  month: string;
  targetAmount: number;
};
export type UpdateRevenueNoteInput = {
  accountKey: string;
  notes?: string | null;
  roomId?: string | null;
  expectedPriorNote?: string | null;
};
export type EditRevenueBookCellField =
  | "ROOM_REVENUE"
  | "OTHER_REVENUE"
  | "PAYMENT_CASH"
  | "PAYMENT_BANK_TRANSFER"
  | "PAYMENT_OTHER";
export type EditRevenueBookCellInput = {
  accountKey: string;
  field: EditRevenueBookCellField;
  amount: number;
  date?: string;
  paymentId?: string | null;
  collectionId?: string | null;
};
export type ToggleFrontdeskRevenueEditInput = {
  allowFrontdeskEdit: boolean;
};
export type UpsertRevenueTargetResponse = {
  hotelId: string;
  month: string;
  targetAmount: number | null;
  revenueTargets: Record<string, number>;
};
export type DeferRevenueDebtInput = {
  accountKey: string;
  sourceMonth: string;
  targetMonth: string;
  amount: number;
  roomId?: string | null;
  notes?: string | null;
};
export type CancelDeferRevenueDebtInput = {
  accountKey: string;
  sourceMonth: string;
};
export type BulkDeferRevenueDebtInput = {
  from: string;
  to: string;
  accountKeys?: string[];
};
export type BulkDeferRevenueDebtResult = {
  sourceMonth: string;
  targetMonth: string;
  count: number;
  totalAmount: number;
};
export type BulkSettleRevenueDebtInput = {
  from: string;
  to: string;
  accountKeys?: string[];
  method: RevenuePaymentMethod;
  idempotencyKey: string;
};
export type BulkSettleRevenueDebtResult = {
  settledCount: number;
  totalAmount: number;
  skipped: Array<{
    accountKey: string;
    description: string;
    amount: number;
    reason: string;
  }>;
};

export interface RevenueExcelPreviewRow {
  action: "create" | "skipped";
  sheet: string;
  rowNumber: number;
  date: string;
  roomNumber: string | null;
  categoryLabel: string;
  description: string;
  amount: number;
  collectedAmount: number;
  unpaidAmount: number;
  note: string | null;
}

export interface RevenueExcelImportSummary {
  create: number;
  update: number;
  skipped: number;
  errors: number;
  warnings: number;
  totalRevenueToAdd: number;
  totalCollectedToAdd: number;
  totalUnpaidToAdd: number;
  pmsOverlapSkipped: number;
}

export interface RevenueExcelPreviewResponse {
  detectedFormat: "TEMPLATE" | "VIETSAGE_REVENUE_EXPORT";
  fileName: string;
  summary: RevenueExcelImportSummary;
  issues: Array<{
    severity: "error" | "warning";
    sheet: string;
    row?: number;
    column?: string;
    code: string;
    message: string;
  }>;
  previewRows: RevenueExcelPreviewRow[];
  totalPreviewRows: number;
}

export interface RevenueExcelCommitResponse {
  detectedFormat: "TEMPLATE" | "VIETSAGE_REVENUE_EXPORT";
  fileName: string;
  summary: RevenueExcelImportSummary;
}
