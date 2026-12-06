-- CreateTable
CREATE TABLE IF NOT EXISTS "HotelInventoryCategory" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelInventoryCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "HotelInventoryItem" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "categoryId" TEXT,
    "code" VARCHAR(60) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "unit" VARCHAR(40) NOT NULL,
    "category" VARCHAR(120) NOT NULL DEFAULT '',
    "defaultImportPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "defaultExportPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "minStockAlert" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelInventoryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "HotelInventoryOpeningBalance" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "periodMonth" VARCHAR(7) NOT NULL,
    "openingQty" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "openingAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelInventoryOpeningBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "HotelInventoryTransaction" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "recordDate" DATE NOT NULL,
    "voucherNo" VARCHAR(40),
    "voucherDate" DATE,
    "roomId" TEXT,
    "roomNumberSnapshot" VARCHAR(40),
    "description" VARCHAR(300) NOT NULL,
    "unitSnapshot" VARCHAR(40) NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "notes" VARCHAR(500),
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdByName" VARCHAR(120),
    "version" INTEGER NOT NULL DEFAULT 0,
    "voidedAt" TIMESTAMP(3),
    "voidReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelInventoryTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "HotelInventoryCategory_hotelId_sortOrder_idx" ON "HotelInventoryCategory"("hotelId", "sortOrder");
CREATE UNIQUE INDEX IF NOT EXISTS "HotelInventoryCategory_id_hotelId_key" ON "HotelInventoryCategory"("id", "hotelId");
CREATE UNIQUE INDEX IF NOT EXISTS "HotelInventoryCategory_hotelId_name_key" ON "HotelInventoryCategory"("hotelId", "name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "HotelInventoryItem_hotelId_isActive_sortOrder_idx" ON "HotelInventoryItem"("hotelId", "isActive", "sortOrder");
CREATE UNIQUE INDEX IF NOT EXISTS "HotelInventoryItem_id_hotelId_key" ON "HotelInventoryItem"("id", "hotelId");
CREATE UNIQUE INDEX IF NOT EXISTS "HotelInventoryItem_hotelId_code_key" ON "HotelInventoryItem"("hotelId", "code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "HotelInventoryOpeningBalance_hotelId_periodMonth_idx" ON "HotelInventoryOpeningBalance"("hotelId", "periodMonth");
CREATE UNIQUE INDEX IF NOT EXISTS "HotelInventoryOpeningBalance_hotelId_itemId_periodMonth_key" ON "HotelInventoryOpeningBalance"("hotelId", "itemId", "periodMonth");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "HotelInventoryTransaction_hotelId_itemId_recordDate_createdAt_idx" ON "HotelInventoryTransaction"("hotelId", "itemId", "recordDate", "createdAt");
CREATE INDEX IF NOT EXISTS "HotelInventoryTransaction_hotelId_recordDate_idx" ON "HotelInventoryTransaction"("hotelId", "recordDate");
CREATE UNIQUE INDEX IF NOT EXISTS "HotelInventoryTransaction_id_hotelId_key" ON "HotelInventoryTransaction"("id", "hotelId");
CREATE UNIQUE INDEX IF NOT EXISTS "HotelInventoryTransaction_hotelId_idempotencyKey_key" ON "HotelInventoryTransaction"("hotelId", "idempotencyKey");

-- AddForeignKey
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HotelInventoryCategory_hotelId_fkey') THEN
        ALTER TABLE "HotelInventoryCategory" ADD CONSTRAINT "HotelInventoryCategory_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HotelInventoryItem_hotelId_fkey') THEN
        ALTER TABLE "HotelInventoryItem" ADD CONSTRAINT "HotelInventoryItem_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HotelInventoryItem_categoryId_hotelId_fkey') THEN
        ALTER TABLE "HotelInventoryItem" ADD CONSTRAINT "HotelInventoryItem_categoryId_hotelId_fkey" FOREIGN KEY ("categoryId", "hotelId") REFERENCES "HotelInventoryCategory"("id", "hotelId") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HotelInventoryOpeningBalance_hotelId_fkey') THEN
        ALTER TABLE "HotelInventoryOpeningBalance" ADD CONSTRAINT "HotelInventoryOpeningBalance_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HotelInventoryOpeningBalance_itemId_hotelId_fkey') THEN
        ALTER TABLE "HotelInventoryOpeningBalance" ADD CONSTRAINT "HotelInventoryOpeningBalance_itemId_hotelId_fkey" FOREIGN KEY ("itemId", "hotelId") REFERENCES "HotelInventoryItem"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HotelInventoryTransaction_hotelId_fkey') THEN
        ALTER TABLE "HotelInventoryTransaction" ADD CONSTRAINT "HotelInventoryTransaction_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HotelInventoryTransaction_itemId_hotelId_fkey') THEN
        ALTER TABLE "HotelInventoryTransaction" ADD CONSTRAINT "HotelInventoryTransaction_itemId_hotelId_fkey" FOREIGN KEY ("itemId", "hotelId") REFERENCES "HotelInventoryItem"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'HotelInventoryTransaction_roomId_fkey') THEN
        ALTER TABLE "HotelInventoryTransaction" ADD CONSTRAINT "HotelInventoryTransaction_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
