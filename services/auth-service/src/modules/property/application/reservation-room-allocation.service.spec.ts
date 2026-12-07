import { ConflictException } from "@nestjs/common";
import { RoomStatus } from "@prisma/client";
import { ReservationRoomAllocationService } from "./reservation-room-allocation.service";

describe("ReservationRoomAllocationService unassigned CONFIRMED pool guard", () => {
  const checkInAt = new Date("2026-12-10T07:00:00.000Z");
  const checkOutAt = new Date("2026-12-12T05:00:00.000Z");

  function buildTx(unassignedRows: Array<{ id: string; roomTypeId: string; roomTypeSnapshot: string }>) {
    return {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "room-1" }]),
      roomType: {
        findFirst: jest.fn().mockResolvedValue({
          id: "rt-deluxe",
          name: "Deluxe",
          normalizedKey: "deluxe",
          maxOccupancy: 2,
        }),
      },
      room: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "room-1",
            hotelId: "hotel-1",
            roomNumber: "101",
            roomTypeId: "rt-deluxe",
            type: "Deluxe",
            status: RoomStatus.AVAILABLE,
            floor: "1",
            price: 1_000_000,
            roomType: { id: "rt-deluxe", name: "Deluxe", normalizedKey: "deluxe", maxOccupancy: 2 },
          },
          {
            id: "room-2",
            hotelId: "hotel-1",
            roomNumber: "102",
            roomTypeId: "rt-deluxe",
            type: "Deluxe",
            status: RoomStatus.AVAILABLE,
            floor: "1",
            price: 1_000_000,
            roomType: { id: "rt-deluxe", name: "Deluxe", normalizedKey: "deluxe", maxOccupancy: 2 },
          },
        ]),
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          hotelId: "hotel-1",
          roomNumber: "101",
          roomTypeId: "rt-deluxe",
          type: "Deluxe",
          status: RoomStatus.AVAILABLE,
          floor: "1",
          price: 1_000_000,
          roomType: { id: "rt-deluxe", name: "Deluxe", normalizedKey: "deluxe", maxOccupancy: 2 },
        }),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      reservation: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([]) // assigned overlapping reservations
          .mockResolvedValueOnce(unassignedRows), // unassigned CONFIRMED reservations
        findFirst: jest.fn().mockResolvedValue(null),
      },
      roomBlock: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as any;
  }

  it("throws NO_AVAILABLE_ROOM when unassigned CONFIRMED reservations consume all free physical rooms", async () => {
    const service = new ReservationRoomAllocationService();
    const tx = buildTx([
      { id: "res-u1", roomTypeId: "rt-deluxe", roomTypeSnapshot: "Deluxe" },
      { id: "res-u2", roomTypeId: "rt-deluxe", roomTypeSnapshot: "Deluxe" },
    ]);

    await expect(
      service.allocateRoom(tx, {
        hotelId: "hotel-1",
        roomTypeId: "rt-deluxe",
        interval: { checkInAt, checkOutAt },
        mode: "auto",
      }),
    ).rejects.toThrow(ConflictException);
  });

  it("allows auto allocation when excludedReservationId is one of the unassigned CONFIRMED reservations", async () => {
    const service = new ReservationRoomAllocationService();
    const tx = buildTx([
      { id: "res-u2", roomTypeId: "rt-deluxe", roomTypeSnapshot: "Deluxe" },
    ]);

    const allocated = await service.allocateRoom(tx, {
      hotelId: "hotel-1",
      roomTypeId: "rt-deluxe",
      interval: { checkInAt, checkOutAt },
      mode: "auto",
      excludedReservationId: "res-u1",
    });

    expect(allocated.roomId).toBe("room-1");
  });
});
