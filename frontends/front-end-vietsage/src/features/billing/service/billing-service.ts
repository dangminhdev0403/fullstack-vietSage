import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpClient, type HttpQuery } from "@/core/http/http-client";
import type { BillingPage, FolioItem, FolioListItem, FolioSummary, Invoice, InvoiceDetail, IssueInvoiceAdjustment, OwnerPlatformBillingDebtSummary, Payment, PlatformBillingSummary } from "@/features/billing/types/billing-contract";

type AuthRequestOptions = {
  accessToken?: string;
  accessTokenExpiresAt?: number | null;
};

export type { IssueInvoiceAdjustment };

export type IssueInvoiceInput = {
  reconciliations: Array<{ requestId: string; action: "provided" | "cancelled"; cancelReason?: string }>;
  isEarlyDeparture?: boolean;
  expectedBalanceAmount?: number;
  adjustments?: IssueInvoiceAdjustment[];
  effectiveCheckOutAt?: string;
  hourlyCheckoutMode?: "ON_TIME" | "ADJUSTED";
  forReceivable?: boolean;
};

export type BillingServiceOptions = {
  baseUrl: string;
  timeoutMs?: number;
};

function hotelPath(hotelId: string, suffix: string): string {
  return `/hotels/${encodeURIComponent(hotelId)}${suffix}`;
}

export function createBillingService(options: BillingServiceOptions): BillingService {
  return new BillingService(options);
}

export class BillingService {
  private readonly httpClient: HttpClient;

  constructor(options: BillingServiceOptions) {
    this.httpClient = new HttpClient({ baseUrl: options.baseUrl, timeoutMs: options.timeoutMs });
  }

