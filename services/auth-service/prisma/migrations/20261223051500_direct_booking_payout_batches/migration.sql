-- CreateEnum
CREATE TYPE "DirectBookingPayoutBatchStatus" AS ENUM ('REQUESTED', 'PAID', 'CANCELLED');

-- AlterTable
ALTER TABLE "DirectBookingHold" ADD COLUMN     "payoutBatchId" TEXT;

-- AlterTable
ALTER TABLE "HotelDirectBookingConfig" ADD COLUMN     "payoutAccountName" VARCHAR(120),
ADD COLUMN     "payoutAccountNumber" VARCHAR(40),
ADD COLUMN     "payoutBankCode" VARCHAR(32);

-- CreateTable
CREATE TABLE "DirectBookingPayoutBatch" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(48) NOT NULL,
    "hotelId" TEXT NOT NULL,
    "environment" VARCHAR(24) NOT NULL,
    "status" "DirectBookingPayoutBatchStatus" NOT NULL DEFAULT 'REQUESTED',
    "source" VARCHAR(24) NOT NULL DEFAULT 'HOTEL_REQUEST',
    "periodMonth" VARCHAR(7),
    "totalAmount" INTEGER NOT NULL,
    "holdCount" INTEGER NOT NULL,
    "payoutBankCode" VARCHAR(32),
    "payoutAccountNumber" VARCHAR(40),
    "payoutAccountName" VARCHAR(120),
    "requestedBy" VARCHAR(80),
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "paidBy" VARCHAR(80),
    "bankReference" VARCHAR(120),
    "note" VARCHAR(500),
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" VARCHAR(80),
    "cancelReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DirectBookingPayoutBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DirectBookingPayoutBatch_code_key" ON "DirectBookingPayoutBatch"("code");

-- CreateIndex
CREATE INDEX "DirectBookingPayoutBatch_environment_status_requestedAt_idx" ON "DirectBookingPayoutBatch"("environment", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "DirectBookingPayoutBatch_environment_hotelId_status_request_idx" ON "DirectBookingPayoutBatch"("environment", "hotelId", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "DirectBookingPayoutBatch_environment_status_paidAt_idx" ON "DirectBookingPayoutBatch"("environment", "status", "paidAt");

-- CreateIndex
CREATE INDEX "DirectBookingHold_environment_hotelId_status_settledAt_payo_idx" ON "DirectBookingHold"("environment", "hotelId", "status", "settledAt", "payoutBatchId", "paidAt");

-- CreateIndex
CREATE INDEX "DirectBookingHold_payoutBatchId_idx" ON "DirectBookingHold"("payoutBatchId");

-- AddForeignKey
ALTER TABLE "DirectBookingHold" ADD CONSTRAINT "DirectBookingHold_payoutBatchId_fkey" FOREIGN KEY ("payoutBatchId") REFERENCES "DirectBookingPayoutBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectBookingPayoutBatch" ADD CONSTRAINT "DirectBookingPayoutBatch_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
