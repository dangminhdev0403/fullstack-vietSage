import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type { BillingPage, FolioListItem } from "../types/billing-contract";

export async function listGroupFolios(hotelId: string, groupKey: string, signal?: AbortSignal) {
  const params = new URLSearchParams();
  if (groupKey.startsWith("id:")) params.set("groupId", groupKey.slice(3));
  else params.set("groupCode", groupKey.slice(5));
  params.set("limit", "100");
  params.set("includeSummary", "false");

  const rows: FolioListItem[] = [];
  let page = 1;
  let pageCount: number;
  do {
    params.set("page", String(page));
    const response = await requestInternalApiEnvelope<BillingPage<FolioListItem>>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/folios?${params}`,
      { method: "GET", signal },
    );
    rows.push(...response.data.items);
    pageCount = Math.ceil(response.data.total / response.data.limit);
    page += 1;
  } while (page <= pageCount);

  return Array.from(new Map(rows.map((folio) => [folio.id, folio])).values());
}
