import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";

import { channelManagerRepository } from "./channel-manager.repository";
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
  ChannexOtaProvidersResponse,
  ChannexDoctorReport,
  ChannexMappingItem,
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

export type ChannelManagerScope = {
  hotelId: string;
  roleScope?: "owner" | "admin";
};

export const channelManagerResource = createResource<ChannelManagerScope>()({
  namespace: ["vietsage"],
  name: "channel-manager",
  scopeKey: ({ hotelId, roleScope = "owner" }) => [
    "hotel",
    hotelId,
    "channel-manager",
    roleScope,
  ],
  queries: {
    connections: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
        signal,
      }: ResourceQueryContext<ChannelManagerScope, void>): Promise<
        ChannelConnection[]
      > =>
        channelManagerRepository.getConnections(
          scope.hotelId,
          signal,
          scope.roleScope,
        ),
    }),
    inventoryGrid: defineQuery({
      inputKey: (input: { dateFrom: string; dateTo: string }) => [
        input.dateFrom,
        input.dateTo,
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        ChannelManagerScope,
        { dateFrom: string; dateTo: string }
      >): Promise<InventoryGridResponse> =>
        channelManagerRepository.getInventoryGrid(
          scope.hotelId,
          input.dateFrom,
          input.dateTo,
          signal,
          scope.roleScope,
        ),
    }),
    channexMappings: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
      }: ResourceQueryContext<ChannelManagerScope, void>): Promise<
        ChannexMappingItem[]
      > =>
        channelManagerRepository.getChannexMappings(
          scope.hotelId,
          scope.roleScope,
        ),
    }),
    pendingChannexModifications: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
      }: ResourceQueryContext<ChannelManagerScope, void>): Promise<
        ChannexPendingModification[]
      > =>
        channelManagerRepository.getPendingChannexModifications(
          scope.hotelId,
          scope.roleScope,
        ),
    }),
    directBookingConfig: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
        signal,
      }: ResourceQueryContext<ChannelManagerScope, void>): Promise<
        DirectBookingConfigResponse
      > =>
        channelManagerRepository.getDirectBookingConfig(
          scope.hotelId,
          scope.roleScope,
          signal,
        ),
    }),
    directBookingRoomTypes: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
        signal,
      }: ResourceQueryContext<ChannelManagerScope, void>): Promise<
        DirectBookingRoomTypeItem[]
      > =>
        channelManagerRepository.getDirectBookingRoomTypes(
          scope.hotelId,
          scope.roleScope,
          signal,
        ),
    }),
    directBookingBookings: defineQuery({
      inputKey: (input: DirectBookingOrdersQuery) => [
        input.page ?? 1,
        input.limit ?? 10,
        input.q ?? "",
        input.status ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        ChannelManagerScope,
        DirectBookingOrdersQuery
      >): Promise<DirectBookingOrdersPage> =>
        channelManagerRepository.getDirectBookingOrders(
          scope.hotelId,
          input,
          scope.roleScope,
          signal,
        ),
    }),
    directBookingDeposits: defineQuery({
      inputKey: (input: DirectBookingDepositsQuery) => [
        input.page ?? 1,
        input.limit ?? 10,
        input.status ?? "ALL",
        input.month ?? "",
        input.q ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        ChannelManagerScope,
        DirectBookingDepositsQuery
      >): Promise<DirectBookingDepositsPage> =>
        channelManagerRepository.getDirectBookingDeposits(
          scope.hotelId,
          input,
          scope.roleScope,
          signal,
        ),
    }),
    hotelPayoutBatches: defineQuery({
      inputKey: (input: HotelPayoutBatchesQuery) => [
        input.page ?? 1,
        input.limit ?? 20,
        input.status ?? "ALL",
        input.month ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        ChannelManagerScope,
        HotelPayoutBatchesQuery
      >): Promise<HotelPayoutBatchesPage> =>
        channelManagerRepository.listHotelPayoutBatches(
          scope.hotelId,
          input,
          scope.roleScope,
          signal,
        ),
    }),
    hotelPayoutBatchDetail: defineQuery({
      inputKey: (input: { batchId: string }) => [input.batchId],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        ChannelManagerScope,
        { batchId: string }
      >): Promise<HotelPayoutBatchDetailResponse> =>
        channelManagerRepository.getHotelPayoutBatchDetail(
          scope.hotelId,
          input.batchId,
          scope.roleScope,
          signal,
        ),
    }),
    channexOtaProviders: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
      }: ResourceQueryContext<
        ChannelManagerScope,
        void
      >): Promise<ChannexOtaProvidersResponse> =>
        channelManagerRepository.getChannexOtaProviders(
          scope.hotelId,
          scope.roleScope,
        ),
    }),
    channexChannelCatalog: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
      }: ResourceQueryContext<
        ChannelManagerScope,
        void
      >): Promise<ChannexChannelCatalog> =>
        channelManagerRepository.getChannexChannelCatalog(
          scope.hotelId,
          scope.roleScope,
        ),
    }),
    channexConfig: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
      }: ResourceQueryContext<
        ChannelManagerScope,
        void
      >): Promise<ChannexPropertyConfig> =>
        channelManagerRepository.getChannexConfig(
          scope.hotelId,
          scope.roleScope ?? "admin",
        ),
    }),
    otaBookings: defineQuery({
      inputKey: (input: OtaBookingPageInput) => [
        input.page,
        input.limit,
        input.q,
        input.channel,
        input.status,
        input.paymentCollect,
      ],
      queryFn: ({ scope, input, signal }: ResourceQueryContext<ChannelManagerScope, OtaBookingPageInput>): Promise<OtaBookingPage> =>
        channelManagerRepository.listOtaBookings(scope.hotelId, input, scope.roleScope ?? "admin", signal),
    }),
    simulatedBookings: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
      }: ResourceQueryContext<ChannelManagerScope, void>): Promise<
        SimulatedBookingItem[]
      > =>
        channelManagerRepository.getSimulatedBookings(
          scope.hotelId,
          scope.roleScope ?? "admin",
        ),
    }),
    channexChannelDetail: defineQuery({
      inputKey: (channelId: string) => [channelId],
      queryFn: ({
        scope,
        input: channelId,
      }: ResourceQueryContext<
        ChannelManagerScope,
        string
      >): Promise<ChannexChannelDetail> =>
        channelManagerRepository.getChannexChannel(
          scope.hotelId,
          channelId,
          scope.roleScope,
        ),
    }),
  },
  mutations: {
    createConnection: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        CreateConnectionPayload
      >) =>
        channelManagerRepository.createConnection(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "connections" }],
    }),
    deleteConnection: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<ChannelManagerScope, { id: string }>) =>
        channelManagerRepository.deleteConnection(
          scope.hotelId,
          variables.id,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "connections" }],
    }),
    syncNow: defineMutation({
      mutationFn: ({
        variables,
        scope,
      }: ResourceMutationContext<
        ChannelManagerScope,
        { connectionId: string }
      >) =>
        channelManagerRepository.syncNow(
          scope.hotelId,
          variables.connectionId,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "connections" }],
    }),
    updateRestrictions: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        { items: RestrictionUpdateItem[] }
      >) =>
        channelManagerRepository.updateRestrictions(
          scope.hotelId,
          variables.items,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "inventoryGrid" }],
    }),
    updateAvailability: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        { items: AvailabilityUpdateItem[] }
      >) =>
        channelManagerRepository.updateAvailability(
          scope.hotelId,
          variables.items,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "inventoryGrid" }],
    }),
    bulkUpdate: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<ChannelManagerScope, BulkUpdatePayload>) =>
        channelManagerRepository.bulkUpdate(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "inventoryGrid" }],
    }),
    syncChannexContent: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        { currency?: string } | void
      >) =>
        channelManagerRepository.syncChannexContent(
          scope.hotelId,
          variables || undefined,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "channexMappings" },
        { type: "query", operation: "channexConfig" },
      ],
    }),
    pushChannexAri: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        {
          startDate?: string;
          endDate?: string;
          roomType?: string;
          ratePlanCode?: string;
        }
      >) =>
        channelManagerRepository.pushChannexAri(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
    }),
    pollChannexFeed: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<ChannelManagerScope, { limit?: number }>) =>
        channelManagerRepository.pollChannexFeed(
          scope.hotelId,
          variables.limit,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "channexMappings" },
        { type: "query", operation: "pendingChannexModifications" },
      ],
    }),
    resolveChannexModification: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<ChannelManagerScope, { logId: string }>) =>
        channelManagerRepository.resolveChannexModification(
          scope.hotelId,
          variables.logId,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "pendingChannexModifications" },
      ],
    }),
    runChannexDoctor: defineMutation({
      mutationFn: ({
        scope,
      }: ResourceMutationContext<
        ChannelManagerScope,
        void
      >): Promise<ChannexDoctorReport> =>
        channelManagerRepository.runChannexDoctor(
          scope.hotelId,
          scope.roleScope,
        ),
    }),
    createChannexChannelSession: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        { channelId?: string }
      >): Promise<ChannexChannelSession> =>
        channelManagerRepository.createChannexChannelSession(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
    }),
    prepareChannexChannel: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        ChannexChannelPrepareInput
      >): Promise<ChannexChannelPrepareResult> =>
        channelManagerRepository.prepareChannexChannel(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
    }),
    createChannexChannel: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        ChannexChannelCreateInput
      >): Promise<ChannexChannelCreateResult> =>
        channelManagerRepository.createChannexChannel(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "channexChannelCatalog" }],
    }),
    activateChannexChannel: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<ChannelManagerScope, { channelId: string }>) =>
        channelManagerRepository.activateChannexChannel(
          scope.hotelId,
          variables.channelId,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "channexChannelCatalog" },
        { type: "query", operation: "channexChannelDetail" },
      ],
    }),
    deactivateChannexChannel: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<ChannelManagerScope, { channelId: string }>) =>
        channelManagerRepository.deactivateChannexChannel(
          scope.hotelId,
          variables.channelId,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "channexChannelCatalog" },
        { type: "query", operation: "channexChannelDetail" },
      ],
    }),
    updateChannexChannel: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        { channelId: string; payload: ChannexChannelUpdateInput }
      >) =>
        channelManagerRepository.updateChannexChannel(
          scope.hotelId,
          variables.channelId,
          variables.payload,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "channexChannelCatalog" },
        { type: "query", operation: "channexChannelDetail" },
        { type: "query", operation: "channexMappings" },
      ],
    }),
    syncChannexChannel: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<ChannelManagerScope, { channelId: string }>) =>
        channelManagerRepository.syncChannexChannel(
          scope.hotelId,
          variables.channelId,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "inventoryGrid" }],
    }),
    deleteChannexChannel: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<ChannelManagerScope, { channelId: string }>) =>
        channelManagerRepository.deleteChannexChannel(
          scope.hotelId,
          variables.channelId,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "channexChannelCatalog" },
        { type: "query", operation: "channexMappings" },
      ],
    }),
    simulateBooking: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        SimulateBookingInput
      >): Promise<SimulateBookingResult> =>
        channelManagerRepository.simulateBooking(
          scope.hotelId,
          variables,
          scope.roleScope ?? "admin",
        ),
      invalidates: [
        { type: "query", operation: "channexMappings" },
        { type: "query", operation: "simulatedBookings" },
        { type: "query", operation: "otaBookings" },
        { type: "query", operation: "inventoryGrid" },
      ],
    }),
    cancelSimulatedBooking: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        CancelSimulatedBookingInput
      >): Promise<CancelSimulatedBookingResult> =>
        channelManagerRepository.cancelSimulatedBooking(
          scope.hotelId,
          variables,
          scope.roleScope ?? "admin",
        ),
      invalidates: [
        { type: "query", operation: "channexMappings" },
        { type: "query", operation: "simulatedBookings" },
        { type: "query", operation: "otaBookings" },
        { type: "query", operation: "inventoryGrid" },
      ],
    }),
    configureChannexProperty: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        { channexPropertyId: string }
      >): Promise<ConfigureChannexPropertyResult> =>
        channelManagerRepository.configureChannexProperty(
          scope.hotelId,
          variables.channexPropertyId,
          scope.roleScope ?? "admin",
        ),
      invalidates: [
        { type: "query", operation: "channexConfig" },
        { type: "query", operation: "channexMappings" },
      ],
    }),
    updateDirectBookingConfig: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        UpdateDirectBookingConfigInput
      >): Promise<DirectBookingConfigResponse> =>
        channelManagerRepository.updateDirectBookingConfig(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "directBookingConfig" }],
    }),
    updateDirectBookingRoomType: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        { roomTypeId: string; payload: UpdateDirectBookingRoomTypeInput }
      >): Promise<DirectBookingRoomTypeItem> =>
        channelManagerRepository.updateDirectBookingRoomType(
          scope.hotelId,
          variables.roomTypeId,
          variables.payload,
          scope.roleScope,
        ),
      invalidates: [{ type: "query", operation: "directBookingRoomTypes" }],
    }),
    uploadDirectBookingMedia: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        UploadDirectBookingMediaInput
      >): Promise<UploadedDirectBookingMedia> =>
        channelManagerRepository.uploadDirectBookingMedia(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
    }),
    deleteDirectBookingMedia: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<ChannelManagerScope, { url: string }>): Promise<{
        deleted: boolean;
        key: string;
      }> =>
        channelManagerRepository.deleteDirectBookingMedia(
          scope.hotelId,
          variables.url,
          scope.roleScope,
        ),
    }),
    updateHotelPayoutAccount: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        UpdateHotelPayoutAccountInput
      >): Promise<{ payoutAccount: HotelPayoutAccountInfo }> =>
        channelManagerRepository.updateHotelPayoutAccount(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "directBookingConfig" },
        { type: "query", operation: "directBookingDeposits" },
        { type: "query", operation: "hotelPayoutBatches" },
      ],
    }),
    createHotelPayoutBatch: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        CreateHotelPayoutBatchInput
      >): Promise<{ batch: HotelPayoutBatchItem }> =>
        channelManagerRepository.createHotelPayoutBatch(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "directBookingConfig" },
        { type: "query", operation: "directBookingDeposits" },
        { type: "query", operation: "hotelPayoutBatches" },
      ],
    }),
    cancelHotelPayoutBatch: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        ChannelManagerScope,
        CancelHotelPayoutBatchInput
      >): Promise<{ cancelled: boolean; batchId: string; batchCode: string }> =>
        channelManagerRepository.cancelHotelPayoutBatch(
          scope.hotelId,
          variables,
          scope.roleScope,
        ),
      invalidates: [
        { type: "query", operation: "directBookingDeposits" },
        { type: "query", operation: "hotelPayoutBatches" },
        { type: "query", operation: "hotelPayoutBatchDetail" },
      ],
    }),
  },
});
