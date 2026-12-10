-- CreateEnum
CREATE TYPE "ReservationPaymentCollect" AS ENUM ('PROPERTY', 'OTA');

-- AlterTable
ALTER TABLE "Reservation"
ADD COLUMN "paymentCollect" "ReservationPaymentCollect" NOT NULL DEFAULT 'PROPERTY',
ADD COLUMN "otaPrepaidAmount" DECIMAL(12,2);
