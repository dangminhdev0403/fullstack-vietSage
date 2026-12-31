import { BadRequestException, ForbiddenException } from "@nestjs/common";
import {
  BreakfastCutoffMode,
  BreakfastDeliveryMode,
  BreakfastMenuCategoryType,
  BreakfastOrderStatus,
  GuestRequestBillingPostStatus,
  GuestSessionStatus,
  Prisma,
} from "@prisma/client";
import { HOTEL_BREAKFAST_ORDERING } from "../../../common/config/hotel-features.registry";
import { BreakfastService } from "../application/breakfast.service";
import {
  breakfastAllowance,
  breakfastCredit,
  slotLock,
  assertBreakfastOrderStatusTransition,
  computeEligibleBreakfastDates,
  isBeforeBreakfastCutoff,
  normalizeBreakfastConfig,
} from "../domain/breakfast-policy";

import {
  guestBreakfastMenuQuerySchema,
  updateBreakfastConfigSchema,
  updateBreakfastOrderStatusSchema,
} from "../domain/schemas/breakfast.schema";

function createMocks() {
  const breakfastRepository = {
    findHotelMeta: jest.fn().mockResolvedValue({
      id: "hotel-1",
      tenantId: "tenant-1",
      name: "Grand Saigon Boutique",
      timezone: "Asia/Ho_Chi_Minh",
    }),
    getConfig: jest.fn().mockResolvedValue(null),
    upsertConfig: jest.fn(),
    listMenuItems: jest.fn().mockResolvedValue([]),
    findMenuItemById: jest.fn(),
    createMenuItem: jest.fn(),
    updateMenuItem: jest.fn(),
    toggleMenuItemAvailability: jest.fn(),
    deleteMenuItem: jest.fn(),
    listScheduleForDate: jest.fn().mockResolvedValue({ orders: [], activeStays: [] }),
    findActiveStayInHotel: jest.fn(),
    listOrdersForStay: jest.fn().mockResolvedValue([]),
    upsertOrderInTransaction: jest.fn(),
    updateOrderStatusInTransaction: jest.fn(),
    cancelOrderByGuest: jest.fn(),
  };

  const hotelAccessService = {
    assertHotelAccess: jest.fn().mockResolvedValue({ id: "hotel-1", tenantId: "tenant-1" }),
  };

  const hotelFeatureEntitlementsService = {
    getEnabledFeaturesForHotel: jest.fn().mockResolvedValue([HOTEL_BREAKFAST_ORDERING]),
  };

  const service = new BreakfastService(
    breakfastRepository as never,
    hotelAccessService as never,
    hotelFeatureEntitlementsService as never,
  );

  return {
    service,
    breakfastRepository,
    hotelAccessService,
    hotelFeatureEntitlementsService,
  };
}

