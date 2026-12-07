import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  BookingSourceCategory,
  HotelStatus,
  Prisma,
  ReservationChargeLineType,
  ReservationStatus,
  RoomStatus,
} from "@prisma/client";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  VIETNAM_TIME_ZONE,
  addDaysYmd,
  diffCalendarDays,
  listYmdRange,
  plainDateAtTime,
  toYmd,
  todayYmd,
} from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  AriCoreService,
  ChannexAriSyncService,
} from "../../channel-manager/channel-manager-public";
import { ReservationRoomAllocationService } from "../../property/property-public";
import {
  PublicCancelBodyDto,
  PublicCreateReservationBodyDto,
  PublicHotelDetailQueryDto,
  PublicHotelsQueryDto,
  PublicLookupBodyDto,
  PublicQuoteBodyDto,
} from "../domain/schemas/direct-booking.schema";
import {
  ensureHotelConfirmationTemplate,
  normalizePhoneDigits,
} from "./direct-booking-config.helper";

const NON_SELLABLE_ROOM_STATUSES: RoomStatus[] = [
  RoomStatus.MAINTENANCE,
  RoomStatus.OUT_OF_SERVICE,
];

@Injectable()
export class DirectBookingPublicService {
  private readonly logger = new Logger(DirectBookingPublicService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ariCoreService: AriCoreService,
    private readonly roomAllocationService: ReservationRoomAllocationService,
    @Optional() private readonly channexAriSyncService?: ChannexAriSyncService,
  ) {}

  private hashLookupToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private verifyLookupToken(token: string, expectedHash: string | null | undefined): boolean {
    if (!expectedHash) return false;
    const actual = Buffer.from(this.hashLookupToken(token), "hex");
    const expected = Buffer.from(expectedHash, "hex");
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(actual, expected);
  }

  private verifyContactMatch(
    contact: string,
    guestPhone: string | null | undefined,
    guestEmail: string | null | undefined,
  ): boolean {
    const trimmed = contact.trim();
    if (!trimmed) return false;
    if (trimmed.includes("@")) {
      return Boolean(guestEmail && guestEmail.trim().toLowerCase() === trimmed.toLowerCase());
    }
    const contactDigits = normalizePhoneDigits(trimmed);
    const phoneDigits = normalizePhoneDigits(guestPhone);
    return Boolean(contactDigits.length >= 6 && phoneDigits === contactDigits);
  }

