-- Consolidate hotel profile fields (hotlinePhone, province, area) onto Hotel
-- and remove redundant showcase fields from HotelDirectBookingConfig.

ALTER TABLE "Hotel"
  ADD COLUMN IF NOT EXISTS "hotlinePhone" VARCHAR(40);

-- Backfill existing direct-booking contact/location data onto Hotel when missing
UPDATE "Hotel" h
SET
  "hotlinePhone" = COALESCE(h."hotlinePhone", c."hotlinePhone"),
  "province" = COALESCE(h."province", LEFT(c."city", 80)),
  "area" = COALESCE(h."area", LEFT(c."address", 120))
FROM "HotelDirectBookingConfig" c
WHERE c."hotelId" = h."id";

DROP INDEX IF EXISTS "HotelDirectBookingConfig_isPublished_city_idx";

ALTER TABLE "HotelDirectBookingConfig"
  DROP COLUMN IF EXISTS "displayName",
  DROP COLUMN IF EXISTS "city",
  DROP COLUMN IF EXISTS "address",
  DROP COLUMN IF EXISTS "description",
  DROP COLUMN IF EXISTS "starRating",
  DROP COLUMN IF EXISTS "hotlinePhone",
  DROP COLUMN IF EXISTS "cancellationPolicy",
  DROP COLUMN IF EXISTS "maxRoomsPerBooking";

CREATE INDEX IF NOT EXISTS "HotelDirectBookingConfig_isPublished_idx"
  ON "HotelDirectBookingConfig"("isPublished");
