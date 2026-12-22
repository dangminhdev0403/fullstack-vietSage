"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { channelManagerResource } from "../api/channel-manager.resource";
import type {
  AvailabilityUpdateItem,
  BulkUpdatePayload,
  ChannexChannelUpdateInput,
  DirectBookingDepositsQuery,
  HotelPayoutBatchesQuery,
  DirectBookingOrdersQuery,
  RestrictionUpdateItem,
  UpdateDirectBookingConfigInput,
  UpdateDirectBookingRoomTypeInput,
  UploadDirectBookingMediaInput,
} from "../types/channel-manager.types";
import { ownerRoomTypesResource } from "@/features/hotel-ops/resources/owner-room-types-resource";

export interface UseInventoryGridOptions {
  hotelId: string | null | undefined;
  dateFrom: string;
  dateTo: string;
  enabled?: boolean;
  roleScope?: "owner" | "admin";
}

export function useInventoryGrid(options: UseInventoryGridOptions) {
  const {
    hotelId,
    dateFrom,
    dateTo,
    enabled = true,
    roleScope = "owner",
  } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId: hotelId ?? "", roleScope }),
    [hotelId, roleScope],
  );

  const queryOptions = useMemo(
    () => boundResource.queries.inventoryGrid.options({ dateFrom, dateTo }),
    [boundResource, dateFrom, dateTo],
  );

  const query = useQuery({
    ...queryOptions,
    enabled: Boolean(enabled && hotelId && dateFrom && dateTo),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  return {
    gridData: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useUpdateRestrictions(options: {
  hotelId: string;
  roleScope?: "owner" | "admin";
}) {
  const { hotelId, roleScope = "owner" } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope }),
    [hotelId, roleScope],
  );

  const mutationOptions = useMemo(
    () => boundResource.mutations.updateRestrictions.options(),
    [boundResource],
  );

  const mutation = useMutation(mutationOptions);

  return {
    updateRestrictions: (items: RestrictionUpdateItem[]) =>
      mutation.mutateAsync({ items }),
    isUpdating: mutation.isPending,
    error: mutation.error,
  };
}

export function useUpdateAvailability(options: {
  hotelId: string;
  roleScope?: "owner" | "admin";
}) {
  const { hotelId, roleScope = "owner" } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope }),
    [hotelId, roleScope],
  );

  const mutationOptions = useMemo(
    () => boundResource.mutations.updateAvailability.options(),
    [boundResource],
  );

  const mutation = useMutation(mutationOptions);

  return {
    updateAvailability: (items: AvailabilityUpdateItem[]) =>
      mutation.mutateAsync({ items }),
    isUpdating: mutation.isPending,
    error: mutation.error,
  };
}

export function useBulkUpdateRestrictions(options: {
  hotelId: string;
  roleScope?: "owner" | "admin";
}) {
  const { hotelId, roleScope = "owner" } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope }),
    [hotelId, roleScope],
  );

  const mutationOptions = useMemo(
    () => boundResource.mutations.bulkUpdate.options(),
    [boundResource],
  );

  const mutation = useMutation(mutationOptions);

  return {
    bulkUpdate: (payload: BulkUpdatePayload) => mutation.mutateAsync(payload),
    isBulkUpdating: mutation.isPending,
    error: mutation.error,
  };
}

