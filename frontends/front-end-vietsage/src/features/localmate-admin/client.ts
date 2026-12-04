import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";
import { HttpClient } from "@/core/http/http-client";
import type {
  CreateLocalMateGuideInput,
  CreatedLocalMateGuide,
  CreateLocalMateTourInput,
  LocalMateGuide,
  LocalMateDirectoryPage,
  LocalMateGuideDirectoryStats,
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
  UpdateLocalMatePricingConfigInput,
} from "./types";


const http = new HttpClient({ baseUrl: getBackendApiBaseUrl() });

const call = async <T, B = unknown>(
  token: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: B,
) => unwrapApiEnvelope<T>(await http.request<unknown, B>({ method, path, accessToken: token, body })).data;

export const localMateAdminClient = {
  guideDirectory: (token: string, query: URLSearchParams) =>
    call<LocalMateDirectoryPage<LocalMateGuideSummary>>(token, "GET", `/localmate-admin/guides?${query}&summary=true`),
  guideDirectoryStats: (token: string) =>
    call<LocalMateGuideDirectoryStats>(token, "GET", "/localmate-admin/guide-directory/stats"),
  tourDirectory: (token: string, query: URLSearchParams) =>
    call<LocalMateDirectoryPage<LocalMateTourSummary>>(token, "GET", `/localmate-admin/knowledge/tour-directory?${query}`),
  tourDirectoryStats: (token: string) =>
    call<LocalMateTourDirectoryStats>(token, "GET", "/localmate-admin/knowledge/tour-directory/stats"),
  tourDetail: (token: string, id: string) =>
    call<LocalMateTourKnowledge>(token, "GET", `/localmate-admin/knowledge/tour-directory/${encodeURIComponent(id)}`),
  listGuides: (token: string, status?: LocalMateStatus) =>
    call<{ items: LocalMateGuide[]; total: number }>(
      token,
      "GET",
      status ? `/localmate-admin/guides?status=${status}` : "/localmate-admin/guides",
    ),

  getGuide: (token: string, guideId: string) =>
    call<LocalMateGuide>(token, "GET", `/localmate-admin/guides/${encodeURIComponent(guideId)}`),

  createGuide: (token: string, dto: CreateLocalMateGuideInput) =>
    call<CreatedLocalMateGuide, CreateLocalMateGuideInput>(
      token,
      "POST",
      "/localmate-admin/guides",
      dto,
    ),

  updateGuide: (token: string, guideId: string, dto: UpdateLocalMateGuideInput) =>
    call<LocalMateGuide, UpdateLocalMateGuideInput>(
      token,
      "PATCH",
      `/localmate-admin/guides/${guideId}`,
      dto,
    ),

  updateQualification: (token: string, guideId: string, status: LocalMateStatus) =>
    call<LocalMateGuide, { status: LocalMateStatus }>(
      token,
      "PATCH",
      `/localmate-admin/guides/${guideId}/qualification`,
      { status },
    ),

  pairTelegram: (token: string, guideId: string) =>
    call<{ pairingUrl: string; expiresAt: string; expiresInSeconds: number }>(
      token,
      "POST",
      `/localmate-admin/guides/${guideId}/telegram-pair`,
    ),

  disconnectTelegram: (token: string, guideId: string) =>
    call<{ disconnected: boolean; alreadyDisconnected: boolean }>(
      token,
      "POST",
      `/localmate-admin/guides/${guideId}/telegram-disconnect`,
    ),

  createTour: (token: string, dto: CreateLocalMateTourInput) =>
    call<LocalMateTourKnowledge, CreateLocalMateTourInput>(
      token,
      "POST",
      "/localmate-admin/knowledge/tours",
      dto,
    ),

  updateTour: (token: string, tourId: string, dto: UpdateLocalMateTourInput) =>
    call<LocalMateTourKnowledge, UpdateLocalMateTourInput>(
      token,
      "PATCH",
      `/localmate-admin/knowledge/tours/${tourId}`,
      dto,
    ),

  deleteTour: (token: string, tourId: string) =>
    call<{ success: boolean; message: string }>(
      token,
      "DELETE",
      `/localmate-admin/knowledge/tours/${tourId}`,
    ),

  listTours: (token: string, search?: string) =>
    call<LocalMateTourKnowledge[]>(
      token,
      "GET",
      `/localmate-admin/knowledge/tours?limit=50${search ? `&search=${encodeURIComponent(search)}` : ""}`,
    ),

  matchAi: (token: string, dto: MatchLocalMateAiInput) =>
    call<MatchAiResponse, MatchLocalMateAiInput>(
      token,
      "POST",
      "/localmate/ai/match",
      dto,
    ),

  listGuideOrders: (token: string, guideId: string) =>
    call<LocalMateOrder[]>(token, "GET", `/localmate-admin/guides/${guideId}/orders`),

  getPricingConfig: (token: string) =>
    call<LocalMatePricingConfig>(token, "GET", "/localmate-admin/pricing-config"),

  updatePricingConfig: (token: string, localMatePlatformFeeRate: number) =>
    call<LocalMatePricingConfig, UpdateLocalMatePricingConfigInput>(
      token,
      "PATCH",
      "/localmate-admin/pricing-config",
      { localMatePlatformFeeRate },
    ),
};

