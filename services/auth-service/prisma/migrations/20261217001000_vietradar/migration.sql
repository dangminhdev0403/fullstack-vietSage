BEGIN;

-- CreateTable
CREATE TABLE "VietRadarBatch" (
    "id" TEXT NOT NULL,
    "release" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sourceCount" INTEGER NOT NULL,
    "newCount" INTEGER NOT NULL DEFAULT 0,
    "deliveryState" TEXT NOT NULL DEFAULT 'PREVIEW',
    "destinationHash" TEXT,
    "messageId" TEXT,
    "lastError" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VietRadarBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VietRadarLead" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "overtureId" TEXT NOT NULL,
    "market" TEXT NOT NULL,
    "hotelName" TEXT NOT NULL,
    "address" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "firstSeen" DATE NOT NULL,
    "roomCount" INTEGER,
    "roomCountSourceUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "assigneeId" TEXT,
    "assigneeName" TEXT,
    "notes" TEXT,
    "nextFollowUpAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VietRadarLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VietRadarActivity" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "notes" TEXT,
    "nextFollowUpAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VietRadarActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VietRadarBatch_release_key" ON "VietRadarBatch"("release");

-- CreateIndex
CREATE UNIQUE INDEX "VietRadarBatch_jobId_key" ON "VietRadarBatch"("jobId");

-- CreateIndex
CREATE INDEX "VietRadarBatch_deliveryState_dueAt_idx" ON "VietRadarBatch"("deliveryState", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "VietRadarLead_overtureId_key" ON "VietRadarLead"("overtureId");

-- CreateIndex
CREATE INDEX "VietRadarLead_firstSeen_id_idx" ON "VietRadarLead"("firstSeen", "id");

-- CreateIndex
CREATE INDEX "VietRadarLead_batchId_firstSeen_id_idx" ON "VietRadarLead"("batchId", "firstSeen", "id");

-- CreateIndex
CREATE INDEX "VietRadarLead_status_firstSeen_id_idx" ON "VietRadarLead"("status", "firstSeen", "id");

-- CreateIndex
CREATE INDEX "VietRadarLead_market_firstSeen_id_idx" ON "VietRadarLead"("market", "firstSeen", "id");

-- CreateIndex
CREATE INDEX "VietRadarActivity_leadId_createdAt_idx" ON "VietRadarActivity"("leadId", "createdAt");

-- AddForeignKey
ALTER TABLE "VietRadarLead" ADD CONSTRAINT "VietRadarLead_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "VietRadarBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VietRadarActivity" ADD CONSTRAINT "VietRadarActivity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "VietRadarLead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A conflicting custom role must never acquire platform access.
INSERT INTO "Role" ("id", "code", "name", "description", "status", "type", "createdAt", "updatedAt")
VALUES ('role_' || md5('PLATFORM_SALES'), 'PLATFORM_SALES', 'Kinh doanh VietSage',
        'Tiếp nhận và chăm sóc khách hàng tiềm năng VietRadar', 'ACTIVE', 'SYSTEM_TEMPLATE', NOW(), NOW());

INSERT INTO "Permission" ("id", "method", "moduleKey", "path", "description", "createdAt", "updatedAt")
SELECT 'bp_' || md5(p.code), 'OPTIONS', 'platform-radar', p.code, p.description, NOW(), NOW()
FROM (VALUES
  ('platform.radar.view', 'Xem khách hàng tiềm năng VietRadar'),
  ('platform.radar.manage', 'Nhận và cập nhật khách hàng tiềm năng VietRadar')
) AS p(code, description)
ON CONFLICT ("method", "path") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT 'rp_' || md5(r."id" || ':' || p."id"), r."id", p."id"
FROM "Role" r CROSS JOIN "Permission" p
WHERE r."code" IN ('PLATFORM_SALES', 'SUPER_ADMIN') AND r."type" = 'SYSTEM_TEMPLATE'
  AND p."method" = 'OPTIONS' AND p."path" IN ('platform.radar.view', 'platform.radar.manage')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

COMMIT;