export function useChannex(
  hotelId: string,
  roleScope: "owner" | "admin" = "owner",
  options: {
    loadMappings?: boolean;
    loadConfig?: boolean;
    loadSimulatedBookings?: boolean;
    loadChannelCatalog?: boolean;
    loadPendingModifications?: boolean;
  } = {},
) {
  const queryClient = useQueryClient();
  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope }),
    [hotelId, roleScope],
  );
  const mappings = useQuery({
    ...boundResource.queries.channexMappings.options(undefined as never),
    enabled: Boolean(hotelId && (options.loadMappings ?? true)),
  });
  const syncContent = useMutation({
    ...boundResource.mutations.syncChannexContent.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });
  const pushAri = useMutation(boundResource.mutations.pushChannexAri.options());
  const pollFeed = useMutation({
    ...boundResource.mutations.pollChannexFeed.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });
  const pendingModifications = useQuery({
    ...boundResource.queries.pendingChannexModifications.options(
      undefined as never,
    ),
    enabled: Boolean(hotelId && (options.loadPendingModifications ?? false)),
  });
  const resolveModification = useMutation({
    ...boundResource.mutations.resolveChannexModification.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });
  const doctor = useMutation(
    boundResource.mutations.runChannexDoctor.options(),
  );
  const channelSession = useMutation(
    boundResource.mutations.createChannexChannelSession.options(),
  );
  const prepareChannel = useMutation(
    boundResource.mutations.prepareChannexChannel.options(),
  );
  const createChannel = useMutation({
    ...boundResource.mutations.createChannexChannel.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });
  const activateChannel = useMutation({
    ...boundResource.mutations.activateChannexChannel.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });
  const channelCatalog = useQuery({
    ...boundResource.queries.channexChannelCatalog.options(undefined as never),
    enabled: Boolean(hotelId && (options.loadChannelCatalog ?? false)),
  });
  const cancelBooking = useMutation({
    ...boundResource.mutations.cancelSimulatedBooking.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });
  const simulatedBookings = useQuery({
    ...boundResource.queries.simulatedBookings.options(undefined as never),
    enabled: Boolean(hotelId && (options.loadSimulatedBookings ?? true)),
  });
  const config = useQuery({
    ...boundResource.queries.channexConfig.options(undefined as never),
    enabled: Boolean(hotelId && (options.loadConfig ?? true)),
  });
  const configureProperty = useMutation({
    ...boundResource.mutations.configureChannexProperty.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });

  const deactivateChannel = useMutation({
    ...boundResource.mutations.deactivateChannexChannel.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });
  const updateChannel = useMutation({
    ...boundResource.mutations.updateChannexChannel.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });
  const syncChannel = useMutation({
    ...boundResource.mutations.syncChannexChannel.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });
  const deleteChannel = useMutation({
    ...boundResource.mutations.deleteChannexChannel.options(),
    onSuccess: async () => boundResource.invalidate(queryClient),
  });

  return {
    mappings: mappings.data ?? [],
    isLoadingMappings: mappings.isLoading,
    refreshMappings: mappings.refetch,
    config: config.data,
    isLoadingConfig: config.isLoading,
    refreshConfig: config.refetch,
    simulatedBookings: simulatedBookings.data ?? [],
    isLoadingSimulatedBookings: simulatedBookings.isLoading,
    refreshSimulatedBookings: simulatedBookings.refetch,
    pendingModifications: pendingModifications.data ?? [],
    isLoadingPendingModifications: pendingModifications.isLoading,
    pendingModificationsError: pendingModifications.error,
    refreshPendingModifications: pendingModifications.refetch,
    configureProperty,
    syncContent,
    pushAri,
    pollFeed,
    resolveModification,
    doctor,
    channelSession,
    prepareChannel,
    createChannel,
    activateChannel,
    deactivateChannel,
    updateChannel,
    syncChannel,
    deleteChannel,
    channelCatalog: channelCatalog.data,
    isLoadingChannelCatalog: channelCatalog.isLoading,
    isErrorChannelCatalog: channelCatalog.isError,
    channelCatalogError: channelCatalog.error,
    refreshChannelCatalog: channelCatalog.refetch,
    cancelBooking,
  };
}

