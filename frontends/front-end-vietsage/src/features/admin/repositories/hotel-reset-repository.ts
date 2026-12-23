import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type { HotelResetAction, HotelResetBackup } from "../types/admin-contract";

function resetPath(hotelId: string) {
  return `/api/admin/hotels/${encodeURIComponent(hotelId)}/operational-reset`;
}

export const hotelResetRepository = {
  async list(hotelId: string, signal?: AbortSignal) {
    const response = await requestInternalApiEnvelope<HotelResetBackup[]>(
      `${resetPath(hotelId)}/backups`, { method: "GET", signal },
    );
    return response.data;
  },
  async execute(hotelId: string, input: HotelResetAction) {
    let path = resetPath(hotelId);
    if (input.action !== "reset") {
      path += `/backups/${encodeURIComponent(input.backupId)}`;
      if (input.action === "restore") path += "/restore";
    }
    await requestInternalApiEnvelope(path, {
      method: input.action === "delete" ? "DELETE" : "POST",
      signal: AbortSignal.timeout(185_000),
    });
  },
};
