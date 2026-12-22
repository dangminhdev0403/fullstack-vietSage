import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma, ReservationStatus } from "@prisma/client";
import { loadAppConfig } from "../../../common/config/env.config";
import {
  VIETNAM_TIME_ZONE,
  addDaysYmd,
  startOfPlainDate,
  todayYmd,
} from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import { sepayEnvironment, sepayReady } from "./sepay-config";
import { generatePayoutBatchCode, resolveVietnamMonthRange } from "./vietqr.helper";
import {
  AdminDirectBookingOverviewQueryDto,
  CancelHotelPayoutBatchDto,
  CreateHotelPayoutBatchDto,
  DeleteDirectBookingMediaDto,
  ListDirectBookingDepositsQueryDto,
  ListDirectBookingOrdersQueryDto,
  ListHotelPayoutBatchesQueryDto,
  UpdateDirectBookingConfigDto,
  UpdateDirectBookingRoomTypeDto,
  UpdateHotelPayoutAccountDto,
  UploadDirectBookingMediaDto,
} from "../domain/schemas/direct-booking.schema";
import {
  buildHotelMediaKey,
  extractHotelMediaKeyFromUrl,
  MAX_MEDIA_FILE_BYTES,
} from "../infrastructure/storage/local-disk-media-storage.service";
import {
  MEDIA_STORAGE_PORT,
  type MediaStoragePort,
} from "../infrastructure/storage/media-storage.port";
import {
  ensureDirectBookingConfig,
  ensureHotelConfirmationTemplate,
  normalizePhoneDigits,
  normalizeRoomTypeKey,
} from "./direct-booking-config.helper";

function expandBookingCodeSearch(raw: string): string[] {
  const upper = raw.trim().toUpperCase();
  if (!upper) return [];
  const compact = upper.replace(/[^A-Z0-9]/g, "");
  const candidates = new Set([upper, compact]);
  const match = compact.match(/^VSB(\d{6})([A-Z0-9]{4})$/);
  if (match) candidates.add(`VSB-${match[1]}-${match[2]}`);
  return [...candidates].filter(Boolean);
}