export function useChannexChannelDetail(
  hotelId: string,
  channelId: string | null,
  roleScope: "owner" | "admin" = "owner",
) {
  const queryClient = useQueryClient();
  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope }),
    [hotelId, roleScope],
  );

  const query = useQuery({
    ...boundResource.queries.channexChannelDetail.options(channelId ?? ""),
    enabled: Boolean(hotelId && channelId),
  });

  const update = useMutation({
    ...boundResource.mutations.updateChannexChannel.options(),
    onSuccess: async () => {
      await boundResource.invalidate(queryClient);
      await query.refetch();
    },
  });

  const activate = useMutation({
    ...boundResource.mutations.activateChannexChannel.options(),
    onSuccess: async () => {
      await boundResource.invalidate(queryClient);
      await query.refetch();
    },
  });

  const deactivate = useMutation({
    ...boundResource.mutations.deactivateChannexChannel.options(),
    onSuccess: async () => {
      await boundResource.invalidate(queryClient);
      await query.refetch();
    },
  });

  const sync = useMutation({
    ...boundResource.mutations.syncChannexChannel.options(),
    onSuccess: async () => {
      await boundResource.invalidate(queryClient);
    },
  });

  const remove = useMutation({
    ...boundResource.mutations.deleteChannexChannel.options(),
    onSuccess: async () => {
      await boundResource.invalidate(queryClient);
    },
  });

  return {
    channel: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    updateChannel: (payload: ChannexChannelUpdateInput) =>
      update.mutateAsync({ channelId: channelId!, payload }),
    isUpdating: update.isPending,
    activateChannel: () => activate.mutateAsync({ channelId: channelId! }),
    isActivating: activate.isPending,
    deactivateChannel: () => deactivate.mutateAsync({ channelId: channelId! }),
    isDeactivating: deactivate.isPending,
    syncChannel: () => sync.mutateAsync({ channelId: channelId! }),
    isSyncing: sync.isPending,
    deleteChannel: () => remove.mutateAsync({ channelId: channelId! }),
    isDeleting: remove.isPending,
  };
}

export function useDirectBookingConfig(options: {
  hotelId: string | null | undefined;
  roleScope?: "owner" | "admin";
  enabled?: boolean;
}) {
  const { hotelId, roleScope = "owner", enabled = true } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId: hotelId ?? "", roleScope }),
    [hotelId, roleScope],
  );

  const queryOptions = useMemo(
    () => boundResource.queries.directBookingConfig.options(),
    [boundResource],
  );

  const query = useQuery({
    ...queryOptions,
    enabled: Boolean(enabled && hotelId),
    staleTime: 10_000,
  });

  return {
    data: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useUpdateDirectBookingConfig(options: {
  hotelId: string;
  roleScope?: "owner" | "admin";
}) {
  const { hotelId, roleScope = "owner" } = options;
  const queryClient = useQueryClient();

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope }),
    [hotelId, roleScope],
  );

  const mutation = useMutation({
    ...boundResource.mutations.updateDirectBookingConfig.options(),
    onSuccess: async () => {
      await boundResource.invalidate(queryClient);
    },
  });

  return {
    updateConfig: (payload: UpdateDirectBookingConfigInput) =>
      mutation.mutateAsync(payload),
    isUpdating: mutation.isPending,
    error: mutation.error,
  };
}

export function useDirectBookingRoomTypes(options: {
  hotelId: string | null | undefined;
  roleScope?: "owner" | "admin";
  enabled?: boolean;
}) {
  const { hotelId, roleScope = "owner", enabled = true } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId: hotelId ?? "", roleScope }),
    [hotelId, roleScope],
  );

  const queryOptions = useMemo(
    () => boundResource.queries.directBookingRoomTypes.options(),
    [boundResource],
  );

  const query = useQuery({
    ...queryOptions,
    enabled: Boolean(enabled && hotelId),
    staleTime: 10_000,
  });

  return {
    roomTypes: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useUpdateDirectBookingRoomType(options: {
  hotelId: string;
  roleScope?: "owner" | "admin";
}) {
  const { hotelId, roleScope = "owner" } = options;
  const queryClient = useQueryClient();

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope }),
    [hotelId, roleScope],
  );

  const mutation = useMutation({
    ...boundResource.mutations.updateDirectBookingRoomType.options(),
    onSuccess: async () => {
      await Promise.all([
        boundResource.invalidate(queryClient),
        ownerRoomTypesResource.bind({ hotelId }).invalidate(queryClient),
      ]);
    },
  });

  return {
    updateRoomType: (
      roomTypeId: string,
      payload: UpdateDirectBookingRoomTypeInput,
    ) => mutation.mutateAsync({ roomTypeId, payload }),
    isUpdating: mutation.isPending,
    error: mutation.error,
  };
}

export function useUploadDirectBookingMedia(options: {
  hotelId: string;
  roleScope?: "owner" | "admin";
}) {
  const { hotelId, roleScope = "owner" } = options;
  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope }),
    [hotelId, roleScope],
  );
  const mutation = useMutation(boundResource.mutations.uploadDirectBookingMedia.options());

  return {
    uploadMedia: (input: UploadDirectBookingMediaInput) => mutation.mutateAsync(input),
    isUploading: mutation.isPending,
    error: mutation.error,
  };
}

