import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";
import {
  adminBookingDepositsRepository,
  type AdminPayoutBatchDetailResponse,
  type BookingDepositsListResponse,
  type BookingDepositsQuery,
  type CancelPayoutBatchInput,
  type DirectPayHotelInput,
  type PayPayoutBatchInput,
  type SettleBookingDepositsInput,
  type UpdateBookingDepositPolicyInput,
  type UpdateHotelPayoutAccountInput,
} from "../repositories/admin-booking-deposits-repository";

export const adminBookingDepositsResource = createResource<Record<string, never>>()({
  namespace: ["vietsage"],
  name: "admin-booking-deposits",
  scopeKey: () => [],
  queries: {
    list: defineQuery({
      inputKey: (input: BookingDepositsQuery) => [
        input.tab,
        input.page,
        input.hotelId ?? "",
        input.month ?? "",
      ],
      queryFn: ({
        input,
        signal,
      }: ResourceQueryContext<Record<string, never>, BookingDepositsQuery>): Promise<
        BookingDepositsListResponse
      > => adminBookingDepositsRepository.list(input, signal),
    }),
    batchDetail: defineQuery({
      inputKey: (input: { batchId: string }) => [input.batchId],
      queryFn: ({
        input,
        signal,
      }: ResourceQueryContext<Record<string, never>, { batchId: string }>): Promise<
        AdminPayoutBatchDetailResponse
      > => adminBookingDepositsRepository.getPayoutBatchDetail(input.batchId, signal),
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
    updateHotelPayoutAccount: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<Record<string, never>, UpdateHotelPayoutAccountInput>) =>
        adminBookingDepositsRepository.updateHotelPayoutAccount(variables),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "batchDetail" },
      ],
    }),
    settle: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<Record<string, never>, SettleBookingDepositsInput>) =>
        adminBookingDepositsRepository.settle(variables),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "batchDetail" },
      ],
    }),
    payPayoutBatch: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<Record<string, never>, PayPayoutBatchInput>) =>
        adminBookingDepositsRepository.payPayoutBatch(variables),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "batchDetail" },
      ],
    }),
    cancelPayoutBatch: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<Record<string, never>, CancelPayoutBatchInput>) =>
        adminBookingDepositsRepository.cancelPayoutBatch(variables),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "batchDetail" },
      ],
    }),
    directPayHotel: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<Record<string, never>, DirectPayHotelInput>) =>
        adminBookingDepositsRepository.directPayHotel(variables),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "batchDetail" },
      ],
    }),
  },
});
