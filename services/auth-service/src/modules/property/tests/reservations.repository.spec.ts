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

import { ConflictException } from "@nestjs/common";
import {
  FolioStatus,
  GuestStayStatus,
  Prisma,
  ReservationStatus,
  RoomStatus,
} from "@prisma/client";
import { ReservationsRepository } from "../infrastructure/repositories/reservations.repository";
import {
  assertRoomClearForCheckIn,
  assertRoomTypeCapacityForUnassignedReservations,
  hasOverdueActiveStayOnRoom,
} from "../infrastructure/repositories/room-checkin-guard.helper";
import { ReservationsService } from "../application/reservations.service";

function createRepository(tx: Record<string, unknown>) {
  const prisma = {
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  };
  return { repository: new ReservationsRepository(prisma as never), prisma };
}

describe("ReservationsRepository arrival reads", () => {
  it("runs count and list without an interactive transaction", async () => {
    const items = [{ id: "reservation-1" }];
    const prisma = {
      reservation: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue(items),
      },
    };
    const repository = new ReservationsRepository(prisma as never);

    await expect(
      repository.listArrivals({
        hotelId: "hotel-1",
        from: new Date("2026-09-19T00:00:00.000Z"),
        to: new Date("2026-09-20T00:00:00.000Z"),
        skip: 0,
        take: 100,
      }),
    ).resolves.toEqual([1, items]);

    expect(prisma.reservation.count).toHaveBeenCalledTimes(1);
    expect(prisma.reservation.findMany).toHaveBeenCalledTimes(1);
  });

  it("searches arrivals by guest, phone, reservation code, group code, or room number", async () => {
    const prisma = {
      reservation: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const repository = new ReservationsRepository(prisma as never);

    await repository.listArrivals({
      hotelId: "hotel-1",
      from: new Date("2026-09-19T00:00:00.000Z"),
      to: new Date("2026-09-20T00:00:00.000Z"),
      q: " Minh ",
      skip: 0,
      take: 20,
    });

    expect(prisma.reservation.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        OR: [
          { guestDisplayName: { contains: "Minh", mode: "insensitive" } },
          { guestPhone: { contains: "Minh" } },
          { reservationCode: { contains: "Minh", mode: "insensitive" } },
          { externalBookingCode: { contains: "Minh", mode: "insensitive" } },
          { groupCode: { contains: "Minh", mode: "insensitive" } },
          { room: { roomNumber: { contains: "Minh", mode: "insensitive" } } },
        ],
      }),
    });
  });

  it("searches arrivals across all dates without date filtering when from and to are omitted", async () => {
    const prisma = {
      reservation: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const repository = new ReservationsRepository(prisma as never);

    await repository.listArrivals({
      hotelId: "hotel-1",
      q: " VSH_GROUP_0017 ",
      skip: 0,
      take: 20,
    });

    expect(prisma.reservation.count).toHaveBeenCalledWith({
      where: {
        hotelId: "hotel-1",
        status: { in: expect.any(Array) },
        OR: [
          { guestDisplayName: { contains: "VSH_GROUP_0017", mode: "insensitive" } },
          { guestPhone: { contains: "VSH_GROUP_0017" } },
          { reservationCode: { contains: "VSH_GROUP_0017", mode: "insensitive" } },
          { externalBookingCode: { contains: "VSH_GROUP_0017", mode: "insensitive" } },
          { groupCode: { contains: "VSH_GROUP_0017", mode: "insensitive" } },
          { room: { roomNumber: { contains: "VSH_GROUP_0017", mode: "insensitive" } } },
        ],
      },
    });
  });

  it("includes case-insensitive groupCode search while preserving hotel, date, status, and room scope", async () => {
    const prisma = {
      reservation: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const repository = new ReservationsRepository(prisma as never);
    const from = new Date("2026-09-19T00:00:00.000Z");
    const to = new Date("2026-09-20T00:00:00.000Z");

    await repository.listArrivals({
      hotelId: "hotel-1",
      from,
      to,
      roomId: "room-1",
      q: " GRP-99 ",
      skip: 0,
      take: 20,
    });

    expect(prisma.reservation.count).toHaveBeenCalledWith({
      where: {
        hotelId: "hotel-1",
        status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.ARRIVAL_READY] },
        plannedCheckInAt: { gte: from, lt: to },
        roomId: "room-1",
        OR: [
          { guestDisplayName: { contains: "GRP-99", mode: "insensitive" } },
          { guestPhone: { contains: "GRP-99" } },
          { reservationCode: { contains: "GRP-99", mode: "insensitive" } },
          { externalBookingCode: { contains: "GRP-99", mode: "insensitive" } },
          { groupCode: { contains: "GRP-99", mode: "insensitive" } },
          { room: { roomNumber: { contains: "GRP-99", mode: "insensitive" } } },
        ],
      },
    });
  });

  describe("R8 booking lookup, historical query & room scope isolation (ReservationsRepository)", () => {
    it("searches past, active, and future bookings across all statuses when view is bookings", async () => {
      const prisma = {
        reservation: {
          count: jest.fn().mockResolvedValue(2),
          findMany: jest.fn().mockResolvedValue([
            { id: "res-past", reservationCode: "VS-PAST", status: "CHECKED_IN" },
            { id: "res-future", reservationCode: "VS-FUT", status: "CONFIRMED" },
          ]),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      await repository.listArrivals({
        hotelId: "hotel-1",
        view: "bookings",
        q: "VS-",
        skip: 0,
        take: 20,
      });

      expect(prisma.reservation.count).toHaveBeenCalledWith({
        where: expect.objectContaining({
          hotelId: "hotel-1",
          OR: expect.arrayContaining([
            { reservationCode: { contains: "VS-", mode: "insensitive" } },
          ]),
        }),
      });
      const countArg = prisma.reservation.count.mock.calls[0][0];
      expect(countArg.where.status).toBeUndefined();
    });

    it("filters to only group bookings with groupCode not null when view is group-bookings", async () => {
      const prisma = {
        reservation: {
          count: jest.fn().mockResolvedValue(1),
          findMany: jest
            .fn()
            .mockResolvedValue([
              { id: "res-grp", groupCode: "GRP-2026-01", reservationCode: "VS-G01" },
            ]),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      await repository.listArrivals({
        hotelId: "hotel-1",
        view: "group-bookings",
        skip: 0,
        take: 20,
      });

      const countArg = prisma.reservation.count.mock.calls[0][0];
      expect(countArg.where.groupCode).toEqual({ not: null });
      expect(countArg.where.status).toBeUndefined();
    });

    it("filters individual-bookings to groupCode null or single-room CHANNEX OTA bookings while preserving q search OR", async () => {
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ groupCode: "CHANNEX:multi-1" }]),
        reservation: {
          count: jest.fn().mockResolvedValue(1),
          findMany: jest
            .fn()
            .mockResolvedValue([{ id: "res-ind", groupCode: null, reservationCode: "VS-I01" }]),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      await repository.listArrivals({
        hotelId: "hotel-1",
        view: "individual-bookings",
        q: "VS-I01",
        roomIds: ["room-1"],
        skip: 0,
        take: 20,
      });

      const countArg = prisma.reservation.count.mock.calls[0][0];
      expect(countArg.where.AND).toContainEqual({
        OR: [
          { groupCode: null },
          { groupCode: { startsWith: "CHANNEX:", notIn: ["CHANNEX:multi-1"] } },
        ],
      });
      expect(countArg.where.status).toBeUndefined();
      expect(countArg.where.hotelId).toBe("hotel-1");
      expect(countArg.where.roomId).toEqual({ in: ["room-1"] });
      expect(countArg.where.OR).toContainEqual({
        reservationCode: { contains: "VS-I01", mode: "insensitive" },
      });
      const findArg = prisma.reservation.findMany.mock.calls[0][0];
      expect(findArg.where).toEqual(countArg.where);
    });

    it("enforces room scope without leak: roomIds empty array queries roomId in [] matching 0 rows", async () => {
      const prisma = {
        reservation: {
          count: jest.fn().mockResolvedValue(0),
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      await repository.listArrivals({
        hotelId: "hotel-1",
        roomIds: [],
        view: "bookings",
        skip: 0,
        take: 20,
      });

      const countArg = prisma.reservation.count.mock.calls[0][0];
      expect(countArg.where.roomId).toEqual({ in: [] });
    });

    it("enforces multi room scope: queries roomId in allowed roomIds without leaking unassigned or other rooms", async () => {
      const prisma = {
        reservation: {
          count: jest.fn().mockResolvedValue(2),
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      await repository.listArrivals({
        hotelId: "hotel-1",
        roomIds: ["room-101", "room-102"],
        view: "bookings",
        q: "GRP-MIXED",
        skip: 0,
        take: 20,
      });

      const countArg = prisma.reservation.count.mock.calls[0][0];
      expect(countArg.where.roomId).toEqual({ in: ["room-101", "room-102"] });
      expect(countArg.where.OR).toBeDefined();
    });
  });

  describe("Confirmation Queries (Lane C)", () => {
    it("returns reservation confirmation data when hotelId matches", async () => {
      const mockReservation = {
        id: "res-1",
        hotelId: "hotel-1",
        reservationCode: "RES001",
        chargeLines: [],
        bookingPayments: [],
      };
      const prisma = {
        reservation: {
          findUnique: jest.fn().mockResolvedValue(mockReservation),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      const result = await repository.findReservationConfirmation("hotel-1", "res-1");
      expect(result).toBe(mockReservation);
    });

    it("throws NotFoundException when reservation is not found", async () => {
      const prisma = {
        reservation: {
          findUnique: jest.fn().mockResolvedValue(null),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      await expect(repository.findReservationConfirmation("hotel-1", "missing-id")).rejects.toThrow(
        "Không tìm thấy thông tin đặt phòng",
      );
    });

    it("throws NotFoundException when reservation belongs to another hotelId (cross-hotel rejection)", async () => {
      const prisma = {
        reservation: {
          findUnique: jest.fn().mockResolvedValue({
            id: "res-1",
            hotelId: "other-hotel",
          }),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      await expect(repository.findReservationConfirmation("hotel-1", "res-1")).rejects.toThrow(
        "Đặt phòng không thuộc khách sạn này",
      );
    });

    it("returns group confirmation when reservations belong to hotelId", async () => {
      const mockHotel = { id: "hotel-1", name: "Hotel 1" };
      const mockReservations = [{ id: "res-1", hotelId: "hotel-1", groupCode: "GRP1" }];
      const prisma = {
        hotel: { findUnique: jest.fn().mockResolvedValue(mockHotel) },
        reservation: { findMany: jest.fn().mockResolvedValue(mockReservations) },
        reservationGroup: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const repository = new ReservationsRepository(prisma as never);

      const result = await repository.findGroupConfirmation("hotel-1", "GRP1");
      expect(result.hotel).toBe(mockHotel);
      expect(result.reservations).toBe(mockReservations);
    });

    it("throws NotFoundException for group confirmation cross-hotel access", async () => {
      const prisma = {
        hotel: { findUnique: jest.fn().mockResolvedValue({ id: "hotel-1" }) },
        reservation: {
          findMany: jest.fn().mockResolvedValue([]),
          findFirst: jest.fn().mockResolvedValue({ hotelId: "other-hotel" }),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      await expect(repository.findGroupConfirmation("hotel-1", "GRP1")).rejects.toThrow(
        "Đoàn đặt phòng không thuộc khách sạn này",
      );
    });
  });
});

describe("ReservationsRepository transactional lifecycle", () => {
  beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-08-01T12:00:00.000Z"));
  });

  afterAll(() => {
    jest.useRealTimers();
  });
  it("rejects an overlapping active reservation without mutating the room", async () => {
    const reservation = {
      id: "reservation-1",
      hotelId: "hotel-1",
      roomId: null,
      status: ReservationStatus.CONFIRMED,
      plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(reservation)
          .mockResolvedValueOnce({ id: "reservation-overlap" }),
        update: jest.fn(),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({ id: "room-1", status: RoomStatus.AVAILABLE }),
      },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.assignRoom({
        hotelId: "hotel-1",
        reservationId: "reservation-1",
        roomId: "room-1",
        actorUserId: "actor-1",
      }),
    ).rejects.toThrow(new ConflictException("ROOM_RESERVATION_OVERLAP"));

    expect(tx.reservation.update).not.toHaveBeenCalled();
  });

  it("checks in once by creating ACTIVE stay, OPEN folio and occupying the room atomically", async () => {
    const reservation = {
      id: "reservation-1",
      hotelId: "hotel-1",
      roomId: "room-1",
      reservationCode: "VSH_RESERVATION_0001",
      guestDisplayName: "Nguyen Van A",
      guestPhone: "0900000000",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
    };
    const stay = { id: "stay-1", status: "ACTIVE" };
    const folio = { id: "folio-1", status: "OPEN" };
    const checkedInReservation = { ...reservation, status: ReservationStatus.CHECKED_IN };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest.fn().mockResolvedValue(checkedInReservation),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({ id: "room-1", status: RoomStatus.AVAILABLE }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue(stay),
        findUnique: jest.fn(),
      },
      folio: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue(folio),
        findFirst: jest.fn(),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "reservation-1",
        actorUserId: "actor-1",
        accessCodeHash: "access-hash",
        accessCodeExpiresAt: new Date("2026-08-02T07:00:00.000Z"),
        generateFolioNumber: jest.fn().mockResolvedValue("VSH_FOLIO_0001"),
      }),
    ).resolves.toEqual({
      idempotent: false,
      reservation: checkedInReservation,
      stay,
      folio,
      roomQrCode: { id: "qr-1", status: "ACTIVE" },
    });

    expect(tx.room.updateMany).toHaveBeenCalledWith({
      where: { id: "room-1", hotelId: "hotel-1", status: RoomStatus.AVAILABLE },
      data: { status: RoomStatus.OCCUPIED },
    });
    expect(tx.guestStay.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        reservationId: "reservation-1",
        status: "ACTIVE",
        roomId: "room-1",
      }),
    });
    expect(tx.folio.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        stayId: "stay-1",
        status: "OPEN",
        folioNumber: "VSH_FOLIO_0001",
      }),
    });
    expect(tx.roomQRCode.update).toHaveBeenCalledWith({
      where: { id: "qr-1" },
      data: {
        status: "ACTIVE",
        activatedAt: expect.any(Date),
        deactivatedAt: null,
        expiresAt: null,
      },
    });
  });

  it("rejects reservation check-in while the room is still PROCESSING", async () => {
    const reservation = {
      id: "reservation-1",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.PROCESSING,
        }),
        updateMany: jest.fn(),
      },
      guestStay: { create: jest.fn() },
      folio: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "reservation-1",
        actorUserId: "actor-1",
        accessCodeHash: "access-hash",
        accessCodeExpiresAt: new Date("2026-08-02T07:00:00.000Z"),
        generateFolioNumber: jest.fn(),
      }),
    ).rejects.toThrow(new ConflictException("ROOM_NOT_READY_FOR_CHECK_IN"));

    expect(tx.room.updateMany).not.toHaveBeenCalled();
    expect(tx.guestStay.create).not.toHaveBeenCalled();
  });

  it("preserves the previous reservation when a guest tries to check in early on arrival day", async () => {
    const now = new Date("2026-12-24T00:00:00Z");
    const plannedCheckInAt = new Date("2026-12-24T07:00:00Z");
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: "incoming",
            roomId: "room-1",
            status: ReservationStatus.ARRIVAL_READY,
            plannedCheckInAt,
            plannedCheckOutAt: new Date("2026-12-26T05:00:00Z"),
          })
          .mockResolvedValueOnce({ id: "earlier" }),
      },
      room: { findFirst: jest.fn().mockResolvedValue({ id: "room-1" }), updateMany: jest.fn() },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "incoming",
        actorUserId: "actor-1",
        accessCodeHash: "access-hash",
        accessCodeExpiresAt: new Date("2026-12-26T05:00:00Z"),
        generateFolioNumber: jest.fn(),
        now,
        timezone: "Asia/Ho_Chi_Minh",
      }),
    ).rejects.toThrow("Phòng còn lịch đặt trước");
    expect(tx.reservation.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { not: "incoming" },
          roomId: "room-1",
          plannedCheckInAt: { lt: plannedCheckInAt },
          plannedCheckOutAt: { gt: now },
        }),
      }),
    );
    expect(tx.room.updateMany).not.toHaveBeenCalled();
  });

  it("rejects check-in when an active stay or blocking folio already owns the room", async () => {
    const reservation = {
      id: "reservation-1",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.ARRIVAL_READY,
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
      room: {
        findFirst: jest.fn().mockResolvedValue({ id: "room-1", status: RoomStatus.AVAILABLE }),
        updateMany: jest.fn(),
      },
      guestStay: { count: jest.fn().mockResolvedValue(1), create: jest.fn() },
      folio: { count: jest.fn().mockResolvedValue(0), create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "reservation-1",
        actorUserId: "actor-1",
        accessCodeHash: "access-hash",
        accessCodeExpiresAt: new Date("2026-08-02T07:00:00.000Z"),
        generateFolioNumber: jest.fn(),
      }),
    ).rejects.toThrow(new ConflictException("ROOM_ALREADY_HAS_ACTIVE_STAY_OR_FOLIO"));
    expect(tx.room.updateMany).not.toHaveBeenCalled();
  });

  it("auto-completes overdue dangling past stays and permits incoming check-in", async () => {
    const reservation = {
      id: "reservation-new",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.ARRIVAL_READY,
      reservationCode: "RES-NEW",
      guestDisplayName: "Khách Mới",
      plannedCheckInAt: new Date(),
      plannedCheckOutAt: new Date(Date.now() + 86400000),
    };
    const pastOverdueStay = {
      id: "stay-past-overdue",
      reservationId: "reservation-old",
      plannedCheckOutAt: new Date(Date.now() - 3600000), // 1 hour ago
      status: GuestStayStatus.ACTIVE,
    };
    const newStay = { id: "stay-new", status: GuestStayStatus.ACTIVE };
    const newFolio = { id: "folio-new", folioNumber: "VSH_FOLIO_0002" };
    const checkedInRes = { ...reservation, status: ReservationStatus.CHECKED_IN };

    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest.fn().mockResolvedValue(checkedInRes),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({ id: "room-1", status: RoomStatus.OCCUPIED }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([pastOverdueStay]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue(newStay),
      },
      folio: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue(newFolio),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    const result = await repository.checkInReservation({
      hotelId: "hotel-1",
      tenantId: "tenant-1",
      reservationId: "reservation-new",
      actorUserId: "actor-1",
      accessCodeHash: "access-hash",
      accessCodeExpiresAt: new Date(Date.now() + 86400000),
      generateFolioNumber: jest.fn().mockResolvedValue("VSH_FOLIO_0002"),
    });

    expect(result.stay).toEqual(newStay);
    expect(tx.guestStay.updateMany).toHaveBeenCalledWith({
      where: {
        id: "stay-past-overdue",
        hotelId: "hotel-1",
        status: {
          in: expect.arrayContaining([
            GuestStayStatus.ACTIVE,
            GuestStayStatus.CHECKED_IN,
            GuestStayStatus.CHECKOUT_PENDING,
          ]),
        },
      },
      data: expect.objectContaining({
        status: GuestStayStatus.CHECKED_OUT,
      }),
    });
    expect(tx.domainEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: "GUEST_CHECKED_OUT",
          aggregateId: "stay-past-overdue",
          payload: expect.objectContaining({ roomId: "room-1", closureReason: "OVERDUE_REPLACED" }),
        }),
      }),
    );
    expect(tx.folio.updateMany).toHaveBeenCalledWith({
      where: {
        stayId: "stay-past-overdue",
        status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
      },
      data: expect.objectContaining({
        status: FolioStatus.CLOSED,
      }),
    });
  });

  it("auto-closes lingering folios from completed CHECKED_OUT stays and permits check-in", async () => {
    const reservation = {
      id: "res-dangling-folio",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.ARRIVAL_READY,
      reservationCode: "RES-DANGLING",
      guestDisplayName: "Khách Mới",
      plannedCheckInAt: new Date(),
      plannedCheckOutAt: new Date(Date.now() + 86400000),
    };
    const newStay = { id: "stay-new", status: GuestStayStatus.ACTIVE };
    const newFolio = { id: "folio-new", folioNumber: "VSH_FOLIO_0003" };
    const checkedInRes = { ...reservation, status: ReservationStatus.CHECKED_IN };

    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest.fn().mockResolvedValue(checkedInRes),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({ id: "room-1", status: RoomStatus.AVAILABLE }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue(newStay),
      },
      folio: {
        findMany: jest.fn().mockResolvedValue([{ id: "folio-dangling-1" }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue(newFolio),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    const result = await repository.checkInReservation({
      hotelId: "hotel-1",
      tenantId: "tenant-1",
      reservationId: "res-dangling-folio",
      actorUserId: "actor-1",
      accessCodeHash: "access-hash",
      accessCodeExpiresAt: new Date(Date.now() + 86400000),
      generateFolioNumber: jest.fn().mockResolvedValue("VSH_FOLIO_0003"),
    });

    expect(result.stay).toEqual(newStay);
    expect(tx.folio.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["folio-dangling-1"] } },
      data: expect.objectContaining({ status: FolioStatus.CLOSED }),
    });
  });

  it("rejects a room without an inactive or active QR before creating a stay", async () => {
    const reservation = {
      id: "reservation-1",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.ARRIVAL_READY,
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
      room: {
        findFirst: jest.fn().mockResolvedValue({ id: "room-1", status: RoomStatus.AVAILABLE }),
        updateMany: jest.fn(),
      },
      guestStay: { count: jest.fn().mockResolvedValue(0), create: jest.fn() },
      folio: { count: jest.fn().mockResolvedValue(0), create: jest.fn() },
      roomQRCode: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "reservation-1",
        actorUserId: "actor-1",
        accessCodeHash: "access-hash",
        accessCodeExpiresAt: new Date("2026-08-02T07:00:00.000Z"),
        generateFolioNumber: jest.fn(),
      }),
    ).rejects.toThrow("Phòng chưa có QR khả dụng");

    expect(tx.roomQRCode.findFirst).toHaveBeenCalledWith({
      where: {
        hotelId: "hotel-1",
        roomId: "room-1",
        status: { in: ["INACTIVE", "ACTIVE"] },
      },
      orderBy: { version: "desc" },
    });
    expect(tx.guestStay.create).not.toHaveBeenCalled();
  });

  it("retries serializable conflicts and converts exhaustion to 409", async () => {
    const error = new Prisma.PrismaClientKnownRequestError("write conflict", {
      code: "P2034",
      clientVersion: "test",
    });
    const prisma = { $transaction: jest.fn().mockRejectedValue(error) };
    const repository = new ReservationsRepository(prisma as never);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "reservation-1",
        actorUserId: "actor-1",
        accessCodeHash: "access-hash",
        accessCodeExpiresAt: new Date("2026-08-02T07:00:00.000Z"),
        generateFolioNumber: jest.fn(),
      }),
    ).rejects.toThrow(new ConflictException("RESERVATION_CHECK_IN_CONCURRENCY_CONFLICT"));
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
  });

  it("returns the existing stay and folio when check-in is repeated even after the planned checkout", async () => {
    const reservation = {
      id: "reservation-1",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.CHECKED_IN,
      plannedCheckOutAt: new Date("2026-07-31T05:00:00.000Z"),
    };
    const stay = { id: "stay-1" };
    const folio = { id: "folio-1" };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
      guestStay: { findUnique: jest.fn().mockResolvedValue(stay), create: jest.fn() },
      folio: { findFirst: jest.fn().mockResolvedValue(folio), create: jest.fn() },
      room: { findFirst: jest.fn(), updateMany: jest.fn() },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "reservation-1",
        actorUserId: "actor-1",
        accessCodeHash: "access-hash",
        accessCodeExpiresAt: new Date("2026-08-02T07:00:00.000Z"),
        generateFolioNumber: jest.fn(),
      }),
    ).resolves.toEqual({ idempotent: true, reservation, stay, folio });

    expect(tx.room.updateMany).not.toHaveBeenCalled();
    expect(tx.guestStay.create).not.toHaveBeenCalled();
    expect(tx.folio.create).not.toHaveBeenCalled();
  });

  it("assignRoom allows future non-overlapping interval for currently OCCUPIED room", async () => {
    const reservation = {
      id: "res-future",
      hotelId: "hotel-1",
      roomId: null,
      status: ReservationStatus.CONFIRMED,
      plannedCheckInAt: new Date("2026-11-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-11-03T05:00:00.000Z"),
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValueOnce(reservation).mockResolvedValueOnce(null),
        update: jest
          .fn()
          .mockResolvedValue({ id: "res-future", roomId: "room-occ", status: "ARRIVAL_READY" }),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-occ",
          status: RoomStatus.OCCUPIED,
          price: new Prisma.Decimal(1000000),
        }),
      },
      guestStay: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.assignRoom({
        hotelId: "hotel-1",
        reservationId: "res-future",
        roomId: "room-occ",
        actorUserId: "actor-1",
      }),
    ).resolves.toMatchObject({ id: "res-future", status: "ARRIVAL_READY" });

    expect(tx.reservation.update).toHaveBeenCalled();
  });

  it("assignRoom rejects assignment to non-sellable room status (BLOCKED / MAINTENANCE / OUT_OF_SERVICE)", async () => {
    const reservation = {
      id: "res-1",
      hotelId: "hotel-1",
      roomId: null,
      status: ReservationStatus.CONFIRMED,
      plannedCheckInAt: new Date("2026-11-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-11-03T05:00:00.000Z"),
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
      room: {
        findFirst: jest.fn().mockResolvedValue({ id: "room-blocked", status: RoomStatus.BLOCKED }),
      },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.assignRoom({
        hotelId: "hotel-1",
        reservationId: "res-1",
        roomId: "room-blocked",
        actorUserId: "actor-1",
      }),
    ).rejects.toThrow(new ConflictException("ROOM_NOT_AVAILABLE"));
  });

  it("assignRoom rejects assignment when an active stay overlaps the interval", async () => {
    const reservation = {
      id: "res-1",
      hotelId: "hotel-1",
      roomId: null,
      status: ReservationStatus.CONFIRMED,
      plannedCheckInAt: new Date("2026-11-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-11-03T05:00:00.000Z"),
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValueOnce(reservation).mockResolvedValueOnce(null),
        update: jest.fn(),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({ id: "room-1", status: RoomStatus.OCCUPIED }),
      },
      guestStay: {
        findFirst: jest.fn().mockResolvedValue({ id: "stay-overlapping" }),
      },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.assignRoom({
        hotelId: "hotel-1",
        reservationId: "res-1",
        roomId: "room-1",
        actorUserId: "actor-1",
      }),
    ).rejects.toThrow(new ConflictException("ROOM_RESERVATION_OVERLAP"));
  });

  it("rejects check-in before reservation date in Hotel.timezone (early check-in)", async () => {
    const futureDate = new Date(Date.now() + 86400000 * 5); // 5 days in the future
    const reservation = {
      id: "res-future",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: futureDate,
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-future",
        actorUserId: "actor-1",
        accessCodeHash: "hash",
        accessCodeExpiresAt: new Date(),
        generateFolioNumber: jest.fn(),
        timezone: "Asia/Ho_Chi_Minh",
      }),
    ).rejects.toThrow(new ConflictException("EARLY_CHECK_IN_CONFIRMATION_REQUIRED"));
  });

  it("succeeds early check-in on confirmed retry with confirmEarlyCheckIn = true", async () => {
    const futureDate = new Date(Date.now() + 86400000 * 5);
    const reservation = {
      id: "res-future-confirmed",
      hotelId: "hotel-1",
      roomId: "room-1",
      reservationCode: "VSH_RES_EARLY",
      guestDisplayName: "Early Guest",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: futureDate,
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValueOnce(reservation).mockResolvedValueOnce(null),
        update: jest
          .fn()
          .mockResolvedValue({ ...reservation, status: ReservationStatus.CHECKED_IN }),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.AVAILABLE,
          price: new Prisma.Decimal(1000000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "stay-early", status: "ACTIVE" }),
      },
      folio: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "folio-early", status: "OPEN" }),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    const result = await repository.checkInReservation({
      hotelId: "hotel-1",
      tenantId: "tenant-1",
      reservationId: "res-future-confirmed",
      actorUserId: "actor-1",
      accessCodeHash: "hash",
      accessCodeExpiresAt: new Date(),
      generateFolioNumber: jest.fn().mockResolvedValue("FOL-EARLY"),
      timezone: "Asia/Ho_Chi_Minh",
      dto: { confirmEarlyCheckIn: true },
    });

    expect(result.reservation.status).toBe(ReservationStatus.CHECKED_IN);
    expect(result.stay.status).toBe("ACTIVE");
  });

  it("rejects late check-in when plannedCheckInAt was in the past and requires confirmation", async () => {
    const pastDate = new Date("2026-07-20T10:00:00.000Z");
    const reservation = {
      id: "res-past",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: pastDate,
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-past",
        actorUserId: "actor-1",
        accessCodeHash: "hash",
        accessCodeExpiresAt: new Date(),
        generateFolioNumber: jest.fn(),
        timezone: "Asia/Ho_Chi_Minh",
      }),
    ).rejects.toThrow(new ConflictException("LATE_CHECK_IN_CONFIRMATION_REQUIRED"));
  });

  it("succeeds late check-in on confirmed retry with confirmLateCheckIn = true", async () => {
    const pastDate = new Date("2026-07-20T10:00:00.000Z");
    const reservation = {
      id: "res-past-confirmed",
      hotelId: "hotel-1",
      roomId: "room-1",
      reservationCode: "VSH_RES_LATE",
      guestDisplayName: "Late Guest",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: pastDate,
      plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest
          .fn()
          .mockResolvedValue({ ...reservation, status: ReservationStatus.CHECKED_IN }),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.AVAILABLE,
          price: new Prisma.Decimal(1000000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "stay-late", status: "ACTIVE" }),
      },
      folio: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "folio-late", status: "OPEN" }),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    const result = await repository.checkInReservation({
      hotelId: "hotel-1",
      tenantId: "tenant-1",
      reservationId: "res-past-confirmed",
      actorUserId: "actor-1",
      accessCodeHash: "hash",
      accessCodeExpiresAt: new Date(),
      generateFolioNumber: jest.fn().mockResolvedValue("FOL-LATE"),
      timezone: "Asia/Ho_Chi_Minh",
      dto: { confirmLateCheckIn: true },
    });

    expect(result.reservation.status).toBe(ReservationStatus.CHECKED_IN);
    expect(result.stay.status).toBe("ACTIVE");
  });

  it.each<
    [
      string,
      string,
      { confirmLateCheckIn?: boolean; allowLateCheckIn?: boolean; plannedCheckOutAt?: Date },
    ]
  >([
    ["past checkout", "2026-08-01T11:59:59.999Z", { confirmLateCheckIn: true }],
    ["checkout exactly now", "2026-08-01T12:00:00.000Z", { confirmLateCheckIn: true }],
    ["legacy late flag", "2026-08-01T05:00:00.000Z", { allowLateCheckIn: true }],
    ["without confirmation", "2026-08-01T05:00:00.000Z", {}],
    [
      "inline extension",
      "2026-08-01T05:00:00.000Z",
      {
        confirmLateCheckIn: true,
        plannedCheckOutAt: new Date("2026-08-04T05:00:00.000Z"),
      },
    ],
  ])(
    "rejects expired late arrivals (%s) before any room, stay or money writes",
    async (_case, checkout, dto) => {
      const reservation = {
        id: "res-expired",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-07-30T07:00:00.000Z"),
        plannedCheckOutAt: new Date(checkout),
      };
      const tx = {
        $queryRawUnsafe: jest.fn(),
        reservation: { findFirst: jest.fn().mockResolvedValue(reservation), update: jest.fn() },
        room: { findFirst: jest.fn(), updateMany: jest.fn() },
        guestStay: { create: jest.fn(), updateMany: jest.fn() },
        folio: { create: jest.fn(), updateMany: jest.fn() },
        folioItem: { create: jest.fn(), createMany: jest.fn() },
        bookingPayment: { create: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn() },
        domainEvent: { create: jest.fn() },
      };
      const { repository } = createRepository(tx);
      const generateFolioNumber = jest.fn();
      await expect(
        repository.checkInReservation({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: reservation.id,
          actorUserId: "actor-1",
          accessCodeHash: "hash",
          accessCodeExpiresAt: new Date(),
          generateFolioNumber,
          timezone: "America/Los_Angeles",
          dto,
        }),
      ).rejects.toThrow("Lịch lưu trú đã hết hạn");
      expect(tx.$queryRawUnsafe).toHaveBeenCalledTimes(1);
      expect(tx.room.findFirst).not.toHaveBeenCalled();
      expect(generateFolioNumber).not.toHaveBeenCalled();
      for (const delegate of [
        tx.room,
        tx.guestStay,
        tx.folio,
        tx.folioItem,
        tx.bookingPayment,
        tx.domainEvent,
      ]) {
        for (const operation of Object.values(delegate)) expect(operation).not.toHaveBeenCalled();
      }
      expect(tx.reservation.update).not.toHaveBeenCalled();
    },
  );

  it("service rejects expired late arrivals before invoking the repository or publishing check-in", async () => {
    const repository = {
      findReservationById: jest.fn().mockResolvedValue({
        id: "res-expired",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckOutAt: new Date("2026-08-01T12:00:00.000Z"),
      }),
      checkInReservation: jest.fn(),
    };
    const access = {
      assertHotelAccess: jest
        .fn()
        .mockResolvedValue({ tenantId: "tenant-1", timezone: "Asia/Ho_Chi_Minh" }),
      assertRoomAccess: jest.fn(),
    };
    const publisher = { publishStayCheckedIn: jest.fn() };
    const service = new ReservationsService(
      repository as never,
      {} as never,
      access as never,
      publisher,
    );
    await expect(
      service.checkIn("actor-1", "role-1", "hotel-1", "res-expired", {
        confirmLateCheckIn: true,
      }),
    ).rejects.toThrow("Lịch lưu trú đã hết hạn");
    expect(repository.checkInReservation).not.toHaveBeenCalled();
    expect(publisher.publishStayCheckedIn).not.toHaveBeenCalled();
  });

  it("blocks check-in when reservation is CANCELLED or NO_SHOW", async () => {
    const cancelledRes = {
      id: "res-cancelled",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.CANCELLED,
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const noShowRes = {
      id: "res-noshow",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.NO_SHOW,
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValueOnce(cancelledRes).mockResolvedValueOnce(noShowRes),
      },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-cancelled",
        actorUserId: "actor-1",
        accessCodeHash: "hash",
        accessCodeExpiresAt: new Date(),
        generateFolioNumber: jest.fn(),
      }),
    ).rejects.toThrow(new ConflictException("RESERVATION_CANCELLED"));

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-noshow",
        actorUserId: "actor-1",
        accessCodeHash: "hash",
        accessCodeExpiresAt: new Date(),
        generateFolioNumber: jest.fn(),
      }),
    ).rejects.toThrow(new ConflictException("RESERVATION_NO_SHOW"));
  });

  it("blocks check-in when expectedUpdatedAt or expectedRoomId is stale", async () => {
    const reservation = {
      id: "res-stale",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.ARRIVAL_READY,
      updatedAt: new Date("2026-08-01T10:00:00.000Z"),
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-stale",
        actorUserId: "actor-1",
        accessCodeHash: "hash",
        accessCodeExpiresAt: new Date(),
        generateFolioNumber: jest.fn(),
        dto: { expectedUpdatedAt: new Date("2026-08-01T09:00:00.000Z") },
      }),
    ).rejects.toThrow(new ConflictException("STALE_RESERVATION_RECORD"));

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-stale",
        actorUserId: "actor-1",
        accessCodeHash: "hash",
        accessCodeExpiresAt: new Date(),
        generateFolioNumber: jest.fn(),
        dto: { expectedRoomId: "room-different" },
      }),
    ).rejects.toThrow(new ConflictException("STALE_ROOM_ASSIGNMENT"));
  });

  it("blocks assignRoom when expectedUpdatedAt or expectedRoomId is stale", async () => {
    const reservation = {
      id: "res-stale-assign",
      hotelId: "hotel-1",
      roomId: "room-old",
      status: ReservationStatus.CONFIRMED,
      updatedAt: new Date("2026-08-01T10:00:00.000Z"),
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.assignRoom({
        hotelId: "hotel-1",
        reservationId: "res-stale-assign",
        roomId: "room-new",
        actorUserId: "actor-1",
        expectedUpdatedAt: new Date("2026-08-01T08:00:00.000Z"),
      }),
    ).rejects.toThrow(new ConflictException("STALE_RESERVATION_RECORD"));

    await expect(
      repository.assignRoom({
        hotelId: "hotel-1",
        reservationId: "res-stale-assign",
        roomId: "room-new",
        actorUserId: "actor-1",
        expectedRoomId: "room-wrong",
      }),
    ).rejects.toThrow(new ConflictException("STALE_ROOM_ASSIGNMENT"));
  });

  it("blocks assignRoom when reservation is CANCELLED or NO_SHOW", async () => {
    const cancelledRes = {
      id: "res-cancelled",
      hotelId: "hotel-1",
      roomId: null,
      status: ReservationStatus.CANCELLED,
    };
    const noShowRes = {
      id: "res-noshow",
      hotelId: "hotel-1",
      roomId: null,
      status: ReservationStatus.NO_SHOW,
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValueOnce(cancelledRes).mockResolvedValueOnce(noShowRes),
      },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.assignRoom({
        hotelId: "hotel-1",
        reservationId: "res-cancelled",
        roomId: "room-1",
        actorUserId: "actor-1",
      }),
    ).rejects.toThrow(new ConflictException("RESERVATION_CANCELLED"));

    await expect(
      repository.assignRoom({
        hotelId: "hotel-1",
        reservationId: "res-noshow",
        roomId: "room-1",
        actorUserId: "actor-1",
      }),
    ).rejects.toThrow(new ConflictException("RESERVATION_NO_SHOW"));
  });

  it("check-in snapshots explicit reservation nightlyRateSnapshot to guest stay", async () => {
    const reservation = {
      id: "res-snapshot",
      hotelId: "hotel-1",
      roomId: "room-1",
      reservationCode: "VSH_RES_001",
      guestDisplayName: "Nguyen Van A",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
      baseNightlyRateSnapshot: new Prisma.Decimal(900000),
      nightlyRateSnapshot: new Prisma.Decimal(1250000),
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest
          .fn()
          .mockResolvedValue({ ...reservation, status: ReservationStatus.CHECKED_IN }),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.AVAILABLE,
          price: new Prisma.Decimal(900000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "stay-1", status: "ACTIVE" }),
      },
      folio: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "folio-1", status: "OPEN" }),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    await repository.checkInReservation({
      hotelId: "hotel-1",
      tenantId: "tenant-1",
      reservationId: "res-snapshot",
      actorUserId: "actor-1",
      accessCodeHash: "hash",
      accessCodeExpiresAt: new Date(),
      generateFolioNumber: jest.fn().mockResolvedValue("FOL-1"),
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(tx.guestStay.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        baseNightlyRateSnapshot: new Prisma.Decimal(900000),
        nightlyRateSnapshot: new Prisma.Decimal(1250000),
      }),
    });
  });

  it("check-in snapshots room.price to stay when reservation rate is null", async () => {
    const reservation = {
      id: "res-null-rate",
      hotelId: "hotel-1",
      roomId: "room-1",
      reservationCode: "VSH_RES_002",
      guestDisplayName: "Nguyen Van B",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
      nightlyRateSnapshot: null,
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest
          .fn()
          .mockResolvedValue({ ...reservation, status: ReservationStatus.CHECKED_IN }),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.AVAILABLE,
          price: new Prisma.Decimal(800000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "stay-2", status: "ACTIVE" }),
      },
      folio: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "folio-2", status: "OPEN" }),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    await repository.checkInReservation({
      hotelId: "hotel-1",
      tenantId: "tenant-1",
      reservationId: "res-null-rate",
      actorUserId: "actor-1",
      accessCodeHash: "hash",
      accessCodeExpiresAt: new Date(),
      generateFolioNumber: jest.fn().mockResolvedValue("FOL-2"),
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(tx.guestStay.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        nightlyRateSnapshot: new Prisma.Decimal(800000),
      }),
    });
  });

  it("check-in preserves 0 as free stay in guest stay nightlyRateSnapshot", async () => {
    const reservation = {
      id: "res-zero-rate",
      hotelId: "hotel-1",
      roomId: "room-1",
      reservationCode: "VSH_RES_003",
      guestDisplayName: "Nguyen Van Free",
      status: ReservationStatus.ARRIVAL_READY,
      plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
      nightlyRateSnapshot: new Prisma.Decimal(0),
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest
          .fn()
          .mockResolvedValue({ ...reservation, status: ReservationStatus.CHECKED_IN }),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.AVAILABLE,
          price: new Prisma.Decimal(800000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "stay-3", status: "ACTIVE" }),
      },
      folio: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "folio-3", status: "OPEN" }),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    await repository.checkInReservation({
      hotelId: "hotel-1",
      tenantId: "tenant-1",
      reservationId: "res-zero-rate",
      actorUserId: "actor-1",
      accessCodeHash: "hash",
      accessCodeExpiresAt: new Date(),
      generateFolioNumber: jest.fn().mockResolvedValue("FOL-3"),
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(tx.guestStay.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        nightlyRateSnapshot: new Prisma.Decimal(0),
      }),
    });
  });

  it("saves identity profile and accompanying occupants in guest stay and occupants in transaction", async () => {
    const reservation = {
      id: "res-identity",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.ARRIVAL_READY,
      reservationCode: "RES-IDENT",
      guestDisplayName: "Nguyễn Văn A",
      guestPhone: "0901234567",
      plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
      nightlyRateSnapshot: new Prisma.Decimal(500000),
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest
          .fn()
          .mockResolvedValue({ ...reservation, status: ReservationStatus.CHECKED_IN }),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.AVAILABLE,
          price: new Prisma.Decimal(500000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "stay-ident", status: "ACTIVE" }),
      },
      folio: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "folio-ident", status: "OPEN" }),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    await repository.checkInReservation({
      hotelId: "hotel-1",
      tenantId: "tenant-1",
      reservationId: "res-identity",
      actorUserId: "actor-1",
      accessCodeHash: "hash",
      accessCodeExpiresAt: new Date(),
      generateFolioNumber: jest.fn().mockResolvedValue("FOL-IDENT"),
      timezone: "Asia/Ho_Chi_Minh",
      dto: {
        guestDisplayName: "Nguyễn Văn A",
        guestPhone: "0901234567",
        guestIdentityNumber: "079090001234",
        guestDateOfBirth: "1990-01-15",
        guestGender: "MALE",
        guestNationality: "VNM",
        guestResidencePlace: "123 Lê Lợi, Q1, TP.HCM",
        occupants: [
          {
            fullName: "Trần Thị B",
            phone: "0909999888",
            identityNumber: "079192004567",
            dateOfBirth: "1992-05-20",
            gender: "FEMALE",
            nationality: "VNM",
            residencePlace: "123 Lê Lợi, Q1, TP.HCM",
            isPrimary: false,
          },
        ],
      },
    });

    expect(tx.guestStay.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        guestDisplayName: "Nguyễn Văn A",
        guestPhone: "0901234567",
        guestIdentityNumber: "079090001234",
        guestDateOfBirth: "1990-01-15",
        guestGender: "MALE",
        guestNationality: "VNM",
        guestResidencePlace: "123 Lê Lợi, Q1, TP.HCM",
        occupants: {
          create: [
            expect.objectContaining({
              fullName: "Nguyễn Văn A",
              identityNumber: "079090001234",
              citizenshipKind: "VIETNAMESE",
              isPrimary: true,
            }),
            expect.objectContaining({
              fullName: "Trần Thị B",
              identityNumber: "079192004567",
              citizenshipKind: "VIETNAMESE",
              isPrimary: false,
            }),
          ],
        },
      }),
    });
  });

  it("blocks check-in when overdue stay has an unpaid or CHECKOUT_PENDING folio", async () => {
    const pastCheckout = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const reservation = {
      id: "res-overdue-unpaid",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.CONFIRMED,
      guestDisplayName: "Khach Moi",
      guestPhone: "0901112223",
      plannedCheckInAt: new Date(Date.now() - 60 * 60 * 1000),
      plannedCheckOutAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      nightlyRateSnapshot: new Prisma.Decimal(600000),
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.OCCUPIED,
          price: new Prisma.Decimal(600000),
        }),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "stay-overdue",
            reservationId: "other-res",
            plannedCheckOutAt: pastCheckout,
            status: GuestStayStatus.ACTIVE,
          },
        ]),
        updateMany: jest.fn(),
      },
      folio: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "folio-pending", status: FolioStatus.CHECKOUT_PENDING }]),
      },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-overdue-unpaid",
        actorUserId: "actor-1",
        accessCodeHash: "hash",
        accessCodeExpiresAt: new Date(),
        generateFolioNumber: jest.fn().mockResolvedValue("FOL-01"),
        timezone: "Asia/Ho_Chi_Minh",
      }),
    ).rejects.toThrow("OVERDUE_STAY_HAS_UNPAID_FOLIO");
    expect(tx.guestStay.updateMany).not.toHaveBeenCalled();
  });

  it("rejects check-in when overdue stay has an empty OPEN folio with unmaterialized room charges and no payments", async () => {
    const pastCheckout = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const reservation = {
      id: "res-overdue-unposted-charges",
      hotelId: "hotel-1",
      roomId: "room-1",
      reservationCode: "RES-NEW-UNPAID",
      status: ReservationStatus.CONFIRMED,
      guestDisplayName: "Khach Moi",
      guestPhone: "0901112223",
      plannedCheckInAt: new Date(Date.now() - 60 * 60 * 1000),
      plannedCheckOutAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      nightlyRateSnapshot: new Prisma.Decimal(600000),
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest.fn(),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.OCCUPIED,
          price: new Prisma.Decimal(600000),
        }),
        updateMany: jest.fn(),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "stay-overdue-open-folio",
            reservationId: "other-res",
            plannedCheckInAt: new Date(Date.now() - 26 * 60 * 60 * 1000),
            plannedCheckOutAt: pastCheckout,
            nightlyRateSnapshot: new Prisma.Decimal(600000),
            status: GuestStayStatus.ACTIVE,
          },
        ]),
        updateMany: jest.fn(),
      },
      folio: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "folio-empty-open", status: FolioStatus.OPEN }]),
      },
      folioItem: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      invoice: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      bookingPaymentAllocation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      payment: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      hotelReceivable: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-overdue-unposted-charges",
        actorUserId: "actor-1",
        accessCodeHash: "hash",
        accessCodeExpiresAt: new Date(),
        generateFolioNumber: jest.fn().mockResolvedValue("FOL-01"),
        timezone: "Asia/Ho_Chi_Minh",
      }),
    ).rejects.toThrow("OVERDUE_STAY_HAS_UNPAID_FOLIO");
    expect(tx.guestStay.updateMany).not.toHaveBeenCalled();
  });

  it("auto-closes settled overdue stay, closes active guest sessions, and completes check-in", async () => {
    const pastCheckout = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const reservation = {
      id: "res-overdue-settled",
      hotelId: "hotel-1",
      roomId: "room-1",
      reservationCode: "RES-NEW",
      status: ReservationStatus.CONFIRMED,
      guestDisplayName: "Khach Moi",
      guestPhone: "0901112223",
      plannedCheckInAt: new Date(Date.now() - 60 * 60 * 1000),
      plannedCheckOutAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      nightlyRateSnapshot: new Prisma.Decimal(600000),
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: {
        findFirst: jest.fn().mockResolvedValue(reservation),
        update: jest
          .fn()
          .mockResolvedValue({ ...reservation, status: ReservationStatus.CHECKED_IN }),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.OCCUPIED,
          price: new Prisma.Decimal(600000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "stay-overdue",
            reservationId: "other-res",
            plannedCheckOutAt: pastCheckout,
            status: GuestStayStatus.ACTIVE,
          },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue({ id: "stay-new", status: "ACTIVE" }),
      },
      folio: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: "folio-new", status: FolioStatus.OPEN }),
      },
      guestSession: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue({ id: "qr-1", version: 1 }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        update: jest.fn().mockResolvedValue({ id: "qr-1", status: "ACTIVE" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const { repository } = createRepository(tx);

    const result = await repository.checkInReservation({
      hotelId: "hotel-1",
      tenantId: "tenant-1",
      reservationId: "res-overdue-settled",
      actorUserId: "actor-1",
      accessCodeHash: "hash",
      accessCodeExpiresAt: new Date(),
      generateFolioNumber: jest.fn().mockResolvedValue("FOL-02"),
      timezone: "Asia/Ho_Chi_Minh",
    });

    expect(result.stay).toMatchObject({ id: "stay-new", status: "ACTIVE" });
    expect(tx.guestSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ hotelId: "hotel-1", stayId: "stay-overdue" }),
        data: expect.objectContaining({ status: "CLOSED" }),
      }),
    );
  });

  it("rejects check-in when room has no usable QR code instead of silently creating one", async () => {
    const reservation = {
      id: "res-no-qr",
      hotelId: "hotel-1",
      roomId: "room-1",
      status: ReservationStatus.CONFIRMED,
      guestDisplayName: "Khach Khong QR",
      guestPhone: null,
      plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
      plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
      nightlyRateSnapshot: new Prisma.Decimal(500000),
      hotel: { timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRawUnsafe: jest.fn(),
      reservation: { findFirst: jest.fn().mockResolvedValue(reservation) },
      room: {
        findFirst: jest.fn().mockResolvedValue({
          id: "room-1",
          status: RoomStatus.AVAILABLE,
          price: new Prisma.Decimal(500000),
        }),
      },
      guestStay: { count: jest.fn().mockResolvedValue(0) },
      folio: { count: jest.fn().mockResolvedValue(0) },
      roomQRCode: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
    };
    const { repository } = createRepository(tx);

    await expect(
      repository.checkInReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-no-qr",
        actorUserId: "actor-1",
        accessCodeHash: "hash",
        accessCodeExpiresAt: new Date(),
        generateFolioNumber: jest.fn().mockResolvedValue("FOL-NO-QR"),
        timezone: "Asia/Ho_Chi_Minh",
      }),
    ).rejects.toThrow("Phòng chưa có QR khả dụng để check-in.");
    expect(tx.roomQRCode.create).not.toHaveBeenCalled();
  });

  describe("createBulkReservations transactional group booking", () => {
    it("uses the room type base price when a room has no local price override", async () => {
      const tx = {
        $queryRawUnsafe: jest.fn(),
        room: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: "room-1",
              status: RoomStatus.AVAILABLE,
              price: null,
              roomTypeId: "type-1",
              type: "Deluxe",
              roomType: {
                id: "type-1",
                name: "Deluxe",
                basePrice: new Prisma.Decimal(900000),
              },
            },
          ]),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockImplementation(async ({ data }: any) => ({
            id: "res-room-1",
            ...data,
          })),
        },
        guestStay: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const { repository } = createRepository(tx);

      const result = await repository.createBulkReservations({
        hotelId: "hotel-1",
        groupCode: "VSH_GROUP_RATE_FALLBACK",
        leadGuestName: "Guest",
        checkInDate: new Date("2026-09-10T14:00:00.000Z"),
        checkOutDate: new Date("2026-09-11T12:00:00.000Z"),
        roomIds: ["room-1"],
        createdByUserId: "actor-1",
        generateReservationCode: jest.fn().mockResolvedValue("VSH_RES_RATE_FALLBACK"),
      });

      expect(result.reservations[0]).toMatchObject({
        roomId: "room-1",
        nightlyRateSnapshot: "900000.00",
        baseNightlyRateSnapshot: new Prisma.Decimal(900000),
      });
    });

    it("locks rooms in sorted order and creates all reservations atomically with one shared groupCode", async () => {
      const lockOrder: string[] = [];
      const tx = {
        $queryRawUnsafe: jest.fn(async (_sql: string, roomId: string) => {
          lockOrder.push(roomId);
        }),
        room: {
          findMany: jest.fn().mockResolvedValue([
            { id: "room-2", status: RoomStatus.AVAILABLE, price: 1000000 },
            { id: "room-1", status: RoomStatus.AVAILABLE, price: 1000000 },
          ]),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockImplementation(async ({ data }: any) => ({
            id: `res-${data.roomId}`,
            ...data,
          })),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      };
      const { repository } = createRepository(tx);

      let seq = 1;
      const generateReservationCode = jest.fn(async () => `VSH_RES_${seq++}`);

      const result = await repository.createBulkReservations({
        hotelId: "hotel-1",
        groupCode: "VSH_GROUP_0001",
        leadGuestName: "Doan Dai Bieu",
        leadGuestPhone: "0900111222",
        checkInDate: new Date("2026-09-10T14:00:00.000Z"),
        checkOutDate: new Date("2026-09-15T12:00:00.000Z"),
        roomIds: ["room-2", "room-1"], // Unsorted input
        createdByUserId: "actor-1",
        nightlyRateSnapshot: "1000000.00",
        generateReservationCode,
      });

      expect(result.groupCode).toBe("VSH_GROUP_0001");
      expect(result.reservations).toHaveLength(2);

      // Verify sorted locking order
      expect(lockOrder).toEqual(["room-1", "room-2"]);

      // Verify shared groupCode and copied lead details
      expect(result.reservations[0]).toMatchObject({
        roomId: "room-2",
        groupCode: "VSH_GROUP_0001",
        guestDisplayName: "Doan Dai Bieu",
        guestPhone: "0900111222",
        reservationCode: "VSH_RES_1",
        status: ReservationStatus.ARRIVAL_READY,
      });
      expect(result.reservations[1]).toMatchObject({
        roomId: "room-1",
        groupCode: "VSH_GROUP_0001",
        guestDisplayName: "Doan Dai Bieu",
        guestPhone: "0900111222",
        reservationCode: "VSH_RES_2",
        status: ReservationStatus.ARRIVAL_READY,
      });
    });

    it("rejects when less than 2 or more than 50 unique rooms requested", async () => {
      const tx = {};
      const { repository } = createRepository(tx);

      await expect(
        repository.createBulkReservations({
          hotelId: "hotel-1",
          groupCode: "GRP-1",
          leadGuestName: "Guest",
          checkInDate: new Date("2026-09-10T14:00:00.000Z"),
          checkOutDate: new Date("2026-09-15T12:00:00.000Z"),
          roomIds: ["room-1"],
          createdByUserId: "actor-1",
          generateReservationCode: jest.fn(),
        }),
      ).rejects.toThrow();
    });

    it("rejects and rolls back completely when any room is non-sellable", async () => {
      const tx = {
        $queryRawUnsafe: jest.fn(),
        room: {
          findMany: jest.fn().mockResolvedValue([
            { id: "room-1", status: RoomStatus.AVAILABLE, price: 1000000 },
            { id: "room-2", status: RoomStatus.MAINTENANCE, price: 1000000 },
          ]),
        },
        reservation: {
          findFirst: jest.fn(),
          create: jest.fn(),
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.createBulkReservations({
          hotelId: "hotel-1",
          groupCode: "GRP-1",
          leadGuestName: "Guest",
          checkInDate: new Date("2026-09-10T14:00:00.000Z"),
          checkOutDate: new Date("2026-09-15T12:00:00.000Z"),
          roomIds: ["room-1", "room-2"],
          createdByUserId: "actor-1",
          generateReservationCode: jest.fn(),
        }),
      ).rejects.toThrow(new ConflictException("ROOM_NOT_AVAILABLE"));

      expect(tx.reservation.create).not.toHaveBeenCalled();
    });

    it("rejects and rolls back when any room has overlapping active reservation", async () => {
      const tx = {
        $queryRawUnsafe: jest.fn(),
        room: {
          findMany: jest.fn().mockResolvedValue([
            { id: "room-1", status: RoomStatus.AVAILABLE, price: 1000000 },
            { id: "room-2", status: RoomStatus.AVAILABLE, price: 1000000 },
          ]),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue({ id: "overlap-res", roomId: "room-2" }),
          create: jest.fn(),
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.createBulkReservations({
          hotelId: "hotel-1",
          groupCode: "GRP-1",
          leadGuestName: "Guest",
          checkInDate: new Date("2026-09-10T14:00:00.000Z"),
          checkOutDate: new Date("2026-09-15T12:00:00.000Z"),
          roomIds: ["room-1", "room-2"],
          createdByUserId: "actor-1",
          generateReservationCode: jest.fn(),
        }),
      ).rejects.toThrow(new ConflictException("ROOM_RESERVATION_OVERLAP"));

      expect(tx.reservation.create).not.toHaveBeenCalled();
    });

    it("rejects and rolls back when any room has overlapping active stay", async () => {
      const tx = {
        $queryRawUnsafe: jest.fn(),
        room: {
          findMany: jest.fn().mockResolvedValue([
            { id: "room-1", status: RoomStatus.AVAILABLE, price: 1000000 },
            { id: "room-2", status: RoomStatus.AVAILABLE, price: 1000000 },
          ]),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue({ id: "overlap-stay", roomId: "room-1" }),
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.createBulkReservations({
          hotelId: "hotel-1",
          groupCode: "GRP-1",
          leadGuestName: "Guest",
          checkInDate: new Date("2026-09-10T14:00:00.000Z"),
          checkOutDate: new Date("2026-09-15T12:00:00.000Z"),
          roomIds: ["room-1", "room-2"],
          createdByUserId: "actor-1",
          generateReservationCode: jest.fn(),
        }),
      ).rejects.toThrow(new ConflictException("ROOM_RESERVATION_OVERLAP"));

      expect(tx.reservation.create).not.toHaveBeenCalled();
    });
  });

  describe.each([
    ["cancelReservation", ReservationStatus.CANCELLED, "RESERVATION_CANCELLED"],
    ["markNoShow", ReservationStatus.NO_SHOW, "RESERVATION_NO_SHOW"],
  ] as const)("%s deposit preservation and group isolation", (method, status, eventType) => {
    it.each([false, true])(
      "releases only the selected arrival and retains received payments (group=%s)",
      async (isGroup) => {
        const selected: {
          id: string;
          hotelId: string;
          roomId: string | null;
          status: ReservationStatus;
          groupId: string | null;
          groupCode: string | null;
          plannedCheckInAt: Date;
          plannedCheckOutAt: Date;
        } = {
          id: "selected",
          hotelId: "hotel-1",
          roomId: "room-1",
          status: ReservationStatus.ARRIVAL_READY,
          groupId: isGroup ? "group-1" : null,
          groupCode: isGroup ? "GRP-1" : null,
          plannedCheckInAt: new Date("2026-07-28T07:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-07-30T05:00:00.000Z"),
        };
        const checkedInMember = {
          ...selected,
          id: "checked-in-member",
          roomId: "room-2",
          status: ReservationStatus.CHECKED_IN,
        };
        const waitingMember = { ...selected, id: "waiting-member", roomId: "room-3" };
        const reservations = [selected, ...(isGroup ? [checkedInMember, waitingMember] : [])];
        const otherMembersBefore = reservations.slice(1).map((r) => ({ ...r }));
        const receivedAt = new Date("2026-07-20T02:30:00.000Z");
        const payments = [
          Object.freeze({
            id: "deposit-1",
            hotelId: "hotel-1",
            reservationId: selected.id,
            amount: 500000,
            receivedAmount: 500000,
            receivedAt,
            paymentType: "DEPOSIT",
            status: "COMPLETED",
          }),
          ...(isGroup
            ? [
                Object.freeze({
                  id: "group-deposit",
                  hotelId: "hotel-1",
                  reservationId: null,
                  groupId: "group-1",
                  groupCode: "GRP-1",
                  amount: 1500000,
                  receivedAmount: 1500000,
                  receivedAt: new Date("2026-07-19T03:00:00.000Z"),
                  paymentType: "DEPOSIT",
                  status: "COMPLETED",
                }),
              ]
            : []),
        ];
        const paymentsBefore = payments.map((p) => ({ ...p }));
        const activeStay = Object.freeze({
          id: "stay-2",
          reservationId: checkedInMember.id,
          roomId: "room-2",
          status: GuestStayStatus.ACTIVE,
          checkedInAt: new Date("2026-07-28T07:00:00.000Z"),
          checkedOutAt: null,
        });
        const forbiddenWrites = () => ({
          create: jest.fn(),
          createMany: jest.fn(),
          update: jest.fn(),
          updateMany: jest.fn(),
          delete: jest.fn(),
          deleteMany: jest.fn(),
          upsert: jest.fn(),
        });
        const tx = {
          $queryRawUnsafe: jest.fn(),
          reservation: {
            findFirst: jest.fn(async ({ where }: { where: { id: string; hotelId: string } }) =>
              reservations.find((r) => r.id === where.id && r.hotelId === where.hotelId),
            ),
            update: jest.fn(
              async ({
                where,
                data,
              }: {
                where: { id: string };
                data: { status: ReservationStatus; roomId: null };
              }) => {
                const index = reservations.findIndex((r) => r.id === where.id);
                reservations[index] = { ...reservations[index], ...data };
                return reservations[index];
              },
            ),
            updateMany: jest.fn(),
          },
          bookingPayment: { ...forbiddenWrites(), findMany: jest.fn().mockResolvedValue(payments) },
          bookingPaymentAllocation: forbiddenWrites(),
          reservationGroup: forbiddenWrites(),
          reservationChargeLine: forbiddenWrites(),
          guestStay: { ...forbiddenWrites(), findUnique: jest.fn().mockResolvedValue(activeStay) },
          room: { ...forbiddenWrites(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
          folio: forbiddenWrites(),
          folioItem: forbiddenWrites(),
          payment: forbiddenWrites(),
          auditLog: { create: jest.fn() },
          domainEvent: { create: jest.fn() },
        };
        const { repository, prisma } = createRepository(tx);
        await repository[method]({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: selected.id,
          actorUserId: "actor-1",
          reason: "Khách không tiếp tục lưu trú",
        });
        expect(prisma.$transaction).toHaveBeenCalledWith(
          expect.any(Function),
          expect.objectContaining({
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          }),
        );
        expect(tx.reservation.findFirst).toHaveBeenCalledWith({
          where: { id: "selected", hotelId: "hotel-1" },
        });
        expect(reservations[0]).toMatchObject({ roomId: null, status });
        expect(tx.reservation.update).toHaveBeenCalledTimes(1);
        expect(tx.reservation.updateMany).not.toHaveBeenCalled();
        expect(tx.auditLog.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            entityId: "selected",
            action: eventType,
            metadata: expect.objectContaining({
              previousRoomId: "room-1",
              reason: "Khách không tiếp tục lưu trú",
            }),
          }),
        });
        expect(tx.domainEvent.create).toHaveBeenCalledTimes(1);
        expect(tx.domainEvent.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            eventType,
            aggregateId: "selected",
          }),
        });
        expect(payments).toEqual(paymentsBefore);
        expect(payments[0].receivedAt).toEqual(receivedAt);
        expect(reservations.slice(1)).toEqual(otherMembersBefore);
        expect(activeStay).toMatchObject({ status: GuestStayStatus.ACTIVE, checkedOutAt: null });
        expect(tx.room.updateMany).toHaveBeenCalledWith({
          where: { id: "room-1", hotelId: "hotel-1", status: RoomStatus.RESERVED },
          data: { status: RoomStatus.AVAILABLE },
        });
        for (const delegate of [
          tx.bookingPayment,
          tx.bookingPaymentAllocation,
          tx.reservationGroup,
          tx.reservationChargeLine,
          tx.guestStay,
          tx.folio,
          tx.folioItem,
          tx.payment,
        ]) {
          for (const operation of Object.values(delegate)) expect(operation).not.toHaveBeenCalled();
        }
      },
    );

    it("rejects selecting an already checked-in group member without releasing its room", async () => {
      const member = {
        id: "member-checked-in",
        hotelId: "hotel-1",
        groupCode: "GRP-1",
        roomId: "room-2",
        status: ReservationStatus.CHECKED_IN,
      };
      const tx = {
        $queryRawUnsafe: jest.fn(),
        reservation: { findFirst: jest.fn().mockResolvedValue(member), update: jest.fn() },
        auditLog: { create: jest.fn() },
        domainEvent: { create: jest.fn() },
      };
      const { repository } = createRepository(tx);
      await expect(
        repository[method]({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: member.id,
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(ConflictException);
      expect(member.roomId).toBe("room-2");
      expect(tx.reservation.update).not.toHaveBeenCalled();
      expect(tx.auditLog.create).not.toHaveBeenCalled();
      expect(tx.domainEvent.create).not.toHaveBeenCalled();
    });
  });

  describe("cancelReservation transactional lifecycle", () => {
    it("cancels a reservation, clears roomId, and creates auditLog and domainEvent", async () => {
      const reservation = {
        id: "reservation-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
      };
      const updatedReservation = {
        ...reservation,
        roomId: null,
        status: ReservationStatus.CANCELLED,
      };
      const tx = {
        $queryRawUnsafe: jest.fn(),
        reservation: {
          findFirst: jest.fn().mockResolvedValue(reservation),
          update: jest.fn().mockResolvedValue(updatedReservation),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({ id: "audit-1" }),
        },
        domainEvent: {
          create: jest.fn().mockResolvedValue({ id: "event-1" }),
        },
      };
      const { repository } = createRepository(tx);

      const result = await repository.cancelReservation({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "reservation-1",
        actorUserId: "actor-1",
        reason: "Khách bận việc đột xuất",
      });

      expect(result.status).toBe(ReservationStatus.CANCELLED);
      expect(result.roomId).toBeNull();
      expect(tx.reservation.update).toHaveBeenCalledWith({
        where: { id: "reservation-1" },
        data: {
          status: ReservationStatus.CANCELLED,
          roomId: null,
        },
        include: { room: true },
      });
      expect(tx.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: "RESERVATION_CANCELLED",
          actorId: "actor-1",
          entityType: "Reservation",
          entityId: "reservation-1",
          metadata: expect.objectContaining({
            actorUserId: "actor-1",
            reason: "Khách bận việc đột xuất",
            previousStatus: ReservationStatus.ARRIVAL_READY,
            previousRoomId: "room-1",
          }),
        }),
      });
      expect(tx.domainEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          eventType: "RESERVATION_CANCELLED",
          aggregateType: "Reservation",
          aggregateId: "reservation-1",
          payload: expect.objectContaining({
            actorUserId: "actor-1",
            reason: "Khách bận việc đột xuất",
          }),
        }),
      });
    });

    it("rejects cancellation if reservation is already CHECKED_IN", async () => {
      const reservation = {
        id: "reservation-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.CHECKED_IN,
      };
      const tx = {
        $queryRawUnsafe: jest.fn(),
        reservation: {
          findFirst: jest.fn().mockResolvedValue(reservation),
          update: jest.fn(),
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.cancelReservation({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "reservation-1",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(ConflictException);
      expect(tx.reservation.update).not.toHaveBeenCalled();
    });
  });

  describe("markNoShow transactional lifecycle", () => {
    it("marks reservation as no-show, clears roomId, and creates auditLog and domainEvent", async () => {
      const reservation = {
        id: "reservation-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
      };
      const updatedReservation = {
        ...reservation,
        roomId: null,
        status: ReservationStatus.NO_SHOW,
      };
      const tx = {
        $queryRawUnsafe: jest.fn(),
        reservation: {
          findFirst: jest.fn().mockResolvedValue(reservation),
          update: jest.fn().mockResolvedValue(updatedReservation),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({ id: "audit-1" }),
        },
        domainEvent: {
          create: jest.fn().mockResolvedValue({ id: "event-1" }),
        },
      };
      const { repository } = createRepository(tx);

      const result = await repository.markNoShow({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "reservation-1",
        actorUserId: "actor-1",
        reason: "Quá giờ nhận phòng không liên lạc được",
      });

      expect(result.status).toBe(ReservationStatus.NO_SHOW);
      expect(result.roomId).toBeNull();
      expect(tx.reservation.update).toHaveBeenCalledWith({
        where: { id: "reservation-1" },
        data: {
          status: ReservationStatus.NO_SHOW,
          roomId: null,
        },
        include: { room: true },
      });
      expect(tx.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: "RESERVATION_NO_SHOW",
          actorId: "actor-1",
          entityType: "Reservation",
          entityId: "reservation-1",
          metadata: expect.objectContaining({
            actorUserId: "actor-1",
            reason: "Quá giờ nhận phòng không liên lạc được",
            previousStatus: ReservationStatus.ARRIVAL_READY,
            previousRoomId: "room-1",
          }),
        }),
      });
      expect(tx.domainEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          eventType: "RESERVATION_NO_SHOW",
          aggregateType: "Reservation",
          aggregateId: "reservation-1",
          payload: expect.objectContaining({
            actorUserId: "actor-1",
            reason: "Quá giờ nhận phòng không liên lạc được",
          }),
        }),
      });
    });
  });

  describe("getRoomPlan canonical reservation guestCount", () => {
    it("preserves canonical reservation guestCount and preserves null instead of fabricating 1", async () => {
      const rooms = [
        {
          id: "room-1",
          roomNumber: "101",
          floor: "1",
          roomTypeId: "type-1",
          roomType: { name: "Deluxe" },
          status: RoomStatus.AVAILABLE,
          price: new Prisma.Decimal(500000),
        },
      ];
      const reservations = [
        {
          id: "res-unknown-count",
          roomId: "room-1",
          groupCode: null,
          status: ReservationStatus.CONFIRMED,
          plannedCheckInAt: new Date("2026-10-21T07:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-10-23T05:00:00.000Z"),
          guestDisplayName: "Guest Unknown",
          guestPhone: "0900000001",
          guestCount: null,
          nightlyRateSnapshot: new Prisma.Decimal(500000),
          updatedAt: new Date("2026-10-21T00:00:00.000Z"),
          room: {
            roomNumber: "101",
            roomTypeId: "type-1",
            roomType: { name: "Deluxe" },
          },
        },
        {
          id: "res-known-count",
          roomId: "room-1",
          groupCode: "OTA-Agoda",
          status: ReservationStatus.CONFIRMED,
          plannedCheckInAt: new Date("2026-10-24T07:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-10-26T05:00:00.000Z"),
          guestDisplayName: "Guest Known",
          guestPhone: "0900000002",
          guestCount: 3,
          nightlyRateSnapshot: new Prisma.Decimal(500000),
          updatedAt: new Date("2026-10-21T00:00:00.000Z"),
          room: {
            roomNumber: "101",
            roomTypeId: "type-1",
            roomType: { name: "Deluxe" },
          },
        },
      ];

      const prisma = {
        room: { findMany: jest.fn().mockResolvedValue(rooms) },
        reservation: { findMany: jest.fn().mockResolvedValue(reservations) },
        guestStay: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const repository = new ReservationsRepository(prisma as never);

      const result = await repository.getRoomPlan({
        hotelId: "hotel-1",
        from: new Date("2026-10-20T00:00:00.000Z"),
        to: new Date("2026-10-30T00:00:00.000Z"),
      });

      expect(result.blocks).toHaveLength(2);

      const unknownBlock = result.blocks.find((b) => b.reservationId === "res-unknown-count");
      expect(unknownBlock).toBeDefined();
      expect(unknownBlock?.guestCount).toBeNull();
      expect(unknownBlock?.groupCode).toBeNull();

      const knownBlock = result.blocks.find((b) => b.reservationId === "res-known-count");
      expect(knownBlock).toBeDefined();
      expect(knownBlock?.guestCount).toBe(3);
      expect(knownBlock?.groupCode).toBe("OTA-Agoda");
    });

    it("emits unassigned reservations (roomId null) in unassignedBlocks separately from assigned blocks", async () => {
      const rooms = [
        {
          id: "room-1",
          roomNumber: "101",
          floor: "1",
          roomTypeId: "type-1",
          roomType: { name: "Deluxe" },
          status: RoomStatus.AVAILABLE,
          price: new Prisma.Decimal(500000),
        },
      ];
      const reservations = [
        {
          id: "res-assigned",
          roomId: "room-1",
          roomTypeId: "type-1",
          reservationCode: "VSH-1001",
          externalBookingCode: null,
          groupCode: null,
          status: ReservationStatus.CONFIRMED,
          plannedCheckInAt: new Date("2026-10-21T07:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-10-23T05:00:00.000Z"),
          guestDisplayName: "Assigned Guest",
          guestPhone: "0900000001",
          guestCount: 2,
          nightlyRateSnapshot: new Prisma.Decimal(500000),
          updatedAt: new Date("2026-10-21T00:00:00.000Z"),
          room: {
            roomNumber: "101",
            roomTypeId: "type-1",
            roomType: { name: "Deluxe" },
          },
          roomType: { name: "Deluxe" },
        },
        {
          id: "res-unassigned",
          roomId: null,
          roomTypeId: "type-1",
          roomTypeSnapshot: "Deluxe",
          reservationCode: "VSH-1002",
          externalBookingCode: "2079306282",
          bookingChannel: "Agoda",
          sourceCategory: "OTA",
          groupCode: null,
          status: ReservationStatus.CONFIRMED,
          plannedCheckInAt: new Date("2026-10-22T07:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-10-25T05:00:00.000Z"),
          guestDisplayName: "Mamdhooh Naseem",
          guestPhone: "0900000002",
          guestCount: 2,
          nightlyRateSnapshot: new Prisma.Decimal(600000),
          updatedAt: new Date("2026-10-21T01:00:00.000Z"),
          room: null,
          roomType: { name: "Deluxe" },
        },
      ];

      const prisma = {
        room: { findMany: jest.fn().mockResolvedValue(rooms) },
        reservation: { findMany: jest.fn().mockResolvedValue(reservations) },
        guestStay: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const repository = new ReservationsRepository(prisma as never);

      const result = await repository.getRoomPlan({
        hotelId: "hotel-1",
        from: new Date("2026-10-20T00:00:00.000Z"),
        to: new Date("2026-10-30T00:00:00.000Z"),
      });

      expect(result.blocks).toHaveLength(1);
      expect(result.blocks[0]?.reservationId).toBe("res-assigned");

      expect(result.unassignedBlocks).toHaveLength(1);
      expect(result.unassignedBlocks[0]).toMatchObject({
        id: "res-res-unassigned",
        kind: "RESERVATION",
        reservationId: "res-unassigned",
        roomId: "",
        roomNumber: "",
        roomTypeId: "type-1",
        roomTypeName: "Deluxe",
        reservationCode: "VSH-1002",
        externalBookingCode: "2079306282",
        guestName: "Mamdhooh Naseem",
        channel: "Agoda",
        movable: true,
      });
    });
  });

  describe("updateReservationDates transactional lifecycle", () => {
    it("updates reservation planned dates and creates audit log", async () => {
      const res = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
        updatedAt: new Date("2026-10-21T00:00:00.000Z"),
        nightlyRateSnapshot: new Prisma.Decimal(500000),
      };
      const tx = {
        reservation: {
          findFirst: jest.fn().mockImplementation(({ where }) => {
            if (where.id === "res-1") return Promise.resolve(res);
            return Promise.resolve(null);
          }),
          update: jest.fn().mockResolvedValue({
            ...res,
            plannedCheckOutAt: new Date("2026-10-25T05:00:00.000Z"),
          }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            ...res,
            plannedCheckOutAt: new Date("2026-10-25T05:00:00.000Z"),
            chargeLines: [],
          }),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        auditLog: {
          create: jest.fn().mockResolvedValue({ id: "audit-1" }),
        },
        hotel: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Ho_Chi_Minh" }) },
        reservationChargeLine: {
          findMany: jest.fn().mockResolvedValue([]),
          deleteMany: jest.fn(),
          createMany: jest.fn(),
        },
      };
      const prisma = {
        $transaction: jest.fn().mockImplementation(async (cb) => cb(tx)),
      };
      const repository = new ReservationsRepository(prisma as never);

      const result = await repository.updateReservationDates({
        hotelId: "hotel-1",
        tenantId: "tenant-1",
        reservationId: "res-1",
        endDate: "2026-10-25",
        expectedUpdatedAt: "2026-10-21T00:00:00.000Z",
        actorUserId: "user-1",
      });

      expect(result.plannedCheckOutAt).toEqual(new Date("2026-10-25T05:00:00.000Z"));
      expect(tx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "RESERVATION_DATES_UPDATED",
            entityId: "res-1",
          }),
        }),
      );
    });

    it("rejects date update when new check-in is after check-out", async () => {
      const res = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
        updatedAt: new Date("2026-10-21T00:00:00.000Z"),
      };
      const tx = {
        reservation: {
          findFirst: jest.fn().mockResolvedValue(res),
        },
      };
      const prisma = {
        $transaction: jest.fn().mockImplementation(async (cb) => cb(tx)),
      };
      const repository = new ReservationsRepository(prisma as never);

      await expect(
        repository.updateReservationDates({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          startDate: "2026-10-24",
          expectedUpdatedAt: "2026-10-21T00:00:00.000Z",
          actorUserId: "user-1",
        }),
      ).rejects.toThrow("Ngày trả phòng phải sau ngày nhận phòng");
    });

    it("rejects date update when expectedUpdatedAt differs by even 1000ms (strict concurrency check)", async () => {
      const res = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: new Date("2026-10-21T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-23T05:00:00.000Z"),
        updatedAt: new Date("2026-10-21T00:00:01.000Z"),
      };
      const tx = {
        $queryRawUnsafe: jest.fn(),
        reservation: {
          findFirst: jest.fn().mockResolvedValue(res),
        },
      };
      const prisma = {
        $transaction: jest.fn().mockImplementation(async (cb) => cb(tx)),
      };
      const repository = new ReservationsRepository(prisma as never);

      await expect(
        repository.updateReservationDates({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          startDate: "2026-10-22",
          endDate: "2026-10-24",
          expectedUpdatedAt: "2026-10-21T00:00:00.000Z",
          actorUserId: "user-1",
        }),
      ).rejects.toThrow("Dữ liệu đặt phòng đã thay đổi bởi người khác, vui lòng tải lại");
    });
  });

  describe("createReservation atomic charge line persistence (F2)", () => {
    it("persists assigned reservation and charge lines atomically and returns reservation", async () => {
      const room = {
        id: "room-1",
        hotelId: "hotel-1",
        roomTypeId: "rt-1",
        price: new Prisma.Decimal(500000),
        status: RoomStatus.AVAILABLE,
      };
      const createdRes = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        room: {
          findFirst: jest.fn().mockResolvedValue(room),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue(createdRes),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        reservationChargeLine: {
          createMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
      };
      const prisma = {
        $transaction: jest.fn().mockImplementation(async (cb) => cb(tx)),
      };
      const repository = new ReservationsRepository(prisma as never);

      const result = await repository.createReservation({
        hotelId: "hotel-1",
        reservationCode: "RES-101",
        guestDisplayName: "Test Guest",
        plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
        createdByUserId: "user-1",
        roomId: "room-1",
        chargeLines: [
          {
            lineType: "ROOM_NIGHT",
            serviceDate: "2026-10-21",
            nameSnapshot: "Night 1",
            quantity: 1,
            unitPriceSnapshot: 500000,
            totalSnapshot: 500000,
          },
          {
            lineType: "EXTRA",
            nameSnapshot: "Breakfast",
            quantity: 1,
            unitPriceSnapshot: 100000,
            totalSnapshot: 100000,
          },
        ],
      });

      expect(result).toEqual(createdRes);
      expect(tx.reservation.create).toHaveBeenCalledTimes(1);
      expect(tx.reservationChargeLine.createMany).toHaveBeenCalledTimes(1);
      expect(tx.reservationChargeLine.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({ reservationId: "res-1", lineType: "ROOM_NIGHT" }),
          expect.objectContaining({ reservationId: "res-1", lineType: "EXTRA" }),
        ]),
      });
    });

    it("rolls back unassigned reservation when charge line persistence fails", async () => {
      const createdRes = {
        id: "res-unassigned",
        hotelId: "hotel-1",
        roomId: null,
        status: ReservationStatus.CONFIRMED,
      };
      const tx = {
        roomType: {
          findFirst: jest.fn().mockResolvedValue({ basePrice: new Prisma.Decimal(600000) }),
        },
        reservation: {
          create: jest.fn().mockResolvedValue(createdRes),
        },
        reservationChargeLine: {
          createMany: jest.fn().mockRejectedValue(new Error("CHARGE_LINE_WRITE_FAILED")),
        },
      };
      const prisma = {
        $transaction: jest.fn().mockImplementation(async (cb) => cb(tx)),
      };
      const repository = new ReservationsRepository(prisma as never);

      await expect(
        repository.createReservation({
          hotelId: "hotel-1",
          reservationCode: "RES-UNASSIGNED",
          guestDisplayName: "Unassigned Guest",
          plannedCheckInAt: new Date("2026-10-21T14:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-10-23T12:00:00.000Z"),
          createdByUserId: "user-1",
          roomTypeId: "rt-1",
          chargeLines: [
            {
              lineType: "EXTRA",
              nameSnapshot: "Airport Pickup",
              quantity: 1,
              unitPriceSnapshot: 200000,
              totalSnapshot: 200000,
            },
          ],
        }),
      ).rejects.toThrow("CHARGE_LINE_WRITE_FAILED");

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.reservation.create).toHaveBeenCalledTimes(1);
      expect(tx.reservationChargeLine.createMany).toHaveBeenCalledTimes(1);
    });
  });

  describe("createBulkReservations & createReservation restricted actor scope (F1)", () => {
    it("allocates assigned room A when room B sorts first in candidates (positive candidate restriction)", async () => {
      // Room B sorts first alphabetically ("101" vs "102"), but actor is restricted to room A ("room-A")
      const roomA = {
        id: "room-A",
        hotelId: "hotel-1",
        roomNumber: "102",
        price: new Prisma.Decimal(500000),
        status: RoomStatus.AVAILABLE,
      };
      const createdRes = {
        id: "res-A",
        hotelId: "hotel-1",
        roomId: "room-A",
        status: ReservationStatus.CONFIRMED,
      };
      const roomAllocationService = {
        allocateRoom: jest.fn().mockImplementation(async (_tx, input) => {
          // Verify candidate restriction: requestedRoomId should be room-A and mode manual
          if (input.requestedRoomId === "room-A") {
            return {
              roomId: "room-A",
              roomNumber: "102",
              price: 500000,
              status: RoomStatus.AVAILABLE,
            };
          }
          // Otherwise would have returned room B sorting first
          return {
            roomId: "room-B",
            roomNumber: "101",
            price: 500000,
            status: RoomStatus.AVAILABLE,
          };
        }),
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        room: {
          findMany: jest.fn().mockResolvedValue([roomA]),
        },
        reservation: {
          create: jest.fn().mockResolvedValue(createdRes),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      };
      const prisma = {
        $transaction: jest.fn().mockImplementation(async (cb) => cb(tx)),
        reservation: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      const result = await repository.createBulkReservations({
        hotelId: "hotel-1",
        groupCode: "GRP-TEST",
        leadGuestName: "Lead Guest",
        checkInDate: new Date("2026-10-21T14:00:00.000Z"),
        checkOutDate: new Date("2026-10-23T12:00:00.000Z"),
        createdByUserId: "user-1",
        allocations: [{ roomTypeId: "rt-1", quantity: 1, rate: 500000 }],
        roomAllocationService,
        allowedRoomId: "room-A",
        generateReservationCode: jest.fn().mockResolvedValue("RES-001"),
      });

      expect(roomAllocationService.allocateRoom).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          requestedRoomId: "room-A",
          mode: "manual",
        }),
      );
      expect(result.reservations).toHaveLength(1);
      expect(result.reservations[0].roomId).toBe("room-A");
    });

    it("rejects restricted actor allocating room B while assigned A and performs no write on denial", async () => {
      const roomAllocationService = {
        allocateRoom: jest.fn().mockResolvedValue({
          roomId: "room-B", // Allocates room-B
          roomNumber: "101",
          price: 500000,
          status: RoomStatus.AVAILABLE,
        }),
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        room: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        reservation: {
          create: jest.fn(),
        },
      };
      const prisma = {
        $transaction: jest.fn().mockImplementation(async (cb) => cb(tx)),
        reservation: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      const assertRoomAccessMock = jest.fn().mockImplementation((roomId: string) => {
        if (roomId !== "room-A") {
          throw new ConflictException("FORBIDDEN_ROOM_ACCESS");
        }
      });

      await expect(
        repository.createBulkReservations({
          hotelId: "hotel-1",
          groupCode: "GRP-TEST-DENY",
          leadGuestName: "Lead Guest",
          checkInDate: new Date("2026-10-21T14:00:00.000Z"),
          checkOutDate: new Date("2026-10-23T12:00:00.000Z"),
          createdByUserId: "user-1",
          allocations: [{ roomTypeId: "rt-1", quantity: 1, rate: 500000 }],
          roomAllocationService,
          assertRoomAccess: assertRoomAccessMock,
          generateReservationCode: jest.fn().mockResolvedValue("RES-001"),
        }),
      ).rejects.toThrow("FORBIDDEN_ROOM_ACCESS");

      // Verify no write on denial
      expect(tx.reservation.create).not.toHaveBeenCalled();
    });
  });

  describe("F6 & F8: Walk-in NULL guard, overdue stay guards, and updateReservationDates locking", () => {
    it("F6: assertRoomClearForCheckIn catches walk-in stay (reservationId: null) when excludeReservationId is provided", async () => {
      const walkInStay = {
        id: "stay-walkin-1",
        status: GuestStayStatus.ACTIVE,
        reservationId: null,
      };
      const tx = {
        folio: {
          findMany: jest.fn().mockResolvedValue([]),
          count: jest.fn().mockResolvedValue(0),
        },
        guestStay: {
          findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
            if (where.OR) {
              const matched = where.OR.some((cond: any) =>
                cond.reservationId === null
                  ? walkInStay.reservationId === null
                  : walkInStay.reservationId != null &&
                    walkInStay.reservationId !== cond.reservationId?.not,
              );
              return matched ? walkInStay : null;
            }
            // Simulate SQL NULL <> x evaluating to falsy
            if (where.reservationId?.not !== undefined && walkInStay.reservationId == null) {
              return null;
            }
            return walkInStay;
          }),
        },
      };

      await expect(
        assertRoomClearForCheckIn(tx as any, {
          hotelId: "hotel-1",
          roomId: "room-1",
          excludeReservationId: "res-1",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_ALREADY_HAS_ACTIVE_STAY_OR_FOLIO"));

      expect(tx.guestStay.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [{ reservationId: null }, { reservationId: { not: "res-1" } }],
          }),
        }),
      );
    });

    it("F8: hasOverdueActiveStayOnRoom short-circuits for future checkInAt >= now and detects walk-in overdue stays", async () => {
      const now = new Date("2026-08-01T12:00:00.000Z");
      const tx = {
        guestStay: {
          findFirst: jest.fn().mockResolvedValue({ id: "stay-overdue-walkin" }),
        },
      };

      await expect(
        hasOverdueActiveStayOnRoom(tx as any, {
          hotelId: "hotel-1",
          roomId: "room-1",
          now,
          checkInAt: new Date("2026-08-02T07:00:00.000Z"),
          checkOutAt: new Date("2026-08-04T05:00:00.000Z"),
          excludedReservationId: "res-1",
        }),
      ).resolves.toBe(false);
      expect(tx.guestStay.findFirst).not.toHaveBeenCalled();

      await expect(
        hasOverdueActiveStayOnRoom(tx as any, {
          hotelId: "hotel-1",
          roomId: "room-1",
          now,
          checkInAt: new Date("2026-08-01T07:00:00.000Z"),
          checkOutAt: new Date("2026-08-03T05:00:00.000Z"),
          excludedReservationId: "res-1",
        }),
      ).resolves.toBe(true);
      expect(tx.guestStay.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            hotelId: "hotel-1",
            roomId: "room-1",
            checkedOutAt: null,
            plannedCheckOutAt: { lt: now },
            OR: [{ reservationId: null }, { reservationId: { not: "res-1" } }],
          }),
        }),
      );
    });

    it("blocks walk-in check-in when remaining rooms are needed for unassigned pre-booked reservations", async () => {
      const tx = {
        reservation: {
          count: jest.fn().mockResolvedValue(1), // 1 unassigned CONFIRMED reservation
          findMany: jest.fn().mockResolvedValue([]),
        },
        room: {
          findMany: jest.fn().mockResolvedValue([
            { id: "room-1", status: RoomStatus.AVAILABLE },
            { id: "room-2", status: RoomStatus.OCCUPIED },
          ]),
        },
        guestStay: {
          findMany: jest.fn().mockResolvedValue([{ roomId: "room-2" }]), // room-2 is already occupied
        },
        roomBlock: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      };

      await expect(
        assertRoomTypeCapacityForUnassignedReservations(tx as any, {
          hotelId: "hotel-1",
          roomId: "room-1",
          roomTypeId: "rt-deluxe",
          checkInAt: new Date("2026-12-10T07:00:00.000Z"),
          checkOutAt: new Date("2026-12-11T05:00:00.000Z"),
        }),
      ).rejects.toThrow(ConflictException);
    });

    it("blocks immediate walk-in check-in when other rooms are physically OCCUPIED (even with overdue stay)", async () => {
      const now = new Date();
      const checkInAt = new Date(now.getTime() - 60_000);
      const checkOutAt = new Date(now.getTime() + 24 * 60 * 60_000);
      const tx = {
        reservation: {
          count: jest.fn().mockResolvedValue(1),
          findMany: jest.fn().mockResolvedValue([]),
        },
        room: {
          findMany: jest.fn().mockResolvedValue([
            { id: "room-1", status: RoomStatus.AVAILABLE },
            { id: "room-2", status: RoomStatus.OCCUPIED },
          ]),
        },
        guestStay: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        roomBlock: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      };

      await expect(
        assertRoomTypeCapacityForUnassignedReservations(tx as any, {
          hotelId: "hotel-1",
          roomId: "room-1",
          roomTypeId: "rt-deluxe",
          checkInAt,
          checkOutAt,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it("allows walk-in check-in when enough other free rooms remain for unassigned reservations", async () => {
      const tx = {
        reservation: {
          count: jest.fn().mockResolvedValue(1), // 1 unassigned CONFIRMED reservation
          findMany: jest.fn().mockResolvedValue([]),
        },
        room: {
          findMany: jest.fn().mockResolvedValue([{ id: "room-1" }, { id: "room-2" }]),
        },
        guestStay: {
          findMany: jest.fn().mockResolvedValue([]), // room-2 is free for the unassigned reservation
        },
        roomBlock: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      };

      await expect(
        assertRoomTypeCapacityForUnassignedReservations(tx as any, {
          hotelId: "hotel-1",
          roomId: "room-1",
          roomTypeId: "rt-deluxe",
          checkInAt: new Date("2026-12-10T07:00:00.000Z"),
          checkOutAt: new Date("2026-12-11T05:00:00.000Z"),
        }),
      ).resolves.toBeUndefined();
    });

    it("F8: createReservation rejects direct room booking when room has an overdue active stay", async () => {
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        room: {
          findFirst: jest.fn().mockResolvedValue({
            id: "room-1",
            status: RoomStatus.OCCUPIED,
            price: new Prisma.Decimal(500000),
            roomTypeId: "rt-1",
          }),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
        },
        guestStay: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(null) // interval overlap check
            .mockResolvedValueOnce({ id: "stay-overdue" }), // overdue check
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.createReservation({
          hotelId: "hotel-1",
          reservationCode: "RES-OVERDUE",
          guestDisplayName: "Immediate Guest",
          plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"), // < fake now 12:00Z
          plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
          createdByUserId: "actor-1",
          roomId: "room-1",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_OVERDUE_STAY_CONFLICT"));

      expect(tx.reservation.create).not.toHaveBeenCalled();
    });

    it("F8: updateReservationDates locks room row and rejects NON_SELLABLE_ROOM_STATUSES", async () => {
      const res = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: new Date("2026-10-21T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-10-23T05:00:00.000Z"),
        updatedAt: new Date("2026-10-21T00:00:00.000Z"),
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest.fn().mockResolvedValue(res),
          update: jest.fn(),
        },
        room: {
          findFirst: jest.fn().mockResolvedValue({
            id: "room-1",
            status: RoomStatus.MAINTENANCE,
          }),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.updateReservationDates({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          endDate: "2026-10-25",
          expectedUpdatedAt: "2026-10-21T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(new ConflictException("Phòng hiện không khả dụng để đặt"));

      expect(tx.$queryRawUnsafe).toHaveBeenCalledWith(
        'SELECT id FROM "Room" WHERE id = $1 AND "hotelId" = $2 FOR UPDATE',
        "room-1",
        "hotel-1",
      );
      expect(tx.reservation.update).not.toHaveBeenCalled();
    });

    it("F8: updateReservationDates rejects when an overdue active stay conflicts with updated immediate check-in", async () => {
      const res = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-08-02T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-08-04T05:00:00.000Z"),
        updatedAt: new Date("2026-08-01T00:00:00.000Z"),
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest.fn().mockResolvedValue(res),
          update: jest.fn(),
        },
        room: {
          findFirst: jest.fn().mockResolvedValue({
            id: "room-1",
            status: RoomStatus.OCCUPIED,
          }),
        },
        guestStay: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(null) // overlap check
            .mockResolvedValueOnce({ id: "stay-overdue" }), // overdue check
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.updateReservationDates({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          startDate: "2026-08-01", // 07:00Z < fake now 12:00Z
          endDate: "2026-08-03",
          expectedUpdatedAt: "2026-08-01T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(
        new ConflictException("Phòng đang có khách lưu trú quá giờ chưa trả phòng"),
      );

      expect(tx.reservation.update).not.toHaveBeenCalled();
    });

    it("F8: updateReservation rejects when target room has an overdue active stay", async () => {
      const res = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
        updatedAt: new Date("2026-08-01T00:00:00.000Z"),
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest.fn().mockResolvedValue(res),
          update: jest.fn(),
        },
        room: {
          findFirst: jest.fn().mockResolvedValue({
            id: "room-2",
            status: RoomStatus.OCCUPIED,
            roomType: { id: "rt-1", name: "Deluxe", maxOccupancy: 2 },
          }),
        },
        guestStay: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ id: "stay-overdue-2" }),
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.updateReservation({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          roomId: "room-2",
          expectedUpdatedAt: "2026-08-01T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(
        new ConflictException("Phòng đang có khách lưu trú quá giờ chưa trả phòng"),
      );

      expect(tx.reservation.update).not.toHaveBeenCalled();
    });

    it("F8: updateReservationPlacement MOVE rejects when targetRoomId has an overdue active stay", async () => {
      const sourceRes = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
        updatedAt: new Date("2026-08-01T00:00:00.000Z"),
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest.fn().mockResolvedValue(sourceRes),
          update: jest.fn(),
        },
        room: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: "room-1",
              roomTypeId: "rt-1",
              status: RoomStatus.AVAILABLE,
            })
            .mockResolvedValueOnce({
              id: "room-2",
              roomTypeId: "rt-1",
              status: RoomStatus.OCCUPIED,
            }),
        },
        guestStay: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(null) // sourceStay check
            .mockResolvedValueOnce(null) // target interval stayOverlap
            .mockResolvedValueOnce({ id: "stay-overdue-target" }), // target overdue check
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.updateReservationPlacement({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          targetRoomId: "room-2",
          expectedUpdatedAt: "2026-08-01T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(
        new ConflictException("Phòng đích đang có khách lưu trú quá giờ chưa trả phòng"),
      );

      expect(tx.reservation.update).not.toHaveBeenCalled();
    });

    it("F8: updateReservationPlacement SWAP rejects when sourceRoomId has an overdue active stay", async () => {
      const sourceRes = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-08-02T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-08-04T05:00:00.000Z"),
        updatedAt: new Date("2026-08-01T00:00:00.000Z"),
      };
      const swapRes = {
        id: "res-2",
        hotelId: "hotel-1",
        roomId: "room-2",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"), // immediate < fake now 12:00Z
        plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
        updatedAt: new Date("2026-08-01T00:00:00.000Z"),
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest.fn().mockResolvedValueOnce(sourceRes).mockResolvedValueOnce(swapRes),
          update: jest.fn(),
        },
        room: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: "room-1",
              roomTypeId: "rt-1",
              status: RoomStatus.OCCUPIED,
            })
            .mockResolvedValueOnce({
              id: "room-2",
              roomTypeId: "rt-1",
              status: RoomStatus.AVAILABLE,
            }),
        },
        guestStay: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(null) // sourceStay
            .mockResolvedValueOnce(null) // swapStay
            .mockResolvedValueOnce(null) // sourceStayOverlap
            .mockResolvedValueOnce(null) // targetStayOverlap
            .mockResolvedValueOnce({ id: "stay-overdue-source" }), // sourceOverdueStay
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.updateReservationPlacement({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          targetRoomId: "room-2",
          expectedUpdatedAt: "2026-08-01T00:00:00.000Z",
          swapWithReservationId: "res-2",
          swapExpectedUpdatedAt: "2026-08-01T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(
        new ConflictException("Phòng nguồn đang có khách lưu trú quá giờ chưa trả phòng"),
      );

      expect(tx.reservation.update).not.toHaveBeenCalled();
    });

    it("F8: updateReservationPlacement SWAP rejects when targetRoomId has an overdue active stay", async () => {
      const sourceRes = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-08-01T07:00:00.000Z"), // immediate < fake now 12:00Z
        plannedCheckOutAt: new Date("2026-08-03T05:00:00.000Z"),
        updatedAt: new Date("2026-08-01T00:00:00.000Z"),
      };
      const swapRes = {
        id: "res-2",
        hotelId: "hotel-1",
        roomId: "room-2",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-08-02T07:00:00.000Z"), // future >= fake now
        plannedCheckOutAt: new Date("2026-08-04T05:00:00.000Z"),
        updatedAt: new Date("2026-08-01T00:00:00.000Z"),
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest.fn().mockResolvedValueOnce(sourceRes).mockResolvedValueOnce(swapRes),
          update: jest.fn(),
        },
        room: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: "room-1",
              roomTypeId: "rt-1",
              status: RoomStatus.AVAILABLE,
            })
            .mockResolvedValueOnce({
              id: "room-2",
              roomTypeId: "rt-1",
              status: RoomStatus.OCCUPIED,
            }),
        },
        guestStay: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(null) // sourceStay
            .mockResolvedValueOnce(null) // swapStay
            .mockResolvedValueOnce(null) // sourceStayOverlap
            .mockResolvedValueOnce(null) // targetStayOverlap
            .mockResolvedValueOnce({ id: "stay-overdue-target" }), // targetOverdueStay (sourceOverdueStay skipped as swapRes is future)
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.updateReservationPlacement({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          targetRoomId: "room-2",
          expectedUpdatedAt: "2026-08-01T00:00:00.000Z",
          swapWithReservationId: "res-2",
          swapExpectedUpdatedAt: "2026-08-01T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(
        new ConflictException("Phòng đích đang có khách lưu trú quá giờ chưa trả phòng"),
      );

      expect(tx.reservation.update).not.toHaveBeenCalled();
    });
  });

  describe("RoomBlock date-ranged conflicts and getRoomPlan emission", () => {
    it("createBulkReservations rejects overlapping RoomBlock with ROOM_NOT_AVAILABLE error shape and allows non-overlapping dates", async () => {
      const activeBlock = {
        id: "block-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        kind: "MAINTENANCE",
        startAt: new Date("2026-11-05T07:00:00.000Z"),
        endAt: new Date("2026-11-08T05:00:00.000Z"),
        releasedAt: null,
      };
      const buildTx = () => ({
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        room: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: "room-1",
              status: RoomStatus.AVAILABLE,
              price: new Prisma.Decimal(500000),
              roomNumber: "101",
              roomTypeId: "rt-1",
              type: "Deluxe",
              roomType: { id: "rt-1", name: "Deluxe", basePrice: new Prisma.Decimal(500000) },
            },
          ]),
        },
        roomBlock: {
          findMany: jest.fn().mockImplementation(async ({ where }: any) => {
            if (
              where.roomId?.in?.includes(activeBlock.roomId) &&
              where.releasedAt === null &&
              activeBlock.startAt < where.startAt.lt &&
              activeBlock.endAt > where.endAt.gt
            ) {
              return [{ id: activeBlock.id, roomId: activeBlock.roomId }];
            }
            return [];
          }),
        },
        reservation: {
          findMany: jest.fn().mockResolvedValue([]),
          create: jest.fn().mockResolvedValue({ id: "res-created", roomId: "room-1" }),
        },
        guestStay: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      });

      const conflictTx = buildTx();
      const { repository: conflictRepo } = createRepository(conflictTx);
      try {
        await conflictRepo.createBulkReservations({
          hotelId: "hotel-1",
          groupCode: "GRP-BLOCK",
          leadGuestName: "Khach A",
          checkInDate: new Date("2026-11-06T07:00:00.000Z"),
          checkOutDate: new Date("2026-11-09T05:00:00.000Z"),
          roomIds: ["room-1"],
          createdByUserId: "actor-1",
          generateReservationCode: jest.fn().mockResolvedValue("RES-001"),
        });
        fail("Expected ConflictException");
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err.getResponse()).toEqual(
          expect.objectContaining({
            message: "ROOM_NOT_AVAILABLE",
            code: "ROOM_NOT_AVAILABLE",
            conflictRoomIds: ["room-1"],
            unavailableRoomIds: ["room-1"],
          }),
        );
      }
      expect(conflictTx.reservation.create).not.toHaveBeenCalled();

      // Non-overlapping dates on the SAME room succeed
      const okTx = buildTx();
      const { repository: okRepo } = createRepository(okTx);
      const okResult = await okRepo.createBulkReservations({
        hotelId: "hotel-1",
        groupCode: "GRP-OK",
        leadGuestName: "Khach B",
        checkInDate: new Date("2026-11-08T05:00:00.000Z"),
        checkOutDate: new Date("2026-11-10T05:00:00.000Z"),
        roomIds: ["room-1"],
        createdByUserId: "actor-1",
        generateReservationCode: jest.fn().mockResolvedValue("RES-002"),
      });
      expect(okResult.reservations).toHaveLength(1);
      expect(okTx.reservation.create).toHaveBeenCalledTimes(1);
    });

    it("createReservation (direct roomId) blocks overlapping RoomBlock and succeeds on non-overlapping dates", async () => {
      const block = {
        id: "block-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        kind: "BLOCKED",
        startAt: new Date("2026-11-05T07:00:00.000Z"),
        endAt: new Date("2026-11-07T05:00:00.000Z"),
        reason: "Khóa phòng",
      };
      const buildTx = () => ({
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        room: {
          findFirst: jest.fn().mockResolvedValue({
            id: "room-1",
            status: RoomStatus.AVAILABLE,
            price: new Prisma.Decimal(500000),
            roomTypeId: "rt-1",
            type: "Deluxe",
            roomType: {
              id: "rt-1",
              name: "Deluxe",
              maxOccupancy: 2,
              basePrice: new Prisma.Decimal(500000),
            },
          }),
        },
        reservation: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "res-ok", roomId: "room-1" }),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        roomBlock: {
          findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
            if (
              where.roomId === block.roomId &&
              block.startAt < where.startAt.lt &&
              block.endAt > where.endAt.gt
            ) {
              return block;
            }
            return null;
          }),
        },
      });

      const tx1 = buildTx();
      const { repository: repo1 } = createRepository(tx1);
      await expect(
        repo1.createReservation({
          hotelId: "hotel-1",
          reservationCode: "RES-BLK-1",
          guestDisplayName: "Guest A",
          plannedCheckInAt: new Date("2026-11-06T07:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-11-08T05:00:00.000Z"),
          createdByUserId: "actor-1",
          roomId: "room-1",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_NOT_AVAILABLE"));
      expect(tx1.reservation.create).not.toHaveBeenCalled();

      const tx2 = buildTx();
      const { repository: repo2 } = createRepository(tx2);
      const created = await repo2.createReservation({
        hotelId: "hotel-1",
        reservationCode: "RES-BLK-2",
        guestDisplayName: "Guest B",
        plannedCheckInAt: new Date("2026-11-08T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-11-10T05:00:00.000Z"),
        createdByUserId: "actor-1",
        roomId: "room-1",
      });
      expect(created.id).toBe("res-ok");
    });

    it("assignRoom (fallback branch) rejects overlapping RoomBlock with ROOM_NOT_AVAILABLE", async () => {
      const reservation = {
        id: "res-assign-1",
        hotelId: "hotel-1",
        roomId: null,
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: new Date("2026-11-05T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-11-07T05:00:00.000Z"),
      };
      const tx = {
        $queryRawUnsafe: jest.fn(),
        reservation: {
          findFirst: jest.fn().mockResolvedValueOnce(reservation).mockResolvedValueOnce(null),
          update: jest.fn(),
        },
        room: {
          findFirst: jest.fn().mockResolvedValue({ id: "room-1", status: RoomStatus.AVAILABLE }),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        roomBlock: {
          findFirst: jest.fn().mockResolvedValue({
            id: "block-1",
            kind: "MAINTENANCE",
            startAt: new Date("2026-11-05T07:00:00.000Z"),
            endAt: new Date("2026-11-06T05:00:00.000Z"),
            reason: "Sửa ống nước",
          }),
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.assignRoom({
          hotelId: "hotel-1",
          reservationId: "res-assign-1",
          roomId: "room-1",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(new ConflictException("ROOM_NOT_AVAILABLE"));
      expect(tx.reservation.update).not.toHaveBeenCalled();
    });

    it("updateReservationPlacement MOVE and SWAP reject overlapping RoomBlocks", async () => {
      const sourceRes = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-11-05T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-11-07T05:00:00.000Z"),
        updatedAt: new Date("2026-11-01T00:00:00.000Z"),
      };
      const moveTx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest.fn().mockResolvedValueOnce(sourceRes).mockResolvedValueOnce(null),
          update: jest.fn(),
        },
        room: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: "room-1",
              roomTypeId: "rt-1",
              status: RoomStatus.AVAILABLE,
            })
            .mockResolvedValueOnce({
              id: "room-2",
              roomTypeId: "rt-1",
              status: RoomStatus.AVAILABLE,
            }),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        roomBlock: {
          findFirst: jest.fn().mockResolvedValue({
            id: "block-target",
            kind: "MAINTENANCE",
            startAt: new Date("2026-11-06T07:00:00.000Z"),
            endAt: new Date("2026-11-08T05:00:00.000Z"),
            reason: "Bảo trì điều hòa",
          }),
        },
      };
      const { repository: moveRepo } = createRepository(moveTx);

      await expect(
        moveRepo.updateReservationPlacement({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          targetRoomId: "room-2",
          expectedUpdatedAt: "2026-11-01T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(
        new ConflictException(
          "Phòng đích đang có lịch khóa hoặc bảo trì trong khoảng thời gian này",
        ),
      );
      expect(moveTx.reservation.update).not.toHaveBeenCalled();

      // SWAP: sourceRoomId has a block overlapping swapRes interval
      const swapRes = {
        id: "res-2",
        hotelId: "hotel-1",
        roomId: "room-2",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-11-10T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-11-12T05:00:00.000Z"),
        updatedAt: new Date("2026-11-01T00:00:00.000Z"),
      };
      const swapTx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(sourceRes)
            .mockResolvedValueOnce(swapRes)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(null),
          update: jest.fn(),
        },
        room: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: "room-1",
              roomTypeId: "rt-1",
              status: RoomStatus.AVAILABLE,
            })
            .mockResolvedValueOnce({
              id: "room-2",
              roomTypeId: "rt-1",
              status: RoomStatus.AVAILABLE,
            }),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        roomBlock: {
          findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
            if (where.roomId === "room-1") {
              return {
                id: "block-src",
                kind: "BLOCKED",
                startAt: new Date("2026-11-10T07:00:00.000Z"),
                endAt: new Date("2026-11-11T05:00:00.000Z"),
                reason: "Khóa phòng",
              };
            }
            return null;
          }),
        },
      };
      const { repository: swapRepo } = createRepository(swapTx);

      await expect(
        swapRepo.updateReservationPlacement({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          targetRoomId: "room-2",
          expectedUpdatedAt: "2026-11-01T00:00:00.000Z",
          swapWithReservationId: "res-2",
          swapExpectedUpdatedAt: "2026-11-01T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(
        new ConflictException(
          "Phòng nguồn đang có lịch khóa hoặc bảo trì trùng với lịch của đặt phòng đối ứng",
        ),
      );
      expect(swapTx.reservation.update).not.toHaveBeenCalled();
    });

    it("updateReservationDates and updateReservation reject overlapping RoomBlock dates", async () => {
      const res = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2026-11-01T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-11-03T05:00:00.000Z"),
        updatedAt: new Date("2026-11-01T00:00:00.000Z"),
      };
      const block = {
        id: "block-1",
        kind: "OUT_OF_SERVICE",
        startAt: new Date("2026-11-04T07:00:00.000Z"),
        endAt: new Date("2026-11-06T05:00:00.000Z"),
        reason: "Ngừng khai thác",
      };

      const datesTx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest.fn().mockResolvedValueOnce(res).mockResolvedValueOnce(null),
          update: jest.fn(),
        },
        room: {
          findFirst: jest.fn().mockResolvedValue({ id: "room-1", status: RoomStatus.AVAILABLE }),
        },
        guestStay: { findFirst: jest.fn().mockResolvedValue(null) },
        roomBlock: {
          findFirst: jest.fn().mockResolvedValue(block),
        },
      };
      const { repository: datesRepo } = createRepository(datesTx);

      await expect(
        datesRepo.updateReservationDates({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          startDate: "2026-11-03",
          endDate: "2026-11-05",
          expectedUpdatedAt: "2026-11-01T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(
        new ConflictException("Phòng đang có lịch khóa hoặc bảo trì trong khoảng thời gian mới"),
      );
      expect(datesTx.reservation.update).not.toHaveBeenCalled();

      const updateTx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([]),
        reservation: {
          findFirst: jest.fn().mockResolvedValueOnce(res).mockResolvedValueOnce(null),
          update: jest.fn(),
        },
        room: {
          findFirst: jest.fn().mockResolvedValue({
            id: "room-1",
            status: RoomStatus.AVAILABLE,
            roomType: { id: "rt-1", name: "Deluxe", maxOccupancy: 2 },
          }),
        },
        guestStay: { findFirst: jest.fn().mockResolvedValue(null) },
        roomBlock: {
          findFirst: jest.fn().mockResolvedValue(block),
        },
      };
      const { repository: updateRepo } = createRepository(updateTx);

      await expect(
        updateRepo.updateReservation({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          startDate: "2026-11-03",
          endDate: "2026-11-05",
          expectedUpdatedAt: "2026-11-01T00:00:00.000Z",
          actorUserId: "actor-1",
        }),
      ).rejects.toThrow(
        new ConflictException("Phòng đang có lịch khóa hoặc bảo trì trong khoảng thời gian này"),
      );
      expect(updateTx.reservation.update).not.toHaveBeenCalled();
    });

    it("getRoomPlan emits kind ROOM_BLOCK entries with roomBlockId, blockKind, reason, and movable false", async () => {
      const prisma = {
        room: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: "room-101",
              roomNumber: "101",
              floor: "1",
              roomTypeId: "rt-1",
              type: "Deluxe",
              status: RoomStatus.AVAILABLE,
              price: new Prisma.Decimal(1000000),
              roomType: { id: "rt-1", name: "Deluxe" },
            },
          ]),
        },
        reservation: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        guestStay: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        roomBlock: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: "rb-1",
              hotelId: "hotel-1",
              roomId: "room-101",
              kind: "MAINTENANCE",
              startAt: new Date("2026-11-05T07:00:00.000Z"),
              endAt: new Date("2026-11-07T05:00:00.000Z"),
              reason: "Thay điều hòa",
              createdByUserId: "user-1",
              updatedAt: new Date("2026-11-01T00:00:00.000Z"),
              room: {
                id: "room-101",
                roomNumber: "101",
                roomTypeId: "rt-1",
                type: "Deluxe",
                roomType: { id: "rt-1", name: "Deluxe" },
              },
            },
            {
              id: "rb-2",
              hotelId: "hotel-1",
              roomId: "room-101",
              kind: "OUT_OF_SERVICE",
              startAt: new Date("2026-11-08T07:00:00.000Z"),
              endAt: new Date("2026-11-09T05:00:00.000Z"),
              reason: null,
              createdByUserId: null,
              updatedAt: new Date("2026-11-01T00:00:00.000Z"),
              room: {
                id: "room-101",
                roomNumber: "101",
                roomTypeId: "rt-1",
                type: "Deluxe",
                roomType: { id: "rt-1", name: "Deluxe" },
              },
            },
          ]),
        },
      };
      const repository = new ReservationsRepository(prisma as never);

      const plan = await repository.getRoomPlan({
        hotelId: "hotel-1",
        from: new Date("2026-11-01T00:00:00.000Z"),
        to: new Date("2026-11-15T23:59:59.000Z"),
        timezone: "Asia/Ho_Chi_Minh",
      });

      expect(plan.blocks).toHaveLength(2);
      expect(plan.blocks[0]).toEqual(
        expect.objectContaining({
          id: "block-rb-1",
          kind: "ROOM_BLOCK",
          roomBlockId: "rb-1",
          blockKind: "MAINTENANCE",
          reason: "Thay điều hòa",
          guestName: "Bảo trì phòng",
          guestDisplayName: "Bảo trì phòng",
          status: "MAINTENANCE",
          source: "BLOCK",
          channel: "Nội bộ",
          channelName: "Nội bộ",
          reservationId: null,
          stayId: null,
          guestStayId: null,
          roomId: "room-101",
          roomNumber: "101",
          startDate: "2026-11-05",
          endDate: "2026-11-07",
          nights: 2,
          notes: "Thay điều hòa",
          movable: false,
        }),
      );
      expect(plan.blocks[1]).toEqual(
        expect.objectContaining({
          id: "block-rb-2",
          kind: "ROOM_BLOCK",
          roomBlockId: "rb-2",
          blockKind: "OUT_OF_SERVICE",
          reason: null,
          guestName: "Ngừng khai thác",
          guestDisplayName: "Ngừng khai thác",
          movable: false,
        }),
      );
    });

    it("rejects updateReservationDates when extending an assigned reservation starves future unassigned bookings", async () => {
      const updatedAt = new Date("2099-11-01T00:00:00.000Z");
      const res = {
        id: "res-1",
        hotelId: "hotel-1",
        roomId: "room-101",
        roomTypeId: "rt-deluxe",
        status: ReservationStatus.ARRIVAL_READY,
        plannedCheckInAt: new Date("2099-11-05T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2099-11-06T05:00:00.000Z"),
        updatedAt,
        room: { id: "room-101", roomTypeId: "rt-deluxe", status: RoomStatus.AVAILABLE },
        roomType: { id: "rt-deluxe" },
        hotel: { timezone: "Asia/Ho_Chi_Minh" },
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: "res-1" }]),
        reservation: {
          findFirst: jest.fn().mockResolvedValueOnce(res).mockResolvedValueOnce(null),
          count: jest.fn().mockResolvedValue(1),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn(),
        },
        room: {
          findFirst: jest.fn().mockResolvedValue({ id: "room-101", status: RoomStatus.AVAILABLE }),
          findMany: jest.fn().mockResolvedValue([
            { id: "room-101", status: RoomStatus.AVAILABLE },
            { id: "room-102", status: RoomStatus.AVAILABLE },
          ]),
        },
        guestStay: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
        },
        roomBlock: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([{ roomId: "room-102" }]),
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.updateReservationDates({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-1",
          actorUserId: "actor-1",
          expectedUpdatedAt: updatedAt.toISOString(),
          plannedCheckOutAt: new Date("2099-11-08T05:00:00.000Z"),
        }),
      ).rejects.toThrow(ConflictException);
      expect(tx.reservation.update).not.toHaveBeenCalled();
    });

    it("rejects updateReservationDates when moving an unassigned reservation into a sold-out future date", async () => {
      const updatedAt = new Date("2099-11-01T00:00:00.000Z");
      const res = {
        id: "res-unassigned",
        hotelId: "hotel-1",
        roomId: null,
        roomTypeId: "rt-deluxe",
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: new Date("2099-11-05T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2099-11-06T05:00:00.000Z"),
        updatedAt,
        room: null,
        roomType: { id: "rt-deluxe" },
        hotel: { timezone: "Asia/Ho_Chi_Minh" },
      };
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: "res-unassigned" }]),
        reservation: {
          findFirst: jest.fn().mockResolvedValue(res),
          count: jest.fn().mockResolvedValue(0),
          findMany: jest.fn().mockResolvedValue([{ roomId: "room-101" }]),
          update: jest.fn(),
        },
        room: {
          findMany: jest.fn().mockResolvedValue([{ id: "room-101", status: RoomStatus.AVAILABLE }]),
        },
        guestStay: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        roomBlock: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.updateReservationDates({
          hotelId: "hotel-1",
          tenantId: "tenant-1",
          reservationId: "res-unassigned",
          actorUserId: "actor-1",
          expectedUpdatedAt: updatedAt.toISOString(),
          plannedCheckInAt: new Date("2099-11-10T07:00:00.000Z"),
          plannedCheckOutAt: new Date("2099-11-12T05:00:00.000Z"),
        }),
      ).rejects.toThrow(ConflictException);
      expect(tx.reservation.update).not.toHaveBeenCalled();
    });

    it("rejects createBulkReservations when selected rooms would starve future unassigned bookings", async () => {
      const tx = {
        $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: "room-101" }]),
        room: {
          findMany: jest.fn().mockImplementation(async (args: any) => {
            if (args?.where?.id) {
              return [
                {
                  id: "room-101",
                  status: RoomStatus.AVAILABLE,
                  price: new Prisma.Decimal(1000000),
                  roomNumber: "101",
                  roomTypeId: "rt-deluxe",
                  type: "Deluxe",
                  roomType: {
                    id: "rt-deluxe",
                    name: "Deluxe",
                    basePrice: new Prisma.Decimal(1000000),
                  },
                },
                {
                  id: "room-102",
                  status: RoomStatus.AVAILABLE,
                  price: new Prisma.Decimal(1000000),
                  roomNumber: "102",
                  roomTypeId: "rt-deluxe",
                  type: "Deluxe",
                  roomType: {
                    id: "rt-deluxe",
                    name: "Deluxe",
                    basePrice: new Prisma.Decimal(1000000),
                  },
                },
              ];
            }
            return [
              { id: "room-101", status: RoomStatus.AVAILABLE },
              { id: "room-102", status: RoomStatus.AVAILABLE },
            ];
          }),
        },
        roomBlock: { findMany: jest.fn().mockResolvedValue([]) },
        reservation: {
          findMany: jest.fn().mockResolvedValue([]),
          count: jest.fn().mockResolvedValue(1),
          create: jest.fn(),
        },
        guestStay: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const { repository } = createRepository(tx);

      await expect(
        repository.createBulkReservations({
          hotelId: "hotel-1",
          groupCode: "GRP-1",
          leadGuestName: "Đoàn Test",
          checkInDate: new Date("2099-12-10T07:00:00.000Z"),
          checkOutDate: new Date("2099-12-12T05:00:00.000Z"),
          roomIds: ["room-101", "room-102"],
          createdByUserId: "actor-1",
          generateReservationCode: jest.fn(),
        }),
      ).rejects.toThrow(ConflictException);
      expect(tx.reservation.create).not.toHaveBeenCalled();
    });
  });
});