export function useDeleteDirectBookingMedia(options: {
  hotelId: string;
  roleScope?: "owner" | "admin";
}) {
  const { hotelId, roleScope = "owner" } = options;
  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId, roleScope }),
    [hotelId, roleScope],
  );
  const mutation = useMutation(boundResource.mutations.deleteDirectBookingMedia.options());

  return {
    deleteMedia: (url: string) => mutation.mutateAsync({ url }),
    isDeleting: mutation.isPending,
    error: mutation.error,
  };
}

export function useDirectBookingOrders(options: {
  hotelId: string | null | undefined;
  query?: DirectBookingOrdersQuery;
  roleScope?: "owner" | "admin";
  enabled?: boolean;
}) {
  const { hotelId, query: filter = {}, roleScope = "owner", enabled = true } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId: hotelId ?? "", roleScope }),
    [hotelId, roleScope],
  );

  const queryOptions = useMemo(
    () => boundResource.queries.directBookingBookings.options(filter),
    [boundResource, filter],
  );

  const query = useQuery({
    ...queryOptions,
    enabled: Boolean(enabled && hotelId),
    staleTime: 10_000,
  });

  return {
    ordersPage: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useDirectBookingDeposits(options: {
  hotelId: string | null | undefined;
  query?: DirectBookingDepositsQuery;
  roleScope?: "owner" | "admin";
  enabled?: boolean;
}) {
  const { hotelId, query: filter = {}, roleScope = "owner", enabled = true } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId: hotelId ?? "", roleScope }),
    [hotelId, roleScope],
  );

  const queryOptions = useMemo(
    () => boundResource.queries.directBookingDeposits.options(filter),
    [boundResource, filter],
  );

  const query = useQuery({
    ...queryOptions,
    enabled: Boolean(enabled && hotelId),
    staleTime: 10_000,
  });

  return {
    depositsPage: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useHotelPayoutBatches(options: {
  hotelId: string | null | undefined;
  query?: HotelPayoutBatchesQuery;
  roleScope?: "owner" | "admin";
  enabled?: boolean;
}) {
  const { hotelId, query: filter = {}, roleScope = "owner", enabled = true } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId: hotelId ?? "", roleScope }),
    [hotelId, roleScope],
  );

  const queryOptions = useMemo(
    () => boundResource.queries.hotelPayoutBatches.options(filter),
    [boundResource, filter],
  );

  const query = useQuery({
    ...queryOptions,
    enabled: Boolean(enabled && hotelId),
    staleTime: 10_000,
  });

  const updatePayoutAccountMutation = useMutation(
    boundResource.mutations.updateHotelPayoutAccount.options(),
  );
  const createPayoutBatchMutation = useMutation(
    boundResource.mutations.createHotelPayoutBatch.options(),
  );
  const cancelPayoutBatchMutation = useMutation(
    boundResource.mutations.cancelHotelPayoutBatch.options(),
  );

  return {
    batchesPage: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    updatePayoutAccount: updatePayoutAccountMutation.mutateAsync,
    isUpdatingPayoutAccount: updatePayoutAccountMutation.isPending,
    createPayoutBatch: createPayoutBatchMutation.mutateAsync,
    isCreatingPayoutBatch: createPayoutBatchMutation.isPending,
    cancelPayoutBatch: cancelPayoutBatchMutation.mutateAsync,
    isCancellingPayoutBatch: cancelPayoutBatchMutation.isPending,
  };
}

export function useHotelPayoutBatchDetail(options: {
  hotelId: string | null | undefined;
  batchId: string | null | undefined;
  roleScope?: "owner" | "admin";
}) {
  const { hotelId, batchId, roleScope = "owner" } = options;

  const boundResource = useMemo(
    () => channelManagerResource.bind({ hotelId: hotelId ?? "", roleScope }),
    [hotelId, roleScope],
  );

  const queryOptions = useMemo(
    () => boundResource.queries.hotelPayoutBatchDetail.options({ batchId: batchId ?? "" }),
    [boundResource, batchId],
  );

  const query = useQuery({
    ...queryOptions,
    enabled: Boolean(hotelId && batchId),
  });

  return {
    detail: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}
