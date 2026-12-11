-- Grant room and service configuration capabilities to HOTEL_FRONTDESK.
-- Enables receptionist access to the "Cấu hình phòng" and "Danh mục dịch vụ" settings tabs.

-- 1. Ensure target business permissions exist.
INSERT INTO "Permission" ("id", "method", "moduleKey", "path", "description", "createdAt", "updatedAt")
VALUES
  (
    'bp_' || md5('hotel.rooms.manage'),
    'OPTIONS'::"HttpMethod",
    'hotel-rooms',
    'hotel.rooms.manage',
    'Quản lý phòng',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'bp_' || md5('hotel.rooms.qr.manage'),
    'OPTIONS'::"HttpMethod",
    'hotel-room-qr',
    'hotel.rooms.qr.manage',
    'Quản lý mã QR',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'bp_' || md5('hotel.services.view'),
    'OPTIONS'::"HttpMethod",
    'hotel-services',
    'hotel.services.view',
    'Xem danh mục và dịch vụ',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'bp_' || md5('hotel.services.manage'),
    'OPTIONS'::"HttpMethod",
    'hotel-services',
    'hotel.services.manage',
    'Quản lý danh mục và dịch vụ',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("method", "path") DO UPDATE SET
  "moduleKey" = EXCLUDED."moduleKey",
  "description" = EXCLUDED."description",
  "updatedAt" = CURRENT_TIMESTAMP;

-- 2. Grant those capabilities to HOTEL_FRONTDESK.
INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT
  'rp_' || md5(r."id" || ':' || p."id"),
  r."id",
  p."id"
FROM "Role" r
JOIN "Permission" p
  ON p."method" = 'OPTIONS'::"HttpMethod"
 AND p."path" IN (
   'hotel.rooms.manage',
   'hotel.rooms.qr.manage',
   'hotel.services.view',
   'hotel.services.manage'
 )
WHERE r."code" = 'HOTEL_FRONTDESK'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
