import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import {
  mapChannelConnection,
  mapInventoryGrid,
  mapSimulatedBookings,
  type BackendConnection,
  type BackendInventoryGrid,
  type BackendSimulatedBooking,
} from "./channel-manager.mapper";
import type {
  AvailabilityUpdateItem,
  BulkUpdatePayload,
  ChannexChannelCatalog,
  ChannexChannelCreateInput,
  ChannexChannelCreateResult,
  ChannexChannelDetail,
  ChannexChannelPrepareInput,
  ChannexChannelPrepareResult,
  ChannexChannelSession,
  ChannexChannelUpdateInput,
  ChannexDoctorReport,
  ChannexMappingItem,
  ChannexOtaProvidersResponse,
  ChannexPendingModification,
  ChannelConnection,
  CreateConnectionPayload,
  InventoryGridResponse,
  RestrictionUpdateItem,
  SimulateBookingInput,
  SimulateBookingResult,
  OtaBookingPage,
  OtaBookingPageInput,
  SimulatedBookingItem,
  CancelSimulatedBookingInput,
  CancelSimulatedBookingResult,
  ChannexPropertyConfig,
  ConfigureChannexPropertyResult,
  DirectBookingConfigResponse,
  UpdateDirectBookingConfigInput,
  DirectBookingRoomTypeItem,
  UpdateDirectBookingRoomTypeInput,
  DirectBookingOrdersQuery,
  DirectBookingOrdersPage,
  DirectBookingDepositsQuery,
  DirectBookingDepositsPage,
  HotelPayoutAccountInfo,
  UpdateHotelPayoutAccountInput,
  HotelPayoutBatchesQuery,
  HotelPayoutBatchesPage,
  HotelPayoutBatchDetailResponse,
  CreateHotelPayoutBatchInput,
  CancelHotelPayoutBatchInput,
  HotelPayoutBatchItem,
  UploadDirectBookingMediaInput,
  UploadedDirectBookingMedia,
} from "../types/channel-manager.types";

export type ChannelManagerRoleScope = "owner" | "admin";

function basePath(
  hotelId: string,
  scope: ChannelManagerRoleScope = "owner",
): string {
  return `/api/${scope}/hotels/${encodeURIComponent(hotelId)}/channel-manager`;
}

