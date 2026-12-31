import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type { BillingPage, FolioListItem, FolioStatus } from "../types/billing-contract";

export type FolioListInput = Readonly<{
  page: number;
  limit: number;
  q?: string;
  exactStatus?: FolioStatus;
}>;

export const folioListRepository = {
  async list(
    hotelId: string,
    input: FolioListInput,
    signal?: AbortSignal,
  ): Promise<BillingPage<FolioListItem>> {
    const params = new URLSearchParams({
      page: String(input.page),
      limit: String(input.limit),
      includeSummary: "false",
    });
    if (input.q?.trim()) params.set("q", input.q.trim());
    if (input.exactStatus) params.set("exactStatus", input.exactStatus);

    const response = await requestInternalApiEnvelope<BillingPage<FolioListItem>>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/billing/folios?${params}`,
      { method: "GET", signal },
    );
    return response.data;
  },
};
