import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { GuestStayStatus, Prisma, ReservationStatus, RoomStatus } from "@prisma/client";
import { ReservationRoomAllocationService } from "../application/reservation-room-allocation.service";

describe("ReservationRoomAllocationService", () => {
  let service: ReservationRoomAllocationService;

  beforeEach(() => {
    service = new ReservationRoomAllocationService();
  });

  const hotelId = "hotel-test-1";
  const deluxeType = { id: "type-deluxe", name: "Deluxe Double", normalizedKey: "deluxe double" };
  const standardType = {
    id: "type-standard",
    name: "Standard Single",
    normalizedKey: "standard single",
  };

  const createMockTx = (overrides: {
    roomTypes?: any[];
    rooms?: any[];
    reservations?: any[];
    guestStays?: any[];
    roomBlocks?: any[];
    rawQueryError?: Error;
  }) => {
    const roomTypes = overrides.roomTypes ?? [deluxeType, standardType];
    const rooms = overrides.rooms ?? [];
    const reservations = overrides.reservations ?? [];
    const guestStays = overrides.guestStays ?? [];
    const roomBlocks = overrides.roomBlocks ?? [];

    const queryRawUnsafeMock = jest
      .fn()
      .mockImplementation(async (query: string, ...params: any[]) => {
        if (overrides.rawQueryError) {
          throw overrides.rawQueryError;
        }
        return [];
      });

    return {
      $queryRawUnsafe: queryRawUnsafeMock,
      roomType: {
        findFirst: jest.fn().mockImplementation(async ({ where }: { where: any }) => {
          if (!where) return null;
          return (
            roomTypes.find((rt) => {
              if (where.id && rt.id === where.id) return true;
              if (where.name && rt.name === where.name) return true;
              if (where.normalizedKey && rt.normalizedKey === where.normalizedKey) return true;
              if (where.OR) {
                return where.OR.some(
                  (cond: any) =>
                    (cond.id && rt.id === cond.id) ||
                    (cond.name && rt.name === cond.name) ||
                    (cond.normalizedKey && rt.normalizedKey === cond.normalizedKey),
                );
              }
              return false;
            }) ?? null
          );
        }),
      },
      room: {
        findFirst: jest.fn().mockImplementation(async ({ where }: { where: any }) => {
          return (
            rooms.find(
              (r) => r.id === where.id && (!where.hotelId || r.hotelId === where.hotelId),
            ) ?? null
          );
        }),
        findMany: jest
          .fn()
          .mockImplementation(async ({ where, orderBy }: { where: any; orderBy?: any[] }) => {
            let list = rooms.filter((r) => {
              if (where.hotelId && r.hotelId !== where.hotelId) return false;
              if (where.status?.notIn && where.status.notIn.includes(r.status)) return false;
              if (where.id?.notIn && where.id.notIn.includes(r.id)) return false;
              return true;
            });
            if (orderBy) {
              list = [...list].sort((a, b) => {
                if (a.roomNumber < b.roomNumber) return -1;
                if (a.roomNumber > b.roomNumber) return 1;
                return a.id.localeCompare(b.id);
              });
            }
            return list;
          }),
      },
      reservation: {
        findFirst: jest.fn().mockImplementation(async ({ where }: { where: any }) => {
          return (
            reservations.find((res) => {
              if (where.hotelId && res.hotelId !== where.hotelId) return false;
              if (where.roomId && res.roomId !== where.roomId) return false;
              if (where.id?.not && res.id === where.id.not) return false;
              if (where.status?.in && !where.status.in.includes(res.status)) return false;
              // Check half-open overlap: plannedCheckInAt < checkOutAt && plannedCheckOutAt > checkInAt
              const checkInAt = where.plannedCheckOutAt?.gt;
              const checkOutAt = where.plannedCheckInAt?.lt;
              if (checkInAt && checkOutAt) {
                const resIn = new Date(res.plannedCheckInAt);
                const resOut = new Date(res.plannedCheckOutAt);
                const overlaps =
                  resIn.getTime() < checkOutAt.getTime() && resOut.getTime() > checkInAt.getTime();
                return overlaps;
              }
              return true;
            }) ?? null
          );
        }),
      },
      guestStay: {
        findFirst: jest.fn().mockImplementation(async ({ where }: { where: any }) => {
          return (
            guestStays.find((stay) => {
              if (where.hotelId && stay.hotelId !== where.hotelId) return false;
              if (where.roomId && stay.roomId !== where.roomId) return false;
              if (where.reservationId?.not !== undefined) {
                if (stay.reservationId == null || stay.reservationId === where.reservationId.not) {
                  return false;
                }
              }
              if (where.OR) {
                const matchesOr = where.OR.some((cond: any) => {
                  if (cond.reservationId === null) {
                    return stay.reservationId === null || stay.reservationId === undefined;
                  }
                  if (cond.reservationId?.not !== undefined) {
                    return (
                      stay.reservationId != null && stay.reservationId !== cond.reservationId.not
                    );
                  }
                  return true;
                });
                if (!matchesOr) return false;
              }
              if (where.status?.in && !where.status.in.includes(stay.status)) return false;
              if (where.checkedOutAt === null && stay.checkedOutAt !== null) return false;
              if (where.plannedCheckOutAt?.lt) {
                const cutoff = where.plannedCheckOutAt.lt;
                if (new Date(stay.plannedCheckOutAt).getTime() >= cutoff.getTime()) return false;
              }
              const checkInAt = where.plannedCheckOutAt?.gt;
              const checkOutAt = where.plannedCheckInAt?.lt;
              if (checkInAt && checkOutAt) {
                const sIn = new Date(stay.plannedCheckInAt);
                const sOut = new Date(stay.plannedCheckOutAt);
                const overlaps =
                  sIn.getTime() < checkOutAt.getTime() && sOut.getTime() > checkInAt.getTime();
                return overlaps;
              }
              return true;
            }) ?? null
          );
        }),
      },
      roomBlock: {
        findFirst: jest.fn().mockImplementation(async ({ where }: { where: any }) => {
          return (
            roomBlocks.find((block) => {
              if (where.hotelId && block.hotelId !== where.hotelId) return false;
              if (where.roomId && block.roomId !== where.roomId) return false;
              if (where.id?.not && block.id === where.id.not) return false;
              if (where.releasedAt === null && block.releasedAt != null) return false;
              const checkInAt = where.endAt?.gt;
              const checkOutAt = where.startAt?.lt;
              if (checkInAt && checkOutAt) {
                const bStart = new Date(block.startAt);
                const bEnd = new Date(block.endAt);
                return (
                  bStart.getTime() < checkOutAt.getTime() && bEnd.getTime() > checkInAt.getTime()
                );
              }
              return true;
            }) ?? null
          );
        }),
      },
    };
  };

  describe("Exact room type matching", () => {
    it("auto mode selects a room strictly matching the exact room type by ID", async () => {
      const roomDeluxe = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("100.00"),
        floor: "1",
      };
      const roomStandard = {
        id: "room-102",
        hotelId,
        roomNumber: "102",
        roomTypeId: standardType.id,
        type: standardType.name,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("80.00"),
        floor: "1",
      };

      const tx = createMockTx({ rooms: [roomDeluxe, roomStandard] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-01T14:00:00Z"),
          checkOutAt: new Date("2026-11-03T12:00:00Z"),
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-101");
      expect(result.roomNumber).toBe("101");
      expect(result.roomTypeId).toBe(deluxeType.id);
    });

    it("manual mode throws ROOM_TYPE_MISMATCH if requested room does not match target room type", async () => {
      const roomStandard = {
        id: "room-102",
        hotelId,
        roomNumber: "102",
        roomTypeId: standardType.id,
        type: standardType.name,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("80.00"),
        floor: "1",
      };

      const tx = createMockTx({ rooms: [roomStandard] });

      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          requestedRoomId: "room-102",
          interval: {
            checkInAt: new Date("2026-11-01T14:00:00Z"),
            checkOutAt: new Date("2026-11-03T12:00:00Z"),
          },
          mode: "manual",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_TYPE_MISMATCH"));
    });
  });

  describe("Half-open interval [checkIn, checkOut)", () => {
    it("allows back-to-back bookings where checkout of earlier reservation equals checkin of new reservation", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("100.00"),
      };
      // Existing reservation: ends at 2026-11-03T12:00:00Z
      const existingRes = {
        id: "res-1",
        hotelId,
        roomId: "room-101",
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-03T12:00:00Z"),
      };

      const tx = createMockTx({ rooms: [room], reservations: [existingRes] });

      // New reservation starts exactly when existing ends: 2026-11-03T12:00:00Z
      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-03T12:00:00Z"),
          checkOutAt: new Date("2026-11-05T12:00:00Z"),
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-101");
    });

    it("rejects when intervals overlap by even a minute", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("100.00"),
      };
      // Existing reservation ends at 2026-11-03T12:00:00Z
      const existingRes = {
        id: "res-1",
        hotelId,
        roomId: "room-101",
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-03T12:00:00Z"),
      };

      const tx = createMockTx({ rooms: [room], reservations: [existingRes] });

      // New reservation starts at 11:59:00Z (overlaps by 1 minute)
      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          interval: {
            checkInAt: new Date("2026-11-03T11:59:00Z"),
            checkOutAt: new Date("2026-11-05T12:00:00Z"),
          },
          mode: "auto",
        }),
      ).rejects.toThrow(new ConflictException("NO_AVAILABLE_ROOM"));
    });
  });

  describe("Cancelled and No-Show reservations do not hold inventory", () => {
    it("allocates room even if an overlapping CANCELLED or NO_SHOW reservation exists", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("100.00"),
      };
      const cancelledRes = {
        id: "res-cancelled",
        hotelId,
        roomId: "room-101",
        status: ReservationStatus.CANCELLED,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-05T12:00:00Z"),
      };
      const noShowRes = {
        id: "res-noshow",
        hotelId,
        roomId: "room-101",
        status: ReservationStatus.NO_SHOW,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-05T12:00:00Z"),
      };

      const tx = createMockTx({ rooms: [room], reservations: [cancelledRes, noShowRes] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-02T14:00:00Z"),
          checkOutAt: new Date("2026-11-04T12:00:00Z"),
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-101");
    });
  });

  describe("Active overlapping stays block inventory", () => {
    it("blocks room when active stay overlaps requested interval", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.OCCUPIED,
        price: new Prisma.Decimal("100.00"),
      };
      const activeStay = {
        id: "stay-active",
        hotelId,
        roomId: "room-101",
        status: GuestStayStatus.ACTIVE,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-04T12:00:00Z"),
        checkedOutAt: null,
      };

      const tx = createMockTx({ rooms: [room], guestStays: [activeStay] });

      // Manual mode surfaces ROOM_RESERVATION_OVERLAP
      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          requestedRoomId: "room-101",
          interval: {
            checkInAt: new Date("2026-11-02T14:00:00Z"),
            checkOutAt: new Date("2026-11-05T12:00:00Z"),
          },
          mode: "manual",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_RESERVATION_OVERLAP"));

      // Auto mode with no other room surfaces NO_AVAILABLE_ROOM
      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          interval: {
            checkInAt: new Date("2026-11-02T14:00:00Z"),
            checkOutAt: new Date("2026-11-05T12:00:00Z"),
          },
          mode: "auto",
        }),
      ).rejects.toThrow(new ConflictException("NO_AVAILABLE_ROOM"));
    });
  });

  describe("Overdue active stays excluded from automatic allocation", () => {
    it("auto mode permits room with overdue active stay when requested interval is in the future", async () => {
      const now = new Date();
      const pastCheckIn = new Date(now.getTime() - 48 * 60 * 60 * 1000);
      const pastCheckOut = new Date(now.getTime() - 2 * 60 * 60 * 1000); // 2 hours overdue

      // Room 101 has an overdue active stay
      const room101 = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.OCCUPIED,
        price: new Prisma.Decimal("100.00"),
      };
      // Room 102 is completely free
      const room102 = {
        id: "room-102",
        hotelId,
        roomNumber: "102",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("100.00"),
      };

      const overdueStay = {
        id: "stay-overdue",
        hotelId,
        roomId: "room-101",
        status: GuestStayStatus.ACTIVE,
        plannedCheckInAt: pastCheckIn,
        plannedCheckOutAt: pastCheckOut,
        checkedOutAt: null, // Still physically in room!
      };

      const tx = createMockTx({ rooms: [room101, room102], guestStays: [overdueStay] });

      // Future non-overlapping booking: room 101 sorts first and is allowed
      const futureCheckIn = new Date(now.getTime() + 2 * 60 * 60 * 1000);
      const futureCheckOut = new Date(now.getTime() + 26 * 60 * 60 * 1000);

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: futureCheckIn,
          checkOutAt: futureCheckOut,
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-101");
    });

    it("auto mode excludes room with overdue active stay when requested interval conflicts with present occupancy", async () => {
      const now = new Date();
      const pastCheckIn = new Date(now.getTime() - 48 * 60 * 60 * 1000);
      const pastCheckOut = new Date(now.getTime() - 2 * 60 * 60 * 1000); // 2 hours overdue

      const room101 = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.OCCUPIED,
        price: new Prisma.Decimal("100.00"),
      };
      const room102 = {
        id: "room-102",
        hotelId,
        roomNumber: "102",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("100.00"),
      };

      const overdueStay = {
        id: "stay-overdue",
        hotelId,
        roomId: "room-101",
        status: GuestStayStatus.ACTIVE,
        plannedCheckInAt: pastCheckIn,
        plannedCheckOutAt: pastCheckOut,
        checkedOutAt: null,
      };

      const tx = createMockTx({ rooms: [room101, room102], guestStays: [overdueStay] });

      // Immediate booking (checkInAt < now): room 101 is physically occupied, must bypass to room 102
      const immediateCheckIn = new Date(now.getTime() - 30 * 60 * 1000);
      const immediateCheckOut = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: immediateCheckIn,
          checkOutAt: immediateCheckOut,
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-102");
    });
  });

  describe("Hard room blocks win", () => {
    it("rooms with BLOCKED, MAINTENANCE, or OUT_OF_SERVICE are never allocated", async () => {
      const blockedRoom = {
        id: "room-blocked",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.BLOCKED,
      };
      const maintenanceRoom = {
        id: "room-maint",
        hotelId,
        roomNumber: "102",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.MAINTENANCE,
      };
      const outOfServiceRoom = {
        id: "room-oos",
        hotelId,
        roomNumber: "103",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.OUT_OF_SERVICE,
      };

      const tx = createMockTx({
        rooms: [blockedRoom, maintenanceRoom, outOfServiceRoom],
      });

      // Manual mode requesting BLOCKED room throws ROOM_NOT_AVAILABLE
      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          requestedRoomId: "room-blocked",
          interval: {
            checkInAt: new Date("2026-11-01T14:00:00Z"),
            checkOutAt: new Date("2026-11-03T12:00:00Z"),
          },
          mode: "manual",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_NOT_AVAILABLE"));

      // Auto mode throws NO_AVAILABLE_ROOM
      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          interval: {
            checkInAt: new Date("2026-11-01T14:00:00Z"),
            checkOutAt: new Date("2026-11-03T12:00:00Z"),
          },
          mode: "auto",
        }),
      ).rejects.toThrow(new ConflictException("NO_AVAILABLE_ROOM"));
    });
  });

  describe("Deterministic stable choice and locking query", () => {
    it("auto mode deterministically picks room with lowest roomNumber", async () => {
      const room202 = {
        id: "room-202",
        hotelId,
        roomNumber: "202",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };
      const room101 = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };
      const room305 = {
        id: "room-305",
        hotelId,
        roomNumber: "305",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [room202, room101, room305] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-01T14:00:00Z"),
          checkOutAt: new Date("2026-11-03T12:00:00Z"),
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-101");
      expect(result.roomNumber).toBe("101");

      // Verify row lock query was issued for room-101
      expect(tx.$queryRawUnsafe).toHaveBeenCalledWith(
        'SELECT id FROM "Room" WHERE id = $1 AND "hotelId" = $2 FOR UPDATE',
        "room-101",
        hotelId,
      );
    });
  });

  describe("Retryable conflict surfacing", () => {
    it("surfaces ConflictException with RESERVATION_ROOM_ASSIGNMENT_CONCURRENCY_CONFLICT when row lock fails with P2034", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };

      const p2034Error = new Prisma.PrismaClientKnownRequestError("Transaction conflict", {
        code: "P2034",
        clientVersion: "7.9.1",
      });

      const tx = createMockTx({
        rooms: [room],
        rawQueryError: p2034Error,
      });

      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          interval: {
            checkInAt: new Date("2026-11-01T14:00:00Z"),
            checkOutAt: new Date("2026-11-03T12:00:00Z"),
          },
          mode: "auto",
        }),
      ).rejects.toThrow(new ConflictException("RESERVATION_ROOM_ASSIGNMENT_CONCURRENCY_CONFLICT"));
    });

    it("isRetryableConflict accurately detects retryable errors", () => {
      const p2034Error = new Prisma.PrismaClientKnownRequestError("Write conflict", {
        code: "P2034",
        clientVersion: "7.9.1",
      });
      const p2002Error = new Prisma.PrismaClientKnownRequestError("Unique conflict", {
        code: "P2002",
        clientVersion: "7.9.1",
      });
      const conflictEx = new ConflictException("RESERVATION_ROOM_ASSIGNMENT_CONCURRENCY_CONFLICT");
      const badReq = new BadRequestException("Invalid date");

      expect(service.isRetryableConflict(p2034Error)).toBe(true);
      expect(service.isRetryableConflict(p2002Error)).toBe(true);
      expect(service.isRetryableConflict(conflictEx)).toBe(true);
      expect(service.isRetryableConflict(badReq)).toBe(false);
    });
  });

  describe("Excluded room IDs and input validation", () => {
    it("excludes rooms specified in excludedRoomIds", async () => {
      const room101 = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };
      const room102 = {
        id: "room-102",
        hotelId,
        roomNumber: "102",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [room101, room102] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        excludedRoomIds: ["room-101"],
        interval: {
          checkInAt: new Date("2026-11-01T14:00:00Z"),
          checkOutAt: new Date("2026-11-03T12:00:00Z"),
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-102");
    });

    it("throws BadRequestException when checkIn >= checkOut", async () => {
      const tx = createMockTx({});
      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          interval: {
            checkInAt: new Date("2026-11-05T14:00:00Z"),
            checkOutAt: new Date("2026-11-01T12:00:00Z"),
          },
          mode: "auto",
        }),
      ).rejects.toThrow(new BadRequestException("Ngày trả phòng phải sau ngày nhận phòng"));
    });

    it("throws NotFoundException when manual mode targets non-existent room", async () => {
      const tx = createMockTx({ rooms: [] });
      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          requestedRoomId: "room-does-not-exist",
          interval: {
            checkInAt: new Date("2026-11-01T14:00:00Z"),
            checkOutAt: new Date("2026-11-03T12:00:00Z"),
          },
          mode: "manual",
        }),
      ).rejects.toThrow(new NotFoundException("Không tìm thấy phòng"));
    });
  });

  describe("Legacy null canonical type and unknown target handling", () => {
    it("does not produce ROOM_TYPE_MISMATCH when target room is a legacy record omitting canonical relation", async () => {
      const legacyRoom = {
        id: "room-legacy-1",
        hotelId,
        roomNumber: "101",
        roomTypeId: null,
        type: null,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("100.00"),
      };

      const tx = createMockTx({ rooms: [legacyRoom] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        requestedRoomId: "room-legacy-1",
        interval: {
          checkInAt: new Date("2026-11-01T14:00:00Z"),
          checkOutAt: new Date("2026-11-03T12:00:00Z"),
        },
        mode: "manual",
      });

      expect(result.id).toBe("room-legacy-1");
      expect(result.roomNumber).toBe("101");
    });

    it("auto mode allocates legacy room with omitted canonical relation as compatible unknown", async () => {
      const legacyRoom = {
        id: "room-legacy-1",
        hotelId,
        roomNumber: "101",
        roomTypeId: null,
        type: null,
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [legacyRoom] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-01T14:00:00Z"),
          checkOutAt: new Date("2026-11-03T12:00:00Z"),
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-legacy-1");
    });

    it("matches room when requested type is unknown/omitted", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [room] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        interval: {
          checkInAt: new Date("2026-11-01T14:00:00Z"),
          checkOutAt: new Date("2026-11-03T12:00:00Z"),
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-101");
    });

    it("matches legacy room when room.type matches resolved canonical room type name", async () => {
      const legacyRoom = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: null,
        type: "Deluxe Double",
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [legacyRoom] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        requestedRoomId: "room-101",
        interval: {
          checkInAt: new Date("2026-11-01T14:00:00Z"),
          checkOutAt: new Date("2026-11-03T12:00:00Z"),
        },
        mode: "manual",
      });

      expect(result.id).toBe("room-101");
    });
  });

  describe("Room capacity validation and legacy null capacity", () => {
    it("manual mode throws ROOM_CAPACITY_OVERFLOW when guestCount exceeds room capacity", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        roomType: { ...deluxeType, maxOccupancy: 2 },
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [room] });

      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          requestedRoomId: "room-101",
          guestCount: 3,
          interval: {
            checkInAt: new Date("2026-11-01T14:00:00Z"),
            checkOutAt: new Date("2026-11-03T12:00:00Z"),
          },
          mode: "manual",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_CAPACITY_OVERFLOW"));
    });

    it("auto mode filters out rooms with insufficient capacity and selects one with adequate capacity", async () => {
      const smallRoom = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        roomType: { ...deluxeType, maxOccupancy: 2 },
        status: RoomStatus.AVAILABLE,
      };
      const largeRoom = {
        id: "room-102",
        hotelId,
        roomNumber: "102",
        roomTypeId: deluxeType.id,
        roomType: { ...deluxeType, maxOccupancy: 4 },
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [smallRoom, largeRoom] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        guestCount: 3,
        interval: {
          checkInAt: new Date("2026-11-01T14:00:00Z"),
          checkOutAt: new Date("2026-11-03T12:00:00Z"),
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-102");
    });

    it("legacy room with null capacity remains compatible unknown when guestCount is specified", async () => {
      const legacyRoom = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: null,
        roomType: null,
        maxOccupancy: null,
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [legacyRoom] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        guestCount: 4,
        requestedRoomId: "room-101",
        interval: {
          checkInAt: new Date("2026-11-01T14:00:00Z"),
          checkOutAt: new Date("2026-11-03T12:00:00Z"),
        },
        mode: "manual",
      });

      expect(result.id).toBe("room-101");
    });
  });

  describe("Hotel scope validation", () => {
    it("manual mode throws NotFoundException if room belongs to another hotel", async () => {
      const foreignRoom = {
        id: "room-other-hotel",
        hotelId: "hotel-test-2",
        roomNumber: "101",
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [foreignRoom] });

      await expect(
        service.allocateRoom(tx as any, {
          hotelId: "hotel-test-1",
          requestedRoomId: "room-other-hotel",
          interval: {
            checkInAt: new Date("2026-11-01T14:00:00Z"),
            checkOutAt: new Date("2026-11-03T12:00:00Z"),
          },
          mode: "manual",
        }),
      ).rejects.toThrow(new NotFoundException("Không tìm thấy phòng"));
    });

    it("auto mode excludes rooms from different hotel", async () => {
      const foreignRoom = {
        id: "room-other-hotel",
        hotelId: "hotel-test-2",
        roomNumber: "101",
        status: RoomStatus.AVAILABLE,
      };

      const tx = createMockTx({ rooms: [foreignRoom] });

      await expect(
        service.allocateRoom(tx as any, {
          hotelId: "hotel-test-1",
          interval: {
            checkInAt: new Date("2026-11-01T14:00:00Z"),
            checkOutAt: new Date("2026-11-03T12:00:00Z"),
          },
          mode: "auto",
        }),
      ).rejects.toThrow(new ConflictException("NO_AVAILABLE_ROOM"));
    });
  });

  describe("Overdue active stay in manual mode", () => {
    it("manual mode throws ROOM_OVERDUE_STAY_CONFLICT when requested interval overlaps with current overdue occupancy", async () => {
      const now = new Date();
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        status: RoomStatus.OCCUPIED,
      };
      const overdueStay = {
        id: "stay-overdue",
        hotelId,
        roomId: "room-101",
        status: GuestStayStatus.ACTIVE,
        plannedCheckInAt: new Date(now.getTime() - 48 * 3600000),
        plannedCheckOutAt: new Date(now.getTime() - 2 * 3600000),
        checkedOutAt: null,
      };

      const tx = createMockTx({ rooms: [room], guestStays: [overdueStay] });

      // Immediate / past check-in conflicts with current overdue occupancy
      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          requestedRoomId: "room-101",
          interval: {
            checkInAt: new Date(now.getTime() - 3600000),
            checkOutAt: new Date(now.getTime() + 24 * 3600000),
          },
          mode: "manual",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_OVERDUE_STAY_CONFLICT"));
    });

    it("manual mode allows future non-overlapping interval for room with overdue active stay", async () => {
      const now = new Date();
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        status: RoomStatus.OCCUPIED,
      };
      const overdueStay = {
        id: "stay-overdue",
        hotelId,
        roomId: "room-101",
        status: GuestStayStatus.ACTIVE,
        plannedCheckInAt: new Date(now.getTime() - 48 * 3600000),
        plannedCheckOutAt: new Date(now.getTime() - 2 * 3600000),
        checkedOutAt: null,
      };

      const tx = createMockTx({ rooms: [room], guestStays: [overdueStay] });

      // Future booking (checkInAt >= now) does not overlap with overdue stay
      const result = await service.allocateRoom(tx as any, {
        hotelId,
        requestedRoomId: "room-101",
        interval: {
          checkInAt: new Date(now.getTime() + 3600000),
          checkOutAt: new Date(now.getTime() + 24 * 3600000),
        },
        mode: "manual",
      });

      expect(result.id).toBe("room-101");
    });
  });

  describe("Excluded reservation ID handling", () => {
    it("does not conflict with existing reservation when excludedReservationId matches", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        status: RoomStatus.AVAILABLE,
      };
      const existingRes = {
        id: "res-self",
        hotelId,
        roomId: "room-101",
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-05T12:00:00Z"),
      };

      const tx = createMockTx({ rooms: [room], reservations: [existingRes] });

      const result = await service.allocateRoom(tx as any, {
        hotelId,
        requestedRoomId: "room-101",
        excludedReservationId: "res-self",
        interval: {
          checkInAt: new Date("2026-11-02T14:00:00Z"),
          checkOutAt: new Date("2026-11-04T12:00:00Z"),
        },
        mode: "manual",
      });

      expect(result.id).toBe("room-101");
    });

    it("F6: walk-in active stay (reservationId: null) still blocks manual allocation when excludedReservationId is set", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        status: RoomStatus.OCCUPIED,
      };
      const walkInStay = {
        id: "stay-walkin",
        hotelId,
        roomId: "room-101",
        reservationId: null,
        status: GuestStayStatus.ACTIVE,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-05T12:00:00Z"),
        checkedOutAt: null,
      };

      const tx = createMockTx({ rooms: [room], guestStays: [walkInStay] });

      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          requestedRoomId: "room-101",
          excludedReservationId: "res-other",
          interval: {
            checkInAt: new Date("2026-11-02T14:00:00Z"),
            checkOutAt: new Date("2026-11-04T12:00:00Z"),
          },
          mode: "manual",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_RESERVATION_OVERLAP"));

      expect(tx.guestStay.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [{ reservationId: null }, { reservationId: { not: "res-other" } }],
          }),
        }),
      );
    });

    it("F6: batch prefetch uses OR guard so walk-in stay (reservationId: null) blocks room in auto mode with excludedReservationId", async () => {
      const room101 = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.OCCUPIED,
      };
      const room102 = {
        id: "room-102",
        hotelId,
        roomNumber: "102",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };
      const walkInStay = {
        id: "stay-walkin",
        hotelId,
        roomId: "room-101",
        reservationId: null,
        status: GuestStayStatus.ACTIVE,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-05T12:00:00Z"),
        checkedOutAt: null,
      };

      const tx: any = createMockTx({
        rooms: [room101, room102],
        guestStays: [walkInStay],
      });
      tx.guestStay.findMany = jest.fn().mockImplementation(async ({ where }: { where: any }) => {
        return [walkInStay].filter((stay) => {
          if (where.roomId?.in && !where.roomId.in.includes(stay.roomId)) return false;
          if (where.status?.in && !where.status.in.includes(stay.status)) return false;
          if (where.OR) {
            const ok = where.OR.some((cond: any) =>
              cond.reservationId === null
                ? stay.reservationId === null
                : stay.reservationId != null && stay.reservationId !== cond.reservationId?.not,
            );
            if (!ok) return false;
          } else if (where.reservationId?.not !== undefined) {
            if (stay.reservationId == null || stay.reservationId === where.reservationId.not) {
              return false;
            }
          }
          if (where.plannedCheckOutAt?.lt) {
            return (
              new Date(stay.plannedCheckOutAt).getTime() < where.plannedCheckOutAt.lt.getTime()
            );
          }
          return true;
        });
      });
      tx.reservation.findMany = jest.fn().mockResolvedValue([]);

      const result = await service.allocateRoom(tx, {
        hotelId,
        roomTypeId: deluxeType.id,
        excludedReservationId: "res-editing",
        interval: {
          checkInAt: new Date("2026-11-02T14:00:00Z"),
          checkOutAt: new Date("2026-11-04T12:00:00Z"),
        },
        mode: "auto",
      });

      expect(result.id).toBe("room-102");
      expect(tx.guestStay.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [{ reservationId: null }, { reservationId: { not: "res-editing" } }],
          }),
        }),
      );
    });
  });

  describe("F1: Early checkout CHECKED_IN reservation does not create ghost conflict", () => {
    it("allocates room in both manual and auto modes when prior CHECKED_IN reservation stay already CHECKED_OUT early", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };
      const checkedInRes = {
        id: "res-early-checkout",
        hotelId,
        roomId: "room-101",
        status: ReservationStatus.CHECKED_IN,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-05T12:00:00Z"),
      };
      const completedStay = {
        id: "stay-early-checkout",
        hotelId,
        roomId: "room-101",
        reservationId: "res-early-checkout",
        status: GuestStayStatus.CHECKED_OUT,
        plannedCheckInAt: new Date("2026-11-01T14:00:00Z"),
        plannedCheckOutAt: new Date("2026-11-05T12:00:00Z"),
        checkedOutAt: new Date("2026-11-02T10:00:00Z"),
      };

      const tx = createMockTx({
        rooms: [room],
        reservations: [checkedInRes],
        guestStays: [completedStay],
      });

      const manualResult = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        requestedRoomId: "room-101",
        interval: {
          checkInAt: new Date("2026-11-02T14:00:00Z"),
          checkOutAt: new Date("2026-11-04T12:00:00Z"),
        },
        mode: "manual",
      });
      expect(manualResult.id).toBe("room-101");

      const autoResult = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-02T14:00:00Z"),
          checkOutAt: new Date("2026-11-04T12:00:00Z"),
        },
        mode: "auto",
      });
      expect(autoResult.id).toBe("room-101");
    });
  });

  describe("Date-ranged RoomBlock overlap handling", () => {
    it("manual mode blocks overlapping active RoomBlock dates but allows non-overlapping dates on the same room", async () => {
      const room = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
        price: new Prisma.Decimal("100.00"),
      };
      const maintenanceBlock = {
        id: "block-1",
        hotelId,
        roomId: "room-101",
        kind: "MAINTENANCE",
        startAt: new Date("2026-11-05T07:00:00Z"),
        endAt: new Date("2026-11-08T05:00:00Z"),
        releasedAt: null,
      };
      const tx = createMockTx({ rooms: [room], roomBlocks: [maintenanceBlock] });

      // Overlapping dates -> ROOM_NOT_AVAILABLE
      await expect(
        service.allocateRoom(tx as any, {
          hotelId,
          roomTypeId: deluxeType.id,
          requestedRoomId: "room-101",
          interval: {
            checkInAt: new Date("2026-11-06T07:00:00Z"),
            checkOutAt: new Date("2026-11-09T05:00:00Z"),
          },
          mode: "manual",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_NOT_AVAILABLE"));

      // Non-overlapping dates on the SAME room (starting exactly when block ends) -> succeeds
      const result = await service.allocateRoom(tx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        requestedRoomId: "room-101",
        interval: {
          checkInAt: new Date("2026-11-08T05:00:00Z"),
          checkOutAt: new Date("2026-11-10T05:00:00Z"),
        },
        mode: "manual",
      });
      expect(result.id).toBe("room-101");
    });

    it("auto mode (fallback and batch prefetch) skips room with overlapping RoomBlock and allows same room on non-overlapping dates", async () => {
      const room101 = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };
      const room102 = {
        id: "room-102",
        hotelId,
        roomNumber: "102",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };
      const blockOn101 = {
        id: "block-101",
        hotelId,
        roomId: "room-101",
        kind: "BLOCKED",
        startAt: new Date("2026-11-10T07:00:00Z"),
        endAt: new Date("2026-11-12T05:00:00Z"),
        releasedAt: null,
      };

      // Non-batched fallback
      const fallbackTx = createMockTx({ rooms: [room101, room102], roomBlocks: [blockOn101] });
      const fallbackAllocated = await service.allocateRoom(fallbackTx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-10T14:00:00Z"),
          checkOutAt: new Date("2026-11-11T12:00:00Z"),
        },
        mode: "auto",
      });
      expect(fallbackAllocated.id).toBe("room-102");

      // Same room on non-overlapping dates -> allocates room-101 (lowest roomNumber)
      const nonOverlapping = await service.allocateRoom(fallbackTx as any, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-13T14:00:00Z"),
          checkOutAt: new Date("2026-11-15T12:00:00Z"),
        },
        mode: "auto",
      });
      expect(nonOverlapping.id).toBe("room-101");

      // Batched prefetch path with findMany
      const batchTx: any = createMockTx({ rooms: [room101, room102], roomBlocks: [blockOn101] });
      batchTx.guestStay.findMany = jest.fn().mockResolvedValue([]);
      batchTx.reservation.findMany = jest.fn().mockResolvedValue([]);
      batchTx.roomBlock.findMany = jest
        .fn()
        .mockImplementation(async ({ where }: { where: any }) => {
          return [blockOn101].filter((b) => {
            if (where.roomId?.in && !where.roomId.in.includes(b.roomId)) return false;
            if (where.releasedAt === null && b.releasedAt != null) return false;
            return (
              b.startAt.getTime() < where.startAt.lt.getTime() &&
              b.endAt.getTime() > where.endAt.gt.getTime()
            );
          });
        });

      const batchAllocated = await service.allocateRoom(batchTx, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-10T14:00:00Z"),
          checkOutAt: new Date("2026-11-11T12:00:00Z"),
        },
        mode: "auto",
      });
      expect(batchAllocated.id).toBe("room-102");
      expect(batchTx.roomBlock.findMany).toHaveBeenCalledTimes(1);
    });

    it("auto mode post-lock re-verification skips room if RoomBlock appears under lock", async () => {
      const room101 = {
        id: "room-101",
        hotelId,
        roomNumber: "101",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };
      const room102 = {
        id: "room-102",
        hotelId,
        roomNumber: "102",
        roomTypeId: deluxeType.id,
        type: deluxeType.name,
        status: RoomStatus.AVAILABLE,
      };
      const tx: any = createMockTx({ rooms: [room101, room102] });
      tx.guestStay.findMany = jest.fn().mockResolvedValue([]);
      tx.reservation.findMany = jest.fn().mockResolvedValue([]);
      // Prefetch returns empty, simulating concurrent block created before lock acquisition
      tx.roomBlock.findMany = jest.fn().mockResolvedValue([]);
      tx.roomBlock.findFirst = jest.fn().mockImplementation(async ({ where }: any) => {
        if (where.roomId === "room-101") {
          return {
            id: "block-raced",
            kind: "OUT_OF_SERVICE",
            startAt: new Date("2026-11-10T07:00:00Z"),
            endAt: new Date("2026-11-12T05:00:00Z"),
            reason: "Sự cố điện",
          };
        }
        return null;
      });

      const result = await service.allocateRoom(tx, {
        hotelId,
        roomTypeId: deluxeType.id,
        interval: {
          checkInAt: new Date("2026-11-10T14:00:00Z"),
          checkOutAt: new Date("2026-11-11T12:00:00Z"),
        },
        mode: "auto",
      });
      expect(result.id).toBe("room-102");
    });
  });
});
