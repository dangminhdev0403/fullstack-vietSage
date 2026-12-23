import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpClient, type HttpQuery } from "@/core/http/http-client";
import type {
  CancelGuestRequestResult,
  CreateGuestEmergencyCallInput,
  CreateGuestRequestInput,
  GuestCategoryServicesResult,
  GuestEmergencyCallResult,
  GuestCurrentSessionResult,
  GuestLocaleCode,
  GuestMessagesResult,
  MessageUnreadSummary,
  GuestMessageThread,
  GuestRequest,
  GuestRequestsResult,
  GuestScanQrRequest,
  GuestScanQrResult,
  GuestServicesResult,
  GuestSessionCloseResult,
  ListGuestRequestsQuery,
} from "@/features/guest-os/types/guest-os-contract";

export type GuestOsServiceOptions = {
  baseUrl: string;
  pathPrefix?: string;
  timeoutMs?: number;
};

function localeHeaders(locale?: GuestLocaleCode): Record<string, string> | undefined {
  return locale ? { "Accept-Language": locale, "x-lang": locale } : undefined;
}

export class GuestOsService {
  private readonly httpClient: HttpClient;
  private readonly pathPrefix: string;

  constructor(options: GuestOsServiceOptions) {
    this.httpClient = new HttpClient({
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
    });
    this.pathPrefix = options.pathPrefix?.replace(/\/$/, "") ?? "";
  }

  private path(pathname: string): string {
    return `${this.pathPrefix}${pathname}`;
  }

  async scanQr(input: GuestScanQrRequest): Promise<GuestScanQrResult> {
    const { locale, ...body } = input;
    const payload = await this.httpClient.request<unknown, Omit<GuestScanQrRequest, "locale">>({
      method: "POST",
      path: this.path("/guest/qr/scan"),
      body,
      headers: localeHeaders(locale),
      isPublic: true,
    });

    return unwrapApiEnvelope<GuestScanQrResult>(payload).data;
  }

