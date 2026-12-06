-- CreateTable
CREATE TABLE IF NOT EXISTS "HotelRevenueDebtCarryover" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "accountKey" VARCHAR(160) NOT NULL,
    "sourceMonth" VARCHAR(7) NOT NULL,
    "targetMonth" VARCHAR(7) NOT NULL,
    "roomId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "notes" VARCHAR(500),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelRevenueDebtCarryover_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "HotelRevenueDebtCarryover_hotelId_accountKey_sourceMonth_key" ON "HotelRevenueDebtCarryover"("hotelId", "accountKey", "sourceMonth");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "HotelRevenueDebtCarryover_hotelId_sourceMonth_idx" ON "HotelRevenueDebtCarryover"("hotelId", "sourceMonth");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "HotelRevenueDebtCarryover_hotelId_targetMonth_idx" ON "HotelRevenueDebtCarryover"("hotelId", "targetMonth");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "HotelRevenueDebtCarryover_hotelId_accountKey_idx" ON "HotelRevenueDebtCarryover"("hotelId", "accountKey");

-- AddForeignKey
ALTER TABLE "HotelRevenueDebtCarryover" ADD CONSTRAINT "HotelRevenueDebtCarryover_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotelRevenueDebtCarryover" ADD CONSTRAINT "HotelRevenueDebtCarryover_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;
