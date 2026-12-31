"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { staffRoomsResource } from "@/features/hotel-ops/resources/staff-rooms-resource";
import { revenueBookResource } from "@/features/hotel-reports/resources/revenue-book-resource";
import { folioPreviewResource } from "@/features/billing/resources/folio-preview-resource";

import { hotelBreakfastResource } from "../resources/breakfast-resource";
import type {
  BreakfastGoogleSheetMode,
  BreakfastScheduleQuery,
  CreateBreakfastMenuItemInput,
  StaffUpsertBreakfastOrderInput,
  UpdateBreakfastConfigInput,
  UpdateBreakfastMenuItemInput,
  UpdateBreakfastOrderStatusInput,
} from "../types/breakfast-contract";

export function useHotelBreakfastSchedule(
  hotelId: string,
  query: BreakfastScheduleQuery,
  enabled = true,
) {
  const bound = useMemo(() => hotelBreakfastResource.bind({ hotelId }), [hotelId]);
  const options = useMemo(() => bound.queries.schedule.options(query), [bound, query]);
  return useQuery({
    ...options,
    enabled: Boolean(enabled && hotelId),
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: "always",
  });
}

export function useHotelBreakfastMenu(
  hotelId: string,
  query: { categoryType?: string; status?: string; q?: string } = {},
  enabled = true,
) {
  const bound = useMemo(() => hotelBreakfastResource.bind({ hotelId }), [hotelId]);
  const options = useMemo(() => bound.queries.menu.options(query), [bound, query]);
  return useQuery({
    ...options,
    enabled: Boolean(enabled && hotelId),
    staleTime: 10_000,
  });
}

export function useHotelBreakfastConfig(hotelId: string, enabled = true) {
  const bound = useMemo(() => hotelBreakfastResource.bind({ hotelId }), [hotelId]);
  const options = useMemo(() => bound.queries.config.options(undefined as never), [bound]);
  return useQuery({
    ...options,
    enabled: Boolean(enabled && hotelId),
    staleTime: 30_000,
  });
}

export function useHotelBreakfastMutations(hotelId: string) {
  const bound = useMemo(() => hotelBreakfastResource.bind({ hotelId }), [hotelId]);

  const client = useQueryClient();
  const refreshBilling = () =>
    Promise.all([
      revenueBookResource.bind({ hotelId }).queries.list.invalidateAll(client),
      staffRoomsResource.bind({ hotelId }).queries.stayFolio.invalidateAll(client),
      folioPreviewResource.bind({ hotelId }).queries.detail.invalidateAll(client),
    ]);
  const updateConfigMutation = useMutation(bound.mutations.updateConfig.options());
  const createMenuItemMutation = useMutation(bound.mutations.createMenuItem.options());
  const uploadMenuMediaMutation = useMutation(bound.mutations.uploadMenuMedia.options());
  const previewGoogleSheetMutation = useMutation(bound.mutations.previewGoogleSheet.options());
  const commitGoogleSheetMutation = useMutation(bound.mutations.commitGoogleSheet.options());
  const updateMenuItemMutation = useMutation(bound.mutations.updateMenuItem.options());
  const toggleAvailabilityMutation = useMutation(bound.mutations.toggleAvailability.options());
  const deleteMenuItemMutation = useMutation(bound.mutations.deleteMenuItem.options());
  const upsertOrderMutation = useMutation(bound.mutations.upsertOrder.options());
  const batch = useMutation(bound.mutations.updateOrderStatusBatch.options());
  const updateOrderStatusMutation = useMutation(bound.mutations.updateOrderStatus.options());

  return {
    updateConfig: (data: UpdateBreakfastConfigInput) => updateConfigMutation.mutateAsync(data),
    isUpdatingConfig: updateConfigMutation.isPending,

    createMenuItem: (data: CreateBreakfastMenuItemInput) =>
      createMenuItemMutation.mutateAsync(data),
    isCreatingMenuItem: createMenuItemMutation.isPending,

    uploadMenuMedia: (file: File) => uploadMenuMediaMutation.mutateAsync({ file }),
    isUploadingMenuMedia: uploadMenuMediaMutation.isPending,

    previewGoogleSheet: (data: { spreadsheetUrl?: string; mode?: BreakfastGoogleSheetMode }) =>
      previewGoogleSheetMutation.mutateAsync(data),
    isPreviewingGoogleSheet: previewGoogleSheetMutation.isPending,

    commitGoogleSheet: (data: {
      spreadsheetUrl?: string;
      expectedHash: string;
      mode?: BreakfastGoogleSheetMode;
    }) => commitGoogleSheetMutation.mutateAsync(data),
    isCommittingGoogleSheet: commitGoogleSheetMutation.isPending,

    updateMenuItem: (itemId: string, data: UpdateBreakfastMenuItemInput) =>
      updateMenuItemMutation.mutateAsync({ itemId, data }),
    isUpdatingMenuItem: updateMenuItemMutation.isPending,

    toggleAvailability: (itemId: string, isAvailableToday: boolean) =>
      toggleAvailabilityMutation.mutateAsync({ itemId, isAvailableToday }),
    isTogglingAvailability: toggleAvailabilityMutation.isPending,
    togglingItemId: toggleAvailabilityMutation.variables?.itemId ?? null,

    deleteMenuItem: (itemId: string) => deleteMenuItemMutation.mutateAsync({ itemId }),
    isDeletingMenuItem: deleteMenuItemMutation.isPending,

    upsertOrder: (data: StaffUpsertBreakfastOrderInput) => upsertOrderMutation.mutateAsync(data),
    isUpsertingOrder: upsertOrderMutation.isPending,

    updateOrderStatus: async (orderId: string, data: UpdateBreakfastOrderStatusInput) => {
      const result = await updateOrderStatusMutation.mutateAsync({ orderId, data });
      if (data.status === "SERVED") await refreshBilling();
      return result;
    },
    updateOrderStatusBatch: async (
      rows: Array<{ orderId: string; data: UpdateBreakfastOrderStatusInput }>,
    ) => {
      const results = await batch.mutateAsync(rows);
      if (rows.some(({ data }, index) => data.status === "SERVED" && !results[index].error))
        await refreshBilling();
      return results;
    },
    isUpdatingOrderStatus: updateOrderStatusMutation.isPending || batch.isPending,
    updatingOrderId: updateOrderStatusMutation.variables?.orderId ?? null,
  };
}
