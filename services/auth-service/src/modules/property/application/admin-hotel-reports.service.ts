import { Injectable, NotFoundException } from "@nestjs/common";
import {
  BcaSubmissionQueueStatus,
  BookingSourceCategory,
  ChannelConnectionStatus,
  GuestRequestStatus,
  GuestStayStatus,
  HotelFeatureStatus,
  ReservationStatus,
  RoomStatus,
} from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import type {
  AdminHotelReportDetailQuery,
  AdminHotelReportsOverviewQuery,
} from "../domain/schemas/admin-hotel-reports.schema";

const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TREND_DAYS = 90;

const ACTIVE_STAY_STATUSES: GuestStayStatus[] = [
  GuestStayStatus.CHECKED_IN,
  GuestStayStatus.ACTIVE,
  GuestStayStatus.CHECKOUT_PENDING,
];

const KBTT_ALERT_STATUSES: BcaSubmissionQueueStatus[] = [
  BcaSubmissionQueueStatus.FAILED,
  BcaSubmissionQueueStatus.MANUAL_REVIEW,
  BcaSubmissionQueueStatus.RETRY_WAIT,
];

const KBTT_PENDING_STATUSES: BcaSubmissionQueueStatus[] = [
  BcaSubmissionQueueStatus.PENDING,
  BcaSubmissionQueueStatus.PROCESSING,
  BcaSubmissionQueueStatus.RETRY_WAIT,
];

export type HotelActivityLevel = "busy" | "normal" | "quiet" | "inactive";

export interface AdminHotelReportOverviewItem {
  hotelId: string;
  code: string;
  name: string;
  ownerName?: string | null;
  status: string;
  province: string | null;
  area: string | null;
  totalRooms: number;
  occupiedRooms: number;
  availableCleanRooms: number;
  processingRooms: number;
  maintenanceRooms: number;
  occupancyRate: number;
  checkInsCount: number;
  expectedArrivalsCount: number;
  checkOutsCount: number;
  expectedDeparturesCount: number;
  activityLevel: HotelActivityLevel;
  lastActivityAt: string | null;
  kbttAlertCount: number;
  otaErrorCount: number;
}

