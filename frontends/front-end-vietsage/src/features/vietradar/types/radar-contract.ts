import type { components, paths } from "@/generated/openapi/v1";

export type RadarLead = components["schemas"]["VietRadarLeadDto"];
export type RadarLeadPage = components["schemas"]["VietRadarLeadPageDto"];
export type RadarCommand =
  paths["/vietradar/leads/{id}"]["patch"]["requestBody"]["content"]["application/json"];
export type RadarFilters = {
  q: string;
  market: string;
  businessStatus: string;
  firstSeenFrom: string;
  firstSeenTo: string;
  batchId: string;
  page: number;
  limit: number;
};
export type RadarScope = { userId: string; role: string; canManage?: boolean };
export type RadarChange = { id: string; body: RadarCommand };
