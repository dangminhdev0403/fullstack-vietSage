process.env.NODE_ENV = process.env.NODE_ENV || "test";
process.env.PORT = process.env.PORT || "8080";
process.env.DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/vietsage_auth";
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "replace-with-local-docker-access-secret-at-least-32-chars";
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || "replace-with-local-docker-refresh-secret-at-least-32-chars";
process.env.JWT_ACCESS_TTL = process.env.JWT_ACCESS_TTL || "15m";
process.env.JWT_REFRESH_TTL = process.env.JWT_REFRESH_TTL || "30d";

import {
  GuestStayStatus,
  Prisma,
  ReservationStatus,
  RoomBlockKind,
  RoomStatus,
} from "@prisma/client";
import { HotelRoomsRepository } from "../infrastructure/repositories/hotel-rooms.repository";

function createMockPrisma(overrides: Record<string, any> = {}) {
  const baseRoom = {
    id: "room-101",
    hotelId: "hotel-1",
    code: "VSH_ROOM_0101",
    roomNumber: "101",
    floor: "1",
    type: "DELUXE",
    roomTypeId: "rt-deluxe",
    price: new Prisma.Decimal(1200000),
    maxActiveGuestDevices: 3,
    status: RoomStatus.AVAILABLE,
    createdAt: new Date(),
    updatedAt: new Date(),
    qrCodes: [],
    guestStays: [],
  };

  return {
    room: {
      count: jest.fn().mockResolvedValue(1),
      findMany: jest.fn().mockResolvedValue([baseRoom]),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    guestSession: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    guestStay: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    reservation: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    ...overrides,
  };
}

describe("Authoritative Selected-Date Room Projection", () => {
  it("projects groupCode on projectedReservation when viewing a date with group booking", async () => {
    const selectedDate = "2026-11-20";
    const groupReservation = {
      id: "res-grp-1",
      hotelId: "hotel-1",
      roomId: "room-101",
      roomTypeSnapshot: "DELUXE",
      reservationCode: "VSH_RES_0001",
      groupCode: "VSH_GROUP_0001",
      guestDisplayName: "Doan Dai Bieu Cong Nghe",
      guestPhone: "0901112233",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: new Date("2026-11-20T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-11-23T05:00:00.000Z"),
      nightlyRateSnapshot: new Prisma.Decimal(1200000),
      assignedAt: new Date(),
      assignedByUserId: "user-1",
      checkedInAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const prisma = createMockPrisma({
      reservation: {
        findMany: jest.fn().mockResolvedValue([groupReservation]),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    });

    const repository = new HotelRoomsRepository(prisma as any);
    const result = await repository.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: selectedDate,
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(result.items).toHaveLength(1);
    const room = result.items[0];
    expect(room.projectedStatus).toBe(RoomStatus.RESERVED);
    expect(room.projectedReservation).toBeDefined();
    expect(room.projectedReservation.groupCode).toBe("VSH_GROUP_0001");
    expect(room.projectedReservation.reservationCode).toBe("VSH_RES_0001");
    expect(room.projectedReservation.guestDisplayName).toBe("Doan Dai Bieu Cong Nghe");
  });

  it("ensures current occupant is absent when viewing a non-overlapping future date", async () => {
    const today = new Date();
    const currentActiveStay = {
      id: "stay-current",
      hotelId: "hotel-1",
      roomId: "room-101",
      reservationCode: "VSH_RES_CURRENT",
      guestDisplayName: "Khach Dang O Hom Nay",
      guestPhone: "0909999888",
      status: GuestStayStatus.ACTIVE,
      plannedCheckInAt: today,
      plannedCheckOutAt: new Date(today.getTime() + 24 * 60 * 60 * 1000),
      checkedInAt: today,
      checkedOutAt: null,
      occupants: [],
    };

    // The room has an active stay in the current database snapshot
    const prisma = createMockPrisma({
      room: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: "room-101",
            hotelId: "hotel-1",
            code: "VSH_ROOM_0101",
            roomNumber: "101",
            status: RoomStatus.OCCUPIED,
            guestStays: [currentActiveStay], // Active today
            qrCodes: [],
          },
        ]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      // When querying overlapping stays for a future date (next month), none overlap!
      guestStay: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      reservation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    });

    const repository = new HotelRoomsRepository(prisma as any);
    const futureDate = "2026-12-15";
    const result = await repository.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: futureDate,
      timezone: "Asia/Ho_Chi_Minh",
    });

    const room = result.items[0];
    expect(room.projectedStatus).toBe(RoomStatus.AVAILABLE);
    // Current occupant must be absent on the non-overlapping future date
    expect(room.guestStays).toEqual([]);
    expect(room.projectedStay).toBeUndefined();
    expect(room.activeGuestDeviceCount).toBe(0);
  });

  it("preserves overdue warning semantics for active stays past planned checkout", async () => {
    const now = new Date();
    const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const overdueStay = {
      id: "stay-overdue",
      hotelId: "hotel-1",
      roomId: "room-101",
      reservationCode: "RES-OVERDUE",
      guestDisplayName: "Khach Qua Han Tra Phong",
      status: GuestStayStatus.ACTIVE,
      plannedCheckInAt: yesterday,
      plannedCheckOutAt: twoHoursAgo,
      checkedInAt: yesterday,
      checkedOutAt: null,
      occupants: [],
    };

    // When viewing today's date, the overdue stay is still occupying the room
    const todayStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);

    const prisma = createMockPrisma({
      room: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: "room-101",
            hotelId: "hotel-1",
            code: "VSH_ROOM_0101",
            roomNumber: "101",
            status: RoomStatus.OCCUPIED,
            guestStays: [overdueStay],
            qrCodes: [],
          },
        ]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([overdueStay]),
      },
    });

    const repository = new HotelRoomsRepository(prisma as any);
    const result = await repository.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: todayStr,
      timezone: "Asia/Ho_Chi_Minh",
    });

    const room = result.items[0];
    expect(room.projectedStatus).toBe(RoomStatus.OCCUPIED);
    expect(room.guestStays).toHaveLength(1);
    expect(room.guestStays[0].id).toBe("stay-overdue");
    expect(room.projectedStay).toBeDefined();
    expect(room.projectedStay.id).toBe("stay-overdue");
  });

  it("persists and returns Room.zone and RoomType.maxOccupancy", async () => {
    const roomWithZone = {
      id: "room-zone-1",
      hotelId: "hotel-1",
      code: "VSH_ROOM_0201",
      roomNumber: "201",
      floor: "2",
      zone: "Khu Villa Ho Boi",
      type: "DELUXE_VILLA",
      roomTypeId: "rt-villa",
      roomType: {
        id: "rt-villa",
        name: "DELUXE_VILLA",
        basePrice: new Prisma.Decimal(2500000),
        maxOccupancy: 4,
      },
      price: new Prisma.Decimal(2500000),
      maxActiveGuestDevices: 4,
      status: RoomStatus.AVAILABLE,
      createdAt: new Date(),
      updatedAt: new Date(),
      qrCodes: [],
      guestStays: [],
    };

    const prisma = createMockPrisma({
      room: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([roomWithZone]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
    });

    const repository = new HotelRoomsRepository(prisma as any);
    const result = await repository.listRooms({ hotelId: "hotel-1" }, 0, 20);

    expect(result.items).toHaveLength(1);
    const item = result.items[0];
    expect(item.zone).toBe("Khu Villa Ho Boi");
    expect(item.maxOccupancy).toBe(4);
    expect(item.physicalStatus).toBe(RoomStatus.AVAILABLE);
    expect(item.projectedStatus).toBe(RoomStatus.AVAILABLE);
  });

  it("keeps legacy null capacity and room type unknown (null), not falsely zero", async () => {
    const legacyRoom = {
      id: "room-legacy-1",
      hotelId: "hotel-1",
      code: "VSH_ROOM_0099",
      roomNumber: "99",
      floor: null,
      zone: null,
      type: "LEGACY_ROOM",
      roomTypeId: null,
      roomType: null,
      price: new Prisma.Decimal(500000),
      maxActiveGuestDevices: 2,
      status: RoomStatus.AVAILABLE,
      createdAt: new Date(),
      updatedAt: new Date(),
      qrCodes: [],
      guestStays: [],
    };

    const prisma = createMockPrisma({
      room: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([legacyRoom]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      roomType: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    });

    const repository = new HotelRoomsRepository(prisma as any);
    const result = await repository.listRooms({ hotelId: "hotel-1" }, 0, 20);
    const item = result.items[0];
    expect(item.maxOccupancy).toBeNull();
    expect(item.maxOccupancy).not.toBe(0);
    expect(item.zone).toBeNull();

    prisma.room.findMany = jest.fn().mockResolvedValue([legacyRoom]);
    const types = await repository.listRoomTypes("hotel-1");
    expect(types).toHaveLength(1);
    expect(types[0].maxOccupancy).toBeNull();
    expect(types[0].maxOccupancy).not.toBe(0);
  });

  it("does not mutate physical room status for future booking", async () => {
    const futureCheckIn = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const futureCheckOut = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);

    const tx = {
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-101",
          hotelId: "hotel-1",
          status: RoomStatus.AVAILABLE,
          roomTypeId: "rt-deluxe",
          roomType: { id: "rt-deluxe", maxOccupancy: 2 },
        }),
        updateMany: jest.fn(),
      },
      guestStay: {
        create: jest.fn().mockResolvedValue({
          id: "stay-future-1",
          hotelId: "hotel-1",
          roomId: "room-101",
          reservationCode: "VSH_RES_FUT_1",
          status: GuestStayStatus.RESERVED,
        }),
      },
      folio: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      domainEvent: {
        create: jest.fn(),
      },
    };

    const prisma = {
      $transaction: jest.fn(async (cb: (client: any) => any) => cb(tx)),
    };

    const repository = new HotelRoomsRepository(prisma as any);
    await repository.createStay({
      hotelId: "hotel-1",
      roomId: "room-101",
      guestDisplayName: "Future Guest",
      plannedCheckInAt: futureCheckIn,
      plannedCheckOutAt: futureCheckOut,
      createdByUserId: "user-1",
      tenantId: "tenant-1",
      generateReservationCode: async () => "VSH_RES_FUT_1",
      generateFolioNumber: async () => "FOL-001",
    });

    expect(tx.room.updateMany).not.toHaveBeenCalled();
    expect(tx.guestStay.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: GuestStayStatus.RESERVED,
          plannedCheckInAt: futureCheckIn,
        }),
      }),
    );
  });

  it("respects half-open reservation intervals [checkIn, checkOut) so arriving reservation on date D projects accurately", async () => {
    const resArriving = {
      id: "res-arriving",
      hotelId: "hotel-1",
      roomId: "room-101",
      reservationCode: "RES-ARRIVING",
      guestDisplayName: "Khach Den Ngay 20",
      status: ReservationStatus.CONFIRMED,
      plannedCheckInAt: new Date("2026-11-20T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-11-22T05:00:00.000Z"),
      nightlyRateSnapshot: new Prisma.Decimal(1000000),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const prisma = createMockPrisma({
      reservation: {
        findMany: jest.fn().mockResolvedValue([resArriving]),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    });

    const repository = new HotelRoomsRepository(prisma as any);
    const result = await repository.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: "2026-11-20",
      timezone: "Asia/Ho_Chi_Minh",
    });

    const room = result.items[0];
    expect(room.projectedStatus).toBe(RoomStatus.RESERVED);
    expect(room.projectedReservation.reservationCode).toBe("RES-ARRIVING");
    expect(room.statusConflictCode).toBeNull();
  });

  it("detects status conflicts: NON_SELLABLE_OCCUPIED_CONFLICT and AVAILABLE_WITH_ACTIVE_STAY_CONFLICT", async () => {
    const activeStay = {
      id: "stay-active",
      hotelId: "hotel-1",
      roomId: "room-101",
      status: GuestStayStatus.ACTIVE,
      plannedCheckInAt: new Date(),
      plannedCheckOutAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      checkedInAt: new Date(),
      checkedOutAt: null,
      occupants: [],
    };

    const prisma1 = createMockPrisma({
      room: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: "room-101",
            hotelId: "hotel-1",
            roomNumber: "101",
            status: RoomStatus.MAINTENANCE,
            guestStays: [activeStay],
            qrCodes: [],
          },
        ]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
    });

    const repo1 = new HotelRoomsRepository(prisma1 as any);
    const result1 = await repo1.listRooms({ hotelId: "hotel-1" }, 0, 20);
    expect(result1.items[0].statusConflictCode).toBe("NON_SELLABLE_OCCUPIED_CONFLICT");

    const prisma2 = createMockPrisma({
      room: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: "room-101",
            hotelId: "hotel-1",
            roomNumber: "101",
            status: RoomStatus.AVAILABLE,
            guestStays: [activeStay],
            qrCodes: [],
          },
        ]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
    });

    const repo2 = new HotelRoomsRepository(prisma2 as any);
    const result2 = await repo2.listRooms({ hotelId: "hotel-1" }, 0, 20);
    expect(result2.items[0].statusConflictCode).toBe("AVAILABLE_WITH_ACTIVE_STAY_CONFLICT");
  });

  it("preserves PROCESSING status on today businessDate without downgrading to AVAILABLE", async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(
      new Date(),
    );
    const prisma = createMockPrisma({
      room: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: "room-dirty",
            hotelId: "hotel-1",
            code: "VSH_ROOM_0201",
            roomNumber: "201",
            floor: "2",
            type: "DELUXE",
            roomTypeId: "rt-deluxe",
            price: new Prisma.Decimal(1200000),
            maxActiveGuestDevices: 3,
            status: RoomStatus.PROCESSING,
            createdAt: new Date(),
            updatedAt: new Date(),
            qrCodes: [],
            guestStays: [],
          },
        ]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
    });
    const repo = new HotelRoomsRepository(prisma as any);
    const result = await repo.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: today,
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].projectedStatus).toBe(RoomStatus.PROCESSING);
  });

  it("filters rooms by projectedStatus and computes global byStatus and totalAvailable", async () => {
    const futureDate = "2026-12-20";
    const room1 = {
      id: "room-101",
      hotelId: "hotel-1",
      code: "VSH_ROOM_0101",
      roomNumber: "101",
      floor: "1",
      type: "DELUXE",
      roomTypeId: "rt-deluxe",
      price: new Prisma.Decimal(1200000),
      maxActiveGuestDevices: 3,
      status: RoomStatus.AVAILABLE,
      createdAt: new Date(),
      updatedAt: new Date(),
      qrCodes: [],
      guestStays: [],
    };
    const room2 = {
      ...room1,
      id: "room-102",
      code: "VSH_ROOM_0102",
      roomNumber: "102",
    };

    let roomFindCount = 0;
    const prisma = createMockPrisma({
      room: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockImplementation(async () => {
          roomFindCount += 1;
          if (roomFindCount === 1 || roomFindCount === 2) {
            return [
              { id: "room-101", status: RoomStatus.AVAILABLE, floor: "1", type: "DELUXE" },
              { id: "room-102", status: RoomStatus.AVAILABLE, floor: "1", type: "DELUXE" },
            ];
          }
          return [room2];
        }),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      reservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "res-102",
            hotelId: "hotel-1",
            roomId: "room-102",
            roomTypeSnapshot: "DELUXE",
            reservationCode: "RES-102",
            groupCode: null,
            guestDisplayName: "Le Thi B",
            guestPhone: "0901234567",
            status: ReservationStatus.CONFIRMED,
            plannedCheckInAt: new Date("2026-12-20T07:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-12-22T05:00:00.000Z"),
            nightlyRateSnapshot: new Prisma.Decimal(1200000),
            assignedAt: new Date(),
            assignedByUserId: "u-1",
            checkedInAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      },
    });

    const repo = new HotelRoomsRepository(prisma as any);
    const result = await repo.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: futureDate,
      timezone: "Asia/Ho_Chi_Minh",
      filterStatus: RoomStatus.OCCUPIED,
    });

    expect(result.total).toBe(1);
    expect(result.items.map((r: any) => r.id)).toEqual(["room-102"]);
    expect(result.items[0].projectedStatus).toBe(RoomStatus.RESERVED);
    expect(result.items[0].projectedReservation?.reservationCode).toBe("RES-102");
    expect(result.totalAvailable).toBe(1);
    expect(result.byStatus.available).toBe(1);
    expect(result.byStatus.reserved).toBe(1);
  });

  it("excludes departing checkout-day reservation (<= 14:00) and projects arriving turnaround guest on businessDate", async () => {
    const departingReservation = {
      id: "res-departing",
      hotelId: "hotel-1",
      roomId: "room-101",
      roomTypeSnapshot: "DELUXE",
      reservationCode: "RES-DEPARTING",
      groupCode: null,
      guestDisplayName: "Khach Tra Phong Sang 12",
      guestPhone: "0901000001",
      status: ReservationStatus.CONFIRMED,
      // 2026-12-10 14:00 -> 2026-12-12 12:00 Asia/Ho_Chi_Minh
      plannedCheckInAt: new Date("2026-12-10T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-12-12T05:00:00.000Z"),
      nightlyRateSnapshot: new Prisma.Decimal(1200000),
      assignedAt: new Date(),
      assignedByUserId: "u-1",
      checkedInAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const arrivingReservation = {
      id: "res-arriving",
      hotelId: "hotel-1",
      roomId: "room-101",
      roomTypeSnapshot: "DELUXE",
      reservationCode: "RES-ARRIVING-TURNAROUND",
      groupCode: null,
      guestDisplayName: "Khach Den Chieu 12",
      guestPhone: "0901000002",
      status: ReservationStatus.CONFIRMED,
      // 2026-12-12 14:00 -> 2026-12-14 12:00 Asia/Ho_Chi_Minh
      plannedCheckInAt: new Date("2026-12-12T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-12-14T05:00:00.000Z"),
      nightlyRateSnapshot: new Prisma.Decimal(1200000),
      assignedAt: new Date(),
      assignedByUserId: "u-1",
      checkedInAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Case 1: Only departing reservation exists -> Dec 12 is FREE (AVAILABLE)
    const prismaFree = createMockPrisma({
      reservation: {
        findMany: jest.fn().mockResolvedValue([departingReservation]),
      },
    });
    const repoFree = new HotelRoomsRepository(prismaFree as any);
    const freeResult = await repoFree.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: "2026-12-12",
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(freeResult.items[0].projectedStatus).toBe(RoomStatus.AVAILABLE);
    expect(freeResult.items[0].projectedReservation).toBeUndefined();
    expect(freeResult.items[0].upcomingReservation).toBeUndefined();
    expect(prismaFree.reservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { plannedCheckOutAt: { gt: new Date("2026-12-12T07:00:00.000Z") } },
            { plannedCheckInAt: { gte: new Date("2026-12-11T17:00:00.000Z") } },
          ],
        }),
      }),
    );

    // Case 2: Both departing and arriving turnaround reservations exist -> projects ARRIVING guest
    const prismaTurnaround = createMockPrisma({
      reservation: {
        findMany: jest.fn().mockResolvedValue([departingReservation, arrivingReservation]),
      },
    });
    const repoTurnaround = new HotelRoomsRepository(prismaTurnaround as any);
    const turnaroundResult = await repoTurnaround.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: "2026-12-12",
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(turnaroundResult.items[0].projectedStatus).toBe(RoomStatus.RESERVED);
    expect(turnaroundResult.items[0].projectedReservation?.reservationCode).toBe(
      "RES-ARRIVING-TURNAROUND",
    );
    expect(turnaroundResult.items[0].projectedReservation?.guestDisplayName).toBe(
      "Khach Den Chieu 12",
    );
    expect(turnaroundResult.items[0].upcomingReservation?.reservationCode).toBe(
      "RES-ARRIVING-TURNAROUND",
    );

    // Case 3: Same-day day-use reservation (08:00 -> 12:00 VN on Dec 12) still occupies Dec 12
    const dayUseReservation = {
      ...arrivingReservation,
      id: "res-day-use",
      reservationCode: "RES-DAY-USE",
      plannedCheckInAt: new Date("2026-12-12T01:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-12-12T05:00:00.000Z"),
    };
    const prismaDayUse = createMockPrisma({
      reservation: {
        findMany: jest.fn().mockResolvedValue([dayUseReservation]),
      },
    });
    const repoDayUse = new HotelRoomsRepository(prismaDayUse as any);
    const dayUseResult = await repoDayUse.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: "2026-12-12",
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(dayUseResult.items[0].projectedStatus).toBe(RoomStatus.RESERVED);
    expect(dayUseResult.items[0].projectedReservation?.reservationCode).toBe("RES-DAY-USE");
  });

  it("queries earliest active future reservation for a room via findActiveFutureReservationsForRoom", async () => {
    const now = new Date("2026-12-10T03:00:00.000Z");
    const reservation = {
      id: "res-1",
      reservationCode: "VSH_RES_0100",
      guestDisplayName: "Nguyen Van Dat Truoc",
      plannedCheckInAt: new Date("2026-12-15T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-12-17T05:00:00.000Z"),
    };
    const prisma = createMockPrisma({
      reservation: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(reservation),
      },
    });
    const repo = new HotelRoomsRepository(prisma as any);
    const found = await repo.findActiveFutureReservationsForRoom("hotel-1", "room-101", now);

    expect(found).toEqual(reservation);
    expect(prisma.reservation.findFirst).toHaveBeenCalledWith({
      where: {
        hotelId: "hotel-1",
        roomId: "room-101",
        status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.ARRIVAL_READY] },
        plannedCheckOutAt: { gt: now },
      },
      orderBy: [{ plannedCheckInAt: "asc" }],
      select: {
        id: true,
        reservationCode: true,
        guestDisplayName: true,
        plannedCheckInAt: true,
        plannedCheckOutAt: true,
      },
    });
  });

  it("projects projectedBlock and BLOCKED/MAINTENANCE status on blocked dates, and AVAILABLE on unblocked or end-day 12:00 boundary", async () => {
    const maintenanceBlock = {
      id: "blk-1",
      hotelId: "hotel-1",
      roomId: "room-101",
      kind: RoomBlockKind.MAINTENANCE,
      // 2026-12-10 14:00 -> 2026-12-12 12:00 Asia/Ho_Chi_Minh
      startAt: new Date("2026-12-10T07:00:00.000Z"),
      endAt: new Date("2026-12-12T05:00:00.000Z"),
      reason: "Bảo trì điều hòa",
      createdByUserId: "user-1",
      createdAt: new Date("2026-12-01T00:00:00.000Z"),
      updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    };

    // Day inside block: 2026-12-11 -> projectedStatus = MAINTENANCE, projectedBlock populated
    const prismaBlocked = createMockPrisma({
      roomBlock: {
        findMany: jest.fn().mockResolvedValue([maintenanceBlock]),
      },
    });
    const repoBlocked = new HotelRoomsRepository(prismaBlocked as any);
    const blockedResult = await repoBlocked.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: "2026-12-11",
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(blockedResult.items[0].projectedStatus).toBe(RoomStatus.MAINTENANCE);
    expect(blockedResult.items[0].projectedBlock).toMatchObject({
      id: "blk-1",
      kind: RoomBlockKind.MAINTENANCE,
      reason: "Bảo trì điều hòa",
    });
    expect(blockedResult.byStatus.maintenance).toBe(1);
    expect(blockedResult.totalAvailable).toBe(0);

    // End-day checkout boundary: 2026-12-12 (endAt = 12:00 <= 14:00) -> AVAILABLE, projectedBlock = null
    const prismaEndDay = createMockPrisma({
      roomBlock: {
        findMany: jest.fn().mockResolvedValue([maintenanceBlock]),
      },
    });
    const repoEndDay = new HotelRoomsRepository(prismaEndDay as any);
    const endDayResult = await repoEndDay.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: "2026-12-12",
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(endDayResult.items[0].projectedStatus).toBe(RoomStatus.AVAILABLE);
    expect(endDayResult.items[0].projectedBlock).toBeNull();
    expect(endDayResult.byStatus.available).toBe(1);
    expect(endDayResult.byStatus.maintenance).toBe(0);

    // Unblocked date: 2026-12-15 -> AVAILABLE
    const prismaFree = createMockPrisma({
      roomBlock: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    });
    const repoFree = new HotelRoomsRepository(prismaFree as any);
    const freeResult = await repoFree.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: "2026-12-15",
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(freeResult.items[0].projectedStatus).toBe(RoomStatus.AVAILABLE);
    expect(freeResult.items[0].projectedBlock).toBeNull();
  });

  it("filters by BLOCKED projectedStatus and flags NON_SELLABLE_OCCUPIED_CONFLICT when block overlaps reservation", async () => {
    const blockedBlock = {
      id: "blk-2",
      hotelId: "hotel-1",
      roomId: "room-101",
      kind: RoomBlockKind.BLOCKED,
      startAt: new Date("2026-12-20T07:00:00.000Z"),
      endAt: new Date("2026-12-22T05:00:00.000Z"),
      reason: "Khóa phòng VIP",
      createdByUserId: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    let roomFindCount = 0;
    const prismaFilter = createMockPrisma({
      room: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockImplementation(async () => {
          roomFindCount += 1;
          if (roomFindCount === 1 || roomFindCount === 2) {
            return [
              { id: "room-101", status: RoomStatus.AVAILABLE, floor: "1", type: "DELUXE" },
              { id: "room-102", status: RoomStatus.AVAILABLE, floor: "1", type: "DELUXE" },
            ];
          }
          return [
            {
              id: "room-101",
              hotelId: "hotel-1",
              code: "VSH_ROOM_0101",
              roomNumber: "101",
              floor: "1",
              type: "DELUXE",
              roomTypeId: "rt-deluxe",
              price: new Prisma.Decimal(1200000),
              maxActiveGuestDevices: 3,
              status: RoomStatus.AVAILABLE,
              createdAt: new Date(),
              updatedAt: new Date(),
              qrCodes: [],
              guestStays: [],
            },
          ];
        }),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      roomBlock: {
        findMany: jest.fn().mockResolvedValue([blockedBlock]),
      },
    });
    const repoFilter = new HotelRoomsRepository(prismaFilter as any);
    const filtered = await repoFilter.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: "2026-12-20",
      timezone: "Asia/Ho_Chi_Minh",
      filterStatus: RoomStatus.BLOCKED,
    });

    expect(filtered.total).toBe(1);
    expect(filtered.items.map((r: any) => r.id)).toEqual(["room-101"]);
    expect(filtered.items[0].projectedStatus).toBe(RoomStatus.BLOCKED);
    expect(filtered.byStatus.blocked).toBe(1);
    expect(filtered.byStatus.available).toBe(1);

    // Block + overlapping reservation triggers NON_SELLABLE_OCCUPIED_CONFLICT
    const prismaConflict = createMockPrisma({
      roomBlock: {
        findMany: jest.fn().mockResolvedValue([blockedBlock]),
      },
      reservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "res-overlap",
            hotelId: "hotel-1",
            roomId: "room-101",
            reservationCode: "RES-OVL",
            guestDisplayName: "Khach Trung",
            status: ReservationStatus.CONFIRMED,
            plannedCheckInAt: new Date("2026-12-20T07:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-12-22T05:00:00.000Z"),
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      },
    });
    const repoConflict = new HotelRoomsRepository(prismaConflict as any);
    const conflictRes = await repoConflict.listRooms({ hotelId: "hotel-1" }, 0, 20, {
      businessDate: "2026-12-20",
      timezone: "Asia/Ho_Chi_Minh",
    });
    expect(conflictRes.items[0].statusConflictCode).toBe("NON_SELLABLE_OCCUPIED_CONFLICT");
  });

  it("createRoomBlock rejects overlaps with active stay, active reservation, or existing block and succeeds on free dates", async () => {
    const startAt = new Date("2026-12-10T07:00:00.000Z");
    const endAt = new Date("2026-12-12T05:00:00.000Z");

    const buildRepo = (txOverrides: Record<string, any> = {}) => {
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: "room-101" }]),
        room: {
          findFirst: jest.fn().mockResolvedValue({ id: "room-101", hotelId: "hotel-1" }),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        roomBlock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockImplementation(async ({ data }: any) => ({
            id: "blk-created",
            ...data,
            releasedAt: null,
            releasedByUserId: null,
            createdAt: new Date("2026-12-01T00:00:00.000Z"),
            updatedAt: new Date("2026-12-01T00:00:00.000Z"),
          })),
        },
        ...txOverrides,
      };
      const prisma = {
        $transaction: jest.fn(async (cb: (client: any) => any) => cb(tx)),
      };
      return { repo: new HotelRoomsRepository(prisma as any), tx };
    };

    // 1. Overlap with active stay
    const { repo: repoStay, tx: txStay } = buildRepo({
      guestStay: { findFirst: jest.fn().mockResolvedValue({ id: "stay-1" }) },
    });
    await expect(
      repoStay.createRoomBlock({
        hotelId: "hotel-1",
        roomId: "room-101",
        kind: RoomBlockKind.BLOCKED,
        startAt,
        endAt,
        actorUserId: "user-1",
      }),
    ).rejects.toThrow(
      "Không thể khóa/bảo trì phòng vì trùng với lượt khách đang lưu trú trong khoảng thời gian này",
    );
    expect(txStay.roomBlock.create).not.toHaveBeenCalled();

    // 2. Overlap with active reservation
    const { repo: repoRes, tx: txRes } = buildRepo({
      reservation: {
        findFirst: jest.fn().mockResolvedValue({
          id: "res-1",
          reservationCode: "VSH_RES_0099",
          guestDisplayName: "Nguyen Van Dat",
          plannedCheckInAt: new Date("2026-12-11T07:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-12-13T05:00:00.000Z"),
        }),
      },
    });
    await expect(
      repoRes.createRoomBlock({
        hotelId: "hotel-1",
        roomId: "room-101",
        kind: RoomBlockKind.MAINTENANCE,
        startAt,
        endAt,
        actorUserId: "user-1",
        timezone: "Asia/Ho_Chi_Minh",
      }),
    ).rejects.toThrow("VSH_RES_0099 (Nguyen Van Dat, từ 2026-12-11 đến 2026-12-13)");
    expect(txRes.roomBlock.create).not.toHaveBeenCalled();

    // 3. Overlap with existing block
    const { repo: repoBlk, tx: txBlk } = buildRepo({
      roomBlock: {
        findFirst: jest.fn().mockResolvedValue({
          id: "blk-existing",
          kind: RoomBlockKind.BLOCKED,
          startAt,
          endAt,
          reason: "Existing",
        }),
        create: jest.fn(),
      },
    });
    await expect(
      repoBlk.createRoomBlock({
        hotelId: "hotel-1",
        roomId: "room-101",
        kind: RoomBlockKind.BLOCKED,
        startAt,
        endAt,
        actorUserId: "user-1",
      }),
    ).rejects.toThrow("Phòng đã có lịch khóa hoặc bảo trì trùng khoảng thời gian này");
    expect(txBlk.roomBlock.create).not.toHaveBeenCalled();

    // 4. Succeeds on free dates
    const { repo: repoOk, tx: txOk } = buildRepo();
    const created = await repoOk.createRoomBlock({
      hotelId: "hotel-1",
      roomId: "room-101",
      kind: RoomBlockKind.MAINTENANCE,
      startAt,
      endAt,
      reason: "Sửa ống nước",
      actorUserId: "user-1",
    });
    expect(created).toMatchObject({
      id: "blk-created",
      hotelId: "hotel-1",
      roomId: "room-101",
      kind: RoomBlockKind.MAINTENANCE,
      reason: "Sửa ống nước",
      createdByUserId: "user-1",
    });
    expect(txOk.roomBlock.create).toHaveBeenCalledTimes(1);
  });

  it("releaseRoomBlock soft-releases an active block and returns null when absent", async () => {
    const existing = {
      id: "blk-1",
      hotelId: "hotel-1",
      roomId: "room-101",
      releasedAt: null,
    };
    const prisma = createMockPrisma({
      roomBlock: {
        findFirst: jest.fn().mockResolvedValueOnce(existing).mockResolvedValueOnce(null),
        update: jest.fn().mockImplementation(async ({ data }: any) => ({
          ...existing,
          ...data,
        })),
      },
    });
    const repo = new HotelRoomsRepository(prisma as any);

    const released = await repo.releaseRoomBlock("hotel-1", "room-101", "blk-1", "user-2");
    expect(released).toMatchObject({
      id: "blk-1",
      roomId: "room-101",
      releasedByUserId: "user-2",
      releasedAt: expect.any(Date),
    });

    const missing = await repo.releaseRoomBlock("hotel-1", "room-101", "blk-missing", "user-2");
    expect(missing).toBeNull();
  });

  it("createStay rejects booking when an overlapping RoomBlock exists", async () => {
    const futureCheckIn = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const futureCheckOut = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    const tx = {
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-101",
          hotelId: "hotel-1",
          status: RoomStatus.AVAILABLE,
          roomTypeId: "rt-deluxe",
          roomType: { id: "rt-deluxe", maxOccupancy: 2 },
        }),
        updateMany: jest.fn(),
      },
      guestStay: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      reservation: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      roomBlock: {
        findFirst: jest.fn().mockResolvedValue({
          id: "blk-future",
          kind: RoomBlockKind.MAINTENANCE,
          startAt: futureCheckIn,
          endAt: futureCheckOut,
          reason: "Bảo trì",
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (cb: (client: any) => any) => cb(tx)),
    };
    const repo = new HotelRoomsRepository(prisma as any);
    await expect(
      repo.createStay({
        hotelId: "hotel-1",
        roomId: "room-101",
        guestDisplayName: "Future Guest",
        plannedCheckInAt: futureCheckIn,
        plannedCheckOutAt: futureCheckOut,
        createdByUserId: "user-1",
        tenantId: "tenant-1",
        generateReservationCode: async () => "VSH_RES_FUT_1",
        generateFolioNumber: async () => "FOL-001",
      }),
    ).rejects.toThrow("Phòng đang có lịch khóa hoặc bảo trì trong khoảng thời gian này");
    expect(tx.guestStay.create).not.toHaveBeenCalled();
  });
});
