import { z } from "zod";

export const bcaSubmissionQueueStatusSchema = z.enum([
  "PENDING",
  "PROCESSING",
  "SUCCESS",
  "FAILED",
  "RETRY_WAIT",
  "MANUAL_REVIEW",
  "SKIPPED_EXEMPT",
]);
export type BcaSubmissionQueueStatus = z.infer<typeof bcaSubmissionQueueStatusSchema>;

export const bcaDateNormalizationPolicySchema = z.enum([
  "STRICT_WINDOW",
  "CLAMP_OUTBOUND_TO_WINDOW",
]);
export type BcaDateNormalizationPolicy = z.infer<typeof bcaDateNormalizationPolicySchema>;

export const bcaExemptionCategorySchema = z.enum([
  "PERMANENT_RESIDENT",
  "LEGAL_EXEMPTION",
  "STAFF_ON_DUTY",
  "OTHER_VERIFIED",
]);
export type BcaExemptionCategory = z.infer<typeof bcaExemptionCategorySchema>;

export const bcaExceptionApprovalStatusSchema = z.enum([
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "REVOKED",
]);
export type BcaExceptionApprovalStatus = z.infer<typeof bcaExceptionApprovalStatusSchema>;

export const bcaDailyUsageSchema = z.object({
  dayYmd: z.string(),
  submittedCount: z.number().int().nonnegative(),
  inFlightCount: z.number().int().nonnegative(),
  dailyLimit: z.number().int().positive().nullable(),
  remainingCount: z.number().int().nonnegative().nullable(),
});

export const bcaSubmissionConfigSchema = z.object({
  tenantId: z.string(),
  hotelId: z.string(),
  dailySubmissionLimit: z.number().int().positive().nullable(),
  isUnlimited: z.boolean(),
  backlogProcessingEnabled: z.boolean(),
  dateNormalizationPolicy: bcaDateNormalizationPolicySchema,
  batchSize: z.number().int().min(1).max(200),
  maxConcurrency: z.number().int().min(1).max(5),
  rateLimitPerMinute: z.number().int().min(1).max(120),
  maxRetryAttempts: z.number().int().min(1).max(10),
  retryBaseDelaySeconds: z.number().int().min(5).max(3600),
  retryMaxDelaySeconds: z.number().int().min(5).max(86_400),
  timezone: z.string(),
  autoSubmitEnabled: z.boolean(),
  connectionStatus: z.string(),
  updatedAt: z.string().nullable(),
  usageToday: bcaDailyUsageSchema,
});
export type BcaSubmissionConfig = z.infer<typeof bcaSubmissionConfigSchema>;

export const patchBcaSubmissionConfigPayloadSchema = z.object({
  dailySubmissionLimit: z.number().int().min(1).max(100_000).nullable().optional(),
  backlogProcessingEnabled: z.boolean().optional(),
  dateNormalizationPolicy: bcaDateNormalizationPolicySchema.optional(),
  batchSize: z.number().int().min(1).max(200).optional(),
  maxConcurrency: z.number().int().min(1).max(5).optional(),
  rateLimitPerMinute: z.number().int().min(1).max(120).optional(),
  maxRetryAttempts: z.number().int().min(1).max(10).optional(),
  retryBaseDelaySeconds: z.number().int().min(5).max(3600).optional(),
  retryMaxDelaySeconds: z.number().int().min(5).max(86_400).optional(),
});
export type PatchBcaSubmissionConfigPayload = z.infer<
  typeof patchBcaSubmissionConfigPayloadSchema
>;

export const bcaSubmissionStatisticsSchema = z.object({
  tenantId: z.string(),
  hotelId: z.string(),
  dayYmd: z.string(),
  timezone: z.string(),
  dailyLimit: z.number().int().positive().nullable(),
  isUnlimited: z.boolean(),
  usedToday: z.number().int().nonnegative(),
  inFlightToday: z.number().int().nonnegative(),
  remainingToday: z.number().int().nonnegative().nullable(),
  quotaReached: z.boolean(),
  pendingCount: z.number().int().nonnegative(),
  retryWaitCount: z.number().int().nonnegative(),
  backlogCount: z.number().int().nonnegative(),
  processingCount: z.number().int().nonnegative(),
  successCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  manualReviewCount: z.number().int().nonnegative(),
  skippedExemptCount: z.number().int().nonnegative(),
  expiredWindowCount: z.number().int().nonnegative(),
  activeApprovedExceptionsCount: z.number().int().nonnegative(),
  pendingExceptionsCount: z.number().int().nonnegative(),
  autoSubmitEnabled: z.boolean(),
  backlogProcessingEnabled: z.boolean(),
  connectionStatus: z.string(),
  nextRetryAt: z.string().nullable(),
  lastSubmittedAt: z.string().nullable(),
});
export type BcaSubmissionStatistics = z.infer<typeof bcaSubmissionStatisticsSchema>;

