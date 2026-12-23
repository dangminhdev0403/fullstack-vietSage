import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuthSessionStatus,
  CameraDirection,
  CameraOccupancyStatus,
  Prisma,
  UserStatus,
} from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { hashOpaqueToken } from "../../../common/security/token-hash.util";
import { getDayBounds, resolveTimeZone, toYmd } from "../../../common/time/vietnam-temporal";
import type {
  AssignCameraRoomsInput,
  RegisterHotelCameraInput,
  SyncCameraInventoryInput,
} from "../domain/schemas/camera.schema";

const CAMERA_HEARTBEAT_MAX_AGE_MS = 75_000;
const WORKSTATION_HEARTBEAT_MAX_AGE_MS = 60_000;
export const PHOTO_CONTEXT_TTL_MS = 300_000;
const roomSummary = { id: true, roomNumber: true, code: true } as const;
const doorwayCode = /^door_[0-9a-f]{32}$/;

// An active alert requires continuous evidence of vacancy from entry through delivery.
// Room has no status history, so a later room update invalidates that evidence.
function vacantEntry(timeZone: string, now: Date) {
  const { end } = getDayBounds(toYmd(now, timeZone), timeZone);
  return Prisma.sql`
    e.direction = 'IN' AND e."occupancyAtEvent" = 'NOT_CHECKED_IN'
    AND r.status = 'AVAILABLE' AND r."updatedAt" <= e."occurredAt"
    AND e."occurredAt" <= (statement_timestamp() AT TIME ZONE 'UTC')
    AND NOT EXISTS (
      SELECT 1 FROM "RoomBlock" b
      WHERE b."roomId" = r.id AND b."hotelId" = r."hotelId"
        AND b."startAt" <= (statement_timestamp() AT TIME ZONE 'UTC')
        AND b."endAt" > e."occurredAt"
        AND (b."releasedAt" IS NULL OR b."releasedAt" > GREATEST(e."occurredAt", b."startAt"))
    )
    AND NOT EXISTS (
      SELECT 1 FROM "HousekeepingTask" t
      WHERE t."roomId" = r.id AND t."hotelId" = r."hotelId"
        AND (t.status NOT IN ('COMPLETED', 'CANCELLED')
          OR COALESCE(t."completedAt", t."updatedAt") > e."occurredAt")
    )
    AND NOT EXISTS (
      SELECT 1 FROM "Reservation" booking
      WHERE booking."hotelId" = r."hotelId" AND booking."roomId" = r.id
        AND booking.status IN ('CONFIRMED', 'ARRIVAL_READY')
        AND booking."plannedCheckInAt" < ${end} AND booking."plannedCheckOutAt" > e."occurredAt"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "GuestStay" pending
      WHERE pending."hotelId" = r."hotelId" AND pending."roomId" = r.id AND pending.status = 'RESERVED'
        AND pending."plannedCheckInAt" < ${end} AND pending."plannedCheckOutAt" > e."occurredAt"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "GuestStay" s
      WHERE s."roomId" = r.id AND s."hotelId" = r."hotelId"
        AND s.status IN ('CHECKED_IN', 'ACTIVE', 'CHECKOUT_PENDING', 'CHECKED_OUT')
        AND s."checkedInAt" <= (statement_timestamp() AT TIME ZONE 'UTC')
        AND (s."checkedOutAt" > e."occurredAt"
          OR (s."checkedOutAt" IS NULL AND s.status <> 'CHECKED_OUT'))
    )
  `;
}

type CameraJournalRow = {
  inTotal: bigint;
  outTotal: bigint;
  appearanceTotal: bigint;
  checkedInCount: bigint;
  notCheckedInCount: bigint;
  vacantEntryCount: bigint;
  roomEstimates: Array<{ roomNumber: string; estimatedPeople: number }>;
  areaCount: bigint;
  latestEventAt: Date | null;
  total: bigint;
  events: {
    id: string;
    eventId: string;
    cameraId: string;
    cameraName: string;
    occurredAt: string;
    direction: CameraDirection;
    delta: number;
    occupancyAtEvent: CameraOccupancyStatus;
    vacantEntry: boolean;
    roomNumber: string | null;
    guestName: string | null;
    reservationCode: string | null;
  }[];
};

export function getDailyCameraScopeKey(
  roomId: string | null | undefined,
  cameraId: string,
): string {
  return roomId ? `room:${roomId}` : `camera:${cameraId}`;
}

