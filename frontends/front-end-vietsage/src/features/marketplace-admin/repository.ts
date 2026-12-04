import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type { MarketplaceAdminAction, MarketplaceAdminData, MarketplaceCategorySheetPreview, MarketplaceTenantListQuery, MarketplaceTenantPage, ServiceTenant } from "./types";

export const marketplaceAdminRepository = {
  data: async () => (await requestInternalApiEnvelope<MarketplaceAdminData>("/api/admin/marketplace?catalog=1", { method: "GET" })).data,
  tenants: async (query: MarketplaceTenantListQuery, signal: AbortSignal) => {
    const params = new URLSearchParams({ page: String(query.page), limit: String(query.limit), status: query.status });
    if (query.search) params.set("search", query.search);
    return (await requestInternalApiEnvelope<MarketplaceTenantPage>(`/api/admin/marketplace?${params}`, { method: "GET", signal })).data;
  },
  tenant: async (id: string, signal: AbortSignal) =>
    (await requestInternalApiEnvelope<ServiceTenant>(`/api/admin/marketplace?tenantId=${encodeURIComponent(id)}`, { method: "GET", signal })).data,
  mutate: async (action: MarketplaceAdminAction) => (await requestInternalApiEnvelope<unknown>("/api/admin/marketplace", { method: "POST", body: action })).data,
  previewImport: async (spreadsheetUrl: string) =>
    (await requestInternalApiEnvelope<MarketplaceCategorySheetPreview>("/api/admin/marketplace", {
      method: "POST",
      body: { action: "previewImport", spreadsheetUrl },
    })).data,
  commitImport: async (spreadsheetUrl: string, expectedHash: string) =>
    (await requestInternalApiEnvelope<{ summary: { creates: number; updates: number; unchanged: number; errors: number } }>("/api/admin/marketplace", {
      method: "POST",
      body: { action: "commitImport", spreadsheetUrl, expectedHash },
    })).data,
};
