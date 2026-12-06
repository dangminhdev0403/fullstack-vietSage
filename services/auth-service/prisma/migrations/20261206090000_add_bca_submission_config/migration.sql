-- CreateEnum
CREATE TYPE "BcaSubmissionQueueStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'RETRY_WAIT', 'MANUAL_REVIEW', 'SKIPPED_EXEMPT');

-- CreateEnum
CREATE TYPE "BcaDateNormalizationPolicy" AS ENUM ('STRICT_WINDOW', 'CLAMP_OUTBOUND_TO_WINDOW');

-- CreateEnum
CREATE TYPE "BcaExemptionCategory" AS ENUM ('PERMANENT_RESIDENT', 'LEGAL_EXEMPTION', 'STAFF_ON_DUTY', 'OTHER_VERIFIED');

-- CreateEnum
CREATE TYPE "BcaExceptionApprovalStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "BcaAuditEventType" AS ENUM ('CONFIG_UPDATED', 'ENQUEUED', 'QUOTA_DEFERRED', 'ATTEMPT_STARTED', 'SUBMITTED', 'FAILED_TRANSIENT', 'FAILED_PERMANENT', 'AMBIGUOUS_HELD', 'EXPIRED_WINDOW', 'RETRY_REQUESTED', 'MANUAL_RECONCILED', 'SKIPPED_CCCD_EXCEPTION', 'EXCEPTION_CREATED', 'EXCEPTION_APPROVED', 'EXCEPTION_REJECTED', 'EXCEPTION_REVOKED');

-- CreateTable
CREATE TABLE "bca_submission_configs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "dailySubmissionLimit" INTEGER,
    "backlogProcessingEnabled" BOOLEAN NOT NULL DEFAULT true,
    "dateNormalizationPolicy" "BcaDateNormalizationPolicy" NOT NULL DEFAULT 'STRICT_WINDOW',
    "batchSize" INTEGER NOT NULL DEFAULT 50,
    "maxConcurrency" INTEGER NOT NULL DEFAULT 1,
    "rateLimitPerMinute" INTEGER NOT NULL DEFAULT 30,
    "maxRetryAttempts" INTEGER NOT NULL DEFAULT 5,
    "retryBaseDelaySeconds" INTEGER NOT NULL DEFAULT 60,
    "retryMaxDelaySeconds" INTEGER NOT NULL DEFAULT 3600,
    "timezone" VARCHAR(80) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bca_submission_configs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bca_submission_configs_daily_limit_check" CHECK ("dailySubmissionLimit" IS NULL OR "dailySubmissionLimit" >= 1),
    CONSTRAINT "bca_submission_configs_batch_size_check" CHECK ("batchSize" >= 1 AND "batchSize" <= 200),
    CONSTRAINT "bca_submission_configs_max_concurrency_check" CHECK ("maxConcurrency" >= 1 AND "maxConcurrency" <= 5),
    CONSTRAINT "bca_submission_configs_rate_limit_check" CHECK ("rateLimitPerMinute" >= 1 AND "rateLimitPerMinute" <= 120),
    CONSTRAINT "bca_submission_configs_max_retry_check" CHECK ("maxRetryAttempts" >= 1 AND "maxRetryAttempts" <= 10),
    CONSTRAINT "bca_submission_configs_retry_base_check" CHECK ("retryBaseDelaySeconds" >= 5 AND "retryBaseDelaySeconds" <= 3600),
    CONSTRAINT "bca_submission_configs_retry_max_check" CHECK ("retryMaxDelaySeconds" >= "retryBaseDelaySeconds" AND "retryMaxDelaySeconds" <= 86400)
);

-- CreateTable
CREATE TABLE "bca_submission_queues" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "sourceStayId" TEXT NOT NULL,
    "occupantId" TEXT NOT NULL,
    "declarationId" TEXT,
    "declarationKind" "CitizenshipKind" NOT NULL,
    "idempotencyKey" VARCHAR(180) NOT NULL,
    "originalCheckInAt" TIMESTAMP(3) NOT NULL,
    "originalCheckOutAt" TIMESTAMP(3) NOT NULL,
    "submissionStatus" "BcaSubmissionQueueStatus" NOT NULL DEFAULT 'PENDING',
    "eligibilityWarningCode" VARCHAR(64),
    "eligibilityWarningMessage" VARCHAR(500),
    "exceptionId" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextRetryAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "lastErrorCode" VARCHAR(64),
    "lastError" VARCHAR(500),
    "outboundPayloadJson" JSONB,
    "submittedDayYmd" VARCHAR(10),
    "claimToken" VARCHAR(64),
    "leaseExpiresAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "reconciledAt" TIMESTAMP(3),
    "reconciledByUserId" TEXT,
    "reconciliationNote" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bca_submission_queues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bca_cccd_exceptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "cccdHmac" VARCHAR(64) NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "maskedCccd" VARCHAR(20) NOT NULL,
    "exemptionCategory" "BcaExemptionCategory" NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "approvalStatus" "BcaExceptionApprovalStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "createdByUserId" TEXT NOT NULL,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" VARCHAR(300),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bca_cccd_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bca_submission_audit_logs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "queueItemId" TEXT,
    "exceptionId" TEXT,
    "sourceStayId" TEXT,
    "occupantId" TEXT,
    "eventType" "BcaAuditEventType" NOT NULL,
    "actorUserId" TEXT,
    "previousStatus" VARCHAR(32),
    "nextStatus" VARCHAR(32),
    "reasonCode" VARCHAR(64),
    "message" VARCHAR(500),
    "metadataJson" JSONB,
    "traceId" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bca_submission_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bca_submission_configs_tenantId_key" ON "bca_submission_configs"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "bca_submission_configs_hotelId_key" ON "bca_submission_configs"("hotelId");