@Injectable()
export class DirectBookingManagementService {
  private readonly appConfig = loadAppConfig();

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(MEDIA_STORAGE_PORT)
    private readonly mediaStorage?: MediaStoragePort,
  ) {}

  private async cleanupRemovedHotelMedia(
    hotelId: string,
    previousUrls: string[],
    nextUrls: string[],
  ): Promise<void> {
    if (!this.mediaStorage || previousUrls.length === 0) return;
    const retained = new Set(nextUrls);
    const removed = previousUrls.filter((url) => !retained.has(url));
    await Promise.all(
      removed.map(async (url) => {
        const key = extractHotelMediaKeyFromUrl(hotelId, url);
        if (!key) return;
        await this.mediaStorage!.deleteImage(key).catch(() => undefined);
      }),
    );
  }

  private collectHotelConfigMediaUrls(config: {
    thumbnailUrl?: string | null;
    galleryImages?: unknown;
  }): string[] {
    const urls: string[] = [];
    if (typeof config.thumbnailUrl === "string" && config.thumbnailUrl.trim()) {
      urls.push(config.thumbnailUrl.trim());
    }
    if (Array.isArray(config.galleryImages)) {
      for (const item of config.galleryImages) {
        if (typeof item === "string" && item.trim()) {
          urls.push(item.trim());
        }
      }
    }
    return urls;
  }

  private buildPublicBookingUrl(slug: string): string {
    const base = process.env.NEXT_PUBLIC_BOOKING_WEB_URL?.trim() || "https://booking.vietsage.com";
    return `${base.replace(/\/+$/, "")}/hotels/${slug}`;
  }

  private async paymentPolicy() {
    const id = sepayEnvironment();
    const policy = id ? await this.prisma.directBookingPolicy.findUnique({ where: { id } }) : null;
    return {
      depositPercent: policy?.depositPercent ?? 30,
      holdMinutes: policy?.holdMinutes ?? 10,
      paymentReady: Boolean(id && sepayReady(policy)),
    };
  }

  private async mapConfig(config: any) {
    return {
      ...(await this.paymentPolicy()),
      hotelId: config.hotelId,
      isPublished: Boolean(config.isPublished),
      slug: config.slug,
      thumbnailUrl: config.thumbnailUrl ?? null,
      galleryImages: Array.isArray(config.galleryImages) ? config.galleryImages : [],
      autoAssignRoom: Boolean(config.autoAssignRoom),
      paymentMode: config.paymentMode,
      payoutBankCode: config.payoutBankCode ?? null,
      payoutAccountNumber: config.payoutAccountNumber ?? null,
      payoutAccountName: config.payoutAccountName ?? null,
      createdAt: config.createdAt,
      updatedAt: config.updatedAt,
    };
  }

  private mapTemplate(template: any) {
    return {
      id: template.id,
      hotelId: template.hotelId,
      title: template.title,
      subtitle: template.subtitle ?? null,
      contactInfo: template.contactInfo ?? null,
      checkInPolicy: template.checkInPolicy ?? null,
      checkOutPolicy: template.checkOutPolicy ?? null,
      paymentTerms: template.paymentTerms ?? null,
      footerNotes: template.footerNotes ?? null,
      showLogo: Boolean(template.showLogo),
      showPriceBreakdown: Boolean(template.showPriceBreakdown),
      updatedAt: template.updatedAt,
    };
  }

  async getHotelConfig(hotelId: string) {
    const config = await ensureDirectBookingConfig(this.prisma, hotelId);
    const confirmationTemplate = await ensureHotelConfirmationTemplate(this.prisma, hotelId);

    return {
      config: await this.mapConfig(config),
      confirmationTemplate: this.mapTemplate(confirmationTemplate),
      publicBookingUrl: this.buildPublicBookingUrl(config.slug),
      stripeEnabled: this.appConfig.directBooking.stripeEnabled,
    };
  }

  async updateHotelConfig(hotelId: string, dto: UpdateDirectBookingConfigDto) {
    if (dto.paymentMode === "BANK_DEPOSIT" && !(await this.paymentPolicy()).paymentReady) {
      throw new BadRequestException("VietSage chưa cấu hình xong tài khoản thu hộ.");
    }
    if (!this.appConfig.directBooking.stripeEnabled && dto.paymentMode === "ONLINE_FULL") {
      throw new BadRequestException("STRIPE_DISABLED_FOR_DIRECT_BOOKING");
    }

    const existing = await ensureDirectBookingConfig(this.prisma, hotelId);
    const confirmationTemplate = await ensureHotelConfirmationTemplate(this.prisma, hotelId);

    const configData: Prisma.HotelDirectBookingConfigUpdateInput = {
      ...(dto.isPublished !== undefined ? { isPublished: dto.isPublished } : {}),
      ...(dto.thumbnailUrl !== undefined ? { thumbnailUrl: dto.thumbnailUrl } : {}),
      ...(dto.galleryImages !== undefined ? { galleryImages: dto.galleryImages } : {}),
      ...(dto.autoAssignRoom !== undefined ? { autoAssignRoom: dto.autoAssignRoom } : {}),
      ...(dto.paymentMode !== undefined ? { paymentMode: dto.paymentMode } : {}),
    };

    const updatedConfig = await this.prisma.hotelDirectBookingConfig.update({
      where: { hotelId },
      data: configData,
    });

    if (dto.thumbnailUrl !== undefined || dto.galleryImages !== undefined) {
      await this.cleanupRemovedHotelMedia(
        hotelId,
        this.collectHotelConfigMediaUrls(existing),
        this.collectHotelConfigMediaUrls(updatedConfig),
      );
    }

    return {
      config: await this.mapConfig(updatedConfig),
      confirmationTemplate: this.mapTemplate(confirmationTemplate),
      publicBookingUrl: this.buildPublicBookingUrl(updatedConfig.slug),
      stripeEnabled: this.appConfig.directBooking.stripeEnabled,
    };
  }

  async listHotelRoomTypes(hotelId: string) {
    const hotel = await this.prisma.hotel.findUnique({
      where: { id: hotelId },
      select: { id: true },
    });
    if (!hotel) {
      throw new NotFoundException("HOTEL_NOT_FOUND");
    }

    const roomTypes = await this.prisma.roomType.findMany({
      where: { hotelId },
      orderBy: [{ name: "asc" }],
      include: {
        _count: {
          select: { rooms: true },
        },
      },
    });

    const unlinkedRooms =
      typeof (this.prisma.room as any)?.findMany === "function"
        ? await this.prisma.room.findMany({
            where: { hotelId, roomTypeId: null, type: { not: null } },
            select: { type: true },
          })
        : [];
    const unlinkedCountByKey = new Map<string, number>();
    for (const room of unlinkedRooms) {
      const key = normalizeRoomTypeKey(room.type);
      if (key) {
        unlinkedCountByKey.set(key, (unlinkedCountByKey.get(key) ?? 0) + 1);
      }
    }

    return {
      items: roomTypes.map((rt) => ({
        id: rt.id,
        hotelId: rt.hotelId,
        name: rt.name,
        normalizedKey: rt.normalizedKey,
        physicalRoomsCount: rt._count.rooms + (unlinkedCountByKey.get(rt.normalizedKey) ?? 0),
        basePrice: rt.basePrice !== null ? Number(rt.basePrice) : null,
        maxOccupancy: rt.maxOccupancy ?? null,
        isListedOnline: Boolean(rt.isListedOnline),
        description: rt.description ?? null,
        areaSqm: rt.areaSqm ?? null,
        bedType: rt.bedType ?? null,
        bedCount: rt.bedCount ?? null,
        hasSeaView: Boolean(rt.hasSeaView),
        amenities: Array.isArray(rt.amenities) ? rt.amenities : [],
        images: Array.isArray(rt.images) ? rt.images : [],
        updatedAt: rt.updatedAt,
      })),
    };
  }

  async uploadHotelMedia(hotelId: string, dto: UploadDirectBookingMediaDto) {
    if (!this.mediaStorage) {
      throw new BadRequestException("MEDIA_STORAGE_UNAVAILABLE");
    }

    const hotel = await this.prisma.hotel.findUnique({
      where: { id: hotelId },
      select: { id: true },
    });
    if (!hotel) {
      throw new NotFoundException("HOTEL_NOT_FOUND");
    }

    if (dto.scope === "room-type") {
      const roomType = await this.prisma.roomType.findFirst({
        where: { id: dto.roomTypeId, hotelId },
        select: { id: true },
      });
      if (!roomType) {
        throw new NotFoundException("ROOM_TYPE_NOT_FOUND");
      }
    }

    const cleanedBase64 = dto.dataBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "").trim();
    const buffer = Buffer.from(cleanedBase64, "base64");
    if (buffer.length === 0 || buffer.length > MAX_MEDIA_FILE_BYTES) {
      throw new BadRequestException("IMAGE_SIZE_INVALID");
    }

    const key = buildHotelMediaKey({
      hotelId,
      scope: dto.scope,
      roomTypeId: dto.roomTypeId,
      mimeType: dto.mimeType,
    });

    return this.mediaStorage.putImage({
      key,
      buffer,
      mimeType: dto.mimeType,
    });
  }

  async deleteHotelMedia(hotelId: string, dto: DeleteDirectBookingMediaDto) {
    if (!this.mediaStorage) {
      throw new BadRequestException("MEDIA_STORAGE_UNAVAILABLE");
    }

    const key = extractHotelMediaKeyFromUrl(hotelId, dto.url);
    if (!key) {
      throw new BadRequestException("INVALID_HOTEL_MEDIA_URL");
    }

    await this.mediaStorage.deleteImage(key);
    return { deleted: true, key };
  }

  async updateHotelRoomType(
    hotelId: string,
    roomTypeId: string,
    dto: UpdateDirectBookingRoomTypeDto,
  ) {
    const existing = await this.prisma.roomType.findFirst({
      where: { id: roomTypeId, hotelId },
      select: { id: true, normalizedKey: true, images: true },
    });
    if (!existing) {
      throw new NotFoundException("ROOM_TYPE_NOT_FOUND");
    }

    const updated = await this.prisma.roomType.update({
      where: { id: roomTypeId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.isListedOnline !== undefined ? { isListedOnline: dto.isListedOnline } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.areaSqm !== undefined ? { areaSqm: dto.areaSqm } : {}),
        ...(dto.bedType !== undefined ? { bedType: dto.bedType } : {}),
        ...(dto.bedCount !== undefined ? { bedCount: dto.bedCount } : {}),
        ...(dto.hasSeaView !== undefined ? { hasSeaView: dto.hasSeaView } : {}),
        ...(dto.amenities !== undefined ? { amenities: dto.amenities } : {}),
        ...(dto.images !== undefined ? { images: dto.images } : {}),
        ...(dto.basePrice !== undefined
          ? {
              basePrice: dto.basePrice !== null ? new Prisma.Decimal(dto.basePrice) : null,
            }
          : {}),
        ...(dto.maxOccupancy !== undefined ? { maxOccupancy: dto.maxOccupancy } : {}),
      },
      include: {
        _count: {
          select: { rooms: true },
        },
      },
    });

    if (dto.images !== undefined) {
      const previousImages = Array.isArray(existing.images)
        ? existing.images.filter((item): item is string => typeof item === "string")
        : [];
      const nextImages = Array.isArray(updated.images)
        ? updated.images.filter((item): item is string => typeof item === "string")
        : [];
      await this.cleanupRemovedHotelMedia(hotelId, previousImages, nextImages);
    }

    const unlinkedRooms =
      typeof (this.prisma.room as any)?.findMany === "function"
        ? await this.prisma.room.findMany({
            where: { hotelId, roomTypeId: null, type: { not: null } },
            select: { type: true },
          })
        : [];
    const unlinkedCount = unlinkedRooms.filter(
      (room) => normalizeRoomTypeKey(room.type) === updated.normalizedKey,
    ).length;

    return {
      id: updated.id,
      hotelId: updated.hotelId,
      name: updated.name,
      normalizedKey: updated.normalizedKey,
      physicalRoomsCount: updated._count.rooms + unlinkedCount,
      basePrice: updated.basePrice !== null ? Number(updated.basePrice) : null,
      maxOccupancy: updated.maxOccupancy ?? null,
      isListedOnline: Boolean(updated.isListedOnline),
      description: updated.description ?? null,
      areaSqm: updated.areaSqm ?? null,
      bedType: updated.bedType ?? null,
      bedCount: updated.bedCount ?? null,
      hasSeaView: Boolean(updated.hasSeaView),
      amenities: Array.isArray(updated.amenities) ? updated.amenities : [],
      images: Array.isArray(updated.images) ? updated.images : [],
      updatedAt: updated.updatedAt,
    };
  }

  async listHotelDirectBookings(hotelId: string, query: ListDirectBookingOrdersQueryDto) {
    const q = query.q?.trim();
    const statusFilter =
      query.status && query.status !== "ALL" ? (query.status as ReservationStatus) : undefined;

    const baseWhere: Prisma.ReservationWhereInput = {
      hotelId,
      bookingChannel: "VIETSAGE_BOOKING",
      AND: [{ status: { notIn: [ReservationStatus.PAYMENT_PENDING, ReservationStatus.PAYMENT_EXPIRED] } }],
    };

    const normalizedQ = q ? normalizePhoneDigits(q) : "";
    const bookingCodeCandidates = q ? expandBookingCodeSearch(q) : [];
    const where: Prisma.ReservationWhereInput = {
      ...baseWhere,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(q
        ? {
            OR: [
              { reservationCode: { contains: q, mode: "insensitive" } },
              { groupCode: { contains: q, mode: "insensitive" } },
              ...(bookingCodeCandidates.length > 0
                ? [
                    { reservationCode: { in: bookingCodeCandidates } },
                    { groupCode: { in: bookingCodeCandidates } },
                  ]
                : []),
              { guestDisplayName: { contains: q, mode: "insensitive" } },
              { guestPhone: { contains: q } },
              ...(normalizedQ.length >= 6 && normalizedQ !== q
                ? [{ guestPhone: { contains: normalizedQ } }]
                : []),
              { guestEmail: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const [total, items, allForSummary] = await Promise.all([
      this.prisma.reservation.count({ where }),
      this.prisma.reservation.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        skip,
        take: query.limit,
        include: {
          room: {
            select: { id: true, roomNumber: true, floor: true },
          },
          roomType: {
            select: { id: true, name: true },
          },
          chargeLines: {
            where: { lineType: "ROOM_NIGHT" },
            select: { totalSnapshot: true },
          },
        },
      }),
      this.prisma.reservation.findMany({
        where: baseWhere,
        select: {
          status: true,
          chargeLines: {
            where: { lineType: "ROOM_NIGHT" },
            select: { totalSnapshot: true },
          },
        },
      }),
    ]);

    let confirmedCount = 0;
    let arrivalReadyCount = 0;
    let checkedInCount = 0;
    let cancelledCount = 0;
    let projectedTotalVnd = 0;
    let actualCheckedInVnd = 0;

    for (const row of allForSummary) {
      const amount = row.chargeLines.reduce((sum, l) => sum + Number(l.totalSnapshot ?? 0), 0);
      if (row.status === ReservationStatus.CONFIRMED) {
        confirmedCount += 1;
        projectedTotalVnd += amount;
      } else if (row.status === ReservationStatus.ARRIVAL_READY) {
        arrivalReadyCount += 1;
        projectedTotalVnd += amount;
      } else if (row.status === ReservationStatus.CHECKED_IN) {
        checkedInCount += 1;
        actualCheckedInVnd += amount;
      } else if (
        row.status === ReservationStatus.CANCELLED ||
        row.status === ReservationStatus.NO_SHOW
      ) {
        cancelledCount += 1;
      }
    }

    return {
      items: items.map((item) => ({
        id: item.id,
        reservationCode: item.reservationCode,
        groupCode: item.groupCode ?? null,
        status: item.status,
        bookingChannel: item.bookingChannel ?? "VIETSAGE_BOOKING",
        guestDisplayName: item.guestDisplayName,
        guestPhone: item.guestPhone ?? null,
        guestEmail: item.guestEmail ?? null,
        guestCount: item.guestCount ?? null,
        roomTypeId: item.roomTypeId ?? null,
        roomTypeName: item.roomType?.name ?? item.roomTypeSnapshot ?? null,
        roomId: item.roomId ?? null,
        roomNumber: item.room?.roomNumber ?? null,
        plannedCheckInAt: item.plannedCheckInAt.toISOString(),
        plannedCheckOutAt: item.plannedCheckOutAt.toISOString(),
        totalAmount: item.chargeLines.reduce((sum, l) => sum + Number(l.totalSnapshot ?? 0), 0),
        createdAt: item.createdAt.toISOString(),
      })),
      total,
      page: query.page,
      limit: query.limit,
      summary: {
        totalBookings: allForSummary.length,
        confirmedCount,
        arrivalReadyCount,
        checkedInCount,
        cancelledCount,
        projectedTotalVnd,
        actualCheckedInVnd,
      },
    };
  }

  async getAdminOverview(query: AdminDirectBookingOverviewQueryDto) {
    const q = query.q?.trim();
    const thirtyDaysAgo = startOfPlainDate(
      addDaysYmd(todayYmd(VIETNAM_TIME_ZONE), -30),
      VIETNAM_TIME_ZONE,
    );

    const hotelWhere: Prisma.HotelWhereInput = {
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { code: { contains: q, mode: "insensitive" } },
              { province: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(query.published === "PUBLISHED"
        ? { directBookingConfig: { isPublished: true } }
        : query.published === "UNPUBLISHED"
          ? {
              OR: [
                { directBookingConfig: { is: null } },
                { directBookingConfig: { isPublished: false } },
              ],
            }
          : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const [
      total,
      hotels,
      totalHotelsAll,
      publishedHotelsCount,
      autoAssignHotelsCount,
      recentDirectBookings,
    ] = await Promise.all([
      this.prisma.hotel.count({ where: hotelWhere }),
      this.prisma.hotel.findMany({
        where: hotelWhere,
        orderBy: [{ createdAt: "desc" }],
        skip,
        take: query.limit,
        select: {
          id: true,
          code: true,
          name: true,
          status: true,
          tenantId: true,
          tenant: { select: { name: true } },
          directBookingConfig: {
            select: {
              isPublished: true,
              slug: true,
              autoAssignRoom: true,
            },
          },
          roomTypes: {
            select: {
              id: true,
              isListedOnline: true,
            },
          },
        },
      }),
      this.prisma.hotel.count(),
      this.prisma.hotelDirectBookingConfig.count({ where: { isPublished: true } }),
      this.prisma.hotelDirectBookingConfig.count({ where: { autoAssignRoom: true } }),
      this.prisma.reservation.findMany({
        where: {
          bookingChannel: "VIETSAGE_BOOKING",
          createdAt: { gte: thirtyDaysAgo },
          status: { notIn: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW, ReservationStatus.PAYMENT_PENDING, ReservationStatus.PAYMENT_EXPIRED] },
        },
        select: {
          hotelId: true,
          chargeLines: {
            where: { lineType: "ROOM_NIGHT" },
            select: { totalSnapshot: true },
          },
        },
      }),
    ]);

    const bookingStatsByHotel = new Map<string, { count: number; revenue: number }>();
    let totalDirectBookings30d = 0;
    let directRevenue30d = 0;

    for (const row of recentDirectBookings) {
      const amount = row.chargeLines.reduce((sum, l) => sum + Number(l.totalSnapshot ?? 0), 0);
      totalDirectBookings30d += 1;
      directRevenue30d += amount;
      const current = bookingStatsByHotel.get(row.hotelId) ?? { count: 0, revenue: 0 };
      current.count += 1;
      current.revenue += amount;
      bookingStatsByHotel.set(row.hotelId, current);
    }

    return {
      summary: {
        totalHotels: totalHotelsAll,
        publishedHotels: publishedHotelsCount,
        autoAssignHotels: autoAssignHotelsCount,
        totalDirectBookings30d,
        directRevenue30d,
      },
      items: hotels.map((h) => {
        const stats = bookingStatsByHotel.get(h.id) ?? { count: 0, revenue: 0 };
        return {
          hotelId: h.id,
          hotelCode: h.code,
          hotelName: h.name,
          tenantId: h.tenantId,
          tenantName: h.tenant?.name ?? null,
          hotelStatus: h.status,
          hasConfig: Boolean(h.directBookingConfig),
          isPublished: Boolean(h.directBookingConfig?.isPublished),
          slug: h.directBookingConfig?.slug ?? null,
          autoAssignRoom: Boolean(h.directBookingConfig?.autoAssignRoom),
          listedRoomTypesCount: h.roomTypes.filter((rt) => rt.isListedOnline).length,
          totalRoomTypesCount: h.roomTypes.length,
          directBookingsCount30d: stats.count,
          directRevenue30d: stats.revenue,
        };
      }),
      page: query.page,
      limit: query.limit,
      total,
    };
  }

  async listHotelDeposits(hotelId: string, query: ListDirectBookingDepositsQueryDto) {
    const environment = sepayEnvironment();
    const configRow =
      typeof this.prisma.hotelDirectBookingConfig?.findUnique === "function"
        ? await this.prisma.hotelDirectBookingConfig.findUnique({
            where: { hotelId },
            select: {
              payoutBankCode: true,
              payoutAccountNumber: true,
              payoutAccountName: true,
            },
          })
        : null;
    const payoutAccount = {
      bankCode: configRow?.payoutBankCode ?? "",
      accountNumber: configRow?.payoutAccountNumber ?? "",
      accountName: configRow?.payoutAccountName ?? "",
      ready: Boolean(
        configRow?.payoutBankCode && configRow?.payoutAccountNumber && configRow?.payoutAccountName,
      ),
    };

    if (!environment) {
      return {
        summary: {
          totalCollected: 0,
          pendingPayout: 0,
          settledAmount: 0,
          pendingCount: 0,
          settledCount: 0,
        },
        batchSummary: {
          availableForRequest: 0,
          availableCount: 0,
          requestedPayout: 0,
          requestedCount: 0,
          openBatchCount: 0,
        },
        payoutAccount,
        items: [],
        page: query.page,
        limit: query.limit,
        total: 0,
      };
    }

    const q = query.q?.trim();
    const normalizedQ = q ? normalizePhoneDigits(q) : "";
    const codeCandidates = q ? expandBookingCodeSearch(q) : [];
    const monthRange = resolveVietnamMonthRange(query.month);
    const baseWhere: Prisma.DirectBookingHoldWhereInput = {
      hotelId,
      environment,
      status: "PAID",
      ...(monthRange ? { paidAt: { gte: monthRange.start, lt: monthRange.end } } : {}),
    };
    const searchWhere: Prisma.DirectBookingHoldWhereInput = q
      ? {
          OR: [
            { code: { contains: q, mode: "insensitive" } },
            ...(codeCandidates.length > 0 ? [{ code: { in: codeCandidates } }] : []),
            { reference: { contains: q, mode: "insensitive" } },
            { settlementRef: { contains: q, mode: "insensitive" } },
            { guestPhone: { contains: q } },
            ...(normalizedQ.length >= 6 && normalizedQ !== q
              ? [{ guestPhone: { contains: normalizedQ } }]
              : []),
          ],
        }
      : {};
    const statusWhere: Prisma.DirectBookingHoldWhereInput =
      query.status === "PENDING_PAYOUT"
        ? { ...baseWhere, settledAt: null, payoutBatchId: null }
        : query.status === "IN_BATCH"
          ? { ...baseWhere, settledAt: null, payoutBatchId: { not: null } }
          : query.status === "SETTLED"
            ? { ...baseWhere, settledAt: { not: null } }
            : baseWhere;
    const filterWhere: Prisma.DirectBookingHoldWhereInput = {
      ...statusWhere,
      ...searchWhere,
    };

    const skip = (query.page - 1) * query.limit;

    const [pendingAgg, settledAgg, requestedBatchAgg, total, holds] = await Promise.all([
      this.prisma.directBookingHold.aggregate({
        where: { ...baseWhere, settledAt: null },
        _sum: { depositAmount: true },
        _count: { code: true },
      }),
      this.prisma.directBookingHold.aggregate({
        where: { ...baseWhere, settledAt: { not: null } },
        _sum: { depositAmount: true },
        _count: { code: true },
      }),
      typeof this.prisma.directBookingPayoutBatch?.aggregate === "function"
        ? this.prisma.directBookingPayoutBatch.aggregate({
            where: { hotelId, environment, status: "REQUESTED" },
            _sum: { totalAmount: true, holdCount: true },
            _count: { id: true },
          })
        : Promise.resolve({
            _sum: { totalAmount: 0, holdCount: 0 },
            _count: { id: 0 },
          }),
      this.prisma.directBookingHold.count({ where: filterWhere }),
      this.prisma.directBookingHold.findMany({
        where: filterWhere,
        select: {
          code: true,
          depositPercent: true,
          depositAmount: true,
          totalAmount: true,
          guestPhone: true,
          checkInAt: true,
          checkOutAt: true,
          paidAt: true,
          reference: true,
          settledAt: true,
          settlementRef: true,
          payoutBatchId: true,
          payoutBatch: { select: { code: true } },
          snapshot: true,
        },
        orderBy: [{ paidAt: "desc" }, { code: "desc" }],
        skip,
        take: query.limit,
      }),
    ]);

    const pendingPayout = Number(pendingAgg._sum.depositAmount ?? 0);
    const settledAmount = Number(settledAgg._sum.depositAmount ?? 0);
    const pendingCount = pendingAgg._count.code;
    const settledCount = settledAgg._count.code;
    const requestedPayout = Number(requestedBatchAgg._sum.totalAmount ?? 0);
    const requestedCount = Number(requestedBatchAgg._sum.holdCount ?? 0);
    const openBatchCount = Number(requestedBatchAgg._count.id ?? 0);
    const availableForRequest = Math.max(0, pendingPayout - requestedPayout);
    const availableCount = Math.max(0, pendingCount - requestedCount);

    return {
      summary: {
        totalCollected: pendingPayout + settledAmount,
        pendingPayout,
        settledAmount,
        pendingCount,
        settledCount,
      },
      batchSummary: {
        availableForRequest,
        availableCount,
        requestedPayout,
        requestedCount,
        openBatchCount,
      },
      payoutAccount,
      items: holds.map((h) => {
        const snap = (h.snapshot ?? {}) as { guestName?: string };
        return {
          code: h.code,
          depositPercent: h.depositPercent,
          depositAmount: h.depositAmount,
          totalAmount: h.totalAmount,
          guestName: snap.guestName ?? "",
          guestPhone: h.guestPhone,
          checkInAt: h.checkInAt,
          checkOutAt: h.checkOutAt,
          paidAt: h.paidAt,
          reference: h.reference,
          settledAt: h.settledAt,
          settlementRef: h.settlementRef,
          payoutBatchId: h.payoutBatchId ?? null,
          payoutBatchCode: h.payoutBatch?.code ?? null,
          payoutStatus: h.settledAt
            ? ("SETTLED" as const)
            : h.payoutBatchId
              ? ("IN_BATCH" as const)
              : ("PENDING_PAYOUT" as const),
        };
      }),
      page: query.page,
      limit: query.limit,
      total,
    };
  }

  async updateHotelPayoutAccount(hotelId: string, dto: UpdateHotelPayoutAccountDto) {
    await ensureDirectBookingConfig(this.prisma, hotelId);
    const payoutBankCode = dto.bankCode.trim().toUpperCase();
    const payoutAccountNumber = dto.accountNumber.trim();
    const payoutAccountName = dto.accountName.trim().toUpperCase();
    const environment = sepayEnvironment();

    await this.prisma.$transaction(async (tx) => {
      await tx.hotelDirectBookingConfig.update({
        where: { hotelId },
        data: { payoutBankCode, payoutAccountNumber, payoutAccountName },
      });
      if (environment) {
        await tx.directBookingPayoutBatch.updateMany({
          where: { hotelId, environment, status: "REQUESTED" },
          data: { payoutBankCode, payoutAccountNumber, payoutAccountName },
        });
      }
    });

    return {
      payoutAccount: {
        bankCode: payoutBankCode,
        accountNumber: payoutAccountNumber,
        accountName: payoutAccountName,
        ready: true,
      },
    };
  }

  async listHotelPayoutBatches(hotelId: string, query: ListHotelPayoutBatchesQueryDto) {
    const environment = sepayEnvironment();
    if (!environment) {
      return { items: [], page: query.page, limit: query.limit, total: 0 };
    }
    const monthRange = resolveVietnamMonthRange(query.month);
    const where: Prisma.DirectBookingPayoutBatchWhereInput = {
      hotelId,
      environment,
      ...(query.status !== "ALL" ? { status: query.status } : {}),
      ...(monthRange ? { requestedAt: { gte: monthRange.start, lt: monthRange.end } } : {}),
    };
    const skip = (query.page - 1) * query.limit;

    const [total, batches] = await Promise.all([
      this.prisma.directBookingPayoutBatch.count({ where }),
      this.prisma.directBookingPayoutBatch.findMany({
        where,
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
        skip,
        take: query.limit,
      }),
    ]);

    return {
      items: batches.map((b) => ({
        id: b.id,
        code: b.code,
        status: b.status,
        source: b.source,
        periodMonth: b.periodMonth,
        totalAmount: b.totalAmount,
        holdCount: b.holdCount,
        payoutBankCode: b.payoutBankCode,
        payoutAccountNumber: b.payoutAccountNumber,
        payoutAccountName: b.payoutAccountName,
        requestedAt: b.requestedAt,
        paidAt: b.paidAt,
        bankReference: b.bankReference,
        note: b.note,
        cancelledAt: b.cancelledAt,
        cancelReason: b.cancelReason,
      })),
      page: query.page,
      limit: query.limit,
      total,
    };
  }

  async getHotelPayoutBatchDetail(hotelId: string, batchId: string) {
    const environment = sepayEnvironment();
    if (!environment) {
      throw new NotFoundException("Không tìm thấy đợt tất toán.");
    }
    const batch = await this.prisma.directBookingPayoutBatch.findFirst({
      where: { id: batchId, hotelId, environment },
      include: {
        holds: {
          select: {
            code: true,
            depositPercent: true,
            depositAmount: true,
            totalAmount: true,
            guestPhone: true,
            checkInAt: true,
            checkOutAt: true,
            paidAt: true,
            reference: true,
            settledAt: true,
            settlementRef: true,
            snapshot: true,
          },
          orderBy: [{ paidAt: "desc" }, { code: "desc" }],
        },
      },
    });
    if (!batch) {
      throw new NotFoundException("Không tìm thấy đợt tất toán.");
    }
    return {
      batch: {
        id: batch.id,
        code: batch.code,
        status: batch.status,
        source: batch.source,
        periodMonth: batch.periodMonth,
        totalAmount: batch.totalAmount,
        holdCount: batch.holdCount,
        payoutBankCode: batch.payoutBankCode,
        payoutAccountNumber: batch.payoutAccountNumber,
        payoutAccountName: batch.payoutAccountName,
        requestedAt: batch.requestedAt,
        paidAt: batch.paidAt,
        bankReference: batch.bankReference,
        note: batch.note,
        cancelledAt: batch.cancelledAt,
        cancelReason: batch.cancelReason,
      },
      holds: batch.holds.map((h) => {
        const snap = (h.snapshot ?? {}) as { guestName?: string };
        return {
          code: h.code,
          depositPercent: h.depositPercent,
          depositAmount: h.depositAmount,
          totalAmount: h.totalAmount,
          guestName: snap.guestName ?? "",
          guestPhone: h.guestPhone,
          checkInAt: h.checkInAt,
          checkOutAt: h.checkOutAt,
          paidAt: h.paidAt,
          reference: h.reference,
          settledAt: h.settledAt,
          settlementRef: h.settlementRef,
        };
      }),
    };
  }

  async createHotelPayoutBatch(
    hotelId: string,
    actorUserId: string,
    dto: CreateHotelPayoutBatchDto,
  ) {
    const environment = sepayEnvironment();
    if (!environment) {
      throw new BadRequestException("Hệ thống thu hộ chưa sẵn sàng.");
    }
    const monthRange = resolveVietnamMonthRange(dto.month);

    return this.prisma.$transaction(async (tx) => {
      const config = await tx.hotelDirectBookingConfig.findUnique({
        where: { hotelId },
        select: {
          payoutBankCode: true,
          payoutAccountNumber: true,
          payoutAccountName: true,
        },
      });
      if (
        !config?.payoutBankCode ||
        !config?.payoutAccountNumber ||
        !config?.payoutAccountName
      ) {
        throw new BadRequestException(
          "Vui lòng cấu hình tài khoản ngân hàng nhận tiền trước khi gửi yêu cầu tất toán.",
        );
      }

      const holds = await tx.directBookingHold.findMany({
        where: {
          hotelId,
          environment,
          status: "PAID",
          settledAt: null,
          payoutBatchId: null,
          ...(monthRange ? { paidAt: { gte: monthRange.start, lt: monthRange.end } } : {}),
        },
        select: { code: true, depositAmount: true },
        orderBy: [{ paidAt: "asc" }, { code: "asc" }],
      });
      if (holds.length === 0) {
        throw new ConflictException(
          "Không còn đơn thu hộ khả dụng nào để gửi yêu cầu tất toán.",
        );
      }

      const totalAmount = holds.reduce((sum, h) => sum + Number(h.depositAmount), 0);
      const batch = await tx.directBookingPayoutBatch.create({
        data: {
          code: generatePayoutBatchCode(),
          hotelId,
          environment,
          status: "REQUESTED",
          source: "HOTEL_REQUEST",
          periodMonth: dto.month ?? null,
          totalAmount,
          holdCount: holds.length,
          payoutBankCode: config.payoutBankCode,
          payoutAccountNumber: config.payoutAccountNumber,
          payoutAccountName: config.payoutAccountName,
          requestedBy: actorUserId,
          note: dto.note?.trim() || null,
        },
      });

      const updated = await tx.directBookingHold.updateMany({
        where: {
          code: { in: holds.map((h) => h.code) },
          hotelId,
          environment,
          status: "PAID",
          settledAt: null,
          payoutBatchId: null,
        },
        data: { payoutBatchId: batch.id },
      });
      if (updated.count !== holds.length) {
        throw new ConflictException(
          "Danh sách đơn thu hộ vừa thay đổi. Vui lòng tải lại và thử lại.",
        );
      }

      return {
        batch: {
          id: batch.id,
          code: batch.code,
          status: batch.status,
          source: batch.source,
          periodMonth: batch.periodMonth,
          totalAmount: batch.totalAmount,
          holdCount: batch.holdCount,
          payoutBankCode: batch.payoutBankCode,
          payoutAccountNumber: batch.payoutAccountNumber,
          payoutAccountName: batch.payoutAccountName,
          requestedAt: batch.requestedAt,
          note: batch.note,
        },
      };
    });
  }

  async cancelHotelPayoutBatch(
    hotelId: string,
    batchId: string,
    actorUserId: string,
    dto: CancelHotelPayoutBatchDto,
  ) {
    const environment = sepayEnvironment();
    if (!environment) {
      throw new NotFoundException("Không tìm thấy đợt tất toán.");
    }
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.directBookingPayoutBatch.findFirst({
        where: { id: batchId, hotelId, environment },
      });
      if (!batch) {
        throw new NotFoundException("Không tìm thấy đợt tất toán.");
      }
      if (batch.status !== "REQUESTED") {
        throw new ConflictException("Chỉ có thể hủy yêu cầu tất toán khi VietSage chưa chi trả.");
      }

      await tx.directBookingHold.updateMany({
        where: { payoutBatchId: batch.id, settledAt: null },
        data: { payoutBatchId: null },
      });
      await tx.directBookingPayoutBatch.update({
        where: { id: batch.id },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelledBy: actorUserId,
          cancelReason: dto.reason?.trim() || "Khách sạn tự hủy yêu cầu",
        },
      });

      return { cancelled: true, batchId: batch.id, batchCode: batch.code };
    });
  }

  async adminPublishHotel(hotelId: string, isPublished: boolean) {
    await ensureDirectBookingConfig(this.prisma, hotelId);
    const updated = await this.prisma.hotelDirectBookingConfig.update({
      where: { hotelId },
      data: { isPublished },
    });
    return {
      config: await this.mapConfig(updated),
      publicBookingUrl: this.buildPublicBookingUrl(updated.slug),
    };
  }
}
