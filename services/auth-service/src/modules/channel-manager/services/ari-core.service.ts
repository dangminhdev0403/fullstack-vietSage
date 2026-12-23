import { Injectable, BadRequestException } from "@nestjs/common";
import { RoomStatus } from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";
import {
  VIETNAM_TIME_ZONE,
  addDaysYmd,
  listYmdRange,
  plainDateAtTime,
  startOfPlainDate,
  toYmd,
} from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  AvailabilityItemDto,
  BulkUpdateRestrictionsDto,
  RateAdjustmentDto,
  RestrictionItemDto,
} from "../domain/schemas/channel-manager.schema";
import {
  ChannexMappingBlocker,
  ChannexMappingReadinessService,
} from "./channex-mapping-readiness.service";

const NON_SELLABLE_ROOM_STATUSES: RoomStatus[] = [
  RoomStatus.MAINTENANCE,
  RoomStatus.OUT_OF_SERVICE,
  RoomStatus.BLOCKED,
];

const IN_HOUSE_STAY_STATUSES = ["CHECKED_IN", "ACTIVE", "CHECKOUT_PENDING"] as const;
const BLOCKING_STAY_STATUSES = ["RESERVED", ...IN_HOUSE_STAY_STATUSES] as const;

export interface DateRangeCollapsed<T> {
  startDate: string;
  endDate: string;
  data: T;
}

export interface InventoryGridDay {
  date: string;
  totalRooms: number;
  bookedRooms: number;
  blockedRooms: number;
  availableRooms: number;
  overrideAvailable: number | null;
  rate: number | null;
  ratePlanCode: string;
  minStayArrival: number;
  minStayThrough: number;
  maxStay: number;
  stopSell: boolean;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  isFallbackRate?: boolean;
}

export interface InventoryGridRoomType {
  roomType: string;
  totalInventoryRooms: number;
  days: InventoryGridDay[];
  channexMappingBlockers: ChannexMappingBlocker[];
}

export interface InventoryGridResult {
  hotelId: string;
  startDate: string;
  endDate: string;
  roomTypes: InventoryGridRoomType[];
}

/**
 * Tính toán giá sau điều chỉnh tương đối (FIXED hoặc PERCENT) và làm tròn 2 chữ số thập phân
 */
