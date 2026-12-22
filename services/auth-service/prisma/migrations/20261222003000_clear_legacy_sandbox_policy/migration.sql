-- Remove the temporary local demo beneficiary created by the previous sandbox seed.
-- SePay beneficiary details must be entered explicitly by VietSage Admin.
DELETE FROM "DirectBookingPolicy"
WHERE "updatedBy" = 'local-demo';
