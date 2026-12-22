import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";
import {
  adminBookingDepositsRepository,
  type BookingDepositsListResponse,
  type BookingDepositsQuery,
  type SettleBookingDepositsInput,
  type UpdateBookingDepositPolicyInput,
} from "../repositories/admin-booking-deposits-repository";

export const adminBookingDepositsResource = createResource<Record<string, never>>()({
  namespace: ["vietsage"],
  name: "admin-booking-deposits",
  scopeKey: () => [],
  queries: {
    list: defineQuery({
      inputKey: (input: BookingDepositsQuery) => [input.tab, input.page, input.hotelId ?? ""],
      queryFn: ({
        input,
        signal,
      }: ResourceQueryContext<Record<string, never>, BookingDepositsQuery>): Promise<
        BookingDepositsListResponse
      > => adminBookingDepositsRepository.list(input, signal),
    }),
  },
  mutations: {
    configurePolicy: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<Record<string, never>, UpdateBookingDepositPolicyInput>) =>
        adminBookingDepositsRepository.configurePolicy(variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    settle: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<Record<string, never>, SettleBookingDepositsInput>) =>
        adminBookingDepositsRepository.settle(variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
  },
});