export const channelManagerRepository = {
  async getConnections(
    hotelId: string,
    signal?: AbortSignal,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannelConnection[]> {
    const response = await requestInternalApiEnvelope<BackendConnection[]>(
      `${basePath(hotelId, scope)}/connections`,
      { method: "GET", signal },
    );
    const appOrigin =
      typeof window === "undefined" ? "" : window.location.origin;
    return response.data.map((connection) =>
      mapChannelConnection(connection, appOrigin),
    );
  },

  async createConnection(
    hotelId: string,
    data: CreateConnectionPayload,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannelConnection> {
    const response = await requestInternalApiEnvelope<BackendConnection>(
      `${basePath(hotelId, scope)}/connections`,
      {
        method: "POST",
        body: {
          channelCode: data.channelType,
          title: data.name,
          inboundIcalUrl: data.inboundUrl,
          roomMappings: [],
        },
      },
    );
    const appOrigin =
      typeof window === "undefined" ? "" : window.location.origin;
    return mapChannelConnection(response.data, appOrigin);
  },

  async deleteConnection(
    hotelId: string,
    id: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ success: boolean; id: string }> {
    const response = await requestInternalApiEnvelope<BackendConnection>(
      `${basePath(hotelId, scope)}/connections/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    return { success: true, id: response.data.id };
  },

  async syncNow(
    hotelId: string,
    connectionId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{
    success: boolean;
    connectionId: string;
    syncedAt: string;
    message: string;
  }> {
    const response = await requestInternalApiEnvelope<{
      success: boolean;
      connectionId: string;
      syncedAt: string;
      message?: string;
      eventsCount?: number;
    }>(
      `${basePath(hotelId, scope)}/connections/${encodeURIComponent(connectionId)}/sync`,
      { method: "POST", body: {} },
    );
    return {
      ...response.data,
      message:
        response.data.message ??
        `Đồng bộ thành công ${response.data.eventsCount ?? 0} sự kiện iCal.`,
    };
  },

  async getInventoryGrid(
    hotelId: string,
    dateFrom: string,
    dateTo: string,
    signal?: AbortSignal,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<InventoryGridResponse> {
    const params = new URLSearchParams({ dateFrom, dateTo });
    const response = await requestInternalApiEnvelope<BackendInventoryGrid>(
      `${basePath(hotelId, scope)}/grid?${params.toString()}`,
      { method: "GET", signal },
    );
    return mapInventoryGrid(response.data);
  },

  async updateRestrictions(
    hotelId: string,
    items: RestrictionUpdateItem[],
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ success: boolean; updatedCount: number }> {
    const response = await requestInternalApiEnvelope<{
      success: boolean;
      count: number;
    }>(`${basePath(hotelId, scope)}/restrictions`, {
      method: "PUT",
      body: {
        items: items.map((item) => ({
          roomType: item.roomTypeId,
          date: item.date,
          rate: item.rate,
          minStayArrival: item.minStay,
          stopSell: item.stopSell,
          closedToArrival: item.closedToArrival,
          closedToDeparture: item.closedToDeparture,
        })),
      },
    });
    return {
      success: response.data.success,
      updatedCount: response.data.count,
    };
  },

  async updateAvailability(
    hotelId: string,
    items: AvailabilityUpdateItem[],
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ success: boolean; updatedCount: number }> {
    const response = await requestInternalApiEnvelope<{
      success: boolean;
      count: number;
    }>(`${basePath(hotelId, scope)}/availability`, {
      method: "PUT",
      body: {
        items: items.map((item) => ({
          roomType: item.roomTypeId,
          date: item.date,
          totalRooms: item.totalRooms,
          overrideAvailable: item.available,
        })),
      },
    });
    return {
      success: response.data.success,
      updatedCount: response.data.count,
    };
  },

  async bulkUpdate(
    hotelId: string,
    data: BulkUpdatePayload,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ success: boolean; affectedCells: number; message: string }> {
    const response = await requestInternalApiEnvelope<{
      success: boolean;
      updatedTotalCount: number;
    }>(`${basePath(hotelId, scope)}/bulk-update`, {
      method: "POST",
      body: {
        startDate: data.dateFrom,
        endDate: data.dateTo,
        roomTypes: data.roomTypeIds,
        daysOfWeek: data.daysOfWeek,
        ...(data.adjustment !== undefined
          ? { adjustment: data.adjustment }
          : data.rate !== undefined
            ? { rate: data.rate }
            : {}),
        minStayArrival: data.minStay,
        stopSell: data.stopSell,
      },
    });
    return {
      success: response.data.success,
      affectedCells: response.data.updatedTotalCount,
      message: `Đã lưu ${response.data.updatedTotalCount} ô giá/hạn chế vào DB.`,
    };
  },

  async syncChannexContent(
    hotelId: string,
    options?: { currency?: string },
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{
    channexPropertyId: string;
    roomTypesSynced: unknown[];
    ratePlansSynced: unknown[];
  }> {
    const response = await requestInternalApiEnvelope<{
      channexPropertyId: string;
      roomTypesSynced: unknown[];
      ratePlansSynced: unknown[];
    }>(`${basePath(hotelId, scope)}/channex/sync-content`, {
      method: "POST",
      body: options ?? {},
    });
    return response.data;
  },

  async pushChannexAri(
    hotelId: string,
    payload?: {
      startDate?: string;
      endDate?: string;
      roomType?: string;
      ratePlanCode?: string;
    },
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{
    startDate?: string;
    endDate?: string;
    availabilityPushedCount: number;
    restrictionsPushedCount: number;
    sourceCurrency: "VND";
    targetCurrency: string;
    rateConversionApplied: boolean;
    rateConversionMultiplier: number;
    readbackVerified: {
      availabilityMatch: boolean;
      restrictionsMatch: boolean;
    };
  }> {
    const response = await requestInternalApiEnvelope<{
      startDate?: string;
      endDate?: string;
      availabilityPushedCount: number;
      restrictionsPushedCount: number;
      sourceCurrency: "VND";
      targetCurrency: string;
      rateConversionApplied: boolean;
      rateConversionMultiplier: number;
      readbackVerified: {
        availabilityMatch: boolean;
        restrictionsMatch: boolean;
      };
    }>(`${basePath(hotelId, scope)}/channex/push-ari`, {
      method: "POST",
      body: payload || {},
    });
    return response.data;
  },

  async pollChannexFeed(
    hotelId: string,
    limit?: number,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{
    totalProcessed: number;
    newBookingsCount: number;
    cancelledBookingsCount: number;
    skippedCount: number;
  }> {
    const response = await requestInternalApiEnvelope<{
      totalProcessed: number;
      newBookingsCount: number;
      cancelledBookingsCount: number;
      skippedCount: number;
    }>(`${basePath(hotelId, scope)}/channex/poll-feed`, {
      method: "POST",
      body: { limit: limit || 10 },
    });
    return response.data;
  },

  async getPendingChannexModifications(
    hotelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexPendingModification[]> {
    const response = await requestInternalApiEnvelope<
      ChannexPendingModification[]
    >(`${basePath(hotelId, scope)}/channex/pending-modifications`, {
      method: "GET",
    });
    return response.data;
  },

  async resolveChannexModification(
    hotelId: string,
    logId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ success: boolean }> {
    const response = await requestInternalApiEnvelope<{ success: boolean }>(
      `${basePath(hotelId, scope)}/channex/pending-modifications/${encodeURIComponent(logId)}/resolve`,
      { method: "POST" },
    );
    return response.data;
  },

  async runChannexDoctor(
    hotelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexDoctorReport> {
    const response = await requestInternalApiEnvelope<ChannexDoctorReport>(
      `${basePath(hotelId, scope)}/channex/doctor`,
      { method: "GET" },
    );
    return response.data;
  },

  async getChannexMappings(
    hotelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexMappingItem[]> {
    const response = await requestInternalApiEnvelope<ChannexMappingItem[]>(
      `${basePath(hotelId, scope)}/channex/mappings`,
      { method: "GET" },
    );
    return response.data;
  },

  async createChannexChannelSession(
    hotelId: string,
    input: { channelId?: string } = {},
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexChannelSession> {
    const response = await requestInternalApiEnvelope<ChannexChannelSession>(
      `${basePath(hotelId, scope)}/channex/channel-session`,
      { method: "POST", body: input },
    );
    return response.data;
  },

  async getChannexOtaProviders(
    hotelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexOtaProvidersResponse> {
    const response = await requestInternalApiEnvelope<ChannexOtaProvidersResponse>(
      `${basePath(hotelId, scope)}/channex/providers`,
      { method: "GET" },
    );
    return response.data;
  },

  async getChannexChannelCatalog(
    hotelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexChannelCatalog> {
    const response = await requestInternalApiEnvelope<ChannexChannelCatalog>(
      `${basePath(hotelId, scope)}/channex/channels`,
      { method: "GET" },
    );
    return response.data;
  },

  async prepareChannexChannel(
    hotelId: string,
    payload: ChannexChannelPrepareInput,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexChannelPrepareResult> {
    const response =
      await requestInternalApiEnvelope<ChannexChannelPrepareResult>(
        `${basePath(hotelId, scope)}/channex/channels`,
        { method: "PUT", body: payload },
      );
    return response.data;
  },

  async createChannexChannel(
    hotelId: string,
    payload: ChannexChannelCreateInput,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexChannelCreateResult> {
    const response =
      await requestInternalApiEnvelope<ChannexChannelCreateResult>(
        `${basePath(hotelId, scope)}/channex/channels`,
        { method: "POST", body: payload },
      );
    return response.data;
  },

  async activateChannexChannel(
    hotelId: string,
    channelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ channelId: string; isActive: boolean }> {
    const response = await requestInternalApiEnvelope<{
      channelId: string;
      isActive: boolean;
    }>(
      `${basePath(hotelId, scope)}/channex/channels/${encodeURIComponent(channelId)}/activate`,
      { method: "POST", body: {} },
    );
    return response.data;
  },

  async deactivateChannexChannel(
    hotelId: string,
    channelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ channelId: string; isActive: boolean }> {
    const response = await requestInternalApiEnvelope<{
      channelId: string;
      isActive: boolean;
    }>(
      `${basePath(hotelId, scope)}/channex/channels/${encodeURIComponent(channelId)}/deactivate`,
      { method: "POST", body: {} },
    );
    return response.data;
  },

  async getChannexChannel(
    hotelId: string,
    channelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexChannelDetail> {
    const response = await requestInternalApiEnvelope<ChannexChannelDetail>(
      `${basePath(hotelId, scope)}/channex/channels/${encodeURIComponent(channelId)}`,
      { method: "GET" },
    );
    return response.data;
  },

  async updateChannexChannel(
    hotelId: string,
    channelId: string,
    payload: ChannexChannelUpdateInput,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ channelId: string; success: boolean }> {
    const response = await requestInternalApiEnvelope<{
      channelId: string;
      success: boolean;
    }>(
      `${basePath(hotelId, scope)}/channex/channels/${encodeURIComponent(channelId)}`,
      { method: "PUT", body: payload },
    );
    return response.data;
  },

  async syncChannexChannel(
    hotelId: string,
    channelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ channelId: string; synced: boolean }> {
    const response = await requestInternalApiEnvelope<{
      channelId: string;
      synced: boolean;
    }>(
      `${basePath(hotelId, scope)}/channex/channels/${encodeURIComponent(channelId)}/sync`,
      { method: "POST", body: {} },
    );
    return response.data;
  },

  async deleteChannexChannel(
    hotelId: string,
    channelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ channelId: string; deleted: boolean }> {
    const response = await requestInternalApiEnvelope<{
      channelId: string;
      deleted: boolean;
    }>(
      `${basePath(hotelId, scope)}/channex/channels/${encodeURIComponent(channelId)}`,
      { method: "DELETE" },
    );
    return response.data;
  },

  async simulateBooking(
    hotelId: string,
    payload: SimulateBookingInput,
    scope: ChannelManagerRoleScope = "admin",
  ): Promise<SimulateBookingResult> {
    const response = await requestInternalApiEnvelope<SimulateBookingResult>(
      `${basePath(hotelId, scope)}/channex/simulate-booking`,
      { method: "POST", body: payload },
    );
    return response.data;
  },

  async getChannexConfig(
    hotelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ChannexPropertyConfig> {
    const response = await requestInternalApiEnvelope<ChannexPropertyConfig>(
      `${basePath(hotelId, scope)}/channex/config`,
      { method: "GET" },
    );
    return response.data;
  },

  async configureChannexProperty(
    hotelId: string,
    channexPropertyId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<ConfigureChannexPropertyResult> {
    const response =
      await requestInternalApiEnvelope<ConfigureChannexPropertyResult>(
        `${basePath(hotelId, scope)}/channex/config`,
        {
          method: "POST",
          body: { channexPropertyId },
        },
      );
    return response.data;
  },

  async cancelSimulatedBooking(
    hotelId: string,
    payload: CancelSimulatedBookingInput,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<CancelSimulatedBookingResult> {
    const response =
      await requestInternalApiEnvelope<CancelSimulatedBookingResult>(
        `${basePath(hotelId, scope)}/channex/simulate-booking/cancel`,
        {
          method: "POST",
          body: payload,
        },
      );
    return response.data;
  },

  async listOtaBookings(
    hotelId: string,
    input: OtaBookingPageInput,
    scope: ChannelManagerRoleScope,
    signal?: AbortSignal,
  ): Promise<OtaBookingPage> {
    const query = new URLSearchParams({ page: String(input.page), limit: String(input.limit) });
    if (input.q) query.set("q", input.q);
    if (input.channel) query.set("channel", input.channel);
    if (input.status) query.set("status", input.status);
    if (input.paymentCollect) query.set("paymentCollect", input.paymentCollect);
    const { data } = await requestInternalApiEnvelope<Omit<OtaBookingPage, "items"> & {
      items: BackendSimulatedBooking[];
    }>(
      basePath(hotelId, scope) + "/channex/ota-bookings?" + query.toString(),
      { method: "GET", signal },
    );
    return { ...data, items: mapSimulatedBookings(data.items) };
  },

  async getSimulatedBookings(
    hotelId: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<SimulatedBookingItem[]> {
    const response = await requestInternalApiEnvelope<
      BackendSimulatedBooking[]
    >(`${basePath(hotelId, scope)}/channex/simulated-bookings`, {
      method: "GET",
    });
    return mapSimulatedBookings(response.data);
  },

  async getDirectBookingConfig(
    hotelId: string,
    scope: ChannelManagerRoleScope = "owner",
    signal?: AbortSignal,
  ): Promise<DirectBookingConfigResponse> {
    const response =
      await requestInternalApiEnvelope<DirectBookingConfigResponse>(
        `${basePath(hotelId, scope)}/direct-booking/config`,
        { method: "GET", signal },
      );
    return response.data;
  },

  async updateDirectBookingConfig(
    hotelId: string,
    payload: UpdateDirectBookingConfigInput,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<DirectBookingConfigResponse> {
    const response =
      await requestInternalApiEnvelope<DirectBookingConfigResponse>(
        `${basePath(hotelId, scope)}/direct-booking/config`,
        { method: "PUT", body: payload },
      );
    return response.data;
  },

  async getDirectBookingRoomTypes(
    hotelId: string,
    scope: ChannelManagerRoleScope = "owner",
    signal?: AbortSignal,
  ): Promise<DirectBookingRoomTypeItem[]> {
    const response = await requestInternalApiEnvelope<
      DirectBookingRoomTypeItem[] | { items: DirectBookingRoomTypeItem[] }
    >(`${basePath(hotelId, scope)}/direct-booking/room-types`, {
      method: "GET",
      signal,
    });
    return Array.isArray(response.data)
      ? response.data
      : (response.data?.items ?? []);
  },

  async updateDirectBookingRoomType(
    hotelId: string,
    roomTypeId: string,
    payload: UpdateDirectBookingRoomTypeInput,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<DirectBookingRoomTypeItem> {
    const response =
      await requestInternalApiEnvelope<DirectBookingRoomTypeItem>(
        `${basePath(hotelId, scope)}/direct-booking/room-types/${encodeURIComponent(roomTypeId)}`,
        { method: "PATCH", body: payload },
      );
    return response.data;
  },

  async getDirectBookingOrders(
    hotelId: string,
    input: DirectBookingOrdersQuery = {},
    scope: ChannelManagerRoleScope = "owner",
    signal?: AbortSignal,
  ): Promise<DirectBookingOrdersPage> {
    const query = new URLSearchParams();
    if (input.page) query.set("page", String(input.page));
    if (input.limit) query.set("limit", String(input.limit));
    if (input.q) query.set("q", input.q);
    if (input.status) query.set("status", input.status);
    const qs = query.toString();
    const response = await requestInternalApiEnvelope<DirectBookingOrdersPage>(
      `${basePath(hotelId, scope)}/direct-booking/bookings${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async getDirectBookingDeposits(
    hotelId: string,
    input: DirectBookingDepositsQuery = {},
    scope: ChannelManagerRoleScope = "owner",
    signal?: AbortSignal,
  ): Promise<DirectBookingDepositsPage> {
    const query = new URLSearchParams();
    if (input.page) query.set("page", String(input.page));
    if (input.limit) query.set("limit", String(input.limit));
    if (input.status) query.set("status", input.status);
    if (input.month) query.set("month", input.month);
    if (input.q) query.set("q", input.q);
    const qs = query.toString();
    const response = await requestInternalApiEnvelope<DirectBookingDepositsPage>(
      `${basePath(hotelId, scope)}/direct-booking/deposits${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async updateHotelPayoutAccount(
    hotelId: string,
    input: UpdateHotelPayoutAccountInput,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ payoutAccount: HotelPayoutAccountInfo }> {
    const response = await requestInternalApiEnvelope<{ payoutAccount: HotelPayoutAccountInfo }>(
      `${basePath(hotelId, scope)}/direct-booking/payout-account`,
      { method: "PUT", body: input },
    );
    return response.data;
  },

  async listHotelPayoutBatches(
    hotelId: string,
    input: HotelPayoutBatchesQuery = {},
    scope: ChannelManagerRoleScope = "owner",
    signal?: AbortSignal,
  ): Promise<HotelPayoutBatchesPage> {
    const query = new URLSearchParams();
    if (input.page) query.set("page", String(input.page));
    if (input.limit) query.set("limit", String(input.limit));
    if (input.status) query.set("status", input.status);
    if (input.month) query.set("month", input.month);
    const qs = query.toString();
    const response = await requestInternalApiEnvelope<HotelPayoutBatchesPage>(
      `${basePath(hotelId, scope)}/direct-booking/payout-batches${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async getHotelPayoutBatchDetail(
    hotelId: string,
    batchId: string,
    scope: ChannelManagerRoleScope = "owner",
    signal?: AbortSignal,
  ): Promise<HotelPayoutBatchDetailResponse> {
    const response = await requestInternalApiEnvelope<HotelPayoutBatchDetailResponse>(
      `${basePath(hotelId, scope)}/direct-booking/payout-batches/${encodeURIComponent(batchId)}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async createHotelPayoutBatch(
    hotelId: string,
    input: CreateHotelPayoutBatchInput = {},
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ batch: HotelPayoutBatchItem }> {
    const response = await requestInternalApiEnvelope<{ batch: HotelPayoutBatchItem }>(
      `${basePath(hotelId, scope)}/direct-booking/payout-batches`,
      { method: "POST", body: input },
    );
    return response.data;
  },

  async cancelHotelPayoutBatch(
    hotelId: string,
    input: CancelHotelPayoutBatchInput,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ cancelled: boolean; batchId: string; batchCode: string }> {
    const response = await requestInternalApiEnvelope<{
      cancelled: boolean;
      batchId: string;
      batchCode: string;
    }>(
      `${basePath(hotelId, scope)}/direct-booking/payout-batches/${encodeURIComponent(input.batchId)}/cancel`,
      { method: "POST", body: { reason: input.reason } },
    );
    return response.data;
  },

  async uploadDirectBookingMedia(
    hotelId: string,
    input: UploadDirectBookingMediaInput,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<UploadedDirectBookingMedia> {
    const formData = new FormData();
    formData.append("scope", input.scope);
    if (input.roomTypeId) {
      formData.append("roomTypeId", input.roomTypeId);
    }
    formData.append("file", input.file);

    const response = await requestInternalApiEnvelope<UploadedDirectBookingMedia>(
      `${basePath(hotelId, scope)}/direct-booking/media`,
      { method: "POST", body: formData },
    );
    return response.data;
  },

  async deleteDirectBookingMedia(
    hotelId: string,
    url: string,
    scope: ChannelManagerRoleScope = "owner",
  ): Promise<{ deleted: boolean; key: string }> {
    const response = await requestInternalApiEnvelope<{ deleted: boolean; key: string }>(
      `${basePath(hotelId, scope)}/direct-booking/media`,
      { method: "DELETE", body: { url } },
    );
    return response.data;
  },
};