describe("breakfast-policy", () => {
  it("enforces PREVIOUS_DAY cutoff in Asia/Ho_Chi_Minh timezone", () => {
    const config = normalizeBreakfastConfig("hotel-1", null);
    // 2026-12-30 breakfast with PREVIOUS_DAY 21:00 cutoff -> locks at 2026-12-29T21:00:00+07:00
    const before = new Date("2026-12-29T20:59:00+07:00");
    const after = new Date("2026-12-29T21:00:00+07:00");

    expect(isBeforeBreakfastCutoff(before, "2026-12-30", config, "Asia/Ho_Chi_Minh")).toBe(true);
    expect(isBeforeBreakfastCutoff(after, "2026-12-30", config, "Asia/Ho_Chi_Minh")).toBe(false);
  });

  it("computes eligible breakfast mornings across multi-night stay", () => {
    const config = normalizeBreakfastConfig("hotel-1", null);
    const dates = computeEligibleBreakfastDates({
      checkedInAt: new Date("2026-12-29T14:00:00+07:00"),
      plannedCheckInAt: new Date("2026-12-29T14:00:00+07:00"),
      plannedCheckOutAt: new Date("2026-12-31T12:00:00+07:00"),
      config,
      timeZone: "Asia/Ho_Chi_Minh",
      now: new Date("2026-12-29T18:00:00+07:00"),
    });

    expect(dates.map((d) => d.serviceDate)).toEqual(["2026-12-30", "2026-12-31"]);
    expect(dates.every((d) => d.canOrder)).toBe(true);
  });

  it("locks each slot exactly at the earlier deadline and keeps the promised deadline", () => {
    const config = {
      ...normalizeBreakfastConfig("h"),
      cutoffMode: BreakfastCutoffMode.SAME_DAY,
      cutoffTime: "09:00",
    };
    const day = "2026-12-30";
    expect(slotLock(day, "06:30-07:30", config).toISOString()).toBe("2026-12-29T23:00:00.000Z");
    const original = slotLock(day, "07:30-08:30", config);
    expect(
      slotLock(day, "07:30-08:30", { ...config, preparationMinutes: 0 }, undefined, original),
    ).toEqual(original);
    expect(slotLock(day, "09:30-10:30", { ...config, preparationMinutes: 0 }).toISOString()).toBe(
      "2026-12-30T02:00:00.000Z",
    );
  });

  it("excludes slots at and after the actual departure hour", () => {
    const dates = computeEligibleBreakfastDates({
      checkedInAt: null,
      plannedCheckInAt: new Date("2026-12-29T14:00:00+07:00"),
      plannedCheckOutAt: new Date("2026-12-30T07:30:00+07:00"),
      now: new Date("2026-12-29T18:00:00+07:00"),
      config: normalizeBreakfastConfig("h"),
    });
    expect(dates[0].slots).toEqual(["06:30-07:30"]);
  });

  it("reserves prepaid portions for the correct day and caps upgrades without discounting drinks", () => {
    const stay = {
      checkedInAt: null,
      plannedCheckInAt: new Date("2026-12-29T14:00:00+07:00"),
      plannedCheckOutAt: new Date("2026-12-31T12:00:00+07:00"),
      _count: { occupants: 2 },
      reservation: null,
      folioItems: [
        { quantity: 2, billingSourceSnapshot: { breakfastEntitlement: true } },
        {
          quantity: 1,
          billingSourceSnapshot: { breakfastEntitlement: true, serviceDate: "2026-12-31" },
        },
      ],
    };
    const config = normalizeBreakfastConfig("h");
    expect(breakfastAllowance(stay, "2026-12-30", config)).toBe(2);
    expect(breakfastAllowance(stay, "2026-12-31", config)).toBe(1);
    expect(
      breakfastCredit(
        [
          {
            categoryTypeSnapshot: "DRINK",
            unitPriceSnapshot: new Prisma.Decimal(90000),
            quantity: 1,
          },
          {
            categoryTypeSnapshot: "MAIN",
            unitPriceSnapshot: new Prisma.Decimal(80000),
            quantity: 3,
          },
        ],
        2,
        60000,
      ),
    ).toEqual({ includedAmount: 120000, includedPortions: 2 });
  });

  it("requires a decision and reason, validates version, dates and non-overlapping slots", () => {
    const expectedUpdatedAt = new Date().toISOString();
    expect(
      updateBreakfastOrderStatusSchema.safeParse({ status: "PREPARING", expectedUpdatedAt })
        .success,
    ).toBe(false);
    expect(
      updateBreakfastOrderStatusSchema.safeParse({ status: "NO_SHOW", expectedUpdatedAt }).success,
    ).toBe(false);
    expect(
      updateBreakfastOrderStatusSchema.safeParse({
        status: "CANCELLED",
        expectedUpdatedAt,
        cancelReason: "Hết món",
      }).success,
    ).toBe(true);
    expect(updateBreakfastOrderStatusSchema.safeParse({ status: "SERVED" }).success).toBe(false);
    expect(guestBreakfastMenuQuerySchema.safeParse({ serviceDate: "2026-02-30" }).success).toBe(
      false,
    );
    expect(
      updateBreakfastConfigSchema.safeParse({
        ...normalizeBreakfastConfig("h"),
        timeSlots: ["06:30-07:30", "07:00-08:00"],
      }).success,
    ).toBe(false);
  });

  it("blocks invalid status transitions from terminal states", () => {
    expect(() =>
      assertBreakfastOrderStatusTransition(
        BreakfastOrderStatus.SERVED,
        BreakfastOrderStatus.CONFIRMED,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      assertBreakfastOrderStatusTransition(
        BreakfastOrderStatus.SUBMITTED,
        BreakfastOrderStatus.SERVED,
      ),
    ).toThrow(BadRequestException);
    expect(() => assertBreakfastOrderStatusTransition("CONFIRMED", "SERVED")).not.toThrow();
    expect(() => assertBreakfastOrderStatusTransition("CONFIRMED", "CANCELLED")).toThrow();
    expect(() => assertBreakfastOrderStatusTransition("PREPARING", "NO_SHOW")).not.toThrow();
  });
});

describe("BreakfastService", () => {
  const guestSession = {
    sessionId: "sess-1",
    hotelId: "hotel-1",
    roomId: "room-1",
    stayId: "stay-1",
    status: GuestSessionStatus.ACTIVE,
    expiresAt: new Date("2026-12-31T00:00:00Z"),
  };

  it("fails closed with 403 when hotel.breakfast_ordering feature is disabled", async () => {
    const { service, hotelFeatureEntitlementsService } = createMocks();
    hotelFeatureEntitlementsService.getEnabledFeaturesForHotel.mockResolvedValue([]);

    await expect(service.getHotelSchedule("user-1", "role-1", "hotel-1", {})).rejects.toThrow(
      ForbiddenException,
    );

    await expect(service.getGuestBreakfastMenu(guestSession, {})).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("aggregates kitchen prep counts while excluding CANCELLED/NO_SHOW and lists unordered rooms", async () => {
    const { service, breakfastRepository } = createMocks();
    breakfastRepository.listScheduleForDate.mockResolvedValue({
      orders: [
        {
          id: "ord-1",
          hotelId: "hotel-1",
          roomId: "room-201",
          stayId: "stay-201",
          serviceDate: "2026-12-30",
          servingSlot: "07:30-08:30",
          deliveryMode: BreakfastDeliveryMode.RESTAURANT,
          guestCountSnapshot: 2,
          guestNote: "Ít hành",
          staffNote: null,
          status: BreakfastOrderStatus.CONFIRMED,
          totalAmount: new Prisma.Decimal(0),
          currency: "VND",
          billingPostStatus: GuestRequestBillingPostStatus.NONE,
          billingPostedAt: null,
          billingFolioItemId: null,
          source: "GUEST_QR",
          confirmedAt: new Date(),
          preparingAt: null,
          servedAt: null,
          cancelledAt: null,
          cancelReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          room: { id: "room-201", roomNumber: "201", floor: "2", type: "Deluxe" },
          stay: {
            id: "stay-201",
            guestDisplayName: "Nguyễn Minh Anh",
            guestPhone: "0901234567",
            reservationCode: "RES-201",
            status: "ACTIVE",
            checkedInAt: new Date("2026-12-29T14:00:00+07:00"),
            plannedCheckInAt: new Date(),
            plannedCheckOutAt: new Date("2026-12-31T12:00:00+07:00"),
            checkedOutAt: null,
            reservation: { guestCount: 2 },
            _count: { occupants: 2 },
          },
          items: [
            {
              id: "oi-1",
              menuItemId: "item-pho",
              itemNameSnapshot: "Phở bò Hà Nội",
              categoryTypeSnapshot: BreakfastMenuCategoryType.MAIN,
              unitPriceSnapshot: new Prisma.Decimal(0),
              quantity: 2,
              lineTotalSnapshot: new Prisma.Decimal(0),
              itemNote: null,
            },
          ],
        },
        {
          id: "ord-2",
          hotelId: "hotel-1",
          roomId: "room-202",
          stayId: "stay-202",
          serviceDate: "2026-12-30",
          servingSlot: "07:30-08:30",
          deliveryMode: BreakfastDeliveryMode.RESTAURANT,
          guestCountSnapshot: 1,
          guestNote: null,
          staffNote: null,
          status: BreakfastOrderStatus.CANCELLED,
          totalAmount: new Prisma.Decimal(0),
          currency: "VND",
          billingPostStatus: GuestRequestBillingPostStatus.NONE,
          billingPostedAt: null,
          billingFolioItemId: null,
          source: "GUEST_QR",
          confirmedAt: null,
          preparingAt: null,
          servedAt: null,
          cancelledAt: new Date(),
          cancelReason: "Hủy",
          createdAt: new Date(),
          updatedAt: new Date(),
          room: { id: "room-202", roomNumber: "202", floor: "2", type: "Standard" },
          stay: {
            id: "stay-202",
            guestDisplayName: "Trần B",
            guestPhone: null,
            reservationCode: "RES-202",
            status: "ACTIVE",
            checkedInAt: new Date("2026-12-29T14:00:00+07:00"),
            plannedCheckInAt: new Date(),
            plannedCheckOutAt: new Date("2026-12-31T12:00:00+07:00"),
            checkedOutAt: null,
            reservation: { guestCount: 1 },
            _count: { occupants: 1 },
          },
          items: [
            {
              id: "oi-2",
              menuItemId: "item-pho",
              itemNameSnapshot: "Phở bò Hà Nội",
              categoryTypeSnapshot: BreakfastMenuCategoryType.MAIN,
              unitPriceSnapshot: new Prisma.Decimal(0),
              quantity: 5,
              lineTotalSnapshot: new Prisma.Decimal(0),
              itemNote: null,
            },
          ],
        },
      ],
      activeStays: [
        {
          id: "stay-201",
          roomId: "room-201",
          guestDisplayName: "Nguyễn Minh Anh",
          guestPhone: "0901234567",
          reservationCode: "RES-201",
          checkedInAt: new Date("2026-12-29T14:00:00+07:00"),
          plannedCheckInAt: new Date(),
          plannedCheckOutAt: new Date("2026-12-31T12:00:00+07:00"),
          room: { id: "room-201", roomNumber: "201", floor: "2", type: "Deluxe" },
          reservation: { guestCount: 2 },
          _count: { occupants: 2 },
        },
        {
          id: "stay-308",
          roomId: "room-308",
          guestDisplayName: "Lê Thị Hương",
          guestPhone: null,
          reservationCode: "RES-308",
          checkedInAt: new Date("2026-12-29T14:00:00+07:00"),
          plannedCheckInAt: new Date(),
          plannedCheckOutAt: new Date("2026-12-31T12:00:00+07:00"),
          room: { id: "room-308", roomNumber: "308", floor: "3", type: "Deluxe" },
          reservation: { guestCount: 2 },
          _count: { occupants: 2 },
        },
      ],
    });

    const schedule = await service.getHotelSchedule("user-1", "role-1", "hotel-1", {
      serviceDate: "2026-12-30",
    });

    expect(schedule.kitchenPrepSummary).toEqual([
      {
        key: "item-pho",
        menuItemId: "item-pho",
        itemName: "Phở bò Hà Nội",
        categoryType: BreakfastMenuCategoryType.MAIN,
        totalQuantity: 2,
        orderCount: 1,
      },
    ]);
    expect(schedule.unorderedStays).toHaveLength(1);
    expect(schedule.unorderedStays[0]?.roomNumber).toBe("308");
    expect(schedule.summary.orderedRooms).toBe(1);
    expect(schedule.summary.unorderedRooms).toBe(1);
    const otherSlot = await service.getHotelSchedule("user-1", "role-1", "hotel-1", {
      serviceDate: "2026-12-30",
      servingSlot: "08:30-09:30",
    });
    expect(otherSlot.kitchenPrepSummary).toEqual([]);
  });

  it("rejects guest order when past cutoff or room delivery is disabled", async () => {
    const { service, breakfastRepository } = createMocks();
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const dayAfter = new Date(now.getTime() + 48 * 60 * 60 * 1000);
    breakfastRepository.findActiveStayInHotel.mockResolvedValue({
      id: "stay-1",
      hotelId: "hotel-1",
      roomId: "room-1",
      guestDisplayName: "Khách A",
      checkedInAt: now,
      plannedCheckInAt: now,
      plannedCheckOutAt: dayAfter,
      reservation: { guestCount: 2 },
      _count: { occupants: 2 },
    });
    breakfastRepository.getConfig.mockResolvedValue({
      hotelId: "hotel-1",
      isActive: true,
      serviceStartTime: "06:30",
      serviceEndTime: "09:30",
      timeSlotsJson: ["06:30-07:30", "07:30-08:30"],
      cutoffMode: BreakfastCutoffMode.SAME_DAY,
      cutoffTime: "23:59",
      allowRestaurantDineIn: true,
      allowRoomDelivery: false,
      defaultNotice: null,
    });

    const ymd = tomorrow.toISOString().slice(0, 10);
    await expect(
      service.guestUpsertOrder(guestSession, {
        expectedUpdatedAt: null,
        expectedTotalAmount: 0,
        serviceDate: ymd,
        servingSlot: "07:30-08:30",
        deliveryMode: "ROOM_DELIVERY",
        items: [{ menuItemId: "item-1", quantity: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
