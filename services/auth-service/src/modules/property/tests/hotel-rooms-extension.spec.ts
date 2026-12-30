process.env.NODE_ENV = "test";
process.env.PORT ??= "8080";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@localhost:5432/vietsage_auth";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-with-at-least-32-characters";
process.env.JWT_ACCESS_TTL ??= "15m";
process.env.JWT_REFRESH_TTL ??= "30d";

import { HotelRoomsRepository } from "../infrastructure/repositories/hotel-rooms.repository";
import {
  FolioItemType,
  GuestStayStatus,
  InvoiceStatus,
  Prisma,
  RoomBlockKind,
} from "@prisma/client";

function fixture() {
  const departure = new Date("2099-11-07T05:00:00Z");
  const stay = {
    id: "stay",
    hotelId: "hotel",
    status: GuestStayStatus.ACTIVE,
    plannedCheckOutAt: departure,
    hotel: { tenantId: "tenant" },
  };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: "stay" }]),
    guestStay: {
      findFirst: jest.fn().mockResolvedValue(stay),
      update: jest.fn().mockResolvedValue(stay),
    },
    guestStayOccupant: { updateMany: jest.fn() },
    domainEvent: { create: jest.fn() },
  };
  const repository = new HotelRoomsRepository({
    $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
  } as never);
  return { repository, tx, stay, departure };
}

