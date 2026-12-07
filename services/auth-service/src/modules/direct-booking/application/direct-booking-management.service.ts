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
import {
  AdminDirectBookingOverviewQueryDto,
  DeleteDirectBookingMediaDto,
  ListDirectBookingOrdersQueryDto,
  UpdateDirectBookingConfigDto,
  UpdateDirectBookingRoomTypeDto,
  UploadDirectBookingMediaDto,
} from "../domain/schemas/direct-booking.schema";
import {
  buildHotelMediaKey,
  extractHotelMediaKeyFromUrl,
  MAX_MEDIA_FILE_BYTES,
} from "../infrastructure/storage/local-disk-media-storage.service";
import { MEDIA_STORAGE_PORT, type MediaStoragePort } from "../infrastructure/storage/media-storage.port";
import {
  ensureDirectBookingConfig,
  ensureHotelConfirmationTemplate,
  normalizePhoneDigits,
  normalizeRoomTypeKey,
} from "./direct-booking-config.helper";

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

  private mapConfig(config: any) {
    return {
      hotelId: config.hotelId,
      isPublished: Boolean(config.isPublished),
      slug: config.slug,
      displayName: config.displayName ?? null,
      city: config.city ?? null,
      address: config.address ?? null,
      description: config.description ?? null,
      starRating: Number(config.starRating ?? 4),
      thumbnailUrl: config.thumbnailUrl ?? null,
      galleryImages: Array.isArray(config.galleryImages) ? config.galleryImages : [],
      hotlinePhone: config.hotlinePhone ?? null,
      cancellationPolicy: config.cancellationPolicy ?? null,
      autoAssignRoom: Boolean(config.autoAssignRoom),
      paymentMode: config.paymentMode,
      maxRoomsPerBooking: Number(config.maxRoomsPerBooking ?? 3),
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
    const confirmationTemplate = await ensureHotelConfirmationTemplate(
      this.prisma,
      hotelId,
      config.displayName ?? undefined,
    );

    return {
      config: this.mapConfig(config),
      confirmationTemplate: this.mapTemplate(confirmationTemplate),
      publicBookingUrl: this.buildPublicBookingUrl(config.slug),
      stripeEnabled: this.appConfig.directBooking.stripeEnabled,
    };
  }

  async updateHotelConfig(hotelId: string, dto: UpdateDirectBookingConfigDto) {
    if (!this.appConfig.directBooking.stripeEnabled && dto.paymentMode === "ONLINE_FULL") {
      throw new BadRequestException("STRIPE_DISABLED_FOR_DIRECT_BOOKING");
    }

    const existing = await ensureDirectBookingConfig(this.prisma, hotelId);
    await ensureHotelConfirmationTemplate(this.prisma, hotelId, existing.displayName ?? undefined);

    if (dto.slug && dto.slug !== existing.slug) {
      const slugTaken = await this.prisma.hotelDirectBookingConfig.findUnique({
        where: { slug: dto.slug },
        select: { hotelId: true },
      });
      if (slugTaken && slugTaken.hotelId !== hotelId) {
        throw new ConflictException("DIRECT_BOOKING_SLUG_CONFLICT");
      }
    }

    const configData: Prisma.HotelDirectBookingConfigUpdateInput = {
      ...(dto.isPublished !== undefined ? { isPublished: dto.isPublished } : {}),
      ...(dto.slug !== undefined ? { slug: dto.slug } : {}),
      ...(dto.displayName !== undefined ? { displayName: dto.displayName } : {}),
      ...(dto.city !== undefined ? { city: dto.city } : {}),
      ...(dto.address !== undefined ? { address: dto.address } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.starRating !== undefined ? { starRating: dto.starRating } : {}),
      ...(dto.thumbnailUrl !== undefined ? { thumbnailUrl: dto.thumbnailUrl } : {}),
      ...(dto.galleryImages !== undefined ? { galleryImages: dto.galleryImages } : {}),
      ...(dto.hotlinePhone !== undefined ? { hotlinePhone: dto.hotlinePhone } : {}),
      ...(dto.cancellationPolicy !== undefined
        ? { cancellationPolicy: dto.cancellationPolicy }
        : {}),
      ...(dto.autoAssignRoom !== undefined ? { autoAssignRoom: dto.autoAssignRoom } : {}),
      ...(dto.paymentMode !== undefined ? { paymentMode: dto.paymentMode } : {}),
      ...(dto.maxRoomsPerBooking !== undefined
        ? { maxRoomsPerBooking: dto.maxRoomsPerBooking }
        : {}),
    };

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const updatedConfig = await tx.hotelDirectBookingConfig.update({
          where: { hotelId },
          data: configData,
        });

        let updatedTemplate = await tx.hotelConfirmationTemplate.findUnique({
          where: { hotelId },
        });
        if (dto.confirmationTemplate) {
          const tpl = dto.confirmationTemplate;
          updatedTemplate = await tx.hotelConfirmationTemplate.upsert({
            where: { hotelId },
            create: {
              hotelId,
              title: tpl.title ?? "PHIẾU XÁC NHẬN ĐẶT PHÒNG",
              subtitle: tpl.subtitle ?? updatedConfig.displayName ?? null,
              contactInfo: tpl.contactInfo ?? null,
              checkInPolicy: tpl.checkInPolicy ?? null,
              checkOutPolicy: tpl.checkOutPolicy ?? null,
              paymentTerms: tpl.paymentTerms ?? null,
              footerNotes: tpl.footerNotes ?? null,
              showLogo: tpl.showLogo ?? true,
              showPriceBreakdown: tpl.showPriceBreakdown ?? true,
            },
            update: {
              ...(tpl.title !== undefined ? { title: tpl.title } : {}),
              ...(tpl.subtitle !== undefined ? { subtitle: tpl.subtitle } : {}),
              ...(tpl.contactInfo !== undefined ? { contactInfo: tpl.contactInfo } : {}),
              ...(tpl.checkInPolicy !== undefined ? { checkInPolicy: tpl.checkInPolicy } : {}),
              ...(tpl.checkOutPolicy !== undefined ? { checkOutPolicy: tpl.checkOutPolicy } : {}),
              ...(tpl.paymentTerms !== undefined ? { paymentTerms: tpl.paymentTerms } : {}),
              ...(tpl.footerNotes !== undefined ? { footerNotes: tpl.footerNotes } : {}),
              ...(tpl.showLogo !== undefined ? { showLogo: tpl.showLogo } : {}),
              ...(tpl.showPriceBreakdown !== undefined
                ? { showPriceBreakdown: tpl.showPriceBreakdown }
                : {}),
            },
          });
        }

        return { updatedConfig, updatedTemplate };
      });

      if (dto.thumbnailUrl !== undefined || dto.galleryImages !== undefined) {
        await this.cleanupRemovedHotelMedia(
          hotelId,
          this.collectHotelConfigMediaUrls(existing),
          this.collectHotelConfigMediaUrls(updated.updatedConfig),
        );
      }

      return {
        config: this.mapConfig(updated.updatedConfig),
        confirmationTemplate: updated.updatedTemplate
          ? this.mapTemplate(updated.updatedTemplate)
          : null,
        publicBookingUrl: this.buildPublicBookingUrl(updated.updatedConfig.slug),
        stripeEnabled: this.appConfig.directBooking.stripeEnabled,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("DIRECT_BOOKING_SLUG_CONFLICT");
      }
      throw error;
    }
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
    };

    const normalizedQ = q ? normalizePhoneDigits(q) : "";
    const where: Prisma.ReservationWhereInput = {
      ...baseWhere,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(q
        ? {
            OR: [
              { reservationCode: { contains: q, mode: "insensitive" } },
              { groupCode: { contains: q, mode: "insensitive" } },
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
          status: { notIn: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW] },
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

  async adminPublishHotel(hotelId: string, isPublished: boolean) {
    await ensureDirectBookingConfig(this.prisma, hotelId);
    const updated = await this.prisma.hotelDirectBookingConfig.update({
      where: { hotelId },
      data: { isPublished },
    });
    return {
      config: this.mapConfig(updated),
      publicBookingUrl: this.buildPublicBookingUrl(updated.slug),
    };
  }
}
