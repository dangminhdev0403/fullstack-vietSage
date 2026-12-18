-- CreateTable
CREATE TABLE "HotelResetBackup" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "restoredAt" TIMESTAMPTZ(3),
    "restoredBy" TEXT,
    "rowCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "HotelResetBackup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HotelResetBackupRow" (
    "backupId" TEXT NOT NULL,
    "tableName" TEXT NOT NULL,
    "rowId" TEXT NOT NULL,
    "data" JSONB NOT NULL,

    CONSTRAINT "HotelResetBackupRow_pkey" PRIMARY KEY ("backupId","tableName","rowId")
);

-- CreateIndex
CREATE INDEX "HotelResetBackup_hotelId_createdAt_idx" ON "HotelResetBackup"("hotelId", "createdAt");

-- CreateIndex
CREATE INDEX "HotelResetBackup_expiresAt_idx" ON "HotelResetBackup"("expiresAt");

-- AddForeignKey
ALTER TABLE "HotelResetBackup" ADD CONSTRAINT "HotelResetBackup_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotelResetBackupRow" ADD CONSTRAINT "HotelResetBackupRow_backupId_fkey" FOREIGN KEY ("backupId") REFERENCES "HotelResetBackup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- A restored stay already went through billing at its original check-in.
-- Only suppress the insert side effect for the exact archived row in this transaction.
CREATE FUNCTION is_restoring_guest_stay(stay "GuestStay") RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM "HotelResetBackup" b
    JOIN "HotelResetBackupRow" r ON r."backupId" = b.id
    WHERE b.id = current_setting('vietsage.restoring_backup', true)
      AND b."hotelId" = stay."hotelId" AND b."restoredAt" IS NOT NULL
      AND r."tableName" = 'GuestStay' AND r."rowId" = stay.id
      AND r.data = to_jsonb(stay)
  )
$$;

DROP TRIGGER "GuestStay_platform_usage_sync" ON "GuestStay";
CREATE TRIGGER "GuestStay_platform_usage_sync"
AFTER INSERT OR UPDATE OF "checkedInAt", "checkedOutAt" ON "GuestStay"
FOR EACH ROW
WHEN (COALESCE(current_setting('vietsage.restoring_backup', true), '') = ''
      OR NOT is_restoring_guest_stay(NEW))
EXECUTE FUNCTION sync_platform_usage_from_stay();