export const bcaSubmissionExceptionRefSchema = z.object({
  id: z.string(),
  maskedCccd: z.string(),
  exemptionCategory: bcaExemptionCategorySchema,
  approvalStatus: bcaExceptionApprovalStatusSchema,
  reason: z.string().optional(),
  approvedAt: z.string().nullable().optional(),
});

export const bcaSubmissionListItemSchema = z.object({
  id: z.string(),
  sourceStayId: z.string(),
  occupantId: z.string(),
  declarationId: z.string().nullable(),
  declarationKind: z.enum(["VIETNAMESE", "FOREIGN"]),
  guestName: z.string(),
  nationality: z.string().nullable(),
  roomNumber: z.string(),
  reservationCode: z.string(),
  stayStatus: z.string(),
  originalCheckInAt: z.string(),
  originalCheckOutAt: z.string(),
  originalCheckInDayYmd: z.string(),
  withinBcaWindow: z.boolean(),
  submissionStatus: bcaSubmissionQueueStatusSchema,
  eligibilityWarningCode: z.string().nullable(),
  eligibilityWarningMessage: z.string().nullable(),
  attemptCount: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  nextRetryAt: z.string().nullable(),
  lastAttemptAt: z.string().nullable(),
  lastErrorCode: z.string().nullable(),
  lastError: z.string().nullable(),
  submittedDayYmd: z.string().nullable(),
  submittedAt: z.string().nullable(),
  reconciledAt: z.string().nullable(),
  reconciliationNote: z.string().nullable(),
  exception: bcaSubmissionExceptionRefSchema.nullable(),
  canRetry: z.boolean(),
  requiresAmbiguousConfirmation: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BcaSubmissionListItem = z.infer<typeof bcaSubmissionListItemSchema>;

export const bcaSubmissionsPageSchema = z.object({
  items: z.array(bcaSubmissionListItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  totalPages: z.number().int().positive(),
});
export type BcaSubmissionsPage = z.infer<typeof bcaSubmissionsPageSchema>;

export const bcaAuditLogEntrySchema = z.object({
  id: z.string(),
  eventType: z.string(),
  actorName: z.string().nullable(),
  previousStatus: z.string().nullable(),
  nextStatus: z.string().nullable(),
  reasonCode: z.string().nullable(),
  message: z.string().nullable(),
  traceId: z.string().nullable(),
  createdAt: z.string(),
});

export const bcaSubmissionDetailSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  hotelId: z.string(),
  sourceStayId: z.string(),
  occupantId: z.string(),
  declarationId: z.string().nullable(),
  declarationKind: z.enum(["VIETNAMESE", "FOREIGN"]),
  idempotencyKey: z.string(),
  guestName: z.string(),
  nationality: z.string().nullable(),
  roomNumber: z.string(),
  reservationCode: z.string(),
  stayStatus: z.string(),
  originalCheckInAt: z.string(),
  originalCheckOutAt: z.string(),
  stayCheckedInAt: z.string().nullable(),
  stayCheckedOutAt: z.string().nullable(),
  originalCheckInDayYmd: z.string(),
  withinBcaWindow: z.boolean(),
  acceptedWindow: z.array(z.string()),
  submissionStatus: bcaSubmissionQueueStatusSchema,
  eligibilityWarningCode: z.string().nullable(),
  eligibilityWarningMessage: z.string().nullable(),
  attemptCount: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  nextRetryAt: z.string().nullable(),
  lastAttemptAt: z.string().nullable(),
  lastErrorCode: z.string().nullable(),
  lastError: z.string().nullable(),
  outboundPayloadPreview: z.record(z.string(), z.unknown()).nullable(),
  submittedDayYmd: z.string().nullable(),
  submittedAt: z.string().nullable(),
  reconciledAt: z.string().nullable(),
  reconciledByName: z.string().nullable(),
  reconciliationNote: z.string().nullable(),
  exception: bcaSubmissionExceptionRefSchema.nullable(),
  auditLogs: z.array(bcaAuditLogEntrySchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BcaSubmissionDetail = z.infer<typeof bcaSubmissionDetailSchema>;

export const bcaRetryResponseSchema = z.object({
  id: z.string(),
  submissionStatus: bcaSubmissionQueueStatusSchema,
  dispatchedImmediately: z.boolean(),
  quotaReached: z.boolean().optional(),
  message: z.string(),
});
export type BcaRetryResponse = z.infer<typeof bcaRetryResponseSchema>;

export const bcaReconcileResponseSchema = z.object({
  id: z.string(),
  submissionStatus: bcaSubmissionQueueStatusSchema,
  reconciledAt: z.string().nullable(),
  reconciliationNote: z.string().nullable(),
});
export type BcaReconcileResponse = z.infer<typeof bcaReconcileResponseSchema>;

export const bcaCccdExceptionItemSchema = z.object({
  id: z.string(),
  maskedCccd: z.string(),
  keyVersion: z.number().int().positive(),
  exemptionCategory: bcaExemptionCategorySchema,
  reason: z.string(),
  approvalStatus: bcaExceptionApprovalStatusSchema,
  createdByName: z.string().nullable(),
  approvedByName: z.string().nullable(),
  approvedAt: z.string().nullable(),
  revokedByName: z.string().nullable(),
  revokedAt: z.string().nullable(),
  revokeReason: z.string().nullable(),
  expiresAt: z.string().nullable(),
  skippedCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BcaCccdExceptionItem = z.infer<typeof bcaCccdExceptionItemSchema>;

export const bcaCccdExceptionsPageSchema = z.object({
  items: z.array(bcaCccdExceptionItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  totalPages: z.number().int().positive(),
});
export type BcaCccdExceptionsPage = z.infer<typeof bcaCccdExceptionsPageSchema>;

export type ListBcaSubmissionsParams = {
  page?: number;
  limit?: number;
  status?: BcaSubmissionQueueStatus;
  expiredOnly?: boolean;
  q?: string;
};

export type ListBcaCccdExceptionsParams = {
  page?: number;
  limit?: number;
  approvalStatus?: BcaExceptionApprovalStatus;
};

export type CreateBcaCccdExceptionPayload = {
  cccd: string;
  exemptionCategory: BcaExemptionCategory;
  reason: string;
  expiresAt?: string | null;
  autoApprove?: boolean;
};

export const BCA_QUEUE_STATUS_META: Record<
  BcaSubmissionQueueStatus,
  { label: string; badgeClass: string }
> = {
  PENDING: {
    label: "Chờ gửi",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-700",
  },
  PROCESSING: {
    label: "Đang gửi",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
  },
  SUCCESS: {
    label: "Thành công",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  RETRY_WAIT: {
    label: "Chờ thử lại",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  FAILED: {
    label: "Thất bại",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-800",
  },
  MANUAL_REVIEW: {
    label: "Cần đối soát",
    badgeClass: "border-orange-200 bg-orange-50 text-orange-800",
  },
  SKIPPED_EXEMPT: {
    label: "Miễn khai báo",
    badgeClass: "border-teal-200 bg-teal-50 text-teal-800",
  },
};

export const BCA_EXEMPTION_CATEGORY_LABELS: Record<BcaExemptionCategory, string> = {
  PERMANENT_RESIDENT: "Thường trú tại cơ sở",
  LEGAL_EXEMPTION: "Miễn trừ theo quy định pháp luật",
  STAFF_ON_DUTY: "Nhân sự trực tại cơ sở",
  OTHER_VERIFIED: "Trường hợp đã xác minh khác",
};

export const BCA_APPROVAL_STATUS_META: Record<
  BcaExceptionApprovalStatus,
  { label: string; badgeClass: string }
> = {
  PENDING_APPROVAL: {
    label: "Chờ phê duyệt",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  APPROVED: {
    label: "Đang áp dụng",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  REJECTED: {
    label: "Đã từ chối",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-800",
  },
  REVOKED: {
    label: "Đã thu hồi",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

export const BCA_AUDIT_EVENT_LABELS: Record<string, string> = {
  CONFIG_UPDATED: "Cập nhật cấu hình",
  ENQUEUED: "Đưa vào hàng đợi",
  QUOTA_DEFERRED: "Hoãn do hết hạn mức ngày",
  ATTEMPT_STARTED: "Bắt đầu gửi",
  SUBMITTED: "Gửi thành công",
  FAILED_TRANSIENT: "Lỗi tạm thời — hẹn thử lại",
  FAILED_PERMANENT: "Từ chối / lỗi dữ liệu",
  AMBIGUOUS_HELD: "Chưa rõ kết quả — giữ đối soát",
  EXPIRED_WINDOW: "Ngoài khung ngày chấp nhận",
  RETRY_REQUESTED: "Yêu cầu gửi lại thủ công",
  MANUAL_RECONCILED: "Đối soát thủ công",
  SKIPPED_CCCD_EXCEPTION: "Bỏ qua theo ngoại lệ CCCD",
  EXCEPTION_CREATED: "Tạo ngoại lệ CCCD",
  EXCEPTION_APPROVED: "Phê duyệt ngoại lệ CCCD",
  EXCEPTION_REJECTED: "Từ chối ngoại lệ CCCD",
  EXCEPTION_REVOKED: "Thu hồi ngoại lệ CCCD",
};