  async listFolios(hotelId: string, options: { query?: HttpQuery } & AuthRequestOptions = {}): Promise<BillingPage<FolioListItem>> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/folios"),
      query: options.query,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    const page = unwrapApiEnvelope<BillingPage<FolioListItem>>(payload).data;
    return {
      ...page,
      items: page.items.map((folio) => ({
        ...folio,
        subtotal: folio.subtotal ?? folio.subtotalAmount,
        tax: folio.tax ?? folio.taxAmount,
        discount: folio.discount ?? folio.discountAmount,
        total: folio.total ?? folio.totalAmount,
      })),
    };
  }

  async getActiveFolioByStay(
    hotelId: string,
    stayId: string,
    options: AuthRequestOptions = {},
  ): Promise<FolioListItem | null> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/stays/${encodeURIComponent(stayId)}/active-folio`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<FolioListItem>(payload).data;
  }

  async getFolioSummary(hotelId: string, folioId: string, options: AuthRequestOptions = {}): Promise<FolioSummary> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/folios/${encodeURIComponent(folioId)}/summary`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<FolioSummary>(payload).data;
  }

  async getFolioDetail(hotelId: string, folioId: string, options: AuthRequestOptions = {}): Promise<FolioSummary & { items?: FolioItem[] }> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/folios/${encodeURIComponent(folioId)}`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<FolioSummary & { items?: FolioItem[] }>(payload).data;
  }

  async listFolioItems(hotelId: string, folioId: string, options: { query?: HttpQuery } & AuthRequestOptions = {}): Promise<BillingPage<FolioItem>> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/folios/${encodeURIComponent(folioId)}/items`),
      query: options.query,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<BillingPage<FolioItem>>(payload).data;
  }

  async addFolioItem(
    hotelId: string,
    folioId: string,
    input: {
      itemType: "MANUAL_CHARGE" | "DISCOUNT" | "ADJUSTMENT" | "SERVICE";
      name: string;
      description?: string;
      amount: number;
      quantity?: number;
    },
    options: AuthRequestOptions = {},
  ): Promise<FolioItem> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(hotelId, `/folios/${encodeURIComponent(folioId)}/items`),
      body: input,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<FolioItem>(payload).data;
  }

  async voidFolioItem(
    hotelId: string,
    folioId: string,
    itemId: string,
    input?: { reason?: string },
    options: AuthRequestOptions = {},
  ): Promise<FolioItem> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(hotelId, `/folios/${encodeURIComponent(folioId)}/items/${encodeURIComponent(itemId)}/void`),
      body: input ?? {},
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<FolioItem>(payload).data;
  }

  async issueInvoice(
    hotelId: string,
    folioId: string,
    input: IssueInvoiceInput = { reconciliations: [] },
    options: AuthRequestOptions = {},
  ): Promise<Invoice> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(hotelId, `/folios/${encodeURIComponent(folioId)}/checkout/issue-invoice`),
      body: input,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<Invoice>(payload).data;
  }

  async refundAtCheckout(
    hotelId: string,
    folioId: string,
    input: {
      amount: number;
      method?: "CASH" | "BANK_TRANSFER" | "MANUAL";
      splits?: Array<{ method: "CASH" | "BANK_TRANSFER" | "MANUAL"; amount: number }>;
      note?: string;
      clientRequestId?: string;
    },
    options: AuthRequestOptions = {},
  ): Promise<{ payments: Payment[]; invoice: Invoice; refundedAmount: number }> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(hotelId, `/folios/${encodeURIComponent(folioId)}/checkout/refund`),
      body: input,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<{ payments: Payment[]; invoice: Invoice; refundedAmount: number }>(payload).data;
  }

  async getInvoice(hotelId: string, invoiceId: string, options: AuthRequestOptions = {}): Promise<Invoice> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/invoices/${encodeURIComponent(invoiceId)}`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<Invoice>(payload).data;
  }

  async getInvoiceDetail(hotelId: string, invoiceId: string, options: AuthRequestOptions = {}): Promise<InvoiceDetail> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/invoices/${encodeURIComponent(invoiceId)}`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<InvoiceDetail>(payload).data;
  }

  async createPaymentSession(hotelId: string, invoiceId: string, options: AuthRequestOptions = {}): Promise<{ reused: boolean; payment: Payment }> {
    const payload = await this.httpClient.request<unknown, { provider: "MANUAL" }>({
      method: "POST",
      path: hotelPath(hotelId, `/invoices/${encodeURIComponent(invoiceId)}/payments/session`),
      body: { provider: "MANUAL" },
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<{ reused: boolean; payment: Payment }>(payload).data;
  }

  async confirmManualPayment(
    hotelId: string,
    invoiceId: string,
    input: {
      method?: "CASH" | "BANK_TRANSFER" | "MANUAL";
      note?: string;
      amount?: number;
      changeAmount?: number;
      splits?: Array<{ method: "CASH" | "BANK_TRANSFER" | "MANUAL"; amount: number }>;
      clientRequestId?: string;
    },
    options: AuthRequestOptions = {},
  ): Promise<{ payment: Payment; payments?: Payment[]; invoice: InvoiceDetail; changeAmount?: number }> {
    const payload = await this.httpClient.request<unknown, typeof input>({
      method: "POST",
      path: hotelPath(hotelId, `/invoices/${encodeURIComponent(invoiceId)}/payments/manual-confirm`),
      body: input,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<{ payment: Payment; payments?: Payment[]; invoice: InvoiceDetail; changeAmount?: number }>(payload).data;
  }

  async getPaymentStatus(hotelId: string, paymentId: string, options: AuthRequestOptions = {}): Promise<Payment> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/payments/${encodeURIComponent(paymentId)}/status`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<Payment>(payload).data;
  }

  async getPlatformBillingAnalytics(
    hotelId: string,
    options: AuthRequestOptions = {},
  ): Promise<{
    hasContract?: boolean;
    contract?: unknown;
    estimatedFee?: number;
    debtSummary?: OwnerPlatformBillingDebtSummary | null;
    reminder?: {
      dueSoonCount: number;
      overdueCount: number;
      dueSoonOutstandingAmount: number;
      overdueOutstandingAmount: number;
      totalOutstandingAmount?: number;
      unpaidPeriodCount?: number;
      nearestDueAt: string | null;
    } | null;
  }> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: `/platform-billing/owner/analytics/${encodeURIComponent(hotelId)}`,
      query: { periodLimit: 1, billableDayLimit: 1 },
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<{
      hasContract?: boolean;
      contract?: unknown;
      estimatedFee?: number;
      debtSummary?: OwnerPlatformBillingDebtSummary | null;
      reminder?: {
        dueSoonCount: number;
        overdueCount: number;
        dueSoonOutstandingAmount: number;
        overdueOutstandingAmount: number;
        totalOutstandingAmount?: number;
        unpaidPeriodCount?: number;
        nearestDueAt: string | null;
      } | null;
    }>(payload).data;
  }

  async getPlatformBillingDashboardSummary(
    options: AuthRequestOptions = {},
  ): Promise<PlatformBillingSummary> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: "/platform-billing/dashboard/summary",
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<PlatformBillingSummary>(payload).data;
  }
}
