import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";

type Tx = Prisma.TransactionClient;
export const resetTransaction = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  timeout: 120_000,
};

// Static SQL identifiers only. Parent rows precede dependent rows on restore.
// Include the four child tables removed by ON DELETE CASCADE.
const restoreTables = [
  "PlatformUsage",
  "PlatformBillingDailySummary",
  "ChannexMapping",
  "ChannelSyncLog",
  "ChannelDailyAvailability",
  "RoomBlock",
  "ReservationGroup",
  "Reservation",
  "ReservationChargeLine",
  "GuestStay",
  "GuestStayOccupant",
  "GuestSession",
  "DomainEvent",
  "KbttStayEventReceipt",
  "GuestLocationContext",
  "EmergencyIncident",
  "EmergencyCallEvent",
  "EmergencyIncidentTimeline",
  "EmergencyNotification",
  "LocalPartnerBookingRequest",
  "LocalPartnerInteractionLog",
  "KbttAutoSubmitRun",
  "KbttGuestDeclaration",
  "KbttStayOperation",
  "bca_submission_queues",
  "bca_submission_audit_logs",
  "CameraEvent",
  "HousekeepingTask",
  "HousekeepingTaskHistory",
  "HousekeepingNotification",
  "GuestMessageThread",
  "GuestMessage",
  "GuestRequest",
  "GuestRequestEvent",
  "GuestRequestNotification",
  "Folio",
  "FolioItem",
  "Invoice",
  "Payment",
  "PaymentTransaction",
  "BookingPayment",
  "BookingPaymentAllocation",
  "HotelInventoryOpeningBalance",
  "HotelInventoryTransaction",
  "HotelExpense",
  "HotelExpensePayment",
  "HotelRevenueDebtCarryover",
  "HotelRevenueNote",
  "HotelRevenueEntry",
  "HotelRevenueCollection",
  "HotelReceivable",
  "ReceivableCollection",
  "MarketplaceOrder",
  "MarketplaceConversation",
  "GuestCart",
  "MarketplaceSettlement",
  "ServiceVoucher",
  "MarketplaceRevenueEntry",
  "MarketplaceOrderItem",
  "MarketplaceOrderEvent",
  "GuestCartItem",
  "MarketplaceConversationMessage",
];

const childScopes: Record<string, string> = {
  MarketplaceOrderItem: '"orderId" IN (SELECT id FROM "MarketplaceOrder" WHERE "hotelId" = h.id)',
  MarketplaceOrderEvent: '"orderId" IN (SELECT id FROM "MarketplaceOrder" WHERE "hotelId" = h.id)',
  GuestCartItem: '"cartId" IN (SELECT id FROM "GuestCart" WHERE "hotelId" = h.id)',
  MarketplaceConversationMessage:
    '"conversationId" IN (SELECT id FROM "MarketplaceConversation" WHERE "hotelId" = h.id)',
  GuestRequestNotification:
    '"guestRequestId" IN (SELECT id FROM "GuestRequest" WHERE "hotelId" = h.id)',
  HousekeepingTaskHistory: '"taskId" IN (SELECT id FROM "HousekeepingTask" WHERE "hotelId" = h.id)',
  EmergencyIncidentTimeline:
    '"incidentId" IN (SELECT id FROM "EmergencyIncident" WHERE "hotelId" = h.id)',
  EmergencyNotification:
    '("incidentId" IN (SELECT id FROM "EmergencyIncident" WHERE "hotelId" = h.id) OR "callEventId" IN (SELECT id FROM "EmergencyCallEvent" WHERE "hotelId" = h.id))',
  KbttStayEventReceipt: '"eventId" IN (SELECT id FROM "DomainEvent" WHERE "hotelId" = h.id)',
  ChannexMapping: `"hotelId" = h.id AND kind = 'booking'`,
};

// Keep amounts, timestamps and JSON inside Postgres throughout the round trip.
const snapshot = Prisma.raw(
  [
    ...restoreTables.map((table) => {
      const key = table === "KbttStayEventReceipt" ? '"eventId"' : "id";
      const scope = childScopes[table] ?? '"hotelId" = h.id';
      return `SELECT '${table}' AS source, t.${key} AS key, to_jsonb(t) AS data FROM "${table}" t WHERE ${scope}`;
    }),
    `SELECT 'Room', id, jsonb_build_object('status', status) FROM "Room" WHERE "hotelId" = h.id`,
  ].join(" UNION ALL "),
);

export async function saveResetBackup(tx: Tx, hotelId: string, actor: string) {
  const id = randomUUID();
  const created = await tx.$executeRaw`
    INSERT INTO "HotelResetBackup" (id, "hotelId", "tenantId", "createdBy", "expiresAt")
    SELECT ${id}, id, "tenantId", ${actor}, now() + interval '720 hours'
    FROM "Hotel" WHERE id = ${hotelId}`;
  if (created !== 1) throw new ConflictException("Không tạo được bản sao khách sạn.");
  const count = await tx.$executeRaw`
    INSERT INTO "HotelResetBackupRow" ("backupId", "tableName", "rowId", data)
    SELECT ${id}, s.source, s.key, s.data
    FROM "Hotel" h CROSS JOIN LATERAL (${snapshot}) s WHERE h.id = ${hotelId}`;
  const verified = await tx.$executeRaw`
    UPDATE "HotelResetBackup" SET "rowCount" = ${count}::int
    WHERE id = ${id} AND (SELECT count(*) FROM "HotelResetBackupRow" WHERE "backupId" = ${id}) = ${count}`;
  if (verified !== 1) throw new ConflictException("Không xác minh được bản sao. Đã dừng đặt lại.");
}

