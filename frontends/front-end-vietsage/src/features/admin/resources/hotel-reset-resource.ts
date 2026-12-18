import {
  createResource, defineMutation, defineQuery,
  type ResourceMutationContext, type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";

import { hotelResetRepository } from "../repositories/hotel-reset-repository";
import type { HotelResetAction } from "../types/admin-contract";

type Scope = { hotelId: string };

export const hotelResetResource = createResource<Scope>()({
  namespace: ["vietsage"],
  name: "hotel-reset",
  scopeKey: ({ hotelId }) => ["admin", "hotel", hotelId, "operational-reset"],
  queries: {
    list: defineQuery({
      inputKey: () => [],
      queryFn: ({ scope, signal }: ResourceQueryContext<Scope, void>) =>
        hotelResetRepository.list(scope.hotelId, signal),
    }),
  },
  mutations: {
    execute: defineMutation({
      mutationFn: ({ scope, variables }: ResourceMutationContext<Scope, HotelResetAction>) =>
        hotelResetRepository.execute(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
  },
});
