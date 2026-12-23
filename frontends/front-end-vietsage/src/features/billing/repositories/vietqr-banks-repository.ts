import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type { VietQrBankOption } from "../utils/vietqr-banks";

export const vietQrBanksRepository = {
  async list(signal?: AbortSignal): Promise<VietQrBankOption[]> {
    const { data } = await requestInternalApiEnvelope<{ items: VietQrBankOption[] }>(
      "/api/vietqr/banks",
      { method: "GET", signal },
    );
    return Array.isArray(data?.items) ? data.items : [];
  },
};
