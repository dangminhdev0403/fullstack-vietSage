import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { httpServer } from "@/core/http/http-server";
import type {
  BreakfastConfig,
  BreakfastGoogleSheetCommitResponse,
  BreakfastGoogleSheetMode,
  BreakfastGoogleSheetPreviewResponse,
  BreakfastMenuItem,
  BreakfastMenuListResponse,
  BreakfastMutationResult,
  BreakfastScheduleQuery,
  BreakfastScheduleResponse,
  CreateBreakfastMenuItemInput,
  GuestBreakfastMenuResponse,
  GuestBreakfastOrderSummary,
  GuestUpsertBreakfastOrderInput,
  StaffUpsertBreakfastOrderInput,
  UpdateBreakfastConfigInput,
  UpdateBreakfastMenuItemInput,
  UpdateBreakfastOrderStatusInput,
} from "../types/breakfast-contract";

function authHeader(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export const breakfastBackendService = {
  async getConfig(hotelId: string, accessToken: string): Promise<BreakfastConfig> {
    const raw = await httpServer.get<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/config`,
      { headers: authHeader(accessToken) },
    );
    return unwrapApiEnvelope<BreakfastConfig>(raw).data;
  },

  async updateConfig(
    hotelId: string,
    body: UpdateBreakfastConfigInput,
    accessToken: string,
  ): Promise<BreakfastConfig> {
    const raw = await httpServer.put<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/config`,
      body,
      { headers: authHeader(accessToken) },
    );
    return unwrapApiEnvelope<BreakfastConfig>(raw).data;
  },

  async listMenu(
    hotelId: string,
    query: { categoryType?: string; status?: string; q?: string },
    accessToken: string,
  ): Promise<BreakfastMenuListResponse> {
    const raw = await httpServer.get<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/menu`,
      {
        query: {
          categoryType: query.categoryType,
          status: query.status,
          q: query.q,
        },
        headers: authHeader(accessToken),
      },
    );
    return unwrapApiEnvelope<BreakfastMenuListResponse>(raw).data;
  },

  async createMenuItem(
    hotelId: string,
    body: CreateBreakfastMenuItemInput,
    accessToken: string,
  ): Promise<BreakfastMenuItem> {
    const raw = await httpServer.post<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/menu`,
      body,
      { headers: authHeader(accessToken) },
    );
    return unwrapApiEnvelope<BreakfastMenuItem>(raw).data;
  },

  async uploadMenuMedia(
    hotelId: string,
    body: { mimeType: "image/jpeg" | "image/png" | "image/webp"; dataBase64: string },
    accessToken: string,
  ): Promise<{ url: string; filename: string }> {
    const raw = await httpServer.post<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/media`,
      body,
      { headers: authHeader(accessToken), timeoutMs: 60_000 },
    );
    return unwrapApiEnvelope<{ url: string; filename: string }>(raw).data;
  },

  async previewGoogleSheet(
    hotelId: string,
    body: { spreadsheetUrl?: string; mode?: BreakfastGoogleSheetMode },
    accessToken: string,
  ): Promise<BreakfastGoogleSheetPreviewResponse> {
    const raw = await httpServer.post<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/google-sheets/preview`,
      body,
      { headers: authHeader(accessToken), timeoutMs: 30_000 },
    );
    return unwrapApiEnvelope<BreakfastGoogleSheetPreviewResponse>(raw).data;
  },

  async commitGoogleSheet(
    hotelId: string,
    body: { spreadsheetUrl?: string; expectedHash: string; mode?: BreakfastGoogleSheetMode },
    accessToken: string,
  ): Promise<BreakfastGoogleSheetCommitResponse> {
    const raw = await httpServer.post<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/google-sheets/commit`,
      body,
      { headers: authHeader(accessToken), timeoutMs: 60_000 },
    );
    return unwrapApiEnvelope<BreakfastGoogleSheetCommitResponse>(raw).data;
  },

  async updateMenuItem(
    hotelId: string,
    itemId: string,
    body: UpdateBreakfastMenuItemInput,
    accessToken: string,
  ): Promise<BreakfastMenuItem> {
    const raw = await httpServer.patch<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/menu/${encodeURIComponent(itemId)}`,
      body,
      { headers: authHeader(accessToken) },
    );
    return unwrapApiEnvelope<BreakfastMenuItem>(raw).data;
  },

  async toggleMenuItemAvailability(
    hotelId: string,
    itemId: string,
    isAvailableToday: boolean,
    accessToken: string,
  ): Promise<BreakfastMenuItem> {
    const raw = await httpServer.patch<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/menu/${encodeURIComponent(itemId)}/availability`,
      { isAvailableToday },
      { headers: authHeader(accessToken) },
    );
    return unwrapApiEnvelope<BreakfastMenuItem>(raw).data;
  },

  async deleteMenuItem(
    hotelId: string,
    itemId: string,
    accessToken: string,
  ): Promise<{ deleted: boolean; id: string }> {
    const raw = await httpServer.delete<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/menu/${encodeURIComponent(itemId)}`,
      { headers: authHeader(accessToken) },
    );
    return unwrapApiEnvelope<{ deleted: boolean; id: string }>(raw).data;
  },

  async getSchedule(
    hotelId: string,
    query: BreakfastScheduleQuery,
    accessToken: string,
  ): Promise<BreakfastScheduleResponse> {
    const raw = await httpServer.get<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/schedule`,
      {
        query: {
          serviceDate: query.serviceDate,
          status: query.status,
          servingSlot: query.servingSlot,
          deliveryMode: query.deliveryMode,
          q: query.q,
        },
        headers: authHeader(accessToken),
      },
    );
    return unwrapApiEnvelope<BreakfastScheduleResponse>(raw).data;
  },

  async staffUpsertOrder(
    hotelId: string,
    body: StaffUpsertBreakfastOrderInput,
    accessToken: string,
  ): Promise<BreakfastMutationResult> {
    const raw = await httpServer.put<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/orders`,
      body,
      { headers: authHeader(accessToken) },
    );
    return unwrapApiEnvelope<BreakfastMutationResult>(raw).data;
  },

  async updateOrderStatus(
    hotelId: string,
    orderId: string,
    body: UpdateBreakfastOrderStatusInput,
    accessToken: string,
  ): Promise<BreakfastMutationResult> {
    const raw = await httpServer.patch<unknown>(
      `/hotels/${encodeURIComponent(hotelId)}/breakfast/orders/${encodeURIComponent(orderId)}/status`,
      body,
      { headers: authHeader(accessToken) },
    );
    return unwrapApiEnvelope<BreakfastMutationResult>(raw).data;
  },

  // GuestOS backend proxy methods
  async getGuestMenu(
    sessionToken: string,
    serviceDate?: string,
    locale?: string,
  ): Promise<GuestBreakfastMenuResponse> {
    const raw = await httpServer.get<unknown>("/guest/breakfast/menu", {
      query: { serviceDate },
      headers: {
        ...authHeader(sessionToken),
        ...(locale ? { "x-lang": locale } : {}),
      },
    });
    return unwrapApiEnvelope<GuestBreakfastMenuResponse>(raw).data;
  },

  async guestUpsertOrder(
    sessionToken: string,
    body: GuestUpsertBreakfastOrderInput,
    locale?: string,
  ): Promise<GuestBreakfastOrderSummary> {
    const raw = await httpServer.put<unknown>("/guest/breakfast/orders", body, {
      headers: {
        ...authHeader(sessionToken),
        ...(locale ? { "x-lang": locale } : {}),
      },
    });
    return unwrapApiEnvelope<GuestBreakfastOrderSummary>(raw).data;
  },

  async guestCancelOrder(
    sessionToken: string,
    orderId: string,
    expectedUpdatedAt: string,
    reason?: string,
    locale?: string,
  ): Promise<{ id: string; serviceDate: string; status: string }> {
    const raw = await httpServer.patch<unknown>(
      `/guest/breakfast/orders/${encodeURIComponent(orderId)}/cancel`,
      { expectedUpdatedAt, reason },
      {
        headers: {
          ...authHeader(sessionToken),
          ...(locale ? { "x-lang": locale } : {}),
        },
      },
    );
    return unwrapApiEnvelope<{ id: string; serviceDate: string; status: string }>(raw).data;
  },
};
