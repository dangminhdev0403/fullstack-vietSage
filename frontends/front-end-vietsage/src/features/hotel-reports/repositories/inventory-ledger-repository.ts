import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type {
  CreateInventoryBatchInput,
  CreateInventoryCategoryInput,
  CreateInventoryItemInput,
  ExcelImportFileInput,
  InventoryExcelCommitResponse,
  InventoryExcelPreviewResponse,
  InventoryLedgerQuery,
  InventoryLedgerResponse,
  ReportExcelTemplateResponse,
  RestoreInventoryTransactionInput,
  UpdateInventoryCategoryInput,
  UpdateInventoryItemInput,
  UpdateInventoryTransactionInput,
  UpsertInventoryOpeningBalanceInput,
  VoidInventoryTransactionInput,
} from "../types/inventory-ledger-contract";

function path(hotelId: string, suffix = "") {
  return `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reports/inventory-ledger${suffix}`;
}

export const inventoryLedgerRepository = {
  async getLedger(
    hotelId: string,
    input: InventoryLedgerQuery,
    signal?: AbortSignal,
  ): Promise<InventoryLedgerResponse> {
    const params = new URLSearchParams();
    if (input.from) params.set("from", input.from);
    if (input.to) params.set("to", input.to);
    if (input.itemId) params.set("itemId", input.itemId);
    if (input.type) params.set("type", input.type);
    if (input.includeInactive) params.set("includeInactive", "true");
    if (input.includeAllLedgers) params.set("includeAllLedgers", "true");
    const qs = params.toString();
    const res = await requestInternalApiEnvelope<InventoryLedgerResponse>(
      qs ? `${path(hotelId)}?${qs}` : path(hotelId),
      { method: "GET", signal },
    );
    return res.data;
  },

  async createCategory(hotelId: string, body: CreateInventoryCategoryInput) {
    return (
      await requestInternalApiEnvelope<unknown>(path(hotelId, "/categories"), {
        method: "POST",
        body,
      })
    ).data;
  },

  async updateCategory(
    hotelId: string,
    categoryId: string,
    body: UpdateInventoryCategoryInput,
  ) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/categories/${encodeURIComponent(categoryId)}`),
        { method: "PATCH", body },
      )
    ).data;
  },

  async deleteCategory(hotelId: string, categoryId: string) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/categories/${encodeURIComponent(categoryId)}`),
        { method: "DELETE" },
      )
    ).data;
  },

  async createItem(hotelId: string, body: CreateInventoryItemInput) {
    return (
      await requestInternalApiEnvelope<unknown>(path(hotelId, "/items"), {
        method: "POST",
        body,
      })
    ).data;
  },

  async updateItem(
    hotelId: string,
    itemId: string,
    body: UpdateInventoryItemInput,
  ) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/items/${encodeURIComponent(itemId)}`),
        { method: "PATCH", body },
      )
    ).data;
  },

  async deleteItem(hotelId: string, itemId: string) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/items/${encodeURIComponent(itemId)}`),
        { method: "DELETE" },
      )
    ).data;
  },

  async createBatchTransactions(
    hotelId: string,
    body: CreateInventoryBatchInput,
  ) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, "/transactions/batch"),
        { method: "POST", body },
      )
    ).data;
  },

  async updateTransaction(
    hotelId: string,
    txId: string,
    body: UpdateInventoryTransactionInput,
  ) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/transactions/${encodeURIComponent(txId)}`),
        { method: "PATCH", body },
      )
    ).data;
  },

  async voidTransaction(
    hotelId: string,
    txId: string,
    body: VoidInventoryTransactionInput,
  ) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/transactions/${encodeURIComponent(txId)}/void`),
        { method: "POST", body },
      )
    ).data;
  },

  async restoreTransaction(
    hotelId: string,
    txId: string,
    body: RestoreInventoryTransactionInput,
  ) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/transactions/${encodeURIComponent(txId)}/restore`),
        { method: "POST", body },
      )
    ).data;
  },

  async upsertOpeningBalance(
    hotelId: string,
    body: UpsertInventoryOpeningBalanceInput,
  ) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, "/opening-balance"),
        { method: "PUT", body },
      )
    ).data;
  },

  async downloadImportTemplate(
    hotelId: string,
    periodMonth?: string,
  ): Promise<ReportExcelTemplateResponse> {
    const qs = periodMonth
      ? `?periodMonth=${encodeURIComponent(periodMonth)}`
      : "";
    return (
      await requestInternalApiEnvelope<ReportExcelTemplateResponse>(
        path(hotelId, `/import-excel/template${qs}`),
        { method: "GET" },
      )
    ).data;
  },

  async previewExcelImport(
    hotelId: string,
    body: ExcelImportFileInput,
  ): Promise<InventoryExcelPreviewResponse> {
    return (
      await requestInternalApiEnvelope<InventoryExcelPreviewResponse>(
        path(hotelId, "/import-excel/preview"),
        { method: "POST", body },
      )
    ).data;
  },

  async commitExcelImport(
    hotelId: string,
    body: ExcelImportFileInput,
  ): Promise<InventoryExcelCommitResponse> {
    return (
      await requestInternalApiEnvelope<InventoryExcelCommitResponse>(
        path(hotelId, "/import-excel/commit"),
        { method: "POST", body },
      )
    ).data;
  },
};
