"use client";

import { useMemo } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { workstationResource } from "@/features/local-biometric/resources/workstation-resource";
import { cameraResource } from "../resources/camera-resource";
import type {
  AssignCameraRoomsPayload,
  CameraEventsQuery,
} from "../types/camera-contract";

export function useCameraIntegration(
  hotelId: string,
  options?: {
    query?: CameraEventsQuery;
    loadRooms?: boolean;
    pollCameras?: boolean;
  },
) {
  const queryClient = useQueryClient();
  const queryInput = useMemo<CameraEventsQuery>(
    () => ({
      limit: options?.query?.limit ?? 50,
      from: options?.query?.from,
      to: options?.query?.to,
      roomId: options?.query?.roomId,
      occupancyAtEvent: options?.query?.occupancyAtEvent,
      eventOccupancy: options?.query?.eventOccupancy,
      vacantEntryOnly: options?.query?.vacantEntryOnly,
      page: options?.query?.page,
      q: options?.query?.q,
    }),
    [
      options?.query?.from,
      options?.query?.eventOccupancy,
      options?.query?.vacantEntryOnly,
      options?.query?.page,
      options?.query?.q,
      options?.query?.limit,
      options?.query?.occupancyAtEvent,
      options?.query?.roomId,
      options?.query?.to,
    ],
  );

  const bound = useMemo(() => cameraResource.bind({ hotelId }), [hotelId]);

  const summaryOptions = useMemo(
    () => bound.queries.summary.options(queryInput),
    [bound, queryInput],
  );
  const camerasOptions = useMemo(
    () => bound.queries.cameras.options(undefined as never),
    [bound],
  );
  const roomsOptions = useMemo(
    () => bound.queries.rooms.options(undefined as never),
    [bound],
  );

  const summaryQuery = useQuery({
    ...summaryOptions,
    enabled: Boolean(hotelId),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    refetchInterval: 30_000,
  });

  const isPollingCameras = Boolean(options?.pollCameras);

  const camerasQuery = useQuery({
    ...camerasOptions,
    enabled: Boolean(hotelId),
    staleTime: isPollingCameras ? 2_000 : 15_000,
    refetchInterval: isPollingCameras ? 5_000 : 30_000,
  });

  const roomsQuery = useQuery({
    ...roomsOptions,
    enabled: Boolean(hotelId && options?.loadRooms),
    staleTime: 60_000,
  });

  const assignRoomsMutationOptions = useMemo(
    () => bound.mutations.assignRooms.options(),
    [bound],
  );
  const assignRoomsMutation = useMutation({
    ...assignRoomsMutationOptions,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: camerasOptions.queryKey }),
        queryClient.invalidateQueries({ queryKey: summaryOptions.queryKey }),
      ]);
    },
  });
  const disconnectStation = useMutation({
    ...workstationResource.bind({ hotelId }).mutations.disconnect.options(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: camerasOptions.queryKey }),
        queryClient.invalidateQueries({ queryKey: summaryOptions.queryKey }),
      ]);
    },
  });

  return {
    summary: summaryQuery.data ?? null,
    cameras: camerasQuery.data ?? [],
    rooms: roomsQuery.data ?? [],
    isLoading: summaryQuery.isLoading,
    isUpdatingJournal: summaryQuery.isPlaceholderData,
    isFetching: summaryQuery.isFetching || camerasQuery.isFetching,
    isError: summaryQuery.isError,
    error: summaryQuery.error,
    isLoadingCameras: camerasQuery.isLoading,
    cameraLoadError: camerasQuery.isError,
    roomLoadError: roomsQuery.isError,
    refreshMapping: async () => {
      await Promise.all([camerasQuery.refetch(), roomsQuery.refetch()]);
    },
    refresh: async () => {
      await Promise.all([summaryQuery.refetch(), camerasQuery.refetch()]);
    },
    assignRooms: (payload: AssignCameraRoomsPayload) =>
      assignRoomsMutation.mutateAsync(payload),
    isAssigning: assignRoomsMutation.isPending,
    disconnectStation,
  };
}
