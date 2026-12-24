ALTER TABLE "Reservation" ADD COLUMN "externalBookingCode" VARCHAR(120);

CREATE INDEX "Reservation_hotelId_externalBookingCode_idx"
ON "Reservation"("hotelId", "externalBookingCode");
