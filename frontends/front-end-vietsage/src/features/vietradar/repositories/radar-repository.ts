import { requestInternalApi } from "@/core/http/internal-api-client";
import type {
  RadarChange,
  RadarFilters,
  RadarLead,
  RadarLeadPage,
} from "../types/radar-contract";

const endpoint = "/api/vietradar/leads";

export const radarRepository = {
  list(filters: RadarFilters, signal?: AbortSignal) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== "") params.set(key, String(value));
    }
    return requestInternalApi<RadarLeadPage>(`${endpoint}?${params}`, {
      method: "GET",
      signal,
    });
  },
  change({ id, body }: RadarChange) {
    return requestInternalApi<RadarLead>(
      `${endpoint}/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body,
      },
    );
  },
};
