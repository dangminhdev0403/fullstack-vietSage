-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'StayBillingMode') THEN
    CREATE TYPE "StayBillingMode" AS ENUM ('NIGHTLY', 'HOURLY');
  END IF;
END $$;

-- AlterTable
ALTER TABLE "GuestStay"
ADD COLUMN IF NOT EXISTS "billingMode" "StayBillingMode" NOT NULL DEFAULT 'NIGHTLY',
ADD COLUMN IF NOT EXISTS "hourlyDurationHours" INTEGER;
