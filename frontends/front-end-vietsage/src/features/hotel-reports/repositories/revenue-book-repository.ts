import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type {
  ExcelImportFileInput,
  ReportExcelTemplateResponse,
} from "../types/inventory-ledger-contract";
import type {
  BulkDeferRevenueDebtInput,
  BulkDeferRevenueDebtResult,
  BulkSettleRevenueDebtInput,
  BulkSettleRevenueDebtResult,
  CancelDeferRevenueDebtInput,
  CollectRevenueInput,
  CreateRevenueEntryInput,
  DeferRevenueDebtInput,
  EditRevenueBookCellInput,
  RevenueBook,
  RevenueBookQuery,
  RevenueExcelCommitResponse,
  RevenueExcelPreviewResponse,
  ToggleFrontdeskRevenueEditInput,
  UpdateRevenueEntryInput,
  UpsertRevenueTargetInput,
  UpsertRevenueTargetResponse,
  VoidRevenueEntryInput,
} from "../types/revenue-book-contract";

function path(hotelId: string, suffix = "") {
  return `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reports/revenue-book${suffix}`;
}

export const revenueBookRepository = {
  async list(
    hotelId: string,
    input: RevenueBookQuery,
    signal?: AbortSignal,
  ): Promise<RevenueBook> {
    const params = new URLSearchParams();
    if (input.from) params.set("from", input.from);
    if (input.to) params.set("to", input.to);
    if (input.category) params.set("category", input.category);
    if (input.serviceCategoryId) {
      params.set("serviceCategoryId", input.serviceCategoryId);
    }
    if (input.paymentMethod) params.set("paymentMethod", input.paymentMethod);
    if (input.source) params.set("source", input.source);
    if (input.settlementStatus) {
      params.set("settlementStatus", input.settlementStatus);
    }
    const queryString = params.toString();
    const response = await requestInternalApiEnvelope<RevenueBook>(
      queryString ? `${path(hotelId)}?${queryString}` : path(hotelId),
      { method: "GET", signal },
    );
    return response.data;
  },
  async create(hotelId: string, body: CreateRevenueEntryInput) {
    return (
      await requestInternalApiEnvelope<unknown>(path(hotelId, "/entries"), {
        method: "POST",
        body,
      })
    ).data;
  },
  async update(hotelId: string, id: string, body: UpdateRevenueEntryInput) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/entries/${encodeURIComponent(id)}`),
        { method: "PATCH", body },
      )
    ).data;
  },
  async collect(hotelId: string, id: string, body: CollectRevenueInput) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/entries/${encodeURIComponent(id)}/collections`),
        { method: "POST", body },
      )
    ).data;
  },
  async collectReceivable(
    hotelId: string,
    receivableId: string,
    body: {
      collectedAmount: number;
      paymentMethod?: "CASH" | "BANK_TRANSFER" | "MANUAL";
    },
  ) {
    const idempotencyKey =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `revbook-recv-${receivableId}-${crypto.randomUUID()}`
        : `revbook-recv-${receivableId}-${Date.now()}`;
    return (
      await requestInternalApiEnvelope<unknown>(
        `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/receivables/${encodeURIComponent(receivableId)}/collect`,
        {
          method: "POST",
          body: {
            collectedAmount: body.collectedAmount,
            amount: body.collectedAmount,
            paymentMethod: body.paymentMethod ?? "CASH",
            idempotencyKey,
          },
        },
      )
    ).data;
  },
  async settleFolio(
    hotelId: string,
    folioId: string,
    body: {
      amount: number;
      paymentMethod?: "CASH" | "BANK_TRANSFER" | "MANUAL";
    },
  ) {
    const invoice = (
      await requestInternalApiEnvelope<{
        id: string;
        status?: string;
        balanceAmount?: number | string;
      }>(
        `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/folios/${encodeURIComponent(folioId)}/invoice`,
        {
          method: "POST",
          body: { reconciliations: [] },
        },
      )
    ).data;
    const balance = Number(invoice.balanceAmount ?? body.amount);
    if (invoice.status === "PAID" || !Number.isFinite(balance) || balance <= 0) {
      return invoice;
    }
    const clientRequestId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `revbook-folio-${folioId}-${crypto.randomUUID()}`
        : `revbook-folio-${folioId}-${Date.now()}`;
    return (
      await requestInternalApiEnvelope<unknown>(
        `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/invoices/${encodeURIComponent(invoice.id)}/manual-payment`,
        {
          method: "POST",
          body: {
            method: body.paymentMethod ?? "CASH",
            amount: Math.min(body.amount, balance),
            clientRequestId,
          },
        },
      )
    ).data;
  },
  async void(hotelId: string, id: string, body: VoidRevenueEntryInput) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, `/entries/${encodeURIComponent(id)}/void`),
        { method: "POST", body },
      )
    ).data;
  },
  async updateNote(
    hotelId: string,
    body: {
      accountKey: string;
      notes?: string | null;
      roomId?: string | null;
      expectedPriorNote?: string | null;
    },
  ) {
    return (
      await requestInternalApiEnvelope<{ accountKey: string; notes: string }>(
        path(hotelId, "/notes"),
        { method: "PATCH", body },
      )
    ).data;
  },
  async editInlineCell(hotelId: string, body: EditRevenueBookCellInput) {
    return (
      await requestInternalApiEnvelope<{
        accountKey: string;
        field: string;
        amount: number;
      }>(path(hotelId, "/inline-cell"), { method: "PATCH", body })
    ).data;
  },
  async toggleFrontdeskEdit(
    hotelId: string,
    body: ToggleFrontdeskRevenueEditInput,
  ) {
    return (
      await requestInternalApiEnvelope<{ allowFrontdeskEdit: boolean }>(
        path(hotelId, "/frontdesk-edit-permission"),
        { method: "PATCH", body },
      )
    ).data;
  },
  async deferDebt(hotelId: string, body: DeferRevenueDebtInput) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, "/debt-carryover"),
        { method: "POST", body },
      )
    ).data;
  },
  async cancelDeferDebt(hotelId: string, body: CancelDeferRevenueDebtInput) {
    return (
      await requestInternalApiEnvelope<unknown>(
        path(hotelId, "/debt-carryover"),
        { method: "DELETE", body },
      )
    ).data;
  },
  async bulkDeferDebt(
    hotelId: string,
    body: BulkDeferRevenueDebtInput,
  ): Promise<BulkDeferRevenueDebtResult> {
    return (
      await requestInternalApiEnvelope<BulkDeferRevenueDebtResult>(
        path(hotelId, "/debt-carryover/bulk"),
        { method: "POST", body },
      )
    ).data;
  },
  async bulkSettleDebt(
    hotelId: string,
    body: BulkSettleRevenueDebtInput,
  ): Promise<BulkSettleRevenueDebtResult> {
    return (
      await requestInternalApiEnvelope<BulkSettleRevenueDebtResult>(
        path(hotelId, "/debts/settle-bulk"),
        { method: "POST", body },
      )
    ).data;
  },
  async upsertTarget(
    hotelId: string,
    body: UpsertRevenueTargetInput,
  ): Promise<UpsertRevenueTargetResponse> {
    return (
      await requestInternalApiEnvelope<UpsertRevenueTargetResponse>(
        `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/reports/targets`,
        {
          method: "PUT",
          body,
        },
      )
    ).data;
  },
  async downloadImportTemplate(
    hotelId: string,
  ): Promise<ReportExcelTemplateResponse> {
    return (
      await requestInternalApiEnvelope<ReportExcelTemplateResponse>(
        path(hotelId, "/import-excel/template"),
        { method: "GET" },
      )
    ).data;
  },
  async previewExcelImport(
    hotelId: string,
    body: ExcelImportFileInput,
  ): Promise<RevenueExcelPreviewResponse> {
    return (
      await requestInternalApiEnvelope<RevenueExcelPreviewResponse>(
        path(hotelId, "/import-excel/preview"),
        { method: "POST", body },
      )
    ).data;
  },
  async commitExcelImport(
    hotelId: string,
    body: ExcelImportFileInput,
  ): Promise<RevenueExcelCommitResponse> {
    return (
      await requestInternalApiEnvelope<RevenueExcelCommitResponse>(
        path(hotelId, "/import-excel/commit"),
        { method: "POST", body },
      )
    ).data;
  },
};
