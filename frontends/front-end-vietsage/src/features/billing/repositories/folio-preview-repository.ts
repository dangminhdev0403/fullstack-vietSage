import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type { BillingPage, FolioItem, FolioSummary } from "../types/billing-contract";

export const folioPreviewRepository = {
  async load(hotelId: string, folioId: string, signal?: AbortSignal) {
    const base = `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/folios/${encodeURIComponent(folioId)}`;
    const requestOptions = { method: "GET", signal } as const;
    const loadPage = async (page: number) => (
      await requestInternalApiEnvelope<BillingPage<FolioItem>>(`${base}/items?page=${page}&limit=100`, requestOptions)
    ).data;
    const [summary, firstPage] = await Promise.all([
      requestInternalApiEnvelope<FolioSummary>(`${base}/summary`, requestOptions),
      loadPage(1),
    ]);
    const rows = [...firstPage.items];
    const pageCount = Math.ceil(firstPage.total / firstPage.limit);
    for (let page = 2; page <= pageCount; page += 1) {
      rows.push(...(await loadPage(page)).items);
    }
    return { summary: summary.data, items: Array.from(new Map(rows.map((item) => [item.id, item])).values()) };
  },
};
