INSERT INTO "DirectBookingPolicy" ("id", "depositPercent", "holdMinutes", "bankCode", "accountNumber", "accountName", "updatedBy", "updatedAt")
VALUES ('sandbox', 30, 15, 'ACB', '8747311', 'DANG HOANG MINH', 'local-demo', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
