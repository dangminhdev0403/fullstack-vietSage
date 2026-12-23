-- Add the bank-deposit option while preserving PAY_AT_HOTEL as the default.
ALTER TYPE "DirectBookingPaymentMode" ADD VALUE IF NOT EXISTS 'BANK_DEPOSIT';
