import {
  createResource,
  defineMutation,
  defineQuery,
} from "@dangminhdev04032005/query-resource";

import { radarRepository } from "../repositories/radar-repository";
import type {
  RadarChange,
  RadarFilters,
  RadarScope,
} from "../types/radar-contract";

export const radarResource = createResource<RadarScope>()({
  namespace: ["vietsage"],
  name: "vietradar",
  scopeKey: ({ userId, role, canManage }) => [userId, role, canManage],
  queries: {
    leads: defineQuery({
      inputKey: (filters: RadarFilters) => [filters],
      queryFn: ({ input, signal }) => radarRepository.list(input, signal),
      defaults: { retry: false },
    }),
  },
  mutations: {
    change: defineMutation({
      mutationFn: ({ variables }: { variables: RadarChange }) =>
        radarRepository.change(variables),
      invalidates: [{ type: "query", operation: "leads" }],
      defaults: { retry: false },
    }),
  },
});
