import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type {
  ReservationExcelCommit,
  ReservationExcelFile,
  ReservationExcelResponses,
} from "../types/reservation-excel-contract";

const path = (hotelId: string, operation: keyof ReservationExcelResponses) =>
  `/api/admin/hotels/${encodeURIComponent(hotelId)}/reservation-excel/${operation}`;

export const reservationExcelRepository = {
  async template(hotelId: string) {
    const result = await requestInternalApiEnvelope<ReservationExcelResponses["template"]>(
      path(hotelId, "template"), { method: "GET" },
    );
    return result.data;
  },
  async preview(hotelId: string, body: ReservationExcelFile) {
    const result = await requestInternalApiEnvelope<ReservationExcelResponses["preview"]>(
      path(hotelId, "preview"), { method: "POST", body },
    );
    return result.data;
  },
  async commit(hotelId: string, body: ReservationExcelCommit) {
    const result = await requestInternalApiEnvelope<ReservationExcelResponses["commit"]>(
      path(hotelId, "commit"), { method: "POST", body, signal: AbortSignal.timeout(58_000) },
    );
    return result.data;
  },
};
