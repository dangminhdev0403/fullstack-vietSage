import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { HotelStatus, ReservationStatus, RoomStatus } from "@prisma/client";
import { addDaysYmd, todayYmd, VIETNAM_TIME_ZONE } from "../../common/time/vietnam-temporal";
import { DirectBookingManagementService } from "./application/direct-booking-management.service";
import { DirectBookingPublicService } from "./application/direct-booking-public.service";

describe("DirectBookingPublicService & DirectBookingManagementService", () => {
  const tomorrow = addDaysYmd(todayYmd(VIETNAM_TIME_ZONE), 1);
  const checkOut = addDaysYmd(tomorrow, 2);

  function buildConfig(overrides: Record<string, unknown> = {}) {
    return {
      hotelId: "hotel-1",
      isPublished: true,
      slug: "grand-saigon",
      displayName: "Grand Saigon",
      city: "TP.HCM",
      address: "Quận 1",
      description: "Khách sạn trung tâm",
      starRating: 4.5,
      thumbnailUrl: null,
      galleryImages: [],
      hotlinePhone: "0901234567",
      cancellationPolicy: "Hủy miễn phí trước 24h",
      autoAssignRoom: false,
      paymentMode: "PAY_AT_HOTEL",
      maxRoomsPerBooking: 3,
      createdAt: new Date(),
      updatedAt: new Date(),
      hotel: {
        id: "hotel-1",
        name: "Grand Saigon",
        province: "TP.HCM",
        area: "Quận 1",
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
    const channexSync: any = { pushAri: jest.fn().mockResolvedValue({ success: true }) };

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
    await expect(
      mgmt.updateHotelConfig("hotel-1", { paymentMode: "ONLINE_FULL" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("throws ConflictException on duplicate slug in updateHotelConfig", async () => {
    const prisma: any = {
      hotelDirectBookingConfig: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(buildConfig())
          .mockResolvedValueOnce({ hotelId: "other-hotel" }),
      },
      hotelConfirmationTemplate: {
        findUnique: jest.fn().mockResolvedValue(buildTemplate()),
      },
    };
    const mgmt = new DirectBookingManagementService(prisma);
    await expect(
      mgmt.updateHotelConfig("hotel-1", { slug: "taken-slug" }),
    ).rejects.toThrow(ConflictException);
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
});