  async getCurrentSession(sessionToken: string, locale?: GuestLocaleCode): Promise<GuestCurrentSessionResult> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: this.path("/guest/session/me"),
      accessToken: sessionToken,
      headers: localeHeaders(locale),
    });

    return unwrapApiEnvelope<GuestCurrentSessionResult>(payload).data;
  }

  async listServices(sessionToken: string, locale?: GuestLocaleCode): Promise<GuestServicesResult> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: this.path("/guest/services"),
      accessToken: sessionToken,
      headers: localeHeaders(locale),
    });

    return unwrapApiEnvelope<GuestServicesResult>(payload).data;
  }

  async listNearbyPartners<T>(sessionToken: string, categoryId?: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: this.path("/guest/local-partners"),
      accessToken: sessionToken,
      query: categoryId ? { categoryId } : undefined,
      headers: localeHeaders(locale),
    });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async listNearbyCategories<T>(sessionToken: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: this.path("/guest/local-partners/categories"),
      accessToken: sessionToken,
      headers: localeHeaders(locale),
    });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async listMarketplaceCategories<T>(sessionToken: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({ method: "GET", path: this.path("/guest/marketplace/categories"), accessToken: sessionToken, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async listMarketplaceServices<T>(sessionToken: string, categoryId?: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({ method: "GET", path: this.path("/guest/marketplace/services"), accessToken: sessionToken, query: categoryId ? { categoryId } : undefined, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async getMarketplaceServiceDetail<T>(sessionToken: string, serviceId: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({ method: "GET", path: this.path(`/guest/marketplace/services/${encodeURIComponent(serviceId)}`), accessToken: sessionToken, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async listMarketplaceOrders<T>(sessionToken: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({ method: "GET", path: this.path("/guest/marketplace/orders"), accessToken: sessionToken, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async getMarketplaceOrderDetail<T>(sessionToken: string, orderId: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({ method: "GET", path: this.path(`/guest/marketplace/orders/${encodeURIComponent(orderId)}`), accessToken: sessionToken, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async createMarketplaceOrder<T, B>(sessionToken: string, body: B, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown, B>({ method: "POST", path: this.path("/guest/marketplace/orders"), accessToken: sessionToken, body, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async cancelMarketplaceOrder<T>(sessionToken: string, orderId: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({
      method: "PATCH",
      path: this.path(`/guest/marketplace/orders/${encodeURIComponent(orderId)}/cancel`),
      accessToken: sessionToken,
      headers: localeHeaders(locale),
    });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async createMarketplaceOrderPaymentSession<T>(sessionToken: string, orderId: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: this.path(`/guest/marketplace/orders/${encodeURIComponent(orderId)}/payment-session`),
      accessToken: sessionToken,
      headers: localeHeaders(locale),
    });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async getMarketplaceOrderConversation<T>(sessionToken: string, orderId: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: this.path(`/guest/marketplace/orders/${encodeURIComponent(orderId)}/conversation`),
      accessToken: sessionToken,
      headers: localeHeaders(locale),
    });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async sendMarketplaceOrderMessage<T, B = unknown>(sessionToken: string, orderId: string, body: B, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown, B>({
      method: "POST",
      path: this.path(`/guest/marketplace/orders/${encodeURIComponent(orderId)}/conversation/messages`),
      accessToken: sessionToken,
      body,
      headers: localeHeaders(locale),
    });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async getMarketplaceCart<T>(sessionToken: string, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown>({ method: "GET", path: this.path("/guest/marketplace/cart"), accessToken: sessionToken, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async mutateMarketplaceCart<T, B = unknown>(
    sessionToken: string,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    subpath = "",
    body?: B,
    locale?: GuestLocaleCode,
  ): Promise<T> {
    const cleanSubpath = subpath ? `/${subpath.replace(/^\//, "")}` : "";
    const payload = await this.httpClient.request<unknown, B>({
      method,
      path: this.path(`/guest/marketplace/cart${cleanSubpath}`),
      accessToken: sessionToken,
      body,
      headers: localeHeaders(locale),
    });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async checkoutMarketplaceCart<T, B = unknown>(sessionToken: string, body: B, locale?: GuestLocaleCode): Promise<T> {
    const payload = await this.httpClient.request<unknown, B>({
      method: "POST",
      path: this.path("/guest/marketplace/cart/checkout"),
      accessToken: sessionToken,
      body,
      headers: localeHeaders(locale),
    });
    return unwrapApiEnvelope<T>(payload).data;
  }

  async listServicesByCategory(sessionToken: string, categoryId: string, query: { page?: number; limit?: number } = {}, locale?: GuestLocaleCode): Promise<GuestCategoryServicesResult> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: this.path(`/guest/service-categories/${encodeURIComponent(categoryId)}/services`),
      accessToken: sessionToken,
      query: query as HttpQuery,
      headers: localeHeaders(locale),
    });

    return unwrapApiEnvelope<GuestCategoryServicesResult>(payload).data;
  }

  async createRequest(
    sessionToken: string,
    input: CreateGuestRequestInput,
    locale?: GuestLocaleCode,
    requestId?: string,
  ): Promise<GuestRequest> {
    const payload = await this.httpClient.request<unknown, CreateGuestRequestInput>({
      method: "POST",
      path: this.path("/guest/requests"),
      accessToken: sessionToken,
      body: input,
      headers: localeHeaders(locale),
      requestId,
    });

    return unwrapApiEnvelope<GuestRequest>(payload).data;
  }

  async listRequests(sessionToken: string, query: ListGuestRequestsQuery = {}, locale?: GuestLocaleCode): Promise<GuestRequestsResult> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: this.path("/guest/requests"),
      accessToken: sessionToken,
      query: query as HttpQuery,
      headers: localeHeaders(locale),
    });

    return unwrapApiEnvelope<GuestRequestsResult>(payload).data;
  }

  async cancelRequest(sessionToken: string, requestId: string, locale?: GuestLocaleCode): Promise<CancelGuestRequestResult> {
    const payload = await this.httpClient.request<unknown>({
      method: "PATCH",
      path: this.path(`/guest/requests/${encodeURIComponent(requestId)}/cancel`),
      accessToken: sessionToken,
      headers: localeHeaders(locale),
    });

    return unwrapApiEnvelope<CancelGuestRequestResult>(payload).data;
  }

  async closeSession(sessionToken: string, locale?: GuestLocaleCode): Promise<GuestSessionCloseResult> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: this.path("/guest/session/close"),
      accessToken: sessionToken,
      headers: localeHeaders(locale),
    });

    return unwrapApiEnvelope<GuestSessionCloseResult>(payload).data;
  }

  async listMessages(
    sessionToken: string,
    options?: { before?: string; limit?: number },
    locale?: GuestLocaleCode,
  ): Promise<GuestMessagesResult> {
    const params = new URLSearchParams();
    if (options?.before) params.set("before", options.before);
    if (options?.limit) params.set("limit", String(options.limit));

    const queryString = params.toString();
    const path = this.path(`/guest/messages${queryString ? `?${queryString}` : ""}`);
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path,
      accessToken: sessionToken,
      headers: localeHeaders(locale),
    });
    return unwrapApiEnvelope<GuestMessagesResult>(payload).data;
  }

  async getMessageUnreadSummary(sessionToken: string, locale?: GuestLocaleCode): Promise<MessageUnreadSummary> {
    const payload = await this.httpClient.request<unknown>({ method: "GET", path: this.path("/guest/messages/unread-summary"), accessToken: sessionToken, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<MessageUnreadSummary>(payload).data;
  }

  async sendMessage(sessionToken: string, body: string, clientMessageId: string, locale?: GuestLocaleCode): Promise<{ thread: GuestMessageThread; message: GuestMessagesResult["items"][number] }> {
    const payload = await this.httpClient.request<unknown, { body: string; clientMessageId: string }>({ method: "POST", path: this.path("/guest/messages"), accessToken: sessionToken, body: { body, clientMessageId }, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<{ thread: GuestMessageThread; message: GuestMessagesResult["items"][number] }>(payload).data;
  }

  async markMessagesRead(sessionToken: string, readThroughMessageId: string, locale?: GuestLocaleCode): Promise<{ read: true; updatedCount: number }> {
    const payload = await this.httpClient.request<unknown, { readThroughMessageId: string }>({ method: "POST", path: this.path("/guest/messages/read"), accessToken: sessionToken, body: { readThroughMessageId }, headers: localeHeaders(locale) });
    return unwrapApiEnvelope<{ read: true; updatedCount: number }>(payload).data;
  }

  async sendAiChatMessage(
    sessionToken: string,
    input: { message: string; language?: string },
    locale?: GuestLocaleCode,
  ): Promise<{
    reply?: string;
    data?: { reply?: string };
    action?: unknown;
    suggestions?: Array<{ label: string; query: string }>;
  }> {
    const payload = await this.httpClient.request<
      unknown,
      { message: string; language?: string }
    >({
      method: "POST",
      path: this.path("/guest/chat"),
      accessToken: sessionToken,
      body: input,
      headers: localeHeaders(locale),
    });

    if (
      payload &&
      typeof payload === "object" &&
      ("reply" in payload || "suggestions" in payload || "action" in payload)
    ) {
      return payload as {
        reply?: string;
        data?: { reply?: string };
        action?: unknown;
        suggestions?: Array<{ label: string; query: string }>;
      };
    }

    return unwrapApiEnvelope<{
      reply?: string;
      data?: { reply?: string };
      action?: unknown;
      suggestions?: Array<{ label: string; query: string }>;
    }>(payload).data;
  }

  async syncSessionCookie(sessionToken: string): Promise<{ ok: boolean }> {
    const payload = await this.httpClient.request<unknown, { sessionToken: string }>({
      method: "POST",
      path: this.path("/guest/session/sync"),
      accessToken: sessionToken,
      body: { sessionToken },
    });

    if (payload && typeof payload === "object" && "ok" in payload) {
      return payload as { ok: boolean };
    }

    return unwrapApiEnvelope<{ ok: boolean }>(payload).data;
  }

  async createEmergencyCall(
    sessionToken: string,
    input: CreateGuestEmergencyCallInput,
    locale?: GuestLocaleCode,
  ): Promise<GuestEmergencyCallResult> {
    const payload = await this.httpClient.request<unknown, CreateGuestEmergencyCallInput>({
      method: "POST",
      path: this.path("/emergency/guest/calls"),
      accessToken: sessionToken,
      body: input,
      headers: localeHeaders(locale),
    });

    return unwrapApiEnvelope<GuestEmergencyCallResult>(payload).data;
  }
}

export function createGuestOsService(options: GuestOsServiceOptions): GuestOsService {
  return new GuestOsService(options);
}