describe("stay extension transaction", () => {
  it.each([GuestStayStatus.CHECKED_OUT, GuestStayStatus.CANCELLED])(
    "rejects a departure change when the locked stay is already %s",
    async (status) => {
      const f = fixture();
      f.tx.guestStay.findFirst.mockResolvedValue({ ...f.stay, status });
      await expect(
        f.repository.updateStay("hotel", "stay", {
          plannedCheckOutAt: new Date("2099-11-08T05:00:00Z"),
          guestDisplayName: "Changed name",
        }),
      ).rejects.toThrow("Không thể gia hạn lượt lưu trú đã kết thúc");
      expect(f.tx.guestStay.update).not.toHaveBeenCalled();
      expect(f.tx.guestStayOccupant.updateMany).not.toHaveBeenCalled();
      expect(f.tx.domainEvent.create).not.toHaveBeenCalled();
    },
  );
  it("rejects shortening against locked current stay before any write", async () => {
    const f = fixture();
    await expect(
      f.repository.updateStay("hotel", "stay", {
        plannedCheckOutAt: new Date("2099-11-06T05:00:00Z"),
        guestDisplayName: "Changed name",
      }),
    ).rejects.toThrow("Thời gian gia hạn phải sau hạn trả phòng hiện tại");
    expect(f.tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(f.tx.guestStay.update).not.toHaveBeenCalled();
    expect(f.tx.guestStayOccupant.updateMany).not.toHaveBeenCalled();
    expect(f.tx.domainEvent.create).not.toHaveBeenCalled();
  });
  it("keeps same-date requests idempotent without a delivery event", async () => {
    const f = fixture();
    await f.repository.updateStay("hotel", "stay", { plannedCheckOutAt: f.departure });
    expect(f.tx.guestStay.update).toHaveBeenCalledTimes(1);
    expect(f.tx.domainEvent.create).not.toHaveBeenCalled();
  });
  it("emits a confirmed future extension with its prior departure", async () => {
    const f = fixture();
    const desired = new Date("2099-11-08T05:00:00Z");
    f.tx.guestStay.update.mockResolvedValue({ ...f.stay, plannedCheckOutAt: desired });
    await f.repository.updateStay("hotel", "stay", { plannedCheckOutAt: desired });
    expect(f.tx.domainEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: "GUEST_STAY_DEPARTURE_CHANGED",
          payload: expect.objectContaining({
            previousPlannedCheckOutAt: f.departure.toISOString(),
            plannedCheckOutAt: desired.toISOString(),
            wasOverdue: false,
          }),
        }),
      }),
    );
  });
  it("rejects a new departure still in the past without writes", async () => {
    const f = fixture();
    f.tx.guestStay.findFirst.mockResolvedValue({
      ...f.stay,
      plannedCheckOutAt: new Date("2000-01-01T00:00:00Z"),
    });
    await expect(
      f.repository.updateStay("hotel", "stay", {
        plannedCheckOutAt: new Date("2000-01-02T00:00:00Z"),
      }),
    ).rejects.toThrow("Thời gian gia hạn phải ở tương lai");
    expect(f.tx.guestStay.update).not.toHaveBeenCalled();
    expect(f.tx.domainEvent.create).not.toHaveBeenCalled();
  });

  it("rejects extension when an overlapping active reservation exists and excludes its own reservationId", async () => {
    const checkIn = new Date("2099-11-05T07:00:00Z");
    const departure = new Date("2099-11-07T05:00:00Z");
    const desired = new Date("2099-11-09T05:00:00Z");
    const stay = {
      id: "stay-1",
      hotelId: "hotel",
      roomId: "room-101",
      reservationId: "res-self",
      status: GuestStayStatus.ACTIVE,
      plannedCheckInAt: checkIn,
      plannedCheckOutAt: departure,
      hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-1" }]),
      guestStay: {
        findFirst: jest.fn().mockResolvedValueOnce(stay).mockResolvedValueOnce(null),
        update: jest.fn(),
      },
      reservation: {
        findFirst: jest.fn().mockResolvedValue({
          id: "res-next",
          guestDisplayName: "Tran Van B",
          plannedCheckInAt: new Date("2099-11-08T07:00:00Z"),
        }),
      },
      guestStayOccupant: { updateMany: jest.fn() },
      domainEvent: { create: jest.fn() },
    };
    const repository = new HotelRoomsRepository({
      $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    } as never);

    await expect(
      repository.updateStay("hotel", "stay-1", { plannedCheckOutAt: desired }),
    ).rejects.toThrow(
      "Không thể gia hạn: Phòng đã có lịch đặt của khách Tran Van B từ ngày 2099-11-08",
    );
    expect(tx.reservation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          hotelId: "hotel",
          roomId: "room-101",
          id: { not: "res-self" },
          plannedCheckInAt: { lt: desired },
          plannedCheckOutAt: { gt: checkIn },
        }),
      }),
    );
    expect(tx.guestStay.update).not.toHaveBeenCalled();
  });

  it("rejects extension when an overlapping RESERVED stay exists on the same room", async () => {
    const checkIn = new Date("2099-11-05T07:00:00Z");
    const departure = new Date("2099-11-07T05:00:00Z");
    const desired = new Date("2099-11-09T05:00:00Z");
    const stay = {
      id: "stay-1",
      hotelId: "hotel",
      roomId: "room-101",
      reservationId: null,
      status: GuestStayStatus.ACTIVE,
      plannedCheckInAt: checkIn,
      plannedCheckOutAt: departure,
      hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-1" }]),
      guestStay: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(stay)
          .mockResolvedValueOnce({
            id: "stay-reserved-2",
            status: GuestStayStatus.RESERVED,
            guestDisplayName: "Le Thi Giu Cho",
            plannedCheckInAt: new Date("2099-11-08T07:00:00Z"),
          }),
        update: jest.fn(),
      },
      reservation: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      guestStayOccupant: { updateMany: jest.fn() },
      domainEvent: { create: jest.fn() },
    };
    const repository = new HotelRoomsRepository({
      $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    } as never);

    await expect(
      repository.updateStay("hotel", "stay-1", { plannedCheckOutAt: desired }),
    ).rejects.toThrow(
      "Không thể gia hạn: Phòng đã có lịch đặt của khách Le Thi Giu Cho từ ngày 2099-11-08",
    );
    expect(tx.guestStay.findFirst).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          hotelId: "hotel",
          roomId: "room-101",
          id: { not: "stay-1" },
          status: GuestStayStatus.RESERVED,
          plannedCheckInAt: { lt: desired },
          plannedCheckOutAt: { gt: checkIn },
        }),
      }),
    );
    expect(tx.guestStay.update).not.toHaveBeenCalled();
  });

  it("rejects extension when an overlapping future RoomBlock exists on the same room", async () => {
    const checkIn = new Date("2099-11-05T07:00:00Z");
    const departure = new Date("2099-11-07T05:00:00Z");
    const desired = new Date("2099-11-09T05:00:00Z");
    const stay = {
      id: "stay-1",
      hotelId: "hotel",
      roomId: "room-101",
      reservationId: null,
      status: GuestStayStatus.ACTIVE,
      plannedCheckInAt: checkIn,
      plannedCheckOutAt: departure,
      hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-1" }]),
      guestStay: {
        findFirst: jest.fn().mockResolvedValueOnce(stay).mockResolvedValueOnce(null),
        update: jest.fn(),
      },
      reservation: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      roomBlock: {
        findFirst: jest.fn().mockResolvedValue({
          id: "blk-future-1",
          kind: RoomBlockKind.MAINTENANCE,
          startAt: new Date("2099-11-08T07:00:00Z"),
          endAt: new Date("2099-11-10T05:00:00Z"),
          reason: "Bảo trì định kỳ",
        }),
      },
      guestStayOccupant: { updateMany: jest.fn() },
      domainEvent: { create: jest.fn() },
    };
    const repository = new HotelRoomsRepository({
      $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    } as never);

    await expect(
      repository.updateStay("hotel", "stay-1", { plannedCheckOutAt: desired }),
    ).rejects.toThrow(
      "Không thể gia hạn: Phòng có lịch khóa/bảo trì từ ngày 2099-11-08 đến ngày 2099-11-10",
    );
    expect(tx.roomBlock.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          hotelId: "hotel",
          roomId: "room-101",
          releasedAt: null,
          startAt: { lt: desired },
          endAt: { gt: checkIn },
        }),
      }),
    );
    expect(tx.guestStay.update).not.toHaveBeenCalled();
  });

  it("updates hourly stay nightlyRateSnapshot and syncs posted ROOM_CHARGE folio item & folio totals", async () => {
    const stay = {
      id: "stay-hourly-1",
      hotelId: "hotel",
      roomId: "room-101",
      reservationId: null,
      status: GuestStayStatus.ACTIVE,
      billingMode: "HOURLY",
      checkedOutAt: null,
      plannedCheckInAt: new Date("2099-11-01T07:00:00Z"),
      plannedCheckOutAt: new Date("2099-11-01T09:00:00Z"),
      hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
    };
    const roomChargeItem = {
      id: "fi-room-1",
      itemType: FolioItemType.ROOM_CHARGE,
      quantity: 1,
      unitPriceSnapshot: new Prisma.Decimal(250000),
      subtotalSnapshot: new Prisma.Decimal(250000),
      taxAmountSnapshot: new Prisma.Decimal(0),
      discountAmountSnapshot: new Prisma.Decimal(0),
      totalSnapshot: new Prisma.Decimal(250000),
      billingSourceSnapshot: { billingMode: "HOURLY", nightlyRate: "250000", nights: 1 },
    };
    const serviceItem = {
      id: "fi-svc-1",
      itemType: FolioItemType.SERVICE,
      quantity: 1,
      unitPriceSnapshot: new Prisma.Decimal(50000),
      subtotalSnapshot: new Prisma.Decimal(50000),
      taxAmountSnapshot: new Prisma.Decimal(0),
      discountAmountSnapshot: new Prisma.Decimal(0),
      totalSnapshot: new Prisma.Decimal(50000),
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-hourly-1" }]),
      guestStay: {
        findFirst: jest.fn().mockResolvedValue(stay),
        update: jest.fn().mockResolvedValue({
          ...stay,
          nightlyRateSnapshot: new Prisma.Decimal(300000),
          occupants: [],
        }),
      },
      guestStayOccupant: { updateMany: jest.fn() },
      folio: {
        findMany: jest.fn().mockResolvedValue([{ id: "folio-1", currency: "VND" }]),
        update: jest.fn().mockResolvedValue({ id: "folio-1" }),
      },
      folioItem: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([roomChargeItem, serviceItem])
          .mockResolvedValueOnce([
            {
              ...roomChargeItem,
              unitPriceSnapshot: new Prisma.Decimal(300000),
              subtotalSnapshot: new Prisma.Decimal(300000),
              totalSnapshot: new Prisma.Decimal(300000),
            },
            serviceItem,
          ]),
        update: jest.fn().mockResolvedValue({ id: "fi-room-1" }),
      },
      room: { update: jest.fn(), updateMany: jest.fn() },
      domainEvent: { create: jest.fn() },
    };
    const repository = new HotelRoomsRepository({
      $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    } as never);

    await repository.updateStay("hotel", "stay-hourly-1", { nightlyRateSnapshot: 300000 });

    expect(tx.guestStay.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ nightlyRateSnapshot: new Prisma.Decimal(300000) }),
      }),
    );
    expect(tx.folioItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "fi-room-1" },
        data: expect.objectContaining({
          quantity: 1,
          unitPriceSnapshot: new Prisma.Decimal(300000),
          subtotalSnapshot: new Prisma.Decimal(300000),
          totalSnapshot: new Prisma.Decimal(300000),
        }),
      }),
    );
    expect(tx.folio.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "folio-1" },
        data: expect.objectContaining({
          subtotalAmount: new Prisma.Decimal(350000),
          totalAmount: new Prisma.Decimal(350000),
        }),
      }),
    );
    // Default room price must never be modified
    expect(tx.room.update).not.toHaveBeenCalled();
    expect(tx.room.updateMany).not.toHaveBeenCalled();
  });

  it("rejects updating nightlyRateSnapshot on a checked-out stay", async () => {
    const stay = {
      id: "stay-closed-1",
      hotelId: "hotel",
      roomId: "room-101",
      status: GuestStayStatus.CHECKED_OUT,
      checkedOutAt: new Date("2026-01-01T12:00:00Z"),
      plannedCheckInAt: new Date("2026-01-01T07:00:00Z"),
      plannedCheckOutAt: new Date("2026-01-02T05:00:00Z"),
      hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-closed-1" }]),
      guestStay: {
        findFirst: jest.fn().mockResolvedValue(stay),
        update: jest.fn(),
      },
      guestStayOccupant: { updateMany: jest.fn() },
    };
    const repository = new HotelRoomsRepository({
      $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    } as never);

    await expect(
      repository.updateStay("hotel", "stay-closed-1", { nightlyRateSnapshot: 500000 }),
    ).rejects.toThrow("Không thể đổi giá lượt lưu trú đã kết thúc");
    expect(tx.guestStay.update).not.toHaveBeenCalled();
  });

  it("keeps unpaid ISSUED invoice in sync when updating nightlyRateSnapshot on CHECKOUT_PENDING stay", async () => {
    const stay = {
      id: "stay-pending-1",
      hotelId: "hotel",
      roomId: "room-101",
      reservationId: null,
      status: GuestStayStatus.CHECKOUT_PENDING,
      billingMode: "NIGHTLY",
      checkedOutAt: null,
      plannedCheckInAt: new Date("2099-11-01T07:00:00Z"),
      plannedCheckOutAt: new Date("2099-11-02T05:00:00Z"),
      hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
    };
    const roomChargeItem = {
      id: "fi-room-2",
      itemType: FolioItemType.ROOM_CHARGE,
      quantity: 1,
      unitPriceSnapshot: new Prisma.Decimal(500000),
      subtotalSnapshot: new Prisma.Decimal(500000),
      taxAmountSnapshot: new Prisma.Decimal(0),
      discountAmountSnapshot: new Prisma.Decimal(0),
      totalSnapshot: new Prisma.Decimal(500000),
      billingSourceSnapshot: { billingMode: "NIGHTLY", nightlyRate: "500000", nights: 1 },
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-pending-1" }]),
      guestStay: {
        findFirst: jest.fn().mockResolvedValue(stay),
        update: jest.fn().mockResolvedValue({
          ...stay,
          nightlyRateSnapshot: new Prisma.Decimal(350000),
          occupants: [],
        }),
      },
      guestStayOccupant: { updateMany: jest.fn() },
      folio: {
        findMany: jest.fn().mockResolvedValue([{ id: "folio-2", currency: "VND" }]),
        update: jest.fn().mockResolvedValue({ id: "folio-2" }),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: "inv-2",
          status: InvoiceStatus.ISSUED,
          paidAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(500000),
          balanceAmount: new Prisma.Decimal(500000),
        }),
        update: jest.fn().mockResolvedValue({ id: "inv-2" }),
      },
      folioItem: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([roomChargeItem])
          .mockResolvedValueOnce([
            {
              ...roomChargeItem,
              unitPriceSnapshot: new Prisma.Decimal(350000),
              subtotalSnapshot: new Prisma.Decimal(350000),
              totalSnapshot: new Prisma.Decimal(350000),
            },
          ]),
        update: jest.fn().mockResolvedValue({ id: "fi-room-2" }),
      },
      domainEvent: { create: jest.fn() },
    };
    const repository = new HotelRoomsRepository({
      $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    } as never);

    await repository.updateStay("hotel", "stay-pending-1", { nightlyRateSnapshot: 350000 });

    expect(tx.invoice.update).toHaveBeenCalledWith({
      where: { id: "inv-2" },
      data: {
        subtotalAmount: new Prisma.Decimal(350000),
        taxAmount: new Prisma.Decimal(0),
        discountAmount: new Prisma.Decimal(0),
        totalAmount: new Prisma.Decimal(350000),
        balanceAmount: new Prisma.Decimal(350000),
      },
    });
  });

  it("rejects updating nightlyRateSnapshot when active invoice already has payments", async () => {
    const stay = {
      id: "stay-paid-1",
      hotelId: "hotel",
      roomId: "room-101",
      reservationId: null,
      status: GuestStayStatus.CHECKOUT_PENDING,
      billingMode: "NIGHTLY",
      checkedOutAt: null,
      plannedCheckInAt: new Date("2099-11-01T07:00:00Z"),
      plannedCheckOutAt: new Date("2099-11-02T05:00:00Z"),
      hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-paid-1" }]),
      guestStay: {
        findFirst: jest.fn().mockResolvedValue(stay),
        update: jest.fn().mockResolvedValue({ ...stay, occupants: [] }),
      },
      guestStayOccupant: { updateMany: jest.fn() },
      folio: {
        findMany: jest.fn().mockResolvedValue([{ id: "folio-3", currency: "VND" }]),
        update: jest.fn(),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: "inv-3",
          status: InvoiceStatus.ISSUED,
          paidAmount: new Prisma.Decimal(200000),
          totalAmount: new Prisma.Decimal(500000),
          balanceAmount: new Prisma.Decimal(300000),
        }),
        update: jest.fn(),
      },
      folioItem: { findMany: jest.fn(), update: jest.fn() },
    };
    const repository = new HotelRoomsRepository({
      $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    } as never);

    await expect(
      repository.updateStay("hotel", "stay-paid-1", { nightlyRateSnapshot: 350000 }),
    ).rejects.toThrow("Không thể đổi đơn giá khi hóa đơn đã ghi nhận thanh toán");
    expect(tx.folioItem.update).not.toHaveBeenCalled();
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });

  it("rejects stay extension when extending into future dates starves unassigned reservations", async () => {
    const checkIn = new Date("2099-11-05T07:00:00Z");
    const departure = new Date("2099-11-07T05:00:00Z");
    const desired = new Date("2099-11-09T05:00:00Z");
    const stay = {
      id: "stay-ext-unassigned",
      hotelId: "hotel",
      roomId: "room-101",
      reservationId: null,
      status: GuestStayStatus.ACTIVE,
      plannedCheckInAt: checkIn,
      plannedCheckOutAt: departure,
      hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: "stay-ext-unassigned" }]),
      guestStay: {
        findFirst: jest.fn().mockResolvedValueOnce(stay).mockResolvedValueOnce(null),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      reservation: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([]),
      },
      room: {
        findFirst: jest.fn().mockResolvedValue({ roomTypeId: "rt-deluxe" }),
        findMany: jest.fn().mockResolvedValue([{ id: "room-101", status: "AVAILABLE" }]),
      },
      roomBlock: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      guestStayOccupant: { updateMany: jest.fn() },
    };
    const repository = new HotelRoomsRepository({
      $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    } as never);

    await expect(
      repository.updateStay("hotel", "stay-ext-unassigned", { plannedCheckOutAt: desired }),
    ).rejects.toThrow("Không thể gia hạn");
    expect(tx.guestStay.update).not.toHaveBeenCalled();
  });

  it("preserves prior nights rate in folio roomRateSegments and applies target room rate from today on APPLY_FROM_TODAY room move", async () => {
    const checkInAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const checkOutAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const updatedFolioPayloads: Array<Record<string, unknown>> = [];

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      guestStay: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: "stay-move-1",
            hotelId: "hotel",
            roomId: "room-101",
            reservationId: null,
            status: GuestStayStatus.ACTIVE,
            billingMode: "NIGHTLY",
            checkedInAt: checkInAt,
            checkedOutAt: null,
            plannedCheckInAt: checkInAt,
            plannedCheckOutAt: checkOutAt,
            nightlyRateSnapshot: new Prisma.Decimal(1000000),
            baseNightlyRateSnapshot: new Prisma.Decimal(1000000),
            hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
          })
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null),
        update: jest.fn().mockResolvedValue({
          id: "stay-move-1",
          roomId: "room-102",
          nightlyRateSnapshot: new Prisma.Decimal(1500000),
          occupants: [],
        }),
      },
      room: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: "room-102",
            roomNumber: "102",
            status: "AVAILABLE",
            roomTypeId: "rt-deluxe",
            price: new Prisma.Decimal(1500000),
            roomType: { basePrice: new Prisma.Decimal(1500000) },
          })
          .mockResolvedValueOnce({
            id: "room-102",
            roomNumber: "102",
            price: new Prisma.Decimal(1500000),
            roomType: { basePrice: new Prisma.Decimal(1500000) },
          })
          .mockResolvedValueOnce({ roomNumber: "101" }),
        update: jest.fn().mockResolvedValue({}),
      },
      reservation: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      roomType: {
        findFirst: jest.fn().mockResolvedValue({ id: "rt-deluxe", rooms: [{ id: "room-102" }] }),
      },
      folio: {
        findMany: jest.fn().mockResolvedValue([{ id: "folio-move-1", metadataJson: null }]),
        update: jest.fn().mockImplementation(async (args: { data: Record<string, unknown> }) => {
          updatedFolioPayloads.push(args.data);
          return {};
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
      guestRequest: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      guestBreakfastOrder: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      guestStayOccupant: { updateMany: jest.fn() },
    };
    const repository = new HotelRoomsRepository({
      $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    } as never);

    await repository.updateStay("hotel", "stay-move-1", {
      roomId: "room-102",
      previousRoomStatus: "PROCESSING",
      roomMovePricingMode: "APPLY_FROM_TODAY",
    });

    expect(tx.guestBreakfastOrder.updateMany).toHaveBeenCalledWith({
      where: {
        hotelId: "hotel",
        stayId: "stay-move-1",
        status: { in: ["SUBMITTED", "CONFIRMED", "PREPARING"] },
      },
      data: { roomId: "room-102" },
    });
    expect(updatedFolioPayloads.length).toBeGreaterThanOrEqual(1);
    const meta = updatedFolioPayloads[0].metadataJson as {
      roomRateSegments: Array<{
        effectiveFromYmd: string;
        nightlyRate: number;
        roomNumber?: string;
      }>;
    };
    expect(meta.roomRateSegments).toHaveLength(2);
    expect(meta.roomRateSegments[0].nightlyRate).toBe(1000000);
    expect(meta.roomRateSegments[0].roomNumber).toBe("101");
    expect(meta.roomRateSegments[1].nightlyRate).toBe(1500000);
    expect(meta.roomRateSegments[1].roomNumber).toBe("102");
  });
});
