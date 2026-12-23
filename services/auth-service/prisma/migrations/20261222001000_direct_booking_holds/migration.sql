-- CreateTable
CREATE TABLE "DirectBookingPolicy" (
    "id" TEXT NOT NULL,
    "depositPercent" INTEGER NOT NULL DEFAULT 30,
    "holdMinutes" INTEGER NOT NULL DEFAULT 15,
    "bankCode" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DirectBookingPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DirectBookingHold" (
    "code" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "lookupTokenHash" TEXT NOT NULL,
    "guestPhone" TEXT NOT NULL,
    "guestEmail" TEXT,
    "checkInAt" TIMESTAMP(3) NOT NULL,
    "checkOutAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "totalAmount" INTEGER NOT NULL,
    "depositAmount" INTEGER NOT NULL,
    "depositPercent" INTEGER NOT NULL,
    "bankCode" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "paidAt" TIMESTAMP(3),
    "eventId" TEXT,
    "reference" TEXT,
    "settledAt" TIMESTAMP(3),
    "settledBy" TEXT,
    "settlementRef" TEXT,

    CONSTRAINT "DirectBookingHold_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "DirectBookingHoldRoom" (
    "id" TEXT NOT NULL,
    "holdCode" TEXT NOT NULL,
    "roomTypeId" TEXT NOT NULL,
    "roomId" TEXT,

    CONSTRAINT "DirectBookingHoldRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SePayEvent" (
    "id" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "code" TEXT,
    "amount" DECIMAL(16,0) NOT NULL,
    "reference" TEXT,
    "success" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SePayEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DirectBookingHold_idempotencyKey_key" ON "DirectBookingHold"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "DirectBookingHold_eventId_key" ON "DirectBookingHold"("eventId");

-- CreateIndex
CREATE INDEX "DirectBookingHold_hotelId_status_expiresAt_idx" ON "DirectBookingHold"("hotelId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "DirectBookingHold_environment_status_settledAt_hotelId_idx" ON "DirectBookingHold"("environment", "status", "settledAt", "hotelId");

-- CreateIndex
CREATE INDEX "DirectBookingHold_status_expiresAt_idx" ON "DirectBookingHold"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "DirectBookingHold_guestPhone_status_idx" ON "DirectBookingHold"("guestPhone", "status");

-- CreateIndex
CREATE INDEX "DirectBookingHold_guestEmail_status_idx" ON "DirectBookingHold"("guestEmail", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DirectBookingHold_environment_settlementRef_key" ON "DirectBookingHold"("environment", "settlementRef");

-- CreateIndex
CREATE INDEX "DirectBookingHoldRoom_holdCode_idx" ON "DirectBookingHoldRoom"("holdCode");

-- CreateIndex
CREATE INDEX "DirectBookingHoldRoom_roomTypeId_idx" ON "DirectBookingHoldRoom"("roomTypeId");

-- CreateIndex
CREATE INDEX "DirectBookingHoldRoom_roomId_idx" ON "DirectBookingHoldRoom"("roomId");

-- CreateIndex
CREATE INDEX "SePayEvent_environment_success_createdAt_idx" ON "SePayEvent"("environment", "success", "createdAt");

-- AddForeignKey
ALTER TABLE "DirectBookingHold" ADD CONSTRAINT "DirectBookingHold_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectBookingHoldRoom" ADD CONSTRAINT "DirectBookingHoldRoom_holdCode_fkey" FOREIGN KEY ("holdCode") REFERENCES "DirectBookingHold"("code") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DirectBookingPolicy" ADD CONSTRAINT "policy_terms" CHECK ("depositPercent" IN (30,50,100) AND "holdMinutes" BETWEEN 5 AND 30);
ALTER TABLE "DirectBookingHold" ADD CONSTRAINT "valid_deposit" CHECK ("depositAmount" > 0 AND "depositAmount" <= "totalAmount" AND "depositPercent" IN (30,50,100) AND "status" IN ('PENDING','PAID','EXPIRED','CANCELLED') AND ("settledAt" IS NULL OR ("status"='PAID' AND "settledBy" IS NOT NULL AND "settlementRef" IS NOT NULL)));