export async function listBackups(tx: Tx, hotelId: string) {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      createdAt: Date;
      expiresAt: Date;
      restoredAt: Date | null;
      rowCount: number;
    }>
  >`SELECT b.id, b."createdAt", b."expiresAt", b."restoredAt", b."rowCount"
      FROM "HotelResetBackup" b JOIN "Hotel" h ON h.id = b."hotelId" AND h."tenantId" = b."tenantId"
      WHERE h.id = ${hotelId} AND b."expiresAt" > now() ORDER BY b."createdAt" DESC`;
  return rows.map((row) => ({
    id: row.id,
    rowCount: row.rowCount,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    restoredAt: row.restoredAt?.toISOString() ?? null,
    canRestore: row.restoredAt === null,
  }));
}

export async function restoreBackup(tx: Tx, hotelId: string, id: string, actor: string) {
  await tx.$queryRaw`SELECT id FROM "Hotel" WHERE id = ${hotelId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "Room" WHERE "hotelId" = ${hotelId} FOR UPDATE`;
  const [backup] = await tx.$queryRaw<Array<{ rowCount: number; restoredAt: Date | null }>>`
    SELECT b."rowCount", b."restoredAt" FROM "HotelResetBackup" b
    JOIN "Hotel" h ON b."hotelId" = h.id AND b."tenantId" = h."tenantId"
    WHERE b.id = ${id} AND h.id = ${hotelId} AND b."expiresAt" > clock_timestamp() FOR UPDATE OF b`;
  if (!backup) throw new NotFoundException("Bản sao không tồn tại hoặc đã hết hạn.");
  if (backup.restoredAt) throw new ConflictException("Bản sao đã được khôi phục.");
  const [state] = await tx.$queryRaw<Array<{ conflict: boolean }>>`
    WITH current_rows AS (
      SELECT s.* FROM "Hotel" h CROSS JOIN LATERAL (${snapshot}) s WHERE h.id = ${hotelId}
    ), archived_rooms AS (
      SELECT "rowId" FROM "HotelResetBackupRow" WHERE "backupId" = ${id} AND "tableName" = 'Room'
    )
    SELECT EXISTS (
      SELECT 1 FROM current_rows c FULL JOIN archived_rooms a ON c.key = a."rowId"
      WHERE c.source IS DISTINCT FROM 'Room' OR a."rowId" IS NULL OR c.data->>'status' <> 'AVAILABLE'
    ) AS conflict`;
  if (state.conflict)
    throw new ConflictException(
      "Đã phát sinh dữ liệu hoặc danh sách phòng đã thay đổi. Không thể khôi phục đè.",
    );

  const groups = await tx.$queryRaw<Array<{ source: string; count: number }>>`
    SELECT "tableName" AS source, count(*)::int AS count FROM "HotelResetBackupRow"
    WHERE "backupId" = ${id} GROUP BY "tableName"`;
  const counts = new Map(groups.map((g) => [g.source, g.count]));
  if (
    groups.some((g) => g.source !== "Room" && !restoreTables.includes(g.source)) ||
    groups.reduce((n, g) => n + g.count, 0) !== backup.rowCount
  ) {
    throw new ConflictException("Bản sao không đầy đủ hoặc không tương thích.");
  }
  await tx.$executeRaw`UPDATE "HotelResetBackup" SET "restoredAt" = now(), "restoredBy" = ${actor} WHERE id = ${id}`;
  await tx.$queryRaw`SELECT set_config('vietsage.restoring_backup', ${id}, true)`;
  for (const table of restoreTables) {
    if (!counts.has(table)) continue;
    const name = Prisma.raw(`"${table}"`);
    // Break the GuestRequest ↔ FolioItem cycle without disabling foreign keys.
    const data =
      table === "GuestRequest" ? Prisma.sql`r.data - 'billingFolioItemId'` : Prisma.sql`r.data`;
    const inserted = await tx.$executeRaw`
      INSERT INTO ${name} SELECT p.* FROM "HotelResetBackupRow" r
      CROSS JOIN LATERAL jsonb_populate_record(NULL::${name}, ${data}) p
      WHERE r."backupId" = ${id} AND r."tableName" = ${table}`;
    if (inserted !== counts.get(table))
      throw new ConflictException("Không thể khôi phục đủ dữ liệu.");
  }
  await tx.$executeRaw`
    UPDATE "GuestRequest" g SET "billingFolioItemId" = r.data->>'billingFolioItemId'
    FROM "HotelResetBackupRow" r WHERE r."backupId" = ${id} AND r."tableName" = 'GuestRequest'
      AND r."rowId" = g.id AND g."hotelId" = ${hotelId} AND r.data->>'billingFolioItemId' IS NOT NULL`;
  const rooms = await tx.$queryRaw<Array<{ id: string; status: string }>>`
    UPDATE "Room" t SET status = (r.data->>'status')::"RoomStatus", "updatedAt" = now()
    FROM "HotelResetBackupRow" r WHERE r."backupId" = ${id} AND r."tableName" = 'Room'
      AND r."rowId" = t.id AND t."hotelId" = ${hotelId} AND r.data->>'status' <> 'AVAILABLE'
    RETURNING t.id, t.status::text AS status`;
  const [check] = await tx.$queryRaw<Array<{ matched: number }>>`
    SELECT count(*)::int AS matched FROM "Hotel" h CROSS JOIN LATERAL (${snapshot}) s
    JOIN "HotelResetBackupRow" r ON r."backupId" = ${id} AND r."tableName" = s.source
      AND r."rowId" = s.key AND r.data = s.data WHERE h.id = ${hotelId}`;
  if (check.matched !== backup.rowCount)
    throw new ConflictException("Dữ liệu khôi phục không khớp bản sao.");
  return rooms;
}