export interface AdminHotelReportsOverviewResponse {
  period: {
    range: string;
    from: string;
    to: string;
    timezone: string;
    generatedAt: string;
  };
  summary: {
    totalHotels: number;
    activeHotels: number;
    busyHotels: number;
    quietOrInactiveHotels: number;
    totalRooms: number;
    occupiedRooms: number;
    availableCleanRooms: number;
    averageOccupancyRate: number;
    totalCheckIns: number;
    expectedArrivals: number;
    totalCheckOuts: number;
    expectedDepartures: number;
    hotelsWithSystemAlerts: number;
  };
  items: AdminHotelReportOverviewItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface AdminHotelReportDetailResponse {
  hotel: {
    id: string;
    code: string;
    name: string;
    status: string;
    province: string | null;
    area: string | null;
    timezone: string;
  };
  period: {
    range: string;
    from: string;
    to: string;
    timezone: string;
    generatedAt: string;
  };
  todaySnapshot: {
    date: string;
    totalRooms: number;
    occupiedRooms: number;
    availableCleanRooms: number;
    reservedRooms: number;
    processingRooms: number;
    maintenanceRooms: number;
    occupancyRate: number;
    checkInsToday: number;
    expectedArrivalsToday: number;
    checkOutsToday: number;
    expectedDeparturesToday: number;
    cancelledInPeriod: number;
    noShowInPeriod: number;
    openGuestRequestsCount: number;
    activityLevel: HotelActivityLevel;
  };
  roomTypeBreakdown: Array<{
    roomTypeKey: string;
    roomTypeName: string;
    totalRooms: number;
    occupiedRooms: number;
    availableCleanRooms: number;
    maintenanceOrBlockedRooms: number;
    occupancyRate: number;
  }>;
  dailyTrend: Array<{
    date: string;
    occupiedRooms: number;
    occupancyRate: number;
    checkIns: number;
    checkOuts: number;
  }>;
  bookingSourceBreakdown: Array<{
    source: string;
    label: string;
    count: number;
    sharePercent: number;
  }>;
  systemHealth: {
    lastStaffActivityAt: string | null;
    kbtt: {
      connected: boolean;
      status: string;
      autoSubmitEnabled: boolean;
      lastCheckedAt: string | null;
      lastConnectedAt: string | null;
      lastErrorCode: string | null;
      lastErrorMessage: string | null;
      pendingCount: number;
      failedOrReviewCount: number;
      successCount: number;
    };
    ota: {
      totalConnections: number;
      activeConnections: number;
      errorConnections: number;
      lastSyncAt: string | null;
      channels: Array<{
        id: string;
        channelCode: string;
        title: string;
        status: string;
        lastSyncAt: string | null;
        lastSyncStatus: string | null;
        syncErrorMessage: string | null;
      }>;
    };
    guestOs: {
      openRequestsCount: number;
      pendingRequestsCount: number;
      acknowledgedRequestsCount: number;
    };
    enabledFeatures: string[];
  };
}

function toVnYmd(date: Date): string {
  const vnTime = new Date(date.getTime() + VN_OFFSET_MS);
  const year = vnTime.getUTCFullYear();
  const month = String(vnTime.getUTCMonth() + 1).padStart(2, "0");
  const day = String(vnTime.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseVnDayStartUtc(ymd: string): Date {
  const [yearStr, monthStr, dayStr] = ymd.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0) - VN_OFFSET_MS);
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const startUtc = parseVnDayStartUtc(ymd);
  return toVnYmd(new Date(startUtc.getTime() + deltaDays * DAY_MS));
}

function enumerateDays(fromYmd: string, toYmd: string): string[] {
  const days: string[] = [];
  let cursor = fromYmd;
  let guard = 0;
  while (cursor <= toYmd && guard < MAX_TREND_DAYS) {
    days.push(cursor);
    cursor = addDaysYmd(cursor, 1);
    guard += 1;
  }
  return days;
}

function roundPercent(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function classifyActivityLevel(params: {
  occupancyRate: number;
  occupiedRooms: number;
  checkInsCount: number;
  checkOutsCount: number;
  expectedArrivalsCount: number;
}): HotelActivityLevel {
  if (
    params.occupiedRooms === 0 &&
    params.checkInsCount === 0 &&
    params.checkOutsCount === 0 &&
    params.expectedArrivalsCount === 0
  ) {
    return "inactive";
  }
  if (params.occupancyRate >= 70) {
    return "busy";
  }
  if (params.occupancyRate >= 30) {
    return "normal";
  }
  return "quiet";
}

function formatSourceLabel(source: string): string {
  switch (source) {
    case BookingSourceCategory.DIRECT:
      return "Khách lẻ / Trực tiếp";
    case BookingSourceCategory.OTA:
      return "Kênh OTA";
    case BookingSourceCategory.TRAVEL_AGENCY:
      return "Đại lý du lịch (TA)";
    case BookingSourceCategory.CORPORATE:
      return "Khách doanh nghiệp";
    default:
      return "Nguồn khác";
  }
}

@Injectable()
export class AdminHotelReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private resolveOverviewPeriod(query: AdminHotelReportsOverviewQuery): {
    fromYmd: string;
    toYmd: string;
    startUtc: Date;
    endExclusiveUtc: Date;
  } {
    const todayYmd = toVnYmd(new Date());
    let fromYmd = todayYmd;
    let toYmd = todayYmd;

    if (query.from && query.to) {
      fromYmd = query.from;
      toYmd = query.to;
    } else if (query.from) {
      fromYmd = query.from;
      toYmd = query.from;
    } else if (query.to) {
      fromYmd = query.to;
      toYmd = query.to;
    } else {
      switch (query.range) {
        case "yesterday": {
          const y = addDaysYmd(todayYmd, -1);
          fromYmd = y;
          toYmd = y;
          break;
        }
        case "7d": {
          fromYmd = addDaysYmd(todayYmd, -6);
          toYmd = todayYmd;
          break;
        }
        case "30d": {
          fromYmd = addDaysYmd(todayYmd, -29);
          toYmd = todayYmd;
          break;
        }
        case "this_month": {
          fromYmd = `${todayYmd.slice(0, 7)}-01`;
          toYmd = todayYmd;
          break;
        }
        case "today":
        default: {
          fromYmd = todayYmd;
          toYmd = todayYmd;
          break;
        }
      }
    }

    const startUtc = parseVnDayStartUtc(fromYmd);
    const endExclusiveUtc = new Date(parseVnDayStartUtc(toYmd).getTime() + DAY_MS);

    return { fromYmd, toYmd, startUtc, endExclusiveUtc };
  }

  private resolveDetailPeriod(query: AdminHotelReportDetailQuery): {
    fromYmd: string;
    toYmd: string;
    startUtc: Date;
    endExclusiveUtc: Date;
  } {
    const todayYmd = toVnYmd(new Date());
    let fromYmd: string;
    let toYmd: string;

    if (query.from && query.to) {
      fromYmd = query.from;
      toYmd = query.to;
    } else {
      const daysBack = query.range === "7d" ? 6 : query.range === "30d" ? 29 : 13;
      fromYmd = addDaysYmd(todayYmd, -daysBack);
      toYmd = todayYmd;
    }

    // Clamp max range to 90 days for safe query performance
    const minAllowedFrom = addDaysYmd(toYmd, -(MAX_TREND_DAYS - 1));
    if (fromYmd < minAllowedFrom) {
      fromYmd = minAllowedFrom;
    }

    const startUtc = parseVnDayStartUtc(fromYmd);
    const endExclusiveUtc = new Date(parseVnDayStartUtc(toYmd).getTime() + DAY_MS);
    return { fromYmd, toYmd, startUtc, endExclusiveUtc };
  }

  async getOverview(
    query: AdminHotelReportsOverviewQuery,
  ): Promise<AdminHotelReportsOverviewResponse> {
    const now = new Date();
    const { fromYmd, toYmd, startUtc, endExclusiveUtc } = this.resolveOverviewPeriod(query);
    const searchTerm = query.search?.trim();

    const hotels = await this.prisma.hotel.findMany({
      where: searchTerm
        ? {
            OR: [
              { name: { contains: searchTerm, mode: "insensitive" } },
              { code: { contains: searchTerm, mode: "insensitive" } },
              { province: { contains: searchTerm, mode: "insensitive" } },
              { area: { contains: searchTerm, mode: "insensitive" } },
            ],
          }
        : undefined,
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        province: true,
        area: true,
        tenant: {
          select: {
            name: true,
            tenantUsers: {
              orderBy: { createdAt: "asc" },
              take: 1,
              select: {
                user: {
                  select: {
                    fullName: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    });

    if (hotels.length === 0) {
      return {
        period: {
          range: query.range,
          from: fromYmd,
          to: toYmd,
          timezone: DEFAULT_TIMEZONE,
          generatedAt: now.toISOString(),
        },
        summary: {
          totalHotels: 0,
          activeHotels: 0,
          busyHotels: 0,
          quietOrInactiveHotels: 0,
          totalRooms: 0,
          occupiedRooms: 0,
          availableCleanRooms: 0,
          averageOccupancyRate: 0,
          totalCheckIns: 0,
          expectedArrivals: 0,
          totalCheckOuts: 0,
          expectedDepartures: 0,
          hotelsWithSystemAlerts: 0,
        },
        items: [],
        pagination: {
          page: query.page,
          limit: query.limit,
          total: 0,
          totalPages: 0,
        },
      };
    }

    const hotelIds = hotels.map((h) => h.id);

    const [
      roomStatusGroups,
      activeStayGroups,
      checkInGroups,
      checkOutGroups,
      expectedArrivalGroups,
      expectedDepartureGroups,
      lastStayActivityGroups,
      kbttAlertGroups,
      otaErrorGroups,
    ] = await Promise.all([
      this.prisma.room.groupBy({
        by: ["hotelId", "status"],
        where: { hotelId: { in: hotelIds } },
        _count: { _all: true },
      }),
      this.prisma.guestStay.groupBy({
        by: ["hotelId"],
        where: {
          hotelId: { in: hotelIds },
          status: { in: ACTIVE_STAY_STATUSES },
        },
        _count: { _all: true },
      }),
      this.prisma.guestStay.groupBy({
        by: ["hotelId"],
        where: {
          hotelId: { in: hotelIds },
          status: { not: GuestStayStatus.CANCELLED },
          checkedInAt: { gte: startUtc, lt: endExclusiveUtc },
        },
        _count: { _all: true },
      }),
      this.prisma.guestStay.groupBy({
        by: ["hotelId"],
        where: {
          hotelId: { in: hotelIds },
          status: GuestStayStatus.CHECKED_OUT,
          checkedOutAt: { gte: startUtc, lt: endExclusiveUtc },
        },
        _count: { _all: true },
      }),
      this.prisma.reservation.groupBy({
        by: ["hotelId"],
        where: {
          hotelId: { in: hotelIds },
          status: {
            in: [ReservationStatus.CONFIRMED, ReservationStatus.ARRIVAL_READY],
          },
          plannedCheckInAt: { gte: startUtc, lt: endExclusiveUtc },
        },
        _count: { _all: true },
      }),
      this.prisma.guestStay.groupBy({
        by: ["hotelId"],
        where: {
          hotelId: { in: hotelIds },
          status: { in: ACTIVE_STAY_STATUSES },
          plannedCheckOutAt: { gte: startUtc, lt: endExclusiveUtc },
        },
        _count: { _all: true },
      }),
      this.prisma.guestStay.groupBy({
        by: ["hotelId"],
        where: { hotelId: { in: hotelIds } },
        _max: { updatedAt: true },
      }),
      this.prisma.bcaSubmissionQueue.groupBy({
        by: ["hotelId"],
        where: {
          hotelId: { in: hotelIds },
          submissionStatus: { in: KBTT_ALERT_STATUSES },
        },
        _count: { _all: true },
      }),
      this.prisma.channelConnection.groupBy({
        by: ["hotelId"],
        where: {
          hotelId: { in: hotelIds },
          status: ChannelConnectionStatus.ERROR,
        },
        _count: { _all: true },
      }),
    ]);

    const roomStatsByHotel = new Map<
      string,
      {
        total: number;
        occupiedStatus: number;
        available: number;
        processing: number;
        maintenance: number;
      }
    >();

    for (const row of roomStatusGroups) {
      const current = roomStatsByHotel.get(row.hotelId) ?? {
        total: 0,
        occupiedStatus: 0,
        available: 0,
        processing: 0,
        maintenance: 0,
      };
      const count = row._count._all;
      current.total += count;
      if (row.status === RoomStatus.OCCUPIED) {
        current.occupiedStatus += count;
      } else if (row.status === RoomStatus.AVAILABLE) {
        current.available += count;
      } else if (row.status === RoomStatus.PROCESSING) {
        current.processing += count;
      } else if (
        row.status === RoomStatus.MAINTENANCE ||
        row.status === RoomStatus.OUT_OF_SERVICE ||
        row.status === RoomStatus.BLOCKED
      ) {
        current.maintenance += count;
      }
      roomStatsByHotel.set(row.hotelId, current);
    }

    const activeStayMap = new Map(activeStayGroups.map((r) => [r.hotelId, r._count._all]));
    const checkInMap = new Map(checkInGroups.map((r) => [r.hotelId, r._count._all]));
    const checkOutMap = new Map(checkOutGroups.map((r) => [r.hotelId, r._count._all]));
    const expectedArrivalMap = new Map(
      expectedArrivalGroups.map((r) => [r.hotelId, r._count._all]),
    );
    const expectedDepartureMap = new Map(
      expectedDepartureGroups.map((r) => [r.hotelId, r._count._all]),
    );
    const lastActivityMap = new Map(
      lastStayActivityGroups.map((r) => [
        r.hotelId,
        r._max.updatedAt ? r._max.updatedAt.toISOString() : null,
      ]),
    );
    const kbttAlertMap = new Map(kbttAlertGroups.map((r) => [r.hotelId, r._count._all]));
    const otaErrorMap = new Map(otaErrorGroups.map((r) => [r.hotelId, r._count._all]));

    const allItems: AdminHotelReportOverviewItem[] = hotels.map((hotel) => {
      const roomStat = roomStatsByHotel.get(hotel.id) ?? {
        total: 0,
        occupiedStatus: 0,
        available: 0,
        processing: 0,
        maintenance: 0,
      };
      const activeStays = activeStayMap.get(hotel.id) ?? 0;
      const occupiedRooms = Math.min(
        roomStat.total,
        Math.max(roomStat.occupiedStatus, activeStays),
      );
      const occupancyRate = roundPercent(occupiedRooms, roomStat.total);
      const checkInsCount = checkInMap.get(hotel.id) ?? 0;
      const checkOutsCount = checkOutMap.get(hotel.id) ?? 0;
      const expectedArrivalsCount = expectedArrivalMap.get(hotel.id) ?? 0;
      const expectedDeparturesCount = expectedDepartureMap.get(hotel.id) ?? 0;
      const activityLevel = classifyActivityLevel({
        occupancyRate,
        occupiedRooms,
        checkInsCount,
        checkOutsCount,
        expectedArrivalsCount,
      });

      const ownerName =
        hotel.tenant?.tenantUsers?.[0]?.user?.fullName?.trim() ||
        hotel.tenant?.name?.trim() ||
        null;

      return {
        hotelId: hotel.id,
        code: hotel.code,
        name: hotel.name,
        ownerName,
        status: hotel.status,
        province: hotel.province,
        area: hotel.area,
        totalRooms: roomStat.total,
        occupiedRooms,
        availableCleanRooms: roomStat.available,
        processingRooms: roomStat.processing,
        maintenanceRooms: roomStat.maintenance,
        occupancyRate,
        checkInsCount,
        expectedArrivalsCount,
        checkOutsCount,
        expectedDeparturesCount,
        activityLevel,
        lastActivityAt: lastActivityMap.get(hotel.id) ?? null,
        kbttAlertCount: kbttAlertMap.get(hotel.id) ?? 0,
        otaErrorCount: otaErrorMap.get(hotel.id) ?? 0,
      };
    });

    // Platform-wide summary across all search-matched hotels
    const totalRooms = allItems.reduce((sum, item) => sum + item.totalRooms, 0);
    const occupiedRooms = allItems.reduce((sum, item) => sum + item.occupiedRooms, 0);
    const availableCleanRooms = allItems.reduce((sum, item) => sum + item.availableCleanRooms, 0);
    const totalCheckIns = allItems.reduce((sum, item) => sum + item.checkInsCount, 0);
    const expectedArrivals = allItems.reduce((sum, item) => sum + item.expectedArrivalsCount, 0);
    const totalCheckOuts = allItems.reduce((sum, item) => sum + item.checkOutsCount, 0);
    const expectedDepartures = allItems.reduce(
      (sum, item) => sum + item.expectedDeparturesCount,
      0,
    );
    const activeHotels = allItems.filter((item) => item.activityLevel !== "inactive").length;
    const busyHotels = allItems.filter((item) => item.activityLevel === "busy").length;
    const quietOrInactiveHotels = allItems.filter(
      (item) => item.activityLevel === "quiet" || item.activityLevel === "inactive",
    ).length;
    const hotelsWithSystemAlerts = allItems.filter(
      (item) => item.kbttAlertCount > 0 || item.otaErrorCount > 0,
    ).length;

    // Filter by activityLevel
    const filtered =
      query.activityLevel === "all"
        ? allItems
        : allItems.filter((item) => item.activityLevel === query.activityLevel);

    // Sort
    const dir = query.sortDir === "asc" ? 1 : -1;
    filtered.sort((a, b) => {
      switch (query.sortBy) {
        case "checkIns":
          return (a.checkInsCount - b.checkInsCount) * dir || a.name.localeCompare(b.name);
        case "checkOuts":
          return (a.checkOutsCount - b.checkOutsCount) * dir || a.name.localeCompare(b.name);
        case "name":
          return a.name.localeCompare(b.name) * dir;
        case "lastActivity": {
          const aTime = a.lastActivityAt ? Date.parse(a.lastActivityAt) : 0;
          const bTime = b.lastActivityAt ? Date.parse(b.lastActivityAt) : 0;
          return (aTime - bTime) * dir || a.name.localeCompare(b.name);
        }
        case "occupancy":
        default:
          return (
            (a.occupancyRate - b.occupancyRate) * dir ||
            (a.checkInsCount - b.checkInsCount) * dir ||
            a.name.localeCompare(b.name)
          );
      }
    });

    const total = filtered.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);
    const offset = (query.page - 1) * query.limit;
    const paginatedItems = filtered.slice(offset, offset + query.limit);

    return {
      period: {
        range: query.range,
        from: fromYmd,
        to: toYmd,
        timezone: DEFAULT_TIMEZONE,
        generatedAt: now.toISOString(),
      },
      summary: {
        totalHotels: allItems.length,
        activeHotels,
        busyHotels,
        quietOrInactiveHotels,
        totalRooms,
        occupiedRooms,
        availableCleanRooms,
        averageOccupancyRate: roundPercent(occupiedRooms, totalRooms),
        totalCheckIns,
        expectedArrivals,
        totalCheckOuts,
        expectedDepartures,
        hotelsWithSystemAlerts,
      },
      items: paginatedItems,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  async getHotelDetail(
    hotelId: string,
    query: AdminHotelReportDetailQuery,
  ): Promise<AdminHotelReportDetailResponse> {
    const hotel = await this.prisma.hotel.findUnique({
      where: { id: hotelId },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        province: true,
        area: true,
        timezone: true,
      },
    });

    if (!hotel) {
      throw new NotFoundException("Không tìm thấy khách sạn yêu cầu.");
    }

    const now = new Date();
    const todayYmd = toVnYmd(now);
    const todayStartUtc = parseVnDayStartUtc(todayYmd);
    const todayEndExclusiveUtc = new Date(todayStartUtc.getTime() + DAY_MS);
    const { fromYmd, toYmd, startUtc, endExclusiveUtc } = this.resolveDetailPeriod(query);

    const [
      rooms,
      activeStays,
      staysInWindow,
      reservationsInWindow,
      kbttConnection,
      bcaQueueGroups,
      channelConnections,
      openRequestGroups,
      entitlements,
      lastStayAgg,
    ] = await Promise.all([
      this.prisma.room.findMany({
        where: { hotelId },
        select: {
          id: true,
          status: true,
          roomTypeId: true,
          type: true,
          roomType: { select: { id: true, name: true } },
        },
      }),
      this.prisma.guestStay.findMany({
        where: {
          hotelId,
          status: { in: ACTIVE_STAY_STATUSES },
        },
        select: {
          roomId: true,
          checkedInAt: true,
          plannedCheckOutAt: true,
        },
      }),
      this.prisma.guestStay.findMany({
        where: {
          hotelId,
          status: { not: GuestStayStatus.CANCELLED },
          OR: [
            { checkedInAt: { gte: startUtc, lt: endExclusiveUtc } },
            { checkedOutAt: { gte: startUtc, lt: endExclusiveUtc } },
            {
              checkedInAt: { lt: endExclusiveUtc },
              OR: [{ checkedOutAt: null }, { checkedOutAt: { gte: startUtc } }],
            },
          ],
        },
        select: {
          status: true,
          checkedInAt: true,
          checkedOutAt: true,
          plannedCheckInAt: true,
          plannedCheckOutAt: true,
        },
      }),
      this.prisma.reservation.findMany({
        where: {
          hotelId,
          plannedCheckInAt: { gte: startUtc, lt: endExclusiveUtc },
        },
        select: {
          status: true,
          plannedCheckInAt: true,
          sourceCategory: true,
        },
      }),
      this.prisma.kbttHotelConnection.findUnique({
        where: { hotelId },
        select: {
          status: true,
          autoSubmitEnabled: true,
          lastCheckedAt: true,
          lastConnectedAt: true,
          lastErrorCode: true,
          lastErrorMessage: true,
        },
      }),
      this.prisma.bcaSubmissionQueue.groupBy({
        by: ["submissionStatus"],
        where: { hotelId },
        _count: { _all: true },
      }),
      this.prisma.channelConnection.findMany({
        where: { hotelId },
        select: {
          id: true,
          channelCode: true,
          title: true,
          status: true,
          lastSyncAt: true,
          lastSyncStatus: true,
          syncErrorMessage: true,
        },
        orderBy: { title: "asc" },
      }),
      this.prisma.guestRequest.groupBy({
        by: ["status"],
        where: {
          hotelId,
          status: {
            in: [GuestRequestStatus.PENDING, GuestRequestStatus.ACKNOWLEDGED],
          },
        },
        _count: { _all: true },
      }),
      this.prisma.hotelFeatureEntitlement.findMany({
        where: {
          hotelId,
          status: HotelFeatureStatus.ENABLED,
        },
        select: { featureKey: true },
      }),
      this.prisma.guestStay.aggregate({
        where: { hotelId },
        _max: { updatedAt: true },
      }),
    ]);

    const activeStayRoomIds = new Set(activeStays.map((s) => s.roomId));

    // Room status & room type breakdown (Zero-PII, aggregated by room type only)
    let availableCleanRooms = 0;
    let reservedRooms = 0;
    let processingRooms = 0;
    let maintenanceRooms = 0;
    let occupiedRooms = 0;

    const roomTypeMap = new Map<
      string,
      {
        roomTypeKey: string;
        roomTypeName: string;
        totalRooms: number;
        occupiedRooms: number;
        availableCleanRooms: number;
        maintenanceOrBlockedRooms: number;
      }
    >();

    for (const room of rooms) {
      const isOccupied = room.status === RoomStatus.OCCUPIED || activeStayRoomIds.has(room.id);
      const isMaintenance =
        room.status === RoomStatus.MAINTENANCE ||
        room.status === RoomStatus.OUT_OF_SERVICE ||
        room.status === RoomStatus.BLOCKED;

      if (isOccupied) {
        occupiedRooms += 1;
      } else if (room.status === RoomStatus.AVAILABLE) {
        availableCleanRooms += 1;
      } else if (room.status === RoomStatus.RESERVED) {
        reservedRooms += 1;
      } else if (room.status === RoomStatus.PROCESSING) {
        processingRooms += 1;
      } else if (isMaintenance) {
        maintenanceRooms += 1;
      }

      const rtKey = room.roomType?.id ?? room.type?.trim() ?? "UNASSIGNED";
      const rtName = room.roomType?.name ?? (room.type?.trim() || "Chưa phân hạng");

      const currentRt = roomTypeMap.get(rtKey) ?? {
        roomTypeKey: rtKey,
        roomTypeName: rtName,
        totalRooms: 0,
        occupiedRooms: 0,
        availableCleanRooms: 0,
        maintenanceOrBlockedRooms: 0,
      };
      currentRt.totalRooms += 1;
      if (isOccupied) currentRt.occupiedRooms += 1;
      else if (room.status === RoomStatus.AVAILABLE) currentRt.availableCleanRooms += 1;
      else if (isMaintenance) currentRt.maintenanceOrBlockedRooms += 1;

      roomTypeMap.set(rtKey, currentRt);
    }

    const totalRooms = rooms.length;
    const occupancyRate = roundPercent(occupiedRooms, totalRooms);

    const roomTypeBreakdown = Array.from(roomTypeMap.values())
      .map((rt) => ({
        ...rt,
        occupancyRate: roundPercent(rt.occupiedRooms, rt.totalRooms),
      }))
      .sort(
        (a, b) => b.occupancyRate - a.occupancyRate || a.roomTypeName.localeCompare(b.roomTypeName),
      );

    // Today's live operational counters
    let checkInsToday = 0;
    let checkOutsToday = 0;
    for (const stay of staysInWindow) {
      if (
        stay.checkedInAt &&
        stay.checkedInAt >= todayStartUtc &&
        stay.checkedInAt < todayEndExclusiveUtc
      ) {
        checkInsToday += 1;
      }
      if (
        stay.status === GuestStayStatus.CHECKED_OUT &&
        stay.checkedOutAt &&
        stay.checkedOutAt >= todayStartUtc &&
        stay.checkedOutAt < todayEndExclusiveUtc
      ) {
        checkOutsToday += 1;
      }
    }

    const expectedDeparturesToday = activeStays.filter(
      (s) => s.plannedCheckOutAt >= todayStartUtc && s.plannedCheckOutAt < todayEndExclusiveUtc,
    ).length;

    let expectedArrivalsToday = 0;
    let cancelledInPeriod = 0;
    let noShowInPeriod = 0;
    const sourceCountMap = new Map<string, number>();

    for (const res of reservationsInWindow) {
      if (
        (res.status === ReservationStatus.CONFIRMED ||
          res.status === ReservationStatus.ARRIVAL_READY) &&
        res.plannedCheckInAt >= todayStartUtc &&
        res.plannedCheckInAt < todayEndExclusiveUtc
      ) {
        expectedArrivalsToday += 1;
      }
      if (res.status === ReservationStatus.CANCELLED) {
        cancelledInPeriod += 1;
      } else if (res.status === ReservationStatus.NO_SHOW) {
        noShowInPeriod += 1;
      } else {
        const src = res.sourceCategory ?? BookingSourceCategory.DIRECT;
        sourceCountMap.set(src, (sourceCountMap.get(src) ?? 0) + 1);
      }
    }

    const totalSourceCount = Array.from(sourceCountMap.values()).reduce((sum, c) => sum + c, 0);
    const bookingSourceBreakdown = Array.from(sourceCountMap.entries())
      .map(([source, count]) => ({
        source,
        label: formatSourceLabel(source),
        count,
        sharePercent: roundPercent(count, totalSourceCount),
      }))
      .sort((a, b) => b.count - a.count);

    // Daily trend series
    const days = enumerateDays(fromYmd, toYmd);
    const dailyTrend = days.map((ymd) => {
      const dayStart = parseVnDayStartUtc(ymd);
      const dayEnd = new Date(dayStart.getTime() + DAY_MS);
      let dayCheckIns = 0;
      let dayCheckOuts = 0;
      let dayOccupied = 0;

      for (const stay of staysInWindow) {
        if (stay.checkedInAt && stay.checkedInAt >= dayStart && stay.checkedInAt < dayEnd) {
          dayCheckIns += 1;
        }
        if (
          stay.status === GuestStayStatus.CHECKED_OUT &&
          stay.checkedOutAt &&
          stay.checkedOutAt >= dayStart &&
          stay.checkedOutAt < dayEnd
        ) {
          dayCheckOuts += 1;
        }
        const effectiveStart = stay.checkedInAt ?? stay.plannedCheckInAt;
        const effectiveEnd = stay.checkedOutAt ?? stay.plannedCheckOutAt;
        if (
          effectiveStart < dayEnd &&
          effectiveEnd > dayStart &&
          stay.status !== GuestStayStatus.RESERVED
        ) {
          dayOccupied += 1;
        }
      }

      const cappedOccupied = Math.min(totalRooms, dayOccupied);
      return {
        date: ymd,
        occupiedRooms: cappedOccupied,
        occupancyRate: roundPercent(cappedOccupied, totalRooms),
        checkIns: dayCheckIns,
        checkOuts: dayCheckOuts,
      };
    });

    // System health: KBTT, OTA, GuestOS
    let kbttPendingCount = 0;
    let kbttFailedOrReviewCount = 0;
    let kbttSuccessCount = 0;
    for (const row of bcaQueueGroups) {
      if (KBTT_PENDING_STATUSES.includes(row.submissionStatus)) {
        kbttPendingCount += row._count._all;
      }
      if (KBTT_ALERT_STATUSES.includes(row.submissionStatus)) {
        kbttFailedOrReviewCount += row._count._all;
      }
      if (row.submissionStatus === BcaSubmissionQueueStatus.SUCCESS) {
        kbttSuccessCount += row._count._all;
      }
    }

    const activeOtaCount = channelConnections.filter(
      (c) => c.status === ChannelConnectionStatus.ACTIVE,
    ).length;
    const errorOtaCount = channelConnections.filter(
      (c) => c.status === ChannelConnectionStatus.ERROR,
    ).length;
    const latestOtaSync = channelConnections.reduce<Date | null>((latest, c) => {
      if (!c.lastSyncAt) return latest;
      if (!latest || c.lastSyncAt > latest) return c.lastSyncAt;
      return latest;
    }, null);

    let pendingRequestsCount = 0;
    let acknowledgedRequestsCount = 0;
    for (const row of openRequestGroups) {
      if (row.status === GuestRequestStatus.PENDING) {
        pendingRequestsCount = row._count._all;
      } else if (row.status === GuestRequestStatus.ACKNOWLEDGED) {
        acknowledgedRequestsCount = row._count._all;
      }
    }
    const openGuestRequestsCount = pendingRequestsCount + acknowledgedRequestsCount;

    const activityLevel = classifyActivityLevel({
      occupancyRate,
      occupiedRooms,
      checkInsCount: checkInsToday,
      checkOutsCount: checkOutsToday,
      expectedArrivalsCount: expectedArrivalsToday,
    });

    return {
      hotel: {
        id: hotel.id,
        code: hotel.code,
        name: hotel.name,
        status: hotel.status,
        province: hotel.province,
        area: hotel.area,
        timezone: hotel.timezone || DEFAULT_TIMEZONE,
      },
      period: {
        range: query.range,
        from: fromYmd,
        to: toYmd,
        timezone: DEFAULT_TIMEZONE,
        generatedAt: now.toISOString(),
      },
      todaySnapshot: {
        date: todayYmd,
        totalRooms,
        occupiedRooms,
        availableCleanRooms,
        reservedRooms,
        processingRooms,
        maintenanceRooms,
        occupancyRate,
        checkInsToday,
        expectedArrivalsToday,
        checkOutsToday,
        expectedDeparturesToday,
        cancelledInPeriod,
        noShowInPeriod,
        openGuestRequestsCount,
        activityLevel,
      },
      roomTypeBreakdown,
      dailyTrend,
      bookingSourceBreakdown,
      systemHealth: {
        lastStaffActivityAt: lastStayAgg._max.updatedAt
          ? lastStayAgg._max.updatedAt.toISOString()
          : null,
        kbtt: {
          connected: Boolean(kbttConnection && kbttConnection.status === "CONNECTED"),
          status: kbttConnection?.status ?? "NOT_CONFIGURED",
          autoSubmitEnabled: kbttConnection?.autoSubmitEnabled ?? false,
          lastCheckedAt: kbttConnection?.lastCheckedAt
            ? kbttConnection.lastCheckedAt.toISOString()
            : null,
          lastConnectedAt: kbttConnection?.lastConnectedAt
            ? kbttConnection.lastConnectedAt.toISOString()
            : null,
          lastErrorCode: kbttConnection?.lastErrorCode ?? null,
          lastErrorMessage: kbttConnection?.lastErrorMessage ?? null,
          pendingCount: kbttPendingCount,
          failedOrReviewCount: kbttFailedOrReviewCount,
          successCount: kbttSuccessCount,
        },
        ota: {
          totalConnections: channelConnections.length,
          activeConnections: activeOtaCount,
          errorConnections: errorOtaCount,
          lastSyncAt: latestOtaSync ? latestOtaSync.toISOString() : null,
          channels: channelConnections.map((c) => ({
            id: c.id,
            channelCode: c.channelCode,
            title: c.title,
            status: c.status,
            lastSyncAt: c.lastSyncAt ? c.lastSyncAt.toISOString() : null,
            lastSyncStatus: c.lastSyncStatus,
            syncErrorMessage: c.syncErrorMessage,
          })),
        },
        guestOs: {
          openRequestsCount: openGuestRequestsCount,
          pendingRequestsCount,
          acknowledgedRequestsCount,
        },
        enabledFeatures: entitlements.map((e) => e.featureKey),
      },
    };
  }
}
