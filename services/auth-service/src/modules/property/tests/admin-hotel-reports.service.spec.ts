import { NotFoundException } from "@nestjs/common";
import {
  BcaSubmissionQueueStatus,
  BookingSourceCategory,
  ChannelConnectionStatus,
  GuestRequestStatus,
  GuestStayStatus,
  ReservationStatus,
  RoomStatus,
} from "@prisma/client";
import { AdminHotelReportsService } from "../application/admin-hotel-reports.service";

function createPrismaMock() {
  return {
    hotel: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    room: {
      groupBy: jest.fn(),
      findMany: jest.fn(),
    },
    guestStay: {
      groupBy: jest.fn(),
      findMany: jest.fn(),
      aggregate: jest.fn(),
    },
    reservation: {
      groupBy: jest.fn(),
      findMany: jest.fn(),
    },
    bcaSubmissionQueue: {
      groupBy: jest.fn(),
    },
    channelConnection: {
      groupBy: jest.fn(),
      findMany: jest.fn(),
    },
    kbttHotelConnection: {
      findUnique: jest.fn(),
    },
    guestRequest: {
      groupBy: jest.fn(),
    },
    hotelFeatureEntitlement: {
      findMany: jest.fn(),
    },
  };
}

describe("AdminHotelReportsService", () => {
  it("aggregates multi-hotel operational overview without PII or revenue fields", async () => {
    const prisma = createPrismaMock();
    prisma.hotel.findMany.mockResolvedValue([
      {
        id: "hotel-a21",
        code: "A21",
        name: "A21 Hotel",
        status: "ACTIVE",
        province: "Hồ Chí Minh",
        area: "Quận 1",
      },
      {
        id: "hotel-b02",
        code: "B02",
        name: "B02 Boutique",
        status: "ACTIVE",
        province: "Đà Nẵng",
        area: "Hải Châu",
      },
    ]);

    prisma.room.groupBy.mockResolvedValue([
      { hotelId: "hotel-a21", status: RoomStatus.OCCUPIED, _count: { _all: 8 } },
      { hotelId: "hotel-a21", status: RoomStatus.AVAILABLE, _count: { _all: 2 } },
      { hotelId: "hotel-b02", status: RoomStatus.AVAILABLE, _count: { _all: 10 } },
    ]);

    // 1: activeStays, 2: checkIns, 3: checkOuts, 4: expectedDepartures, 5: lastActivity
    prisma.guestStay.groupBy
      .mockResolvedValueOnce([{ hotelId: "hotel-a21", _count: { _all: 8 } }])
      .mockResolvedValueOnce([{ hotelId: "hotel-a21", _count: { _all: 1 } }])
      .mockResolvedValueOnce([{ hotelId: "hotel-a21", _count: { _all: 2 } }])
      .mockResolvedValueOnce([{ hotelId: "hotel-a21", _count: { _all: 1 } }])
      .mockResolvedValueOnce([
        {
          hotelId: "hotel-a21",
          _max: { updatedAt: new Date("2026-12-14T03:55:00.000Z") },
        },
      ]);

    prisma.reservation.groupBy.mockResolvedValue([
      { hotelId: "hotel-a21", _count: { _all: 3 } },
    ]);
    prisma.bcaSubmissionQueue.groupBy.mockResolvedValue([
      { hotelId: "hotel-a21", _count: { _all: 2 } },
    ]);
    prisma.channelConnection.groupBy.mockResolvedValue([]);

    const service = new AdminHotelReportsService(prisma as never);
    const result = await service.getOverview({
      range: "today",
      activityLevel: "all",
      sortBy: "occupancy",
      sortDir: "desc",
      page: 1,
      limit: 25,
    });

    expect(result.summary.totalHotels).toBe(2);
    expect(result.summary.activeHotels).toBe(1);
    expect(result.summary.busyHotels).toBe(1);
    expect(result.summary.totalRooms).toBe(20);
    expect(result.summary.occupiedRooms).toBe(8);
    expect(result.summary.averageOccupancyRate).toBe(40);
    expect(result.summary.totalCheckIns).toBe(1);
    expect(result.summary.expectedArrivals).toBe(3);
    expect(result.summary.hotelsWithSystemAlerts).toBe(1);

    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      hotelId: "hotel-a21",
      code: "A21",
      occupancyRate: 80,
      checkInsCount: 1,
      expectedArrivalsCount: 3,
      activityLevel: "busy",
      kbttAlertCount: 2,
      otaErrorCount: 0,
    });
    expect(result.items[1]).toMatchObject({
      hotelId: "hotel-b02",
      occupancyRate: 0,
      activityLevel: "inactive",
    });

    // Ensure no revenue or PII keys leak
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("revenue");
    expect(serialized).not.toContain("guestDisplayName");
    expect(serialized).not.toContain("guestPhone");
  });

  it("throws NotFoundException when hotel does not exist", async () => {
    const prisma = createPrismaMock();
    prisma.hotel.findUnique.mockResolvedValue(null);

    const service = new AdminHotelReportsService(prisma as never);
    await expect(
      service.getHotelDetail("missing-id", { range: "14d" }),
    ).rejects.toThrow(NotFoundException);
  });

  it("builds room-type breakdown, trend, and KBTT/OTA system health for a hotel", async () => {
    const prisma = createPrismaMock();
    const now = new Date();
    prisma.hotel.findUnique.mockResolvedValue({
      id: "hotel-a21",
      code: "A21",
      name: "A21 Hotel",
      status: "ACTIVE",
      province: "Hồ Chí Minh",
      area: "Quận 1",
      timezone: "Asia/Ho_Chi_Minh",
    });

    prisma.room.findMany.mockResolvedValue([
      {
        id: "r1",
        status: RoomStatus.OCCUPIED,
        roomTypeId: "rt1",
        type: "Deluxe",
        roomType: { id: "rt1", name: "Deluxe Double" },
      },
      {
        id: "r2",
        status: RoomStatus.AVAILABLE,
        roomTypeId: "rt1",
        type: "Deluxe",
        roomType: { id: "rt1", name: "Deluxe Double" },
      },
      {
        id: "r3",
        status: RoomStatus.MAINTENANCE,
        roomTypeId: "rt2",
        type: "Suite",
        roomType: { id: "rt2", name: "Executive Suite" },
      },
    ]);

    prisma.guestStay.findMany
      .mockResolvedValueOnce([
        {
          roomId: "r1",
          checkedInAt: now,
          plannedCheckOutAt: new Date(now.getTime() + 60 * 60 * 1000),
        },
      ])
      .mockResolvedValueOnce([
        {
          status: GuestStayStatus.ACTIVE,
          checkedInAt: now,
          checkedOutAt: null,
          plannedCheckInAt: now,
          plannedCheckOutAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        },
      ]);

    prisma.reservation.findMany.mockResolvedValue([
      {
        status: ReservationStatus.CONFIRMED,
        plannedCheckInAt: now,
        sourceCategory: BookingSourceCategory.OTA,
      },
      {
        status: ReservationStatus.CANCELLED,
        plannedCheckInAt: now,
        sourceCategory: BookingSourceCategory.DIRECT,
      },
    ]);

    prisma.kbttHotelConnection.findUnique.mockResolvedValue({
      status: "CONNECTED",
      autoSubmitEnabled: true,
      lastCheckedAt: now,
      lastConnectedAt: now,
      lastErrorCode: null,
      lastErrorMessage: null,
    });

    prisma.bcaSubmissionQueue.groupBy.mockResolvedValue([
      { submissionStatus: BcaSubmissionQueueStatus.SUCCESS, _count: { _all: 14 } },
      { submissionStatus: BcaSubmissionQueueStatus.FAILED, _count: { _all: 1 } },
    ]);

    prisma.channelConnection.findMany.mockResolvedValue([
      {
        id: "ch1",
        channelCode: "BOOKING_COM",
        title: "Booking.com",
        status: ChannelConnectionStatus.ACTIVE,
        lastSyncAt: now,
        lastSyncStatus: "SUCCESS",
        syncErrorMessage: null,
      },
    ]);

    prisma.guestRequest.groupBy.mockResolvedValue([
      { status: GuestRequestStatus.PENDING, _count: { _all: 2 } },
    ]);
    prisma.hotelFeatureEntitlement.findMany.mockResolvedValue([
      { featureKey: "HOTEL_CHANNEL_MANAGER" },
    ]);
    prisma.guestStay.aggregate.mockResolvedValue({
      _max: { updatedAt: now },
    });

    const service = new AdminHotelReportsService(prisma as never);
    const detail = await service.getHotelDetail("hotel-a21", { range: "7d" });

    expect(detail.todaySnapshot.totalRooms).toBe(3);
    expect(detail.todaySnapshot.occupiedRooms).toBe(1);
    expect(detail.todaySnapshot.availableCleanRooms).toBe(1);
    expect(detail.todaySnapshot.maintenanceRooms).toBe(1);
    expect(detail.todaySnapshot.checkInsToday).toBe(1);
    expect(detail.todaySnapshot.expectedArrivalsToday).toBe(1);
    expect(detail.todaySnapshot.cancelledInPeriod).toBe(1);
    expect(detail.todaySnapshot.openGuestRequestsCount).toBe(2);

    expect(detail.roomTypeBreakdown).toHaveLength(2);
    expect(detail.roomTypeBreakdown[0]).toMatchObject({
      roomTypeName: "Deluxe Double",
      totalRooms: 2,
      occupiedRooms: 1,
      occupancyRate: 50,
    });

    expect(detail.dailyTrend).toHaveLength(7);
    expect(detail.bookingSourceBreakdown[0]).toMatchObject({
      source: BookingSourceCategory.OTA,
      count: 1,
      sharePercent: 100,
    });

    expect(detail.systemHealth.kbtt.connected).toBe(true);
    expect(detail.systemHealth.kbtt.failedOrReviewCount).toBe(1);
    expect(detail.systemHealth.kbtt.successCount).toBe(14);
    expect(detail.systemHealth.ota.activeConnections).toBe(1);
    expect(detail.systemHealth.enabledFeatures).toEqual([
      "HOTEL_CHANNEL_MANAGER",
    ]);
  });
});
