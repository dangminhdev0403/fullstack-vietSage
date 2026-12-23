import { Prisma } from "@prisma/client";
import type { PrismaService } from "../../../prisma/prisma.service";
import type { HotelAccessService } from "../application/hotel-access.service";
import { HotelRevenueBookService } from "../application/hotel-revenue-book.service";

const D = (amount: string | number) => new Prisma.Decimal(amount);

interface CarryoverRow {
  id: string;
  hotelId: string;
  accountKey: string;
  sourceMonth: string;
  targetMonth: string;
  roomId: string | null;
  amount: Prisma.Decimal;
  notes: string | null;
  createdByUserId: string | null;
}

describe("Case #2 Regression: Total-row debt defer & cancel-defer read-back", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-28T05:00:00Z"));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("defers debts from Total row, checks read-back consistency, and cancels cleanly", async () => {
    const manualEntry1 = {
      id: "entry-nov-1",
      hotelId: "hotel-a",
      roomId: "room-101",
      roomNumberSnapshot: "P.101",
      date: new Date("2026-11-10T00:00:00Z"),
      description: "Phụ thu dịch vụ phòng P.101",
      category: "OTHER",
      amount: D(150_000),
      documentNumber: null,
      notes: null as string | null,
      version: 1,
      voidedAt: null as Date | null,
      collections: [],
    };
    const manualEntry2 = {
      id: "entry-nov-2",
      hotelId: "hotel-a",
      roomId: "room-205",
      roomNumberSnapshot: "P.205",
      date: new Date("2026-11-15T00:00:00Z"),
      description: "Giặt ủi phòng P.205",
      category: "LAUNDRY",
      amount: D(200_000),
      documentNumber: null,
      notes: null as string | null,
      version: 1,
      voidedAt: null as Date | null,
      collections: [],
    };

    const carryoverStore: CarryoverRow[] = [];
    const notesStore: Array<{
      hotelId: string;
      accountKey: string;
      roomId: string | null;
      notes: string;
    }> = [];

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

    type NoteKey = { hotelId: string; accountKey: string };
    type CarryKey = { hotelId: string; accountKey: string; sourceMonth: string };

    const tx = {
      folio: { findMany: jest.fn().mockResolvedValue([]) },
      bookingPayment: { findMany: jest.fn().mockResolvedValue([]) },
      room: { findMany: jest.fn().mockResolvedValue([]) },
      hotelServiceCategory: { findMany: jest.fn().mockResolvedValue([]) },
      hotelRevenueEntry: {
        findMany: jest.fn().mockResolvedValue([manualEntry1, manualEntry2]),
      },
      hotelRevenueNote: {
        findUnique: jest
          .fn()
          .mockImplementation(async (arg: { where: { hotelId_accountKey: NoteKey } }) => {
            const key = arg.where.hotelId_accountKey;
            return (
              notesStore.find(
                (n) => n.hotelId === key.hotelId && n.accountKey === key.accountKey,
              ) ?? null
            );
          }),
        findMany: jest.fn().mockImplementation(async () => [...notesStore]),
        upsert: jest
          .fn()
          .mockImplementation(
            async (arg: {
              where: { hotelId_accountKey: NoteKey };
              create: { hotelId: string; accountKey: string; roomId: string | null; notes: string };
              update: { notes: string };
            }) => {
              const key = arg.where.hotelId_accountKey;
              const idx = notesStore.findIndex(
                (n) => n.hotelId === key.hotelId && n.accountKey === key.accountKey,
              );
              if (idx >= 0) {
                notesStore[idx] = { ...notesStore[idx], notes: arg.update.notes };
                return notesStore[idx];
              }
              const next = {
                hotelId: arg.create.hotelId,
                accountKey: arg.create.accountKey,
                roomId: arg.create.roomId,
                notes: arg.create.notes,
              };
              notesStore.push(next);
              return next;
            },
          ),
      },
      hotelRevenueDebtCarryover: {
        findMany: jest.fn().mockImplementation(async (arg: { where?: Record<string, any> }) =>
          carryoverStore.filter((row) => {
            if (arg.where?.hotelId && row.hotelId !== arg.where.hotelId) return false;
            if (arg.where?.sourceMonth && row.sourceMonth !== arg.where.sourceMonth) return false;
            if (arg.where?.targetMonth && row.targetMonth !== arg.where.targetMonth) return false;
            return true;
          }),
        ),
        findUnique: jest
          .fn()
          .mockImplementation(
            async (arg: { where: { hotelId_accountKey_sourceMonth: CarryKey } }) => {
              const key = arg.where.hotelId_accountKey_sourceMonth;
              return (
                carryoverStore.find(
                  (r) =>
                    r.hotelId === key.hotelId &&
                    r.accountKey === key.accountKey &&
                    r.sourceMonth === key.sourceMonth,
                ) ?? null
              );
            },
          ),
        upsert: jest
          .fn()
          .mockImplementation(
            async (arg: {
              where: { hotelId_accountKey_sourceMonth: CarryKey };
              create: Omit<CarryoverRow, "id">;
              update: Partial<CarryoverRow>;
            }) => {
              const key = arg.where.hotelId_accountKey_sourceMonth;
              const idx = carryoverStore.findIndex(
                (r) =>
                  r.hotelId === key.hotelId &&
                  r.accountKey === key.accountKey &&
                  r.sourceMonth === key.sourceMonth,
              );
              if (idx >= 0) {
                carryoverStore[idx] = {
                  ...carryoverStore[idx],
                  ...arg.update,
                  amount: D(String(arg.update.amount ?? carryoverStore[idx].amount)),
                };
                return carryoverStore[idx];
              }
              const created: CarryoverRow = {
                id: `carry-${carryoverStore.length + 1}`,
                ...arg.create,
                amount: D(String(arg.create.amount)),
              };
              carryoverStore.push(created);
              return created;
            },
          ),
        delete: jest.fn().mockImplementation(async (arg: { where: { id: string } }) => {
          const idx = carryoverStore.findIndex((r) => r.id === arg.where.id);
          const [removed] = idx >= 0 ? carryoverStore.splice(idx, 1) : [null];
          return removed;
        }),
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

    // 1. Baseline read-back before Total-row defer
    const beforeBook = await service.getBook("user-owner", "role-owner", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    const beforeChildSum = beforeBook.entries.reduce((sum, e) => sum + e.closingBalance, 0);
    expect(beforeChildSum).toBe(350_000);
    expect(beforeBook.summary.closingBalance).toBe(350_000);

    // 2. Defer all open debts from Total row (bulkDeferDebt)
    const deferred = await service.bulkDeferDebt("user-owner", "role-owner", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(deferred).toEqual({
      sourceMonth: "2026-11",
      targetMonth: "2026-12",
      count: 2,
      totalAmount: 350_000,
    });
    expect(carryoverStore).toHaveLength(2);

    // 3. Read back November book and assert Total matches child rows
    const afterDeferBook = await service.getBook("user-owner", "role-owner", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    const afterDeferCarryForwardSum = afterDeferBook.entries.reduce(
      (sum, e) => sum + e.carryForwardBalance,
      0,
    );
    const afterDeferOutSum = afterDeferBook.entries.reduce(
      (sum, e) => sum + (e.deferredOutAmount ?? 0),
      0,
    );
    const afterDeferClosingSum = afterDeferBook.entries.reduce(
      (sum, e) => sum + e.closingBalance,
      0,
    );
    expect(afterDeferCarryForwardSum).toBe(0);
    expect(afterDeferClosingSum).toBe(0);
    expect(afterDeferBook.summary.closingBalance).toBe(0);
    expect(afterDeferBook.summary.carryForwardBalance).toBe(0);
    expect(afterDeferOutSum).toBe(350_000);
    expect(afterDeferBook.summary.deferredOutTotal).toBe(350_000);

    // 4. Cancel defer for both entries and read back to confirm exact restoration
    for (const accountKey of ["entry-nov-1", "entry-nov-2"]) {
      const cancelRes = await service.cancelDeferDebt("user-owner", "role-owner", "hotel-a", {
        accountKey,
        sourceMonth: "2026-11",
      });
      expect(cancelRes).toEqual({
        accountKey,
        sourceMonth: "2026-11",
        cancelled: true,
      });
    }
    expect(carryoverStore).toHaveLength(0);

    const afterCancelBook = await service.getBook("user-owner", "role-owner", "hotel-a", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    const restoredCarryForwardSum = afterCancelBook.entries.reduce(
      (sum, e) => sum + e.carryForwardBalance,
      0,
    );
    const restoredChildClosingSum = afterCancelBook.entries.reduce(
      (sum, e) => sum + e.closingBalance,
      0,
    );
    expect(restoredCarryForwardSum).toBe(350_000);
    expect(restoredChildClosingSum).toBe(350_000);
    expect(afterCancelBook.summary.closingBalance).toBe(350_000);
    expect(afterCancelBook.summary.deferredOutTotal).toBe(0);
  });
});
