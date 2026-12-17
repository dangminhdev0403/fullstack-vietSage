-- Re-grant hotel.billing.manage capability to HOTEL_FRONTDESK, TENANT_OWNER,
-- and any custom roles inheriting from them (if missing).

-- 1. Ensure the hotel.billing.manage business permission exists.
INSERT INTO "Permission" ("id", "method", "moduleKey", "path", "description", "createdAt", "updatedAt")
VALUES (
  'bp_' || md5('hotel.billing.manage'),
  'OPTIONS'::"HttpMethod",
  'hotel-billing',
  'hotel.billing.manage',
  'Quản lý thanh toán',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("method", "path") DO UPDATE SET
  "moduleKey" = EXCLUDED."moduleKey",
  "description" = EXCLUDED."description",
  "updatedAt" = CURRENT_TIMESTAMP;

-- 2. Grant hotel.billing.manage to HOTEL_FRONTDESK, TENANT_OWNER, and custom roles based on them.
INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT
  'rp_' || md5(r."id" || ':' || p."id"),
  r."id",
  p."id"
FROM "Role" r
LEFT JOIN "Role" base ON base."id" = r."baseRoleId"
JOIN "Permission" p
  ON p."method" = 'OPTIONS'::"HttpMethod"
 AND p."path" = 'hotel.billing.manage'
WHERE r."code" IN ('HOTEL_FRONTDESK', 'TENANT_OWNER')
   OR base."code" IN ('HOTEL_FRONTDESK', 'TENANT_OWNER')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
