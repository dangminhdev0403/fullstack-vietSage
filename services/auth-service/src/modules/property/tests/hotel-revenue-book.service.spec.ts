import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { HotelRevenueBookService } from "../application/hotel-revenue-book.service";
import type { HotelAccessService } from "../application/hotel-access.service";
import type { PrismaService } from "../../../prisma/prisma.service";
import {
  collectRevenueEntrySchema,
  createRevenueEntrySchema,
  updateRevenueEntrySchema,
  updateRevenueNoteSchema,
} from "../domain/schemas/hotel-revenue-book.schema";

const D = (amount: string | number) => new Prisma.Decimal(amount);
const collectionInput = () =>
  collectRevenueEntrySchema.parse({
    amount: 40,
    method: "CASH",
    receivedAt: "2026-11-13T02:00:00Z",
    idempotencyKey: "collect-once",
    version: 1,
  });
const createInput = () =>
  createRevenueEntrySchema.parse({
    date: "2026-11-13",
    description: "Giặt ủi ngoài danh mục",
    category: "LAUNDRY",
    amount: 100,
    idempotencyKey: "create-once",
  });
const entryFixture = () => ({
  id: "entry-1",
  hotelId: "hotel-a",
  roomId: null as string | null,
  roomNumberSnapshot: null,
  date: new Date("2026-11-13T00:00:00Z"),
  description: "Giặt ủi ngoài danh mục",
  category: "LAUNDRY",
  amount: D(100),
  documentNumber: null,
  notes: null,
  version: 1,
  voidedAt: null as Date | null,
  collections: [] as Array<{
    id: string;
    amount: Prisma.Decimal;
    receivedAt: Date;
    method: string;
    reference: null;
    idempotencyKey: string;
    requestHash: string;
  }>,
});

// Interpret only ordinary scalar/boolean/relation predicates at the mocked DB boundary.
// This lets the future-service receipt regression exercise the real query selection.
function matches(value: unknown, condition: unknown): boolean {
  if (condition === null || typeof condition !== "object") return value === condition;
  const row = value as Record<string, unknown>;
  const comparable = (input: unknown) =>
    input instanceof Date ? input.getTime() : (input as number);
  return Object.entries(condition).every(([key, expected]) => {
    if (key === "AND")
      return (Array.isArray(expected) ? expected : [expected]).every((part) =>
        matches(value, part),
      );
    if (key === "OR") return (expected as unknown[]).some((part) => matches(value, part));
    if (key === "lt") return comparable(value) < comparable(expected);
    if (key === "gte") return comparable(value) >= comparable(expected);
    if (key === "in") return (expected as unknown[]).includes(value);
    if (key === "some")
      return Array.isArray(value) && value.some((item) => matches(item, expected));
    return matches(row?.[key], expected);
  });
}

function setup() {
  const entry = entryFixture();
  const scope = {
    hotel: { id: "hotel-a", tenantId: "tenant-a", name: "A21", timezone: "Asia/Ho_Chi_Minh" },
    allowedRoomId: null,
    allowedRoomIds: null,
  };
  const access = {
    resolveRoomScope: jest.fn().mockResolvedValue(scope),
    loadActorContext: jest.fn().mockResolvedValue({
      isSuperAdmin: false,
      isTenantOwner: true,
      permissions: new Set(["hotel.billing.manage"]),
    }),
    assertRoomAccess: jest.fn(),
  };
  const notesStore: Array<{
    hotelId: string;
    accountKey: string;
    roomId: string | null;
    notes: string;
  }> = [];
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: entry.id }]),
    folio: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest
        .fn()
        .mockImplementation(async ({ where }: { where: { id: string; hotelId: string } }) => {
          if (where.id === "folio-1") return { id: "folio-1", roomId: "room-1" };
          if (where.id === "folio-2") return { id: "folio-2", roomId: "foreign-room" };
          return null;
        }),
    },
    bookingPayment: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockImplementation(async ({ where }: { where: Record<string, any> }) => {
        if (where.id === "dep-1")
          return { id: "dep-1", notes: null, reservation: { roomId: "room-1" } };
        if (where.id === "dep-legacy")
          return {
            id: "dep-legacy",
            notes: "Cọc chuyển khoản cũ",
            reservation: { roomId: "room-1" },
          };
        if (where.idempotencyKey?.startsWith?.includes("depgrp")) {
          return {
            id: "dep-cash",
            notes: "Cọc kết hợp",
            reservationId: "res-1",
            groupId: null,
            reservation: { roomId: "room-1" },
          };
        }
        return null;
      }),
      update: jest.fn().mockImplementation(async ({ where, data }: Record<string, any>) => ({
        id: where.id,
        ...data,
      })),
      updateMany: jest
        .fn()
        .mockImplementation(async ({ where, data }: Record<string, any>) => ({ count: 1 })),
    },
    room: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue({ roomNumber: "101" }),
    },
    hotelServiceCategory: { findMany: jest.fn().mockResolvedValue([]) },
    hotelRevenueEntry: {
      findFirst: jest
        .fn()
        .mockImplementation(async ({ where }: { where: { id: string } }) =>
          where.id === entry.id ? entry : null,
        ),
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        ...entry,
        ...data,
        version: 1,
      })),
      update: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(entry, { ...data, version: entry.version + 1 });
        return entry;
      }),
    },
    hotelRevenueCollection: {
      findUnique: jest
        .fn()
        .mockImplementation(
          async ({ where }: { where: { hotelId_idempotencyKey: { idempotencyKey: string } } }) =>
            entry.collections.find(
              (item) => item.idempotencyKey === where.hotelId_idempotencyKey.idempotencyKey,
            ) ?? null,
        ),
      create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        const payment = {
          ...data,
          id: "collection-1",
          amount: D(data.amount as number),
          reference: null,
        } as (typeof entry.collections)[number];
        entry.collections.push(payment);
        return payment;
      }),
    },
    hotelRevenueNote: {
      findUnique: jest
        .fn()
        .mockImplementation(
          async ({
            where,
          }: {
            where: { hotelId_accountKey: { hotelId: string; accountKey: string } };
          }) => {
            return (
              notesStore.find(
                (n) =>
                  n.hotelId === where.hotelId_accountKey.hotelId &&
                  n.accountKey === where.hotelId_accountKey.accountKey,
              ) ?? null
            );
          },
        ),
      findMany: jest
        .fn()
        .mockImplementation(
          async ({ where }: { where: { hotelId: string; roomId?: { in: string[] } } }) => {
            return notesStore.filter(
              (n) =>
                n.hotelId === where.hotelId &&
                (!where.roomId || (n.roomId && where.roomId.in.includes(n.roomId))),
            );
          },
        ),
      upsert: jest
        .fn()
        .mockImplementation(
          async ({
            create,
            update,
            where,
          }: {
            create: Record<string, unknown>;
            update: Record<string, unknown>;
            where: { hotelId_accountKey: { hotelId: string; accountKey: string } };
          }) => {
            const existingIdx = notesStore.findIndex(
              (n) =>
                n.hotelId === where.hotelId_accountKey.hotelId &&
                n.accountKey === where.hotelId_accountKey.accountKey,
            );
            const record = {
              hotelId: where.hotelId_accountKey.hotelId,
              accountKey: where.hotelId_accountKey.accountKey,
              roomId: (create.roomId ?? update.roomId ?? null) as string | null,
              notes: (create.notes ?? update.notes ?? "") as string,
            };
            if (existingIdx >= 0) {
              notesStore[existingIdx] = record;
            } else {
              notesStore.push(record);
            }
            return record;
          },
        ),
    },
    hotelRevenueDebtCarryover: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    auditLog: { create: jest.fn().mockResolvedValue({ id: "audit-1" }) },
  };
  const prisma = {
    ...tx,
    $transaction: jest
      .fn()
      .mockImplementation(async (run: (client: typeof tx) => unknown) => run(tx)),
  };
  const service = new HotelRevenueBookService(
    prisma as unknown as PrismaService,
    access as unknown as HotelAccessService,
  );
  return { service, prisma, tx, entry, access };
}

