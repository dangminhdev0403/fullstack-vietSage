-- Existing orders keep their original amounts. Null lockAt uses the hotel policy.
ALTER TABLE "hotel_breakfast_configs"
  ADD COLUMN "preparationMinutes" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN "includePerGuest" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "includedValue" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "guest_breakfast_orders"
  ADD COLUMN "lockAt" TIMESTAMP(3),
  ADD COLUMN "withdrawnAt" TIMESTAMP(3),
  ADD COLUMN "includedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "includedPortions" INTEGER NOT NULL DEFAULT 0;
