import { createResource, defineMutation, defineQuery } from "@dangminhdev04032005/query-resource";
import { marketplaceAdminRepository } from "./repository";
import type { MarketplaceTenantListQuery } from "./types";

const invalidates = [
  { type: "query", operation: "data" },
  { type: "query", operation: "tenants" },
  { type: "query", operation: "tenant" },
] as const;
export const marketplaceAdminResource = createResource<Record<string, never>>()({
  namespace: ["vietsage"],
  name: "marketplace-admin",
  scopeKey: () => [],
  queries: {
    data: defineQuery({ inputKey: () => [], queryFn: () => marketplaceAdminRepository.data() }),
    tenants: defineQuery({
      inputKey: (input: MarketplaceTenantListQuery) => [input],
      queryFn: ({ input, signal }: { input: MarketplaceTenantListQuery; signal: AbortSignal }) =>
        marketplaceAdminRepository.tenants(input, signal),
    }),
    tenant: defineQuery({
      inputKey: (input: string) => [input],
      queryFn: ({ input, signal }: { input: string; signal: AbortSignal }) =>
        marketplaceAdminRepository.tenant(input, signal),
    }),
  },
  mutations: {
    mutate: defineMutation({ mutationFn: ({ variables }: { variables: Parameters<typeof marketplaceAdminRepository.mutate>[0] }) => marketplaceAdminRepository.mutate(variables), invalidates }),
    deleteCategory: defineMutation({
      mutationFn: ({ variables }: { variables: string }) =>
        marketplaceAdminRepository.mutate({ action: "deleteCategory", id: variables }),
      invalidates,
    }),
    previewImport: defineMutation({
      mutationFn: ({ variables }: { variables: { spreadsheetUrl: string } }) => marketplaceAdminRepository.previewImport(variables.spreadsheetUrl),
    }),
    commitImport: defineMutation({
      mutationFn: ({ variables }: { variables: { spreadsheetUrl: string; expectedHash: string } }) =>
        marketplaceAdminRepository.commitImport(variables.spreadsheetUrl, variables.expectedHash),
      invalidates,
    }),
  },
});
