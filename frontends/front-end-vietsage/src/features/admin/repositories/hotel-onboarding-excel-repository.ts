import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type {
  OnboardingExcelCommitInput,
  OnboardingExcelCommitResponse,
  OnboardingExcelPreviewInput,
  OnboardingExcelPreviewResponse,
  OnboardingExcelTemplateResponse,
} from "../types/hotel-onboarding-excel-contract";

export const hotelOnboardingExcelRepository = {
  async downloadTemplate(): Promise<OnboardingExcelTemplateResponse> {
    const res = await requestInternalApiEnvelope<OnboardingExcelTemplateResponse>(
      "/api/admin/hotels/onboarding-excel/template",
      { method: "GET" },
    );
    return res.data;
  },

  async preview(input: OnboardingExcelPreviewInput): Promise<OnboardingExcelPreviewResponse> {
    const res = await requestInternalApiEnvelope<OnboardingExcelPreviewResponse>(
      "/api/admin/hotels/onboarding-excel/preview",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    return res.data;
  },

  async commit(input: OnboardingExcelCommitInput): Promise<OnboardingExcelCommitResponse> {
    const res = await requestInternalApiEnvelope<OnboardingExcelCommitResponse>(
      "/api/admin/hotels/onboarding-excel/commit",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    return res.data;
  },
};
