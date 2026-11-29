-- CreateEnum
CREATE TYPE "ScannerAuthTicketPurpose" AS ENUM ('DESKTOP_EXCHANGE', 'WEB_RESTORE');

-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN "scannerClient" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AuthSession" ADD COLUMN "scannerTrustedAt" TIMESTAMP(3);
ALTER TABLE "AuthSession" ADD COLUMN "sourceScannerSessionId" VARCHAR(64);

-- CreateTable
CREATE TABLE "ScannerAuthTicket" (
    "id" TEXT NOT NULL,
    "ticketHash" VARCHAR(255) NOT NULL,
    "purpose" "ScannerAuthTicketPurpose" NOT NULL,
    "challenge" VARCHAR(255),
    "sourceSessionId" VARCHAR(64),
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScannerAuthTicket_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ScannerAuthTicket_ticketHash_key" ON "ScannerAuthTicket"("ticketHash");

-- CreateIndex
CREATE INDEX "ScannerAuthTicket_userId_idx" ON "ScannerAuthTicket"("userId");

-- CreateIndex
CREATE INDEX "ScannerAuthTicket_ticketHash_purpose_idx" ON "ScannerAuthTicket"("ticketHash", "purpose");

-- CreateIndex
CREATE INDEX "ScannerAuthTicket_expiresAt_consumedAt_idx" ON "ScannerAuthTicket"("expiresAt", "consumedAt");

-- CreateIndex
CREATE INDEX "ScannerAuthTicket_sourceSessionId_idx" ON "ScannerAuthTicket"("sourceSessionId");

-- CreateIndex
CREATE INDEX "AuthSession_sourceScannerSessionId_idx" ON "AuthSession"("sourceScannerSessionId");

-- AddForeignKey
ALTER TABLE "ScannerAuthTicket" ADD CONSTRAINT "ScannerAuthTicket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