  private triggerChannexAvailabilitySync(
    hotelId: string,
    startDate: string,
    endDate: string,
  ): void {
    if (!this.channexAriSyncService) {
      return;
    }
    setImmediate(() => {
      this.channexAriSyncService
        ?.pushAri(hotelId, {
          availabilityOnly: true,
          startDate,
          endDate,
        })
        .catch((error) => {
          this.logger.debug(
            `Channex availability push skipped/failed for hotel=${hotelId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
    });
  }

  private mapConfirmationTemplate(template: any) {
    return {
      title: template.title ?? "PHIẾU XÁC NHẬN ĐẶT PHÒNG",
      subtitle: template.subtitle ?? null,
      contactInfo: template.contactInfo ?? null,
      checkInPolicy: template.checkInPolicy ?? null,
      checkOutPolicy: template.checkOutPolicy ?? null,
      paymentTerms: template.paymentTerms ?? null,
      footerNotes: template.footerNotes ?? null,
      showLogo: Boolean(template.showLogo ?? true),
      showPriceBreakdown: Boolean(template.showPriceBreakdown ?? true),
    };
  }

  private validateStayDates(checkInDate: string, checkOutDate: string): string[] {
    const today = todayYmd(VIETNAM_TIME_ZONE);
    if (checkInDate < today) {
      throw new BadRequestException("CHECK_IN_DATE_IN_THE_PAST");
    }
    if (checkOutDate <= checkInDate) {
      throw new BadRequestException("INVALID_DATE_RANGE");
    }
    const lastNight = addDaysYmd(checkOutDate, -1);
    const nights = listYmdRange(checkInDate, lastNight);
    if (nights.length === 0 || nights.length > 30) {
      throw new BadRequestException("MAX_NIGHTS_EXCEEDED");
    }
    return nights;
  }

  async listHotels(query: PublicHotelsQueryDto) {
    const configs = await this.prisma.hotelDirectBookingConfig.findMany({
      where: {
        isPublished: true,
        hotel: {
          status: HotelStatus.ACTIVE,
        },
        ...(query.starRating ? { starRating: { gte: query.starRating } } : {}),
      },
      include: {
        hotel: {
          select: {
            id: true,
            name: true,
            code: true,
            province: true,
            area: true,
            roomTypes: {
              where: {
                isListedOnline: true,
              },
              include: {
                rooms: {
                  where: {
                    status: { notIn: NON_SELLABLE_ROOM_STATUSES },
                  },
                  select: { id: true },
                },
              },
            },
          },
        },
      },
      orderBy: [{ updatedAt: "desc" }],
    });

    const today = todayYmd(VIETNAM_TIME_ZONE);
    const citiesSet = new Set<string>();
    const rawItems: Array<{
      hotelId: string;
      slug: string;
      name: string;
      city: string | null;
      address: string | null;
      description: string | null;
      starRating: number;
      thumbnailUrl: string | null;
      minNightlyRate: number | null;
      listedRoomTypesCount: number;
      maxGuests: number;
      createdAt: Date;
    }> = [];

    for (const cfg of configs) {
      const cityValue = (cfg.city ?? cfg.hotel.province ?? "").trim() || null;
      const sellableRoomTypes = cfg.hotel.roomTypes.filter((rt) => rt.rooms.length > 0);
      if (sellableRoomTypes.length === 0) {
        continue;
      }

      if (cityValue) {
        citiesSet.add(cityValue);
      }

      const displayName = (cfg.displayName ?? cfg.hotel.name).trim();
      const addressValue = (cfg.address ?? cfg.hotel.area ?? "").trim() || null;

      if (query.city) {
        const needle = query.city.toLowerCase();
        if (!cityValue || !cityValue.toLowerCase().includes(needle)) {
          continue;
        }
      }

      if (query.keyword) {
        const kw = query.keyword.toLowerCase();
        const haystack = [displayName, cfg.hotel.name, cityValue ?? "", addressValue ?? ""]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(kw)) {
          continue;
        }
      }

      const guestFilteredRoomTypes = query.guests
        ? sellableRoomTypes.filter(
            (rt) => rt.maxOccupancy === null || rt.maxOccupancy >= query.guests!,
          )
        : sellableRoomTypes;
      if (guestFilteredRoomTypes.length === 0) {
        continue;
      }

      let minRate: number | null = null;
      let maxGuests = 0;
      for (const rt of guestFilteredRoomTypes) {
        if (rt.maxOccupancy && rt.maxOccupancy > maxGuests) {
          maxGuests = rt.maxOccupancy;
        }
        const bp = rt.basePrice !== null ? Number(rt.basePrice) : 0;
        if (bp > 0 && (minRate === null || bp < minRate)) {
          minRate = bp;
        }
      }

      if (minRate === null) {
        const grid = await this.ariCoreService.getInventoryGrid(cfg.hotelId, today, today);
        for (const rt of guestFilteredRoomTypes) {
          const gridRt = grid.roomTypes.find((g) => g.roomType === rt.name);
          const dayRate = gridRt?.days[0]?.rate ?? null;
          if (dayRate !== null && dayRate > 0 && (minRate === null || dayRate < minRate)) {
            minRate = dayRate;
          }
        }
      }

      if (query.minPrice !== undefined && (minRate === null || minRate < query.minPrice)) {
        continue;
      }
      if (query.maxPrice !== undefined && (minRate === null || minRate > query.maxPrice)) {
        continue;
      }

      rawItems.push({
        hotelId: cfg.hotelId,
        slug: cfg.slug,
        name: displayName,
        city: cityValue,
        address: addressValue,
        description: cfg.description ?? null,
        starRating: Number(cfg.starRating ?? 4),
        thumbnailUrl: cfg.thumbnailUrl ?? null,
        minNightlyRate: minRate,
        listedRoomTypesCount: sellableRoomTypes.length,
        maxGuests: maxGuests || 2,
        createdAt: cfg.createdAt,
      });
    }

    const sortBy = query.sortBy ?? "newest";
    rawItems.sort((a, b) => {
      if (sortBy === "price_asc") {
        return (
          (a.minNightlyRate ?? Number.MAX_SAFE_INTEGER) -
          (b.minNightlyRate ?? Number.MAX_SAFE_INTEGER)
        );
      }
      if (sortBy === "price_desc") {
        return (b.minNightlyRate ?? 0) - (a.minNightlyRate ?? 0);
      }
      if (sortBy === "rating_desc") {
        return b.starRating - a.starRating || a.name.localeCompare(b.name);
      }
      return b.createdAt.getTime() - a.createdAt.getTime();
    });

    const total = rawItems.length;
    const skip = (query.page - 1) * query.limit;
    const items = rawItems
      .slice(skip, skip + query.limit)
      .map(({ createdAt: _c, ...rest }) => rest);

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      cities: Array.from(citiesSet).sort((a, b) => a.localeCompare(b)),
    };
  }

  async getHotelBySlug(slug: string, query: PublicHotelDetailQueryDto) {
    const config = await this.prisma.hotelDirectBookingConfig.findFirst({
      where: {
        slug,
        isPublished: true,
        hotel: {
          status: HotelStatus.ACTIVE,
        },
      },
      include: {
        hotel: {
          select: {
            id: true,
            name: true,
            code: true,
            province: true,
            area: true,
          },
        },
      },
    });
    if (!config) {
      throw new NotFoundException("HOTEL_NOT_FOUND");
    }

    const [template, roomTypes] = await Promise.all([
      ensureHotelConfirmationTemplate(
        this.prisma,
        config.hotelId,
        config.displayName ?? config.hotel.name,
      ),
      this.prisma.roomType.findMany({
        where: {
          hotelId: config.hotelId,
          isListedOnline: true,
          ...(query.guests
            ? {
                OR: [{ maxOccupancy: null }, { maxOccupancy: { gte: query.guests } }],
              }
            : {}),
        },
        include: {
          rooms: {
            where: {
              status: { notIn: NON_SELLABLE_ROOM_STATUSES },
            },
            select: { id: true },
          },
        },
        orderBy: [{ basePrice: "asc" }, { name: "asc" }],
      }),
    ]);

    const sellableRoomTypes = roomTypes.filter((rt) => rt.rooms.length > 0);
    let grid: Awaited<ReturnType<AriCoreService["getInventoryGrid"]>> | null = null;
    if (query.checkInDate && query.checkOutDate && query.checkOutDate > query.checkInDate) {
      const lastNight = addDaysYmd(query.checkOutDate, -1);
      grid = await this.ariCoreService.getInventoryGrid(
        config.hotelId,
        query.checkInDate,
        lastNight,
      );
    }

    const mappedRoomTypes = sellableRoomTypes.map((rt) => {
      const basePrice = rt.basePrice !== null ? Number(rt.basePrice) : null;
      let availableRooms: number | null = rt.rooms.length;
      let nightlyPriceFrom: number | null = basePrice;

      if (grid) {
        const rtGrid = grid.roomTypes.find((g) => g.roomType === rt.name);
        if (rtGrid && rtGrid.days.length > 0) {
          const minAvail = Math.min(...rtGrid.days.map((d) => (d.stopSell ? 0 : d.availableRooms)));
          availableRooms = Math.max(0, minAvail);
          const rates = rtGrid.days
            .map((d) => d.rate)
            .filter((r): r is number => r !== null && r > 0);
          if (rates.length > 0) {
            nightlyPriceFrom = Math.min(...rates);
          }
        }
      }

      return {
        id: rt.id,
        name: rt.name,
        normalizedKey: rt.normalizedKey,
        basePrice,
        nightlyPriceFrom,
        availableRooms,
        physicalRoomsCount: rt.rooms.length,
        maxOccupancy: rt.maxOccupancy ?? 2,
        description: rt.description ?? null,
        areaSqm: rt.areaSqm ?? null,
        bedType: rt.bedType ?? null,
        bedCount: rt.bedCount ?? null,
        hasSeaView: Boolean(rt.hasSeaView),
        amenities: Array.isArray(rt.amenities) ? rt.amenities : [],
        images: Array.isArray(rt.images) ? rt.images : [],
      };
    });

    return {
      hotel: {
        id: config.hotelId,
        slug: config.slug,
        name: config.displayName ?? config.hotel.name,
        city: config.city ?? config.hotel.province ?? null,
        address: config.address ?? config.hotel.area ?? null,
        description: config.description ?? null,
        starRating: Number(config.starRating ?? 4),
        thumbnailUrl: config.thumbnailUrl ?? null,
        galleryImages: Array.isArray(config.galleryImages) ? config.galleryImages : [],
        hotlinePhone: config.hotlinePhone ?? null,
        cancellationPolicy: config.cancellationPolicy ?? null,
        autoAssignRoom: Boolean(config.autoAssignRoom),
      },
      confirmationTemplate: this.mapConfirmationTemplate(template),
      roomTypes: mappedRoomTypes,
      maxRoomsPerBooking: config.maxRoomsPerBooking,
      paymentMode: "PAY_AT_HOTEL" as const,
    };
  }

  private async evaluateQuoteInternal(dto: PublicQuoteBodyDto) {
    const nights = this.validateStayDates(dto.checkInDate, dto.checkOutDate);

    const config = await this.prisma.hotelDirectBookingConfig.findFirst({
      where: {
        slug: dto.slug,
        isPublished: true,
        hotel: {
          status: HotelStatus.ACTIVE,
        },
      },
      include: {
        hotel: {
          select: {
            id: true,
            name: true,
            province: true,
            area: true,
          },
        },
      },
    });
    if (!config) {
      throw new NotFoundException("HOTEL_NOT_FOUND");
    }

    if (dto.roomsCount > config.maxRoomsPerBooking) {
      throw new BadRequestException("MAX_ROOMS_EXCEEDED");
    }

    const roomType = await this.prisma.roomType.findFirst({
      where: {
        id: dto.roomTypeId,
        hotelId: config.hotelId,
        isListedOnline: true,
      },
      select: {
        id: true,
        name: true,
        normalizedKey: true,
        basePrice: true,
        maxOccupancy: true,
      },
    });
    if (!roomType) {
      throw new NotFoundException("ROOM_TYPE_NOT_FOUND");
    }

    const grid = await this.ariCoreService.getInventoryGrid(
      config.hotelId,
      dto.checkInDate,
      dto.checkOutDate,
      roomType.name,
    );
    const rtGrid = grid.roomTypes.find((g) => g.roomType === roomType.name);
    if (!rtGrid) {
      throw new ConflictException("ROOM_NOT_AVAILABLE");
    }

    const dayMap = new Map(rtGrid.days.map((d) => [d.date, d]));
    const stayDays = nights
      .map((d) => dayMap.get(d))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
    if (stayDays.length !== nights.length) {
      throw new ConflictException("ROOM_NOT_AVAILABLE");
    }

    const checkInDay = stayDays[0];
    if (checkInDay.closedToArrival) {
      throw new ConflictException("RESTRICTION_VIOLATION");
    }
    const checkOutDay = dayMap.get(dto.checkOutDate);
    if (checkOutDay?.closedToDeparture) {
      throw new ConflictException("RESTRICTION_VIOLATION");
    }
    if (checkInDay.minStayArrival > nights.length) {
      throw new ConflictException("RESTRICTION_VIOLATION");
    }

    let minAvailableRooms = Number.MAX_SAFE_INTEGER;
    let perRoomTotal = 0;
    const nightlyBreakdown: Array<{
      date: string;
      unitRate: number;
      roomsCount: number;
      lineTotal: number;
      ratePlanCode: string;
    }> = [];

    for (const day of stayDays) {
      if (day.stopSell) {
        throw new ConflictException("STOP_SELL_ACTIVE");
      }
      if (day.minStayThrough > nights.length) {
        throw new ConflictException("RESTRICTION_VIOLATION");
      }
      if (day.maxStay > 0 && nights.length > day.maxStay) {
        throw new ConflictException("RESTRICTION_VIOLATION");
      }
      if (day.availableRooms < dto.roomsCount) {
        throw new ConflictException("ROOM_NOT_AVAILABLE");
      }
      if (day.rate === null || day.rate <= 0) {
        throw new ConflictException("ROOM_NOT_AVAILABLE");
      }
      minAvailableRooms = Math.min(minAvailableRooms, day.availableRooms);
      const unitRate = Math.round(day.rate);
      const lineTotal = unitRate * dto.roomsCount;
      perRoomTotal += unitRate;
      nightlyBreakdown.push({
        date: day.date,
        unitRate,
        roomsCount: dto.roomsCount,
        lineTotal,
        ratePlanCode: day.ratePlanCode || "STANDARD",
      });
    }

    const totalAmount = perRoomTotal * dto.roomsCount;

    return {
      config,
      roomType,
      nightsCount: nights.length,
      availableRooms: minAvailableRooms === Number.MAX_SAFE_INTEGER ? 0 : minAvailableRooms,
      nightlyBreakdown,
      perRoomTotal,
      totalAmount,
    };
  }

  async quote(dto: PublicQuoteBodyDto) {
    const evaluated = await this.evaluateQuoteInternal(dto);
    return {
      hotelId: evaluated.config.hotelId,
      hotelName: evaluated.config.displayName ?? evaluated.config.hotel.name,
      slug: evaluated.config.slug,
      roomTypeId: evaluated.roomType.id,
      roomTypeName: evaluated.roomType.name,
      checkInDate: dto.checkInDate,
      checkOutDate: dto.checkOutDate,
      nights: evaluated.nightsCount,
      roomsCount: dto.roomsCount,
      currency: "VND" as const,
      paymentMode: "PAY_AT_HOTEL" as const,
      availableRooms: evaluated.availableRooms,
      maxRoomsPerBooking: evaluated.config.maxRoomsPerBooking,
      nightlyBreakdown: evaluated.nightlyBreakdown,
      perRoomTotal: evaluated.perRoomTotal,
      totalAmount: evaluated.totalAmount,
    };
  }

  private async buildPublicBookingResponse(
    reservations: Array<any>,
    config: any,
    hotel: any,
    roomType: any,
    template: any,
    lookupToken: string | null,
  ) {
    const primary = reservations[0];
    const checkInDate = toYmd(primary.plannedCheckInAt, VIETNAM_TIME_ZONE);
    const checkOutDate = toYmd(primary.plannedCheckOutAt, VIETNAM_TIME_ZONE);
    const nights = Math.max(1, diffCalendarDays(checkInDate, checkOutDate, VIETNAM_TIME_ZONE));

    const linesByDate = new Map<string, number>();
    let totalAmount = 0;
    for (const res of reservations) {
      for (const line of res.chargeLines ?? []) {
        if (line.lineType !== "ROOM_NIGHT") continue;
        const amt = Number(line.totalSnapshot ?? 0);
        totalAmount += amt;
        if (line.serviceDate) {
          const d = toYmd(new Date(line.serviceDate), VIETNAM_TIME_ZONE);
          linesByDate.set(d, (linesByDate.get(d) ?? 0) + Number(line.unitPriceSnapshot ?? amt));
        }
      }
    }

    const nightlyBreakdown = Array.from(linesByDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, sumUnit]) => ({
        date,
        unitRate: Math.round(sumUnit / reservations.length),
        roomsCount: reservations.length,
        lineTotal: Math.round(sumUnit),
      }));

    const bookingCode = primary.groupCode ?? primary.reservationCode;

    return {
      bookingCode,
      groupCode: primary.groupCode ?? null,
      lookupToken,
      status: primary.status,
      paymentMode: "PAY_AT_HOTEL" as const,
      paymentStatusLabel: "Thanh toán tại quầy khi nhận phòng",
      bookingChannel: "VIETSAGE_BOOKING" as const,
      hotel: {
        id: config.hotelId,
        slug: config.slug,
        name: config.displayName ?? hotel.name,
        address: config.address ?? hotel.area ?? null,
        city: config.city ?? hotel.province ?? null,
        hotlinePhone: config.hotlinePhone ?? null,
      },
      roomType: {
        id: roomType.id,
        name: roomType.name,
      },
      assignedRooms: reservations.map((r) => ({
        reservationId: r.id,
        reservationCode: r.reservationCode,
        roomNumber: r.room?.roomNumber ?? null,
        floor: r.room?.floor ?? null,
      })),
      checkInDate,
      checkOutDate,
      nights,
      roomsCount: reservations.length,
      guestName: primary.guestDisplayName,
      guestPhone: primary.guestPhone ?? "",
      guestEmail: primary.guestEmail ?? "",
      guestCount: primary.guestCount ?? 1,
      notes: primary.notes ?? null,
      currency: "VND" as const,
      nightlyBreakdown,
      totalAmount: Math.round(totalAmount),
      confirmationTemplate: this.mapConfirmationTemplate(template),
      createdAt: primary.createdAt.toISOString(),
    };
  }

  async createReservation(dto: PublicCreateReservationBodyDto, headerIdempotencyKey?: string) {
    if (dto.website && dto.website.length > 0) {
      throw new BadRequestException("BAD_REQUEST");
    }

    const idempotencyKey =
      headerIdempotencyKey?.trim() || dto.idempotencyKey?.trim() || randomUUID();

    // Check fast-path idempotency before phone-limit check
    const existingPreLock = await this.prisma.reservation.findUnique({
      where: { idempotencyKey },
      include: {
        room: { select: { roomNumber: true, floor: true } },
        roomType: { select: { id: true, name: true } },
        chargeLines: true,
        hotel: {
          include: {
            directBookingConfig: true,
            confirmationTemplate: true,
          },
        },
      },
    });
    if (existingPreLock) {
      const siblings = existingPreLock.groupCode
        ? await this.prisma.reservation.findMany({
            where: { hotelId: existingPreLock.hotelId, groupCode: existingPreLock.groupCode },
            include: {
              room: { select: { roomNumber: true, floor: true } },
              chargeLines: true,
            },
            orderBy: { reservationCode: "asc" },
          })
        : [existingPreLock];
      const tpl = await ensureHotelConfirmationTemplate(
        this.prisma,
        existingPreLock.hotelId,
        existingPreLock.hotel.name,
      );
      return {
        isIdempotentReplay: true,
        data: await this.buildPublicBookingResponse(
          siblings,
          existingPreLock.hotel.directBookingConfig ?? {
            hotelId: existingPreLock.hotelId,
            slug: "",
            displayName: existingPreLock.hotel.name,
          },
          existingPreLock.hotel,
          existingPreLock.roomType ?? {
            id: existingPreLock.roomTypeId ?? "",
            name: existingPreLock.roomTypeSnapshot ?? "",
          },
          tpl,
          null,
        ),
      };
    }

    // Anti-spam: max 3 active direct bookings per normalized guestPhone
    const normalizedPhone = normalizePhoneDigits(dto.guestPhone);
    if (normalizedPhone.length >= 6) {
      const activeDirectBookings = await this.prisma.reservation.findMany({
        where: {
          bookingChannel: "VIETSAGE_BOOKING",
          status: {
            in: [
              ReservationStatus.CONFIRMED,
              ReservationStatus.ARRIVAL_READY,
              ReservationStatus.CHECKED_IN,
            ],
          },
          guestPhone: { not: null },
        },
        select: { id: true, groupCode: true, guestPhone: true },
      });
      const matchingKeys = new Set<string>();
      for (const b of activeDirectBookings) {
        if (normalizePhoneDigits(b.guestPhone) === normalizedPhone) {
          matchingKeys.add(b.groupCode ?? b.id);
        }
      }
      if (matchingKeys.size >= 3) {
        throw new ConflictException("DIRECT_BOOKING_PHONE_LIMIT_EXCEEDED");
      }
    }

    const evaluated = await this.evaluateQuoteInternal({
      slug: dto.slug,
      roomTypeId: dto.roomTypeId,
      checkInDate: dto.checkInDate,
      checkOutDate: dto.checkOutDate,
      roomsCount: dto.roomsCount,
    });

    const checkInAt = plainDateAtTime(dto.checkInDate, "14:00:00", VIETNAM_TIME_ZONE);
    const checkOutAt = plainDateAtTime(dto.checkOutDate, "12:00:00", VIETNAM_TIME_ZONE);
    const lookupToken = randomBytes(24).toString("hex");
    const lookupTokenHash = this.hashLookupToken(lookupToken);

    const avgNightlyRate = new Prisma.Decimal(evaluated.perRoomTotal)
      .div(evaluated.nightsCount)
      .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
    const baseNightlyRate =
      evaluated.roomType.basePrice !== null && Number(evaluated.roomType.basePrice) > 0
        ? new Prisma.Decimal(evaluated.roomType.basePrice)
        : avgNightlyRate;

    const dateStamp = dto.checkInDate.replace(/-/g, "").slice(2);
    const bookingCodeBase = `VSB-${dateStamp}-${randomBytes(2).toString("hex").toUpperCase()}`;
    const groupCode = dto.roomsCount > 1 ? bookingCodeBase : null;

    const txResult = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
        evaluated.config.hotelId,
        evaluated.roomType.id,
      );

      const replay = await tx.reservation.findUnique({
        where: { idempotencyKey },
        include: {
          room: { select: { roomNumber: true, floor: true } },
          chargeLines: true,
        },
      });
      if (replay) {
        const siblings = replay.groupCode
          ? await tx.reservation.findMany({
              where: { hotelId: replay.hotelId, groupCode: replay.groupCode },
              include: {
                room: { select: { roomNumber: true, floor: true } },
                chargeLines: true,
              },
              orderBy: { reservationCode: "asc" },
            })
          : [replay];
        return { isIdempotentReplay: true, reservations: siblings };
      }

      // Re-verify live availability inside advisory lock
      const reEvaluated = await this.evaluateQuoteInternal({
        slug: dto.slug,
        roomTypeId: dto.roomTypeId,
        checkInDate: dto.checkInDate,
        checkOutDate: dto.checkOutDate,
        roomsCount: dto.roomsCount,
      });

      const createdReservations: Array<any> = [];
      const allocatedRoomIds: string[] = [];
      const perRoomGuestCount = Math.max(1, Math.ceil(dto.guestCount / dto.roomsCount));

      for (let i = 0; i < dto.roomsCount; i += 1) {
        let assignedRoomId: string | null = null;
        let assignedAt: Date | null = null;
        let status: ReservationStatus = ReservationStatus.CONFIRMED;

        if (reEvaluated.config.autoAssignRoom) {
          const allocated = await this.roomAllocationService.allocateRoom(tx, {
            hotelId: reEvaluated.config.hotelId,
            roomTypeId: reEvaluated.roomType.id,
            interval: { checkInAt, checkOutAt },
            mode: "auto",
            excludedRoomIds: allocatedRoomIds,
            guestCount: perRoomGuestCount,
          });
          assignedRoomId = allocated.roomId;
          assignedAt = new Date();
          status = ReservationStatus.ARRIVAL_READY;
          allocatedRoomIds.push(allocated.roomId);
        }

        const reservationCode =
          dto.roomsCount > 1 ? `${bookingCodeBase}-R${i + 1}` : bookingCodeBase;
        const rowIdempotencyKey = i === 0 ? idempotencyKey : `${idempotencyKey}#${i}`;

        const created = await tx.reservation.create({
          data: {
            hotelId: reEvaluated.config.hotelId,
            roomId: assignedRoomId,
            roomTypeId: reEvaluated.roomType.id,
            roomTypeSnapshot: reEvaluated.roomType.name,
            reservationCode,
            groupCode,
            guestDisplayName: dto.guestName,
            guestPhone: dto.guestPhone,
            guestEmail: dto.guestEmail,
            bookingChannel: "VIETSAGE_BOOKING",
            sourceCategory: BookingSourceCategory.DIRECT,
            lookupTokenHash,
            idempotencyKey: rowIdempotencyKey,
            status,
            plannedCheckInAt: checkInAt,
            plannedCheckOutAt: checkOutAt,
            baseNightlyRateSnapshot: baseNightlyRate,
            nightlyRateSnapshot: avgNightlyRate,
            guestCount: perRoomGuestCount,
            notes: dto.notes ?? null,
            assignedAt,
            chargeLines: {
              create: reEvaluated.nightlyBreakdown.map((night) => ({
                hotelId: reEvaluated.config.hotelId,
                lineType: ReservationChargeLineType.ROOM_NIGHT,
                serviceDate: new Date(`${night.date}T00:00:00.000Z`),
                nameSnapshot: `Tiền phòng đêm ${night.date} (${reEvaluated.roomType.name})`,
                codeSnapshot: reEvaluated.roomType.normalizedKey,
                quantity: 1,
                unitPriceSnapshot: new Prisma.Decimal(night.unitRate),
                taxAmountSnapshot: new Prisma.Decimal(0),
                discountAmountSnapshot: new Prisma.Decimal(0),
                totalSnapshot: new Prisma.Decimal(night.unitRate),
                currency: "VND",
                isPostedToFolio: false,
              })),
            },
          },
          include: {
            room: { select: { roomNumber: true, floor: true } },
            chargeLines: true,
          },
        });
        createdReservations.push(created);
      }

      return { isIdempotentReplay: false, reservations: createdReservations };
    });

    if (!txResult.isIdempotentReplay) {
      this.triggerChannexAvailabilitySync(
        evaluated.config.hotelId,
        dto.checkInDate,
        addDaysYmd(dto.checkOutDate, -1),
      );
    }

    const template = await ensureHotelConfirmationTemplate(
      this.prisma,
      evaluated.config.hotelId,
      evaluated.config.displayName ?? evaluated.config.hotel.name,
    );

    return {
      isIdempotentReplay: txResult.isIdempotentReplay,
      data: await this.buildPublicBookingResponse(
        txResult.reservations,
        evaluated.config,
        evaluated.config.hotel,
        evaluated.roomType,
        template,
        txResult.isIdempotentReplay ? null : lookupToken,
      ),
    };
  }

  private async findVerifiedReservations(
    bookingCode: string,
    contact?: string,
    lookupToken?: string,
  ) {
    if (!contact && !lookupToken) {
      throw new NotFoundException("BOOKING_NOT_FOUND");
    }

    const rows = await this.prisma.reservation.findMany({
      where: {
        bookingChannel: "VIETSAGE_BOOKING",
        OR: [{ reservationCode: bookingCode }, { groupCode: bookingCode }],
      },
      include: {
        room: { select: { roomNumber: true, floor: true } },
        roomType: { select: { id: true, name: true } },
        stay: { select: { id: true, status: true } },
        chargeLines: true,
        hotel: {
          include: {
            directBookingConfig: true,
            confirmationTemplate: true,
          },
        },
      },
      orderBy: { reservationCode: "asc" },
    });

    if (rows.length === 0) {
      throw new NotFoundException("BOOKING_NOT_FOUND");
    }

    const primary = rows[0];
    const tokenOk = lookupToken
      ? this.verifyLookupToken(lookupToken, primary.lookupTokenHash)
      : false;
    const contactOk = contact
      ? this.verifyContactMatch(contact, primary.guestPhone, primary.guestEmail)
      : false;

    if (!tokenOk && !contactOk) {
      throw new NotFoundException("BOOKING_NOT_FOUND");
    }

    return rows;
  }

  async lookup(dto: PublicLookupBodyDto, headerLookupToken?: string) {
    const token = headerLookupToken?.trim() || dto.lookupToken?.trim();
    const rows = await this.findVerifiedReservations(dto.bookingCode, dto.contact, token);
    const primary = rows[0];
    const tpl =
      primary.hotel.confirmationTemplate ??
      (await ensureHotelConfirmationTemplate(this.prisma, primary.hotelId, primary.hotel.name));

    const view = await this.buildPublicBookingResponse(
      rows,
      primary.hotel.directBookingConfig ?? {
        hotelId: primary.hotelId,
        slug: "",
        displayName: primary.hotel.name,
      },
      primary.hotel,
      primary.roomType ?? { id: primary.roomTypeId ?? "", name: primary.roomTypeSnapshot ?? "" },
      tpl,
      null,
    );

    const today = todayYmd(VIETNAM_TIME_ZONE);
    const canSelfCancel =
      rows.every(
        (r) =>
          (r.status === ReservationStatus.CONFIRMED ||
            r.status === ReservationStatus.ARRIVAL_READY) &&
          !r.stay,
      ) && view.checkInDate >= today;

    return {
      items: [
        {
          ...view,
          canSelfCancel,
        },
      ],
    };
  }

  async cancelByCode(code: string, dto: PublicCancelBodyDto, headerLookupToken?: string) {
    const token = headerLookupToken?.trim() || dto.lookupToken?.trim();
    const rows = await this.findVerifiedReservations(code, dto.contact, token);

    if (rows.some((r) => r.status === ReservationStatus.CHECKED_IN || Boolean(r.stay))) {
      throw new ConflictException("RESERVATION_ALREADY_CHECKED_IN");
    }

    if (
      rows.every(
        (r) => r.status === ReservationStatus.CANCELLED || r.status === ReservationStatus.NO_SHOW,
      )
    ) {
      throw new ConflictException("RESERVATION_ALREADY_CANCELLED");
    }

    const cancellableIds = rows
      .filter(
        (r) =>
          r.status === ReservationStatus.CONFIRMED || r.status === ReservationStatus.ARRIVAL_READY,
      )
      .map((r) => r.id);

    if (cancellableIds.length === 0) {
      throw new ConflictException("RESERVATION_ALREADY_CANCELLED");
    }

    const cancelReason = dto.reason?.trim();
    await this.prisma.reservation.updateMany({
      where: { id: { in: cancellableIds } },
      data: {
        status: ReservationStatus.CANCELLED,
        ...(cancelReason ? { notes: `[Khách tự hủy] ${cancelReason}` } : {}),
      },
    });

    const primary = rows[0];
    const startDate = toYmd(primary.plannedCheckInAt, VIETNAM_TIME_ZONE);
    const endDate = addDaysYmd(toYmd(primary.plannedCheckOutAt, VIETNAM_TIME_ZONE), -1);
    this.triggerChannexAvailabilitySync(primary.hotelId, startDate, endDate);

    return {
      bookingCode: code,
      status: "CANCELLED" as const,
      cancelledReservationsCount: cancellableIds.length,
      message: "Đã hủy đặt phòng thành công.",
    };
  }
}
