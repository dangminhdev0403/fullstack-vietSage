import { createResource, defineQuery, type ResourceQueryContext } from "@dangminhdev04032005/query-resource";
import { adminSaasBillingRepository, type BillingPageQuery } from "../repositories/admin-saas-billing-repository";

export const adminSaasBillingResource = createResource<Record<string, never>>()({
  namespace: ["vietsage"],
  name: "admin-saas-billing",
  scopeKey: () => [],
  queries: {
    summary: defineQuery({ inputKey: () => [], queryFn: ({ signal }) => adminSaasBillingRepository.summary(signal) }),
    periods: defineQuery({
      inputKey: (input: BillingPageQuery) => [input],
      queryFn: ({ input, signal }: ResourceQueryContext<Record<string, never>, BillingPageQuery>) =>
        adminSaasBillingRepository.periods(input, signal),
    }),
    period: defineQuery({
      inputKey: (periodId: string) => [periodId],
      queryFn: ({ input, signal }: ResourceQueryContext<Record<string, never>, string>) =>
        adminSaasBillingRepository.period(input, signal),
    }),
    contracts: defineQuery({
      inputKey: (input: BillingPageQuery) => [input],
      queryFn: ({ input, signal }: ResourceQueryContext<Record<string, never>, BillingPageQuery>) =>
        adminSaasBillingRepository.contracts(input, signal),
    }),
    contractHotels: defineQuery({ inputKey: () => [], queryFn: ({ signal }) => adminSaasBillingRepository.contractHotels(signal) }),
    hotels: defineQuery({ inputKey: () => [], queryFn: ({ signal }) => adminSaasBillingRepository.hotels(signal) }),
  },
});
