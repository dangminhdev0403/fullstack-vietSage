import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { HotelStatus, ReservationStatus, RoomStatus } from "@prisma/client";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { addDaysYmd, todayYmd, VIETNAM_TIME_ZONE } from "../../common/time/vietnam-temporal";
import { DirectBookingAdminService } from "./application/direct-booking-admin.service";
import { DirectBookingManagementService } from "./application/direct-booking-management.service";
import { DirectBookingPublicService } from "./application/direct-booking-public.service";
import { buildVietQrImageUrl, resolveVietnamMonthRange } from "./application/vietqr.helper";
import { RequestRealtimeEmitter } from "../../request-realtime.emitter";
import {
  buildHotelMediaKey,
  extractHotelMediaKeyFromUrl,
  LocalDiskMediaStorageService,
} from "./infrastructure/storage/local-disk-media-storage.service";

describe("DirectBookingPublicService & DirectBookingManagementService", () => {
  const tomorrow = addDaysYmd(todayYmd(VIETNAM_TIME_ZONE), 1);
  const checkOut = addDaysYmd(tomorrow, 2);

  function buildConfig(overrides: Record<string, unknown> = {}) {
    return {
      hotelId: "hotel-1",
      isPublished: true,
      slug: "grand-saigon",
      thumbnailUrl: null,
      galleryImages: [],
      autoAssignRoom: false,
      paymentMode: "PAY_AT_HOTEL",
      createdAt: new Date(),
      updatedAt: new Date(),
      hotel: {
        id: "hotel-1",
        name: "Grand Saigon",
        province: "TP.HCM",
        area: "Quận 1",
        hotlinePhone: "0901234567",
        status: HotelStatus.ACTIVE,
      },
      ...overrides,
    };
  }

  function buildTemplate() {
    return {
      id: "tpl-1",
      hotelId: "hotel-1",
      title: "PHIẾU XÁC NHẬN ĐẶT PHÒNG",
      subtitle: "Grand Saigon",
      contactInfo: "0901234567",
      checkInPolicy: "14:00",
      checkOutPolicy: "12:00",
      paymentTerms: "Thanh toán tại quầy",
      footerNotes: null,
      showLogo: true,
      showPriceBreakdown: true,
      updatedAt: new Date(),
    };
  }

  it("creates CONFIRMED reservation with roomId=null and per-night ROOM_NIGHT chargeLines when autoAssignRoom=false", async () => {
    const createdPayloads: any[] = [];
    const tx = {
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      reservation: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async (args: any) => {
          createdPayloads.push(args.data);
          return {
            id: "res-1",
            ...args.data,
            room: null,
            chargeLines: args.data.chargeLines.create.map((l: any, idx: number) => ({
              id: `cl-${idx}`,
              ...l,
            })),
            createdAt: new Date(),
          };
        }),
      },
    };

    const prisma: any = {
      reservation: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      hotelDirectBookingConfig: {
        findFirst: jest.fn().mockResolvedValue(buildConfig({ autoAssignRoom: false })),
      },
      roomType: {
        findFirst: jest.fn().mockResolvedValue({
          id: "rt-1",
          name: "Deluxe",
          normalizedKey: "deluxe",
          basePrice: 1_200_000,
          maxOccupancy: 2,
        }),
      },
      hotelConfirmationTemplate: {
        findUnique: jest.fn().mockResolvedValue(buildTemplate()),
      },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };

    const ariCoreService: any = {
      getInventoryGrid: jest.fn().mockResolvedValue({
        roomTypes: [
          {
            roomType: "Deluxe",
            days: [
              {
                date: tomorrow,
                availableRooms: 3,
                rate: 1_200_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
              {
                date: addDaysYmd(tomorrow, 1),
                availableRooms: 3,
                rate: 1_500_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
              {
                date: checkOut,
                availableRooms: 3,
                rate: 1_500_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
            ],
          },
        ],
      }),
    };

    const allocationService: any = { allocateRoom: jest.fn() };
    const channexSync: any = { triggerAvailabilitySync: jest.fn() };

    const service = new DirectBookingPublicService(
      prisma,
      ariCoreService,
      allocationService,
      channexSync,
    );

    const result = await service.createReservation({
      slug: "grand-saigon",
      roomTypeId: "rt-1",
      checkInDate: tomorrow,
      checkOutDate: checkOut,
      roomsCount: 1,
      guestName: "Nguyễn Văn A",
      guestPhone: "0901234567",
      guestEmail: "a@example.com",
      guestCount: 2,
      idempotencyKey: "idem-key-123456",
    });

    expect(result.isIdempotentReplay).toBe(false);
    expect(result.data.status).toBe(ReservationStatus.CONFIRMED);
    expect(result.data.totalAmount).toBe(2_700_000);
    expect(result.data.paymentStatusLabel).toBe("Thanh toán tại quầy khi nhận phòng");
    expect(result.data.lookupToken).toBeTruthy();
    expect(channexSync.triggerAvailabilitySync).toHaveBeenCalled();
    expect(createdPayloads[0].roomId).toBeNull();
    expect(createdPayloads[0].bookingChannel).toBe("VIETSAGE_BOOKING");
    expect(createdPayloads[0].chargeLines.create).toHaveLength(2);
    expect(Number(createdPayloads[0].chargeLines.create[0].totalSnapshot)).toBe(1_200_000);
    expect(Number(createdPayloads[0].chargeLines.create[1].totalSnapshot)).toBe(1_500_000);
    expect(allocationService.allocateRoom).not.toHaveBeenCalled();
  });

  it("creates ARRIVAL_READY reservation and calls allocateRoom when autoAssignRoom=true", async () => {
    const createdPayloads: any[] = [];
    const tx = {
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      reservation: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async (args: any) => {
          createdPayloads.push(args.data);
          return {
            id: "res-2",
            ...args.data,
            room: { roomNumber: "101", floor: "1" },
            chargeLines: args.data.chargeLines.create,
            createdAt: new Date(),
          };
        }),
      },
    };

    const prisma: any = {
      reservation: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      hotelDirectBookingConfig: {
        findFirst: jest.fn().mockResolvedValue(buildConfig({ autoAssignRoom: true })),
      },
      roomType: {
        findFirst: jest.fn().mockResolvedValue({
          id: "rt-1",
          name: "Deluxe",
          normalizedKey: "deluxe",
          basePrice: 1_000_000,
          maxOccupancy: 2,
        }),
      },
      hotelConfirmationTemplate: {
        findUnique: jest.fn().mockResolvedValue(buildTemplate()),
      },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };

    const ariCoreService: any = {
      getInventoryGrid: jest.fn().mockResolvedValue({
        roomTypes: [
          {
            roomType: "Deluxe",
            days: [
              {
                date: tomorrow,
                availableRooms: 2,
                rate: 1_000_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
              {
                date: addDaysYmd(tomorrow, 1),
                availableRooms: 2,
                rate: 1_000_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
              {
                date: checkOut,
                availableRooms: 2,
                rate: 1_000_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
            ],
          },
        ],
      }),
    };

    const allocationService: any = {
      allocateRoom: jest.fn().mockResolvedValue({
        roomId: "room-101",
        roomNumber: "101",
        status: RoomStatus.AVAILABLE,
      }),
    };

    const service = new DirectBookingPublicService(prisma, ariCoreService, allocationService);

    const result = await service.createReservation({
      slug: "grand-saigon",
      roomTypeId: "rt-1",
      checkInDate: tomorrow,
      checkOutDate: checkOut,
      roomsCount: 1,
      guestName: "Trần Thị B",
      guestPhone: "0909998887",
      guestEmail: "b@example.com",
      guestCount: 2,
      idempotencyKey: "idem-key-999999",
    });

    expect(allocationService.allocateRoom).toHaveBeenCalledTimes(1);
    expect(result.data.status).toBe(ReservationStatus.ARRIVAL_READY);
    expect(result.data.assignedRooms[0].roomNumber).toBe("101");
    expect(createdPayloads[0].roomId).toBe("room-101");
  });

  it("rejects honeypot submissions with BadRequestException", async () => {
    const service = new DirectBookingPublicService({} as any, {} as any, {} as any);
    await expect(
      service.createReservation({
        slug: "grand-saigon",
        roomTypeId: "rt-1",
        checkInDate: tomorrow,
        checkOutDate: checkOut,
        roomsCount: 1,
        guestName: "Bot",
        guestPhone: "0901234567",
        guestEmail: "bot@example.com",
        guestCount: 2,
        website: "https://spam.example",
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("rejects ONLINE_FULL paymentMode when DIRECT_BOOKING_STRIPE_ENABLED=false", async () => {
    const mgmt = new DirectBookingManagementService({} as any);
    await expect(mgmt.updateHotelConfig("hotel-1", { paymentMode: "ONLINE_FULL" })).rejects.toThrow(
      BadRequestException,
    );
  });

  it("prevents enumeration leak on lookup with wrong contact", async () => {
    const prisma: any = {
      reservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "res-1",
            hotelId: "hotel-1",
            reservationCode: "VSB-123",
            guestPhone: "0901234567",
            guestEmail: "real@example.com",
            lookupTokenHash: "00".repeat(32),
            hotel: { name: "Grand Saigon", directBookingConfig: buildConfig() },
          },
        ]),
      },
    };
    const service = new DirectBookingPublicService(prisma, {} as any, {} as any);
    await expect(
      service.lookup({ bookingCode: "VSB-123", contact: "wrong@example.com" }),
    ).rejects.toThrow(NotFoundException);
  });

  it("creates multi-room-type booking with only guestName & guestPhone (no guestEmail) and auto-assigns distinct rooms", async () => {
    const createdPayloads: any[] = [];
    const lockCalls: any[] = [];
    const tx = {
      $executeRawUnsafe: jest.fn().mockImplementation(async (...args: any[]) => {
        lockCalls.push(args);
        return 1;
      }),
      reservation: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async (args: any) => {
          createdPayloads.push(args.data);
          return {
            id: `res-${createdPayloads.length}`,
            ...args.data,
            room: { roomNumber: `10${createdPayloads.length}`, floor: "1" },
            roomType: {
              id: args.data.roomTypeId,
              name: args.data.roomTypeSnapshot,
            },
            chargeLines: args.data.chargeLines.create.map((l: any, idx: number) => ({
              id: `cl-${createdPayloads.length}-${idx}`,
              ...l,
            })),
            createdAt: new Date(),
          };
        }),
      },
    };

    const prisma: any = {
      reservation: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      hotelDirectBookingConfig: {
        findFirst: jest.fn().mockResolvedValue(buildConfig({ autoAssignRoom: true })),
      },
      roomType: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "rt-b",
            name: "VIP Master",
            normalizedKey: "vip-master",
            basePrice: 800_000,
            maxOccupancy: 2,
          },
          {
            id: "rt-a",
            name: "Deluxe Twin",
            normalizedKey: "deluxe-twin",
            basePrice: 500_000,
            maxOccupancy: 2,
          },
        ]),
      },
      hotelConfirmationTemplate: {
        findUnique: jest.fn().mockResolvedValue(buildTemplate()),
      },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };

    const ariCoreService: any = {
      getInventoryGrid: jest.fn().mockResolvedValue({
        roomTypes: [
          {
            roomType: "VIP Master",
            days: [
              {
                date: tomorrow,
                availableRooms: 2,
                rate: 800_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
              {
                date: addDaysYmd(tomorrow, 1),
                availableRooms: 2,
                rate: 800_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
              {
                date: checkOut,
                availableRooms: 2,
                rate: 800_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
            ],
          },
          {
            roomType: "Deluxe Twin",
            days: [
              {
                date: tomorrow,
                availableRooms: 3,
                rate: 500_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
              {
                date: addDaysYmd(tomorrow, 1),
                availableRooms: 3,
                rate: 500_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
              {
                date: checkOut,
                availableRooms: 3,
                rate: 500_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
            ],
          },
        ],
      }),
    };

    let allocIdx = 0;
    const allocationService: any = {
      allocateRoom: jest.fn().mockImplementation(async () => {
        allocIdx += 1;
        return {
          roomId: `room-${allocIdx}`,
          roomNumber: `10${allocIdx}`,
          status: RoomStatus.AVAILABLE,
        };
      }),
    };

    const service = new DirectBookingPublicService(prisma, ariCoreService, allocationService);
    const result = await service.createReservation({
      slug: "grand-saigon",
      checkInDate: tomorrow,
      checkOutDate: checkOut,
      items: [
        { roomTypeId: "rt-b", roomsCount: 2 },
        { roomTypeId: "rt-a", roomsCount: 1 },
      ],
      guestName: "Nguyễn Minh Anh",
      guestPhone: "+84 901 234 567",
      guestCount: 5,
      idempotencyKey: "multi-rt-idem-1",
    });

    // Deterministic sorted advisory lock order: rt-a before rt-b
    expect(lockCalls.map((c) => c[2])).toEqual(["rt-a", "rt-b"]);
    expect(createdPayloads).toHaveLength(3);
    expect(createdPayloads[0].guestPhone).toBe("0901234567");
    expect(createdPayloads[0].guestEmail).toBeNull();
    expect(createdPayloads[0].groupCode).toBeTruthy();
    expect(new Set(createdPayloads.map((p) => p.groupCode)).size).toBe(1);
    expect(result.data.roomsCount).toBe(3);
    expect(result.data.totalAmount).toBe(2 * 1_600_000 + 1_000_000);
    expect(result.data.roomItems).toHaveLength(2);
    expect(result.data.assignedRooms.map((r) => r.roomTypeName)).toEqual([
      "VIP Master",
      "VIP Master",
      "Deluxe Twin",
    ]);
  });

  it("supports phone-first lookup without deduplication and prioritizes nearest upcoming date", async () => {
    const farFutureIn = addDaysYmd(todayYmd(VIETNAM_TIME_ZONE), 14);
    const farFutureOut = addDaysYmd(farFutureIn, 2);
    const nearIn = addDaysYmd(todayYmd(VIETNAM_TIME_ZONE), 1);
    const nearOut = addDaysYmd(nearIn, 1);
    const pastIn = addDaysYmd(todayYmd(VIETNAM_TIME_ZONE), -5);
    const pastOut = addDaysYmd(pastIn, 1);

    const buildResRow = (overrides: Record<string, unknown>) => ({
      id: "res-x",
      hotelId: "hotel-1",
      roomId: null,
      roomTypeId: "rt-1",
      roomTypeSnapshot: "Deluxe",
      reservationCode: "VSB-X",
      groupCode: null,
      guestDisplayName: "Lê Văn C",
      guestPhone: "0901234567",
      guestEmail: null,
      bookingChannel: "VIETSAGE_BOOKING",
      lookupTokenHash: null,
      status: ReservationStatus.CONFIRMED,
      plannedCheckInAt: new Date(`${nearIn}T07:00:00.000Z`),
      plannedCheckOutAt: new Date(`${nearOut}T05:00:00.000Z`),
      guestCount: 2,
      notes: null,
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
      room: null,
      roomType: { id: "rt-1", name: "Deluxe" },
      stay: null,
      chargeLines: [
        {
          lineType: "ROOM_NIGHT",
          serviceDate: new Date(`${nearIn}T00:00:00.000Z`),
          unitPriceSnapshot: 800_000,
          totalSnapshot: 800_000,
        },
      ],
      hotel: {
        id: "hotel-1",
        name: "Grand Saigon",
        province: "TP.HCM",
        area: "Quận 1",
        directBookingConfig: buildConfig(),
        confirmationTemplate: buildTemplate(),
      },
      ...overrides,
    });

    const prisma: any = {
      reservation: {
        findMany: jest.fn().mockResolvedValue([
          // Far future order
          buildResRow({
            id: "res-far",
            reservationCode: "VSB-FAR",
            plannedCheckInAt: new Date(`${farFutureIn}T07:00:00.000Z`),
            plannedCheckOutAt: new Date(`${farFutureOut}T05:00:00.000Z`),
            createdAt: new Date("2026-12-06T10:00:00.000Z"),
          }),
          // Cancelled past order
          buildResRow({
            id: "res-past",
            reservationCode: "VSB-PAST",
            status: ReservationStatus.CANCELLED,
            plannedCheckInAt: new Date(`${pastIn}T07:00:00.000Z`),
            plannedCheckOutAt: new Date(`${pastOut}T05:00:00.000Z`),
          }),
          // Two distinct active orders on the same near date (must NOT be deduplicated!)
          buildResRow({
            id: "res-near-1",
            reservationCode: "VSB-NEAR-1",
            createdAt: new Date("2026-12-05T08:00:00.000Z"),
          }),
          buildResRow({
            id: "res-near-2",
            reservationCode: "VSB-NEAR-2",
            createdAt: new Date("2026-12-06T08:00:00.000Z"),
          }),
        ]),
      },
    };

    const service = new DirectBookingPublicService(prisma, {} as any, {} as any);
    const res = await service.lookup({ contact: "+84 901 234 567" });

    // All 4 distinct bookings preserved (no deduplication!)
    expect(res.items).toHaveLength(4);
    expect(res.items.map((item) => item.bookingCode)).toEqual([
      "VSB-NEAR-2",
      "VSB-NEAR-1",
      "VSB-FAR",
      "VSB-PAST",
    ]);
    expect(res.items[0].isNearestUpcoming).toBe(true);

    await expect(service.lookup({ contact: "090" })).rejects.toThrow(BadRequestException);
  });

  it("marks sold-out and stop-sell room types in getHotelBySlug without hiding rooms for multi-room guest counts", async () => {
    const prisma: any = {
      hotelDirectBookingConfig: {
        findFirst: jest.fn().mockResolvedValue(buildConfig()),
      },
      hotelConfirmationTemplate: {
        findUnique: jest.fn().mockResolvedValue(buildTemplate()),
      },
      roomType: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "rt-avail",
            name: "Deluxe",
            normalizedKey: "deluxe",
            basePrice: 800_000,
            maxOccupancy: 2,
            description: null,
            areaSqm: 28,
            bedType: "Queen",
            bedCount: 1,
            hasSeaView: false,
            amenities: [],
            images: [],
            rooms: [{ id: "r1" }, { id: "r2" }],
          },
          {
            id: "rt-sold",
            name: "Suite",
            normalizedKey: "suite",
            basePrice: 1_500_000,
            maxOccupancy: 2,
            description: null,
            areaSqm: 45,
            bedType: "King",
            bedCount: 1,
            hasSeaView: true,
            amenities: [],
            images: [],
            rooms: [{ id: "r3" }],
          },
        ]),
      },
    };

    const ariCoreService: any = {
      getInventoryGrid: jest.fn().mockResolvedValue({
        roomTypes: [
          {
            roomType: "Deluxe",
            days: [
              {
                date: tomorrow,
                availableRooms: 2,
                rate: 800_000,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
              },
              {
                date: addDaysYmd(tomorrow, 1),
                availableRooms: 2,
                rate: 800_000,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
              },
            ],
          },
          {
            roomType: "Suite",
            days: [
              {
                date: tomorrow,
                availableRooms: 0,
                rate: 1_500_000,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
              },
              {
                date: addDaysYmd(tomorrow, 1),
                availableRooms: 1,
                rate: 1_500_000,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
              },
            ],
          },
        ],
      }),
    };

    const service = new DirectBookingPublicService(prisma, ariCoreService, {} as any);
    const detail = await service.getHotelBySlug("grand-saigon", {
      checkInDate: tomorrow,
      checkOutDate: checkOut,
      guests: 4,
    });

    expect(detail.roomTypes).toHaveLength(2);
    expect(detail.roomTypes[0]).toMatchObject({
      id: "rt-avail",
      availableRooms: 2,
      isSoldOut: false,
      isBookable: true,
    });
    expect(detail.roomTypes[1]).toMatchObject({
      id: "rt-sold",
      availableRooms: 0,
      isSoldOut: true,
      isBookable: false,
      unavailableReason: "Hết phòng",
    });
  });

  it("includes all 3 online room types (including capacity 1 for guests=2) and counts unlinked normalized rooms", async () => {
    const prisma: any = {
      hotelDirectBookingConfig: {
        findFirst: jest.fn().mockResolvedValue(buildConfig()),
      },
      hotelConfirmationTemplate: {
        findUnique: jest.fn().mockResolvedValue(buildTemplate()),
      },
      roomType: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "rt-don",
            name: "Đơn",
            normalizedKey: "đơn",
            basePrice: 400_000,
            maxOccupancy: 1,
            description: null,
            areaSqm: 18,
            bedType: "Single",
            bedCount: 1,
            hasSeaView: false,
            amenities: [],
            images: [],
            rooms: [{ id: "r1" }],
          },
          {
            id: "rt-doi",
            name: "Đôi",
            normalizedKey: "đôi",
            basePrice: 500_000,
            maxOccupancy: 2,
            description: null,
            areaSqm: 25,
            bedType: "Double",
            bedCount: 1,
            hasSeaView: false,
            amenities: [],
            images: [],
            rooms: [],
          },
          {
            id: "rt-vip",
            name: "VIP Master",
            normalizedKey: "vip master",
            basePrice: 800_000,
            maxOccupancy: null,
            description: null,
            areaSqm: 40,
            bedType: "King",
            bedCount: 1,
            hasSeaView: true,
            amenities: [],
            images: [],
            rooms: [{ id: "r4" }],
          },
        ]),
      },
      room: {
        findMany: jest.fn().mockResolvedValue([{ type: "Đôi" }, { type: "Đôi" }, { type: "Đôi" }]),
      },
    };

    const service = new DirectBookingPublicService(prisma, {} as any, {} as any);
    const detail = await service.getHotelBySlug("a21-hotel", { guests: 2 });

    expect(detail.roomTypes).toHaveLength(3);
    expect(detail.roomTypes.map((rt) => rt.name)).toEqual(["Đơn", "Đôi", "VIP Master"]);
    expect(detail.roomTypes[0].maxOccupancy).toBe(1);
    expect(detail.roomTypes[1].physicalRoomsCount).toBe(3);
    expect(detail.roomTypes[2].maxOccupancy).toBe(2);
  });

  it("uploads, reads, scopes, and cleans up hotel and room-type images on VPS disk", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "vietsage-media-test-"));
    try {
      const storage = new LocalDiskMediaStorageService({ rootDir: tempDir });
      const prisma: any = {
        hotel: {
          findUnique: jest.fn().mockResolvedValue({ id: "hotel-1" }),
        },
        roomType: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ id: "rt-1", normalizedKey: "deluxe", images: [] }),
        },
      };
      const mgmt = new DirectBookingManagementService(prisma, storage);

      // Minimal valid 1x1 PNG bytes
      const pngBytes = Buffer.from(
        "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
        "hex",
      );

      const heroUpload = await mgmt.uploadHotelMedia("hotel-1", {
        scope: "hotel",
        mimeType: "image/png",
        dataBase64: pngBytes.toString("base64"),
      });

      expect(heroUpload.url).toMatch(
        /^\/api\/v1\/public\/booking\/media\/hotels\/hotel-1\/hero\/[a-f0-9-]+\.png$/,
      );
      const heroKey = extractHotelMediaKeyFromUrl("hotel-1", heroUpload.url);
      expect(heroKey).toBeTruthy();
      expect(extractHotelMediaKeyFromUrl("other-hotel", heroUpload.url)).toBeNull();

      const stored = await storage.readImage(heroKey!);
      expect(stored?.mimeType).toBe("image/png");
      expect(stored?.sizeBytes).toBe(pngBytes.length);

      await expect(
        mgmt.uploadHotelMedia("hotel-1", {
          scope: "hotel",
          mimeType: "image/png",
          dataBase64: Buffer.from("not-a-valid-png-file-123456").toString("base64"),
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(mgmt.deleteHotelMedia("other-hotel", { url: heroUpload.url })).rejects.toThrow(
        BadRequestException,
      );

      await mgmt.deleteHotelMedia("hotel-1", { url: heroUpload.url });
      await expect(storage.readImage(heroKey!)).resolves.toBeNull();

      expect(
        buildHotelMediaKey({
          hotelId: "hotel-1",
          scope: "room-type",
          roomTypeId: "rt-1",
          mimeType: "image/jpeg",
        }),
      ).toMatch(/^hotels\/hotel-1\/room-types\/rt-1\/[a-f0-9-]+\.jpg$/);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("excludes RoomStatus.BLOCKED rooms from sellable storefront inventory and rejects staggered future RoomBlocks on multi-night bookings", async () => {
    const checkIn = tomorrow;
    const twoNightOut = addDaysYmd(tomorrow, 2);
    const tx = {
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      room: {
        findMany: jest.fn().mockResolvedValue([
          { id: "room-101", roomTypeId: "rt-1", type: "Deluxe" },
          { id: "room-102", roomTypeId: "rt-1", type: "Deluxe" },
        ]),
      },
      reservation: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
      },
      guestStay: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      roomBlock: {
        // room-101 blocked on night 1, room-102 blocked on night 2 -> 0 rooms continuously free for 2 nights
        findMany: jest.fn().mockResolvedValue([{ roomId: "room-101" }, { roomId: "room-102" }]),
      },
    };

    const roomWhereArgs: any[] = [];
    const prisma: any = {
      reservation: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      hotelDirectBookingConfig: {
        findFirst: jest.fn().mockResolvedValue(buildConfig({ autoAssignRoom: false })),
      },
      roomType: {
        findMany: jest.fn().mockImplementation(async (args: any) => {
          if (args?.include?.rooms?.where) {
            roomWhereArgs.push(args.include.rooms.where);
          }
          return [
            {
              id: "rt-1",
              name: "Deluxe",
              normalizedKey: "deluxe",
              basePrice: 1_200_000,
              maxOccupancy: 2,
              rooms: [],
            },
          ];
        }),
        findFirst: jest.fn().mockResolvedValue({
          id: "rt-1",
          name: "Deluxe",
          normalizedKey: "deluxe",
          basePrice: 1_200_000,
          maxOccupancy: 2,
        }),
      },
      room: {
        findMany: jest.fn().mockImplementation(async (args: any) => {
          roomWhereArgs.push(args.where);
          return [];
        }),
      },
      hotelConfirmationTemplate: {
        findUnique: jest.fn().mockResolvedValue(buildTemplate()),
      },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };

    const ariCoreService: any = {
      getInventoryGrid: jest.fn().mockResolvedValue({
        roomTypes: [
          {
            roomType: "Deluxe",
            days: [
              {
                date: checkIn,
                availableRooms: 1,
                rate: 1_200_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
              {
                date: addDaysYmd(checkIn, 1),
                availableRooms: 1,
                rate: 1_200_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
            ],
          },
        ],
      }),
    };

    const service = new DirectBookingPublicService(prisma, ariCoreService, {
      allocateRoom: jest.fn(),
    } as any);

    const hotelDetail = await service.getHotelBySlug("grand-saigon", {});
    expect(hotelDetail.roomTypes).toHaveLength(0);
    for (const where of roomWhereArgs) {
      expect(where.status.notIn).toContain(RoomStatus.BLOCKED);
    }

    await expect(
      service.createReservation({
        slug: "grand-saigon",
        roomTypeId: "rt-1",
        checkInDate: checkIn,
        checkOutDate: twoNightOut,
        roomsCount: 1,
        guestName: "Lê Thị B",
        guestPhone: "0909888777",
        guestCount: 2,
      }),
    ).rejects.toThrow(new ConflictException("ROOM_NOT_AVAILABLE"));
  });

  it("confirmSePay uses PK code lookup, atomically claims hold, re-allocates on conflict, creates ReservationGroup for multi-room, and emits roomNumber + paidAmount", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSepayEnv = process.env.SEPAY_ENV;
    process.env.NODE_ENV = "test";
    process.env.SEPAY_ENV = "sandbox";

    const emitSpy = jest
      .spyOn(RequestRealtimeEmitter, "emitChannelBookingCreated")
      .mockImplementation(() => {});

    try {
      const createdAt = new Date(Date.now() - 30_000);
      const expiresAt = new Date(Date.now() + 10 * 60_000);
      const hold = {
        code: "VSB-261223-AB12",
        hotelId: "hotel-1",
        environment: "sandbox",
        status: "PENDING",
        idempotencyKey: "idem-hold-1",
        lookupTokenHash: "hash-1",
        guestPhone: "0901234567",
        guestEmail: null,
        checkInAt: new Date("2026-12-23T07:00:00.000Z"),
        checkOutAt: new Date("2026-12-24T05:00:00.000Z"),
        createdAt,
        expiresAt,
        totalAmount: 2_000_000,
        depositAmount: 600_000,
        depositPercent: 30,
        bankCode: "ACB",
        accountNumber: "8747311",
        accountName: "VIETSAGE",
        reference: null,
        rooms: [
          { roomTypeId: "rt-1", roomId: "room-101" },
          { roomTypeId: "rt-1", roomId: "room-102" },
        ],
        snapshot: {
          autoAssignRoom: true,
          guestName: "Nguyễn Văn C",
          guestCount: 3,
          nightsCount: 1,
          totalRoomsCount: 2,
          notes: "Tầng cao",
          itemQuotes: [
            {
              roomType: { id: "rt-1", name: "Deluxe", normalizedKey: "deluxe" },
              roomsCount: 2,
              perRoomTotal: 1_000_000,
              subtotalAmount: 2_000_000,
              nightlyBreakdown: [{ date: "2026-12-23", unitRate: 1_000_000 }],
            },
          ],
        },
      };

      const createdReservations: any[] = [];
      const createdPayments: any[] = [];
      let reservationSeq = 0;

      const tx: any = {
        $executeRawUnsafe: jest.fn().mockResolvedValue(1),
        sePayEvent: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({}),
        },
        directBookingHold: {
          findFirst: jest.fn().mockResolvedValue(hold),
          findMany: jest.fn(() => {
            throw new Error("Should not full-scan DirectBookingHold");
          }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        reservationGroup: {
          upsert: jest.fn().mockResolvedValue({ id: "grp-1" }),
        },
        reservation: {
          findMany: jest.fn().mockResolvedValue([]),
          create: jest.fn(async ({ data }: any) => {
            reservationSeq += 1;
            const row = {
              id: `res-${reservationSeq}`,
              ...data,
              room:
                data.roomId === "room-103"
                  ? { roomNumber: "103", floor: "1" }
                  : data.roomId === "room-102"
                    ? { roomNumber: "102", floor: "1" }
                    : null,
              roomType: { id: "rt-1", name: "Deluxe" },
              chargeLines: [],
            };
            createdReservations.push(row);
            return row;
          }),
        },
        bookingPayment: {
          create: jest.fn(async ({ data }: any) => {
            createdPayments.push(data);
            return data;
          }),
        },
      };

      const prisma: any = {
        $transaction: jest.fn(async (cb: any) => cb(tx)),
      };

      // Simulate room-101 taken by walk-in -> manual fails with ConflictException -> auto fallback returns room-103
      const allocateRoom = jest.fn(async (_tx: any, input: any) => {
        if (input.mode === "manual" && input.requestedRoomId === "room-101") {
          throw new ConflictException("ROOM_RESERVATION_OVERLAP");
        }
        if (input.mode === "auto") {
          return { roomId: "room-103", roomNumber: "103", floor: "1" };
        }
        return { roomId: input.requestedRoomId, roomNumber: "102", floor: "1" };
      });

      const service = new DirectBookingPublicService(prisma, {} as any, { allocateRoom } as any);

      const ok = await service.confirmSePay({
        code: "VSB261223AB12",
        amount: 600_000,
        receivedAt: new Date(),
        bank: "ACB",
        account: "8747311",
        eventId: "sandbox:webhook:999",
        reference: "FT123456",
      });

      expect(ok).toBe(true);
      expect(tx.directBookingHold.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            environment: "sandbox",
            code: { in: expect.arrayContaining(["VSB261223AB12", "VSB-261223-AB12"]) },
          },
        }),
      );
      expect(tx.directBookingHold.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.reservationGroup.upsert).toHaveBeenCalledTimes(1);
      expect(createdReservations).toHaveLength(2);
      expect(createdReservations[0].roomId).toBe("room-103");
      expect(createdReservations[1].roomId).toBe("room-102");
      expect(createdReservations[0].groupId).toBe("grp-1");
      expect(createdReservations[0].guestCount).toBe(2);
      expect(createdReservations[1].guestCount).toBe(1);
      expect(createdPayments.reduce((s, p) => s + Number(p.receivedAmount), 0)).toBe(600_000);

      await new Promise((resolve) => setImmediate(resolve));
      expect(emitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          hotelId: "hotel-1",
          reservationCode: "VSB-261223-AB12",
          roomNumber: "103, 102",
          depositAmount: 600_000,
          paidAmount: 600_000,
        }),
      );
    } finally {
      emitSpy.mockRestore();
      process.env.NODE_ENV = prevNodeEnv;
      process.env.SEPAY_ENV = prevSepayEnv;
    }
  });

  it("routes a late SePay transfer to review without confirming an expired hold", async () => {
    const previousSepayEnv = process.env.SEPAY_ENV;
    process.env.SEPAY_ENV = "sandbox";
    const eventCreate = jest.fn().mockResolvedValue({});
    const expiredHold = {
      code: "VSB-261223-LATE",
      status: "EXPIRED",
      environment: "sandbox",
      createdAt: new Date(Date.now() - 20 * 60_000),
      expiresAt: new Date(Date.now() - 10 * 60_000),
      depositAmount: 300_000,
      bankCode: "ACB",
      accountNumber: "8747311",
    };
    const tx: any = {
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      sePayEvent: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: eventCreate,
      },
      directBookingHold: {
        findFirst: jest.fn().mockResolvedValue(expiredHold),
      },
    };
    const service = new DirectBookingPublicService(
      { $transaction: jest.fn(async (callback: any) => callback(tx)) } as any,
      {} as any,
      {} as any,
    );

    const confirmed = await service.confirmSePay({
      code: "VSB-261223-LATE",
      amount: 300_000,
      receivedAt: new Date(),
      bank: "ACB",
      account: "8747311",
      eventId: "sandbox:webhook:late-1",
      reference: "FT-LATE-1",
    });

    expect(confirmed).toBe(false);
    try {
      expect(eventCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            code: "VSB-261223-LATE",
            reference: "FT-LATE-1",
            success: false,
          }),
        }),
      );
    } finally {
      process.env.SEPAY_ENV = previousSepayEnv;
    }
  });

  it("createReservation idempotent replay on PAID hold returns materialized reservation instead of CANCELLED", async () => {
    const prisma: any = {
      directBookingHold: {
        findUnique: jest.fn().mockResolvedValue({
          code: "VSB-261223-CD34",
          hotelId: "hotel-1",
          status: "PAID",
          depositPercent: 30,
          depositAmount: 300_000,
          environment: "sandbox",
          hotel: {
            id: "hotel-1",
            name: "Grand Saigon",
            province: "TP.HCM",
            area: "Quận 1",
            hotlinePhone: "0281234567",
            directBookingConfig: {
              hotelId: "hotel-1",
              slug: "grand-saigon",
              paymentMode: "BANK_DEPOSIT",
            },
            confirmationTemplate: { title: "PHIẾU XÁC NHẬN ĐẶT PHÒNG" },
          },
        }),
      },
      hotelConfirmationTemplate: {
        findUnique: jest.fn().mockResolvedValue({ title: "PHIẾU XÁC NHẬN ĐẶT PHÒNG" }),
      },
      reservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "res-paid-1",
            hotelId: "hotel-1",
            reservationCode: "VSB-261223-CD34",
            groupCode: null,
            status: ReservationStatus.ARRIVAL_READY,
            guestDisplayName: "Trần Văn D",
            guestPhone: "0901112223",
            guestEmail: null,
            guestCount: 2,
            plannedCheckInAt: new Date("2026-12-23T07:00:00.000Z"),
            plannedCheckOutAt: new Date("2026-12-24T05:00:00.000Z"),
            createdAt: new Date(),
            room: { roomNumber: "201", floor: "2" },
            roomType: { id: "rt-1", name: "Deluxe" },
            chargeLines: [
              {
                lineType: "ROOM_NIGHT",
                serviceDate: new Date("2026-12-23T00:00:00.000Z"),
                unitPriceSnapshot: 1_000_000,
                totalSnapshot: 1_000_000,
              },
            ],
          },
        ]),
      },
    };

    const service = new DirectBookingPublicService(prisma, {} as any, {} as any);
    const res = await service.createReservation(
      {
        slug: "grand-saigon",
        roomTypeId: "rt-1",
        checkInDate: "2026-12-23",
        checkOutDate: "2026-12-24",
        roomsCount: 1,
        guestName: "Trần Văn D",
        guestPhone: "0901112223",
        guestCount: 2,
      },
      "idem-paid-replay",
    );

    expect(res.isIdempotentReplay).toBe(true);
    expect(res.data.status).toBe(ReservationStatus.ARRIVAL_READY);
    expect(res.data.paidAmount).toBe(300_000);
    expect(res.data.assignedRooms[0]?.roomNumber).toBe("201");
  });

  it("blocks ONLINE_FULL from falling through into immediate reservation creation/hotel notification", async () => {
    const checkIn = addDaysYmd(todayYmd(VIETNAM_TIME_ZONE), 2);
    const checkOut = addDaysYmd(checkIn, 1);

    const prisma: any = {
      directBookingHold: { findUnique: jest.fn().mockResolvedValue(null) },
      reservation: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() },
      hotelDirectBookingConfig: {
        findFirst: jest.fn().mockResolvedValue({
          hotelId: "hotel-1",
          slug: "grand-saigon",
          isPublished: true,
          autoAssignRoom: true,
          paymentMode: "ONLINE_FULL",
          hotel: {
            id: "hotel-1",
            name: "Grand Saigon",
            province: "TP.HCM",
            area: "Q1",
            hotlinePhone: null,
          },
        }),
      },
      roomType: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: "rt-1", name: "Deluxe", basePrice: 1_000_000, maxOccupancy: 2 },
          ]),
      },
    };
    const ariCoreService: any = {
      getInventoryGrid: jest.fn().mockResolvedValue({
        roomTypes: [
          {
            roomType: "Deluxe",
            days: [
              {
                date: checkIn,
                availableRooms: 2,
                rate: 1_000_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
            ],
          },
        ],
      }),
    };

    const service = new DirectBookingPublicService(prisma, ariCoreService, {} as any);
    await expect(
      service.createReservation({
        slug: "grand-saigon",
        roomTypeId: "rt-1",
        checkInDate: checkIn,
        checkOutDate: checkOut,
        roomsCount: 1,
        guestName: "Khách Test",
        guestPhone: "0901234567",
        guestCount: 2,
      }),
    ).rejects.toThrow(new ConflictException("ONLINE_FULL_PAYMENT_NOT_SUPPORTED"));
    expect(prisma.reservation.create).not.toHaveBeenCalled();
  });

  it("blocks self-cancellation of a PAID bank-deposit booking via cancelByCode", async () => {
    const prisma: any = {
      directBookingHold: {
        findFirst: jest.fn().mockResolvedValue({
          code: "VSB-261223-EF56",
          hotelId: "hotel-1",
          status: "PAID",
          guestPhone: "0901234567",
          guestEmail: null,
          lookupTokenHash: "hash-x",
          rooms: [],
          hotel: { directBookingConfig: {}, confirmationTemplate: {} },
        }),
      },
      reservation: { updateMany: jest.fn() },
    };

    const service = new DirectBookingPublicService(prisma, {} as any, {} as any);
    await expect(
      service.cancelByCode("VSB-261223-EF56", { contact: "0901234567" }),
    ).rejects.toThrow(new ConflictException("PAID_BOOKING_CANNOT_SELF_CANCEL"));
    expect(prisma.reservation.updateMany).not.toHaveBeenCalled();
  });

  it("supports guest-selectable 30% and 100% milestones on quote and rejects unsupported percent", async () => {
    const prevSepayEnv = process.env.SEPAY_ENV;
    process.env.SEPAY_ENV = "sandbox";
    const checkIn = tomorrow;
    const checkOutDate = addDaysYmd(tomorrow, 1);
    const prisma: any = {
      hotelDirectBookingConfig: {
        findFirst: jest.fn().mockResolvedValue(buildConfig({ paymentMode: "BANK_DEPOSIT" })),
      },
      directBookingPolicy: {
        findUnique: jest.fn().mockResolvedValue({
          id: "sandbox",
          depositPercent: 30,
          holdMinutes: 15,
          bankCode: "MBBANK",
          accountNumber: "0123456789",
          accountName: "VIETSAGE",
          updatedBy: "admin-1",
        }),
      },
      roomType: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "rt-1",
            hotelId: "hotel-1",
            name: "Deluxe",
            normalizedKey: "deluxe",
            isListedOnline: true,
            basePrice: 1_000_000,
            maxOccupancy: 2,
          },
        ]),
      },
    };
    const ariCoreService: any = {
      getInventoryGrid: jest.fn().mockResolvedValue({
        roomTypes: [
          {
            roomType: "Deluxe",
            days: [
              {
                date: checkIn,
                availableRooms: 2,
                rate: 1_000_000,
                ratePlanCode: "STANDARD",
                minStayArrival: 1,
                minStayThrough: 1,
                maxStay: 0,
                stopSell: false,
                closedToArrival: false,
                closedToDeparture: false,
              },
            ],
          },
        ],
      }),
    };

    const service = new DirectBookingPublicService(prisma, ariCoreService, {} as any);

    const q30 = await service.quote({
      slug: "grand-saigon",
      roomTypeId: "rt-1",
      checkInDate: checkIn,
      checkOutDate,
      roomsCount: 1,
      depositPercent: 30,
    });
    expect(q30.depositPercent).toBe(30);
    expect(q30.depositAmount).toBe(300_000);
    expect(q30.depositOptions).toEqual([30, 100]);

    const q100 = await service.quote({
      slug: "grand-saigon",
      roomTypeId: "rt-1",
      checkInDate: checkIn,
      checkOutDate,
      roomsCount: 1,
      depositPercent: 100,
    });
    expect(q100.depositPercent).toBe(100);
    expect(q100.depositAmount).toBe(1_000_000);
    expect(q100.depositOptions).toEqual([30, 100]);

    await expect(
      service.quote({
        slug: "grand-saigon",
        roomTypeId: "rt-1",
        checkInDate: checkIn,
        checkOutDate,
        roomsCount: 1,
        depositPercent: 50,
      }),
    ).rejects.toThrow(new BadRequestException("INVALID_DEPOSIT_PERCENT"));
    process.env.SEPAY_ENV = prevSepayEnv;
  });

  it("allows Super Admin to batch-settle PAID holds directly without extra reconciliation status", async () => {
    const prevSepayEnv = process.env.SEPAY_ENV;
    process.env.SEPAY_ENV = "sandbox";
    const updateCalls: any[] = [];
    const prisma: any = {
      role: { findFirst: jest.fn().mockResolvedValue({ id: "role-super-admin" }) },
      $transaction: jest.fn(async (fn: any) =>
        fn({
          directBookingHold: {
            updateMany: jest.fn(async (args: any) => {
              updateCalls.push(args);
              return { count: 1 };
            }),
          },
        }),
      ),
    };

    const adminService = new DirectBookingAdminService(prisma);
    const result = await adminService.settle(
      { userId: "sa-1", roleId: "role-super-admin" },
      {
        hotelId: "hotel-1",
        environment: "sandbox",
        reference: "FT261222001",
        items: [
          { code: "VSB-261222-AA11", amount: 300_000 },
          { code: "VSB-261222-BB22", amount: 1_000_000 },
        ],
      },
    );

    expect(result).toEqual({ recorded: true, count: 2 });
    expect(updateCalls).toHaveLength(2);
    expect(updateCalls[0].data.settlementRef).toBe("FT261222001/VSB-261222-AA11");
    expect(updateCalls[1].data.settlementRef).toBe("FT261222001/VSB-261222-BB22");
    process.env.SEPAY_ENV = prevSepayEnv;
  });

  it("settles every pending PAID hold across hotels in one global payout", async () => {
    const prevSepayEnv = process.env.SEPAY_ENV;
    process.env.SEPAY_ENV = "sandbox";
    const updateCalls: any[] = [];
    const prisma: any = {
      role: { findFirst: jest.fn().mockResolvedValue({ id: "role-super-admin" }) },
      $transaction: jest.fn(async (fn: any) =>
        fn({
          directBookingHold: {
            findMany: jest.fn().mockResolvedValue([
              { hotelId: "hotel-1", code: "VSB-261222-AA11", depositAmount: 300_000 },
              { hotelId: "hotel-2", code: "VSB-261222-BB22", depositAmount: 1_000_000 },
            ]),
            updateMany: jest.fn(async (args: any) => {
              updateCalls.push(args);
              return { count: 1 };
            }),
          },
        }),
      ),
    };

    const result = await new DirectBookingAdminService(prisma).settle(
      { userId: "sa-1", roleId: "role-super-admin" },
      { all: true, environment: "sandbox", reference: "FT261222001" },
    );

    expect(result).toEqual({ recorded: true, count: 2 });
    expect(updateCalls.map((call) => call.where.hotelId)).toEqual(["hotel-1", "hotel-2"]);
    expect(updateCalls[1].data.settlementRef).toBe("FT261222001/VSB-261222-BB22");
    process.env.SEPAY_ENV = prevSepayEnv;
  });

  it("returns read-only VietSage collection ledger for hotel owner", async () => {
    const prevSepayEnv = process.env.SEPAY_ENV;
    process.env.SEPAY_ENV = "sandbox";
    const prisma: any = {
      directBookingHold: {
        aggregate: jest
          .fn()
          .mockResolvedValueOnce({ _sum: { depositAmount: 300_000 }, _count: { code: 1 } })
          .mockResolvedValueOnce({ _sum: { depositAmount: 1_000_000 }, _count: { code: 1 } }),
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue([
          {
            code: "VSB-261222-AA11",
            depositPercent: 30,
            depositAmount: 300_000,
            totalAmount: 1_000_000,
            guestPhone: "0901234567",
            checkInAt: new Date("2026-12-23T07:00:00Z"),
            checkOutAt: new Date("2026-12-24T05:00:00Z"),
            paidAt: new Date("2026-12-22T09:00:00Z"),
            reference: "SEPAY001",
            settledAt: null,
            settlementRef: null,
            snapshot: { guestName: "Nguyễn Văn A" },
          },
          {
            code: "VSB-261222-BB22",
            depositPercent: 100,
            depositAmount: 1_000_000,
            totalAmount: 1_000_000,
            guestPhone: "0909888777",
            checkInAt: new Date("2026-12-23T07:00:00Z"),
            checkOutAt: new Date("2026-12-24T05:00:00Z"),
            paidAt: new Date("2026-12-22T08:00:00Z"),
            reference: "SEPAY002",
            settledAt: new Date("2026-12-22T10:00:00Z"),
            settlementRef: "FT261222001",
            snapshot: { guestName: "Trần Thị B" },
          },
        ]),
      },
    };

    const mgmt = new DirectBookingManagementService(prisma);
    const res = await mgmt.listHotelDeposits("hotel-1", { status: "ALL", page: 1, limit: 20 });
    expect(res.summary).toEqual({
      totalCollected: 1_300_000,
      pendingPayout: 300_000,
      settledAmount: 1_000_000,
      pendingCount: 1,
      settledCount: 1,
    });
    expect(res.items[0].payoutStatus).toBe("PENDING_PAYOUT");
    expect(res.items[1].payoutStatus).toBe("SETTLED");
    process.env.SEPAY_ENV = prevSepayEnv;
  });

  it("builds standard VietQR QuickLink URL and Vietnam month UTC bounds", () => {
    const url = buildVietQrImageUrl({
      bankCode: "vcb",
      accountNumber: "1903686868",
      accountName: "GRAND SAIGON",
      amount: 570_000,
      description: "VSPAY261223ABCD",
    });
    expect(url).toContain("https://img.vietqr.io/image/VCB-1903686868-qr_only.png?");
    expect(url).toContain("amount=570000");
    expect(url).toContain("addInfo=VSPAY261223ABCD");
    expect(
      buildVietQrImageUrl({
        bankCode: "",
        accountNumber: "123",
        amount: 100_000,
        description: "TEST",
      }),
    ).toBeNull();

    const range = resolveVietnamMonthRange("2026-12");
    expect(range?.start.toISOString()).toBe("2026-11-30T17:00:00.000Z");
    expect(range?.end.toISOString()).toBe("2026-12-31T17:00:00.000Z");
  });

  it("allows hotel to create payout batch request and blocks when bank account is missing", async () => {
    const prevSepayEnv = process.env.SEPAY_ENV;
    process.env.SEPAY_ENV = "sandbox";

    const missingBankPrisma: any = {
      $transaction: jest.fn(async (fn: any) =>
        fn({
          hotelDirectBookingConfig: {
            findUnique: jest.fn().mockResolvedValue({
              payoutBankCode: null,
              payoutAccountNumber: null,
              payoutAccountName: null,
            }),
          },
        }),
      ),
    };
    await expect(
      new DirectBookingManagementService(missingBankPrisma).createHotelPayoutBatch(
        "hotel-1",
        "owner-1",
        {},
      ),
    ).rejects.toThrow(BadRequestException);

    const createdBatches: any[] = [];
    const claimedUpdates: any[] = [];
    const okPrisma: any = {
      $transaction: jest.fn(async (fn: any) =>
        fn({
          hotelDirectBookingConfig: {
            findUnique: jest.fn().mockResolvedValue({
              payoutBankCode: "VCB",
              payoutAccountNumber: "1234567890",
              payoutAccountName: "KHACH SAN MINH 123",
            }),
          },
          directBookingHold: {
            findMany: jest.fn().mockResolvedValue([
              { code: "VSB-261222-AA11", depositAmount: 300_000 },
              { code: "VSB-261222-BB22", depositAmount: 270_000 },
            ]),
            updateMany: jest.fn(async (args: any) => {
              claimedUpdates.push(args);
              return { count: 2 };
            }),
          },
          directBookingPayoutBatch: {
            create: jest.fn(async (args: any) => {
              const row = { id: "batch-1", requestedAt: new Date(), ...args.data };
              createdBatches.push(row);
              return row;
            }),
          },
        }),
      ),
    };

    const created = await new DirectBookingManagementService(okPrisma).createHotelPayoutBatch(
      "hotel-1",
      "owner-1",
      { note: "Rút đợt 1" },
    );
    expect(created.batch.status).toBe("REQUESTED");
    expect(created.batch.totalAmount).toBe(570_000);
    expect(created.batch.holdCount).toBe(2);
    expect(createdBatches[0].payoutBankCode).toBe("VCB");
    expect(claimedUpdates[0].data.payoutBatchId).toBe("batch-1");
    process.env.SEPAY_ENV = prevSepayEnv;
  });

  it("allows Super Admin to pay or cancel a requested payout batch without manual bank reference", async () => {
    const prevSepayEnv = process.env.SEPAY_ENV;
    process.env.SEPAY_ENV = "sandbox";

    const holdUpdates: any[] = [];
    const batchUpdates: any[] = [];
    const prisma: any = {
      role: { findFirst: jest.fn().mockResolvedValue({ id: "role-super-admin" }) },
      $transaction: jest.fn(async (fn: any) =>
        fn({
          directBookingPayoutBatch: {
            findFirst: jest.fn().mockResolvedValue({
              id: "batch-1",
              code: "VSPAY261223ABCD",
              hotelId: "hotel-1",
              environment: "sandbox",
              status: "REQUESTED",
              totalAmount: 570_000,
              holdCount: 2,
              note: null,
            }),
            update: jest.fn(async (args: any) => {
              batchUpdates.push(args);
              return args.data;
            }),
          },
          directBookingHold: {
            findMany: jest.fn().mockResolvedValue([
              { code: "VSB-261222-AA11", hotelId: "hotel-1", depositAmount: 300_000 },
              { code: "VSB-261222-BB22", hotelId: "hotel-1", depositAmount: 270_000 },
            ]),
            updateMany: jest.fn(async (args: any) => {
              holdUpdates.push(args);
              return { count: 1 };
            }),
          },
        }),
      ),
    };

    const adminService = new DirectBookingAdminService(prisma);
    const paid = await adminService.payPayoutBatch(
      { userId: "sa-1", roleId: "role-super-admin" },
      "batch-1",
      { environment: "sandbox" },
    );
    expect(paid).toEqual({
      recorded: true,
      batchId: "batch-1",
      batchCode: "VSPAY261223ABCD",
      count: 2,
      totalAmount: 570_000,
    });
    expect(holdUpdates[0].data.settlementRef).toBe("VSPAY261223ABCD/VSB-261222-AA11");
    expect(batchUpdates[0].data.status).toBe("PAID");

    const cancelled = await adminService.cancelPayoutBatch(
      { userId: "sa-1", roleId: "role-super-admin" },
      "batch-1",
      { environment: "sandbox", reason: "Sai số tài khoản" },
    );
    expect(cancelled.cancelled).toBe(true);
    expect(holdUpdates[2].data).toEqual({ payoutBatchId: null });
    expect(batchUpdates[1].data.status).toBe("CANCELLED");
    process.env.SEPAY_ENV = prevSepayEnv;
  });

  it("allows Super Admin to direct-pay a hotel without manual bank reference", async () => {
    const prevSepayEnv = process.env.SEPAY_ENV;
    process.env.SEPAY_ENV = "sandbox";
    const holdUpdates: any[] = [];
    const prisma: any = {
      role: { findFirst: jest.fn().mockResolvedValue({ id: "role-super-admin" }) },
      $transaction: jest.fn(async (fn: any) =>
        fn({
          hotelDirectBookingConfig: {
            findUnique: jest.fn().mockResolvedValue({
              payoutBankCode: "MB",
              payoutAccountNumber: "0999888777",
              payoutAccountName: "MINH HOTEL",
            }),
          },
          directBookingHold: {
            findMany: jest
              .fn()
              .mockResolvedValue([{ code: "VSB-261222-CC33", depositAmount: 540_000 }]),
            updateMany: jest.fn(async (args: any) => {
              holdUpdates.push(args);
              return { count: 1 };
            }),
          },
          directBookingPayoutBatch: {
            create: jest.fn(async (args: any) => ({ id: "batch-direct-1", ...args.data })),
          },
        }),
      ),
    };

    const res = await new DirectBookingAdminService(prisma).directPayHotel(
      { userId: "sa-1", roleId: "role-super-admin" },
      { hotelId: "hotel-1", environment: "sandbox", month: "2026-12" },
    );
    expect(res.recorded).toBe(true);
    expect(res.count).toBe(1);
    expect(res.totalAmount).toBe(540_000);
    expect(res.batchCode).toMatch(/^VSPAY\d{6}[A-F0-9]{4}$/);
    expect(holdUpdates[0].data.payoutBatchId).toBe("batch-direct-1");
    expect(holdUpdates[0].data.settlementRef).toBe(res.batchCode);
    process.env.SEPAY_ENV = prevSepayEnv;
  });
});