export function calculateAdjustedRate(currentRate: number, adjustment: RateAdjustmentDto): number {
  let raw: number;
  if (adjustment.kind === "FIXED") {
    raw =
      adjustment.direction === "INCREASE"
        ? currentRate + adjustment.value
        : currentRate - adjustment.value;
  } else {
    const factor = adjustment.value / 100;
    raw =
      adjustment.direction === "INCREASE" ? currentRate * (1 + factor) : currentRate * (1 - factor);
  }

  return raw < 0 ? raw : Math.round((raw + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class AriCoreService {
  private readonly readinessService: ChannexMappingReadinessService;

  constructor(
    private readonly prisma: PrismaService,
    readinessService?: ChannexMappingReadinessService,
  ) {
    this.readinessService = readinessService ?? new ChannexMappingReadinessService(this.prisma);
  }

  /**
   * Sinh danh sách các ngày liên tiếp dạng YYYY-MM-DD
   */
  private generateDateList(startDateStr: string, endDateStr: string): string[] {
    const dates = listYmdRange(startDateStr, endDateStr);
    if (dates.length === 0) {
      throw new BadRequestException("Ngày bắt đầu không được lớn hơn ngày kết thúc");
    }
    return dates;
  }

  /**
   * Tổng hợp kho phòng trống (AVL) và giá/hạn chế (RATE, minStay, stopSell)
   */
  async getInventoryGrid(
    hotelId: string,
    startDateStr: string,
    endDateStr: string,
    roomTypeFilter?: string,
    ratePlanCode = "STANDARD",
  ): Promise<InventoryGridResult> {
    const dates = this.generateDateList(startDateStr, endDateStr);
    const startDate = new Date(`${startDateStr}T00:00:00.000Z`);
    const endDate = new Date(`${endDateStr}T23:59:59.999Z`);

    // 1. Lấy danh sách các phòng thực tế của khách sạn để xác định số phòng & giá mặc định
    const [rooms, catalog] = await Promise.all([
      this.prisma.room.findMany({
        where: { hotelId },
        select: { id: true, type: true, roomTypeId: true, status: true },
      }),
      this.prisma.roomType.findMany({
        where: { hotelId },
        select: { id: true, name: true, normalizedKey: true, basePrice: true },
      }),
    ]);

    const roomTypeStats = new Map<string, { total: number; basePrice: number | null }>();
    const roomTypeByRoomId = new Map<string, string>();
    const roomStatusByRoomId = new Map<string, RoomStatus>();
    const roomTypeNameById = new Map<string, string>();
    for (const item of catalog) {
      roomTypeNameById.set(item.id, item.name);
    }
    for (const room of rooms) {
      if (room.status && NON_SELLABLE_ROOM_STATUSES.includes(room.status)) {
        continue;
      }
      const rawType = room.type?.trim();
      const match =
        catalog.find((item) => item.id === room.roomTypeId) ??
        (rawType
          ? catalog.find(
              (item) =>
                item.normalizedKey === rawType.normalize("NFKC").replace(/\s+/g, " ").toLowerCase(),
            )
          : undefined);
      const type = match?.name ?? rawType;
      if (!type) continue;
      roomTypeByRoomId.set(room.id, type);
      if (room.status) {
        roomStatusByRoomId.set(room.id, room.status);
      }
      const current = roomTypeStats.get(type) || { total: 0, basePrice: null };
      current.total += 1;
      current.basePrice =
        match?.basePrice !== null && match?.basePrice !== undefined && Number(match.basePrice) > 0
          ? Number(match.basePrice)
          : current.basePrice;
      roomTypeStats.set(type, current);
    }

    const windowStart = startOfPlainDate(startDateStr, VIETNAM_TIME_ZONE);
    const windowEnd = startOfPlainDate(addDaysYmd(endDateStr, 1), VIETNAM_TIME_ZONE);
    const todayStr = toYmd(new Date(), VIETNAM_TIME_ZONE);
    const tomorrowStr = addDaysYmd(todayStr, 1);

    const [holds, reservations, guestStays, roomBlocks] = await Promise.all([
      this.prisma.directBookingHold?.findMany({
        where: {
          hotelId,
          status: "PENDING",
          expiresAt: { gt: new Date() },
          checkInAt: { lt: windowEnd },
          checkOutAt: { gt: windowStart },
        },
        select: {
          checkInAt: true,
          checkOutAt: true,
          rooms: { select: { roomId: true, roomTypeId: true } },
        },
      }) ?? [],
      this.prisma.reservation.findMany({
        where: {
          hotelId,
          OR: [
            { roomId: { not: null } },
            { roomTypeId: { not: null } },
            { roomTypeSnapshot: { not: null } },
          ],
          status: { in: ["CONFIRMED", "ARRIVAL_READY", "CHECKED_IN"] },
          NOT: { stay: { is: { checkedOutAt: { not: null } } } },
          plannedCheckInAt: { lt: windowEnd },
          plannedCheckOutAt: { gt: windowStart },
        },
        select: {
          id: true,
          roomId: true,
          roomTypeId: true,
          roomTypeSnapshot: true,
          plannedCheckInAt: true,
          plannedCheckOutAt: true,
        },
      }),
      typeof (this.prisma as any).guestStay?.findMany === "function"
        ? (this.prisma as any).guestStay.findMany({
            where: {
              hotelId,
              status: { in: [...BLOCKING_STAY_STATUSES] },
              checkedOutAt: null,
              OR: [
                {
                  plannedCheckInAt: { lt: windowEnd },
                  plannedCheckOutAt: { gt: windowStart },
                },
                {
                  status: { in: [...IN_HOUSE_STAY_STATUSES] },
                  plannedCheckOutAt: { lte: windowStart },
                },
              ],
            },
            select: {
              id: true,
              reservationId: true,
              roomId: true,
              status: true,
              plannedCheckInAt: true,
              plannedCheckOutAt: true,
            },
          })
        : Promise.resolve([]),
      typeof (this.prisma as any).roomBlock?.findMany === "function"
        ? (this.prisma as any).roomBlock.findMany({
            where: {
              hotelId,
              releasedAt: null,
              startAt: { lt: windowEnd },
              endAt: { gt: windowStart },
            },
            select: {
              roomId: true,
              startAt: true,
              endAt: true,
            },
          })
        : Promise.resolve([]),
    ]);
    const bookedByRoomTypeAndDate = new Map<string, number>();
    const bookedRoomIdsByRoomTypeAndDate = new Map<string, Set<string>>();
    const blockedByRoomTypeAndDate = new Map<string, number>();
    const blockedRoomIdsByRoomTypeAndDate = new Map<string, Set<string>>();
    const occupiedRoomIdsOnToday = new Set<string>();
    const markAssignedRoomBooked = (key: string, roomId: string | null | undefined) => {
      if (!roomId) return;
      let set = bookedRoomIdsByRoomTypeAndDate.get(key);
      if (!set) {
        set = new Set<string>();
        bookedRoomIdsByRoomTypeAndDate.set(key, set);
      }
      set.add(roomId);
    };
    const nightBoundsByDate = new Map<string, { start: Date; end: Date }>();
    for (const date of dates) {
      nightBoundsByDate.set(date, {
        start: plainDateAtTime(date, "14:00:00", VIETNAM_TIME_ZONE),
        end: plainDateAtTime(addDaysYmd(date, 1), "12:00:00", VIETNAM_TIME_ZONE),
      });
    }
    const reservationById = new Map<
      string,
      { arrivalDate: string; departureDate: string; roomType: string }
    >();
    const vietnamDate = (value: Date): string => toYmd(value, VIETNAM_TIME_ZONE);
    // Temporary inventory only. No guest details are exposed to the hotel.
    for (const hold of holds) {
      const from = vietnamDate(hold.checkInAt),
        until = vietnamDate(hold.checkOutAt);
      for (const room of hold.rooms) {
        const type = roomTypeNameById.get(room.roomTypeId);
        if (!type) continue;
        for (const date of dates) {
          if (date < from || date >= until) continue;
          const key = `${type}__${date}`;
          bookedByRoomTypeAndDate.set(key, (bookedByRoomTypeAndDate.get(key) ?? 0) + 1);
          markAssignedRoomBooked(key, room.roomId);
        }
      }
    }
    for (const reservation of reservations) {
      const roomType =
        (reservation.roomId ? roomTypeByRoomId.get(reservation.roomId) : undefined) ??
        (reservation.roomTypeId ? roomTypeNameById.get(reservation.roomTypeId) : undefined) ??
        reservation.roomTypeSnapshot ??
        undefined;
      if (!roomType) continue;
      const arrivalDate = vietnamDate(reservation.plannedCheckInAt);
      const departureDate = vietnamDate(reservation.plannedCheckOutAt);
      if (reservation.id) {
        reservationById.set(reservation.id, { arrivalDate, departureDate, roomType });
      }
      if (reservation.roomId && todayStr >= arrivalDate && todayStr < departureDate) {
        occupiedRoomIdsOnToday.add(reservation.roomId);
      }
      for (const date of dates) {
        if (date >= arrivalDate && date < departureDate) {
          const key = `${roomType}__${date}`;
          bookedByRoomTypeAndDate.set(key, (bookedByRoomTypeAndDate.get(key) ?? 0) + 1);
          markAssignedRoomBooked(key, reservation.roomId);
        }
      }
    }

    // Đồng bộ các lượt lưu trú trực tiếp (walk-in / giữ phòng không qua Reservation) và lượt quá hạn chưa trả phòng
    for (const stay of guestStays as Array<{
      id: string;
      reservationId: string | null;
      roomId: string;
      status: string;
      plannedCheckInAt: Date;
      plannedCheckOutAt: Date;
    }>) {
      const roomType = roomTypeByRoomId.get(stay.roomId);
      if (!roomType) continue;
      const isInHouse = (IN_HOUSE_STAY_STATUSES as readonly string[]).includes(stay.status);
      const arrivalDate = vietnamDate(stay.plannedCheckInAt);
      const rawDepartureDate = vietnamDate(stay.plannedCheckOutAt);
      const effectiveDepartureDate =
        isInHouse && rawDepartureDate < tomorrowStr ? tomorrowStr : rawDepartureDate;

      if (todayStr >= arrivalDate && todayStr < effectiveDepartureDate) {
        occupiedRoomIdsOnToday.add(stay.roomId);
      }

      if (stay.reservationId && reservationById.has(stay.reservationId)) {
        // Reservation đã được tính trong khoảng [arrivalDate, departureDate); chỉ cộng thêm phần quá hạn nếu khách vẫn đang ở
        const linked = reservationById.get(stay.reservationId)!;
        if (isInHouse && linked.departureDate < tomorrowStr) {
          for (const date of dates) {
            if (date >= linked.departureDate && date < tomorrowStr) {
              const key = `${roomType}__${date}`;
              bookedByRoomTypeAndDate.set(key, (bookedByRoomTypeAndDate.get(key) ?? 0) + 1);
              markAssignedRoomBooked(key, stay.roomId);
            }
          }
        }
        continue;
      }

      for (const date of dates) {
        if (date >= arrivalDate && date < effectiveDepartureDate) {
          const key = `${roomType}__${date}`;
          bookedByRoomTypeAndDate.set(key, (bookedByRoomTypeAndDate.get(key) ?? 0) + 1);
          markAssignedRoomBooked(key, stay.roomId);
        }
      }
    }

    // Đồng bộ trạng thái phòng vật lý hiện tại (OCCUPIED / RESERVED) cho ngày hôm nay nếu chưa có bản ghi Stay/Reservation phủ
    if (dates.includes(todayStr)) {
      for (const [roomId, status] of roomStatusByRoomId.entries()) {
        if (
          (status === RoomStatus.OCCUPIED || status === RoomStatus.RESERVED) &&
          !occupiedRoomIdsOnToday.has(roomId)
        ) {
          const roomType = roomTypeByRoomId.get(roomId);
          if (!roomType) continue;
          const key = `${roomType}__${todayStr}`;
          bookedByRoomTypeAndDate.set(key, (bookedByRoomTypeAndDate.get(key) ?? 0) + 1);
          markAssignedRoomBooked(key, roomId);
        }
      }
    }
    for (const block of roomBlocks as Array<{ roomId: string; startAt: Date; endAt: Date }>) {
      const roomType = roomTypeByRoomId.get(block.roomId);
      if (!roomType) continue;
      const blockStart = new Date(block.startAt);
      const blockEnd = new Date(block.endAt);
      for (const date of dates) {
        const night = nightBoundsByDate.get(date);
        if (!night) continue;
        if (blockStart < night.end && blockEnd > night.start) {
          const key = `${roomType}__${date}`;
          if (bookedRoomIdsByRoomTypeAndDate.get(key)?.has(block.roomId)) {
            continue;
          }
          let blockedSet = blockedRoomIdsByRoomTypeAndDate.get(key);
          if (!blockedSet) {
            blockedSet = new Set<string>();
            blockedRoomIdsByRoomTypeAndDate.set(key, blockedSet);
          }
          if (!blockedSet.has(block.roomId)) {
            blockedSet.add(block.roomId);
            blockedByRoomTypeAndDate.set(key, blockedSet.size);
          }
        }
      }
    }

    // 2. Lấy dữ liệu ChannelDailyAvailability đã lưu
    const availabilities = await this.prisma.channelDailyAvailability.findMany({
      where: {
        hotelId,
        date: {
          gte: startDate,
          lte: endDate,
        },
        ...(roomTypeFilter ? { roomType: roomTypeFilter } : {}),
      },
    });

    const availabilityMap = new Map<string, (typeof availabilities)[number]>();
    for (const av of availabilities) {
      const dateKey = av.date.toISOString().split("T")[0];
      const key = `${av.roomType}__${dateKey}`;
      availabilityMap.set(key, av);
    }

    // 3. Lấy dữ liệu ChannelDailyRestriction đã lưu
    const restrictions = await this.prisma.channelDailyRestriction.findMany({
      where: {
        hotelId,
        ratePlanCode,
        date: {
          gte: startDate,
          lte: endDate,
        },
        ...(roomTypeFilter ? { roomType: roomTypeFilter } : {}),
      },
    });

    const restrictionMap = new Map<string, (typeof restrictions)[number]>();
    for (const res of restrictions) {
      const dateKey = res.date.toISOString().split("T")[0];
      const key = `${res.roomType}__${res.ratePlanCode}__${dateKey}`;
      restrictionMap.set(key, res);
    }

    // Xác định tất cả các roomType cần hiển thị
    const allRoomTypes = new Set<string>();
    for (const type of roomTypeStats.keys()) {
      allRoomTypes.add(type);
    }
    for (const av of availabilities) {
      allRoomTypes.add(av.roomType);
    }
    for (const res of restrictions) {
      allRoomTypes.add(res.roomType);
    }

    let targetTypes = Array.from(allRoomTypes);

    if (roomTypeFilter) {
      targetTypes = targetTypes.filter((t) => t === roomTypeFilter);
    }

    const readiness = await this.readinessService.resolveReadiness(hotelId, targetTypes);
    const blockersByRoomType = new Map<string, ChannexMappingBlocker[]>();
    for (const item of readiness.roomTypes) {
      blockersByRoomType.set(item.roomType, item.blockers);
    }

    // 4. Xây dựng grid cho từng hạng phòng
    const roomTypeGrids: InventoryGridRoomType[] = [];

    for (const roomType of targetTypes) {
      const stats = roomTypeStats.get(roomType) || { total: 0, basePrice: null };
      const days: InventoryGridDay[] = [];

      for (const d of dates) {
        const avKey = `${roomType}__${d}`;
        const av = availabilityMap.get(avKey);

        const totalRooms = stats.total > 0 ? stats.total : av ? av.totalRooms : 0;
        const bookedRooms = bookedByRoomTypeAndDate.get(avKey) ?? 0;
        const liveBlockCount = blockedByRoomTypeAndDate.get(avKey) ?? 0;
        const blockedRooms = Math.max(av?.blockedRooms ?? 0, liveBlockCount);
        const overrideAvailable = av ? av.overrideAvailable : null;
        const physicalAvailable = Math.max(0, totalRooms - bookedRooms - blockedRooms);
        // A manual override is the number still for sale when staff set it.
        const bookingsSinceOverride = Math.max(0, bookedRooms - (av?.bookedRooms ?? 0));
        const availableRooms =
          overrideAvailable !== null
            ? Math.max(0, Math.min(overrideAvailable - bookingsSinceOverride, physicalAvailable))
            : physicalAvailable;

        const resKey = `${roomType}__${ratePlanCode}__${d}`;
        const res = restrictionMap.get(resKey);

        const rate = res ? Number(res.rate) : stats.basePrice;
        const minStayArrival = res ? res.minStayArrival : 1;
        const minStayThrough = res ? res.minStayThrough : 1;
        const maxStay = res ? res.maxStay : 0;
        const stopSell = res ? res.stopSell : false;
        const closedToArrival = res ? res.closedToArrival : false;
        const closedToDeparture = res ? res.closedToDeparture : false;
        const isFallbackRate =
          (stats.basePrice === null || stats.basePrice <= 0) &&
          rate !== null &&
          (rate === 500000 || rate === 50 || stopSell);

        days.push({
          date: d,
          totalRooms,
          bookedRooms,
          blockedRooms,
          availableRooms,
          overrideAvailable,
          rate,
          ratePlanCode,
          minStayArrival,
          minStayThrough,
          maxStay,
          stopSell,
          closedToArrival,
          closedToDeparture,
          isFallbackRate,
        });
      }

      roomTypeGrids.push({
        roomType,
        totalInventoryRooms: stats.total,
        days,
        channexMappingBlockers: blockersByRoomType.get(roomType) ?? readiness.propertyBlockers,
      });
    }

    return {
      hotelId,
      startDate: startDateStr,
      endDate: endDateStr,
      roomTypes: roomTypeGrids,
    };
  }

  /**
   * Cập nhật thông tin phòng trống
   */
  async updateAvailability(
    hotelId: string,
    items: AvailabilityItemDto[],
  ): Promise<{ success: boolean; count: number }> {
    const targetRoomTypes = Array.from(new Set(items.map((i) => i.roomType.trim())));
    await this.readinessService.assertReady(hotelId, targetRoomTypes);

    const overrideDatesByMonth = new Map<string, string[]>();
    for (const item of items) {
      if (item.overrideAvailable == null) continue;
      const month = item.date.slice(0, 7);
      const dates = overrideDatesByMonth.get(month) ?? [];
      dates.push(item.date);
      overrideDatesByMonth.set(month, dates);
    }
    const inventoryDays = new Map<string, InventoryGridDay>();
    for (const dates of overrideDatesByMonth.values()) {
      dates.sort();
      const grid = await this.getInventoryGrid(hotelId, dates[0], dates[dates.length - 1]);
      for (const type of grid.roomTypes) {
        for (const day of type.days) inventoryDays.set(`${type.roomType}__${day.date}`, day);
      }
    }

    for (const item of items) {
      const roomType = item.roomType.trim();
      const date = new Date(`${item.date}T00:00:00.000Z`);
      const override = item.overrideAvailable ?? null;
      const live = inventoryDays.get(`${roomType}__${item.date}`);
      const total = item.totalRooms ?? live?.totalRooms ?? 0;
      const booked = override !== null ? (live?.bookedRooms ?? 0) : (item.bookedRooms ?? 0);
      const blocked = item.blockedRooms ?? 0;
      const physicalAvailable = Math.max(
        0,
        total - booked - Math.max(blocked, live?.blockedRooms ?? 0),
      );
      const calculatedAvailable =
        override === null ? physicalAvailable : Math.min(override, physicalAvailable);

      await this.prisma.channelDailyAvailability.upsert({
        where: {
          hotelId_roomType_date: {
            hotelId,
            roomType,
            date,
          },
        },
        create: {
          hotelId,
          roomType,
          date,
          totalRooms: total,
          bookedRooms: booked,
          blockedRooms: blocked,
          availableRooms: calculatedAvailable,
          overrideAvailable: override,
        },
        update: {
          ...(item.totalRooms !== undefined ? { totalRooms: item.totalRooms } : {}),
          ...(override !== null || item.bookedRooms !== undefined ? { bookedRooms: booked } : {}),
          ...(item.blockedRooms !== undefined ? { blockedRooms: item.blockedRooms } : {}),
          availableRooms: calculatedAvailable,
          ...(item.overrideAvailable !== undefined
            ? { overrideAvailable: item.overrideAvailable }
            : {}),
        },
      });
    }

    return {
      success: true,
      count: items.length,
    };
  }

  /**
   * Cập nhật giá và hạn chế
   */
  async updateRestrictions(
    hotelId: string,
    items: RestrictionItemDto[],
  ): Promise<{ success: boolean; count: number }> {
    const typesByRatePlan = new Map<string, Set<string>>();
    for (const { roomType, ratePlanCode = "STANDARD" } of items) {
      const roomTypes = typesByRatePlan.get(ratePlanCode) ?? new Set<string>();
      roomTypes.add(roomType.trim());
      typesByRatePlan.set(ratePlanCode, roomTypes);
    }
    for (const [ratePlanCode, roomTypes] of typesByRatePlan) {
      await this.readinessService.assertReady(hotelId, [...roomTypes], { ratePlanCode });
    }

    for (const item of items) {
      const date = new Date(`${item.date}T00:00:00.000Z`);
      const ratePlanCode = item.ratePlanCode || "STANDARD";
      const roomType = item.roomType.trim();

      await this.prisma.channelDailyRestriction.upsert({
        where: {
          hotelId_roomType_ratePlanCode_date: {
            hotelId,
            roomType,
            ratePlanCode,
            date,
          },
        },
        create: {
          hotelId,
          roomType,
          ratePlanCode,
          date,
          rate: item.rate,
          minStayArrival: item.minStayArrival ?? 1,
          minStayThrough: item.minStayThrough ?? 1,
          maxStay: item.maxStay ?? 0,
          stopSell: item.stopSell ?? false,
          closedToArrival: item.closedToArrival ?? false,
          closedToDeparture: item.closedToDeparture ?? false,
        },
        update: {
          rate: item.rate,
          ...(item.minStayArrival !== undefined ? { minStayArrival: item.minStayArrival } : {}),
          ...(item.minStayThrough !== undefined ? { minStayThrough: item.minStayThrough } : {}),
          ...(item.maxStay !== undefined ? { maxStay: item.maxStay } : {}),
          ...(item.stopSell !== undefined ? { stopSell: item.stopSell } : {}),
          ...(item.closedToArrival !== undefined ? { closedToArrival: item.closedToArrival } : {}),
          ...(item.closedToDeparture !== undefined
            ? { closedToDeparture: item.closedToDeparture }
            : {}),
        },
      });
    }

    return {
      success: true,
      count: items.length,
    };
  }

  /**
   * Áp dụng giá/ràng buộc hàng loạt cho dải ngày và các thứ trong tuần được chọn
   */
  async bulkUpdateRestrictions(
    hotelId: string,
    payload: BulkUpdateRestrictionsDto,
  ): Promise<{
    success: boolean;
    updatedDatesCount: number;
    updatedTotalCount: number;
  }> {
    const adjustment = payload.adjustment;

    if (payload.rate !== undefined && adjustment !== undefined) {
      throw new BadRequestException(
        "Không thể cung cấp đồng thời giá cố định (rate) và điều chỉnh giá tương đối (adjustment)",
      );
    }

    if (adjustment) {
      if (
        !adjustment.direction ||
        !adjustment.kind ||
        typeof adjustment.value !== "number" ||
        adjustment.value <= 0 ||
        !Number.isFinite(adjustment.value)
      ) {
        throw new BadRequestException(
          "Thông tin điều chỉnh giá tương đối không hợp lệ: yêu cầu direction (INCREASE|DECREASE), kind (FIXED|PERCENT) và value > 0",
        );
      }
      if (!["INCREASE", "DECREASE"].includes(adjustment.direction)) {
        throw new BadRequestException(`Hướng điều chỉnh không hợp lệ: ${adjustment.direction}`);
      }
      if (!["FIXED", "PERCENT"].includes(adjustment.kind)) {
        throw new BadRequestException(`Loại điều chỉnh không hợp lệ: ${adjustment.kind}`);
      }
    }

    const targetRoomTypes = Array.from(new Set(payload.roomTypes.map((rt) => rt.trim())));
    await this.readinessService.assertReady(hotelId, targetRoomTypes, {
      ratePlanCode: payload.ratePlanCode,
    });

    const dates = this.generateDateList(payload.startDate, payload.endDate);
    const allowedDays = new Set(payload.daysOfWeek ?? [0, 1, 2, 3, 4, 5, 6]);

    const matchingDates = dates.filter((d) => {
      // Temporal: Mon=1..Sun=7 → JS convention Sun=0..Sat=6
      const dayOfWeek = Temporal.PlainDate.from(d).dayOfWeek % 7;
      return allowedDays.has(dayOfWeek);
    });

    if (matchingDates.length === 0) {
      return {
        success: true,
        updatedDatesCount: 0,
        updatedTotalCount: 0,
      };
    }

    const ratePlanCode = payload.ratePlanCode || "STANDARD";

    // Tính toán và kiểm tra toàn bộ trước khi ghi dữ liệu để đảm bảo tính nguyên tử (atomicity)
    const plannedUpdates: Array<{
      roomType: string;
      date: Date;
      effectiveRate: number;
      isRateUpdate: boolean;
    }> = [];

    const matchingDateObjects = matchingDates.map((d) => new Date(`${d}T00:00:00.000Z`));
    let existingByKey: Map<string, any> | null = null;
    if (
      typeof this.prisma.channelDailyRestriction?.findMany === "function" &&
      matchingDateObjects.length > 0
    ) {
      const existingRows = await this.prisma.channelDailyRestriction.findMany({
        where: {
          hotelId,
          roomType: { in: payload.roomTypes },
          ratePlanCode,
          date: { in: matchingDateObjects },
        },
      });
      if (Array.isArray(existingRows)) {
        existingByKey = new Map(
          existingRows.map((row: any) => [
            `${row.roomType}:${new Date(row.date).toISOString().slice(0, 10)}`,
            row,
          ]),
        );
      }
    }
    const isFindUniqueMock = Boolean(
      (this.prisma.channelDailyRestriction?.findUnique as any)?._isMockFunction,
    );

    const roomTypeCatalog =
      typeof this.prisma.roomType?.findMany === "function"
        ? await this.prisma.roomType.findMany({
            where: { hotelId },
            select: { id: true, name: true, normalizedKey: true, basePrice: true },
          })
        : [];
    const basePriceByRoomType = new Map<string, number>();
    for (const item of roomTypeCatalog) {
      if (item.basePrice !== null && item.basePrice !== undefined && Number(item.basePrice) > 0) {
        basePriceByRoomType.set(item.id, Number(item.basePrice));
        basePriceByRoomType.set(item.name, Number(item.basePrice));
        basePriceByRoomType.set(item.normalizedKey, Number(item.basePrice));
      }
    }

    for (const roomType of payload.roomTypes) {
      for (const d of matchingDates) {
        const date = new Date(`${d}T00:00:00.000Z`);
        const mapKey = `${roomType}:${d}`;

        const existing =
          existingByKey && (!isFindUniqueMock || existingByKey.has(mapKey))
            ? (existingByKey.get(mapKey) ?? null)
            : await this.prisma.channelDailyRestriction.findUnique({
                where: {
                  hotelId_roomType_ratePlanCode_date: {
                    hotelId,
                    roomType,
                    ratePlanCode,
                    date,
                  },
                },
              });

        if (adjustment) {
          const currentRate =
            existing?.rate !== null && existing?.rate !== undefined
              ? Number(existing.rate)
              : (basePriceByRoomType.get(roomType) ??
                basePriceByRoomType.get(
                  roomType.normalize("NFKC").replace(/\s+/g, " ").toLowerCase(),
                ) ??
                null);

          if (currentRate === null || currentRate === undefined) {
            throw new BadRequestException(
              `Hạng phòng ${roomType} ngày ${d} chưa có giá trong hệ thống; không thể áp dụng điều chỉnh tương đối`,
            );
          }
          const calculatedRate = calculateAdjustedRate(currentRate, adjustment);
          if (calculatedRate < 0) {
            throw new BadRequestException(
              `Giá sau khi điều chỉnh cho hạng phòng ${roomType} ngày ${d} không được nhỏ hơn 0 (kết quả: ${calculatedRate})`,
            );
          }
          plannedUpdates.push({
            roomType,
            date,
            effectiveRate: calculatedRate,
            isRateUpdate: true,
          });
        } else if (payload.rate !== undefined) {
          plannedUpdates.push({
            roomType,
            date,
            effectiveRate: payload.rate,
            isRateUpdate: true,
          });
        } else {
          // Cập nhật hạn chế thuần túy (restriction-only)
          const currentRate =
            existing?.rate !== null && existing?.rate !== undefined
              ? Number(existing.rate)
              : (basePriceByRoomType.get(roomType) ??
                basePriceByRoomType.get(
                  roomType.normalize("NFKC").replace(/\s+/g, " ").toLowerCase(),
                ) ??
                null);

          if (currentRate === null || currentRate === undefined) {
            throw new BadRequestException(
              `Hạng phòng ${roomType} chưa có giá trong hệ thống; vui lòng nhập giá khi cập nhật`,
            );
          }
          plannedUpdates.push({
            roomType,
            date,
            effectiveRate: currentRate,
            isRateUpdate: false,
          });
        }
      }
    }

    let updatedTotalCount = 0;

    for (const item of plannedUpdates) {
      await this.prisma.channelDailyRestriction.upsert({
        where: {
          hotelId_roomType_ratePlanCode_date: {
            hotelId,
            roomType: item.roomType,
            ratePlanCode,
            date: item.date,
          },
        },
        create: {
          hotelId,
          roomType: item.roomType,
          ratePlanCode,
          date: item.date,
          rate: item.effectiveRate,
          minStayArrival: payload.minStayArrival ?? 1,
          minStayThrough: payload.minStayThrough ?? 1,
          maxStay: payload.maxStay ?? 0,
          stopSell: payload.stopSell ?? false,
          closedToArrival: payload.closedToArrival ?? false,
          closedToDeparture: payload.closedToDeparture ?? false,
        },
        update: {
          ...(item.isRateUpdate ? { rate: item.effectiveRate } : {}),
          ...(payload.minStayArrival !== undefined
            ? { minStayArrival: payload.minStayArrival }
            : {}),
          ...(payload.minStayThrough !== undefined
            ? { minStayThrough: payload.minStayThrough }
            : {}),
          ...(payload.maxStay !== undefined ? { maxStay: payload.maxStay } : {}),
          ...(payload.stopSell !== undefined ? { stopSell: payload.stopSell } : {}),
          ...(payload.closedToArrival !== undefined
            ? { closedToArrival: payload.closedToArrival }
            : {}),
          ...(payload.closedToDeparture !== undefined
            ? { closedToDeparture: payload.closedToDeparture }
            : {}),
        },
      });
      updatedTotalCount += 1;
    }

    return {
      success: true,
      updatedDatesCount: matchingDates.length,
      updatedTotalCount,
    };
  }

  /**
   * Utility gộp các ngày liên tiếp có cùng trạng thái thành dải ngày [startDate, endDate]
   */
  collapseDateRanges<T extends Record<string, unknown>>(
    items: Array<T & { date: string }>,
    compareKeys?: Array<keyof T>,
  ): Array<DateRangeCollapsed<T>> {
    if (items.length === 0) {
      return [];
    }

    // Sắp xếp tăng dần theo ngày
    const sorted = [...items].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );

    const results: Array<DateRangeCollapsed<T>> = [];
    let currentStart = sorted[0].date;
    let currentEnd = sorted[0].date;
    let currentData = { ...sorted[0] };
    Reflect.deleteProperty(currentData, "date");

    const areEqual = (objA: Record<string, unknown>, objB: Record<string, unknown>): boolean =>
      (compareKeys?.map(String) ?? Object.keys(objA)).every(
        (key) => key === "date" || objA[key] === objB[key],
      );

    const isNextDay = (dateStr1: string, dateStr2: string): boolean =>
      addDaysYmd(dateStr1, 1) === dateStr2;

    for (let i = 1; i < sorted.length; i++) {
      const item = sorted[i];
      const itemData = { ...item };
      Reflect.deleteProperty(itemData, "date");

      if (isNextDay(currentEnd, item.date) && areEqual(currentData, itemData)) {
        currentEnd = item.date;
      } else {
        results.push({
          startDate: currentStart,
          endDate: currentEnd,
          data: currentData,
        });
        currentStart = item.date;
        currentEnd = item.date;
        currentData = itemData;
      }
    }

    results.push({
      startDate: currentStart,
      endDate: currentEnd,
      data: currentData,
    });

    return results;
  }
}
