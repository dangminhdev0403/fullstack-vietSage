import {
  createResource,
  defineMutation,
  type ResourceMutationContext,
} from "@dangminhdev04032005/query-resource";
import { reservationExcelRepository } from "../repositories/reservation-excel-repository";
import type {
  ReservationExcelCommit,
  ReservationExcelFile,
} from "../types/reservation-excel-contract";

type Scope = { hotelId: string };

export const reservationExcelResource = createResource<Scope>()({
  namespace: ["vietsage"],
  name: "reservation-excel",
  scopeKey: ({ hotelId }) => ["admin", "hotels", hotelId, "reservation-excel"],
  queries: {},
  mutations: {
    template: defineMutation({
      mutationFn: ({ scope }: ResourceMutationContext<Scope, void>) =>
        reservationExcelRepository.template(scope.hotelId),
    }),
    preview: defineMutation({
      mutationFn: ({ scope, variables }: ResourceMutationContext<Scope, ReservationExcelFile>) =>
        reservationExcelRepository.preview(scope.hotelId, variables),
    }),
    commit: defineMutation({
      mutationFn: ({ scope, variables }: ResourceMutationContext<Scope, ReservationExcelCommit>) =>
        reservationExcelRepository.commit(scope.hotelId, variables),
    }),
  },
});
