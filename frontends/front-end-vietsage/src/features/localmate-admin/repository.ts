import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type {
  CreateLocalMateGuideInput,
  CreatedLocalMateGuide,
  CreateLocalMateTourInput,
  LocalMateAdminData,
  LocalMateGuide,
  LocalMateDirectoryPage,
  LocalMateGuideDirectoryQuery,
  LocalMateGuideDirectoryStats,
  LocalMateTourDirectoryQuery,
  LocalMateTourDirectoryStats,
  LocalMateGuideSummary,
  LocalMateTourSummary,
  LocalMateOrder,
  LocalMateStatus,
  LocalMateTourKnowledge,
  MatchAiResponse,
  MatchLocalMateAiInput,
  UpdateLocalMateGuideInput,
  UpdateLocalMateTourInput,
  LocalMatePricingConfig,
} from "./types";

async function directory<T>(action: string, input: Record<string, string | number | undefined>, signal?: AbortSignal) {
  const params = new URLSearchParams({ action });
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return (await requestInternalApiEnvelope<T>(`/api/admin/localmate?${params}`, { method: "GET", signal })).data;
}

export const localMateAdminRepository = {
  guideDirectory: (input: LocalMateGuideDirectoryQuery, signal?: AbortSignal) =>
    directory<LocalMateDirectoryPage<LocalMateGuideSummary>>("guideDirectory", input, signal),
  tourDirectory: (input: LocalMateTourDirectoryQuery, signal?: AbortSignal) =>
    directory<LocalMateDirectoryPage<LocalMateTourSummary>>("tourDirectory", input, signal),
  guideDetail: (id: string, signal?: AbortSignal) =>
    directory<LocalMateGuide>("guideDetail", { id }, signal),
  tourDetail: (id: string, signal?: AbortSignal) =>
    directory<LocalMateTourKnowledge>("tourDetail", { id }, signal),
  guideDirectoryStats: (signal?: AbortSignal) =>
    directory<LocalMateGuideDirectoryStats>("guideDirectoryStats", {}, signal),
  tourDirectoryStats: (signal?: AbortSignal) =>
    directory<LocalMateTourDirectoryStats>("tourDirectoryStats", {}, signal),
  data: async () =>
    (await requestInternalApiEnvelope<LocalMateAdminData>("/api/admin/localmate", { method: "GET" })).data,

  guideOrders: async (guideId: string) =>
    (
      await requestInternalApiEnvelope<LocalMateOrder[]>(
        `/api/admin/localmate?guideId=${encodeURIComponent(guideId)}`,
        { method: "GET" },
      )
    ).data,


  createGuide: async (input: CreateLocalMateGuideInput) =>
    (
      await requestInternalApiEnvelope<CreatedLocalMateGuide>("/api/admin/localmate", {
        method: "POST",
        body: { action: "createGuide", input },
      })
    ).data,

  updateGuide: async (guideId: string, input: UpdateLocalMateGuideInput) =>
    (
      await requestInternalApiEnvelope<LocalMateGuide>("/api/admin/localmate", {
        method: "POST",
        body: { action: "updateGuide", guideId, input },
      })
    ).data,

  updateQualification: async (guideId: string, status: LocalMateStatus) =>
    (
      await requestInternalApiEnvelope<LocalMateGuide>("/api/admin/localmate", {
        method: "POST",
        body: { action: "updateQualification", guideId, status },
      })
    ).data,

  pairTelegram: async (guideId: string) =>
    (
      await requestInternalApiEnvelope<{
        pairingUrl: string;
        expiresAt: string;
        expiresInSeconds: number;
      }>("/api/admin/localmate", {
        method: "POST",
        body: { action: "pairTelegram", guideId },
      })
    ).data,

  disconnectTelegram: async (guideId: string) =>
    (
      await requestInternalApiEnvelope<{ disconnected: boolean; alreadyDisconnected: boolean }>(
        "/api/admin/localmate",
        {
          method: "POST",
          body: { action: "disconnectTelegram", guideId },
        },
      )
    ).data,

  createTour: async (input: CreateLocalMateTourInput) =>
    (
      await requestInternalApiEnvelope<LocalMateTourKnowledge>("/api/admin/localmate", {
        method: "POST",
        body: { action: "createTour", input },
      })
    ).data,

  updateTour: async (tourId: string, input: UpdateLocalMateTourInput) =>
    (
      await requestInternalApiEnvelope<LocalMateTourKnowledge>("/api/admin/localmate", {
        method: "POST",
        body: { action: "updateTour", tourId, input },
      })
    ).data,

  deleteTour: async (tourId: string) =>
    (
      await requestInternalApiEnvelope<{ success: boolean; message: string }>("/api/admin/localmate", {
        method: "POST",
        body: { action: "deleteTour", tourId },
      })
    ).data,

  matchAi: async (input: MatchLocalMateAiInput) =>
    (
      await requestInternalApiEnvelope<MatchAiResponse>("/api/admin/localmate", {
        method: "POST",
        body: { action: "matchAi", input },
      })
    ).data,

  pricingConfig: async () =>
    (
      await requestInternalApiEnvelope<LocalMatePricingConfig>(
        "/api/admin/localmate?action=pricingConfig",
        { method: "GET" },
      )
    ).data,

  updatePricingConfig: async (localMatePlatformFeeRate: number) =>
    (
      await requestInternalApiEnvelope<LocalMatePricingConfig>("/api/admin/localmate", {
        method: "POST",
        body: { action: "updatePricingConfig", localMatePlatformFeeRate },
      })
    ).data,
};