-- CreateIndex
CREATE UNIQUE INDEX "bca_submission_queues_idempotencyKey_key" ON "bca_submission_queues"("idempotencyKey");

-- CreateIndex
CREATE INDEX "bca_submission_queues_tenantId_submissionStatus_idx" ON "bca_submission_queues"("tenantId", "submissionStatus");

-- CreateIndex
CREATE INDEX "bca_submission_queues_tenantId_submissionStatus_originalChe_idx" ON "bca_submission_queues"("tenantId", "submissionStatus", "originalCheckInAt", "createdAt", "id");

-- CreateIndex
CREATE INDEX "bca_submission_queues_tenantId_nextRetryAt_idx" ON "bca_submission_queues"("tenantId", "nextRetryAt");

-- CreateIndex
CREATE INDEX "bca_submission_queues_tenantId_submittedDayYmd_submissionSt_idx" ON "bca_submission_queues"("tenantId", "submittedDayYmd", "submissionStatus");

-- CreateIndex
CREATE INDEX "bca_submission_queues_sourceStayId_idx" ON "bca_submission_queues"("sourceStayId");

-- CreateIndex
CREATE INDEX "bca_submission_queues_hotelId_occupantId_idx" ON "bca_submission_queues"("hotelId", "occupantId");

-- CreateIndex
CREATE INDEX "bca_submission_queues_declarationId_idx" ON "bca_submission_queues"("declarationId");

-- CreateIndex
CREATE INDEX "bca_submission_queues_submissionStatus_leaseExpiresAt_idx" ON "bca_submission_queues"("submissionStatus", "leaseExpiresAt");

-- CreateIndex
CREATE INDEX "bca_cccd_exceptions_tenantId_approvalStatus_idx" ON "bca_cccd_exceptions"("tenantId", "approvalStatus");

-- CreateIndex
CREATE INDEX "bca_cccd_exceptions_tenantId_cccdHmac_keyVersion_approvalSt_idx" ON "bca_cccd_exceptions"("tenantId", "cccdHmac", "keyVersion", "approvalStatus");

-- CreateIndex
CREATE INDEX "bca_cccd_exceptions_hotelId_approvalStatus_idx" ON "bca_cccd_exceptions"("hotelId", "approvalStatus");

-- Prevent duplicate active exceptions per tenant while preserving revoked/rejected history
CREATE UNIQUE INDEX "bca_cccd_exceptions_active_unique" ON "bca_cccd_exceptions"("tenantId", "cccdHmac", "keyVersion") WHERE "approvalStatus" IN ('PENDING_APPROVAL', 'APPROVED');

-- CreateIndex
CREATE INDEX "bca_submission_audit_logs_tenantId_createdAt_idx" ON "bca_submission_audit_logs"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "bca_submission_audit_logs_tenantId_eventType_createdAt_idx" ON "bca_submission_audit_logs"("tenantId", "eventType", "createdAt");

-- CreateIndex
CREATE INDEX "bca_submission_audit_logs_queueItemId_createdAt_idx" ON "bca_submission_audit_logs"("queueItemId", "createdAt");

-- CreateIndex
CREATE INDEX "bca_submission_audit_logs_sourceStayId_idx" ON "bca_submission_audit_logs"("sourceStayId");

-- AddForeignKey
ALTER TABLE "bca_submission_configs" ADD CONSTRAINT "bca_submission_configs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_configs" ADD CONSTRAINT "bca_submission_configs_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_configs" ADD CONSTRAINT "bca_submission_configs_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_queues" ADD CONSTRAINT "bca_submission_queues_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_queues" ADD CONSTRAINT "bca_submission_queues_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_queues" ADD CONSTRAINT "bca_submission_queues_sourceStayId_fkey" FOREIGN KEY ("sourceStayId") REFERENCES "GuestStay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_queues" ADD CONSTRAINT "bca_submission_queues_occupantId_fkey" FOREIGN KEY ("occupantId") REFERENCES "GuestStayOccupant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_queues" ADD CONSTRAINT "bca_submission_queues_declarationId_fkey" FOREIGN KEY ("declarationId") REFERENCES "KbttGuestDeclaration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_queues" ADD CONSTRAINT "bca_submission_queues_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "bca_cccd_exceptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_queues" ADD CONSTRAINT "bca_submission_queues_reconciledByUserId_fkey" FOREIGN KEY ("reconciledByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_cccd_exceptions" ADD CONSTRAINT "bca_cccd_exceptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_cccd_exceptions" ADD CONSTRAINT "bca_cccd_exceptions_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_cccd_exceptions" ADD CONSTRAINT "bca_cccd_exceptions_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_cccd_exceptions" ADD CONSTRAINT "bca_cccd_exceptions_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_cccd_exceptions" ADD CONSTRAINT "bca_cccd_exceptions_revokedByUserId_fkey" FOREIGN KEY ("revokedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_audit_logs" ADD CONSTRAINT "bca_submission_audit_logs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_audit_logs" ADD CONSTRAINT "bca_submission_audit_logs_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_audit_logs" ADD CONSTRAINT "bca_submission_audit_logs_queueItemId_fkey" FOREIGN KEY ("queueItemId") REFERENCES "bca_submission_queues"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_audit_logs" ADD CONSTRAINT "bca_submission_audit_logs_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "bca_cccd_exceptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bca_submission_audit_logs" ADD CONSTRAINT "bca_submission_audit_logs_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
