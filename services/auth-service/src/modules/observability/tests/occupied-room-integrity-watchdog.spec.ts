import { GuestStayStatus, HotelStatus, Prisma, RoomStatus } from "@prisma/client";
import type { PrismaService } from "../../../prisma/prisma.service";
import { OccupiedRoomIntegrityWatchdogService } from "../application/occupied-room-integrity-watchdog.service";
import type { OpsTelemetryService } from "../application/ops-telemetry.service";

function createMockLogger() {
  return {
    debug: jest.fn(),
    log: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
}

function createTransactionalWatchdogPrisma(options: {
  lockAcquired?: boolean;
  hotels: unknown[];
  roomFindMany: jest.Mock;
}) {
  const executedSql: string[] = [];
  const tx = {
    $executeRaw: jest.fn().mockImplementation(async (query: Prisma.Sql) => {
      executedSql.push(query.strings.join(" "));
      return 0;
    }),
    $queryRaw: jest.fn().mockImplementation(async (query: Prisma.Sql) => {
      const sql = query.strings.join(" ");
      executedSql.push(sql);
      if (sql.includes("pg_try_advisory_xact_lock")) {
        return [{ acquired: options.lockAcquired ?? true }];
      }
      if (sql.includes("set_config('statement_timeout'")) {
        const value = query.values[0];
        return [{ set_config: typeof value === "string" ? value : "3000" }];
      }
      return [];
    }),
    hotel: {
      findMany: jest.fn().mockResolvedValue(options.hotels),
    },
    room: {
      findMany: options.roomFindMany,
    },
  };

  const prisma = {
    tx,
    executedSql,
    $transaction: jest
      .fn()
      .mockImplementation(async (run: (client: typeof tx) => Promise<unknown>) => run(tx)),
  };
  return prisma;
}

describe("Case #5 Regression: Pilot Watchdog for OCCUPIED missing active stay", () => {
  const fixedNow = new Date("2026-12-11T15:00:00.000Z");

  it("detects orphans, excludes transitions, and enforces DB read-only & timeout", async () => {
    const roomFindMany = jest
      .fn()
      .mockResolvedValueOnce([
        {
          id: "room-a-101",
          updatedAt: new Date("2026-12-11T10:00:00.000Z"),
          guestStays: [{ id: "stay-a-1", status: GuestStayStatus.ACTIVE, checkedOutAt: null }],
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "room-b-201",
          updatedAt: new Date("2026-12-11T14:50:00.000Z"),
          guestStays: [],
        },
        {
          id: "room-b-202",
          updatedAt: new Date("2026-12-11T14:59:30.000Z"),
          guestStays: [],
        },
        {
          id: "room-b-203",
          updatedAt: new Date("2026-12-11T12:00:00.000Z"),
          guestStays: [
            {
              id: "stay-b-closing",
              status: GuestStayStatus.CHECKED_OUT,
              checkedOutAt: new Date("2026-12-11T14:59:15.000Z"),
            },
          ],
        },
        {
          id: "room-b-204",
          updatedAt: new Date("2026-12-11T11:00:00.000Z"),
          guestStays: [
            {
              id: "stay-b-pending",
              status: GuestStayStatus.CHECKOUT_PENDING,
              checkedOutAt: null,
            },
          ],
        },
      ]);

    const prisma = createTransactionalWatchdogPrisma({
      hotels: [
        {
          id: "hotel-a-healthy",
          status: HotelStatus.ACTIVE,
          staffScopeMode: "HOTEL_WIDE",
          directBookingConfig: { isPublished: true },
          _count: { rooms: 25, channelConnections: 1 },
        },
        {
          id: "hotel-b-orphan",
          status: HotelStatus.ACTIVE,
          staffScopeMode: "HOTEL_WIDE",
          directBookingConfig: { isPublished: false },
          _count: { rooms: 18, channelConnections: 0 },
        },
      ],
      roomFindMany,
    });

    const recordInvariantViolation = jest.fn().mockResolvedValue({
      id: "inc-wd-1",
      fingerprint: "fp-1",
      severity: "P1",
      classification: "INVARIANT_VIOLATION",
      occurrenceCount: 1,
      alertDelivered: false,
      alertDeliveryState: "PENDING",
    });

    const watchdog = new OccupiedRoomIntegrityWatchdogService(
      prisma as unknown as PrismaService,
      { recordInvariantViolation } as unknown as OpsTelemetryService,
      createMockLogger() as never,
      { enabled: true, graceWindowMs: 120_000, maxHotelsPerRun: 50, maxRoomsPerRun: 500 },
    );

    const report = await watchdog.scanOnce({ now: fixedNow });

    expect(report.scannedHotels).toBe(2);
    expect(report.scannedRooms).toBe(5);
    expect(report.anomalyHotelCount).toBe(1);
    expect(report.anomalyRoomCount).toBe(1);
    expect(report.excludedTransitionalCount).toBe(2);
    expect(report.budgetExhausted).toBe(false);
    expect(report.skippedOverlap).toBe(false);
    expect(report.dbStatementTimeoutApplied).toBe(true);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0].hotelId).toBe("hotel-b-orphan");
    expect(report.findings[0].orphanedRoomIds).toEqual(["room-b-201"]);
    expect(report.healthyComparisonProfile?.hotelId).toBe("hotel-a-healthy");

    // Verify Postgres statement ordering: READ ONLY first, then advisory lock, then statement_timeout.
    expect(prisma.executedSql[0]).toContain("SET TRANSACTION READ ONLY");
    expect(prisma.executedSql[1]).toContain("pg_try_advisory_xact_lock");
    expect(prisma.executedSql[2]).toContain("set_config('statement_timeout'");

    expect(roomFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: RoomStatus.OCCUPIED }),
      }),
    );
    expect(recordInvariantViolation).toHaveBeenCalledTimes(1);
    const payload = recordInvariantViolation.mock.calls[0][0];
    expect(payload.affectedProfile.hotelId).toBe("hotel-b-orphan");
    expect(payload.comparisonProfile.hotelId).toBe("hotel-a-healthy");
    expect(JSON.stringify(payload)).not.toMatch(/guestDisplayName|guestPhone|identityNumber/);
  });

  it("enforces room scope cap and marks budgetExhausted without unbounded scans", async () => {
    const roomFindMany = jest.fn().mockResolvedValue([
      {
        id: "room-1",
        updatedAt: new Date("2026-12-11T10:00:00.000Z"),
        guestStays: [{ id: "stay-1", status: GuestStayStatus.ACTIVE, checkedOutAt: null }],
      },
      {
        id: "room-2",
        updatedAt: new Date("2026-12-11T10:00:00.000Z"),
        guestStays: [{ id: "stay-2", status: GuestStayStatus.ACTIVE, checkedOutAt: null }],
      },
    ]);

    const prisma = createTransactionalWatchdogPrisma({
      hotels: [
        {
          id: "hotel-1",
          status: HotelStatus.ACTIVE,
          staffScopeMode: "HOTEL_WIDE",
          directBookingConfig: null,
          _count: { rooms: 10, channelConnections: 0 },
        },
        {
          id: "hotel-2",
          status: HotelStatus.ACTIVE,
          staffScopeMode: "HOTEL_WIDE",
          directBookingConfig: null,
          _count: { rooms: 10, channelConnections: 0 },
        },
      ],
      roomFindMany,
    });

    const watchdog = new OccupiedRoomIntegrityWatchdogService(
      prisma as unknown as PrismaService,
      undefined,
      createMockLogger() as never,
      { enabled: true, maxHotelsPerRun: 10, maxRoomsPerRun: 2, queryBudgetMs: 3_000 },
    );

    const report = await watchdog.scanOnce({ now: fixedNow });

    expect(report.scannedHotels).toBe(1);
    expect(report.scannedRooms).toBe(2);
    expect(report.budgetExhausted).toBe(true);
    expect(roomFindMany).toHaveBeenCalledTimes(1);
  });

  it("handles Postgres statement_timeout (57014) gracefully and marks budgetExhausted", async () => {
    const timeoutErr = Object.assign(new Error("canceling statement due to statement timeout"), {
      code: "57014",
    });
    const roomFindMany = jest
      .fn()
      .mockResolvedValueOnce([
        {
          id: "room-1",
          updatedAt: new Date("2026-12-11T14:00:00.000Z"),
          guestStays: [],
        },
      ])
      .mockRejectedValueOnce(timeoutErr);

    const prisma = createTransactionalWatchdogPrisma({
      hotels: [
        {
          id: "hotel-1",
          status: HotelStatus.ACTIVE,
          staffScopeMode: "HOTEL_WIDE",
          directBookingConfig: null,
          _count: { rooms: 10, channelConnections: 0 },
        },
        {
          id: "hotel-2",
          status: HotelStatus.ACTIVE,
          staffScopeMode: "HOTEL_WIDE",
          directBookingConfig: null,
          _count: { rooms: 10, channelConnections: 0 },
        },
      ],
      roomFindMany,
    });

    const watchdog = new OccupiedRoomIntegrityWatchdogService(
      prisma as unknown as PrismaService,
      undefined,
      createMockLogger() as never,
      { enabled: true, queryBudgetMs: 500 },
    );

    const report = await watchdog.scanOnce({ now: fixedNow });
    expect(report.budgetExhausted).toBe(true);
    expect(report.scannedHotels).toBe(1);
    expect(report.findings).toHaveLength(1);
    expect(report.dbStatementTimeoutApplied).toBe(true);
  });

  it("prevents overlapping runs both in-process and across instances via DB lock", async () => {
    let releaseFirstScan!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirstScan = resolve;
    });

    const slowRoomFindMany = jest.fn().mockImplementation(async () => {
      await gate;
      return [];
    });

    const prismaInProcess = createTransactionalWatchdogPrisma({
      hotels: [
        {
          id: "hotel-1",
          status: HotelStatus.ACTIVE,
          staffScopeMode: "HOTEL_WIDE",
          directBookingConfig: null,
          _count: { rooms: 5, channelConnections: 0 },
        },
      ],
      roomFindMany: slowRoomFindMany,
    });

    const watchdog = new OccupiedRoomIntegrityWatchdogService(
      prismaInProcess as unknown as PrismaService,
      undefined,
      createMockLogger() as never,
      { enabled: true },
    );

    const firstRunPromise = watchdog.scanOnce({ now: fixedNow });
    const overlappingInProcess = await watchdog.scanOnce({ now: fixedNow });
    expect(overlappingInProcess.skippedOverlap).toBe(true);
    expect(overlappingInProcess.scannedHotels).toBe(0);

    releaseFirstScan();
    const firstRun = await firstRunPromise;
    expect(firstRun.skippedOverlap).toBe(false);
    expect(firstRun.scannedHotels).toBe(1);

    // Cross-instance DB advisory lock contention: another replica holds pg_try_advisory_xact_lock.
    const prismaContended = createTransactionalWatchdogPrisma({
      lockAcquired: false,
      hotels: [],
      roomFindMany: jest.fn(),
    });
    const replicaWatchdog = new OccupiedRoomIntegrityWatchdogService(
      prismaContended as unknown as PrismaService,
      undefined,
      createMockLogger() as never,
      { enabled: true },
    );

    const crossInstanceReport = await replicaWatchdog.scanOnce({ now: fixedNow });
    expect(crossInstanceReport.skippedOverlap).toBe(true);
    expect(crossInstanceReport.scannedHotels).toBe(0);
    expect(prismaContended.tx.hotel.findMany).not.toHaveBeenCalled();
  });
});