describe("hotel revenue book workflows", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-14T00:00:00Z"));
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  it("creates a standalone off-catalog entry with audit and no fabricated room or guest", async () => {
    const { service, tx } = setup();
    expect(await service.create("user-a", "role-a", "hotel-a", createInput())).toEqual({
      id: "entry-1",
      version: 1,
    });
    expect(tx.hotelRevenueEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          hotelId: "hotel-a",
          roomId: null,
          description: "Giặt ủi ngoài danh mục",
          category: "LAUNDRY",
        }),
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId: "user-a",
          tenantId: "tenant-a",
          action: "HOTEL_REVENUE_ENTRY_CREATED",
        }),
      }),
    );
  });

  it("denies hotel access before reading or writing data", async () => {
    const { service, access, prisma, tx } = setup();
    access.resolveRoomScope.mockRejectedValue(
      new ForbiddenException("Khách sạn không thuộc phạm vi"),
    );
    await expect(
      service.create("user-a", "role-a", "hotel-b", createInput()),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.hotelRevenueEntry.create).not.toHaveBeenCalled();
  });

  it("rejects a room denied by access scope and an entry missing from the requested hotel", async () => {
    const first = setup();
    first.access.assertRoomAccess.mockImplementation(() => {
      throw new NotFoundException("Phòng không thuộc phạm vi");
    });
    await expect(
      first.service.create("user-a", "role-a", "hotel-a", {
        ...createInput(),
        roomId: "foreign-room",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(first.tx.hotelRevenueEntry.create).not.toHaveBeenCalled();
    const second = setup();
    second.tx.$queryRaw.mockResolvedValue([]);
    await expect(
      second.service.collect("user-a", "role-a", "hotel-a", "foreign-entry", collectionInput()),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(second.tx.hotelRevenueCollection.create).not.toHaveBeenCalled();
  });

  it("rejects stale collection versions without taking money", async () => {
    const { service, entry, tx } = setup();
    entry.version = 2;
    await expect(
      service.collect("user-a", "role-a", "hotel-a", entry.id, collectionInput()),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.hotelRevenueCollection.create).not.toHaveBeenCalled();
  });

  it("replays a successful collection once even after its original version became stale", async () => {
    const { service, entry, tx } = setup();
    const input = collectionInput();
    await expect(service.collect("user-a", "role-a", "hotel-a", entry.id, input)).resolves.toEqual({
      id: entry.id,
      version: 2,
    });
    await expect(service.collect("user-a", "role-a", "hotel-a", entry.id, input)).resolves.toEqual({
      id: entry.id,
      version: 2,
    });
    expect(tx.hotelRevenueCollection.create).toHaveBeenCalledTimes(1);
    expect(
      entry.collections.reduce((sum, payment) => sum.add(payment.amount), D(0)).toNumber(),
    ).toBe(40);
  });

  it("rejects overcollection, modifying recorded financial fields, and voiding a paid entry", async () => {
    const { service, entry, tx } = setup();
    entry.collections.push({
      id: "paid",
      amount: D(80),
      receivedAt: new Date("2026-11-13T01:00:00Z"),
      method: "CASH",
      reference: null,
      idempotencyKey: "previous",
      requestHash: "previous",
    });
    await expect(
      service.collect("user-a", "role-a", "hotel-a", entry.id, collectionInput()),
    ).rejects.toThrow("vượt quá");
    const lowerAmount = updateRevenueEntrySchema.parse({
      date: "2026-11-13",
      description: entry.description,
      category: "LAUNDRY",
      amount: 50,
      version: 1,
    });
    const higherAmount = updateRevenueEntrySchema.parse({
      date: "2026-11-13",
      description: entry.description,
      category: "LAUNDRY",
      amount: 150,
      version: 1,
    });
    const changedCategory = updateRevenueEntrySchema.parse({
      date: "2026-11-13",
      description: entry.description,
      category: "OTHER",
      amount: 100,
      version: 1,
    });
    const changedDate = updateRevenueEntrySchema.parse({
      date: "2026-11-14",
      description: entry.description,
      category: "LAUNDRY",
      amount: 100,
      version: 1,
    });
    await expect(
      service.update("user-a", "role-a", "hotel-a", entry.id, lowerAmount),
    ).rejects.toThrow("Không được chỉnh sửa số tiền");
    await expect(
      service.update("user-a", "role-a", "hotel-a", entry.id, higherAmount),
    ).rejects.toThrow("Không được chỉnh sửa số tiền");
    await expect(
      service.update("user-a", "role-a", "hotel-a", entry.id, changedCategory),
    ).rejects.toThrow("Không được chỉnh sửa ngày phát sinh hoặc nhóm doanh thu");
    await expect(
      service.update("user-a", "role-a", "hotel-a", entry.id, changedDate),
    ).rejects.toThrow("Không được chỉnh sửa ngày phát sinh hoặc nhóm doanh thu");
    await expect(
      service.void("user-a", "role-a", "hotel-a", entry.id, { version: 1, reason: "Nhập nhầm" }),
    ).rejects.toThrow("đã có tiền thu");
    expect(tx.hotelRevenueEntry.update).not.toHaveBeenCalled();
    expect(tx.hotelRevenueCollection.create).not.toHaveBeenCalled();
  });

  it("allows updating non-financial metadata without altering recorded financial fields", async () => {
    const { service, entry, tx } = setup();
    const update = updateRevenueEntrySchema.parse({
      date: "2026-11-13",
      description: "Giặt ủi ngoài danh mục (đã đối chiếu)",
      category: "LAUNDRY",
      amount: 100,
      documentNumber: "PT-099",
      notes: "Khách đã xác nhận",
      version: 1,
    });
    await expect(service.update("user-a", "role-a", "hotel-a", entry.id, update)).resolves.toEqual({
      id: entry.id,
      version: 2,
    });
    expect(tx.hotelRevenueEntry.update).toHaveBeenCalledWith({
      where: { id: entry.id },
      data: {
        description: "Giặt ủi ngoài danh mục (đã đối chiếu)",
        roomId: null,
        roomNumberSnapshot: null,
        documentNumber: "PT-099",
        notes: "Khách đã xác nhận",
        version: { increment: 1 },
      },
    });
  });

  it("records an unpaid cancellation with audit and keeps repeat cancellation harmless", async () => {
    const { service, entry, tx } = setup();
    await service.void("user-a", "role-a", "hotel-a", entry.id, {
      version: 1,
      reason: "Nhập nhầm khoản giặt ủi",
    });
    expect(entry.voidedAt).toBeInstanceOf(Date);
    await service.void("user-a", "role-a", "hotel-a", entry.id, {
      version: 1,
      reason: "Nhập nhầm khoản giặt ủi",
    });
    expect(tx.hotelRevenueEntry.update).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it("includes a receipt before its future service date and reports advance credit without revenue", async () => {
    const { service, entry, tx } = setup();
    entry.date = new Date("2026-11-20T00:00:00Z");
    entry.collections.push({
      id: "advance",
      receivedAt: new Date("2026-11-13T01:00:00Z"),
      amount: D(40),
      method: "CASH",
      reference: null,
      idempotencyKey: "advance",
      requestHash: "advance",
    });
    tx.hotelRevenueEntry.findMany.mockImplementation(async ({ where }: { where: unknown }) =>
      matches(entry, where) ? [entry] : [],
    );
    const book = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
    });
    expect(book.entries).toHaveLength(1);
    expect(book.summary).toMatchObject({
      revenueTotal: 0,
      collectedTotal: 40,
      cashTotal: 40,
      closingBalance: -40,
    });
  });

  it("does not recognize a cancellation before the future charge it cancels", async () => {
    const { service, entry, tx } = setup();
    entry.date = new Date("2026-11-20T00:00:00Z");
    entry.voidedAt = new Date("2026-11-13T02:00:00Z");
    tx.hotelRevenueEntry.findMany.mockResolvedValue([entry]);
    const book = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-20",
    });
    expect(book.summary).toMatchObject({ revenueTotal: 0, collectedTotal: 0, closingBalance: 0 });
    expect(
      book.entries.flatMap((row) => row.revenueLines).some((line) => line.date === "2026-11-13"),
    ).toBe(false);
  });

  it("counts a native deposit receipt once while cancelling its allocation across the folio and deposit", async () => {
    const { service, tx } = setup();
    const date = new Date("2026-11-13T01:00:00Z");
    tx.folio.findMany.mockResolvedValue([
      {
        id: "folio-1",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "101" },
        openedAt: date,
        folioNumber: "F-001",
        voidedAt: null,
        stay: { guestDisplayName: "Nguyễn An", kbttGuestDeclarations: [] },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Tiền phòng",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(200),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [
          {
            id: "synthetic",
            metadataJson: { source: "booking_deposit" },
            confirmedAt: date,
            paidAmount: D(100),
            refundedAmount: D(0),
            method: "BANK_TRANSFER",
            paymentNumber: "DP-1",
            transactions: [],
          },
        ],
        bookingPaymentAllocations: [{ allocatedAt: date, allocatedAmount: D(100) }],
        hotelReceivables: [],
      },
    ]);
    tx.bookingPayment.findMany.mockResolvedValue([
      {
        id: "deposit-1",
        status: "ALLOCATED",
        receivedAt: date,
        receivedAmount: D(100),
        paymentMethod: "BANK_TRANSFER",
        transactionReference: "BANK-1",
        notes: null,
        reservation: {
          guestDisplayName: "Nguyễn An",
          reservationCode: "R-001",
          roomId: "room-1",
          room: { roomNumber: "101" },
        },
        allocations: [{ allocatedAt: date, allocatedAmount: D(100) }],
      },
    ]);
    const book = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
    });
    expect(book.summary).toMatchObject({
      revenueTotal: 200,
      collectedTotal: 100,
      bankTransferTotal: 100,
      balanceAdjustment: 0,
      closingBalance: 100,
    });
    expect(book.entries.flatMap((row) => row.collections).map((payment) => payment.id)).toEqual([
      "deposit-1",
    ]);
  });

  it("applies multi-dimensional query filters and recalculates summary totals from filtered entries", async () => {
    const { service, tx } = setup();
    const date = new Date("2026-11-13T01:00:00Z");

    tx.folio.findMany.mockResolvedValue([
      {
        id: "folio-1",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "101" },
        openedAt: date,
        folioNumber: "F-001",
        voidedAt: null,
        stay: { guestDisplayName: "Nguyễn An", kbttGuestDeclarations: [] },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Tiền phòng",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(500),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
          {
            itemType: "SERVICE",
            nameSnapshot: "Nước suối minibar",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(50),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [
          {
            id: "pay-bank",
            metadataJson: null,
            confirmedAt: date,
            paidAmount: D(200),
            refundedAmount: D(0),
            method: "BANK_TRANSFER",
            paymentNumber: "P-1",
            transactions: [],
          },
        ],
        bookingPaymentAllocations: [],
        hotelReceivables: [],
      },
    ]);

    tx.hotelRevenueEntry.findMany.mockResolvedValue([
      {
        id: "manual-laundry",
        hotelId: "hotel-a",
        roomId: null,
        roomNumberSnapshot: null,
        date: new Date("2026-11-13T00:00:00Z"),
        description: "Giặt ủi",
        category: "LAUNDRY",
        amount: D(120),
        documentNumber: "PT-01",
        notes: null,
        version: 1,
        voidedAt: null,
        collections: [
          { id: "col-cash", amount: D(120), receivedAt: date, method: "CASH", reference: null },
        ],
      },
      {
        id: "manual-other",
        hotelId: "hotel-a",
        roomId: null,
        roomNumberSnapshot: null,
        date: new Date("2026-11-13T00:00:00Z"),
        description: "Phụ thu",
        category: "OTHER",
        amount: D(80),
        documentNumber: "PT-02",
        notes: null,
        version: 1,
        voidedAt: null,
        collections: [
          { id: "col-momo", amount: D(80), receivedAt: date, method: "MOMO", reference: null },
        ],
      },
    ]);

    const laundryCash = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
      category: "LAUNDRY",
      paymentMethod: "CASH",
      settlementStatus: "SETTLED",
    });
    expect(laundryCash.entries.map((e) => e.id)).toEqual(["manual-laundry"]);
    expect(laundryCash.summary).toMatchObject({
      roomRevenue: 0,
      laundryRevenue: 120,
      revenueTotal: 120,
      collectedTotal: 120,
      cashTotal: 120,
      bankTransferTotal: 0,
      closingBalance: 0,
    });

    const unpaidMinibar = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
      source: "FOLIO",
      category: "MINIBAR",
      settlementStatus: "UNPAID",
    });
    expect(unpaidMinibar.entries.map((e) => e.id)).toEqual(["folio:folio-1"]);
    expect(unpaidMinibar.summary).toMatchObject({
      roomRevenue: 500,
      minibarRevenue: 50,
      revenueTotal: 550,
      collectedTotal: 200,
      bankTransferTotal: 200,
      closingBalance: 350,
    });

    const otherMethod = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
      paymentMethod: "OTHER",
    });
    expect(otherMethod.entries.map((e) => e.id)).toEqual(["manual-other"]);
    expect(otherMethod.summary).toMatchObject({
      otherRevenue: 80,
      revenueTotal: 80,
      collectedTotal: 80,
      otherCollectedTotal: 80,
    });
  });

  it("groups split deposit receipts and attaches splitGroupId for split folio payments", async () => {
    const { service, tx } = setup();
    const date = new Date("2026-11-13T05:30:00Z");

    tx.folio.findMany.mockResolvedValue([
      {
        id: "folio-split",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "101" },
        openedAt: date,
        folioNumber: "F-SPLIT",
        voidedAt: null,
        stay: { guestDisplayName: "Trần Bình", kbttGuestDeclarations: [] },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Tiền phòng",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(1000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [
          {
            id: "p-cash",
            metadataJson: { source: "front_desk", splitGroupId: "grp-1" },
            confirmedAt: date,
            paidAmount: D(400),
            refundedAmount: D(0),
            method: "CASH",
            paymentNumber: "P-1",
            transactions: [],
          },
          {
            id: "p-bank",
            metadataJson: { source: "front_desk", splitGroupId: "grp-1" },
            confirmedAt: date,
            paidAmount: D(600),
            refundedAmount: D(0),
            method: "BANK_TRANSFER",
            paymentNumber: "P-2",
            transactions: [],
          },
        ],
        bookingPaymentAllocations: [],
        hotelReceivables: [],
      },
    ]);

    tx.bookingPayment.findMany.mockResolvedValue([
      {
        id: "dep-cash",
        status: "COMPLETED",
        idempotencyKey: "split:depgrp:0",
        receivedAt: date,
        receivedAmount: D(200),
        paymentMethod: "CASH",
        transactionReference: null,
        notes: "Cọc kết hợp",
        reservationId: "res-1",
        groupId: null,
        reservation: {
          guestDisplayName: "Lê Hoa",
          reservationCode: "R-100",
          roomId: "room-1",
          room: { roomNumber: "101" },
        },
        allocations: [],
      },
      {
        id: "dep-bank",
        status: "COMPLETED",
        idempotencyKey: "split:depgrp:1",
        receivedAt: date,
        receivedAmount: D(300),
        paymentMethod: "BANK_TRANSFER",
        transactionReference: "FT-99",
        notes: "Cọc kết hợp",
        reservationId: "res-1",
        groupId: null,
        reservation: {
          guestDisplayName: "Lê Hoa",
          reservationCode: "R-100",
          roomId: "room-1",
          room: { roomNumber: "101" },
        },
        allocations: [],
      },
    ]);

    const book = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
    });
    expect(book.summary).toMatchObject({
      cashTotal: 600,
      bankTransferTotal: 900,
      collectedTotal: 1500,
    });
    const folioEntry = book.entries.find((e) => e.id === "folio:folio-split")!;
    expect(folioEntry.collections).toHaveLength(2);
    expect(folioEntry.collections[0].splitGroupId).toBe("folio:folio-split:grp-1");
    expect(folioEntry.collections[1].splitGroupId).toBe("folio:folio-split:grp-1");

    const depositEntries = book.entries.filter((e) => e.source === "DEPOSIT");
    expect(depositEntries).toHaveLength(1);
    expect(depositEntries[0].collections).toHaveLength(2);
    expect(depositEntries[0].collections[0].splitGroupId).toBe(
      depositEntries[0].collections[1].splitGroupId,
    );
  });

  it("persists durable notes scoped by hotel and assigned room with permission and audit", async () => {
    const { service, tx, access } = setup();
    const input = updateRevenueNoteSchema.parse({
      accountKey: "folio:folio-1",
      notes: "Khách nợ 500k hẹn mai trả",
      roomId: "room-1",
    });
    const result = await service.updateNote("user-a", "role-a", "hotel-a", input);
    expect(result).toEqual({ accountKey: "folio:folio-1", notes: "Khách nợ 500k hẹn mai trả" });
    expect(tx.hotelRevenueNote.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { hotelId_accountKey: { hotelId: "hotel-a", accountKey: "folio:folio-1" } },
        create: expect.objectContaining({
          hotelId: "hotel-a",
          accountKey: "folio:folio-1",
          roomId: "room-1",
          notes: "Khách nợ 500k hẹn mai trả",
          updatedByUserId: "user-a",
        }),
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId: "user-a",
          tenantId: "tenant-a",
          action: "HOTEL_REVENUE_NOTE_UPDATED",
        }),
      }),
    );

    // Denies room outside scope
    access.assertRoomAccess.mockImplementation(() => {
      throw new NotFoundException("Phòng không thuộc phạm vi");
    });
    await expect(
      service.updateNote("user-a", "role-a", "hotel-a", {
        accountKey: "folio:folio-2",
        notes: "Note",
        roomId: "foreign-room",
      }),
    ).rejects.toThrow("Phòng không thuộc phạm vi");

    // Denies when actor lacks permission
    access.assertRoomAccess.mockImplementation(() => {});
    access.loadActorContext.mockResolvedValue({ isSuperAdmin: false, permissions: new Set() });
    await expect(service.updateNote("user-a", "role-a", "hotel-a", input)).rejects.toThrow(
      "Không có quyền",
    );
  });

  it("supports two-device readback where Device 1 persists a note and Device 2 reads it back in getBook, while room-restricted Device 3 is denied", async () => {
    const { service, tx, access } = setup();
    const date = new Date("2026-11-13T01:00:00Z");

    const foliosFixture = [
      {
        id: "folio-1",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "101" },
        openedAt: date,
        folioNumber: "F-101",
        voidedAt: null,
        stay: { guestDisplayName: "Trần Văn Nam", kbttGuestDeclarations: [] },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Tiền phòng",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(1000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [
          {
            id: "pay-1",
            metadataJson: null,
            confirmedAt: date,
            paidAmount: D(1000),
            refundedAmount: D(0),
            method: "CASH",
            paymentNumber: "P-101",
            transactions: [],
          },
        ],
        bookingPaymentAllocations: [],
        hotelReceivables: [],
      },
    ];
    tx.folio.findMany.mockImplementation(
      async ({ where }: { where: { roomId?: { in: string[] } } }) => {
        if (where.roomId) {
          return foliosFixture.filter((f) => where.roomId!.in.includes(f.roomId));
        }
        return foliosFixture;
      },
    );

    // Device 1: User 1 writes a durable note for folio:folio-1
    const updateResult = await service.updateNote("user-dev-1", "role-manager", "hotel-a", {
      accountKey: "folio:folio-1",
      notes: "Device 1: Khách đã xác nhận hóa đơn GTGT",
    });
    expect(updateResult).toEqual({
      accountKey: "folio:folio-1",
      notes: "Device 1: Khách đã xác nhận hóa đơn GTGT",
    });

    // Device 2: User 2 on another device reads back the book
    const bookDev2 = await service.getBook("user-dev-2", "role-manager", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
    });
    const rowDev2 = bookDev2.entries.find((e) => e.id === "folio:folio-1");
    expect(rowDev2).toBeDefined();
    expect(rowDev2?.notes).toBe("Device 1: Khách đã xác nhận hóa đơn GTGT");

    // Device 3: Room-restricted user (only permitted for room-2, not room-1)
    access.resolveRoomScope.mockResolvedValueOnce({
      hotel: { id: "hotel-a", tenantId: "tenant-a", name: "A21", timezone: "Asia/Ho_Chi_Minh" },
      allowedRoomId: "room-2",
      allowedRoomIds: ["room-2"],
    });
    const bookDev3 = await service.getBook("user-dev-3", "role-staff", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
    });
    // Device 3 cannot see folio:folio-1 because it belongs to room-1
    expect(bookDev3.entries.find((e) => e.id === "folio:folio-1")).toBeUndefined();

    // Device 3 attempts to update note on folio:folio-1 directly
    access.resolveRoomScope.mockResolvedValueOnce({
      hotel: { id: "hotel-a", tenantId: "tenant-a", name: "A21", timezone: "Asia/Ho_Chi_Minh" },
      allowedRoomId: "room-2",
      allowedRoomIds: ["room-2"],
    });
    access.assertRoomAccess.mockImplementationOnce((scope, roomId) => {
      if (scope.allowedRoomIds && !scope.allowedRoomIds.includes(roomId)) {
        throw new NotFoundException("Phòng không thuộc quyền hạn của bạn");
      }
    });
    await expect(
      service.updateNote("user-dev-3", "role-staff", "hotel-a", {
        accountKey: "folio:folio-1",
        notes: "Device 3 malicious update",
      }),
    ).rejects.toThrow("Phòng không thuộc quyền hạn của bạn");
  });

  it("isolates split deposit notes by exact booking and group id and enforces room scopes across single, multiple, empty and hotel-wide", async () => {
    const { service, tx, access } = setup();
    const accountKey = "deposit:split:res-1:depgrp";

    // 1. Hotel-wide scope: succeeds and queries exact booking and split prefix
    const hotelWideResult = await service.updateNote("user-a", "role-a", "hotel-a", {
      accountKey,
      notes: "Ghi chú cọc mới",
      expectedPriorNote: "Cọc kết hợp",
    });
    expect(hotelWideResult).toEqual({ accountKey, notes: "Ghi chú cọc mới" });
    expect(tx.bookingPayment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          hotelId: "hotel-a",
          idempotencyKey: { startsWith: "split:depgrp:" },
          OR: [{ reservationId: "res-1" }, { groupId: "res-1" }],
        }),
      }),
    );
    expect(tx.bookingPayment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          hotelId: "hotel-a",
          idempotencyKey: { startsWith: "split:depgrp:" },
        }),
        data: { notes: "Ghi chú cọc mới" },
      }),
    );

    // 2. Single-room scope matching room-1: succeeds
    access.resolveRoomScope.mockResolvedValueOnce({
      hotel: { id: "hotel-a", tenantId: "tenant-a", name: "A21", timezone: "Asia/Ho_Chi_Minh" },
      allowedRoomId: "room-1",
      allowedRoomIds: ["room-1"],
    });
    await expect(
      service.updateNote("user-staff-1", "role-staff", "hotel-a", {
        accountKey,
        notes: "Ghi chú từ staff room-1",
        expectedPriorNote: "Ghi chú cọc mới",
      }),
    ).resolves.toEqual({ accountKey, notes: "Ghi chú từ staff room-1" });

    // 3. Multi-room scope including room-1: succeeds
    access.resolveRoomScope.mockResolvedValueOnce({
      hotel: { id: "hotel-a", tenantId: "tenant-a", name: "A21", timezone: "Asia/Ho_Chi_Minh" },
      allowedRoomId: null,
      allowedRoomIds: ["room-1", "room-2"],
    });
    await expect(
      service.updateNote("user-staff-12", "role-staff", "hotel-a", {
        accountKey,
        notes: "Ghi chú từ staff room-1-2",
        expectedPriorNote: "Ghi chú từ staff room-1",
      }),
    ).resolves.toEqual({ accountKey, notes: "Ghi chú từ staff room-1-2" });

    // 4. Out-of-scope room (only room-2 permitted): fails with NotFoundException
    access.resolveRoomScope.mockResolvedValueOnce({
      hotel: { id: "hotel-a", tenantId: "tenant-a", name: "A21", timezone: "Asia/Ho_Chi_Minh" },
      allowedRoomId: "room-2",
      allowedRoomIds: ["room-2"],
    });
    access.assertRoomAccess.mockImplementationOnce(() => {
      throw new NotFoundException("Phòng không thuộc phạm vi được phân công");
    });
    await expect(
      service.updateNote("user-staff-2", "role-staff", "hotel-a", {
        accountKey,
        notes: "Malicious note",
        expectedPriorNote: "Ghi chú từ staff room-1-2",
      }),
    ).rejects.toThrow("Phòng không thuộc phạm vi được phân công");

    // 5. Empty allowed room set: fails with NotFoundException
    access.resolveRoomScope.mockResolvedValueOnce({
      hotel: { id: "hotel-a", tenantId: "tenant-a", name: "A21", timezone: "Asia/Ho_Chi_Minh" },
      allowedRoomId: null,
      allowedRoomIds: [],
    });
    access.assertRoomAccess.mockImplementationOnce(() => {
      throw new NotFoundException("Phòng không thuộc phạm vi được phân công");
    });
    await expect(
      service.updateNote("user-staff-empty", "role-staff", "hotel-a", {
        accountKey,
        notes: "Malicious note empty",
      }),
    ).rejects.toThrow("Phòng không thuộc phạm vi được phân công");
  });

  it("clears legacy notes on deposit and manual entries so getBook returns null instead of resurrecting them", async () => {
    const { service, tx } = setup();
    const date = new Date("2026-11-13T01:00:00Z");

    // Standalone deposit with legacy note in bookingPayment
    tx.bookingPayment.findMany.mockResolvedValueOnce([
      {
        id: "dep-legacy",
        status: "COMPLETED",
        idempotencyKey: null,
        receivedAt: date,
        receivedAmount: D(500),
        paymentMethod: "BANK_TRANSFER",
        transactionReference: "TX-LEGACY-01",
        notes: "Cọc chuyển khoản cũ",
        reservationId: "res-legacy",
        groupId: null,
        reservation: {
          guestDisplayName: "Vũ Hải",
          reservationCode: "R-LEGACY",
          roomId: "room-1",
          room: { roomNumber: "101" },
        },
        allocations: [],
      },
    ]);

    // Initial getBook returns legacy note
    const bookBefore = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
    });
    const depBefore = bookBefore.entries.find((e) => e.id === "deposit:dep-legacy")!;
    expect(depBefore).toBeDefined();
    expect(depBefore.notes).toBe("Cọc chuyển khoản cũ");

    // User clears note
    const clearResult = await service.updateNote("user-a", "role-a", "hotel-a", {
      accountKey: "deposit:dep-legacy",
      notes: "",
      expectedPriorNote: "Cọc chuyển khoản cũ",
    });
    expect(clearResult).toEqual({ accountKey: "deposit:dep-legacy", notes: "" });
    expect(tx.bookingPayment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "dep-legacy" },
        data: { notes: null },
      }),
    );

    // Subsequent getBook returns null rather than falling back to legacy note
    tx.bookingPayment.findMany.mockResolvedValueOnce([
      {
        id: "dep-legacy",
        status: "COMPLETED",
        idempotencyKey: null,
        receivedAt: date,
        receivedAmount: D(500),
        paymentMethod: "BANK_TRANSFER",
        transactionReference: "TX-LEGACY-01",
        notes: "Cọc chuyển khoản cũ",
        reservationId: "res-legacy",
        groupId: null,
        reservation: {
          guestDisplayName: "Vũ Hải",
          reservationCode: "R-LEGACY",
          roomId: "room-1",
          room: { roomNumber: "101" },
        },
        allocations: [],
      },
    ]);
    const bookAfter = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
    });
    const depAfter = bookAfter.entries.find((e) => e.id === "deposit:dep-legacy")!;
    expect(depAfter).toBeDefined();
    expect(depAfter.notes).toBeNull();
  });

  it("protects concurrent note overwrites with expectedPriorNote", async () => {
    const { service } = setup();

    // Device 1 writes initial note
    await service.updateNote("user-dev-1", "role-a", "hotel-a", {
      accountKey: "folio:folio-1",
      notes: "Ghi chú từ Device 1",
      expectedPriorNote: null,
    });

    // Device 2 with stale state (expectedPriorNote: null) tries to overwrite
    await expect(
      service.updateNote("user-dev-2", "role-a", "hotel-a", {
        accountKey: "folio:folio-1",
        notes: "Ghi chú từ Device 2",
        expectedPriorNote: null,
      }),
    ).rejects.toThrow("Ghi chú đã được cập nhật từ thiết bị khác. Vui lòng tải lại sổ doanh thu.");

    // Device 2 provides matched expectedPriorNote and succeeds
    await expect(
      service.updateNote("user-dev-2", "role-a", "hotel-a", {
        accountKey: "folio:folio-1",
        notes: "Ghi chú Device 2 đã cập nhật",
        expectedPriorNote: "Ghi chú từ Device 1",
      }),
    ).resolves.toEqual({ accountKey: "folio:folio-1", notes: "Ghi chú Device 2 đã cập nhật" });

    // Device 1 attempts to clear note passing now-stale expectedPriorNote
    await expect(
      service.updateNote("user-dev-1", "role-a", "hotel-a", {
        accountKey: "folio:folio-1",
        notes: "",
        expectedPriorNote: "Ghi chú từ Device 1",
      }),
    ).rejects.toThrow("Ghi chú đã được cập nhật từ thiết bị khác. Vui lòng tải lại sổ doanh thu.");
  });

  it("surfaces exact record identifiers for incomplete refund and void reconciliation errors", async () => {
    const { service, tx } = setup();
    const date = new Date("2026-11-13T01:00:00Z");

    // Incomplete payment refund
    tx.folio.findMany.mockResolvedValueOnce([
      {
        id: "folio-bad-refund",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "101" },
        openedAt: date,
        folioNumber: "F-REFUND-01",
        voidedAt: null,
        stay: { guestDisplayName: "Nguyễn An", kbttGuestDeclarations: [] },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Tiền phòng",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(500),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [
          {
            id: "pay-1",
            metadataJson: null,
            confirmedAt: date,
            paidAmount: D(500),
            refundedAmount: D(200),
            method: "BANK_TRANSFER",
            paymentNumber: "PAY-100",
            transactions: [],
          },
        ],
        bookingPaymentAllocations: [],
        hotelReceivables: [],
      },
    ]);
    await expect(
      service.getBook("user-a", "role-a", "hotel-a", { from: "2026-11-13", to: "2026-11-13" }),
    ).rejects.toThrow(
      "Khoản hoàn tiền của thanh toán PAY-100 (hồ sơ F-REFUND-01) chưa có lịch sử giao dịch đầy đủ. Vui lòng đối soát khoản hoàn tiền trước khi xuất báo cáo.",
    );

    // Voided receivable collection missing voidedAt date
    tx.folio.findMany.mockResolvedValueOnce([
      {
        id: "folio-bad-void",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "101" },
        openedAt: date,
        folioNumber: "F-VOID-02",
        voidedAt: null,
        stay: { guestDisplayName: "Lê Bình", kbttGuestDeclarations: [] },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Tiền phòng",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(300),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [],
        bookingPaymentAllocations: [],
        hotelReceivables: [
          {
            id: "rec-1",
            collections: [
              {
                id: "col-1",
                collectedAt: date,
                collectedAmount: D(300),
                paymentMethod: "CASH",
                reference: "REC-REF-01",
                isVoided: true,
                voidedAt: null,
              },
            ],
          },
        ],
      },
    ]);
    await expect(
      service.getBook("user-a", "role-a", "hotel-a", { from: "2026-11-13", to: "2026-11-13" }),
    ).rejects.toThrow(
      "Khoản thu nợ đã hủy REC-REF-01 (hồ sơ F-VOID-02) thiếu ngày điều chỉnh. Vui lòng đối soát trước khi xuất báo cáo.",
    );

    // Refunded deposit missing detail
    tx.folio.findMany.mockResolvedValueOnce([]);
    tx.bookingPayment.findMany.mockResolvedValueOnce([
      {
        id: "dep-bad",
        status: "REFUNDED",
        receivedAt: date,
        receivedAmount: D(500),
        paymentMethod: "BANK_TRANSFER",
        transactionReference: "TX-DEP-999",
        notes: null,
        reservation: null,
        allocations: [],
      },
    ]);
    await expect(
      service.getBook("user-a", "role-a", "hotel-a", { from: "2026-11-13", to: "2026-11-13" }),
    ).rejects.toThrow(
      "Khoản đặt cọc TX-DEP-999 đã hoàn nhưng chưa có ngày hoàn chi tiết. Vui lòng đối soát khoản cọc trước khi xuất báo cáo.",
    );
  });

  it("splits room charges from OTA/TA/Channex stays into channelRevenue while preserving direct roomRevenue and services", async () => {
    const { service, tx } = setup();
    const date = new Date("2026-11-13T01:00:00Z");

    tx.folio.findMany.mockResolvedValueOnce([
      {
        id: "folio-ota",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "101" },
        openedAt: date,
        folioNumber: "F-OTA",
        voidedAt: null,
        stay: {
          guestDisplayName: "Khách Agoda",
          kbttGuestDeclarations: [],
          reservation: { sourceCategory: "OTA", groupCode: null, group: null },
        },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Tiền phòng",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(1500000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
          {
            itemType: "SERVICE",
            nameSnapshot: "Giặt ủi",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(80000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [],
        bookingPaymentAllocations: [],
        hotelReceivables: [],
      },
      {
        id: "folio-direct",
        currency: "VND",
        roomId: "room-2",
        room: { roomNumber: "102" },
        openedAt: date,
        folioNumber: "F-DIR",
        voidedAt: null,
        stay: {
          guestDisplayName: "Khách trực tiếp",
          kbttGuestDeclarations: [],
          reservation: { sourceCategory: "DIRECT", groupCode: null, group: null },
        },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Tiền phòng",
            metadataSnapshotJson: null,
            serviceItem: null,
            postedAt: date,
            totalSnapshot: D(900000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [],
        bookingPaymentAllocations: [],
        hotelReceivables: [],
      },
    ]);

    const book = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
    });
    expect(book.summary).toMatchObject({
      roomRevenue: 900000,
      channelRevenue: 1500000,
      laundryRevenue: 80000,
      revenueTotal: 2480000,
    });
    const otaEntry = book.entries.find((e) => e.id === "folio:folio-ota")!;
    expect(otaEntry).toMatchObject({
      roomRevenue: 0,
      channelRevenue: 1500000,
      laundryRevenue: 80000,
      revenueTotal: 1580000,
    });
  });

  it("isolates posted breakfasts and prepaid extras by source, including a later reversal", async () => {
    const { service, tx } = setup();
    const postedAt = new Date("2026-11-12T17:01:00Z");
    const voidedAt = new Date("2026-11-13T17:01:00Z");
    const item = {
      postedAt,
      itemType: "SERVICE",
      nameSnapshot: "Bữa sáng đặt trước",
      sourceType: "BREAKFAST_ORDER",
      quantity: 2,
      descriptionSnapshot: "Phở x2",
      billingSourceSnapshot: {
        categoryName: "Ăn sáng",
        servingSlot: "07:30",
        serviceDate: "2026-11-13",
        deliveryMode: "ROOM_DELIVERY",
        includedPortions: 1,
      },
      totalSnapshot: D(80000),
    };
    tx.hotelServiceCategory.findMany.mockResolvedValue([
      { id: "catalog", name: "Ăn sáng", sortOrder: 1 },
    ]);
    tx.folio.findMany.mockResolvedValue([
      {
        id: "f1",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "101" },
        openedAt: postedAt,
        folioNumber: "F1",
        stay: { guestDisplayName: "Nguyễn Minh", kbttGuestDeclarations: [] },
        payments: [],
        bookingPaymentAllocations: [],
        hotelReceivables: [],
        items: [
          { ...item, voidedAt },
          { ...item, sourceType: "ROOM", billingSourceSnapshot: { breakfastEntitlement: true } },
          { ...item, sourceType: "MANUAL", totalSnapshot: D(12000) },
        ],
      },
    ]);
    const query = { from: "2026-11-13", to: "2026-11-14", serviceCategoryId: "system:breakfast" };
    const book = await service.getBook("user-a", "role-a", "hotel-a", query);
    expect(book.serviceCategories.map((c) => c.name)).toEqual(["Ăn sáng", "Ăn sáng (dịch vụ)"]);
    expect(book.entries[0].revenueLines).toMatchObject([
      {
        date: "2026-11-13",
        serviceCategoryRevenues: { "system:breakfast": 160000, catalog: 12000 },
        breakfastDetails: [
          { description: "Phở x2", servingSlot: "07:30", includedPortions: 1, amount: 80000 },
          { isPrepaid: true, description: "Bữa sáng đặt trước × 2", amount: 80000 },
        ],
        revenueTotal: 172000,
      },
      {
        date: "2026-11-14",
        serviceCategoryRevenues: { "system:breakfast": -80000 },
        breakfastDetails: [{ amount: -80000, occurredAt: voidedAt.toISOString() }],
        revenueTotal: -80000,
      },
    ]);
    expect(book.summary).toMatchObject({
      otherServiceRevenue: 0,
      serviceCategoryRevenues: { "system:breakfast": 80000, catalog: 12000 },
      revenueTotal: 92000,
      collectedTotal: 0,
    });
    const reversals = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-14",
      to: "2026-11-14",
      category: "OTHER",
    });
    expect(reversals.entries).toHaveLength(0);
  });

  it("keeps breakfast and other dates untouched when editing other service revenue", async () => {
    const { service, tx } = setup();
    const item = {
      itemType: "SERVICE",
      postedAt: new Date("2026-11-13T04:00:00Z"),
      quantity: 1,
      totalSnapshot: D(12000),
    };
    tx.folio.findFirst.mockResolvedValue({
      id: "folio-1",
      roomId: "room-1",
      invoices: [],
      items: [
        { ...item, id: "qr", sourceType: "BREAKFAST_ORDER" },
        {
          ...item,
          id: "extra",
          sourceType: "ROOM",
          billingSourceSnapshot: { breakfastEntitlement: true },
        },
        {
          ...item,
          id: "earlier",
          sourceType: "MANUAL",
          postedAt: new Date("2026-11-12T01:00:00Z"),
        },
        { ...item, id: "today", sourceType: "MANUAL" },
      ],
    });
    const folioItem = {
      update: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    };
    Object.assign(tx, { folioItem });
    Object.assign(tx.folio, { update: jest.fn() });
    await service.editInlineCell("user-owner", "role-owner", "hotel-a", {
      accountKey: "folio:folio-1",
      date: "2026-11-13",
      field: "OTHER_REVENUE",
      amount: 15000,
    });
    expect(folioItem.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "today" } }),
    );
    expect(folioItem.updateMany).not.toHaveBeenCalled();
  });

  it("aggregates active HotelServiceCategory revenue dynamically and routes inactive/unmatched services to otherServiceRevenue", async () => {
    const { service, tx } = setup();
    const date = new Date("2026-11-13T01:00:00Z");

    tx.hotelServiceCategory.findMany.mockResolvedValue([
      { id: "cat-roomsvc", name: "Dịch vụ phòng", sortOrder: 10 },
      { id: "cat-laundry", name: "Giặt ủi", sortOrder: 40 },
      { id: "cat-drinks", name: "Đồ uống", sortOrder: 80 },
      { id: "cat-concierge", name: "Concierge", sortOrder: 100 },
    ]);

    tx.folio.findMany.mockResolvedValue([
      {
        id: "folio-svc-1",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "101" },
        openedAt: date,
        folioNumber: "F-SVC-1",
        voidedAt: null,
        stay: {
          guestDisplayName: "Nguyễn Minh",
          kbttGuestDeclarations: [],
          reservation: { sourceCategory: "DIRECT", groupCode: null, group: null },
        },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Tiền phòng",
            metadataSnapshotJson: null,
            billingSourceSnapshot: {},
            serviceItem: null,
            guestRequest: null,
            postedAt: date,
            totalSnapshot: D(1000000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
          {
            itemType: "SERVICE",
            nameSnapshot: "Cocktail Mojito",
            metadataSnapshotJson: null,
            billingSourceSnapshot: {},
            serviceItem: {
              categoryId: "cat-drinks",
              category: { id: "cat-drinks", name: "Đồ uống", status: "ACTIVE" },
            },
            guestRequest: null,
            postedAt: date,
            totalSnapshot: D(120000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
          {
            itemType: "SERVICE",
            nameSnapshot: "Thuê xe sân bay",
            metadataSnapshotJson: null,
            billingSourceSnapshot: { categoryName: "Concierge" },
            serviceItem: null,
            guestRequest: {
              serviceItem: {
                categoryId: "cat-concierge",
                category: { id: "cat-concierge", name: "Concierge", status: "ACTIVE" },
              },
            },
            postedAt: date,
            totalSnapshot: D(350000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
          {
            itemType: "SERVICE",
            nameSnapshot: "Spa cũ (đã tắt)",
            metadataSnapshotJson: null,
            billingSourceSnapshot: { categoryName: "Concierge" },
            serviceItem: {
              categoryId: "cat-spa-inactive",
              category: { id: "cat-spa-inactive", name: "Spa", status: "INACTIVE" },
            },
            guestRequest: null,
            postedAt: date,
            totalSnapshot: D(200000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [],
        bookingPaymentAllocations: [],
        hotelReceivables: [],
      },
    ]);

    const fullBook = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
    });
    expect(fullBook.serviceCategories.map((c) => c.id)).toEqual([
      "system:breakfast",
      "cat-roomsvc",
      "cat-laundry",
      "cat-drinks",
      "cat-concierge",
    ]);
    expect(fullBook.summary).toMatchObject({
      roomRevenue: 1000000,
      channelRevenue: 0,
      serviceCategoryRevenues: {
        "cat-drinks": 120000,
        "cat-concierge": 350000,
      },
      otherServiceRevenue: 200000,
      revenueTotal: 1670000,
    });
    const entry = fullBook.entries[0];
    expect(entry.serviceCategoryRevenues).toEqual({
      "cat-drinks": 120000,
      "cat-concierge": 350000,
    });
    expect(entry.otherServiceRevenue).toBe(200000);
    expect(entry.revenueLines[0].serviceCategoryRevenues).toEqual({
      "cat-drinks": 120000,
      "cat-concierge": 350000,
    });

    const filteredByDrinks = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
      serviceCategoryId: "cat-drinks",
    });
    expect(filteredByDrinks.entries).toHaveLength(1);

    const filteredByLaundry = await service.getBook("user-a", "role-a", "hotel-a", {
      from: "2026-11-13",
      to: "2026-11-13",
      serviceCategoryId: "cat-laundry",
    });
    expect(filteredByLaundry.entries).toHaveLength(0);
  });

  it("bulk-defers all open debts in one transaction using server-calculated balances", async () => {
    const { service, tx, entry } = setup();
    const secondEntry = {
      ...entryFixture(),
      id: "entry-2",
      amount: D(250),
      date: new Date("2026-11-14T00:00:00Z"),
      description: "Phụ thu",
    };
    const carryovers: Array<Record<string, unknown>> = [];
    tx.hotelRevenueEntry.findMany.mockResolvedValue([entry, secondEntry]);
    (tx.hotelRevenueDebtCarryover as Record<string, unknown>).findUnique = jest
      .fn()
      .mockResolvedValue(null);
    (tx.hotelRevenueDebtCarryover as Record<string, unknown>).upsert = jest
      .fn()
      .mockImplementation(async ({ create }: { create: Record<string, unknown> }) => {
        carryovers.push(create);
        return create;
      });

    const result = await service.bulkDeferDebt("user-a", "role-a", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(result).toEqual({
      sourceMonth: "2026-11",
      targetMonth: "2026-12",
      count: 2,
      totalAmount: 350,
    });
    expect(carryovers).toHaveLength(2);
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "HOTEL_REVENUE_DEBT_BULK_DEFERRED",
        }),
      }),
    );
  });

  it("bulk-settles manual debts atomically with idempotency replay protection", async () => {
    const { service, tx, entry } = setup();
    tx.hotelRevenueEntry.findMany.mockResolvedValue([entry]);

    const first = await service.bulkSettleDebt("user-a", "role-a", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
      method: "BANK_TRANSFER",
      idempotencyKey: "bulk-settle-1",
    });
    expect(first).toEqual({
      settledCount: 1,
      totalAmount: 100,
      skipped: [],
    });
    expect(tx.hotelRevenueCollection.create).toHaveBeenCalledTimes(1);

    // Replaying with the same idempotencyKey must not collect twice
    const replay = await service.bulkSettleDebt("user-a", "role-a", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
      method: "BANK_TRANSFER",
      idempotencyKey: "bulk-settle-1",
    });
    expect(replay.settledCount).toBe(0);
    expect(tx.hotelRevenueCollection.create).toHaveBeenCalledTimes(1);
  });

  it("allows TENANT_OWNER and hotel.billing.manage actors to manage revenue book, while restricting Excel import and unauthorized actors", async () => {
    const { service, access } = setup();

    access.loadActorContext.mockResolvedValue({
      isSuperAdmin: false,
      isTenantOwner: true,
      permissions: new Set(["hotel.billing.manage"]),
    });
    const ownerBook = await service.getBook("user-owner", "role-owner", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(ownerBook.canManage).toBe(true);
    expect(ownerBook.canOwnerEdit).toBe(true);
    expect(ownerBook.canImportExcel).toBe(true);

    access.loadActorContext.mockResolvedValue({
      isSuperAdmin: false,
      isTenantOwner: false,
      permissions: new Set(["hotel.billing.manage"]),
    });
    const frontdeskBook = await service.getBook("user-fd", "role-fd", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(frontdeskBook.canManage).toBe(true);
    expect(frontdeskBook.canOwnerEdit).toBe(false);
    expect(frontdeskBook.canImportExcel).toBe(false);

    // Receptionist (hotel.billing.manage without tenant owner) cannot edit Excel cells or create/update/void entries
    await expect(
      service.editInlineCell("user-fd", "role-fd", "hotel-a", {
        accountKey: "folio:folio-1",
        field: "ROOM_REVENUE",
        amount: 470000,
      }),
    ).rejects.toThrow("Chỉ chủ khách sạn mới được chỉnh sửa trực tiếp sổ doanh thu.");

    await expect(
      service.create("user-fd", "role-fd", "hotel-a", {
        date: "2026-11-10",
        description: "Test",
        category: "OTHER",
        amount: 100,
        idempotencyKey: "k-fd-1",
      }),
    ).rejects.toThrow("Chỉ chủ khách sạn mới được chỉnh sửa trực tiếp sổ doanh thu.");

    await expect(
      service.update("user-fd", "role-fd", "hotel-a", "entry-1", {
        date: "2026-11-10",
        description: "Edit",
        category: "OTHER",
        amount: 100,
        version: 1,
      }),
    ).rejects.toThrow("Chỉ chủ khách sạn mới được chỉnh sửa trực tiếp sổ doanh thu.");

    await expect(
      service.void("user-fd", "role-fd", "hotel-a", "entry-1", {
        reason: "Mistake",
        version: 1,
      }),
    ).rejects.toThrow("Chỉ chủ khách sạn mới được chỉnh sửa trực tiếp sổ doanh thu.");

    // Receptionist CAN still edit notes
    await expect(
      service.updateNote("user-fd", "role-fd", "hotel-a", {
        accountKey: "entry-1",
        notes: "Ghi chú lễ tân",
      }),
    ).resolves.toMatchObject({ accountKey: "entry-1", notes: "Ghi chú lễ tân" });

    access.loadActorContext.mockResolvedValue({
      isSuperAdmin: false,
      isTenantOwner: false,
      permissions: new Set(["hotel.billing.view"]),
    });
    const viewerBook = await service.getBook("user-viewer", "role-viewer", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(viewerBook.canManage).toBe(false);
    expect(viewerBook.canOwnerEdit).toBe(false);
    expect(viewerBook.canImportExcel).toBe(false);

    await expect(
      service.create("user-viewer", "role-viewer", "hotel-a", {
        date: "2026-11-10",
        description: "Test",
        category: "OTHER",
        amount: 100,
        idempotencyKey: "k-1",
      }),
    ).rejects.toThrow("Chỉ chủ khách sạn mới được chỉnh sửa trực tiếp sổ doanh thu.");

    await expect(
      service.update("user-viewer", "role-viewer", "hotel-a", "entry-1", {
        date: "2026-11-10",
        description: "Edit",
        category: "OTHER",
        amount: 100,
        version: 1,
      }),
    ).rejects.toThrow("Chỉ chủ khách sạn mới được chỉnh sửa trực tiếp sổ doanh thu.");

    await expect(
      service.updateNote("user-viewer", "role-viewer", "hotel-a", {
        accountKey: "entry-1",
        notes: "Note",
      }),
    ).rejects.toThrow("Không có quyền quản lý sổ doanh thu.");

    await expect(
      service.deferDebt("user-viewer", "role-viewer", "hotel-a", {
        accountKey: "entry-1",
        sourceMonth: "2026-11",
        targetMonth: "2026-12",
        amount: 100,
      }),
    ).rejects.toThrow("Không có quyền quản lý sổ doanh thu.");

    await expect(
      service.bulkSettleDebt("user-viewer", "role-viewer", "hotel-a", {
        from: "2026-11-01",
        to: "2026-11-30",
        method: "CASH",
        idempotencyKey: "k-2",
      }),
    ).rejects.toThrow("Không có quyền quản lý sổ doanh thu.");
  });

  it("allows TENANT_OWNER to edit folio room revenue and cash payment inline like Excel", async () => {
    const { service, tx } = setup();
    const folioItemUpdate = jest.fn().mockResolvedValue({});
    const folioItemFindMany = jest.fn().mockResolvedValue([
      {
        subtotalSnapshot: D(470000),
        taxAmountSnapshot: D(0),
        discountAmountSnapshot: D(0),
        totalSnapshot: D(470000),
      },
    ]);
    const folioUpdate = jest.fn().mockResolvedValue({});
    const guestStayUpdate = jest.fn().mockResolvedValue({});
    const invoiceUpdate = jest.fn().mockResolvedValue({});
    const paymentUpdate = jest.fn().mockResolvedValue({});
    const paymentFindMany = jest
      .fn()
      .mockResolvedValue([{ paidAmount: D(470000), refundedAmount: D(0) }]);
    const paymentTxUpdate = jest.fn().mockResolvedValue({});

    Object.assign(tx, {
      folio: {
        ...tx.folio,
        findFirst: jest.fn().mockResolvedValue({
          id: "folio-1",
          hotelId: "hotel-a",
          stayId: "stay-1",
          roomId: "room-1",
          currency: "VND",
          openedAt: new Date("2026-12-15T18:58:43.000Z"),
          closedAt: new Date("2026-12-16T09:49:47.000Z"),
          room: { roomNumber: "P.305" },
          items: [
            {
              id: "item-1",
              itemType: "ROOM_CHARGE",
              serviceItemId: null,
              quantity: 2,
              totalSnapshot: D(720000),
              billingSourceSnapshot: { nightlyRate: "360000" },
            },
          ],
          invoices: [
            {
              id: "inv-1",
              totalAmount: D(470000),
              paidAmount: D(720000),
              paidAt: new Date("2026-12-16T09:49:47.000Z"),
              invoiceSnapshotJson: { totals: { totalAmount: "720000" } },
            },
          ],
          payments: [
            {
              id: "pay-1",
              status: "SUCCEEDED",
              method: "CASH",
              amount: D(720000),
              paidAmount: D(720000),
              transactions: [{ id: "ptx-1", rawPayloadJson: { amount: "720000", method: "CASH" } }],
            },
          ],
        }),
        update: folioUpdate,
      },
      folioItem: {
        update: folioItemUpdate,
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn(),
        findMany: folioItemFindMany,
      },
      guestStay: { update: guestStayUpdate },
      invoice: { update: invoiceUpdate },
      payment: {
        update: paymentUpdate,
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn(),
        findMany: paymentFindMany,
      },
      paymentTransaction: { update: paymentTxUpdate, create: jest.fn() },
    });

    const revResult = await service.editInlineCell("user-owner", "role-owner", "hotel-a", {
      accountKey: "folio:folio-1",
      field: "ROOM_REVENUE",
      amount: 470000,
    });
    expect(revResult).toEqual({
      accountKey: "folio:folio-1",
      field: "ROOM_REVENUE",
      amount: 470000,
    });
    expect(folioItemUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "item-1" },
        data: expect.objectContaining({
          quantity: 2,
          unitPriceSnapshot: D(235000),
          subtotalSnapshot: D(470000),
          totalSnapshot: D(470000),
        }),
      }),
    );
    expect(guestStayUpdate).toHaveBeenCalledWith({
      where: { id: "stay-1" },
      data: { nightlyRateSnapshot: D(235000) },
    });
    expect(folioUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "folio-1" },
        data: expect.objectContaining({ totalAmount: D(470000) }),
      }),
    );

    const payResult = await service.editInlineCell("user-owner", "role-owner", "hotel-a", {
      accountKey: "folio:folio-1",
      field: "PAYMENT_CASH",
      amount: 470000,
      paymentId: "pay-1",
    });
    expect(payResult).toEqual({
      accountKey: "folio:folio-1",
      field: "PAYMENT_CASH",
      amount: 470000,
    });
    expect(paymentUpdate).toHaveBeenCalledWith({
      where: { id: "pay-1" },
      data: { amount: D(470000), paidAmount: D(470000) },
    });
    expect(paymentTxUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "ptx-1" },
        data: expect.objectContaining({ amount: D(470000) }),
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "HOTEL_REVENUE_BOOK_CELL_EDITED" }),
      }),
    );
  });

  it("allows TENANT_OWNER to toggle frontdesk Excel-edit permission while forbidding frontdesk from toggling it", async () => {
    const { service, tx, prisma, access } = setup();
    let brandSettings: Record<string, unknown> = { revenueTargets: { "2026-12": 50000000 } };

    const hotelMock = {
      findUnique: jest.fn().mockImplementation(async () => ({
        id: "hotel-a",
        tenantId: "tenant-a",
        brandSettings,
      })),
      update: jest
        .fn()
        .mockImplementation(
          async ({ data }: { data: { brandSettings: Record<string, unknown> } }) => {
            brandSettings = data.brandSettings;
            return { id: "hotel-a", brandSettings };
          },
        ),
    };
    Object.assign(tx, { hotel: hotelMock });
    Object.assign(prisma, { hotel: hotelMock });

    // Frontdesk cannot toggle
    access.loadActorContext.mockResolvedValue({
      isSuperAdmin: false,
      isTenantOwner: false,
      permissions: new Set(["hotel.billing.manage"]),
    });
    await expect(
      service.toggleFrontdeskEditPermission("user-fd", "role-fd", "hotel-a", {
        allowFrontdeskEdit: true,
      }),
    ).rejects.toThrow("Chỉ chủ khách sạn mới được thay đổi quyền sửa sổ doanh thu của lễ tân.");

    // Owner enables frontdesk edit
    access.loadActorContext.mockResolvedValue({
      isSuperAdmin: false,
      isTenantOwner: true,
      permissions: new Set(["hotel.billing.manage"]),
    });
    const toggled = await service.toggleFrontdeskEditPermission(
      "user-owner",
      "role-owner",
      "hotel-a",
      { allowFrontdeskEdit: true },
    );
    expect(toggled).toEqual({ allowFrontdeskEdit: true });
    expect(brandSettings).toEqual({
      revenueTargets: { "2026-12": 50000000 },
      allowFrontdeskRevenueBookEdit: true,
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "HOTEL_REVENUE_BOOK_FRONTDESK_EDIT_TOGGLED" }),
      }),
    );

    // Frontdesk now has canOwnerEdit = true (but still cannot toggle or import Excel)
    access.loadActorContext.mockResolvedValue({
      isSuperAdmin: false,
      isTenantOwner: false,
      permissions: new Set(["hotel.billing.manage"]),
    });
    const fdBookWhenOn = await service.getBook("user-fd", "role-fd", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(fdBookWhenOn.canManage).toBe(true);
    expect(fdBookWhenOn.canOwnerEdit).toBe(true);
    expect(fdBookWhenOn.canToggleFrontdeskEdit).toBe(false);
    expect(fdBookWhenOn.allowFrontdeskEdit).toBe(true);
    expect(fdBookWhenOn.canImportExcel).toBe(false);

    // Frontdesk can now edit a MANUAL entry inline when toggle is ON
    await expect(
      service.editInlineCell("user-fd", "role-fd", "hotel-a", {
        accountKey: "entry-1",
        field: "ROOM_REVENUE",
        amount: 250000,
      }),
    ).resolves.toEqual({
      accountKey: "entry-1",
      field: "ROOM_REVENUE",
      amount: 250000,
    });
  });

  it("auto-fills settled VietSage payouts into the revenue book as locked BANK_TRANSFER receipts and blocks all edits", async () => {
    const { service, tx } = setup();
    const settledAt = new Date("2026-11-15T04:00:00Z");
    (tx as any).directBookingHold = {
      findMany: jest.fn().mockResolvedValue([
        {
          code: "VSB-261115-AA11",
          depositPercent: 30,
          depositAmount: 300_000,
          settledAt,
          settlementRef: "FT261115001",
          snapshot: { guestName: "Nguyễn Văn A" },
          rooms: [{ roomId: "room-1" }],
        },
      ]),
    };

    const book = await service.getBook("owner-1", "role-owner", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });

    const entry = book.entries.find((e) => e.id === "vietsage-settlement:VSB-261115-AA11");
    expect(entry).toBeDefined();
    expect(entry?.source).toBe("DEPOSIT");
    expect(entry?.revenueTotal).toBe(0);
    expect(entry?.closingBalance).toBe(0);
    expect(entry?.collections).toHaveLength(1);
    expect(entry?.collections[0].method).toBe("BANK_TRANSFER");
    expect(entry?.collections[0].amount).toBe(300_000);
    expect(entry?.collections[0].reference).toBe("FT261115001");
    expect(book.summary.bankTransferTotal).toBe(300_000);
    expect(book.summary.roomRevenue).toBe(0);

    await expect(
      service.editInlineCell("owner-1", "role-owner", "hotel-a", {
        accountKey: "vietsage-settlement:VSB-261115-AA11",
        field: "PAYMENT_BANK_TRANSFER",
        amount: 500_000,
      }),
    ).rejects.toThrow("không thể chỉnh sửa");

    await expect(
      service.updateNote("owner-1", "role-owner", "hotel-a", {
        accountKey: "vietsage-settlement:VSB-261115-AA11",
        notes: "Thử sửa ghi chú",
      }),
    ).rejects.toThrow("không thể chỉnh sửa");
  });

  it("syncs open HotelReceivable when ROOM_REVENUE is edited inline on a folio", async () => {
    const { service, tx } = setup();
    tx.folio.findFirst.mockResolvedValue({
      id: "folio-rec-1",
      stayId: "stay-rec-1",
      roomId: "room-1",
      currency: "VND",
      totalAmount: D(1600000),
      room: { roomNumber: "205" },
      invoices: [],
      payments: [],
      items: [
        {
          id: "room-item-1",
          itemType: "ROOM_CHARGE",
          sourceType: "STAY",
          quantity: 4,
          postedAt: new Date("2027-01-01T02:00:00Z"),
          subtotalSnapshot: D(1600000),
          taxAmountSnapshot: D(0),
          discountAmountSnapshot: D(0),
          totalSnapshot: D(1600000),
          billingSourceSnapshot: { nightlyRate: "400000", baseNightlyRate: "400000" },
        },
      ],
    });
    const folioItem = {
      update: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue([
        {
          subtotalSnapshot: D(1800000),
          taxAmountSnapshot: D(0),
          discountAmountSnapshot: D(0),
          totalSnapshot: D(1800000),
        },
      ]),
    };
    const hotelReceivable = {
      findMany: jest.fn().mockResolvedValue([
        {
          id: "rec-1",
          originalAmount: D(1600000),
          paidAmount: D(0),
          outstandingAmount: D(1600000),
          status: "OPEN",
        },
      ]),
      update: jest.fn(),
    };
    const payment = { findMany: jest.fn().mockResolvedValue([]) };
    const guestStay = { update: jest.fn() };
    Object.assign(tx, { folioItem, hotelReceivable, payment, guestStay });
    Object.assign(tx.folio, { update: jest.fn() });

    await service.editInlineCell("user-owner", "role-owner", "hotel-a", {
      accountKey: "folio:folio-rec-1",
      field: "ROOM_REVENUE",
      amount: 1800000,
    });

    expect(hotelReceivable.update).toHaveBeenCalledWith({
      where: { id: "rec-1" },
      data: {
        originalAmount: D(1800000),
        outstandingAmount: D(1800000),
        status: "OPEN",
      },
    });
  });

  it("settles open HotelReceivable when folio payment edit covers remaining folio total", async () => {
    const { service, tx } = setup();
    tx.folio.findFirst.mockResolvedValue({
      id: "folio-rec-2",
      stayId: "stay-rec-2",
      roomId: "room-1",
      currency: "VND",
      totalAmount: D(1800000),
      room: { roomNumber: "205" },
      invoices: [],
      items: [],
      payments: [],
    });
    const hotelReceivable = {
      findMany: jest.fn().mockResolvedValue([
        {
          id: "rec-2",
          originalAmount: D(1800000),
          paidAmount: D(0),
          outstandingAmount: D(1800000),
          status: "OPEN",
        },
      ]),
      update: jest.fn(),
    };
    const payment = {
      create: jest.fn().mockResolvedValue({ id: "pay-new-1" }),
      findMany: jest.fn().mockResolvedValue([{ paidAmount: D(1800000), refundedAmount: D(0) }]),
    };
    const paymentTransaction = { create: jest.fn() };
    Object.assign(tx, { hotelReceivable, payment, paymentTransaction });

    await service.editInlineCell("user-owner", "role-owner", "hotel-a", {
      accountKey: "folio:folio-rec-2",
      field: "PAYMENT_CASH",
      amount: 1800000,
    });

    expect(hotelReceivable.update).toHaveBeenCalledWith({
      where: { id: "rec-2" },
      data: {
        originalAmount: D(0),
        outstandingAmount: D(0),
        status: "SETTLED",
      },
    });
  });

  it("reconciles pre-existing HotelReceivable mismatch on OTHER_REVENUE edit while preserving paidAmount and allocated deposits", async () => {
    const { service, tx } = setup();
    tx.folio.findFirst.mockResolvedValue({
      id: "folio-rec-3",
      stayId: "stay-rec-3",
      roomId: "room-1",
      currency: "VND",
      totalAmount: D(5000000),
      room: { roomNumber: "301" },
      invoices: [],
      payments: [],
      items: [
        {
          id: "room-item-3",
          itemType: "ROOM_CHARGE",
          sourceType: "STAY",
          quantity: 5,
          postedAt: new Date("2026-12-14T03:00:00Z"),
          subtotalSnapshot: D(4900000),
          taxAmountSnapshot: D(0),
          discountAmountSnapshot: D(0),
          totalSnapshot: D(4900000),
          billingSourceSnapshot: {},
        },
        {
          id: "other-item-3",
          itemType: "MANUAL_CHARGE",
          sourceType: "MANUAL",
          quantity: 1,
          postedAt: new Date("2026-12-14T03:00:00Z"),
          subtotalSnapshot: D(100000),
          taxAmountSnapshot: D(0),
          discountAmountSnapshot: D(0),
          totalSnapshot: D(100000),
          billingSourceSnapshot: {},
        },
      ],
    });
    const folioItem = {
      update: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue([
        {
          subtotalSnapshot: D(4900000),
          taxAmountSnapshot: D(0),
          discountAmountSnapshot: D(0),
          totalSnapshot: D(4900000),
        },
        {
          subtotalSnapshot: D(200000),
          taxAmountSnapshot: D(0),
          discountAmountSnapshot: D(0),
          totalSnapshot: D(200000),
        },
      ]),
    };
    const hotelReceivable = {
      findMany: jest.fn().mockResolvedValue([
        {
          id: "rec-3",
          originalAmount: D(4900000),
          paidAmount: D(300000),
          outstandingAmount: D(4600000),
          status: "PARTIALLY_COLLECTED",
        },
      ]),
      update: jest.fn(),
    };
    const payment = { findMany: jest.fn().mockResolvedValue([]) };
    const bookingPaymentAllocation = {
      findMany: jest.fn().mockResolvedValue([{ allocatedAmount: D(100000) }]),
    };
    Object.assign(tx, { folioItem, hotelReceivable, payment, bookingPaymentAllocation });
    Object.assign(tx.folio, { update: jest.fn() });

    await service.editInlineCell("user-owner", "role-owner", "hotel-a", {
      accountKey: "folio:folio-rec-3",
      date: "2026-12-14",
      field: "OTHER_REVENUE",
      amount: 200000,
    });

    expect(hotelReceivable.update).toHaveBeenCalledWith({
      where: { id: "rec-3" },
      data: {
        originalAmount: D(5000000),
        outstandingAmount: D(4700000),
        status: "PARTIALLY_COLLECTED",
      },
    });
  });

  it("reopens settled HotelReceivable when PAYMENT_BANK_TRANSFER is cleared to 0 and ignores booking_deposit payments", async () => {
    const { service, tx } = setup();
    tx.folio.findFirst.mockResolvedValue({
      id: "folio-rec-4",
      stayId: "stay-rec-4",
      roomId: "room-1",
      currency: "VND",
      totalAmount: D(5000000),
      room: { roomNumber: "301" },
      invoices: [],
      items: [],
      payments: [
        {
          id: "pay-bank-1",
          status: "SUCCEEDED",
          method: "BANK_TRANSFER",
          paidAmount: D(5000000),
          refundedAmount: D(0),
          metadataJson: null,
          transactions: [],
        },
      ],
    });
    const hotelReceivable = {
      findMany: jest.fn().mockResolvedValue([
        {
          id: "rec-4",
          originalAmount: D(0),
          paidAmount: D(0),
          outstandingAmount: D(0),
          status: "SETTLED",
        },
      ]),
      update: jest.fn(),
    };
    const payment = {
      updateMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue([
        {
          paidAmount: D(500000),
          refundedAmount: D(0),
          metadataJson: { source: "booking_deposit" },
        },
      ]),
    };
    const bookingPaymentAllocation = { findMany: jest.fn().mockResolvedValue([]) };
    Object.assign(tx, { hotelReceivable, payment, bookingPaymentAllocation });

    await service.editInlineCell("user-owner", "role-owner", "hotel-a", {
      accountKey: "folio:folio-rec-4",
      field: "PAYMENT_BANK_TRANSFER",
      amount: 0,
    });

    expect(hotelReceivable.update).toHaveBeenCalledWith({
      where: { id: "rec-4" },
      data: {
        originalAmount: D(5000000),
        outstandingAmount: D(5000000),
        status: "OPEN",
      },
    });
  });

  it("picks the active non-written-off receivableId in getBook so settlement matches carryForwardBalance", async () => {
    const { service, tx } = setup();
    const openedAt = new Date("2026-12-14T03:00:00Z");
    tx.folio.findMany.mockResolvedValue([
      {
        id: "folio-0189",
        currency: "VND",
        roomId: "room-1",
        room: { roomNumber: "301" },
        openedAt,
        closedAt: openedAt,
        folioNumber: "VSH_FOLIO_0189",
        voidedAt: null,
        stay: {
          guestDisplayName: "HUANG BEILIN",
          kbttGuestDeclarations: [],
          reservation: { sourceCategory: "DIRECT", groupCode: null, group: null },
        },
        items: [
          {
            itemType: "ROOM_CHARGE",
            nameSnapshot: "Room charge - 301",
            metadataSnapshotJson: null,
            billingSourceSnapshot: {},
            serviceItem: null,
            guestRequest: null,
            postedAt: openedAt,
            totalSnapshot: D(4900000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
          {
            itemType: "MANUAL_CHARGE",
            nameSnapshot: "Phụ thu thủ công",
            metadataSnapshotJson: null,
            billingSourceSnapshot: {},
            serviceItem: null,
            guestRequest: null,
            postedAt: openedAt,
            totalSnapshot: D(100000),
            discountAmountSnapshot: D(0),
            voidedAt: null,
          },
        ],
        payments: [],
        bookingPaymentAllocations: [],
        hotelReceivables: [
          {
            id: "rec-written-off",
            outstandingAmount: D(100000),
            status: "WRITTEN_OFF",
            notes: "Old written off",
            collections: [],
          },
          {
            id: "rec-open-0189",
            outstandingAmount: D(5000000),
            status: "OPEN",
            notes: "Khách chưa trả tiền khi trả phòng",
            collections: [],
          },
        ],
      },
    ]);

    const book = await service.getBook("user-owner", "role-owner", "hotel-a", {
      from: "2026-12-01",
      to: "2026-12-31",
    });

    const entry = book.entries.find((e) => e.id === "folio:folio-0189");
    expect(entry).toBeDefined();
    expect(entry?.carryForwardBalance).toBe(5000000);
    expect(entry?.receivableId).toBe("rec-open-0189");
    expect(entry?.receivableStatus).toBe("OPEN");
  });
});
