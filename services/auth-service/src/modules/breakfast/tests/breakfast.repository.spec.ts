import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { BreakfastRepository } from "../infrastructure/repositories/breakfast.repository";

const version = "2026-12-29T08:00:00.000Z";
const base = {
  hotelId: "h",
  roomId: "r",
  stayId: "s",
  serviceDate: "2026-12-30",
  servingSlot: "07:30-08:30",
  deliveryMode: "RESTAURANT" as const,
  expectedUpdatedAt: version,
  expectedTotalAmount: 60000,
  items: [{ menuItemId: "pho", quantity: 1 }],
};
function setup(status: string) {
  const old = {
    id: "o",
    status,
    ...base,
    updatedAt: new Date(version),
    totalAmount: new Prisma.Decimal(60000),
    currency: "VND",
    includedAmount: new Prisma.Decimal(0),
    includedPortions: 0,
    items: [
      {
        menuItemId: "pho",
        quantity: 1,
        itemNameSnapshot: "Phở",
        lineTotalSnapshot: new Prisma.Decimal(60000),
        unitPriceSnapshot: new Prisma.Decimal(60000),
      },
    ],
  };
  const tx = {
    $queryRaw: jest.fn(),
    guestStay: {
      findFirst: jest.fn().mockResolvedValue({
        roomId: "r",
        checkedInAt: new Date("2026-12-29T04:00:00Z"),
        plannedCheckOutAt: new Date("2026-12-31T05:00:00Z"),
        _count: { occupants: 2 },
        folioItems: [],
        hotel: { tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh", breakfastConfig: null },
      }),
    },
    guestBreakfastOrder: {
      findUnique: jest.fn().mockResolvedValue(old),
      findFirst: jest.fn().mockResolvedValue(old),
      update: jest.fn(({ data }: { data: Record<string, unknown> }) => ({
        ...old,
        ...data,
        items: old.items,
      })),
    },
    hotelBreakfastMenuItem: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: "pho",
          name: "Phở",
          currency: "VND",
          price: 60000,
          maxQuantityPerOrder: 5,
          categoryType: "MAIN",
        },
      ]),
    },
    auditLog: { create: jest.fn() },
    folio: { findFirst: jest.fn(), update: jest.fn() },
    folioItem: {
      findFirst: jest.fn(),
      create: jest.fn().mockResolvedValue({ id: "line" }),
      aggregate: jest
        .fn()
        .mockResolvedValue({ _sum: { totalSnapshot: new Prisma.Decimal(60000) } }),
    },
  };
  const prisma = { $transaction: (run: (client: typeof tx) => unknown) => run(tx) };
  return { tx, repo: new BreakfastRepository(prisma as never) };
}

describe("breakfast reception transaction", () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-29T13:00:00Z"));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("returns a changed approved order to reception and clears its confirmation", async () => {
    const { repo, tx } = setup("CONFIRMED");
    const order = await repo.upsertOrderInTransaction({
      ...base,
      guestNote: "Ít hành",
      source: "GUEST_QR",
    });
    expect(order).toMatchObject({ status: "SUBMITTED", confirmedAt: null });
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it("separates saving from explicit approval", async () => {
    const { repo } = setup("SUBMITTED");
    expect((await repo.upsertOrderInTransaction({ ...base, source: "STAFF" })).status).toBe(
      "SUBMITTED",
    );
    expect(
      (await repo.upsertOrderInTransaction({ ...base, source: "STAFF", confirm: true })).status,
    ).toBe("CONFIRMED");
  });

  it("blocks stale edits and unconfirmed repricing", async () => {
    const { repo, tx } = setup("SUBMITTED");
    for (const change of [{ expectedUpdatedAt: null }, { expectedTotalAmount: 10000 }]) {
      await expect(
        repo.upsertOrderInTransaction({ ...base, source: "GUEST_QR", ...change }),
      ).rejects.toThrow(ConflictException);
    }
    expect(tx.guestBreakfastOrder.update).not.toHaveBeenCalled();
  });

  it("checks both slots against the clock and requires a staff exception", async () => {
    const { repo, tx } = setup("CONFIRMED");
    const stay = await tx.guestStay.findFirst();
    stay.hotel.breakfastConfig = {
      isActive: true,
      allowRestaurantDineIn: true,
      cutoffMode: "SAME_DAY",
      cutoffTime: "09:00",
    };
    jest.setSystemTime(new Date("2026-12-30T00:00:00Z"));
    const later = { ...base, servingSlot: "08:30-09:30" };
    await expect(repo.upsertOrderInTransaction({ ...later, source: "GUEST_QR" })).rejects.toThrow(
      ConflictException,
    );
    await expect(repo.upsertOrderInTransaction({ ...later, source: "STAFF" })).rejects.toThrow(
      ConflictException,
    );
    await expect(
      repo.upsertOrderInTransaction({
        ...later,
        source: "STAFF",
        overrideReason: "Khách đổi chuyến",
      }),
    ).resolves.toMatchObject({ status: "CONFIRMED" });
  });

  it.each(["CONFIRMED", "PREPARING", "SERVED"])("cannot withdraw a %s order", async (status) => {
    const { repo, tx } = setup(status);
    await expect(
      repo.cancelOrderByGuest({
        ...base,
        orderId: "o",
        sessionId: "session",
      }),
    ).rejects.toThrow(ConflictException);
    expect(tx.guestBreakfastOrder.update).not.toHaveBeenCalled();
  });

  it("withdraws a pending order without registering a rejection", async () => {
    const { repo } = setup("SUBMITTED");
    const result = await repo.cancelOrderByGuest({ ...base, orderId: "o", sessionId: "session" });
    expect(result.withdrawnAt).toBeInstanceOf(Date);
  });

  it("does not complete before service day or without an open folio; posts once for a valid completion", async () => {
    const { repo, tx } = setup("CONFIRMED");
    const finish = () =>
      repo.updateOrderStatusInTransaction({
        hotelId: "h",
        orderId: "o",
        actorUserId: "staff",
        status: "SERVED",
        expectedUpdatedAt: version,
      });
    await expect(finish()).rejects.toThrow(ConflictException);
    jest.setSystemTime(new Date("2026-12-30T01:00:00Z"));
    await expect(finish()).rejects.toThrow(ConflictException);
    expect(tx.guestBreakfastOrder.update).not.toHaveBeenCalled();
    tx.folio.findFirst.mockResolvedValue({ id: "f", currency: "VND" });
    const saved = await finish();
    expect(saved).toMatchObject({
      status: "SERVED",
      billingPostStatus: "POSTED",
      billingFolioItemId: "line",
    });
    tx.guestBreakfastOrder.findFirst.mockResolvedValue(saved);
    await expect(finish()).rejects.toThrow();
    expect(tx.folioItem.create).toHaveBeenCalledTimes(1);
  });
});
