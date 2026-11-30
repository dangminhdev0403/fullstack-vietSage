import { CameraDirection, CameraOccupancyStatus } from "@prisma/client";
import type { PrismaService } from "../../../prisma/prisma.service";
import {
  assignCameraRoomsSchema,
  registerHotelCameraSchema,
  syncCameraInventorySchema,
} from "../domain/schemas/camera.schema";
import { CameraRepository } from "../infrastructure/camera.repository";

describe("Camera inventory and room assignments", () => {
  it("accepts an empty inventory but rejects duplicate IDs and source credentials", () => {
    expect(syncCameraInventorySchema.safeParse({ cameras: [] }).success).toBe(true);
    const camera = { cameraId: "cam-a", name: "Cửa 203", status: "RUNNING" };
    expect(syncCameraInventorySchema.safeParse({ cameras: [camera, camera] }).success).toBe(false);
    expect(syncCameraInventorySchema.safeParse({
      cameras: [{ ...camera, rtspUrl: "rtsp://local.invalid" }],
    }).success).toBe(false);
    expect(registerHotelCameraSchema.safeParse({
      code: "cam-a", name: "Cửa 203", rtspUrl: "rtsp://local.invalid",
    }).success).toBe(false);
  });

  it("requires a room for ROOM and clears it explicitly for AREA", () => {
    const cameraId = "cam-a";
    expect(assignCameraRoomsSchema.safeParse({
      assignments: [{ cameraId, assignment: "ROOM", roomId: null }],
    }).success).toBe(false);
    expect(assignCameraRoomsSchema.safeParse({
      assignments: [{ cameraId, assignment: "AREA", roomId: null }],
    }).success).toBe(true);
    expect(assignCameraRoomsSchema.safeParse({
      assignments: [{ cameraId, assignment: "UNASSIGNED", roomId: "room-a" }],
    }).success).toBe(false);
  });

  it("updates app metadata without overwriting the existing room mapping", async () => {
    const transaction = {
      $queryRaw: jest.fn(),
      biometricWorkstation: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      hotelCamera: {
        findMany: jest.fn().mockResolvedValue([{
          id: "hotel-camera", code: "cam-a", name: "Camera cũ",
          cameraWorkstationId: "station-a", streamStatus: "ERROR",
        }]),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    const repository = new CameraRepository({
      $transaction: (callback: (tx: typeof transaction) => unknown) => callback(transaction),
    } as unknown as PrismaService);

    await expect(repository.syncInventory(
      { id: "station-a", hotelId: "hotel-a" },
      { cameras: [{ cameraId: "cam-a", name: "Camera 203", status: "RUNNING" }] },
      new Date(),
    )).resolves.toBe(true);

    expect(transaction.hotelCamera.update).toHaveBeenCalledWith({
      where: { id: "hotel-camera" },
      data: { name: "Camera 203", streamStatus: "RUNNING", cameraWorkstationId: "station-a" },
    });
  });

  it("rejects rooms outside the hotel before updating assignments", async () => {
    const update = jest.fn();
    const tx = {
      $queryRaw: jest.fn(),
      hotelCamera: {
        findMany: jest.fn().mockResolvedValue([{ id: "camera-a", roomId: "room-a" }]),
        update,
      },
      room: { count: jest.fn().mockResolvedValue(0) },
    };
    const repository = new CameraRepository({
      $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx),
    } as unknown as PrismaService);

    await expect(repository.assignRooms("hotel-a", {
      assignments: [{ cameraId: "camera-a", assignment: "ROOM", roomId: "other-hotel-room" }],
    })).rejects.toThrow("Phòng được chọn không thuộc khách sạn này");
    expect(update).not.toHaveBeenCalled();
  });

  it("records a baseline and a new assignment when a synced camera moves", async () => {
    const createMany = jest.fn();
    const tx = {
      $queryRaw: jest.fn(),
      hotelCamera: {
        findMany: jest.fn().mockResolvedValue([{
          id: "camera-a", roomId: "room-a", assignmentKind: "ROOM", roomAssignments: [],
        }]),
        update: jest.fn(),
      },
      hotelCameraRoomAssignment: { createMany },
      room: { count: jest.fn().mockResolvedValue(1) },
    };
    const repository = new CameraRepository({
      $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx),
    } as unknown as PrismaService);

    await expect(repository.assignRooms("hotel-a", {
      assignments: [{ cameraId: "camera-a", assignment: "ROOM", roomId: "room-b" }],
    })).resolves.toEqual({ updated: 1 });
    expect(createMany).toHaveBeenCalledWith({
      data: [
        { hotelCameraId: "camera-a", effectiveAt: new Date(0), roomId: "room-a" },
        { hotelCameraId: "camera-a", effectiveAt: expect.any(Date), roomId: "room-b" },
      ],
    });
  });

  it("reports actual stream state and marks its stale station offline without clearing the room", async () => {
    const station = { id: "station-a", cameraInventoryAt: new Date() };
    const findFirst = jest.fn().mockResolvedValue(station);
    const findMany = jest.fn().mockResolvedValue([{
      id: "hotel-camera", cameraWorkstationId: "station-a",
      streamStatus: "RUNNING", roomId: "room-a", lastSeenAt: null,
    }]);
    const repository = new CameraRepository({
      hotelCamera: { findMany }, biometricWorkstation: { findFirst },
    } as unknown as PrismaService);

    await expect(repository.listCameras("hotel-a"))
      .resolves.toMatchObject([{ roomId: "room-a", assignment: "ROOM", connectionStatus: "RUNNING" }]);
    findFirst.mockResolvedValue({ ...station, cameraInventoryAt: new Date(Date.now() - 120_000) });
    await expect(repository.listCameras("hotel-a"))
      .resolves.toMatchObject([{ roomId: "room-a", assignment: "ROOM", connectionStatus: "OFFLINE" }]);
  });

  it("uses the room effective at capture time, including a cleared assignment", async () => {
    const findUnique = jest.fn().mockResolvedValue({
      id: "hotel-camera", code: "cam-a", roomId: "new-room", roomAssignments: [{ roomId: null }],
    });
    const repository = new CameraRepository({ hotelCamera: { findUnique } } as unknown as PrismaService);
    const occurredAt = new Date("2026-11-30T08:00:00.000Z");

    await expect(repository.findHotelCameraByCode("hotel-a", "cam-a", occurredAt))
      .resolves.toMatchObject({ roomId: null });
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { hotelId_code: { hotelId: "hotel-a", code: "cam-a" } },
      select: expect.objectContaining({
        roomAssignments: expect.objectContaining({
          where: { effectiveAt: { lte: occurredAt } },
          orderBy: { effectiveAt: "desc" },
          take: 1,
        }),
      }),
    }));
  });

  it("updates each camera from its own inserted events and preserves later timestamps", async () => {
    const makeEvent = (eventId: string, cameraId: string, occurredAt: Date) => ({
      eventId, cameraId, hotelCameraId: cameraId, occurredAt,
      direction: CameraDirection.IN, delta: 1, occupancyAtEvent: CameraOccupancyStatus.AREA,
    });
    const firstAt = new Date("2026-11-30T08:00:00.000Z");
    const secondAt = new Date("2026-11-30T09:00:00.000Z");
    const duplicateAt = new Date("2026-11-30T10:00:00.000Z");
    const events = [
      makeEvent("event-a", "cam-a", firstAt),
      makeEvent("event-b", "cam-b", secondAt),
      makeEvent("event-a", "cam-a", duplicateAt),
    ];
    const tx = {
      cameraEvent: { createManyAndReturn: jest.fn().mockResolvedValue(events.slice(0, 2)) },
      hotelCamera: { updateMany: jest.fn() },
    };
    const repository = new CameraRepository({
      $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx),
    } as unknown as PrismaService);

    await expect(repository.ingestEvents("hotel-a", events)).resolves.toEqual({ ingested: 2, total: 3 });
    expect(tx.cameraEvent.createManyAndReturn).toHaveBeenCalledWith(expect.objectContaining({
      data: events.map((event) => ({ ...event, hotelId: "hotel-a" })),
      skipDuplicates: true,
    }));
    expect(tx.hotelCamera.updateMany.mock.calls).toEqual([
      [{
        where: { hotelId: "hotel-a", id: "cam-a", OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: firstAt } }] },
        data: { lastSeenAt: firstAt },
      }],
      [{
        where: { hotelId: "hotel-a", id: "cam-b", OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: secondAt } }] },
        data: { lastSeenAt: secondAt },
      }],
    ]);
  });

  it("intersects occupancy subtotals with the selected occupancy filter", async () => {
    const aggregate = jest.fn().mockResolvedValue({ _sum: { delta: null } });
    const repository = new CameraRepository({
      cameraEvent: { findMany: jest.fn().mockResolvedValue([]), aggregate },
      hotelCamera: { findMany: jest.fn().mockResolvedValue([]) },
      biometricWorkstation: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService);

    await repository.getEventsSummary("hotel-a", { occupancyAtEvent: CameraOccupancyStatus.AREA });

    expect(aggregate).toHaveBeenCalledWith({
      where: {
        AND: [
          { hotelId: "hotel-a", occupancyAtEvent: CameraOccupancyStatus.AREA },
          { occupancyAtEvent: CameraOccupancyStatus.CHECKED_IN },
        ],
      },
      _sum: { delta: true },
    });
  });
});
