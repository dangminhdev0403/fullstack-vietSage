import { z } from "zod";
import { isValidCalendarDate, validateVietnameseCccdStructure } from "./kbtt.schema";
import { normalizeCccd } from "../bca-cccd-exception.util";

export const bcaSubmissionQueueStatusSchema = z.enum([
  "PENDING",
  "PROCESSING",
  "SUCCESS",
  "FAILED",
  "RETRY_WAIT",
  "MANUAL_REVIEW",
  "SKIPPED_EXEMPT",
]);
export type BcaSubmissionQueueStatusDto = z.infer<typeof bcaSubmissionQueueStatusSchema>;

export const bcaDateNormalizationPolicySchema = z.enum([
  "STRICT_WINDOW",
  "CLAMP_OUTBOUND_TO_WINDOW",
]);
export type BcaDateNormalizationPolicyDto = z.infer<typeof bcaDateNormalizationPolicySchema>;

export const bcaExemptionCategorySchema = z.enum([
  "PERMANENT_RESIDENT",
  "LEGAL_EXEMPTION",
  "STAFF_ON_DUTY",
  "OTHER_VERIFIED",
]);
export type BcaExemptionCategoryDto = z.infer<typeof bcaExemptionCategorySchema>;

export const bcaExceptionApprovalStatusSchema = z.enum([
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "REVOKED",
]);
export type BcaExceptionApprovalStatusDto = z.infer<typeof bcaExceptionApprovalStatusSchema>;

export const DEFAULT_BCA_SUBMISSION_CONFIG = {
  dailySubmissionLimit: null as number | null,
  backlogProcessingEnabled: true,
  dateNormalizationPolicy: "STRICT_WINDOW" as BcaDateNormalizationPolicyDto,
  batchSize: 50,
  maxConcurrency: 1,
  rateLimitPerMinute: 30,
  maxRetryAttempts: 5,
  retryBaseDelaySeconds: 60,
  retryMaxDelaySeconds: 3600,
  timezone: "Asia/Ho_Chi_Minh" as const,
};

export const bcaRecordIdParamSchema = z.string().trim().min(1).max(128);

export const patchBcaSubmissionConfigSchema = z
  .object({
    dailySubmissionLimit: z
      .number()
      .int("Giới hạn gửi mỗi ngày phải là số nguyên dương.")
      .min(1, "Giới hạn gửi mỗi ngày tối thiểu là 1 hồ sơ.")
      .max(100_000, "Giới hạn gửi mỗi ngày không vượt quá 100.000 hồ sơ.")
      .nullable()
      .optional(),
    backlogProcessingEnabled: z.boolean().optional(),
    dateNormalizationPolicy: bcaDateNormalizationPolicySchema.optional(),
    batchSize: z.number().int().min(1).max(200).optional(),
    maxConcurrency: z.number().int().min(1).max(5).optional(),
    rateLimitPerMinute: z.number().int().min(1).max(120).optional(),
    maxRetryAttempts: z.number().int().min(1).max(10).optional(),
    retryBaseDelaySeconds: z.number().int().min(5).max(3600).optional(),
    retryMaxDelaySeconds: z.number().int().min(5).max(86_400).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      val.retryBaseDelaySeconds !== undefined &&
      val.retryMaxDelaySeconds !== undefined &&
      val.retryMaxDelaySeconds < val.retryBaseDelaySeconds
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["retryMaxDelaySeconds"],
        message: "Thời gian chờ tối đa phải lớn hơn hoặc bằng thời gian chờ cơ bản.",
      });
    }
  });
export type PatchBcaSubmissionConfigInput = z.infer<typeof patchBcaSubmissionConfigSchema>;

export const listBcaSubmissionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: bcaSubmissionQueueStatusSchema.optional(),
  warningCode: z.string().trim().max(64).optional(),
  expiredOnly: z
    .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
    .optional()
    .transform((v) => v === true || v === "true" || v === "1"),
  fromDate: z
    .string()
    .trim()
    .refine(isValidCalendarDate, "Ngày bắt đầu không hợp lệ (YYYY-MM-DD).")
    .optional(),
  toDate: z
    .string()
    .trim()
    .refine(isValidCalendarDate, "Ngày kết thúc không hợp lệ (YYYY-MM-DD).")
    .optional(),
  q: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});
export type ListBcaSubmissionsQuery = z.infer<typeof listBcaSubmissionsQuerySchema>;

export const retryBcaSubmissionBodySchema = z
  .object({
    bypassDailyLimit: z.boolean().optional().default(false),
    confirmReconciledNotOnBca: z.boolean().optional().default(false),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
export type RetryBcaSubmissionInput = z.infer<typeof retryBcaSubmissionBodySchema>;

export const reconcileBcaSubmissionBodySchema = z
  .object({
    action: z.enum(["MARK_SUBMITTED", "DISMISS"]),
    note: z
      .string({ message: "Vui lòng nhập ghi chú đối soát thủ công." })
      .trim()
      .min(3, "Ghi chú đối soát tối thiểu 3 ký tự.")
      .max(500, "Ghi chú đối soát tối đa 500 ký tự."),
  })
  .strict();
export type ReconcileBcaSubmissionInput = z.infer<typeof reconcileBcaSubmissionBodySchema>;

export const listBcaCccdExceptionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  approvalStatus: bcaExceptionApprovalStatusSchema.optional(),
});
export type ListBcaCccdExceptionsQuery = z.infer<typeof listBcaCccdExceptionsQuerySchema>;

