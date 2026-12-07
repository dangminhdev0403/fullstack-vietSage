-- Additive migration for VietSage Direct Booking consolidation (non-destructive, safe for production data)

-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DirectBookingPaymentMode') THEN
    CREATE TYPE "DirectBookingPaymentMode" AS ENUM ('PAY_AT_HOTEL', 'ONLINE_FULL');
  END IF;
END
$$;

-- AlterTable: RoomType (storefront display attributes)
ALTER TABLE "RoomType"
  ADD COLUMN IF NOT EXISTS "isListedOnline" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "description" TEXT,
  ADD COLUMN IF NOT EXISTS "areaSqm" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "bedType" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "bedCount" INTEGER,
  ADD COLUMN IF NOT EXISTS "hasSeaView" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "amenities" JSONB,
  ADD COLUMN IF NOT EXISTS "images" JSONB;

-- AlterTable: Reservation (direct booking channel, guest email, self-service lookup, idempotency)
ALTER TABLE "Reservation"
  ADD COLUMN IF NOT EXISTS "guestEmail" VARCHAR(160),
  ADD COLUMN IF NOT EXISTS "bookingChannel" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "lookupTokenHash" VARCHAR(128),
  ADD COLUMN IF NOT EXISTS "idempotencyKey" VARCHAR(120);

-- CreateTable: HotelDirectBookingConfig
CREATE TABLE IF NOT EXISTS "HotelDirectBookingConfig" (
  "hotelId" TEXT NOT NULL,
  "isPublished" BOOLEAN NOT NULL DEFAULT false,
  "slug" VARCHAR(120) NOT NULL,
  "displayName" VARCHAR(160),
  "city" VARCHAR(120),
  "address" VARCHAR(300),
  "description" TEXT,
  "starRating" DOUBLE PRECISION NOT NULL DEFAULT 4.0,
  "thumbnailUrl" VARCHAR(500),
  "galleryImages" JSONB,
  "hotlinePhone" VARCHAR(40),
  "cancellationPolicy" TEXT,
  "autoAssignRoom" BOOLEAN NOT NULL DEFAULT false,
  "paymentMode" "DirectBookingPaymentMode" NOT NULL DEFAULT 'PAY_AT_HOTEL',
  "maxRoomsPerBooking" INTEGER NOT NULL DEFAULT 3,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "HotelDirectBookingConfig_pkey" PRIMARY KEY ("hotelId")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "HotelDirectBookingConfig_slug_key" ON "HotelDirectBookingConfig"("slug");
CREATE INDEX IF NOT EXISTS "HotelDirectBookingConfig_isPublished_city_idx" ON "HotelDirectBookingConfig"("isPublished", "city");
CREATE UNIQUE INDEX IF NOT EXISTS "Reservation_idempotencyKey_key" ON "Reservation"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "Reservation_hotelId_bookingChannel_createdAt_idx" ON "Reservation"("hotelId", "bookingChannel", "createdAt");
CREATE INDEX IF NOT EXISTS "Reservation_lookupTokenHash_idx" ON "Reservation"("lookupTokenHash");
CREATE INDEX IF NOT EXISTS "Reservation_reservationCode_idx" ON "Reservation"("reservationCode");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'HotelDirectBookingConfig_hotelId_fkey'
  ) THEN
    ALTER TABLE "HotelDirectBookingConfig"
      ADD CONSTRAINT "HotelDirectBookingConfig_hotelId_fkey"
      FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;
