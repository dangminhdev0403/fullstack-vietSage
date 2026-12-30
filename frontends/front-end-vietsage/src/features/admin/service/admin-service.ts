import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { HttpClient, type HttpQuery, type HttpMethod } from "@/core/http/http-client";
import { httpServer } from "@/core/http/http-server";
import type {
  HotelResetBackup,
  CreateHotelInput,
  Hotel,
  HotelListQuery,
  HotelsPage,
  TenantOption,
  TenantOwner,
  TenantOwnerCreateInput,
  TenantOwnerListQuery,
  TenantOwnerPage,
  TenantOwnerUpdateInput,
  UpdateHotelInput,
  HotelFeatureItem,
  UpdateHotelFeatureStatusPayload,
} from "@/features/admin/types/admin-contract";
import type {
  OnboardingExcelCommitInput,
  OnboardingExcelCommitResponse,
  OnboardingExcelPreviewInput,
  OnboardingExcelPreviewResponse,
  OnboardingExcelTemplateResponse,
} from "@/features/admin/types/hotel-onboarding-excel-contract";
import type {
  AdminHotelReportDetailQuery,
  AdminHotelReportDetailResponse,
  AdminHotelReportsOverviewQuery,
  AdminHotelReportsOverviewResponse,
} from "@/features/admin-hotel-reports/types/admin-hotel-reports-contract";
import { readServerSessionTokens } from "@/libs/server-session-tokens";
import type { ReservationExcelResponses } from "../types/reservation-excel-contract";

export type AdminServiceOptions = {
  baseUrl: string;
  timeoutMs?: number;
};

type TemporaryPasswordResult = {
  userId: string;
  temporaryPassword: string;
  resetAt: string;
};

export class AdminService {
  private readonly baseUrl: string;
  private readonly httpClient: HttpClient;

  constructor(options: AdminServiceOptions) {
    this.baseUrl = options.baseUrl;
    this.httpClient = new HttpClient({
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
    });
  }

  private async authenticatedRequest<TResponse, TBody = unknown>(options: {
    method: HttpMethod;
    path: string;
    body?: TBody;
    query?: HttpQuery;
    timeoutMs?: number;
    accessToken?: string;
  }): Promise<TResponse> {
    if (options.accessToken) {
      return this.httpClient.request<TResponse, TBody>({
        method: options.method,
        path: options.path,
        body: options.body,
        timeoutMs: options.timeoutMs,
        query: options.query,
        accessToken: options.accessToken,
      });
    }

    const tokens = await readServerSessionTokens();

    return httpServer.request<TResponse, TBody>(options.method, options.path, options.body, {
      baseUrl: this.baseUrl,
      query: options.query,
      accessToken: tokens.accessToken,
      timeoutMs: options.timeoutMs,
    });
  }

