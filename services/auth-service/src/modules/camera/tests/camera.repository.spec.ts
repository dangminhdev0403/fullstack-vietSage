import { CameraDirection, CameraOccupancyStatus } from "@prisma/client";
import type { PrismaService } from "../../../prisma/prisma.service";
import {
  assignCameraRoomsSchema,
  cameraQuerySchema,
  registerHotelCameraSchema,
  syncCameraInventorySchema,
} from "../domain/schemas/camera.schema";
import { CameraRepository } from "../infrastructure/camera.repository";

describe("Camera inventory and room assignments", () => {
  it("accepts an empty inventory but rejects duplicate IDs and source credentials", () => {
    expect(syncCameraInventorySchema.safeParse({ cameras: [] }).success).toBe(true);
    const camera = { cameraId: "cam-a", name: "Cửa 203", status: "RUNNING" };
    expect(syncCameraInventorySchema.safeParse({ cameras: [camera, camera] }).success).toBe(false);
    expect(
      syncCameraInventorySchema.safeParse({
        cameras: [{ ...camera, rtspUrl: "rtsp://local.invalid" }],
      }).success,
    ).toBe(false);
    expect(
      registerHotelCameraSchema.safeParse({
        code: "cam-a",
        name: "Cửa 203",
        rtspUrl: "rtsp://local.invalid",
      }).success,
    ).toBe(false);
  });

  it("requires a room for ROOM and clears it explicitly for AREA", () => {
    const cameraId = "cam-a";
    expect(
      assignCameraRoomsSchema.safeParse({
        assignments: [{ cameraId, assignment: "ROOM", roomId: null }],
      }).success,
    ).toBe(false);
    expect(
      assignCameraRoomsSchema.safeParse({
        assignments: [{ cameraId, assignment: "AREA", roomId: null }],
      }).success,
    ).toBe(true);
    expect(
      assignCameraRoomsSchema.safeParse({
        assignments: [{ cameraId, assignment: "UNASSIGNED", roomId: "room-a" }],
      }).success,
    ).toBe(false);
  });

  it("updates app metadata without overwriting the existing room mapping", async () => {
    const transaction = {
      $queryRaw: jest.fn(),
      hotel: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Ho_Chi_Minh" }) },
      biometricWorkstation: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      hotelCamera: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "hotel-camera",
            code: "cam-a",
            name: "Camera cũ",
            cameraWorkstationId: "station-a",
            streamStatus: "ERROR",
          },
        ]),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      cameraEvent: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const repository = new CameraRepository({
      $transaction: (callback: (tx: typeof transaction) => unknown) => callback(transaction),
    } as unknown as PrismaService);

    await expect(
      repository.syncInventory(
        { id: "station-a", hotelId: "hotel-a" },
        { cameras: [{ cameraId: "cam-a", name: "Camera 203", status: "RUNNING" }] },
        new Date("2026-11-30T04:00:00.000Z"),
      ),
    ).resolves.toEqual({
      success: true,
      photoContexts: [
        {
          cameraCode: "cam-a",
          cameraName: "Camera cũ",
          room: null,
          expiresAt: expect.any(String),
          localDate: "2026-11-30",
          recordedToday: false,
        },
      ],
    });

    expect(transaction.hotelCamera.update).toHaveBeenCalledWith({
      where: { id: "hotel-camera" },
      data: { name: "Camera 203", streamStatus: "RUNNING", cameraWorkstationId: "station-a" },
    });
  });

  it("formats photoContexts room display name and reports recordedToday from today's events", async () => {
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "hotel-a" }]),
      hotel: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Ho_Chi_Minh" }) },
      biometricWorkstation: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      hotelCamera: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "hotel-camera-1",
            code: "cam-door",
            name: "Cửa vào",
            cameraWorkstationId: "station-a",
            streamStatus: "RUNNING",
            room: { id: "room-uuid-101", roomNumber: "101" },
          },
        ]),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      cameraEvent: {
        findMany: jest.fn().mockResolvedValue([{ roomId: "room-uuid-101", cameraId: "cam-door" }]),
      },
    };
    const repository = new CameraRepository({
      $transaction: (callback: (tx: typeof transaction) => unknown) => callback(transaction),
    } as unknown as PrismaService);

    const result = await repository.syncInventory(
      { id: "station-a", hotelId: "hotel-a" },
      { cameras: [{ cameraId: "cam-door", name: "Cửa vào", status: "RUNNING" }] },
      new Date("2026-11-30T04:00:00.000Z"),
    );

    expect(result).toEqual({
      success: true,
      photoContexts: [
        {
          cameraCode: "cam-door",
          cameraName: "Cửa vào",
          room: { id: "room-uuid-101", name: "Phòng 101" },
          expiresAt: expect.any(String),
          localDate: "2026-11-30",
          recordedToday: true,
        },
      ],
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

    await expect(
      repository.assignRooms("hotel-a", {
        assignments: [{ cameraId: "camera-a", assignment: "ROOM", roomId: "other-hotel-room" }],
      }),
    ).rejects.toThrow("Phòng được chọn không thuộc khách sạn này");
    expect(update).not.toHaveBeenCalled();
  });

  it("records a baseline and a new assignment when a synced camera moves", async () => {
    const createMany = jest.fn();
    const tx = {
      $queryRaw: jest.fn(),
      hotelCamera: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "camera-a",
            roomId: "room-a",
            assignmentKind: "ROOM",
            roomAssignments: [],
          },
        ]),
        update: jest.fn(),
      },
      hotelCameraRoomAssignment: { createMany },
      room: { count: jest.fn().mockResolvedValue(1) },
    };
    const repository = new CameraRepository({
      $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx),
    } as unknown as PrismaService);

    await expect(
      repository.assignRooms("hotel-a", {
        assignments: [{ cameraId: "camera-a", assignment: "ROOM", roomId: "room-b" }],
      }),
    ).resolves.toEqual({ updated: 1 });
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
    const findMany = jest.fn().mockResolvedValue([
      {
        id: "hotel-camera",
        cameraWorkstationId: "station-a",
        streamStatus: "RUNNING",
        roomId: "room-a",
        lastSeenAt: null,
      },
    ]);
    const repository = new CameraRepository({
      hotelCamera: { findMany },
      biometricWorkstation: { findFirst },
    } as unknown as PrismaService);

    await expect(repository.listCameras("hotel-a")).resolves.toMatchObject([
      { roomId: "room-a", assignment: "ROOM", connectionStatus: "RUNNING" },
    ]);
    findFirst.mockResolvedValue({ ...station, cameraInventoryAt: new Date(Date.now() - 120_000) });
    await expect(repository.listCameras("hotel-a")).resolves.toMatchObject([
      { roomId: "room-a", assignment: "ROOM", connectionStatus: "OFFLINE" },
    ]);
  });

  it("uses the room effective at capture time, including a cleared assignment", async () => {
    const findUnique = jest.fn().mockResolvedValue({
      id: "hotel-camera",
      code: "cam-a",
      roomId: "new-room",
      roomAssignments: [{ roomId: null }],
    });
    const repository = new CameraRepository({
      hotelCamera: { findUnique },
    } as unknown as PrismaService);
    const occurredAt = new Date("2026-11-30T08:00:00.000Z");

    await expect(
      repository.findHotelCameraByCode("hotel-a", "cam-a", occurredAt),
    ).resolves.toMatchObject({ roomId: null });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { hotelId_code: { hotelId: "hotel-a", code: "cam-a" } },
        select: expect.objectContaining({
          roomAssignments: expect.objectContaining({
            where: { effectiveAt: { lte: occurredAt } },
            orderBy: { effectiveAt: "desc" },
            take: 1,
          }),
        }),
      }),
    );
  });

  it("deduplicates same-day events per room or area camera while allowing distinct scopes and next-day events", async () => {
    const makeEvent = (
      eventId: string,
      cameraId: string,
      occurredAt: Date,
      roomId: string | null = null,
    ) => ({
      eventId,
      cameraId,
      hotelCameraId: cameraId,
      occurredAt,
      direction: CameraDirection.APPEARANCE,
      delta: 1,
      occupancyAtEvent: roomId ? CameraOccupancyStatus.NOT_CHECKED_IN : CameraOccupancyStatus.AREA,
      roomId,
    });

    const day1First = new Date("2026-11-30T04:25:10.000Z"); // 11:25:10 +07:00
    const day1Dup = new Date("2026-11-30T04:48:23.000Z"); // 11:48:23 +07:00
    const day1RoomAlreadyInDb = new Date("2026-11-30T06:00:00.000Z"); // 13:00:00 +07:00
    const day1Area = new Date("2026-11-30T05:00:00.000Z"); // 12:00:00 +07:00
    const day1AreaDup = new Date("2026-11-30T05:15:00.000Z"); // 12:15:00 +07:00
    const day2Room200 = new Date("2026-11-30T17:05:00.000Z"); // 00:05:00 +07:00 next day!

    const events = [
      makeEvent("evt-r200-1", "cam-phone", day1First, "room-200"),
      makeEvent("evt-r200-2", "cam-phone", day1Dup, "room-200"),
      makeEvent("evt-r201-dup", "cam-201", day1RoomAlreadyInDb, "room-201"),
      makeEvent("evt-area-1", "cam-lobby", day1Area, null),
      makeEvent("evt-area-2", "cam-lobby", day1AreaDup, null),
      makeEvent("evt-r200-day2", "cam-phone", day2Room200, "room-200"),
    ];

    const expectedInserted = [events[0], events[3], events[5]];
    const tx = {
      $queryRaw: jest.fn(),
      hotel: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Ho_Chi_Minh" }) },
      cameraEvent: {
        findMany: jest.fn().mockResolvedValue([
          {
            roomId: "room-201",
            cameraId: "cam-201",
            occurredAt: new Date("2026-11-30T01:00:00.000Z"),
          },
        ]),
        createManyAndReturn: jest.fn().mockResolvedValue(expectedInserted),
      },
      hotelCamera: { updateMany: jest.fn() },
    };
    const repository = new CameraRepository({
      $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx),
    } as unknown as PrismaService);

    await expect(repository.ingestEvents("hotel-a", events)).resolves.toEqual({
      ingested: 3,
      total: 6,
    });

    expect(tx.cameraEvent.createManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expectedInserted.map((event) => ({ ...event, hotelId: "hotel-a" })),
        skipDuplicates: true,
      }),
    );
    expect(tx.hotelCamera.updateMany.mock.calls).toEqual([
      [
        {
          where: {
            hotelId: "hotel-a",
            id: "cam-lobby",
            OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: day1Area } }],
          },
          data: { lastSeenAt: day1Area },
        },
      ],
      [
        {
          where: {
            hotelId: "hotel-a",
            id: "cam-phone",
            OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: day2Room200 } }],
          },
          data: { lastSeenAt: day2Room200 },
        },
      ],
    ]);
  });

  it("preserves each passage through one or more doors on the same day, with idempotent writes", async () => {
    const arrivals = ["IN", "OUT", "IN", "IN"].map((direction, index) => ({
      eventId: `evt-${index}`,
      occurredAt: new Date(1_800_000_000_000 + index * 1000),
      cameraId: "door_" + (index === 3 ? "b" : "a").repeat(32),
      direction: direction === "IN" ? CameraDirection.IN : CameraDirection.OUT,
      delta: 1,
      occupancyAtEvent: CameraOccupancyStatus.NOT_CHECKED_IN,
      roomId: index === 3 ? "202" : "201",
    }));
    const tx = {
      $queryRaw: jest.fn(),
      cameraEvent: {
        createManyAndReturn: jest.fn().mockResolvedValue(arrivals),
        findMany: jest.fn(),
      },
    };
    const repository = new CameraRepository({
      $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx),
    } as unknown as PrismaService);
    await expect(repository.ingestEvents("hotel-a", arrivals)).resolves.toEqual({
      ingested: 4,
      total: 4,
    });
    expect(tx.cameraEvent.findMany).not.toHaveBeenCalled();
    expect(tx.cameraEvent.createManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: arrivals.map((event) => ({ ...event, hotelId: "hotel-a" })),
        skipDuplicates: true,
      }),
    );
  });

  it("accepts only explicit true/false for the active entry filter", () => {
    expect(cameraQuerySchema.parse({ vacantEntryOnly: "true" }).vacantEntryOnly).toBe(true);
    expect(cameraQuerySchema.parse({ vacantEntryOnly: "false" }).vacantEntryOnly).toBe(false);
    expect(cameraQuerySchema.safeParse({ vacantEntryOnly: "0" }).success).toBe(false);
  });

  it("returns the authoritative counts and a bounded newest-first journal page", async () => {
    const latestEventAt = new Date("2026-11-30T05:00:00.000Z");
    const queryRaw = jest.fn().mockResolvedValue([
      {
        inTotal: 0n,
        outTotal: 0n,
        appearanceTotal: 5004n,
        checkedInCount: 3000n,
        notCheckedInCount: 2003n,
        vacantEntryCount: 2n,
        roomEstimates: [],
        areaCount: 1n,
        latestEventAt,
        total: 53n,
        events: [
          {
            id: "row-1",
            eventId: "evt-1",
            cameraId: "cam-phone",
            cameraName: "Cam Phone",
            occurredAt: "2026-11-30T04:25:10+00:00",
            direction: CameraDirection.APPEARANCE,
            delta: 1,
            occupancyAtEvent: CameraOccupancyStatus.NOT_CHECKED_IN,
            roomNumber: "200",
            guestName: null,
            reservationCode: null,
          },
        ],
      },
    ]);
    const repository = new CameraRepository({
      $queryRaw: queryRaw,
      hotel: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Saigon" }) },
      hotelCamera: { findMany: jest.fn().mockResolvedValue([]) },
      biometricWorkstation: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService);

    const summary = await repository.getEventsSummary("hotel-a", {
      page: 2,
      limit: 20,
      eventOccupancy: CameraOccupancyStatus.NOT_CHECKED_IN,
      q: "phòng 200",
    });

    expect(summary).toMatchObject({ total: 53, page: 2, limit: 20 });
    expect(summary.events[0]).toMatchObject({
      eventId: "evt-1",
      occurredAt: "2026-11-30T04:25:10.000Z",
    });
    expect(summary.stats.totalEvents).toBe(5004);
    expect(summary.stats.vacantEntryCount).toBe(2);
    expect(summary.stats.roomEstimates).toEqual([]);
    expect(summary.stats.lastUpdatedAt).toBe(latestEventAt.toISOString());
    expect(queryRaw).toHaveBeenCalledWith(
      expect.objectContaining({
        sql: expect.stringContaining('ORDER BY "occurredAt" DESC, id DESC'),
        values: [
          "^door_[0-9a-f]{32}$",
          "Asia/Ho_Chi_Minh",
          "hotel-a",
          expect.any(Date),
          expect.any(Date),
          "hotel-a",
          "NOT_CHECKED_IN",
          "phòng 200",
          20,
          20,
        ],
      }),
    );
  });
});
