import { z } from "zod";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import {
  bcaCccdExceptionItemSchema,
  bcaCccdExceptionsPageSchema,
  bcaReconcileResponseSchema,
  bcaRetryResponseSchema,
  bcaSubmissionConfigSchema,
  bcaSubmissionDetailSchema,
  bcaSubmissionsPageSchema,
  bcaSubmissionStatisticsSchema,
  patchBcaSubmissionConfigPayloadSchema,
  type BcaCccdExceptionItem,
  type BcaCccdExceptionsPage,
  type BcaReconcileResponse,
  type BcaRetryResponse,
  type BcaSubmissionConfig,
  type BcaSubmissionDetail,
  type BcaSubmissionsPage,
  type BcaSubmissionStatistics,
  type CreateBcaCccdExceptionPayload,
  type ListBcaCccdExceptionsParams,
  type ListBcaSubmissionsParams,
  type PatchBcaSubmissionConfigPayload,
} from "../types/bca-submission-contract";

function ownerKbttBasePath(hotelId: string) {
  return `/api/owner/hotels/${encodeURIComponent(hotelId)}/kbtt`;
}

export const bcaSubmissionRepository = {
  async getSubmissionConfig(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<BcaSubmissionConfig> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/submission-config`,
      { method: "GET", signal },
    );
    return bcaSubmissionConfigSchema.parse(payload.data);
  },
  async patchSubmissionConfig(
    hotelId: string,
    body: PatchBcaSubmissionConfigPayload,
  ): Promise<BcaSubmissionConfig> {
    const validated = patchBcaSubmissionConfigPayloadSchema.parse(body);
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/submission-config`,
      { method: "PATCH", body: validated },
    );
    return bcaSubmissionConfigSchema.parse(payload.data);
  },
  async getSubmissionStatistics(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<BcaSubmissionStatistics> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/submissions/statistics`,
      { method: "GET", signal },
    );
    return bcaSubmissionStatisticsSchema.parse(payload.data);
  },
  async listSubmissions(
    hotelId: string,
    params?: ListBcaSubmissionsParams,
    signal?: AbortSignal,
  ): Promise<BcaSubmissionsPage> {
    const query = new URLSearchParams({
      page: String(params?.page ?? 1),
      limit: String(params?.limit ?? 20),
    });
    if (params?.status) query.set("status", params.status);
    if (params?.expiredOnly) query.set("expiredOnly", "true");
    if (params?.q?.trim()) query.set("q", params.q.trim());
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/submissions?${query.toString()}`,
      { method: "GET", signal },
    );
    return bcaSubmissionsPageSchema.parse(payload.data);
  },
  async getSubmissionDetail(
    hotelId: string,
    id: string,
    signal?: AbortSignal,
  ): Promise<BcaSubmissionDetail> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/submissions/${encodeURIComponent(id)}`,
      { method: "GET", signal },
    );
    return bcaSubmissionDetailSchema.parse(payload.data);
  },
  async retrySubmission(
    hotelId: string,
    id: string,
    body?: { bypassDailyLimit?: boolean; confirmReconciledNotOnBca?: boolean; reason?: string },
  ): Promise<BcaRetryResponse> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/submissions/${encodeURIComponent(id)}/retry`,
      { method: "POST", body: body ?? {} },
    );
    return bcaRetryResponseSchema.parse(payload.data);
  },
  async reconcileSubmission(
    hotelId: string,
    id: string,
    body: { action: "MARK_SUBMITTED" | "DISMISS"; note: string },
  ): Promise<BcaReconcileResponse> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/submissions/${encodeURIComponent(id)}/reconcile`,
      { method: "POST", body },
    );
    return bcaReconcileResponseSchema.parse(payload.data);
  },
  async listCccdExceptions(
    hotelId: string,
    params?: ListBcaCccdExceptionsParams,
    signal?: AbortSignal,
  ): Promise<BcaCccdExceptionsPage> {
    const query = new URLSearchParams({
      page: String(params?.page ?? 1),
      limit: String(params?.limit ?? 20),
    });
    if (params?.approvalStatus) query.set("approvalStatus", params.approvalStatus);
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/cccd-exceptions?${query.toString()}`,
      { method: "GET", signal },
    );
    return bcaCccdExceptionsPageSchema.parse(payload.data);
  },
  async createCccdException(
    hotelId: string,
    body: CreateBcaCccdExceptionPayload,
  ): Promise<BcaCccdExceptionItem> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/cccd-exceptions`,
      { method: "POST", body },
    );
    return bcaCccdExceptionItemSchema.parse(payload.data);
  },
  async updateCccdExceptionApproval(
    hotelId: string,
    id: string,
    body: { approvalStatus: "APPROVED" | "REJECTED"; note?: string },
  ): Promise<BcaCccdExceptionItem> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/cccd-exceptions/${encodeURIComponent(id)}`,
      { method: "PATCH", body },
    );
    return bcaCccdExceptionItemSchema.parse(payload.data);
  },
  async revokeCccdException(
    hotelId: string,
    id: string,
    body?: { reason?: string },
  ): Promise<{ revoked: boolean; id: string; maskedCccd: string }> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${ownerKbttBasePath(hotelId)}/cccd-exceptions/${encodeURIComponent(id)}`,
      { method: "DELETE", body: body ?? {} },
    );
    return z
      .object({ revoked: z.boolean(), id: z.string(), maskedCccd: z.string() })
      .parse(payload.data);
  },
};