  async listTenantOwners(options: { query?: TenantOwnerListQuery; accessToken?: string } = {}): Promise<TenantOwnerPage> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: "/tenant-owners",
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
    });

    return unwrapApiEnvelope<TenantOwnerPage>(payload).data;
  }

  async requestReservationExcel<Operation extends keyof ReservationExcelResponses>(
    hotelId: string,
    operation: Operation,
    body?: unknown,
  ): Promise<ReservationExcelResponses[Operation]> {
    const payload = await this.authenticatedRequest<unknown>({
      method: operation === "template" ? "GET" : "POST",
      path: `/hotels/${encodeURIComponent(hotelId)}/reservations/excel/${operation}`,
      body,
      timeoutMs: operation === "commit" ? 52_000 : undefined,
    });
    return unwrapApiEnvelope<ReservationExcelResponses[Operation]>(payload).data;
  }

  async listTenantOptions(accessToken?: string): Promise<TenantOption[]> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: "/tenant-owners/tenant-options",
      accessToken,
    });

    return unwrapApiEnvelope<TenantOption[]>(payload).data;
  }

  async getTenantOwner(tenantOwnerId: string, accessToken?: string): Promise<TenantOwner> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: `/tenant-owners/${encodeURIComponent(tenantOwnerId)}`,
      accessToken,
    });

    return unwrapApiEnvelope<TenantOwner>(payload).data;
  }

  async createTenantOwner(body: TenantOwnerCreateInput, accessToken?: string): Promise<TenantOwner> {
    const payload = await this.authenticatedRequest<unknown, TenantOwnerCreateInput>({
      method: "POST",
      path: "/tenant-owners",
      body,
      accessToken,
    });

    return unwrapApiEnvelope<TenantOwner>(payload).data;
  }

  async updateTenantOwner(tenantOwnerId: string, body: TenantOwnerUpdateInput, accessToken?: string): Promise<TenantOwner> {
    const payload = await this.authenticatedRequest<unknown, TenantOwnerUpdateInput>({
      method: "PATCH",
      path: `/tenant-owners/${encodeURIComponent(tenantOwnerId)}`,
      body,
      accessToken,
    });

    return unwrapApiEnvelope<TenantOwner>(payload).data;
  }

  async resetTenantOwnerPassword(
    tenantOwnerId: string,
    accessToken?: string,
  ): Promise<TemporaryPasswordResult> {
    const payload = await this.authenticatedRequest<unknown, Record<string, never>>({
      method: "POST",
      path: `/tenant-owners/${encodeURIComponent(tenantOwnerId)}/reset-password`,
      body: {},
      accessToken,
    });

    return unwrapApiEnvelope<TemporaryPasswordResult>(payload).data;
  }

  async listHotels(options: { query?: HotelListQuery; accessToken?: string } = {}): Promise<HotelsPage> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: "/hotels",
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
    });

    return unwrapApiEnvelope<HotelsPage>(payload).data;
  }

  async createHotel(body: CreateHotelInput, accessToken?: string): Promise<Hotel> {
    const payload = await this.authenticatedRequest<unknown, CreateHotelInput>({
      method: "POST",
      path: "/hotels",
      body,
      accessToken,
    });

    return unwrapApiEnvelope<Hotel>(payload).data;
  }

  async getHotel(hotelId: string, accessToken?: string): Promise<Hotel> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: `/hotels/${encodeURIComponent(hotelId)}`,
      accessToken,
    });

    return unwrapApiEnvelope<Hotel>(payload).data;
  }

  async updateHotel(hotelId: string, body: UpdateHotelInput, accessToken?: string): Promise<Hotel> {
    const payload = await this.authenticatedRequest<unknown, UpdateHotelInput>({
      method: "PATCH",
      path: `/hotels/${encodeURIComponent(hotelId)}`,
      body,
      accessToken,
    });

    return unwrapApiEnvelope<Hotel>(payload).data;
  }

  async listHotelResetBackups(hotelId: string): Promise<HotelResetBackup[]> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: `/hotels/${encodeURIComponent(hotelId)}/operational-reset/backups`,
    });
    return unwrapApiEnvelope<HotelResetBackup[]>(payload).data;
  }

  async changeHotelResetBackup(hotelId: string, backupId: string, action: "restore" | "delete") {
    const path = `/hotels/${encodeURIComponent(hotelId)}/operational-reset/backups/${encodeURIComponent(backupId)}`;
    const payload = await this.authenticatedRequest<unknown>({
      method: action === "restore" ? "POST" : "DELETE",
      path: action === "restore" ? `${path}/restore` : path,
      timeoutMs: 180_000,
    });
    return unwrapApiEnvelope<{ id: string }>(payload).data;
  }

  async resetHotelOperationalData(
    hotelId: string,
    accessToken?: string,
  ): Promise<{ hotelId: string; operationalResetCount: number; remainingResets: number; message: string }> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "POST",
      path: `/hotels/${encodeURIComponent(hotelId)}/operational-reset`,
      timeoutMs: 180_000,
      accessToken,
    });

    return unwrapApiEnvelope<{
      hotelId: string;
      operationalResetCount: number;
      remainingResets: number;
      message: string;
    }>(payload).data;
  }

  async getHotelFeatures(hotelId: string, accessToken?: string): Promise<HotelFeatureItem[]> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: `/hotels/${encodeURIComponent(hotelId)}/features`,
      accessToken,
    });

    return unwrapApiEnvelope<HotelFeatureItem[]>(payload).data;
  }

  async setHotelFeatureStatus(
    hotelId: string,
    featureKey: string,
    body: UpdateHotelFeatureStatusPayload,
    accessToken?: string,
  ): Promise<HotelFeatureItem> {
    const payload = await this.authenticatedRequest<unknown, UpdateHotelFeatureStatusPayload>({
      method: "PUT",
      path: `/hotels/${encodeURIComponent(hotelId)}/features/${encodeURIComponent(featureKey)}`,
      body,
      accessToken,
    });

    return unwrapApiEnvelope<HotelFeatureItem>(payload).data;
  }

  async downloadHotelOnboardingExcelTemplate(
    accessToken?: string,
  ): Promise<OnboardingExcelTemplateResponse> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: "/hotels/onboarding-excel/template",
      accessToken,
    });

    return unwrapApiEnvelope<OnboardingExcelTemplateResponse>(payload).data;
  }

  async previewHotelOnboardingExcel(
    body: OnboardingExcelPreviewInput,
    accessToken?: string,
  ): Promise<OnboardingExcelPreviewResponse> {
    const payload = await this.authenticatedRequest<unknown, OnboardingExcelPreviewInput>({
      method: "POST",
      path: "/hotels/onboarding-excel/preview",
      body,
      accessToken,
    });

    return unwrapApiEnvelope<OnboardingExcelPreviewResponse>(payload).data;
  }

  async commitHotelOnboardingExcel(
    body: OnboardingExcelCommitInput,
    accessToken?: string,
  ): Promise<OnboardingExcelCommitResponse> {
    const payload = await this.authenticatedRequest<unknown, OnboardingExcelCommitInput>({
      method: "POST",
      path: "/hotels/onboarding-excel/commit",
      body,
      accessToken,
    });

    return unwrapApiEnvelope<OnboardingExcelCommitResponse>(payload).data;
  }

  async getAdminHotelReportsOverview(
    options: { query?: AdminHotelReportsOverviewQuery; accessToken?: string } = {},
  ): Promise<AdminHotelReportsOverviewResponse> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: "/admin/hotel-reports/overview",
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
    });

    return unwrapApiEnvelope<AdminHotelReportsOverviewResponse>(payload).data;
  }

  async getAdminHotelReportDetail(options: {
    hotelId: string;
    query?: AdminHotelReportDetailQuery;
    accessToken?: string;
  }): Promise<AdminHotelReportDetailResponse> {
    const payload = await this.authenticatedRequest<unknown>({
      method: "GET",
      path: `/admin/hotel-reports/${encodeURIComponent(options.hotelId)}`,
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
    });

    return unwrapApiEnvelope<AdminHotelReportDetailResponse>(payload).data;
  }
}

export function createAdminService(options: AdminServiceOptions): AdminService {
  return new AdminService(options);
}
