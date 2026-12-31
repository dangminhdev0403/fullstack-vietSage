import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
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

function toSearchParams(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      qs.set(key, value);
    }
  }
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : "";
}

export const breakfastRepository = {
  async getConfig(hotelId: string, signal?: AbortSignal): Promise<BreakfastConfig> {
    const payload = await requestInternalApiEnvelope<BreakfastConfig>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/config`,
      { method: "GET", signal },
    );
    return payload.data;
  },

  async updateConfig(hotelId: string, body: UpdateBreakfastConfigInput): Promise<BreakfastConfig> {
    const payload = await requestInternalApiEnvelope<BreakfastConfig, UpdateBreakfastConfigInput>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/config`,
      { method: "PUT", body },
    );
    return payload.data;
  },

  async listMenu(
    hotelId: string,
    query: { categoryType?: string; status?: string; q?: string } = {},
    signal?: AbortSignal,
  ): Promise<BreakfastMenuListResponse> {
    const qs = toSearchParams(query);
    const payload = await requestInternalApiEnvelope<BreakfastMenuListResponse>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/menu${qs}`,
      { method: "GET", signal },
    );
    return payload.data;
  },

  async createMenuItem(
    hotelId: string,
    body: CreateBreakfastMenuItemInput,
  ): Promise<BreakfastMenuItem> {
    const payload = await requestInternalApiEnvelope<
      BreakfastMenuItem,
      CreateBreakfastMenuItemInput
    >(`/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/menu`, {
      method: "POST",
      body,
    });
    return payload.data;
  },

  async uploadMenuMedia(hotelId: string, file: File): Promise<{ url: string; filename: string }> {
    const formData = new FormData();
    formData.append("file", file);
    const response = await fetch(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/media`,
      {
        method: "POST",
        body: formData,
      },
    );
    const json = (await response.json().catch(() => null)) as {
      data?: { url: string; filename: string };
      message?: string;
    } | null;
    if (!response.ok || !json?.data?.url) {
      throw new Error(json?.message || "Không thể tải ảnh lên máy chủ.");
    }
    return json.data;
  },

  async previewGoogleSheet(
    hotelId: string,
    body: { spreadsheetUrl?: string; mode?: BreakfastGoogleSheetMode },
  ): Promise<BreakfastGoogleSheetPreviewResponse> {
    const payload = await requestInternalApiEnvelope<
      BreakfastGoogleSheetPreviewResponse,
      { spreadsheetUrl?: string; mode?: BreakfastGoogleSheetMode }
    >(`/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/google-sheets/preview`, {
      method: "POST",
      body,
    });
    return payload.data;
  },

  async commitGoogleSheet(
    hotelId: string,
    body: { spreadsheetUrl?: string; expectedHash: string; mode?: BreakfastGoogleSheetMode },
  ): Promise<BreakfastGoogleSheetCommitResponse> {
    const payload = await requestInternalApiEnvelope<
      BreakfastGoogleSheetCommitResponse,
      { spreadsheetUrl?: string; expectedHash: string; mode?: BreakfastGoogleSheetMode }
    >(`/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/google-sheets/commit`, {
      method: "POST",
      body,
    });
    return payload.data;
  },

  async updateMenuItem(
    hotelId: string,
    itemId: string,
    body: UpdateBreakfastMenuItemInput,
  ): Promise<BreakfastMenuItem> {
    const payload = await requestInternalApiEnvelope<
      BreakfastMenuItem,
      UpdateBreakfastMenuItemInput
    >(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/menu/${encodeURIComponent(itemId)}`,
      { method: "PATCH", body },
    );
    return payload.data;
  },

  async toggleMenuItemAvailability(
    hotelId: string,
    itemId: string,
    isAvailableToday: boolean,
  ): Promise<BreakfastMenuItem> {
    const payload = await requestInternalApiEnvelope<
      BreakfastMenuItem,
      { isAvailableToday: boolean }
    >(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/menu/${encodeURIComponent(itemId)}/availability`,
      { method: "PATCH", body: { isAvailableToday } },
    );
    return payload.data;
  },

  async deleteMenuItem(hotelId: string, itemId: string): Promise<{ deleted: boolean; id: string }> {
    const payload = await requestInternalApiEnvelope<{ deleted: boolean; id: string }>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/menu/${encodeURIComponent(itemId)}`,
      { method: "DELETE" },
    );
    return payload.data;
  },

  async getSchedule(
    hotelId: string,
    query: BreakfastScheduleQuery = {},
    signal?: AbortSignal,
  ): Promise<BreakfastScheduleResponse> {
    const qs = toSearchParams({
      serviceDate: query.serviceDate,
      status: query.status,
      servingSlot: query.servingSlot,
      deliveryMode: query.deliveryMode,
      q: query.q,
    });
    const payload = await requestInternalApiEnvelope<BreakfastScheduleResponse>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/schedule${qs}`,
      { method: "GET", signal },
    );
    return payload.data;
  },

  async staffUpsertOrder(
    hotelId: string,
    body: StaffUpsertBreakfastOrderInput,
  ): Promise<BreakfastMutationResult> {
    const payload = await requestInternalApiEnvelope<
      BreakfastMutationResult,
      StaffUpsertBreakfastOrderInput
    >(`/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/orders`, {
      method: "PUT",
      body,
    });
    return payload.data;
  },

  async updateOrderStatus(
    hotelId: string,
    orderId: string,
    body: UpdateBreakfastOrderStatusInput,
  ): Promise<BreakfastMutationResult> {
    const payload = await requestInternalApiEnvelope<
      BreakfastMutationResult,
      UpdateBreakfastOrderStatusInput
    >(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/breakfast/orders/${encodeURIComponent(orderId)}/status`,
      { method: "PATCH", body },
    );
    return payload.data;
  },

  // GuestOS BFF calls
  async getGuestMenu(
    sessionToken: string,
    serviceDate?: string,
    locale?: string,
    signal?: AbortSignal,
  ): Promise<GuestBreakfastMenuResponse> {
    const qs = toSearchParams({ serviceDate });
    const payload = await requestInternalApiEnvelope<GuestBreakfastMenuResponse>(
      `/api/guest/breakfast/menu${qs}`,
      {
        method: "GET",
        signal,
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          ...(locale ? { "x-lang": locale } : {}),
        },
      },
    );
    return payload.data;
  },

  async guestUpsertOrder(
    sessionToken: string,
    body: GuestUpsertBreakfastOrderInput,
    locale?: string,
  ): Promise<GuestBreakfastOrderSummary> {
    const payload = await requestInternalApiEnvelope<
      GuestBreakfastOrderSummary,
      GuestUpsertBreakfastOrderInput
    >("/api/guest/breakfast/orders", {
      method: "PUT",
      body,
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        ...(locale ? { "x-lang": locale } : {}),
      },
    });
    return payload.data;
  },

  async guestCancelOrder(
    sessionToken: string,
    orderId: string,
    expectedUpdatedAt: string,
    reason?: string,
    locale?: string,
  ): Promise<{ id: string; serviceDate: string; status: string }> {
    const payload = await requestInternalApiEnvelope<
      { id: string; serviceDate: string; status: string },
      { expectedUpdatedAt: string; reason?: string }
    >(`/api/guest/breakfast/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "PATCH",
      body: { expectedUpdatedAt, reason },
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        ...(locale ? { "x-lang": locale } : {}),
      },
    });
    return payload.data;
  },
};
