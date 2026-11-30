import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AuthSessionStatus, CameraDirection, CameraOccupancyStatus, GuestStayStatus, Prisma, UserStatus } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { hashOpaqueToken } from "../../../common/security/token-hash.util";
import type {
  AssignCameraRoomsInput,
  RegisterHotelCameraInput,
  SyncCameraInventoryInput,
} from "../domain/schemas/camera.schema";

const CAMERA_HEARTBEAT_MAX_AGE_MS = 75_000;
const WORKSTATION_HEARTBEAT_MAX_AGE_MS = 60_000;
const roomSummary = { id: true, roomNumber: true, code: true } as const;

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
    workstation !== null && workstation.id === camera.cameraWorkstationId &&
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

  async findActiveGuestStay(hotelId: string, roomId: string, occurredAt: Date) {
    return this.prisma.guestStay.findFirst({
      where: {
        hotelId,
        roomId,
        checkedInAt: { lte: occurredAt },
        OR: [
          {
            checkedOutAt: { gt: occurredAt },
            status: {
              in: [
                GuestStayStatus.CHECKED_IN,
                GuestStayStatus.ACTIVE,
                GuestStayStatus.CHECKOUT_PENDING,
                GuestStayStatus.CHECKED_OUT,
              ],
            },
          },
          {
            checkedOutAt: null,
            status: {
              in: [
                GuestStayStatus.CHECKED_IN,
                GuestStayStatus.ACTIVE,
                GuestStayStatus.CHECKOUT_PENDING,
              ],
            },
          },
        ],
      },
      select: { id: true, reservationCode: true, guestDisplayName: true },
    });
  }

  async roomBelongsToHotel(hotelId: string, roomId: string): Promise<boolean> {
    const room = await this.prisma.room.findFirst({
      where: { id: roomId, hotelId },
      select: { id: true },
    });
    return Boolean(room);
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
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.cameraEvent.createManyAndReturn({
        data: events.map((event) => ({ ...event, hotelId })),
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
          AND: [where, { OR: [{ cameraInventoryAt: null }, { cameraInventoryAt: { lt: receivedAt } }] }],
        },
        data: { cameraInventoryAt: receivedAt },
      });
      if (accepted.count === 0) {
        return await tx.biometricWorkstation.count({ where }) > 0;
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
        if (camera && (
          camera.name !== name ||
          camera.streamStatus !== status ||
          camera.cameraWorkstationId !== workstation.id
        )) {
          await tx.hotelCamera.update({
            where: { id: camera.id },
            data: { name, streamStatus: status, cameraWorkstationId: workstation.id },
          });
        }
      }
      return true;
    });
  }

  async assignRooms(hotelId: string, input: AssignCameraRoomsInput) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockHotel(tx, hotelId);
      const cameraIds = input.assignments.map(({ cameraId }) => cameraId);
      const roomIds = [...new Set(input.assignments.flatMap(({ roomId }) => roomId ? [roomId] : []))];
      const [cameras, validRooms] = await Promise.all([
        tx.hotelCamera.findMany({
          where: { hotelId, id: { in: cameraIds }, streamStatus: { not: null } },
          select: {
            id: true, roomId: true, assignmentKind: true,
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
          const effectiveAt = lastChange && lastChange.effectiveAt >= changedAt
            ? new Date(lastChange.effectiveAt.getTime() + 1)
            : changedAt;
          await tx.hotelCameraRoomAssignment.createMany({
            data: [
              ...(!lastChange ? [{ hotelCameraId: cameraId, effectiveAt: new Date(0), roomId: camera.roomId }] : []),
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
          id: true, hotelId: true, code: true, name: true, roomId: true, status: true, zone: true,
          lastSeenAt: true, createdAt: true, updatedAt: true, assignmentKind: true,
          streamStatus: true, cameraWorkstationId: true, room: { select: roomSummary },
        },
        orderBy: { createdAt: "asc" },
      }),
      this.findLatestWorkstation(hotelId, now),
    ]);

    return cameras.map(({ assignmentKind, streamStatus, cameraWorkstationId, ...camera }) => ({
      ...camera,
      assignment: camera.roomId ? "ROOM" : assignmentKind === "AREA" || (!assignmentKind && camera.zone)
        ? "AREA"
        : "UNASSIGNED",
      connectionStatus: streamStatus && (
        hasFreshInventory({ cameraWorkstationId }, workstation, now) ? streamStatus : "OFFLINE"
      ),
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
    const workstation = workstationId ? await this.prisma.biometricWorkstation.findFirst({
      where: { ...activeWorkstation(hotelId, now), id: workstationId },
      select: { id: true, cameraInventoryAt: true },
    }) : null;
    return { ...camera, workstationId, isOnline: hasFreshInventory(camera, workstation, now) };
  }

  private async lockHotel(tx: Prisma.TransactionClient, hotelId: string) {
    await tx.$queryRaw`SELECT "id" FROM "Hotel" WHERE "id" = ${hotelId} FOR UPDATE`;
  }

  async registerCamera(hotelId: string, input: RegisterHotelCameraInput) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockHotel(tx, hotelId);
      const where = { hotelId_code: { hotelId, code: input.code } };
      const camera = await tx.hotelCamera.findUnique({ where, select: { cameraWorkstationId: true } });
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
          id: true, hotelId: true, code: true, name: true, roomId: true, status: true, zone: true,
          lastSeenAt: true, createdAt: true, updatedAt: true, room: { select: roomSummary },
        },
      });
    });
  }

  async deleteCamera(hotelId: string, cameraId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockHotel(tx, hotelId);
      return tx.hotelCamera.deleteMany({ where: { hotelId, id: cameraId, cameraWorkstationId: null } });
    });
  }

  async getEventsSummary(
    hotelId: string,
    query: {
      from?: Date;
      to?: Date;
      roomId?: string;
      occupancyAtEvent?: CameraOccupancyStatus;
      limit?: number;
    },
  ) {
    const where: Prisma.CameraEventWhereInput = {
      hotelId,
      ...(query.from || query.to
        ? {
            occurredAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {}),
            },
          }
        : {}),
      ...(query.roomId ? { roomId: query.roomId } : {}),
      ...(query.occupancyAtEvent ? { occupancyAtEvent: query.occupancyAtEvent } : {}),
    };

    const [events, inCount, outCount, appearanceCount, checkedInCount, notCheckedInCount, areaCount] =
      await Promise.all([
        this.prisma.cameraEvent.findMany({
          where,
          include: {
            room: { select: { id: true, roomNumber: true, code: true } },
            hotelCamera: { select: { id: true, name: true, code: true, zone: true } },
            guestStay: { select: { id: true, guestDisplayName: true, reservationCode: true } },
          },
          orderBy: { occurredAt: "desc" },
          take: query.limit ?? 50,
        }),
        this.prisma.cameraEvent.aggregate({
          where: { ...where, direction: CameraDirection.IN },
          _sum: { delta: true },
        }),
        this.prisma.cameraEvent.aggregate({
          where: { ...where, direction: CameraDirection.OUT },
          _sum: { delta: true },
        }),
        this.prisma.cameraEvent.aggregate({
          where: { ...where, direction: CameraDirection.APPEARANCE },
          _sum: { delta: true },
        }),
        this.prisma.cameraEvent.aggregate({
          where: { AND: [where, { occupancyAtEvent: CameraOccupancyStatus.CHECKED_IN }] },
          _sum: { delta: true },
        }),
        this.prisma.cameraEvent.aggregate({
          where: { AND: [where, { occupancyAtEvent: CameraOccupancyStatus.NOT_CHECKED_IN }] },
          _sum: { delta: true },
        }),
        this.prisma.cameraEvent.aggregate({
          where: { AND: [where, { occupancyAtEvent: CameraOccupancyStatus.AREA }] },
          _sum: { delta: true },
        }),
      ]);

    const now = new Date();
    const [cameras, latestWorkstation] = await Promise.all([
      this.prisma.hotelCamera.findMany({
        where: { hotelId, streamStatus: { not: null } },
        select: { cameraWorkstationId: true, streamStatus: true, lastSeenAt: true },
      }),
      this.findLatestWorkstation(hotelId, now),
    ]);

    const onlineCameras = cameras.filter((camera) => (
      camera.streamStatus === "RUNNING" && hasFreshInventory(camera, latestWorkstation, now)
    )).length;

    const timestamps: number[] = [];
    for (const c of cameras) {
      if (c.lastSeenAt) timestamps.push(c.lastSeenAt.getTime());
    }
    if (events.length > 0) {
      timestamps.push(events[0].occurredAt.getTime());
    }
    const lastUpdatedAt = timestamps.length > 0 ? new Date(Math.max(...timestamps)).toISOString() : null;

    return {
      stats: {
        inTotal: inCount._sum.delta ?? 0,
        outTotal: outCount._sum.delta ?? 0,
        appearanceTotal: appearanceCount._sum.delta ?? 0,
        checkedInCount: checkedInCount._sum.delta ?? 0,
        notCheckedInCount: notCheckedInCount._sum.delta ?? 0,
        areaCount: areaCount._sum.delta ?? 0,
        totalEvents: (inCount._sum.delta ?? 0) + (outCount._sum.delta ?? 0) + (appearanceCount._sum.delta ?? 0),
        camerasCount: cameras.length,
        onlineCamerasCount: onlineCameras,
        workstationBound: Boolean(latestWorkstation),
        workstationOnline: Boolean(
          latestWorkstation && latestWorkstation.lastSeenAt.getTime() >= now.getTime() - WORKSTATION_HEARTBEAT_MAX_AGE_MS,
        ),
        lastUpdatedAt,
      },
      events: events.map((e) => ({
        id: e.id,
        eventId: e.eventId,
        cameraId: e.cameraId,
        cameraName: e.hotelCamera?.name ?? e.cameraId,
        occurredAt: e.occurredAt.toISOString(),
        direction: e.direction,
        delta: e.delta,
        occupancyAtEvent: e.occupancyAtEvent,
        roomNumber: e.room?.roomNumber ?? null,
        guestName: e.guestStay?.guestDisplayName ?? null,
        reservationCode: e.guestStay?.reservationCode ?? null,
      })),
    };
  }
}
