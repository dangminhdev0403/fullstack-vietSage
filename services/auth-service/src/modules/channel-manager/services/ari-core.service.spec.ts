import { AriCoreService } from "./ari-core.service";

describe("AriCoreService.getInventoryGrid hardening", () => {
  it("subtracts unassigned reservations via roomTypeId and takes max of av.blockedRooms and live RoomBlock", async () => {
    const prisma: any = {
      room: {
        findMany: jest.fn().mockResolvedValue([
          { id: "room-1", type: "Deluxe", roomTypeId: "rt-deluxe" },
          { id: "room-2", type: "Deluxe", roomTypeId: "rt-deluxe" },
          { id: "room-3", type: "Deluxe", roomTypeId: "rt-deluxe" },
        ]),
      },
      roomType: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: "rt-deluxe", name: "Deluxe", normalizedKey: "deluxe", basePrice: 1_000_000 },
          ]),
      },
      reservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            roomId: null,
            roomTypeId: "rt-deluxe",
            roomTypeSnapshot: null,
            plannedCheckInAt: new Date("2026-12-10T07:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-12-12T05:00:00.000Z"),
          },
        ]),
      },
      roomBlock: {
        findMany: jest.fn().mockResolvedValue([
          {
            roomId: "room-1",
            startAt: new Date("2026-12-10T07:00:00.000Z"),
            endAt: new Date("2026-12-11T05:00:00.000Z"),
          },
        ]),
      },
      channelDailyAvailability: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      channelDailyRestriction: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const readiness: any = {
      resolveReadiness: jest.fn().mockResolvedValue({
        propertyBlockers: [],
        roomTypes: [{ roomType: "Deluxe", blockers: [] }],
      }),
    };

    const service = new AriCoreService(prisma, readiness);
    const grid = await service.getInventoryGrid("hotel-1", "2026-12-10", "2026-12-11", "Deluxe");

    expect(grid.roomTypes).toHaveLength(1);
    const day1 = grid.roomTypes[0].days[0];
    expect(day1.totalRooms).toBe(3);
    expect(day1.bookedRooms).toBe(1);
    expect(day1.blockedRooms).toBe(1);
    expect(day1.availableRooms).toBe(1);
  });

  it("subtracts walk-in GuestStay (reservationId=null) and excludes NON_SELLABLE_ROOM_STATUSES", async () => {
    const prisma: any = {
      room: {
        findMany: jest.fn().mockResolvedValue([
          { id: "room-1", type: "Deluxe", roomTypeId: "rt-deluxe", status: "OCCUPIED" },
          { id: "room-2", type: "Deluxe", roomTypeId: "rt-deluxe", status: "AVAILABLE" },
          { id: "room-3", type: "Deluxe", roomTypeId: "rt-deluxe", status: "MAINTENANCE" },
        ]),
      },
      roomType: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: "rt-deluxe", name: "Deluxe", normalizedKey: "deluxe", basePrice: 1_000_000 },
          ]),
      },
      reservation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "stay-walkin-1",
            reservationId: null,
            roomId: "room-1",
            status: "ACTIVE",
            plannedCheckInAt: new Date("2026-12-10T07:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-12-12T05:00:00.000Z"),
          },
        ]),
      },
      roomBlock: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      channelDailyAvailability: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      channelDailyRestriction: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const readiness: any = {
      resolveReadiness: jest.fn().mockResolvedValue({
        propertyBlockers: [],
        roomTypes: [{ roomType: "Deluxe", blockers: [] }],
      }),
    };

    const service = new AriCoreService(prisma, readiness);
    const grid = await service.getInventoryGrid("hotel-1", "2026-12-10", "2026-12-11", "Deluxe");

    expect(grid.roomTypes).toHaveLength(1);
    const day1 = grid.roomTypes[0].days[0];
    expect(day1.totalRooms).toBe(2);
    expect(day1.bookedRooms).toBe(1);
    expect(day1.availableRooms).toBe(1);
  });

  it("caps overrideAvailable by physical availability so pre-bookings cannot oversell", async () => {
    const prisma: any = {
      room: {
        findMany: jest.fn().mockResolvedValue([
          { id: "room-1", type: "Deluxe", roomTypeId: "rt-deluxe", status: "AVAILABLE" },
          { id: "room-2", type: "Deluxe", roomTypeId: "rt-deluxe", status: "AVAILABLE" },
        ]),
      },
      roomType: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: "rt-deluxe", name: "Deluxe", normalizedKey: "deluxe", basePrice: 1_000_000 },
          ]),
      },
      reservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "res-1",
            roomId: null,
            roomTypeId: "rt-deluxe",
            roomTypeSnapshot: null,
            plannedCheckInAt: new Date("2026-12-10T07:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-12-12T05:00:00.000Z"),
          },
        ]),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "stay-walkin-1",
            reservationId: null,
            roomId: "room-1",
            status: "ACTIVE",
            plannedCheckInAt: new Date("2026-12-10T07:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-12-12T05:00:00.000Z"),
          },
        ]),
      },
      roomBlock: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      channelDailyAvailability: {
        findMany: jest.fn().mockResolvedValue([
          {
            roomType: "Deluxe",
            date: new Date("2026-12-10T00:00:00.000Z"),
            totalRooms: 5,
            overrideAvailable: 3,
            blockedRooms: 0,
          },
        ]),
      },
      channelDailyRestriction: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const readiness: any = {
      resolveReadiness: jest.fn().mockResolvedValue({
        propertyBlockers: [],
        roomTypes: [{ roomType: "Deluxe", blockers: [] }],
      }),
    };

    const service = new AriCoreService(prisma, readiness);
    const grid = await service.getInventoryGrid("hotel-1", "2026-12-10", "2026-12-10", "Deluxe");
    const day1 = grid.roomTypes[0].days[0];
    expect(day1.totalRooms).toBe(2);
    expect(day1.bookedRooms).toBe(2);
    expect(day1.availableRooms).toBe(0);
  });
});
