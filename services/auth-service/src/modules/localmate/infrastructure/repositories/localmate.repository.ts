import { Injectable } from "@nestjs/common";
import { LocalMateStatus, Prisma, TourScope } from "@prisma/client";
import { PrismaService } from "../../../../prisma/prisma.service";
import type {
  CreateLocalMateGuideDto,
  UpdateLocalMateGuideDto,
  ListLocalMateGuidesQueryDto,
  ListAdminLocalMateToursQueryDto,
} from "../../domain/schemas/localmate.schema";

export type GeographicBounds = {
  minLatitude: number;
  maxLatitude: number;
  minLongitude: number;
  maxLongitude: number;
};

@Injectable()
export class LocalMateRepository {
  constructor(private readonly prisma: PrismaService) {}

  async generateNextGuideCode(): Promise<string> {
    const [count, latest] = await Promise.all([
      this.prisma.localMateProfile.count(),
      this.prisma.localMateProfile.findFirst?.({
        orderBy: { guideCode: "desc" },
        select: { guideCode: true },
      }) ?? Promise.resolve(null),
    ]);
    const match = latest?.guideCode?.match(/^LM-(\d+)$/);
    const maxParsed = match ? Number.parseInt(match[1], 10) : 0;
    const nextNumber = Math.max(count, Number.isFinite(maxParsed) ? maxParsed : 0) + 1;
    const sequence = String(nextNumber).padStart(3, "0");
    return `LM-${sequence}`;
  }