export function getDailyCameraDedupKey(
  roomId: string | null | undefined,
  cameraId: string,
  occurredAt: Date,
  timeZone: string,
): string {
  return `${getDailyCameraScopeKey(roomId, cameraId)}|${toYmd(occurredAt, timeZone)}`;
}

function activeWorkstation(hotelId: string, now: Date): Prisma.BiometricWorkstationWhereInput {
  return {
    hotelId,
    revokedAt: null,
    AND: [
      { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      {
        OR: [
          { authSessionId: null },
          {
            authSession: {
              status: AuthSessionStatus.ACTIVE,
              idleExpiresAt: { gt: now },
              absoluteExpiresAt: { gt: now },
              user: { status: UserStatus.ACTIVE },
            },
          },
        ],
      },
    ],
  };
}

type WorkstationInventory = { id: string; cameraInventoryAt: Date | null };

function hasFreshInventory(
  camera: { cameraWorkstationId: string | null },
  workstation: WorkstationInventory | null,
  now: Date,
) {
  return (
    workstation !== null &&
    workstation.id === camera.cameraWorkstationId &&
    workstation.cameraInventoryAt !== null &&
    workstation.cameraInventoryAt.getTime() >= now.getTime() - CAMERA_HEARTBEAT_MAX_AGE_MS
  );
}

@Injectable()
export class CameraRepository {
  constructor(private readonly prisma: PrismaService) {}

  async authenticateWorkstation(token: string, now: Date) {
    const tokenHash = hashOpaqueToken(token);
    const workstation = await this.prisma.biometricWorkstation.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: {
        id: true,
        hotelId: true,
        authSessionId: true,
        authSession: {
          select: {
            status: true,
            idleExpiresAt: true,
            absoluteExpiresAt: true,
            user: { select: { status: true } },
          },
        },
      },
    });
    if (!workstation) return null;

    if (workstation.authSessionId) {
      const sess = workstation.authSession;
      const valid =
        sess &&
        sess.status === AuthSessionStatus.ACTIVE &&
        sess.idleExpiresAt > now &&
        sess.absoluteExpiresAt > now &&
        sess.user.status === UserStatus.ACTIVE;
      if (!valid) {
        await this.prisma.biometricWorkstation.updateMany({
          where: { id: workstation.id, revokedAt: null },
          data: { revokedAt: now },
        });
        return null;
      }
    }

    const active = await this.prisma.biometricWorkstation.updateMany({
      where: { ...activeWorkstation(workstation.hotelId, now), id: workstation.id },
      data: { lastSeenAt: now },
    });
    return active.count === 1 ? { id: workstation.id, hotelId: workstation.hotelId } : null;
  }

  async findHotelCameraByCode(hotelId: string, code: string, occurredAt: Date) {
    const camera = await this.prisma.hotelCamera.findUnique({
      where: { hotelId_code: { hotelId, code } },
      select: {
        id: true,
        code: true,
        roomId: true,
        zone: true,
        status: true,
        roomAssignments: {
          where: { effectiveAt: { lte: occurredAt } },
          orderBy: { effectiveAt: "desc" },
          take: 1,
          select: { roomId: true },
        },
      },
    });
    if (!camera) return null;

    const { roomAssignments, ...cameraAtEvent } = camera;
    const assignmentAtEvent = roomAssignments[0];
    return assignmentAtEvent
      ? { ...cameraAtEvent, roomId: assignmentAtEvent.roomId }
      : cameraAtEvent;
  }

  async findEventContexts(hotelId: string, events: { cameraId: string; occurredAt: string }[]) {
    // Resolve all positions in one snapshot, including explicit unassignments and late arrivals.
    const rows = events.map(
      ({ cameraId, occurredAt }, index) =>
        Prisma.sql`(${index}::int, ${cameraId}::text, ${new Date(occurredAt)}::timestamp)`,
    );
    return this.prisma.$queryRaw<
      Array<{ hotelCameraId: string | null; roomId: string | null; guestStayId: string | null }>
    >(Prisma.sql`
      WITH arrivals(seq, code, at_time) AS (VALUES ${Prisma.join(rows)})
      SELECT c.id AS "hotelCameraId", r.id AS "roomId", stay.id AS "guestStayId"
      FROM arrivals a
      LEFT JOIN "HotelCamera" c ON c."hotelId" = ${hotelId} AND c.code = a.code
      LEFT JOIN LATERAL (
        SELECT m."roomId", m."effectiveAt" FROM "HotelCameraRoomAssignment" m
        WHERE m."hotelCameraId" = c.id AND m."effectiveAt" <= a.at_time
        ORDER BY m."effectiveAt" DESC LIMIT 1
      ) assignment ON true
      LEFT JOIN "Room" r ON r."hotelId" = c."hotelId"
        AND r.id = CASE WHEN assignment."effectiveAt" IS NULL THEN c."roomId" ELSE assignment."roomId" END
      LEFT JOIN LATERAL (
        SELECT s.id FROM "GuestStay" s
        WHERE s."hotelId" = c."hotelId" AND s."roomId" = r.id
          AND s.status IN ('CHECKED_IN', 'ACTIVE', 'CHECKOUT_PENDING', 'CHECKED_OUT')
          AND s."checkedInAt" <= a.at_time
          AND (s."checkedOutAt" > a.at_time OR (s."checkedOutAt" IS NULL AND s.status <> 'CHECKED_OUT'))
        ORDER BY s."checkedInAt" DESC, s.id LIMIT 1
      ) stay ON true
      ORDER BY a.seq
    `);
  }

  async roomBelongsToHotel(hotelId: string, roomId: string): Promise<boolean> {
    const room = await this.prisma.room.findFirst({
      where: { id: roomId, hotelId },
      select: { id: true },
    });
    return Boolean(room);
  }

  private async getHotelTimeZone(
    client: Partial<Pick<Prisma.TransactionClient, "hotel">> | PrismaService,
    hotelId: string,
  ): Promise<string> {
    const hotel = await client.hotel?.findUnique({
      where: { id: hotelId },
      select: { timezone: true },
    });
    return resolveTimeZone(hotel?.timezone);
  }

  async ingestEvents(
    hotelId: string,
    events: Array<{
      eventId: string;
      cameraId: string;
      hotelCameraId?: string | null;
      occurredAt: Date;
      direction: CameraDirection;
      delta: number;
      occupancyAtEvent: CameraOccupancyStatus;
      roomId?: string | null;
      guestStayId?: string | null;
    }>,
  ) {
    if (events.length === 0) {
      return { ingested: 0, total: 0 };
    }

    return this.prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === "function") {
        await this.lockHotel(tx, hotelId);
      }
      const timeZone = await this.getHotelTimeZone(tx, hotelId);

      // Daily uniqueness applies only to legacy cameras. Doorways use (hotelId, eventId).
      const chronological = [...events].sort(
        (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
      );
      const batchSeenKeys = new Set<string>();
      const batchUnique: typeof events = [];
      const localDates = new Set<string>();
      const roomIds = new Set<string>();
      const areaCameraIds = new Set<string>();

      const doorEvents: typeof events = [];
      for (const event of chronological) {
        if (doorwayCode.test(event.cameraId)) {
          doorEvents.push(event);
          continue;
        }
        const localDate = toYmd(event.occurredAt, timeZone);
        const key = `${getDailyCameraScopeKey(event.roomId, event.cameraId)}|${localDate}`;
        if (batchSeenKeys.has(key)) continue;
        batchSeenKeys.add(key);
        batchUnique.push(event);
        localDates.add(localDate);
        if (event.roomId) {
          roomIds.add(event.roomId);
        } else {
          areaCameraIds.add(event.cameraId);
        }
      }

      const existingKeys = new Set<string>();
      if (typeof tx.cameraEvent?.findMany === "function" && localDates.size > 0) {
        let minStart: Date | null = null;
        let maxEnd: Date | null = null;
        for (const ymd of localDates) {
          const { start, end } = getDayBounds(ymd, timeZone);
          if (!minStart || start < minStart) minStart = start;
          if (!maxEnd || end > maxEnd) maxEnd = end;
        }
        const scopeFilters: Prisma.CameraEventWhereInput[] = [
          ...(roomIds.size > 0 ? [{ roomId: { in: [...roomIds] } }] : []),
          ...(areaCameraIds.size > 0
            ? [{ roomId: null, cameraId: { in: [...areaCameraIds] } }]
            : []),
        ];
        if (minStart && maxEnd && scopeFilters.length > 0) {
          const existingEvents = await tx.cameraEvent.findMany({
            where: {
              hotelId,
              occurredAt: { gte: minStart, lt: maxEnd },
              OR: scopeFilters,
            },
            select: { roomId: true, cameraId: true, occurredAt: true },
          });
          for (const existing of existingEvents) {
            if (doorwayCode.test(existing.cameraId)) continue;
            existingKeys.add(
              getDailyCameraDedupKey(
                existing.roomId,
                existing.cameraId,
                existing.occurredAt,
                timeZone,
              ),
            );
          }
        }
      }

      const toInsert = batchUnique.filter(
        (event) =>
          !existingKeys.has(
            getDailyCameraDedupKey(event.roomId, event.cameraId, event.occurredAt, timeZone),
          ),
      );

      toInsert.push(...doorEvents);
      if (toInsert.length === 0) {
        return { ingested: 0, total: events.length };
      }

      const created = await tx.cameraEvent.createManyAndReturn({
        data: toInsert.map((event) => ({ ...event, hotelId })),
        select: { hotelCameraId: true, occurredAt: true },
        skipDuplicates: true,
      });

      const lastSeenByCamera = new Map<string, Date>();
      for (const { hotelCameraId, occurredAt } of created) {
        if (!hotelCameraId) continue;
        const previous = lastSeenByCamera.get(hotelCameraId);
        if (!previous || previous < occurredAt) lastSeenByCamera.set(hotelCameraId, occurredAt);
      }

      for (const id of [...lastSeenByCamera.keys()].sort()) {
        const lastSeenAt = lastSeenByCamera.get(id)!;
        await tx.hotelCamera.updateMany({
          where: { hotelId, id, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: lastSeenAt } }] },
          data: { lastSeenAt },
        });
      }

      return { ingested: created.length, total: events.length };
    });
  }

  async syncInventory(
    workstation: { id: string; hotelId: string },
    input: SyncCameraInventoryInput,
    receivedAt: Date,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockHotel(tx, workstation.hotelId);
      const where = { ...activeWorkstation(workstation.hotelId, new Date()), id: workstation.id };
      const accepted = await tx.biometricWorkstation.updateMany({
        where: {
          AND: [
            where,
            { OR: [{ cameraInventoryAt: null }, { cameraInventoryAt: { lt: receivedAt } }] },
          ],
        },
        data: { cameraInventoryAt: receivedAt },
      });
      if (accepted.count === 0) {
        const stillActive = (await tx.biometricWorkstation.count({ where })) > 0;
        if (!stillActive) return false;
      }

      const codes = input.cameras.map(({ cameraId }) => cameraId);
      const existing = await tx.hotelCamera.findMany({
        where: { hotelId: workstation.hotelId, code: { in: codes } },
        select: { id: true, code: true, name: true, cameraWorkstationId: true, streamStatus: true },
      });
      const byCode = new Map(existing.map((camera) => [camera.code, camera]));

      await tx.hotelCamera.updateMany({
        where: {
          hotelId: workstation.hotelId,
          cameraWorkstationId: { not: null },
          streamStatus: { not: null },
          code: { notIn: codes },
        },
        data: { streamStatus: null },
      });

      const added = input.cameras.filter(({ cameraId }) => !byCode.has(cameraId));
      if (added.length > 0) {
        await tx.hotelCamera.createMany({
          data: added.map(({ cameraId, name, status }) => ({
            hotelId: workstation.hotelId,
            cameraWorkstationId: workstation.id,
            code: cameraId,
            name,
            streamStatus: status,
          })),
        });
      }

      for (const { cameraId, name, status } of input.cameras) {
        const camera = byCode.get(cameraId);
        if (
          camera &&
          (camera.name !== name ||
            camera.streamStatus !== status ||
            camera.cameraWorkstationId !== workstation.id)
        ) {
          await tx.hotelCamera.update({
            where: { id: camera.id },
            data: { name, streamStatus: status, cameraWorkstationId: workstation.id },
          });
        }
      }

      const syncedCameras = await tx.hotelCamera.findMany({
        where: {
          hotelId: workstation.hotelId,
          cameraWorkstationId: workstation.id,
          code: { in: codes },
          streamStatus: { not: null },
        },
        select: {
          code: true,
          name: true,
          room: { select: { id: true, roomNumber: true } },
        },
      });

      const timeZone = await this.getHotelTimeZone(tx, workstation.hotelId);
      const localDate = toYmd(receivedAt, timeZone);
      const { start: dayStart, end: dayEnd } = getDayBounds(localDate, timeZone);
      const legacyCameras = syncedCameras.filter((cam) => !doorwayCode.test(cam.code));
      const syncedRoomIds = [
        ...new Set(legacyCameras.flatMap((cam) => (cam.room?.id ? [cam.room.id] : []))),
      ];
      const syncedAreaCodes = legacyCameras.filter((cam) => !cam.room).map((cam) => cam.code);
      const todayScopeFilters: Prisma.CameraEventWhereInput[] = [
        ...(syncedRoomIds.length > 0 ? [{ roomId: { in: syncedRoomIds } }] : []),
        ...(syncedAreaCodes.length > 0
          ? [{ roomId: null, cameraId: { in: syncedAreaCodes } }]
          : []),
      ];
      const existingToday =
        typeof tx.cameraEvent?.findMany === "function" && todayScopeFilters.length > 0
          ? await tx.cameraEvent.findMany({
              where: {
                hotelId: workstation.hotelId,
                occurredAt: { gte: dayStart, lt: dayEnd },
                OR: todayScopeFilters,
              },
              select: { roomId: true, cameraId: true },
            })
          : [];
      const recordedScopesToday = new Set(
        existingToday
          .filter((item) => !doorwayCode.test(item.cameraId))
          .map((item) => getDailyCameraScopeKey(item.roomId, item.cameraId)),
      );

      const expiresAt = new Date(receivedAt.getTime() + PHOTO_CONTEXT_TTL_MS).toISOString();
      const photoContexts = syncedCameras.map((cam) => {
        let roomDisplayName: string | null = null;
        if (cam.room) {
          const raw = cam.room.roomNumber.trim();
          roomDisplayName = /^phòng\s+/i.test(raw) ? raw : `Phòng ${raw}`;
        }
        return {
          cameraCode: cam.code,
          cameraName: cam.name,
          room: cam.room && roomDisplayName ? { id: cam.room.id, name: roomDisplayName } : null,
          expiresAt,
          localDate,
          recordedToday:
            !doorwayCode.test(cam.code) &&
            recordedScopesToday.has(getDailyCameraScopeKey(cam.room?.id ?? null, cam.code)),
        };
      });

      return { success: true, photoContexts };
    });
  }

  async findEventForPhotoTicket(hotelId: string, eventId: string) {
    return this.prisma.cameraEvent.findFirst({
      where: {
        hotelId,
        OR: [{ eventId }, { id: eventId }],
      },
      select: {
        id: true,
        eventId: true,
        hotelId: true,
        cameraId: true,
        hotelCameraId: true,
        occurredAt: true,
        hotelCamera: {
          select: {
            id: true,
            code: true,
            name: true,
            cameraWorkstationId: true,
            streamStatus: true,
          },
        },
      },
    });
  }

  async findPhotoDeliveryContext(
    hotelId: string,
    workstationId: string,
    cameraCode: string,
    eventId: string,
  ) {
    const hotel = await this.prisma.hotel.findUnique({
      where: { id: hotelId },
      select: { name: true, timezone: true },
    });
    if (!hotel) return null;
    const timeZone = resolveTimeZone(hotel.timezone);
    const [event] = await this.prisma.$queryRaw<
      Array<{
        cameraName: string;
        roomNumber: string;
        occurredAt: Date;
      }>
    >(Prisma.sql`
      SELECT c.name AS "cameraName", r."roomNumber", e."occurredAt"
      FROM "CameraEvent" e
      JOIN "Room" r ON r.id = e."roomId" AND r."hotelId" = e."hotelId"
      JOIN "HotelCamera" c ON c.id = e."hotelCameraId" AND c."hotelId" = e."hotelId"
        AND c.code = e."cameraId" AND c."roomId" = r.id AND c."cameraWorkstationId" = ${workstationId}
      WHERE e."hotelId" = ${hotelId} AND e."eventId" = ${eventId} AND e."cameraId" = ${cameraCode}
        AND ${vacantEntry(timeZone, new Date())}
    `);
    return event ? { ...event, hotelName: hotel.name, timeZone } : null;
  }

  async findActiveWorkstationById(hotelId: string, workstationId: string, now = new Date()) {
    return this.prisma.biometricWorkstation.findFirst({
      where: {
        ...activeWorkstation(hotelId, now),
        id: workstationId,
      },
      select: {
        id: true,
        hotelId: true,
        lastSeenAt: true,
      },
    });
  }

  async assignRooms(hotelId: string, input: AssignCameraRoomsInput) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockHotel(tx, hotelId);
      const cameraIds = input.assignments.map(({ cameraId }) => cameraId);
      const roomIds = [
        ...new Set(input.assignments.flatMap(({ roomId }) => (roomId ? [roomId] : []))),
      ];
      const [cameras, validRooms] = await Promise.all([
        tx.hotelCamera.findMany({
          where: { hotelId, id: { in: cameraIds }, streamStatus: { not: null } },
          select: {
            id: true,
            roomId: true,
            assignmentKind: true,
            roomAssignments: {
              orderBy: { effectiveAt: "desc" },
              take: 1,
              select: { effectiveAt: true },
            },
          },
        }),
        tx.room.count({ where: { hotelId, id: { in: roomIds } } }),
      ]);
      if (cameras.length !== cameraIds.length) {
        throw new NotFoundException("Camera đã thay đổi. Tải lại danh sách camera.");
      }
      if (validRooms !== roomIds.length) {
        throw new BadRequestException("Phòng được chọn không thuộc khách sạn này");
      }

      const byId = new Map(cameras.map((camera) => [camera.id, camera]));
      const changedAt = new Date();
      let updated = 0;
      for (const { cameraId, assignment, roomId } of input.assignments) {
        const camera = byId.get(cameraId);
        if (!camera || (camera.assignmentKind === assignment && camera.roomId === roomId)) continue;

        if (camera.roomId !== roomId) {
          const lastChange = camera.roomAssignments[0];
          const effectiveAt =
            lastChange && lastChange.effectiveAt >= changedAt
              ? new Date(lastChange.effectiveAt.getTime() + 1)
              : changedAt;
          await tx.hotelCameraRoomAssignment.createMany({
            data: [
              ...(!lastChange
                ? [{ hotelCameraId: cameraId, effectiveAt: new Date(0), roomId: camera.roomId }]
                : []),
              { hotelCameraId: cameraId, effectiveAt, roomId },
            ],
          });
        }
        await tx.hotelCamera.update({
          where: { id: cameraId },
          data: { roomId, assignmentKind: assignment },
        });
        updated += 1;
      }
      return { updated };
    });
  }

  async listCameras(hotelId: string) {
    const now = new Date();
    const [cameras, workstation] = await Promise.all([
      this.prisma.hotelCamera.findMany({
        where: { hotelId },
        select: {
          id: true,
          hotelId: true,
          code: true,
          name: true,
          roomId: true,
          status: true,
          zone: true,
          lastSeenAt: true,
          createdAt: true,
          updatedAt: true,
          assignmentKind: true,
          streamStatus: true,
          cameraWorkstationId: true,
          room: { select: roomSummary },
        },
        orderBy: { createdAt: "asc" },
      }),
      this.findLatestWorkstation(hotelId, now),
    ]);

    return cameras.map(({ assignmentKind, streamStatus, cameraWorkstationId, ...camera }) => ({
      ...camera,
      assignment: camera.roomId
        ? "ROOM"
        : assignmentKind === "AREA" || (!assignmentKind && camera.zone)
          ? "AREA"
          : "UNASSIGNED",
      connectionStatus:
        streamStatus &&
        (hasFreshInventory({ cameraWorkstationId }, workstation, now) ? streamStatus : "OFFLINE"),
    }));
  }

  private findLatestWorkstation(hotelId: string, now: Date) {
    return this.prisma.biometricWorkstation.findFirst({
      where: activeWorkstation(hotelId, now),
      orderBy: { lastSeenAt: "desc" },
      select: { id: true, lastSeenAt: true, cameraInventoryAt: true },
    });
  }

  async findCameraForLive(hotelId: string, cameraId: string, now = new Date()) {
    const camera = await this.prisma.hotelCamera.findFirst({
      where: {
        hotelId,
        OR: [{ id: cameraId }, { code: cameraId }],
      },
      select: {
        id: true,
        hotelId: true,
        code: true,
        name: true,
        cameraWorkstationId: true,
        streamStatus: true,
        status: true,
      },
    });
    if (!camera) return null;
    const workstationId = camera.cameraWorkstationId;
    const workstation = workstationId
      ? await this.prisma.biometricWorkstation.findFirst({
          where: { ...activeWorkstation(hotelId, now), id: workstationId },
          select: { id: true, cameraInventoryAt: true },
        })
      : null;
    return { ...camera, workstationId, isOnline: hasFreshInventory(camera, workstation, now) };
  }

  private async lockHotel(tx: Prisma.TransactionClient, hotelId: string) {
    await tx.$queryRaw`SELECT "id" FROM "Hotel" WHERE "id" = ${hotelId} FOR UPDATE`;
  }

  async registerCamera(hotelId: string, input: RegisterHotelCameraInput) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockHotel(tx, hotelId);
      const where = { hotelId_code: { hotelId, code: input.code } };
      const camera = await tx.hotelCamera.findUnique({
        where,
        select: { cameraWorkstationId: true },
      });
      if (camera?.cameraWorkstationId) {
        throw new ConflictException("Camera này được quản lý trong app Trạm lễ tân");
      }

      return tx.hotelCamera.upsert({
        where,
        create: {
          hotelId,
          code: input.code,
          name: input.name,
          zone: input.zone,
          roomId: input.roomId,
        },
        update: {
          name: input.name,
          zone: input.zone,
          roomId: input.roomId,
        },
        select: {
          id: true,
          hotelId: true,
          code: true,
          name: true,
          roomId: true,
          status: true,
          zone: true,
          lastSeenAt: true,
          createdAt: true,
          updatedAt: true,
          room: { select: roomSummary },
        },
      });
    });
  }

  async deleteCamera(hotelId: string, cameraId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockHotel(tx, hotelId);
      return tx.hotelCamera.deleteMany({
        where: { hotelId, id: cameraId, cameraWorkstationId: null },
      });
    });
  }

  async getEventsSummary(
    hotelId: string,
    query: {
      from?: Date;
      to?: Date;
      roomId?: string;
      occupancyAtEvent?: CameraOccupancyStatus;
      eventOccupancy?: CameraOccupancyStatus;
      vacantEntryOnly?: boolean;
      q?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const limit = query.limit ?? 50;
    const page = query.page ?? 1;
    const now = new Date();
    const [timeZone, cameras, latestWorkstation] = await Promise.all([
      this.getHotelTimeZone(this.prisma, hotelId),
      this.prisma.hotelCamera.findMany({
        where: { hotelId, streamStatus: { not: null } },
        select: { cameraWorkstationId: true, streamStatus: true, lastSeenAt: true },
      }),
      this.findLatestWorkstation(hotelId, now),
    ]);

    // Legacy daily counts and individual door crossings share the same journal.
    const [journal] = await this.prisma.$queryRaw<CameraJournalRow[]>(Prisma.sql`
      WITH scoped AS (
        SELECT e.id, e."eventId", e."cameraId", e."hotelCameraId", e."roomId", e."guestStayId",
               e."occurredAt", e.direction, e.delta, e."occupancyAtEvent",
               e."cameraId" ~ ${doorwayCode.source} AS doorway,
               ((e."occurredAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone})::date AS "localDay",
               CASE WHEN e."roomId" IS NULL THEN e."cameraId" END AS "areaCameraId"
        FROM "CameraEvent" e
        WHERE e."hotelId" = ${hotelId}
          ${query.from ? Prisma.sql`AND e."occurredAt" >= ${query.from}` : Prisma.empty}
          ${query.to ? Prisma.sql`AND e."occurredAt" <= ${query.to}` : Prisma.empty}
          ${query.roomId ? Prisma.sql`AND e."roomId" = ${query.roomId}` : Prisma.empty}
          ${query.occupancyAtEvent ? Prisma.sql`AND e."occupancyAtEvent" = ${query.occupancyAtEvent}::"CameraOccupancyStatus"` : Prisma.empty}
      ), canonical AS (
        SELECT DISTINCT ON ("localDay", "roomId", "areaCameraId", CASE WHEN doorway THEN id END) *
        FROM scoped
        ORDER BY "localDay", "roomId", "areaCameraId", CASE WHEN doorway THEN id END, "occurredAt", id
      ), journal AS (
        SELECT e.*, COALESCE((${vacantEntry(timeZone, now)}), false) AS "vacantEntry"
        FROM canonical e
        LEFT JOIN "Room" r ON r.id = e."roomId" AND r."hotelId" = ${hotelId}
      ), filtered AS (
        SELECT e.* FROM journal e
        ${
          query.q
            ? Prisma.sql`
          LEFT JOIN "Room" r ON r.id = e."roomId"
          LEFT JOIN "HotelCamera" c ON c.id = e."hotelCameraId"
          LEFT JOIN "GuestStay" s ON s.id = e."guestStayId"
        `
            : Prisma.empty
        }
        WHERE TRUE
          ${query.vacantEntryOnly ? Prisma.sql`AND e."vacantEntry"` : Prisma.empty}
          ${query.eventOccupancy ? Prisma.sql`AND e."occupancyAtEvent" = ${query.eventOccupancy}::"CameraOccupancyStatus"` : Prisma.empty}
          ${
            query.q
              ? Prisma.sql`AND EXISTS (
            SELECT 1
            FROM unnest(ARRAY[
              r."roomNumber", CASE WHEN r."roomNumber" IS NULL THEN 'khu vực chung' ELSE 'phòng ' || r."roomNumber" END,
              s."guestDisplayName", s."reservationCode", c.name, e."cameraId"
            ]) AS term(value)
            WHERE strpos(lower(term.value), lower(${query.q})) > 0
          )`
              : Prisma.empty
          }
      ), page_rows AS (
        SELECT * FROM filtered ORDER BY "occurredAt" DESC, id DESC
        LIMIT ${limit} OFFSET ${(page - 1) * limit}
      )
      SELECT
        COALESCE(SUM(delta) FILTER (WHERE direction = 'IN'), 0) AS "inTotal",
        COALESCE(SUM(delta) FILTER (WHERE direction = 'OUT'), 0) AS "outTotal",
        COALESCE(SUM(delta) FILTER (WHERE direction = 'APPEARANCE'), 0) AS "appearanceTotal",
        COALESCE(SUM(delta) FILTER (WHERE "occupancyAtEvent" = 'CHECKED_IN'), 0) AS "checkedInCount",
        COALESCE(SUM(delta) FILTER (WHERE "occupancyAtEvent" = 'NOT_CHECKED_IN'), 0) AS "notCheckedInCount",
        COALESCE(SUM(delta) FILTER (WHERE "occupancyAtEvent" = 'AREA'), 0) AS "areaCount",
        COALESCE(SUM(delta) FILTER (WHERE "vacantEntry"), 0) AS "vacantEntryCount",
        '[]'::jsonb AS "roomEstimates",
        MAX("occurredAt") AS "latestEventAt",
        (SELECT COUNT(*) FROM filtered) AS total,
        COALESCE((
          SELECT jsonb_agg(to_jsonb(item) ORDER BY item."occurredAt" DESC, item.id DESC)
          FROM (
            SELECT p.id, p."eventId", p."cameraId", COALESCE(c.name, p."cameraId") AS "cameraName",
                   p."occurredAt" AT TIME ZONE 'UTC' AS "occurredAt", p.direction, p.delta, p."occupancyAtEvent", p."vacantEntry",
                   r."roomNumber", s."guestDisplayName" AS "guestName", s."reservationCode"
            FROM page_rows p
            LEFT JOIN "Room" r ON r.id = p."roomId"
            LEFT JOIN "HotelCamera" c ON c.id = p."hotelCameraId"
            LEFT JOIN "GuestStay" s ON s.id = p."guestStayId"
          ) item
        ), '[]'::jsonb) AS events
      FROM journal
    `);

    const checkedInCount = Number(journal.checkedInCount);
    const notCheckedInCount = Number(journal.notCheckedInCount);
    const areaCount = Number(journal.areaCount);
    const onlineCameras = cameras.filter(
      (camera) =>
        camera.streamStatus === "RUNNING" && hasFreshInventory(camera, latestWorkstation, now),
    ).length;
    const latestTimestamp = cameras.reduce(
      (latest, camera) => Math.max(latest, camera.lastSeenAt?.getTime() ?? -Infinity),
      journal.latestEventAt?.getTime() ?? -Infinity,
    );

    return {
      stats: {
        inTotal: Number(journal.inTotal),
        outTotal: Number(journal.outTotal),
        appearanceTotal: Number(journal.appearanceTotal),
        checkedInCount,
        notCheckedInCount,
        vacantEntryCount: Number(journal.vacantEntryCount),
        roomEstimates: journal.roomEstimates,
        areaCount,
        totalEvents: checkedInCount + notCheckedInCount + areaCount,
        camerasCount: cameras.length,
        onlineCamerasCount: onlineCameras,
        workstationBound: Boolean(latestWorkstation),
        workstationOnline: Boolean(
          latestWorkstation &&
          latestWorkstation.lastSeenAt.getTime() >=
            now.getTime() - WORKSTATION_HEARTBEAT_MAX_AGE_MS,
        ),
        lastUpdatedAt: Number.isFinite(latestTimestamp)
          ? new Date(latestTimestamp).toISOString()
          : null,
      },
      events: journal.events.map((event) => ({
        ...event,
        occurredAt: new Date(event.occurredAt).toISOString(),
      })),
      total: Number(journal.total),
      page,
      limit,
    };
  }
}
