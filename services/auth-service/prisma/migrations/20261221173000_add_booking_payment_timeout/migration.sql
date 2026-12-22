ALTER TYPE "ReservationStatus" ADD VALUE IF NOT EXISTS 'PAYMENT_EXPIRED';
ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "paymentExpiresAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Reservation_hotelId_status_paymentExpiresAt_idx" ON "Reservation"("hotelId", "status", "paymentExpiresAt");