  async findUserByEmail(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
    });
  }

  async findUserById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
    });
  }

  async findRoleByCode(code: string) {
    return this.prisma.role.findUnique({
      where: { code },
    });
  }

  async findRootTenant() {
    return this.prisma.tenant.findUnique({
      where: { code: "VIETSAGE_ROOT" },
    });
  }

  async createGuideUser(params: {
    email: string;
    fullName: string;
    passwordHash: string;
    roleId?: string;
    tenantId?: string;
  }) {
    return this.prisma.user.create({
      data: {
        email: params.email,
        fullName: params.fullName,
        passwordHash: params.passwordHash,
        status: "ACTIVE",
        userType: "PARTNER",
        ...(params.roleId && {
          userRoles: {
            create: {
              roleId: params.roleId,
              status: "ACTIVE",
            },
          },
        }),
        ...(params.tenantId && {
          tenantUsers: {
            create: {
              tenantId: params.tenantId,
              status: "ACTIVE",
            },
          },
        }),
      },
    });
  }

  async updateUserStatus(userId: string, status: "ACTIVE" | "DISABLED") {
    return this.prisma.user.update({
      where: { id: userId },
      data: { status },
    });
  }

  async createGuide(dto: CreateLocalMateGuideDto) {
    const guideCode = dto.guideCode || (await this.generateNextGuideCode());
    return this.prisma.localMateProfile.create({
      data: {
        guideCode,
        userId: dto.userId || null,
        tenantId: dto.tenantId || null,
        position: dto.position || "GUIDE",
        fullName: dto.fullName,
        phone: dto.phone,
        email: dto.email || null,
        avatarUrl: dto.avatarUrl,
        status: dto.status || LocalMateStatus.PENDING,
        languages: dto.languages,
        operatingRegions: dto.operatingRegions,
        specialties: dto.specialties,
        bio: dto.bio || null,
        serviceLatitude: dto.serviceLatitude ?? null,
        serviceLongitude: dto.serviceLongitude ?? null,
        dailyRateVnd: dto.dailyRateVnd,
      },
      include: {
        user: {
          select: { id: true, email: true, fullName: true, status: true },
        },
        telegramBinding: {
          select: {
            id: true,
            telegramUserId: true,
            telegramChatId: true,
            pairedAt: true,
            revokedAt: true,
            blockedAt: true,
          },
        },
      },
    });
  }

  async updateGuide(id: string, dto: UpdateLocalMateGuideDto) {
    return this.prisma.localMateProfile.update({
      where: { id },
      data: {
        ...(dto.fullName !== undefined && { fullName: dto.fullName }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.email !== undefined && { email: dto.email || null }),
        ...(dto.avatarUrl !== undefined && { avatarUrl: dto.avatarUrl }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(dto.position !== undefined && { position: dto.position }),
        ...(dto.userId !== undefined && { userId: dto.userId || null }),
        ...(dto.tenantId !== undefined && { tenantId: dto.tenantId || null }),
        ...(dto.languages !== undefined && { languages: dto.languages }),
        ...(dto.operatingRegions !== undefined && { operatingRegions: dto.operatingRegions }),
        ...(dto.specialties !== undefined && { specialties: dto.specialties }),
        ...(dto.bio !== undefined && { bio: dto.bio || null }),
        ...(dto.serviceLatitude !== undefined && { serviceLatitude: dto.serviceLatitude }),
        ...(dto.serviceLongitude !== undefined && { serviceLongitude: dto.serviceLongitude }),
        ...(dto.dailyRateVnd !== undefined && { dailyRateVnd: dto.dailyRateVnd }),
      },
      include: {
        user: {
          select: { id: true, email: true, fullName: true, status: true },
        },
        telegramBinding: {
          select: {
            id: true,
            telegramUserId: true,
            telegramChatId: true,
            pairedAt: true,
            revokedAt: true,
            blockedAt: true,
          },
        },
      },
    });
  }

  async findGuideById(id: string) {
    return this.prisma.localMateProfile.findUnique({
      where: { id },
      include: {
        user: {
          select: { id: true, email: true, fullName: true, status: true },
        },
        telegramBinding: {
          select: {
            id: true,
            telegramUserId: true,
            telegramChatId: true,
            pairedAt: true,
            revokedAt: true,
            blockedAt: true,
          },
        },
      },
    });
  }

  async findGuideByCode(guideCode: string) {
    return this.prisma.localMateProfile.findUnique({
      where: { guideCode },
      include: {
        user: {
          select: { id: true, email: true, fullName: true, status: true },
        },
        telegramBinding: {
          select: {
            id: true,
            telegramUserId: true,
            telegramChatId: true,
            pairedAt: true,
            revokedAt: true,
            blockedAt: true,
          },
        },
      },
    });
  }

  async listGuides(query: ListLocalMateGuidesQueryDto) {
    const where: Prisma.LocalMateProfileWhereInput = {};

    if (query.status) {
      where.status = query.status;
    }
    if (query.region) {
      where.operatingRegions = { has: query.region };
    }
    if (query.language) {
      where.languages = { has: query.language };
    }
    if (query.position) {
      where.position = query.position;
    }
    if (query.tenantId) {
      where.tenantId = query.tenantId;
    }
    if (query.search) {
      where.OR = [
        { fullName: { contains: query.search, mode: "insensitive" } },
        { guideCode: { contains: query.search, mode: "insensitive" } },
        { bio: { contains: query.search, mode: "insensitive" } },
        { position: { contains: query.search, mode: "insensitive" } },
        { phone: { contains: query.search, mode: "insensitive" } },
        { email: { contains: query.search, mode: "insensitive" } },
        { operatingRegions: { has: query.search } },
        { specialties: { has: query.search } },
      ];
    }

    const total = await this.prisma.localMateProfile.count({ where });
    const page =
      query.summary === "true"
        ? Math.min(query.page, Math.max(1, Math.ceil(total / query.limit)))
        : query.page;
    const range: Prisma.LocalMateProfileFindManyArgs = {
      where,
      skip: (page - 1) * query.limit,
      take: query.limit,
      orderBy: [{ rating: "desc" }, { createdAt: "desc" }, { id: "asc" }],
    };
    const items =
      query.summary === "true"
        ? await this.prisma.localMateProfile.findMany({
            ...range,
            select: {
              id: true,
              fullName: true,
              status: true,
              languages: true,
              operatingRegions: true,
              dailyRateVnd: true,
            },
          })
        : await this.prisma.localMateProfile.findMany({
            ...range,
            include: {
              user: { select: { id: true, email: true, fullName: true, status: true } },
              telegramBinding: {
                select: {
                  id: true,
                  telegramUserId: true,
                  telegramChatId: true,
                  pairedAt: true,
                  revokedAt: true,
                  blockedAt: true,
                },
              },
            },
          });

    return {
      items,
      total,
      page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    };
  }

  async findQualifiedGuides(
    options: {
      destination?: string;
      targetRegions?: string[];
      bounds?: GeographicBounds;
      fallbackRegions?: string[];
      limit?: number;
    } = {},
  ) {
    const locationConditions: Prisma.LocalMateProfileWhereInput[] = [];
    if (options.bounds) {
      locationConditions.push({
        serviceLatitude: { gte: options.bounds.minLatitude, lte: options.bounds.maxLatitude },
        serviceLongitude: { gte: options.bounds.minLongitude, lte: options.bounds.maxLongitude },
      });
      for (const region of options.fallbackRegions ?? []) {
        locationConditions.push({
          serviceLatitude: null,
          serviceLongitude: null,
          operatingRegions: { has: region },
        });
      }
    }

    const regionConditions: Prisma.LocalMateProfileWhereInput[] = [];
    if (options.targetRegions && options.targetRegions.length > 0) {
      regionConditions.push({ operatingRegions: { hasSome: options.targetRegions } });
    } else if (options.destination) {
      regionConditions.push({ operatingRegions: { has: options.destination } });
    }

    return this.prisma.localMateProfile.findMany({
      where: {
        status: LocalMateStatus.QUALIFIED,
        ...(regionConditions.length > 0 ? { AND: regionConditions } : {}),
        ...(locationConditions.length > 0 ? { OR: locationConditions } : {}),
      },
      ...(options.limit ? { take: options.limit } : {}),
      orderBy: [{ rating: "desc" }, { totalReviews: "desc" }, { guideCode: "asc" }],
    });
  }

  async findHotelLocation(hotelId: string) {
    return this.prisma.hotel.findUnique({
      where: { id: hotelId },
      select: {
        id: true,
        name: true,
        provinceCode: true,
        province: true,
        area: true,
        latitude: true,
        longitude: true,
      },
    });
  }

  async findToursByDestination(
    options?:
      | {
          destination?: string;
          provinceCode?: string;
          tourScope?: TourScope;
          limit?: number;
        }
      | string,
    limit = 5,
  ) {
    const opts = typeof options === "string" ? { destination: options, limit } : options || {};
    const effectiveLimit = opts.limit ?? limit;

    const conditions: Prisma.LocalMateTourKnowledgeWhereInput[] = [];

    if (opts.destination) {
      conditions.push({
        title: { contains: opts.destination, mode: "insensitive" },
      });
    }

    if (opts.provinceCode) {
      conditions.push({ provinceCode: opts.provinceCode });
    }

    if (opts.tourScope) {
      conditions.push({ tourScope: opts.tourScope });
    }

    const where: Prisma.LocalMateTourKnowledgeWhereInput =
      conditions.length > 0 ? { AND: conditions } : {};

    return this.prisma.localMateTourKnowledge.findMany({
      where,
      take: effectiveLimit,
      orderBy: [{ createdAt: "desc" }, { tourCode: "asc" }],
    });
  }

  async findTourByCode(tourCode: string) {
    return this.prisma.localMateTourKnowledge.findUnique({
      where: { tourCode },
    });
  }

  async listTourKnowledge(limit = 50) {
    return this.prisma.localMateTourKnowledge.findMany({
      take: limit,
      orderBy: { tourCode: "asc" },
    });
  }

  async getGuideDirectoryStats() {
    const [statuses, telegramConnected] = await Promise.all([
      this.prisma.localMateProfile.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.localMateProfile.count({
        where: { telegramBinding: { is: { revokedAt: null, blockedAt: null } } },
      }),
    ]);
    const counts = Object.fromEntries(statuses.map((row) => [row.status, row._count._all]));
    return {
      total: statuses.reduce((sum, row) => sum + row._count._all, 0),
      qualified: counts.QUALIFIED ?? 0,
      pending: counts.PENDING ?? 0,
      telegramConnected,
    };
  }

  async listAdminTours(query: ListAdminLocalMateToursQueryDto) {
    const where: Prisma.LocalMateTourKnowledgeWhereInput = {
      ...(query.provinceCodes && { provinceCode: { in: query.provinceCodes } }),
      ...(query.scope === "LOCAL"
        ? { tourScope: { in: ["LOCAL", "REGIONAL_DAYTRIP"] } }
        : query.scope && { tourScope: query.scope }),
      ...(query.duration && { duration: query.duration }),
    };
    if (query.search) {
      const match = { contains: query.search, mode: "insensitive" } as const;
      where.OR = [
        { title: match },
        { tourCode: match },
        { province: match },
        { highlights: { has: query.search } },
        { content: match },
      ];
    }
    const total = await this.prisma.localMateTourKnowledge.count({ where });
    const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.limit)));
    const items = await this.prisma.localMateTourKnowledge.findMany({
      where,
      skip: (page - 1) * query.limit,
      take: query.limit,
      orderBy: [{ createdAt: "desc" }, { tourCode: "asc" }],
      select: {
        id: true,
        title: true,
        provinceCode: true,
        province: true,
        tourScope: true,
        duration: true,
      },
    });
    return { items, total, page, limit: query.limit };
  }

  async getTourDirectoryStats() {
    const [provinces, durations, withCoordinates] = await Promise.all([
      this.prisma.localMateTourKnowledge.groupBy({ by: ["provinceCode"], _count: { _all: true } }),
      this.prisma.localMateTourKnowledge.groupBy({
        by: ["duration"],
        orderBy: { duration: "asc" },
      }),
      this.prisma.localMateTourKnowledge.count({
        where: { latitude: { not: null }, longitude: { not: null } },
      }),
    ]);
    return {
      total: provinces.reduce((sum, row) => sum + row._count._all, 0),
      provinceCounts: Object.fromEntries(
        provinces.map((row) => [row.provinceCode, row._count._all]),
      ),
      durations: durations.map((row) => row.duration),
      withCoordinates,
    };
  }

  async searchTourKnowledge(query?: {
    destination?: string;
    search?: string;
    provinceCode?: string;
    tourScope?: TourScope;
    bounds?: GeographicBounds;
    fallbackProvinceCode?: string;
    limit?: number;
  }) {
    const conditions: Prisma.LocalMateTourKnowledgeWhereInput[] = [];

    if (query?.destination) {
      conditions.push({
        title: { contains: query.destination, mode: "insensitive" },
      });
    }

    if (query?.search) {
      conditions.push({
        OR: [
          { title: { contains: query.search, mode: "insensitive" } },
          { content: { contains: query.search, mode: "insensitive" } },
        ],
      });
    }

    if (query?.provinceCode) {
      conditions.push({ provinceCode: query.provinceCode });
    }

    if (query?.tourScope) {
      conditions.push({ tourScope: query.tourScope });
    }

    if (query?.bounds) {
      conditions.push({
        OR: [
          {
            latitude: { gte: query.bounds.minLatitude, lte: query.bounds.maxLatitude },
            longitude: { gte: query.bounds.minLongitude, lte: query.bounds.maxLongitude },
          },
          ...(query.fallbackProvinceCode
            ? [
                {
                  latitude: null,
                  longitude: null,
                  provinceCode: query.fallbackProvinceCode,
                },
              ]
            : []),
        ],
      });
    }

    const where: Prisma.LocalMateTourKnowledgeWhereInput =
      conditions.length > 0 ? { AND: conditions } : {};

    return this.prisma.localMateTourKnowledge.findMany({
      where,
      take: Math.min(query?.limit || 50, 100),
      orderBy: [{ createdAt: "desc" }, { tourCode: "asc" }],
    });
  }

  async findTourById(id: string) {
    return this.prisma.localMateTourKnowledge.findUnique({ where: { id } });
  }

  async createTour(data: Prisma.LocalMateTourKnowledgeCreateInput) {
    return this.prisma.localMateTourKnowledge.create({ data });
  }

  async updateTour(id: string, data: Prisma.LocalMateTourKnowledgeUpdateInput) {
    return this.prisma.localMateTourKnowledge.update({ where: { id }, data });
  }

  async deleteTour(id: string) {
    return this.prisma.localMateTourKnowledge.delete({ where: { id } });
  }

  async upsertTourKnowledge(data: {
    tourCode: string;
    title: string;
    duration: string;
    highlights: string[];
    content: string;
    sourceFileName?: string;
  }) {
    return this.prisma.localMateTourKnowledge.upsert({
      where: { tourCode: data.tourCode },
      update: { ...data },
      create: { ...data },
    });
  }

  async findActiveServiceForGuide(guideId: string, hotelId: string) {
    return this.prisma.marketplaceService.findFirst({
      where: {
        localMateProfileId: guideId,
        status: "ACTIVE",
        OR: [
          {
            serviceTenant: {
              hotelServiceLinks: {
                some: {
                  hotelId,
                  status: "ACTIVE",
                },
              },
            },
          },
          {
            serviceTenant: {
              hotel: {
                id: hotelId,
              },
            },
          },
        ],
      },
      select: {
        id: true,
        importKey: true,
        name: true,
        unitPrice: true,
        currency: true,
        pricingUnit: true,
        capacityAvailable: true,
      },
    });
  }

  async findActiveServiceForGuidePublic(guideId: string) {
    return this.prisma.marketplaceService.findFirst({
      where: {
        localMateProfileId: guideId,
        status: "ACTIVE",
        serviceTenant: {
          type: "SERVICE",
          serviceProfile: {
            status: "ACTIVE",
          },
        },
      },
      select: {
        id: true,
        importKey: true,
        name: true,
        unitPrice: true,
        currency: true,
        pricingUnit: true,
        capacityAvailable: true,
      },
    });
  }

  async findTelegramBinding(guideId: string) {
    return this.prisma.localMateTelegramBinding.findUnique({
      where: { localMateProfileId: guideId },
    });
  }

  async findOrdersByGuideId(guideId: string) {
    return this.prisma.marketplaceOrder.findMany({
      where: { assignedLocalMateProfileId: guideId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        payment: {
          select: {
            id: true,
            status: true,
            currency: true,
            tourTotalAmount: true,
            platformFeeAmount: true,
            guideRemainingAmount: true,
            paidAt: true,
          },
        },
        stay: {
          select: {
            guestDisplayName: true,
            guestPhone: true,
            room: {
              select: {
                roomNumber: true,
              },
            },
          },
        },

        publicSession: {
          select: {
            guestDisplayName: true,
            guestPhone: true,
            location: true,
          },
        },
        hotel: {
          select: {
            name: true,
          },
        },
      },
    });
  }

  async getPricingConfig() {
    return this.prisma.marketplacePricingConfig.upsert({
      where: { id: "default" },
      create: { id: "default" },
      update: {},
    });
  }

  async updatePricingConfig(actorId: string, rate: number) {
    return this.prisma.marketplacePricingConfig.upsert({
      where: { id: "default" },
      create: { id: "default", localMatePlatformFeeRate: rate, updatedBy: actorId },
      update: { localMatePlatformFeeRate: rate, updatedBy: actorId },
    });
  }
}
