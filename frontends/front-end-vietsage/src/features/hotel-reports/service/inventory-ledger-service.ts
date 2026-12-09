import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";
import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpClient, type HttpMethod } from "@/core/http/http-client";

const client = new HttpClient({ baseUrl: getBackendApiBaseUrl() });

export type InventoryLedgerBackendQuery = {
  from?: string;
  to?: string;
  itemId?: string;
  type?: string;
  includeInactive?: string;
  includeAllLedgers?: string;
  periodMonth?: string;
};

export async function requestInventoryLedgerBackend(
  hotelId: string,
  accessToken: string,
  options: {
    method: HttpMethod;
    suffix?: string;
    query?: InventoryLedgerBackendQuery;
    body?: unknown;
  },
): Promise<unknown> {
  const response = await client.request({
    method: options.method,
    path: `/hotels/${encodeURIComponent(hotelId)}/reports/inventory-ledger${options.suffix ?? ""}`,
    query: options.query,
    body: options.body,
    accessToken,
  });
  return unwrapApiEnvelope(response).data;
}
