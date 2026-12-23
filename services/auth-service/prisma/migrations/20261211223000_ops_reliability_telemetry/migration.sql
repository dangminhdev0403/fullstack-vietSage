-- CreateTable
CREATE TABLE "OpsIncidentCluster" (
    "id" TEXT NOT NULL,
    "fingerprint" VARCHAR(128) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    "severity" VARCHAR(8) NOT NULL,
    "classification" VARCHAR(48) NOT NULL,
    "flowKey" VARCHAR(80) NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "routeTemplate" VARCHAR(200) NOT NULL,
    "errorCode" VARCHAR(80) NOT NULL,
    "httpStatus" INTEGER,
    "releaseSha" VARCHAR(64) NOT NULL,
    "roleCode" VARCHAR(64) NOT NULL DEFAULT 'UNKNOWN',
    "primaryHotelId" VARCHAR(64),
    "affectedHotelIds" JSONB NOT NULL,
    "sampleRequestId" VARCHAR(128) NOT NULL,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
    "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshotJson" JSONB,
    "telegramChatId" VARCHAR(64),
    "telegramMessageId" VARCHAR(64),
    "lastAlertedAt" TIMESTAMP(3),
    "alertedCount" INTEGER NOT NULL DEFAULT 0,
    "alertDeliveryState" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "alertRevision" INTEGER NOT NULL DEFAULT 1,
    "alertDeliveredRevision" INTEGER NOT NULL DEFAULT 0,
    "alertAttemptCount" INTEGER NOT NULL DEFAULT 0,
    "alertNextRetryAt" TIMESTAMP(3),
    "alertClaimedAt" TIMESTAMP(3),
    "alertClaimToken" VARCHAR(64),
    "alertLastError" VARCHAR(160),
    "mutedUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpsIncidentCluster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpsTelemetryRollup" (
    "id" TEXT NOT NULL,
    "bucketStart" TIMESTAMP(3) NOT NULL,
    "releaseSha" VARCHAR(64) NOT NULL,
    "flowKey" VARCHAR(80) NOT NULL,
    "roleCode" VARCHAR(64) NOT NULL DEFAULT 'UNKNOWN',
    "hotelId" VARCHAR(64) NOT NULL,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "expected4xxCount" INTEGER NOT NULL DEFAULT 0,
    "server5xxCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpsTelemetryRollup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OpsIncidentCluster_fingerprint_key" ON "OpsIncidentCluster"("fingerprint");

-- CreateIndex
CREATE INDEX "OpsIncidentCluster_status_lastSeenAt_idx" ON "OpsIncidentCluster"("status", "lastSeenAt");

-- CreateIndex
CREATE INDEX "OpsIncidentCluster_slice_idx" ON "OpsIncidentCluster"("flowKey", "releaseSha", "roleCode");

-- CreateIndex
CREATE INDEX "OpsIncidentCluster_delivery_idx" ON "OpsIncidentCluster"("alertDeliveryState", "alertNextRetryAt");

-- CreateIndex
CREATE INDEX "OpsIncidentCluster_expiresAt_idx" ON "OpsIncidentCluster"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "OpsTelemetryRollup_slice_bucket_key" ON "OpsTelemetryRollup"("bucketStart", "releaseSha", "flowKey", "roleCode", "hotelId");

-- CreateIndex
CREATE INDEX "OpsTelemetryRollup_slice_lookup_idx" ON "OpsTelemetryRollup"("releaseSha", "flowKey", "roleCode", "bucketStart");

-- CreateIndex
CREATE INDEX "OpsTelemetryRollup_expiresAt_idx" ON "OpsTelemetryRollup"("expiresAt");