export const createBcaCccdExceptionSchema = z
  .object({
    cccd: z
      .string({ message: "Số CCCD là bắt buộc." })
      .trim()
      .min(12, "CCCD phải có đúng 12 chữ số.")
      .max(24, "CCCD không hợp lệ.")
      .transform(normalizeCccd)
      .superRefine((val, ctx) => {
        const result = validateVietnameseCccdStructure(val);
        if (!result.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: result.reason,
          });
        }
      }),
    exemptionCategory: bcaExemptionCategorySchema,
    reason: z
      .string({ message: "Lý do miễn trừ là bắt buộc." })
      .trim()
      .min(5, "Vui lòng mô tả rõ cơ sở miễn trừ (tối thiểu 5 ký tự).")
      .max(500, "Lý do miễn trừ tối đa 500 ký tự."),
    expiresAt: z
      .string()
      .datetime({ offset: true, message: "Ngày hết hạn không đúng định dạng thời gian hợp lệ." })
      .nullable()
      .optional(),
    autoApprove: z.boolean().optional().default(false),
  })
  .strict();
export type CreateBcaCccdExceptionInput = z.infer<typeof createBcaCccdExceptionSchema>;

export const updateBcaCccdExceptionApprovalSchema = z
  .object({
    approvalStatus: z.enum(["APPROVED", "REJECTED"]),
    note: z.string().trim().max(300).optional(),
  })
  .strict();
export type UpdateBcaCccdExceptionApprovalInput = z.infer<
  typeof updateBcaCccdExceptionApprovalSchema
>;

export const revokeBcaCccdExceptionSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
export type RevokeBcaCccdExceptionInput = z.infer<typeof revokeBcaCccdExceptionSchema>;

// OpenAPI JSON Schemas
export const bcaSubmissionConfigOpenApiSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "tenantId",
    "hotelId",
    "dailySubmissionLimit",
    "isUnlimited",
    "backlogProcessingEnabled",
    "dateNormalizationPolicy",
    "batchSize",
    "maxConcurrency",
    "rateLimitPerMinute",
    "maxRetryAttempts",
    "retryBaseDelaySeconds",
    "retryMaxDelaySeconds",
    "timezone",
    "autoSubmitEnabled",
    "connectionStatus",
    "updatedAt",
    "usageToday",
  ],
  properties: {
    tenantId: { type: "string" },
    hotelId: { type: "string" },
    dailySubmissionLimit: { type: "integer", nullable: true, minimum: 1 },
    isUnlimited: { type: "boolean" },
    backlogProcessingEnabled: { type: "boolean" },
    dateNormalizationPolicy: {
      type: "string",
      enum: ["STRICT_WINDOW", "CLAMP_OUTBOUND_TO_WINDOW"],
    },
    batchSize: { type: "integer", minimum: 1, maximum: 200 },
    maxConcurrency: { type: "integer", minimum: 1, maximum: 5 },
    rateLimitPerMinute: { type: "integer", minimum: 1, maximum: 120 },
    maxRetryAttempts: { type: "integer", minimum: 1, maximum: 10 },
    retryBaseDelaySeconds: { type: "integer", minimum: 5, maximum: 3600 },
    retryMaxDelaySeconds: { type: "integer", minimum: 5, maximum: 86400 },
    timezone: { type: "string" },
    autoSubmitEnabled: { type: "boolean" },
    connectionStatus: { type: "string" },
    updatedAt: { type: "string", format: "date-time", nullable: true },
    usageToday: {
      type: "object",
      additionalProperties: false,
      required: ["dayYmd", "submittedCount", "inFlightCount", "dailyLimit", "remainingCount"],
      properties: {
        dayYmd: { type: "string" },
        submittedCount: { type: "integer", minimum: 0 },
        inFlightCount: { type: "integer", minimum: 0 },
        dailyLimit: { type: "integer", nullable: true },
        remainingCount: { type: "integer", nullable: true },
      },
    },
  },
};

export const bcaSubmissionStatisticsOpenApiSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "tenantId",
    "hotelId",
    "dayYmd",
    "timezone",
    "dailyLimit",
    "isUnlimited",
    "usedToday",
    "inFlightToday",
    "remainingToday",
    "quotaReached",
    "pendingCount",
    "retryWaitCount",
    "backlogCount",
    "processingCount",
    "successCount",
    "failedCount",
    "manualReviewCount",
    "skippedExemptCount",
    "expiredWindowCount",
    "activeApprovedExceptionsCount",
    "pendingExceptionsCount",
    "autoSubmitEnabled",
    "backlogProcessingEnabled",
    "connectionStatus",
    "nextRetryAt",
    "lastSubmittedAt",
  ],
  properties: {
    tenantId: { type: "string" },
    hotelId: { type: "string" },
    dayYmd: { type: "string" },
    timezone: { type: "string" },
    dailyLimit: { type: "integer", nullable: true },
    isUnlimited: { type: "boolean" },
    usedToday: { type: "integer" },
    inFlightToday: { type: "integer" },
    remainingToday: { type: "integer", nullable: true },
    quotaReached: { type: "boolean" },
    pendingCount: { type: "integer" },
    retryWaitCount: { type: "integer" },
    backlogCount: { type: "integer" },
    processingCount: { type: "integer" },
    successCount: { type: "integer" },
    failedCount: { type: "integer" },
    manualReviewCount: { type: "integer" },
    skippedExemptCount: { type: "integer" },
    expiredWindowCount: { type: "integer" },
    activeApprovedExceptionsCount: { type: "integer" },
    pendingExceptionsCount: { type: "integer" },
    autoSubmitEnabled: { type: "boolean" },
    backlogProcessingEnabled: { type: "boolean" },
    connectionStatus: { type: "string" },
    nextRetryAt: { type: "string", format: "date-time", nullable: true },
    lastSubmittedAt: { type: "string", format: "date-time", nullable: true },
  },
};
