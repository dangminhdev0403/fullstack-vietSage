import { createResource, defineMutation, defineQuery } from "@dangminhdev04032005/query-resource";
import { servicePortalRepository } from "./repository";
import type { ServiceProfile } from "./types";
import type { MarketplaceOrderPageQuery, MarketplaceSettlementPageQuery } from "@/features/marketplace/types/marketplace-contract";
const invalidates = [
  { type: "query", operation: "data" },
  { type: "query", operation: "financialSummary" },
  { type: "query", operation: "settlements" },
  { type: "query", operation: "settlementsPage" },
  { type: "query", operation: "ordersPage" },
  { type: "query", operation: "orderDetail" },
  { type: "query", operation: "profileDetails" },
] as const;
export const servicePortalResource = createResource<Record<string, never>>()({ namespace: ["vietsage"], name: "service-portal", scopeKey: () => [], queries: {
  data: defineQuery({ inputKey: () => [], queryFn: ({ signal }) => servicePortalRepository.data(signal) }),
  profileDetails: defineQuery({ inputKey: () => [], queryFn: ({ signal }) => servicePortalRepository.profileDetails(signal) }),
  ordersPage: defineQuery({
    inputKey: (input: MarketplaceOrderPageQuery) => [input],
    queryFn: ({ input, signal }) => servicePortalRepository.ordersPage(input, signal),
  }),
  orderDetail: defineQuery({
    inputKey: (id: string) => [id],
    queryFn: ({ input, signal }) => servicePortalRepository.orderDetail(input, signal),
  }),
  settlementsPage: defineQuery({
    inputKey: (input: MarketplaceSettlementPageQuery) => [input],
    queryFn: ({ input, signal }) => servicePortalRepository.settlementsPage(input, signal),
  }),
  financialSummary: defineQuery({ inputKey: () => [], queryFn: ({ signal }) => servicePortalRepository.financialSummary(signal) }),
  settlements: defineQuery({ inputKey: (status?: string) => [status], queryFn: ({ input, signal }) => servicePortalRepository.settlements(input, signal) }),
}, mutations: {
  verifyVoucher: defineMutation({ mutationFn: ({ variables }: { variables: { code: string } }) => servicePortalRepository.verifyVoucher(variables), defaults: { retry: false } }),
  profile: defineMutation({ mutationFn: ({ variables }: { variables: Partial<ServiceProfile> }) => servicePortalRepository.profile(variables), invalidates }),
  update: defineMutation({ mutationFn: ({ variables }: { variables: { serviceId: string; data: unknown } }) => servicePortalRepository.update(variables), invalidates }),
  transition: defineMutation({ mutationFn: ({ variables }: { variables: { orderId: string; toStatus: string } }) => servicePortalRepository.transition(variables), invalidates }),
  importPreview: defineMutation({ mutationFn: ({ variables }: { variables: { csv: string; fileName: string } }) => servicePortalRepository.importPreview(variables) }),
  importCommit: defineMutation({ mutationFn: ({ variables }: { variables: { csv: string; fileName: string; previewToken: string } }) => servicePortalRepository.importCommit(variables), invalidates }),
} });

