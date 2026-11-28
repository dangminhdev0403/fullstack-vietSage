-- Remove CARD payment method from PaymentMethod enum and migrate any legacy CARD records.
BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE "Payment", "BookingPayment", "ReceivableCollection", "HotelRevenueCollection", "HotelExpense", "HotelExpensePayment" IN ACCESS EXCLUSIVE MODE;

UPDATE "Payment"
SET "method" = 'MANUAL', "updatedAt" = CURRENT_TIMESTAMP
WHERE "method"::text = 'CARD';

UPDATE "BookingPayment"
SET "paymentMethod" = 'MANUAL', "updatedAt" = CURRENT_TIMESTAMP
WHERE "paymentMethod"::text = 'CARD';

UPDATE "ReceivableCollection"
SET "paymentMethod" = 'MANUAL'
WHERE "paymentMethod"::text = 'CARD';

UPDATE "HotelRevenueCollection"
SET "method" = 'OTHER'
WHERE "method" = 'CARD';

UPDATE "HotelExpense"
SET "paymentMethod" = 'OTHER', "updatedAt" = CURRENT_TIMESTAMP
WHERE "paymentMethod" = 'CARD';

UPDATE "HotelExpensePayment"
SET "paymentMethod" = 'OTHER'
WHERE "paymentMethod" = 'CARD';

ALTER TABLE "Payment" ALTER COLUMN "method" DROP DEFAULT;
ALTER TABLE "BookingPayment" ALTER COLUMN "paymentMethod" DROP DEFAULT;
ALTER TABLE "ReceivableCollection" ALTER COLUMN "paymentMethod" DROP DEFAULT;

ALTER TYPE "PaymentMethod" RENAME TO "PaymentMethod_old";
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'MOMO', 'VNPAY', 'STRIPE', 'MANUAL');

ALTER TABLE "Payment"
  ALTER COLUMN "method" TYPE "PaymentMethod" USING ("method"::text::"PaymentMethod");
ALTER TABLE "BookingPayment"
  ALTER COLUMN "paymentMethod" TYPE "PaymentMethod" USING ("paymentMethod"::text::"PaymentMethod");
ALTER TABLE "ReceivableCollection"
  ALTER COLUMN "paymentMethod" TYPE "PaymentMethod" USING ("paymentMethod"::text::"PaymentMethod");

DROP TYPE "PaymentMethod_old";

ALTER TABLE "Payment" ALTER COLUMN "method" SET DEFAULT 'MANUAL';
ALTER TABLE "BookingPayment" ALTER COLUMN "paymentMethod" SET DEFAULT 'MANUAL';
ALTER TABLE "ReceivableCollection" ALTER COLUMN "paymentMethod" SET DEFAULT 'MANUAL';
COMMIT;
