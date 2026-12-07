import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";

import { adminChannelManagerRepository } from "./admin-channel-manager.repository";
import type {
  AdminChannelOverviewQuery,
  AdminChannelOverviewResponse,
  AdminDirectBookingOverviewQuery,
  AdminDirectBookingOverviewResponse,
} from "../types/admin-channel-manager.types";

export type AdminChannelManagerScope = {
  roleScope?: "admin";
};

export const adminChannelManagerResource = createResource<AdminChannelManagerScope>()({
  namespace: ["vietsage"],
  name: "admin-channel-manager",
  scopeKey: ({ roleScope = "admin" }) => [
    "admin",
    "channel-manager",
    roleScope,
  ],
  queries: {
    overview: defineQuery({
      inputKey: (query?: AdminChannelOverviewQuery) => [
        query?.q ?? "",
        query?.state ?? "",
        query?.page ?? 1,
        query?.limit ?? 25,
      ],
      queryFn: ({
        input,
        signal,
      }: ResourceQueryContext<
        AdminChannelManagerScope,
        AdminChannelOverviewQuery | undefined
      >): Promise<AdminChannelOverviewResponse> =>
        adminChannelManagerRepository.getOverview(input, signal),
    }),
    directBookingOverview: defineQuery({
      inputKey: (query?: AdminDirectBookingOverviewQuery) => [
        query?.q ?? "",
        query?.published ?? "ALL",
        query?.page ?? 1,
        query?.limit ?? 25,
      ],
      queryFn: ({
        input,
        signal,
      }: ResourceQueryContext<
        AdminChannelManagerScope,
        AdminDirectBookingOverviewQuery | undefined
      >): Promise<AdminDirectBookingOverviewResponse> =>
        adminChannelManagerRepository.getDirectBookingOverview(input, signal),
    }),
  },
  mutations: {
    toggleDirectBookingPublish: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<
        AdminChannelManagerScope,
        { hotelId: string; isPublished: boolean }
      >): Promise<{ hotelId: string; isPublished: boolean }> =>
        adminChannelManagerRepository.toggleDirectBookingPublish(
          variables.hotelId,
          variables.isPublished,
        ),
      invalidates: [{ type: "query", operation: "directBookingOverview" }],
    }),
  },
});
