import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";

import { breakfastRepository } from "../repositories/breakfast-repository";
import type {
  BreakfastConfig,
  BreakfastGoogleSheetMode,
  BreakfastMenuListResponse,
  BreakfastScheduleQuery,
  BreakfastScheduleResponse,
  CreateBreakfastMenuItemInput,
  GuestBreakfastMenuResponse,
  GuestUpsertBreakfastOrderInput,
  StaffUpsertBreakfastOrderInput,
  UpdateBreakfastConfigInput,
  UpdateBreakfastMenuItemInput,
  UpdateBreakfastOrderStatusInput,
} from "../types/breakfast-contract";

export type HotelBreakfastScope = {
  hotelId: string;
};

export const hotelBreakfastResource = createResource<HotelBreakfastScope>()({
  namespace: ["vietsage"],
  name: "hotel-breakfast",
  scopeKey: ({ hotelId }) => ["hotel-ops", hotelId, "breakfast"],
  queries: {
    config: defineQuery({
      inputKey: () => ["config"],
      queryFn: ({
        scope,
        signal,
      }: ResourceQueryContext<HotelBreakfastScope, void>): Promise<BreakfastConfig> =>
        breakfastRepository.getConfig(scope.hotelId, signal),
    }),
    menu: defineQuery({
      inputKey: (input: { categoryType?: string; status?: string; q?: string }) => [
        "menu",
        input.categoryType ?? "ALL",
        input.status ?? "ALL",
        input.q ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        HotelBreakfastScope,
        { categoryType?: string; status?: string; q?: string }
      >): Promise<BreakfastMenuListResponse> =>
        breakfastRepository.listMenu(scope.hotelId, input, signal),
    }),
    schedule: defineQuery({
      inputKey: (input: BreakfastScheduleQuery) => [
        "schedule",
        input.serviceDate ?? "default",
        input.status ?? "ALL",
        input.servingSlot ?? "ALL",
        input.deliveryMode ?? "ALL",
        input.q ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        HotelBreakfastScope,
        BreakfastScheduleQuery
      >): Promise<BreakfastScheduleResponse> =>
        breakfastRepository.getSchedule(scope.hotelId, input, signal),
    }),
  },
  mutations: {
    updateConfig: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<HotelBreakfastScope, UpdateBreakfastConfigInput>) =>
        breakfastRepository.updateConfig(scope.hotelId, variables),
      invalidates: [
        { type: "query", operation: "config" },
        { type: "query", operation: "schedule" },
        { type: "query", operation: "menu" },
      ],
    }),
    createMenuItem: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<HotelBreakfastScope, CreateBreakfastMenuItemInput>) =>
        breakfastRepository.createMenuItem(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "menu" }],
    }),
    uploadMenuMedia: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<HotelBreakfastScope, { file: File }>) =>
        breakfastRepository.uploadMenuMedia(scope.hotelId, variables.file),
    }),
    previewGoogleSheet: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelBreakfastScope,
        { spreadsheetUrl?: string; mode?: BreakfastGoogleSheetMode }
      >) => breakfastRepository.previewGoogleSheet(scope.hotelId, variables),
    }),
    commitGoogleSheet: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelBreakfastScope,
        { spreadsheetUrl?: string; expectedHash: string; mode?: BreakfastGoogleSheetMode }
      >) => breakfastRepository.commitGoogleSheet(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "menu" }],
    }),
    updateMenuItem: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelBreakfastScope,
        { itemId: string; data: UpdateBreakfastMenuItemInput }
      >) => breakfastRepository.updateMenuItem(scope.hotelId, variables.itemId, variables.data),
      invalidates: [{ type: "query", operation: "menu" }],
    }),
    toggleAvailability: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelBreakfastScope,
        { itemId: string; isAvailableToday: boolean }
      >) =>
        breakfastRepository.toggleMenuItemAvailability(
          scope.hotelId,
          variables.itemId,
          variables.isAvailableToday,
        ),
      invalidates: [{ type: "query", operation: "menu" }],
    }),
    deleteMenuItem: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<HotelBreakfastScope, { itemId: string }>) =>
        breakfastRepository.deleteMenuItem(scope.hotelId, variables.itemId),
      invalidates: [{ type: "query", operation: "menu" }],
    }),
    upsertOrder: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<HotelBreakfastScope, StaffUpsertBreakfastOrderInput>) =>
        breakfastRepository.staffUpsertOrder(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "schedule" }],
    }),
    updateOrderStatusBatch: defineMutation({
      mutationFn: async ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelBreakfastScope,
        Array<{ orderId: string; data: UpdateBreakfastOrderStatusInput }>
      >) => {
        const results: Array<{ orderId: string; error: unknown | null }> = [];
        for (const { orderId, data } of variables) {
          try {
            await breakfastRepository.updateOrderStatus(scope.hotelId, orderId, data);
            results.push({ orderId, error: null });
          } catch (error) {
            results.push({ orderId, error });
          }
        }
        return results;
      },
      invalidates: [{ type: "query", operation: "schedule" }],
    }),
    updateOrderStatus: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelBreakfastScope,
        { orderId: string; data: UpdateBreakfastOrderStatusInput }
      >) => breakfastRepository.updateOrderStatus(scope.hotelId, variables.orderId, variables.data),
      invalidates: [{ type: "query", operation: "schedule" }],
    }),
  },
});

export type GuestBreakfastScope = {
  sessionToken: string;
  locale: string;
};

export const guestBreakfastResource = createResource<GuestBreakfastScope>()({
  namespace: ["vietsage"],
  name: "guest-breakfast",
  scopeKey: ({ sessionToken, locale }) => [
    "guest-os",
    sessionToken.slice(0, 12),
    locale,
    "breakfast",
  ],
  queries: {
    menu: defineQuery({
      inputKey: (input: { serviceDate?: string }) => ["menu", input.serviceDate ?? "default"],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        GuestBreakfastScope,
        { serviceDate?: string }
      >): Promise<GuestBreakfastMenuResponse> =>
        breakfastRepository.getGuestMenu(
          scope.sessionToken,
          input.serviceDate,
          scope.locale,
          signal,
        ),
    }),
  },
  mutations: {
    upsertOrder: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<GuestBreakfastScope, GuestUpsertBreakfastOrderInput>) =>
        breakfastRepository.guestUpsertOrder(scope.sessionToken, variables, scope.locale),
      invalidates: [{ type: "query", operation: "menu" }],
    }),
    cancelOrder: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        GuestBreakfastScope,
        { orderId: string; expectedUpdatedAt: string; reason?: string }
      >) =>
        breakfastRepository.guestCancelOrder(
          scope.sessionToken,
          variables.orderId,
          variables.expectedUpdatedAt,
          variables.reason,
          scope.locale,
        ),
      invalidates: [{ type: "query", operation: "menu" }],
    }),
  },
});
