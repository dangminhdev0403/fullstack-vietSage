import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  DomainEventStatus,
  FolioItemType,
  FolioStatus,
  GuestSessionStatus,
  GuestStayStatus,
  HousekeepingNotificationStatus,
  HousekeepingTaskPriority,
  HousekeepingTaskStatus,
  InvoiceStatus,
  Prisma,
  ReservationStatus,
  RoomBlockKind,
  RoomQRCodeStatus,
  RoomStatus,
} from "@prisma/client";
import {
  getDayBounds,
  plainDateAtTime,
  resolveTimeZone,
  toYmd,
  todayYmd,
} from "../../../../common/time/vietnam-temporal";
import { countDistinctGuestDevicesByStay } from "../../../../shared/guest-device-identity";
import { PrismaService } from "../../../../prisma/prisma.service";
import { RequestRealtimeEmitter } from "../../../../request-realtime.emitter";
import {
  firstOpenBreakfast,
  moveOpenBreakfastOrders,
  reconcileBreakfastCheckout,
} from "../../../breakfast/breakfast-stay-public";
import { inferCitizenshipKind } from "../../domain/infer-citizenship-kind";
import { roomListInclude, type RoomListRow } from "./hotel-repository.types";
import {
  ACTIVE_IN_HOUSE_STAY_STATUSES,
  ACTIVE_RESERVATION_STATUSES,
  ACTIVE_STAY_STATUSES,
  NON_SELLABLE_ROOM_STATUSES,
  activateRoomQr,
  assertRoomClearForCheckIn,
  assertRoomTypeCapacityForUnassignedReservations,
  findOverlappingRoomBlock,
  findUsableRoomQr,
  lockHotelRoomForUpdate,
  runSerializableTransaction,
} from "./room-checkin-guard.helper";

/** Local business-day bounds for `YYYY-MM-DD`: `start` inclusive, `end` = next local midnight (exclusive). */
export function getBusinessDateRange(
  dateStr: string,
  timeZone?: string | null,
): { start: Date; end: Date } {
  return getDayBounds(dateStr, timeZone);
}

function emitHousekeepingTaskRealtime(emit: () => void): void {
  try {
    emit();
  } catch {
    // A socket delivery failure must not turn a committed room transition into an API failure.
  }
}

type ActiveOccupantQuery = {
  cursor?: string;
  take?: number;
  offset?: number;
  stayIds?: string[];
  roomIds?: string[];
  arrivalStart?: Date;
  arrivalEnd?: Date;
  kbttFilter?: "UNSYNCHRONIZED" | "UNKNOWN_ONLY";
};

@Injectable()
export class HotelRoomsRepository {
  constructor(private readonly prisma: PrismaService) {}
  static normalizeType(name: string) {
    const display = name.normalize("NFKC").trim().replace(/\s+/g, " ");
    return { name: display, normalizedKey: display.toLowerCase() };
  }

  async listRoomTypes(hotelId: string) {
    const [types, rooms] = await Promise.all([
      this.prisma.roomType.findMany({ where: { hotelId }, orderBy: { name: "asc" } }),
      this.prisma.room.findMany({ where: { hotelId }, select: { type: true, roomTypeId: true } }),
    ]);
    const known = new Set(types.map((type) => type.normalizedKey));
    const legacy = new Map<string, { name: string; count: number }>();
    for (const room of rooms) {
      if (!room.type || room.roomTypeId) continue;
      const { name, normalizedKey } = HotelRoomsRepository.normalizeType(room.type);
      if (!name || known.has(normalizedKey)) continue;
      const current = legacy.get(normalizedKey);
      legacy.set(normalizedKey, { name: current?.name ?? name, count: (current?.count ?? 0) + 1 });
    }
    return [
      ...types.map((type) => ({
        id: type.id,
        name: type.name,
        basePrice: type.basePrice === null ? null : Number(type.basePrice),
        maxOccupancy: (type as any).maxOccupancy ?? null,
        readiness:
          type.basePrice !== null && Number(type.basePrice) > 0
            ? ("READY" as const)
            : ("MISSING_PRICE" as const),
        roomCount: rooms.filter(
          (room) =>
            room.roomTypeId === type.id ||
            (!room.roomTypeId &&
              room.type &&
              HotelRoomsRepository.normalizeType(room.type).normalizedKey === type.normalizedKey),
        ).length,
      })),
      ...Array.from(legacy, ([key, value]) => ({
        id: `legacy:${key}`,
        name: value.name,
        basePrice: null,
        maxOccupancy: null,
        readiness: "MISSING_PRICE" as const,
        roomCount: value.count,
      })),
    ];
  }

  async createRoomType(
    hotelId: string,
    name: string,
    basePrice: number,
    maxOccupancy?: number | null,
  ) {
    const normalized = HotelRoomsRepository.normalizeType(name);
    if (!normalized.name) throw new BadRequestException("Tên loại phòng không được để trống");
    if (normalized.name.length > 80 || normalized.normalizedKey.length > 80) {
      throw new BadRequestException("Tên loại phòng tối đa 80 ký tự sau chuẩn hóa");
    }
    if (!basePrice || basePrice <= 0) {
      throw new BadRequestException("Giá gốc loại phòng phải lớn hơn 0");
    }

    return await this.prisma.$transaction(async (tx) => {
      let item = await tx.roomType.findUnique({
        where: { hotelId_normalizedKey: { hotelId, normalizedKey: normalized.normalizedKey } },
      });
      let created = false;

      if (!item) {
        item = await tx.roomType.create({
          data: {
            hotelId,
            ...normalized,
            basePrice,
            ...(maxOccupancy !== undefined ? { maxOccupancy } : {}),
          },
        });
        created = true;
      } else {
        item = await tx.roomType.update({
          where: { id: item.id },
          data: {
            basePrice,
            ...(maxOccupancy !== undefined ? { maxOccupancy } : {}),
          },
        });
      }

      const legacyRooms = await tx.room.findMany({
        where: { hotelId, roomTypeId: null, type: { not: null } },
        select: { id: true, type: true },
      });
      const matchingIds = legacyRooms
        .filter(
          (room) =>
            room.type &&
            HotelRoomsRepository.normalizeType(room.type).normalizedKey ===
              normalized.normalizedKey,
        )
        .map((room) => room.id);

      if (matchingIds.length > 0) {
        await tx.room.updateMany({
          where: { id: { in: matchingIds } },
          data: {
            roomTypeId: item.id,
            price: basePrice,
          },
        });
      }

      return { item: await this.roomTypeItem(item), created };
    });
  }

  async updateRoomTypePrice(
    hotelId: string,
    roomTypeId: string,
    basePrice?: number,
    maxOccupancy?: number | null,
  ) {
    if (basePrice !== undefined && (!basePrice || basePrice <= 0)) {
      throw new BadRequestException("Giá gốc loại phòng phải lớn hơn 0");
    }
    return await this.prisma.$transaction(async (tx) => {
      const type = await tx.roomType.findFirst({
        where: { hotelId, id: roomTypeId },
      });
      if (!type) throw new NotFoundException("Không tìm thấy loại phòng trong khách sạn");

      const updatedType = await tx.roomType.update({
        where: { id: roomTypeId },
        data: {
          ...(basePrice !== undefined ? { basePrice } : {}),
          ...(maxOccupancy !== undefined ? { maxOccupancy } : {}),
        },
      });

      if (basePrice !== undefined) {
        await tx.room.updateMany({
          where: { hotelId, roomTypeId },
          data: { price: basePrice },
        });

        const legacyRooms = await tx.room.findMany({
          where: { hotelId, roomTypeId: null, type: { not: null } },
          select: { id: true, type: true },
        });
        const matchingIds = legacyRooms
          .filter(
            (room) =>
              room.type &&
              HotelRoomsRepository.normalizeType(room.type).normalizedKey === type.normalizedKey,
          )
          .map((room) => room.id);

        if (matchingIds.length > 0) {
          await tx.room.updateMany({
            where: { id: { in: matchingIds } },
            data: { roomTypeId: type.id, price: basePrice },
          });
        }
      }

      return { ...(await this.roomTypeItem(updatedType)), channexSync: "NOT_PUSHED" as const };
    });
  }

  private async roomTypeItem(type: {
    id: string;
    hotelId: string;
    name: string;
    normalizedKey: string;
    basePrice: Prisma.Decimal | null;
    maxOccupancy?: number | null;
  }) {
    return {
      id: type.id,
      name: type.name,
      basePrice: type.basePrice === null ? null : Number(type.basePrice),
      maxOccupancy: type.maxOccupancy ?? null,
      readiness:
        type.basePrice !== null && Number(type.basePrice) > 0
          ? ("READY" as const)
          : ("MISSING_PRICE" as const),
      roomCount: await this.prisma.room.count({
        where: {
          hotelId: type.hotelId,
          OR: [
            { roomTypeId: type.id },
            { roomTypeId: null, type: { equals: type.name, mode: "insensitive" } },
          ],
        },
      }),
    };
  }

  async resolveRoomType(hotelId: string, input: { roomTypeId?: string; type?: string | null }) {
    const type = input.roomTypeId
      ? await this.prisma.roomType.findFirst({ where: { hotelId, id: input.roomTypeId } })
      : await this.prisma.roomType.findUnique({
          where: {
            hotelId_normalizedKey: {
              hotelId,
              normalizedKey: HotelRoomsRepository.normalizeType(input.type ?? "").normalizedKey,
            },
          },
        });
    if (!type) {
      if (input.roomTypeId) throw new NotFoundException("Loại phòng không thuộc khách sạn này");
      throw new BadRequestException(
        "Tên loại phòng chưa có trong khách sạn. Tạo loại phòng và giá gốc trước",
      );
    }
    return type;
  }

  async createRoomWithQr(input: {
    hotelId: string;
    code: string;
    roomNumber: string;
    floor?: string;
    zone?: string | null;
    type?: string;
    roomTypeId?: string;
    newRoomType?: { name: string; basePrice: number; maxOccupancy?: number | null };
    price?: number;
    maxActiveGuestDevices?: number;
    publicCode: string;
  }) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        let roomType;
        if (input.roomTypeId) {
          roomType = await tx.roomType.findFirst({
            where: { id: input.roomTypeId, hotelId: input.hotelId },
          });
          if (!roomType) throw new NotFoundException("Loại phòng không thuộc khách sạn này");
        } else {
          const normalized = HotelRoomsRepository.normalizeType(
            input.newRoomType?.name ?? input.type ?? "",
          );
          if (
            !normalized.name ||
            normalized.name.length > 80 ||
            normalized.normalizedKey.length > 80
          ) {
            throw new BadRequestException("Tên loại phòng không hợp lệ sau chuẩn hóa");
          }
          roomType = await tx.roomType.findUnique({
            where: {
              hotelId_normalizedKey: {
                hotelId: input.hotelId,
                normalizedKey: normalized.normalizedKey,
              },
            },
          });
          if (!roomType) {
            const basePrice = input.newRoomType?.basePrice ?? input.price;
            if (!basePrice || basePrice <= 0)
              throw new BadRequestException("Loại phòng mới cần giá gốc lớn hơn 0");
            // ponytail: legacy names without a catalog row need explicit reconciliation before assigning a base price.
            const legacyNames = await tx.room.findMany({
              where: { hotelId: input.hotelId, roomTypeId: null, type: { not: null } },
              select: { type: true },
            });
            if (
              legacyNames.some(
                (room) =>
                  HotelRoomsRepository.normalizeType(room.type!).normalizedKey ===
                  normalized.normalizedKey,
              )
            ) {
              throw new ConflictException(
                "Loại phòng cũ cần xác nhận giá gốc trong danh mục trước khi tạo thêm phòng",
              );
            }
            roomType = await tx.roomType.upsert({
              where: {
                hotelId_normalizedKey: {
                  hotelId: input.hotelId,
                  normalizedKey: normalized.normalizedKey,
                },
              },
              create: {
                hotelId: input.hotelId,
                ...normalized,
                basePrice,
                ...(input.newRoomType?.maxOccupancy !== undefined
                  ? { maxOccupancy: input.newRoomType.maxOccupancy }
                  : {}),
              },
              update: {
                ...(input.newRoomType?.maxOccupancy !== undefined
                  ? { maxOccupancy: input.newRoomType.maxOccupancy }
                  : {}),
              },
            });
          }
        }
        if (!roomType.basePrice || Number(roomType.basePrice) <= 0) {
          throw new BadRequestException(
            `Loại phòng ${roomType.name} chưa có giá gốc. Cập nhật giá trước khi tạo phòng`,
          );
        }
        const room = await tx.room.create({
          data: {
            hotelId: input.hotelId,
            code: input.code,
            roomNumber: input.roomNumber,
            floor: input.floor,
            zone: input.zone ?? null,
            type: roomType.name,
            roomTypeId: roomType.id,
            price: input.price ?? roomType.basePrice,
            maxActiveGuestDevices: input.maxActiveGuestDevices,
            status: RoomStatus.AVAILABLE,
          },
        });

        await tx.roomQRCode.create({
          data: {
            hotelId: input.hotelId,
            roomId: room.id,
            publicCode: input.publicCode,
            status: RoomQRCodeStatus.INACTIVE,
            version: 1,
          },
        });

        const createdRoom = await tx.room.findUniqueOrThrow({
          where: { id: room.id },
          include: roomListInclude,
        });
        return { ...createdRoom, activeGuestDeviceCount: 0 };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException(
          "Số phòng hoặc loại phòng đã tồn tại. Vui lòng tải lại danh sách",
        );
      }
      throw error;
    }
  }

  async listAssignedRoomIds(hotelId: string): Promise<string[]> {
    const assignments = await this.prisma.hotelRoomStaffAssignment.findMany({
      where: { hotelId },
      select: { roomId: true },
    });
    return assignments.map((a) => a.roomId);
  }

  private classifyProjectedStatus(input: {
    physicalStatus: RoomStatus;
    hasActiveStay: boolean;
    hasReservation: boolean;
    activeBlockKind?: RoomBlockKind | (string & {}) | null;
    isViewingTodayOrPast: boolean;
  }): RoomStatus {
    if (input.hasActiveStay) {
      return RoomStatus.OCCUPIED;
    }
    if (input.physicalStatus === RoomStatus.PROCESSING && input.isViewingTodayOrPast) {
      return RoomStatus.PROCESSING;
    }
    if (input.hasReservation) {
      return RoomStatus.RESERVED;
    }
    if (input.activeBlockKind) {
      return input.activeBlockKind as RoomStatus;
    }
    if (
      input.physicalStatus === RoomStatus.MAINTENANCE ||
      input.physicalStatus === RoomStatus.BLOCKED ||
      input.physicalStatus === RoomStatus.OUT_OF_SERVICE
    ) {
      return input.physicalStatus;
    }
    return RoomStatus.AVAILABLE;
  }

  private matchesProjectedFilter(input: {
    filterStatus: string;
    projectedStatus: RoomStatus;
    hasActiveStay: boolean;
    activeStayPlannedCheckOutAt?: Date | string | null;
    activeStayCheckedOutAt?: Date | string | null;
    now: Date;
  }): boolean {
    switch (input.filterStatus) {
      case "AVAILABLE":
        return input.projectedStatus === RoomStatus.AVAILABLE;
      case "OCCUPIED":
        return (
          input.projectedStatus === RoomStatus.OCCUPIED ||
          input.projectedStatus === RoomStatus.RESERVED
        );
      case "RESERVED":
        return input.projectedStatus === RoomStatus.RESERVED;
      case "IN_HOUSE":
        return input.hasActiveStay;
      case "PROCESSING":
        return input.projectedStatus === RoomStatus.PROCESSING;
      case "MAINTENANCE":
        return (
          input.projectedStatus === RoomStatus.MAINTENANCE ||
          input.projectedStatus === RoomStatus.OUT_OF_SERVICE
        );
      case "BLOCKED":
        return input.projectedStatus === RoomStatus.BLOCKED;
      case "OVERDUE":
        return Boolean(
          input.hasActiveStay &&
          !input.activeStayCheckedOutAt &&
          input.activeStayPlannedCheckOutAt &&
          new Date(input.activeStayPlannedCheckOutAt).getTime() < input.now.getTime(),
        );
      default:
        return true;
    }
  }

  async findRoomIdsByLatestQrStatus(hotelId: string, status: "ACTIVE" | "INACTIVE" | "EXPIRED") {
    const rooms = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT r.id
      FROM "Room" r
      LEFT JOIN LATERAL (
        SELECT qr.status
        FROM "RoomQRCode" qr
        WHERE qr."roomId" = r.id AND qr."hotelId" = r."hotelId"
        ORDER BY qr.version DESC
        LIMIT 1
      ) latest ON true
      WHERE r."hotelId" = ${hotelId}
        AND COALESCE(latest.status, 'INACTIVE'::"RoomQRCodeStatus") = ${status}::"RoomQRCodeStatus"
    `;
    return rooms.map((room) => room.id);
  }

  async listRooms(
    where: Prisma.RoomWhereInput,
    skip: number,
    take: number,
    projectionOptions?: {
      businessDate?: string;
      businessEndDate?: string;
      timezone?: string;
      filterStatus?: string;
      sortBy?: "roomNumber" | "type" | "price";
      sortDirection?: Prisma.SortOrder;
    },
  ) {
    const hotelId = where.hotelId as string;
    const scopedBaseWhere: Prisma.RoomWhereInput = where.id
      ? { hotelId, id: where.id }
      : { hotelId };

    if (projectionOptions?.businessDate) {
      let timezone = projectionOptions.timezone;
      if (!timezone && this.prisma.hotel?.findUnique) {
        const hotel = await this.prisma.hotel.findUnique({
          where: { id: hotelId },
          select: { timezone: true },
        });
        timezone = hotel?.timezone ?? undefined;
      }

      const effectiveEndDate =
        projectionOptions.businessEndDate &&
        projectionOptions.businessEndDate > projectionOptions.businessDate
          ? projectionOptions.businessEndDate
          : projectionOptions.businessDate;
      const { start: dateStart, end: startDayEnd } = getBusinessDateRange(
        projectionOptions.businessDate,
        timezone,
      );
      const { end: dateEnd } =
        effectiveEndDate !== projectionOptions.businessDate
          ? getBusinessDateRange(effectiveEndDate, timezone)
          : { end: startDayEnd };
      const dayCheckInBoundary = plainDateAtTime(
        projectionOptions.businessDate,
        "14:00:00",
        timezone,
      );
      const occupiesBusinessDate = (row: {
        plannedCheckInAt?: Date | string | null;
        plannedCheckOutAt?: Date | string | null;
      }) => {
        if (!row.plannedCheckInAt || !row.plannedCheckOutAt) return true;
        const checkIn = new Date(row.plannedCheckInAt);
        const checkOut = new Date(row.plannedCheckOutAt);
        return (
          checkIn < dateEnd &&
          checkOut > dateStart &&
          (checkOut > dayCheckInBoundary || checkIn >= dateStart)
        );
      };
      const now = new Date();
      const isViewingToday = dateStart <= now && now < startDayEnd;
      const isViewingTodayOrPast = dateStart <= now;

      const filterStatus = projectionOptions.filterStatus;
      let total: number;
      let rows: Prisma.RoomGetPayload<{ include: typeof roomListInclude }>[];
      let allFloors: Array<{ floor: string | null }>;
      let allTypes: Array<{ type: string | null }>;
      let allScopedRoomsForCounts: Array<{ id: string; status: RoomStatus }> | null = null;
      let allOverlappingStaysForCounts: Array<{
        id: string;
        roomId: string;
        checkedInAt: Date | null;
        plannedCheckInAt: Date;
        plannedCheckOutAt: Date;
        checkedOutAt: Date | null;
      }> = [];
      let allReservationRoomIdsForCounts = new Set<string>();
      let allReservedStayRoomIdsForCounts = new Set<string>();
      const allBlockKindByRoomIdForCounts = new Map<string, RoomBlockKind | (string & {})>();
      const hasRoomBlockFindMany = typeof (this.prisma as any).roomBlock?.findMany === "function";

      if (filterStatus) {
        const [
          scopedRooms,
          candidateRooms,
          allFloorsRes,
          allTypesRes,
          stayRows,
          resRows,
          resStayRows,
          blockRows,
        ] = await Promise.all([
          this.prisma.room.findMany({
            where: scopedBaseWhere,
            select: { id: true, status: true, floor: true, type: true },
            orderBy: [{ roomNumber: "asc" }],
          }),
          this.prisma.room.findMany({
            where,
            select: { id: true, status: true },
            orderBy: [{ roomNumber: "asc" }],
          }),
          Promise.resolve([]),
          Promise.resolve([]),
          this.prisma.guestStay.findMany({
            where: {
              hotelId,
              status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
              plannedCheckInAt: { lt: dateEnd },
              OR: [
                { plannedCheckOutAt: { gt: dateStart } },
                ...(isViewingToday ? [{ checkedOutAt: null }] : []),
              ],
            },
            select: {
              id: true,
              roomId: true,
              checkedInAt: true,
              plannedCheckInAt: true,
              plannedCheckOutAt: true,
              checkedOutAt: true,
            },
            orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "desc" }, { id: "asc" }],
          }),
          this.prisma.reservation.findMany({
            where: {
              hotelId,
              roomId: { not: null },
              status: { in: ACTIVE_RESERVATION_STATUSES },
              plannedCheckInAt: { lt: dateEnd },
              plannedCheckOutAt: { gt: dateStart },
              OR: [
                { plannedCheckOutAt: { gt: dayCheckInBoundary } },
                { plannedCheckInAt: { gte: dateStart } },
              ],
            },
            select: { roomId: true, plannedCheckInAt: true, plannedCheckOutAt: true },
          }),
          this.prisma.guestStay.findMany({
            where: {
              hotelId,
              status: GuestStayStatus.RESERVED,
              plannedCheckInAt: { lt: dateEnd },
              plannedCheckOutAt: { gt: dateStart },
              OR: [
                { plannedCheckOutAt: { gt: dayCheckInBoundary } },
                { plannedCheckInAt: { gte: dateStart } },
              ],
            },
            select: { roomId: true, plannedCheckInAt: true, plannedCheckOutAt: true },
          }),
          hasRoomBlockFindMany
            ? this.prisma.roomBlock.findMany({
                where: {
                  hotelId,
                  releasedAt: null,
                  startAt: { lt: dateEnd },
                  endAt: { gt: dateStart },
                  OR: [{ endAt: { gt: dayCheckInBoundary } }, { startAt: { gte: dateStart } }],
                },
                select: { roomId: true, kind: true, startAt: true, endAt: true },
                orderBy: [{ startAt: "asc" }],
              })
            : Promise.resolve([]),
        ]);

        void allFloorsRes;
        void allTypesRes;
        allFloors = scopedRooms.map((r) => ({ floor: r.floor }));
        allTypes = scopedRooms.map((r) => ({ type: r.type }));
        allScopedRoomsForCounts = scopedRooms.map((r) => ({ id: r.id, status: r.status }));
        allOverlappingStaysForCounts = stayRows;
        allReservationRoomIdsForCounts = new Set(
          resRows
            .filter(occupiesBusinessDate)
            .map((r) => r.roomId)
            .filter((id): id is string => Boolean(id)),
        );
        allReservedStayRoomIdsForCounts = new Set(
          resStayRows.filter(occupiesBusinessDate).map((s) => s.roomId),
        );
        for (const b of blockRows) {
          if (
            occupiesBusinessDate({ plannedCheckInAt: b.startAt, plannedCheckOutAt: b.endAt }) &&
            !allBlockKindByRoomIdForCounts.has(b.roomId)
          ) {
            allBlockKindByRoomIdForCounts.set(b.roomId, b.kind);
          }
        }

        const activeStayByRoom = new Map<string, (typeof stayRows)[number]>();
        for (const stay of stayRows) {
          const stayStart = stay.checkedInAt ?? stay.plannedCheckInAt;
          const stayEnd =
            stay.checkedOutAt ??
            (isViewingToday && stay.plannedCheckOutAt < now ? now : stay.plannedCheckOutAt);
          if (stayStart < dateEnd && stayEnd > dateStart && !activeStayByRoom.has(stay.roomId)) {
            activeStayByRoom.set(stay.roomId, stay);
          }
        }

        const matchedRoomIds = candidateRooms
          .filter((room) => {
            const activeStay = activeStayByRoom.get(room.id);
            const hasActiveStay = Boolean(activeStay);
            const hasReservation =
              allReservationRoomIdsForCounts.has(room.id) ||
              allReservedStayRoomIdsForCounts.has(room.id);
            const projectedStatus = this.classifyProjectedStatus({
              physicalStatus: room.status,
              hasActiveStay,
              hasReservation,
              activeBlockKind: allBlockKindByRoomIdForCounts.get(room.id) ?? null,
              isViewingTodayOrPast,
            });
            return this.matchesProjectedFilter({
              filterStatus,
              projectedStatus,
              hasActiveStay,
              activeStayPlannedCheckOutAt: activeStay?.plannedCheckOutAt,
              activeStayCheckedOutAt: activeStay?.checkedOutAt,
              now,
            });
          })
          .map((room) => room.id);

        total = matchedRoomIds.length;
        const pageRoomIds = matchedRoomIds.slice(skip, skip + take);
        rows =
          pageRoomIds.length > 0
            ? await this.prisma.room.findMany({
                where: { hotelId, id: { in: pageRoomIds } },
                include: roomListInclude,
                orderBy: [{ roomNumber: "asc" }],
              })
            : [];
      } else {
        const [totalCount, pageRows, allFloorsRes, allTypesRes] = await Promise.all([
          this.prisma.room.count({ where }),
          this.prisma.room.findMany({
            where,
            include: roomListInclude,
            orderBy: [{ roomNumber: "asc" }],
            skip,
            take,
          }),
          this.prisma.room.findMany({
            where: scopedBaseWhere,
            select: { floor: true },
            distinct: ["floor"],
          }),
          this.prisma.room.findMany({
            where: scopedBaseWhere,
            select: { type: true },
            distinct: ["type"],
          }),
        ]);
        total = totalCount;
        rows = pageRows;
        allFloors = allFloorsRes;
        allTypes = allTypesRes;

        if (total > rows.length) {
          const [scopedRooms, stayRows, resRows, resStayRows, blockRows] = await Promise.all([
            this.prisma.room.findMany({
              where: scopedBaseWhere,
              select: { id: true, status: true },
            }),
            this.prisma.guestStay.findMany({
              where: {
                hotelId,
                status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
                plannedCheckInAt: { lt: dateEnd },
                OR: [
                  { plannedCheckOutAt: { gt: dateStart } },
                  ...(isViewingToday ? [{ checkedOutAt: null }] : []),
                ],
              },
              select: {
                id: true,
                roomId: true,
                checkedInAt: true,
                plannedCheckInAt: true,
                plannedCheckOutAt: true,
                checkedOutAt: true,
              },
            }),
            this.prisma.reservation.findMany({
              where: {
                hotelId,
                roomId: { not: null },
                status: { in: ACTIVE_RESERVATION_STATUSES },
                plannedCheckInAt: { lt: dateEnd },
                plannedCheckOutAt: { gt: dateStart },
                OR: [
                  { plannedCheckOutAt: { gt: dayCheckInBoundary } },
                  { plannedCheckInAt: { gte: dateStart } },
                ],
              },
              select: { roomId: true, plannedCheckInAt: true, plannedCheckOutAt: true },
            }),
            this.prisma.guestStay.findMany({
              where: {
                hotelId,
                status: GuestStayStatus.RESERVED,
                plannedCheckInAt: { lt: dateEnd },
                plannedCheckOutAt: { gt: dateStart },
                OR: [
                  { plannedCheckOutAt: { gt: dayCheckInBoundary } },
                  { plannedCheckInAt: { gte: dateStart } },
                ],
              },
              select: { roomId: true, plannedCheckInAt: true, plannedCheckOutAt: true },
            }),
            hasRoomBlockFindMany
              ? this.prisma.roomBlock.findMany({
                  where: {
                    hotelId,
                    releasedAt: null,
                    startAt: { lt: dateEnd },
                    endAt: { gt: dateStart },
                    OR: [{ endAt: { gt: dayCheckInBoundary } }, { startAt: { gte: dateStart } }],
                  },
                  select: { roomId: true, kind: true, startAt: true, endAt: true },
                  orderBy: [{ startAt: "asc" }],
                })
              : Promise.resolve([]),
          ]);
          allScopedRoomsForCounts = scopedRooms;
          allOverlappingStaysForCounts = stayRows;
          allReservationRoomIdsForCounts = new Set(
            resRows
              .filter(occupiesBusinessDate)
              .map((r) => r.roomId)
              .filter((id): id is string => Boolean(id)),
          );
          allReservedStayRoomIdsForCounts = new Set(
            resStayRows.filter(occupiesBusinessDate).map((s) => s.roomId),
          );
          for (const b of blockRows) {
            if (
              occupiesBusinessDate({ plannedCheckInAt: b.startAt, plannedCheckOutAt: b.endAt }) &&
              !allBlockKindByRoomIdForCounts.has(b.roomId)
            ) {
              allBlockKindByRoomIdForCounts.set(b.roomId, b.kind);
            }
          }
        }
      }

      const uniqueFloors = allFloors.map((f) => f.floor).filter((f): f is string => Boolean(f));
      const uniqueTypes = allTypes.map((t) => t.type).filter((t): t is string => Boolean(t));
      const items = await this.withActiveGuestDeviceCounts(this.prisma, rows);
      const roomIds = items.map((r) => r.id);

      const [overlappingStays, reservations, reservedStays, upcomingList, blocks] =
        roomIds.length > 0
          ? await Promise.all([
              this.prisma.guestStay.findMany({
                where: {
                  hotelId,
                  roomId: { in: roomIds },
                  status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
                  plannedCheckInAt: { lt: dateEnd },
                  OR: [
                    { plannedCheckOutAt: { gt: dateStart } },
                    ...(isViewingToday ? [{ checkedOutAt: null }] : []),
                  ],
                },
                select: {
                  id: true,
                  hotelId: true,
                  roomId: true,
                  reservationCode: true,
                  guestDisplayName: true,
                  guestPhone: true,
                  guestIdentityNumber: true,
                  guestDateOfBirth: true,
                  guestGender: true,
                  guestNationality: true,
                  guestResidencePlace: true,
                  status: true,
                  billingMode: true,
                  hourlyDurationHours: true,
                  plannedCheckInAt: true,
                  plannedCheckOutAt: true,
                  nightlyRateSnapshot: true,
                  checkedInAt: true,
                  activatedAt: true,
                  checkedOutAt: true,
                  accessCodeExpiresAt: true,
                  createdAt: true,
                  updatedAt: true,
                  occupants: {
                    orderBy: { createdAt: "asc" },
                  },
                },
                orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "desc" }, { id: "asc" }],
              }),
              this.prisma.reservation.findMany({
                where: {
                  hotelId,
                  roomId: { in: roomIds },
                  status: { in: ACTIVE_RESERVATION_STATUSES },
                  plannedCheckInAt: { lt: dateEnd },
                  plannedCheckOutAt: { gt: dateStart },
                  OR: [
                    { plannedCheckOutAt: { gt: dayCheckInBoundary } },
                    { plannedCheckInAt: { gte: dateStart } },
                  ],
                },
                select: {
                  id: true,
                  hotelId: true,
                  roomId: true,
                  roomTypeSnapshot: true,
                  reservationCode: true,
                  externalBookingCode: true,
                  groupCode: true,
                  guestDisplayName: true,
                  guestPhone: true,
                  status: true,
                  plannedCheckInAt: true,
                  plannedCheckOutAt: true,
                  nightlyRateSnapshot: true,
                  assignedAt: true,
                  assignedByUserId: true,
                  checkedInAt: true,
                  createdAt: true,
                  updatedAt: true,
                },
                orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "desc" }, { id: "asc" }],
              }),
              this.prisma.guestStay.findMany({
                where: {
                  hotelId,
                  roomId: { in: roomIds },
                  status: GuestStayStatus.RESERVED,
                  plannedCheckInAt: { lt: dateEnd },
                  plannedCheckOutAt: { gt: dateStart },
                  OR: [
                    { plannedCheckOutAt: { gt: dayCheckInBoundary } },
                    { plannedCheckInAt: { gte: dateStart } },
                  ],
                },
                select: {
                  id: true,
                  hotelId: true,
                  roomId: true,
                  reservationCode: true,
                  guestDisplayName: true,
                  guestPhone: true,
                  guestIdentityNumber: true,
                  guestDateOfBirth: true,
                  guestGender: true,
                  guestNationality: true,
                  guestResidencePlace: true,
                  status: true,
                  billingMode: true,
                  hourlyDurationHours: true,
                  plannedCheckInAt: true,
                  plannedCheckOutAt: true,
                  nightlyRateSnapshot: true,
                  checkedInAt: true,
                  activatedAt: true,
                  checkedOutAt: true,
                  accessCodeExpiresAt: true,
                  createdAt: true,
                  updatedAt: true,
                  occupants: {
                    orderBy: { createdAt: "asc" },
                  },
                },
                orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "desc" }, { id: "asc" }],
              }),
              this.prisma.reservation?.findMany
                ? this.prisma.reservation.findMany({
                    where: {
                      hotelId,
                      roomId: { in: roomIds },
                      status: { in: ACTIVE_RESERVATION_STATUSES },
                      plannedCheckInAt: { gte: dateStart },
                    },
                    distinct: ["roomId"],
                    select: {
                      id: true,
                      hotelId: true,
                      roomId: true,
                      roomTypeSnapshot: true,
                      reservationCode: true,
                      externalBookingCode: true,
                      groupCode: true,
                      guestDisplayName: true,
                      guestPhone: true,
                      status: true,
                      plannedCheckInAt: true,
                      plannedCheckOutAt: true,
                      nightlyRateSnapshot: true,
                      assignedAt: true,
                      assignedByUserId: true,
                      checkedInAt: true,
                      createdAt: true,
                      updatedAt: true,
                    },
                    orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "desc" }, { id: "asc" }],
                  })
                : Promise.resolve([]),
              hasRoomBlockFindMany
                ? this.prisma.roomBlock.findMany({
                    where: {
                      hotelId,
                      roomId: { in: roomIds },
                      releasedAt: null,
                      startAt: { lt: dateEnd },
                      endAt: { gt: dateStart },
                      OR: [{ endAt: { gt: dayCheckInBoundary } }, { startAt: { gte: dateStart } }],
                    },
                    select: {
                      id: true,
                      hotelId: true,
                      roomId: true,
                      kind: true,
                      startAt: true,
                      endAt: true,
                      reason: true,
                      createdByUserId: true,
                      createdAt: true,
                      updatedAt: true,
                    },
                    orderBy: [{ startAt: "asc" }],
                  })
                : Promise.resolve([]),
            ])
          : [[], [], [], [], []];

      const staysByRoomId = new Map<string, (typeof overlappingStays)[0]>();
      for (const stay of overlappingStays) {
        const stayStart = stay.checkedInAt ?? stay.plannedCheckInAt;
        const stayEnd =
          stay.checkedOutAt ??
          (isViewingToday && stay.plannedCheckOutAt < now ? now : stay.plannedCheckOutAt);
        if (stayStart < dateEnd && stayEnd > dateStart) {
          if (!staysByRoomId.has(stay.roomId)) {
            staysByRoomId.set(stay.roomId, stay);
          }
        }
      }

      const reservationsByRoomId = new Map<string, any>();
      const reservedStaysByRoomId = new Map<string, any>();
      for (const r of reservations) {
        if (r.roomId && occupiesBusinessDate(r) && !reservationsByRoomId.has(r.roomId)) {
          reservationsByRoomId.set(r.roomId, r);
        }
      }
      for (const s of reservedStays) {
        if (occupiesBusinessDate(s) && !reservedStaysByRoomId.has(s.roomId)) {
          reservedStaysByRoomId.set(s.roomId, s);
        }
      }

      const blocksByRoomId = new Map<string, any>();
      for (const b of blocks) {
        if (
          occupiesBusinessDate({ plannedCheckInAt: b.startAt, plannedCheckOutAt: b.endAt }) &&
          !blocksByRoomId.has(b.roomId)
        ) {
          blocksByRoomId.set(b.roomId, b);
        }
      }

      const upcomingByRoomId = new Map<string, any>();
      for (const u of upcomingList) {
        if (
          u.roomId &&
          (!u.plannedCheckInAt || new Date(u.plannedCheckInAt) >= dateStart) &&
          !upcomingByRoomId.has(u.roomId)
        ) {
          upcomingByRoomId.set(u.roomId, u);
        }
      }

      for (const item of items) {
        const activeStay = staysByRoomId.get(item.id);
        const reservationForDate = reservationsByRoomId.get(item.id);
        const reservedStayForDate = reservedStaysByRoomId.get(item.id);
        const activeBlock = blocksByRoomId.get(item.id) ?? null;

        if (activeStay) {
          item.projectedStay = activeStay;
          item.guestStays = [activeStay as any];
        } else {
          item.guestStays = [];
          item.activeGuestDeviceCount = 0;
          delete item.projectedStay;
        }

        if (reservationForDate) {
          item.projectedReservation = {
            ...reservationForDate,
            sourceType: "RESERVATION",
          };
        } else if (reservedStayForDate) {
          item.projectedReservation = {
            ...reservedStayForDate,
            sourceType: "STAY",
          };
        }

        item.projectedBlock = activeBlock;

        const projectedStatus = this.classifyProjectedStatus({
          physicalStatus: item.status,
          hasActiveStay: Boolean(activeStay),
          hasReservation: Boolean(reservationForDate || reservedStayForDate),
          activeBlockKind: activeBlock?.kind ?? null,
          isViewingTodayOrPast,
        });

        if (upcomingByRoomId.has(item.id)) {
          item.upcomingReservation = {
            ...upcomingByRoomId.get(item.id),
            sourceType: "RESERVATION",
          };
        }

        item.physicalStatus = item.status;
        item.projectedStatus = projectedStatus;
        item.businessDate = projectionOptions.businessDate;
        item.maxOccupancy = (item as any).roomType?.maxOccupancy ?? null;
        item.zone = (item as any).zone ?? null;

        let statusConflictCode: string | null = null;
        const projectedActiveStay = item.guestStays?.[0];
        const isOverdue =
          isViewingTodayOrPast &&
          projectedActiveStay &&
          !projectedActiveStay.checkedOutAt &&
          projectedActiveStay.plannedCheckOutAt &&
          new Date(projectedActiveStay.plannedCheckOutAt).getTime() < now.getTime() &&
          ACTIVE_IN_HOUSE_STAY_STATUSES.includes(projectedActiveStay.status);

        if (isOverdue) {
          statusConflictCode = "OVERDUE_STAY_CONFLICT";
        } else if (
          (item.status === RoomStatus.MAINTENANCE ||
            item.status === RoomStatus.BLOCKED ||
            item.status === RoomStatus.OUT_OF_SERVICE ||
            Boolean(activeBlock)) &&
          (projectedActiveStay || item.projectedReservation)
        ) {
          statusConflictCode = "NON_SELLABLE_OCCUPIED_CONFLICT";
        } else if (item.status === RoomStatus.AVAILABLE && projectedActiveStay) {
          statusConflictCode = "AVAILABLE_WITH_ACTIVE_STAY_CONFLICT";
        } else if (
          item.status === RoomStatus.OCCUPIED &&
          !projectedActiveStay &&
          !item.projectedStay &&
          isViewingTodayOrPast
        ) {
          statusConflictCode = "OCCUPIED_WITHOUT_ACTIVE_STAY_CONFLICT";
        }
        item.statusConflictCode = statusConflictCode;
      }

      const byStatus = {
        available: 0,
        occupied: 0,
        reserved: 0,
        processing: 0,
        maintenance: 0,
        blocked: 0,
      };

      const countProjectedStatus = (status: RoomStatus) => {
        if (status === RoomStatus.AVAILABLE) byStatus.available += 1;
        else if (status === RoomStatus.OCCUPIED) byStatus.occupied += 1;
        else if (status === RoomStatus.RESERVED) byStatus.reserved += 1;
        else if (status === RoomStatus.PROCESSING) byStatus.processing += 1;
        else if (status === RoomStatus.MAINTENANCE || status === RoomStatus.OUT_OF_SERVICE) {
          byStatus.maintenance += 1;
        } else if (status === RoomStatus.BLOCKED) byStatus.blocked += 1;
      };

      if (allScopedRoomsForCounts) {
        const activeRoomsSet = new Set<string>();
        for (const stay of allOverlappingStaysForCounts) {
          const stayStart = stay.checkedInAt ?? stay.plannedCheckInAt;
          const stayEnd =
            stay.checkedOutAt ??
            (isViewingToday && stay.plannedCheckOutAt < now ? now : stay.plannedCheckOutAt);
          if (stayStart < dateEnd && stayEnd > dateStart) {
            activeRoomsSet.add(stay.roomId);
          }
        }
        for (const r of allScopedRoomsForCounts) {
          countProjectedStatus(
            this.classifyProjectedStatus({
              physicalStatus: r.status,
              hasActiveStay: activeRoomsSet.has(r.id),
              hasReservation:
                allReservationRoomIdsForCounts.has(r.id) ||
                allReservedStayRoomIdsForCounts.has(r.id),
              activeBlockKind: allBlockKindByRoomIdForCounts.get(r.id) ?? null,
              isViewingTodayOrPast,
            }),
          );
        }
      } else {
        for (const item of items) {
          countProjectedStatus((item.projectedStatus as RoomStatus) ?? item.status);
        }
      }

      return {
        total,
        items,
        floors: [...uniqueFloors].sort((a, b) => a.localeCompare(b)),
        types: [...uniqueTypes].sort((a, b) => a.localeCompare(b)),
        totalAvailable: byStatus.available,
        byStatus,
      };
    }

    const sortBy = projectionOptions?.sortBy ?? "roomNumber";
    const sortDirection = projectionOptions?.sortDirection ?? "asc";
    const orderBy =
      sortBy === "roomNumber"
        ? [{ roomNumber: sortDirection }]
        : [{ [sortBy]: sortDirection }, { roomNumber: "asc" as const }];
    let timezone = projectionOptions?.timezone;
    if (!timezone && this.prisma.hotel?.findUnique) {
      const hotel = await this.prisma.hotel.findUnique({
        where: { id: hotelId },
        select: { timezone: true },
      });
      timezone = hotel?.timezone ?? undefined;
    }
    const now = new Date();
    const { end: todayEnd } = getBusinessDateRange(todayYmd(timezone), timezone);
    const reservationWindow = {
      plannedCheckInAt: { lt: todayEnd },
      plannedCheckOutAt: { gt: now },
    };
    const activeReservationWhere = {
      status: { in: ACTIVE_RESERVATION_STATUSES },
      ...reservationWindow,
    };
    const reservedStayWhere = { status: GuestStayStatus.RESERVED, ...reservationWindow };
    const [total, rows, allFloors, allTypes, availableCount, projectedReservedCount, statusRows] =
      await Promise.all([
        this.prisma.room.count({ where }),
        this.prisma.room.findMany({
          where,
          include: roomListInclude,
          orderBy,
          skip,
          take,
        }),
        this.prisma.room.findMany({
          where: scopedBaseWhere,
          select: { floor: true },
          distinct: ["floor"],
        }),
        this.prisma.room.findMany({
          where: scopedBaseWhere,
          select: { type: true },
          distinct: ["type"],
        }),
        this.prisma.room.count({
          where: {
            ...scopedBaseWhere,
            status: RoomStatus.AVAILABLE,
            reservations: { none: activeReservationWhere },
            guestStays: {
              none: {
                OR: [
                  {
                    status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
                    checkedOutAt: null,
                  },
                  reservedStayWhere,
                ],
              },
            },
          },
        }),
        this.prisma.room.count({
          where: {
            ...scopedBaseWhere,
            status: RoomStatus.AVAILABLE,
            OR: [
              { reservations: { some: activeReservationWhere } },
              { guestStays: { some: reservedStayWhere } },
            ],
          },
        }),
        this.prisma.room.groupBy({
          by: ["status"],
          where: scopedBaseWhere,
          _count: { _all: true },
        }),
      ]);

    const uniqueFloors = allFloors.map((f) => f.floor).filter((f): f is string => Boolean(f));
    const uniqueTypes = allTypes.map((t) => t.type).filter((t): t is string => Boolean(t));
    const items = await this.withActiveGuestDeviceCounts(this.prisma, rows);

    const roomIds = items.map((i) => i.id);
    const reservationsByRoomId = new Map<string, any>();
    const reservedStaysByRoomId = new Map<string, any>();
    const upcomingByRoomId = new Map<string, any>();

    if (roomIds.length > 0) {
      const [reservations, reservedStays, upcomingReservations] = await Promise.all([
        this.prisma.reservation?.findMany
          ? this.prisma.reservation.findMany({
              where: {
                hotelId,
                roomId: { in: roomIds },
                ...activeReservationWhere,
              },
              select: {
                id: true,
                hotelId: true,
                roomId: true,
                roomTypeSnapshot: true,
                reservationCode: true,
                externalBookingCode: true,
                groupCode: true,
                guestDisplayName: true,
                guestPhone: true,
                status: true,
                plannedCheckInAt: true,
                plannedCheckOutAt: true,
                nightlyRateSnapshot: true,
                assignedAt: true,
                assignedByUserId: true,
                checkedInAt: true,
                createdAt: true,
                updatedAt: true,
              },
              orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "desc" }, { id: "asc" }],
            })
          : Promise.resolve([]),
        this.prisma.guestStay?.findMany
          ? this.prisma.guestStay.findMany({
              where: {
                hotelId,
                roomId: { in: roomIds },
                ...reservedStayWhere,
              },
              select: {
                id: true,
                hotelId: true,
                roomId: true,
                reservationCode: true,
                guestDisplayName: true,
                guestPhone: true,
                guestIdentityNumber: true,
                guestDateOfBirth: true,
                guestGender: true,
                guestNationality: true,
                guestResidencePlace: true,
                status: true,
                plannedCheckInAt: true,
                plannedCheckOutAt: true,
                nightlyRateSnapshot: true,
                checkedInAt: true,
                activatedAt: true,
                checkedOutAt: true,
                accessCodeExpiresAt: true,
                createdAt: true,
                updatedAt: true,
                occupants: {
                  orderBy: { createdAt: "asc" },
                },
              },
              orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "desc" }, { id: "asc" }],
            })
          : Promise.resolve([]),
        this.prisma.reservation?.findMany
          ? this.prisma.reservation.findMany({
              where: {
                hotelId,
                roomId: { in: roomIds },
                status: { in: ACTIVE_RESERVATION_STATUSES },
                plannedCheckInAt: { gt: now },
              },
              distinct: ["roomId"],
              select: {
                id: true,
                hotelId: true,
                roomId: true,
                roomTypeSnapshot: true,
                reservationCode: true,
                externalBookingCode: true,
                groupCode: true,
                guestDisplayName: true,
                guestPhone: true,
                status: true,
                plannedCheckInAt: true,
                plannedCheckOutAt: true,
                nightlyRateSnapshot: true,
                assignedAt: true,
                assignedByUserId: true,
                checkedInAt: true,
                createdAt: true,
                updatedAt: true,
              },
              orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "desc" }, { id: "asc" }],
            })
          : Promise.resolve([]),
      ]);

      for (const r of reservations) {
        if (r.roomId && !reservationsByRoomId.has(r.roomId)) {
          reservationsByRoomId.set(r.roomId, r);
        }
      }
      for (const s of reservedStays) {
        if (!reservedStaysByRoomId.has(s.roomId)) {
          reservedStaysByRoomId.set(s.roomId, s);
        }
      }
      for (const u of upcomingReservations) {
        if (u.roomId && !upcomingByRoomId.has(u.roomId)) {
          upcomingByRoomId.set(u.roomId, u);
        }
      }
    }

    for (const item of items) {
      item.physicalStatus = item.status;
      item.projectedStatus = item.status;
      item.projectedBlock = null;
      item.businessDate = null;
      item.maxOccupancy = (item as any).roomType?.maxOccupancy ?? null;
      item.zone = (item as any).zone ?? null;

      if (reservationsByRoomId.has(item.id)) {
        item.projectedReservation = {
          ...reservationsByRoomId.get(item.id),
          sourceType: "RESERVATION",
        };
        if (item.status === RoomStatus.AVAILABLE) {
          item.projectedStatus = RoomStatus.RESERVED;
        }
      } else if (reservedStaysByRoomId.has(item.id)) {
        item.projectedReservation = {
          ...reservedStaysByRoomId.get(item.id),
          sourceType: "STAY",
        };
        if (item.status === RoomStatus.AVAILABLE) {
          item.projectedStatus = RoomStatus.RESERVED;
        }
      }

      if (upcomingByRoomId.has(item.id)) {
        item.upcomingReservation = {
          ...upcomingByRoomId.get(item.id),
          sourceType: "RESERVATION",
        };
      }

      let statusConflictCode: string | null = null;
      const activeStay = item.guestStays?.[0];
      const now = new Date();
      const isOverdue =
        activeStay &&
        !activeStay.checkedOutAt &&
        activeStay.plannedCheckOutAt &&
        new Date(activeStay.plannedCheckOutAt).getTime() < now.getTime() &&
        ACTIVE_IN_HOUSE_STAY_STATUSES.includes(activeStay.status);

      if (isOverdue) {
        statusConflictCode = "OVERDUE_STAY_CONFLICT";
      } else if (
        (item.status === RoomStatus.MAINTENANCE ||
          item.status === RoomStatus.BLOCKED ||
          item.status === RoomStatus.OUT_OF_SERVICE) &&
        (activeStay || item.projectedReservation)
      ) {
        statusConflictCode = "NON_SELLABLE_OCCUPIED_CONFLICT";
      } else if (item.status === RoomStatus.AVAILABLE && activeStay) {
        statusConflictCode = "AVAILABLE_WITH_ACTIVE_STAY_CONFLICT";
      } else if (item.status === RoomStatus.OCCUPIED && !activeStay && !item.projectedStay) {
        statusConflictCode = "OCCUPIED_WITHOUT_ACTIVE_STAY_CONFLICT";
      }
      item.statusConflictCode = statusConflictCode;
    }

    const byStatus = {
      available: availableCount,
      occupied: 0,
      reserved: projectedReservedCount,
      processing: 0,
      maintenance: 0,
      blocked: 0,
    };
    for (const row of statusRows) {
      if (row.status === RoomStatus.OCCUPIED) {
        byStatus.occupied += row._count._all;
      } else if (row.status === RoomStatus.RESERVED) {
        byStatus.reserved += row._count._all;
      } else if (row.status === RoomStatus.PROCESSING) {
        byStatus.processing += row._count._all;
      } else if (
        row.status === RoomStatus.MAINTENANCE ||
        row.status === RoomStatus.OUT_OF_SERVICE
      ) {
        byStatus.maintenance += row._count._all;
      } else if (row.status === RoomStatus.BLOCKED) {
        byStatus.blocked += row._count._all;
      }
    }
    return {
      total,
      items,
      floors: [...uniqueFloors].sort((a, b) => a.localeCompare(b)),
      types: [...uniqueTypes].sort((a, b) => a.localeCompare(b)),
      totalAvailable: availableCount,
      byStatus,
    };
  }

  async findPriorityAlertInputs(
    hotelId: string,
    options: {
      allowedRoomId?: string | null;
      allowedRoomIds?: string[] | null;
      todayEnd: Date;
    },
  ) {
    const roomFilter: Prisma.RoomWhereInput =
      options.allowedRoomId !== undefined && options.allowedRoomId !== null
        ? { id: options.allowedRoomId }
        : options.allowedRoomIds !== undefined && options.allowedRoomIds !== null
          ? { id: { in: options.allowedRoomIds } }
          : {};
    const roomIdFilter =
      options.allowedRoomId !== undefined && options.allowedRoomId !== null
        ? { roomId: options.allowedRoomId }
        : options.allowedRoomIds !== undefined && options.allowedRoomIds !== null
          ? { roomId: { in: options.allowedRoomIds } }
          : {};

    const [reservations, reservedStays, activeStays, operationalRooms] = await Promise.all([
      this.prisma.reservation.findMany({
        where: {
          hotelId,
          ...roomIdFilter,
          status: { in: ACTIVE_RESERVATION_STATUSES },
          plannedCheckInAt: { lt: options.todayEnd },
        },
        select: {
          id: true,
          hotelId: true,
          roomId: true,
          roomTypeSnapshot: true,
          reservationCode: true,
          externalBookingCode: true,
          bookingChannel: true,
          groupCode: true,
          guestDisplayName: true,
          guestPhone: true,
          guestCount: true,
          status: true,
          plannedCheckInAt: true,
          plannedCheckOutAt: true,
          createdAt: true,
          room: {
            select: {
              id: true,
              roomNumber: true,
              floor: true,
              zone: true,
              type: true,
              status: true,
              updatedAt: true,
            },
          },
        },
        orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.guestStay.findMany({
        where: {
          hotelId,
          ...roomIdFilter,
          status: GuestStayStatus.RESERVED,
          reservationId: null,
          plannedCheckInAt: { lt: options.todayEnd },
        },
        select: {
          id: true,
          hotelId: true,
          roomId: true,
          reservationCode: true,
          guestDisplayName: true,
          guestPhone: true,
          status: true,
          plannedCheckInAt: true,
          plannedCheckOutAt: true,
          createdAt: true,
          room: {
            select: {
              id: true,
              roomNumber: true,
              floor: true,
              zone: true,
              type: true,
              status: true,
              updatedAt: true,
            },
          },
        },
        orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.guestStay.findMany({
        where: {
          hotelId,
          ...roomIdFilter,
          status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
          checkedOutAt: null,
          OR: [
            { plannedCheckOutAt: { lt: options.todayEnd } },
            { room: { status: { in: NON_SELLABLE_ROOM_STATUSES } } },
          ],
        },
        select: {
          id: true,
          hotelId: true,
          roomId: true,
          reservationCode: true,
          guestDisplayName: true,
          guestPhone: true,
          status: true,
          plannedCheckInAt: true,
          plannedCheckOutAt: true,
          checkedInAt: true,
          reservation: { select: { id: true, groupCode: true } },
          room: {
            select: {
              id: true,
              roomNumber: true,
              floor: true,
              zone: true,
              type: true,
              status: true,
              updatedAt: true,
            },
          },
        },
        orderBy: [{ plannedCheckOutAt: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.room.findMany({
        where: {
          hotelId,
          ...roomFilter,
          status: { in: [RoomStatus.PROCESSING, ...NON_SELLABLE_ROOM_STATUSES] },
        },
        select: {
          id: true,
          roomNumber: true,
          floor: true,
          zone: true,
          type: true,
          status: true,
          updatedAt: true,
        },
        orderBy: [{ roomNumber: "asc" }],
      }),
    ]);

    return { reservations, reservedStays, activeStays, operationalRooms };
  }

  async confirmRoomReady(hotelId: string, roomId: string, expectedUpdatedAt?: Date) {
    const completedHousekeepingTasks: any[] = [];
    const result = await this.prisma.$transaction(async (tx) => {
      const room = await tx.room.findFirst({
        where: { id: roomId, hotelId },
        select: { id: true, roomNumber: true, status: true, updatedAt: true },
      });

      if (!room) {
        throw new NotFoundException("Không tìm thấy phòng");
      }

      if (expectedUpdatedAt && room.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
        throw new ConflictException("Thông tin phòng đã thay đổi, vui lòng tải lại");
      }

      if (room.status === RoomStatus.AVAILABLE) {
        const updatedRoom = await tx.room.findUniqueOrThrow({
          where: { id: roomId },
          include: roomListInclude,
        });
        return (await this.withActiveGuestDeviceCounts(tx, [updatedRoom]))[0] ?? null;
      }

      if (room.status !== RoomStatus.PROCESSING) {
        throw new ConflictException(
          "Chỉ có thể xác nhận sẵn sàng cho phòng đang ở trạng thái CHỜ DỌN (PROCESSING)",
        );
      }

      const updated = await tx.room.updateMany({
        where: {
          id: roomId,
          hotelId,
          status: RoomStatus.PROCESSING,
          updatedAt: expectedUpdatedAt ?? room.updatedAt,
        },
        data: {
          status: RoomStatus.AVAILABLE,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException(
          "Trạng thái phòng đã thay đổi hoặc đang được xử lý bởi yêu cầu khác",
        );
      }

      if (typeof tx.housekeepingTask?.updateMany === "function") {
        const now = new Date();
        const activeTasks = await tx.housekeepingTask.findMany({
          where: {
            hotelId,
            roomId,
            status: {
              in: [
                HousekeepingTaskStatus.QUEUED,
                HousekeepingTaskStatus.CLAIMED,
                HousekeepingTaskStatus.IN_PROGRESS,
                HousekeepingTaskStatus.BLOCKED,
              ],
            },
          },
          select: {
            id: true,
            status: true,
            version: true,
            priority: true,
            assignedToUserId: true,
            createdAt: true,
            updatedAt: true,
          },
        });

        if (activeTasks.some((task) => task.status === HousekeepingTaskStatus.BLOCKED)) {
          throw new ConflictException(
            "Công việc đang tạm dừng. Vui lòng mở lại trước khi hoàn tất.",
          );
        }

        if (activeTasks.length > 0) {
          for (const task of activeTasks) {
            const taskUpdate = await tx.housekeepingTask.updateMany({
              where: { id: task.id, hotelId, roomId, status: task.status, version: task.version },
              data: {
                status: HousekeepingTaskStatus.COMPLETED,
                completedAt: now,
                version: { increment: 1 },
              },
            });
            if (taskUpdate.count !== 1) {
              throw new ConflictException("Công việc dọn phòng đã thay đổi, vui lòng tải lại");
            }
          }
          completedHousekeepingTasks.push(
            ...activeTasks.map((task) => ({ ...task, updatedAt: now })),
          );

          if (typeof tx.housekeepingTaskHistory?.createMany === "function") {
            await tx.housekeepingTaskHistory.createMany({
              data: activeTasks.map((t) => ({
                taskId: t.id,
                fromStatus: t.status,
                toStatus: HousekeepingTaskStatus.COMPLETED,
                reason: "ROOM_READY_CONFIRMED",
              })),
            });
          }
        }
      }

      const updatedRoom = await tx.room.findUniqueOrThrow({
        where: { id: roomId },
        include: roomListInclude,
      });

      return (await this.withActiveGuestDeviceCounts(tx, [updatedRoom]))[0] ?? null;
    });

    for (const task of completedHousekeepingTasks) {
      emitHousekeepingTaskRealtime(() =>
        RequestRealtimeEmitter.emitHousekeepingTaskCompleted({
          hotelId,
          taskId: task.id,
          roomId,
          roomNumber: result?.roomNumber ?? null,
          status: HousekeepingTaskStatus.COMPLETED,
          previousStatus: task.status,
          priority: task.priority ?? null,
          assignedStaffId: task.assignedToUserId ?? null,
          reason: "ROOM_READY_CONFIRMED",
          createdAt: task.createdAt ?? null,
          updatedAt: task.updatedAt ?? null,
        }),
      );
    }

    return result;
  }

  async updateRoomInHotel(
    hotelId: string,
    roomId: string,
    data: Prisma.RoomUpdateInput,
    expected?: { status: RoomStatus; updatedAt: Date },
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (expected) {
        const updated = await tx.room.updateMany({
          where: {
            id: roomId,
            hotelId,
            status: expected.status,
            updatedAt: expected.updatedAt,
          },
          data,
        });
        if (updated.count !== 1) {
          const current = tx.room?.findFirst
            ? await tx.room.findFirst({
                where: { id: roomId, hotelId },
                include: roomListInclude,
              })
            : null;
          if (current && data.status && current.status === data.status) {
            return (await this.withActiveGuestDeviceCounts(tx, [current]))[0] ?? null;
          }
          throw new ConflictException(
            "Trạng thái phòng đã thay đổi. Vui lòng tải lại trước khi thao tác.",
          );
        }
        const updatedRoom = await tx.room.findUniqueOrThrow({
          where: { id: roomId },
          include: roomListInclude,
        });
        return (await this.withActiveGuestDeviceCounts(tx, [updatedRoom]))[0] ?? null;
      }

      const room = await tx.room.findFirst({
        where: { id: roomId, hotelId },
        select: { id: true },
      });

      if (!room) {
        return null;
      }

      const updatedRoom = await tx.room.update({
        where: { id: room.id },
        data,
        include: roomListInclude,
      });
      return (await this.withActiveGuestDeviceCounts(tx, [updatedRoom]))[0] ?? null;
    });
  }

  private async withActiveGuestDeviceCounts(
    tx: Pick<Prisma.TransactionClient, "guestSession">,
    rooms: Prisma.RoomGetPayload<{ include: typeof roomListInclude }>[],
  ): Promise<RoomListRow[]> {
    const activeStayIds = rooms
      .map((room) => room.guestStays[0]?.id)
      .filter((stayId): stayId is string => Boolean(stayId));

    let countByStayId: ReadonlyMap<string, number> = new Map<string, number>();
    if (activeStayIds.length > 0 && tx.guestSession?.findMany) {
      const sessions = await tx.guestSession.findMany({
        where: {
          stayId: { in: activeStayIds },
          status: { in: [GuestSessionStatus.ACTIVE, GuestSessionStatus.IDLE] },
          closedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: {
          id: true,
          stayId: true,
          deviceFingerprintHash: true,
          ipHash: true,
          userAgent: true,
        },
      });
      countByStayId = countDistinctGuestDevicesByStay(sessions);
    }

    return rooms.map((room) => {
      const activeStay = room.guestStays[0];
      const now = new Date();
      const isOverdue =
        activeStay &&
        !activeStay.checkedOutAt &&
        activeStay.plannedCheckOutAt &&
        new Date(activeStay.plannedCheckOutAt).getTime() < now.getTime() &&
        (activeStay.status === GuestStayStatus.ACTIVE ||
          activeStay.status === GuestStayStatus.CHECKED_IN ||
          activeStay.status === GuestStayStatus.CHECKOUT_PENDING);

      let statusConflictCode: string | null = null;
      if (isOverdue) {
        statusConflictCode = "OVERDUE_STAY_CONFLICT";
      } else if (
        (room.status === RoomStatus.MAINTENANCE ||
          room.status === RoomStatus.BLOCKED ||
          room.status === RoomStatus.OUT_OF_SERVICE) &&
        activeStay
      ) {
        statusConflictCode = "NON_SELLABLE_OCCUPIED_CONFLICT";
      } else if (room.status === RoomStatus.AVAILABLE && activeStay) {
        statusConflictCode = "AVAILABLE_WITH_ACTIVE_STAY_CONFLICT";
      } else if (room.status === RoomStatus.OCCUPIED && !activeStay) {
        statusConflictCode = "OCCUPIED_WITHOUT_ACTIVE_STAY_CONFLICT";
      }

      return {
        ...room,
        physicalStatus: (room as any).physicalStatus ?? room.status,
        projectedStatus: (room as any).projectedStatus ?? room.status,
        statusConflictCode: (room as any).statusConflictCode ?? statusConflictCode,
        zone: (room as any).zone ?? null,
        maxOccupancy: (room as any).roomType?.maxOccupancy ?? null,
        activeGuestDeviceCount: countByStayId.get(room.guestStays[0]?.id ?? "") ?? 0,
      };
    });
  }

  async findRoomInHotel(hotelId: string, roomId: string) {
    const room = await this.prisma.room.findFirst({
      where: { id: roomId, hotelId },
      include: roomListInclude,
    });
    if (!room) return null;
    return (await this.withActiveGuestDeviceCounts(this.prisma, [room]))[0] ?? null;
  }

  async findActiveFutureReservationsForRoom(hotelId: string, roomId: string, now = new Date()) {
    if (typeof this.prisma.reservation?.findFirst !== "function") {
      return null;
    }
    return this.prisma.reservation.findFirst({
      where: {
        hotelId,
        roomId,
        status: { in: ACTIVE_RESERVATION_STATUSES },
        plannedCheckOutAt: { gt: now },
      },
      orderBy: [{ plannedCheckInAt: "asc" }],
      select: {
        id: true,
        reservationCode: true,
        guestDisplayName: true,
        plannedCheckInAt: true,
        plannedCheckOutAt: true,
      },
    });
  }

  async listActiveRoomBlocks(hotelId: string, roomId: string, range?: { from?: Date; to?: Date }) {
    if (typeof (this.prisma as any).roomBlock?.findMany !== "function") {
      return [];
    }
    return this.prisma.roomBlock.findMany({
      where: {
        hotelId,
        roomId,
        releasedAt: null,
        ...(range?.to ? { startAt: { lt: range.to } } : {}),
        ...(range?.from ? { endAt: { gt: range.from } } : {}),
      },
      orderBy: [{ startAt: "asc" }, { createdAt: "asc" }],
    });
  }

  async createRoomBlock(input: {
    hotelId: string;
    roomId: string;
    kind: RoomBlockKind;
    startAt: Date;
    endAt: Date;
    reason?: string | null;
    actorUserId: string;
    timezone?: string | null;
  }) {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        if (input.endAt <= input.startAt) {
          throw new BadRequestException("Thời điểm kết thúc phải sau thời điểm bắt đầu");
        }

        await lockHotelRoomForUpdate(tx, input.hotelId, input.roomId);

        const room = await tx.room.findFirst({
          where: { id: input.roomId, hotelId: input.hotelId },
          select: { id: true, hotelId: true, roomTypeId: true },
        });
        if (!room) {
          throw new NotFoundException("Không tìm thấy phòng");
        }

        if (typeof tx.guestStay?.findFirst === "function") {
          const overlappingStay = await tx.guestStay.findFirst({
            where: {
              hotelId: input.hotelId,
              roomId: input.roomId,
              status: { in: ACTIVE_STAY_STATUSES },
              checkedOutAt: null,
              plannedCheckInAt: { lt: input.endAt },
              plannedCheckOutAt: { gt: input.startAt },
            },
            select: { id: true },
          });
          if (overlappingStay) {
            throw new ConflictException(
              "Không thể khóa/bảo trì phòng vì trùng với lượt khách đang lưu trú trong khoảng thời gian này",
            );
          }
        }

        if (typeof tx.reservation?.findFirst === "function") {
          const overlappingReservation = await tx.reservation.findFirst({
            where: {
              hotelId: input.hotelId,
              roomId: input.roomId,
              status: { in: ACTIVE_RESERVATION_STATUSES },
              plannedCheckInAt: { lt: input.endAt },
              plannedCheckOutAt: { gt: input.startAt },
            },
            select: {
              id: true,
              reservationCode: true,
              guestDisplayName: true,
              plannedCheckInAt: true,
              plannedCheckOutAt: true,
            },
            orderBy: [{ plannedCheckInAt: "asc" }],
          });
          if (overlappingReservation) {
            const tz = resolveTimeZone(input.timezone);
            const fromYmd = toYmd(new Date(overlappingReservation.plannedCheckInAt), tz);
            const toYmdStr = toYmd(new Date(overlappingReservation.plannedCheckOutAt), tz);
            throw new ConflictException(
              `Không thể khóa/bảo trì phòng vì trùng với đơn đặt trước ${overlappingReservation.reservationCode} (${overlappingReservation.guestDisplayName}, từ ${fromYmd} đến ${toYmdStr})`,
            );
          }
        }

        if (typeof (tx as any).directBookingHoldRoom?.findFirst === "function") {
          const overlappingHold = await (tx as any).directBookingHoldRoom.findFirst({
            where: {
              roomId: input.roomId,
              hold: {
                hotelId: input.hotelId,
                status: "PENDING",
                expiresAt: { gt: new Date() },
                checkInAt: { lt: input.endAt },
                checkOutAt: { gt: input.startAt },
              },
            },
            select: { holdCode: true },
          });
          if (overlappingHold) {
            throw new ConflictException(
              `Không thể khóa/bảo trì phòng vì đang có giữ chỗ chờ thanh toán cọc (${overlappingHold.holdCode}) trong khoảng thời gian này`,
            );
          }
        }

        const overlappingBlock = await findOverlappingRoomBlock(tx, {
          hotelId: input.hotelId,
          roomId: input.roomId,
          checkInAt: input.startAt,
          checkOutAt: input.endAt,
        });
        if (overlappingBlock) {
          throw new ConflictException(
            "Phòng đã có lịch khóa hoặc bảo trì trùng khoảng thời gian này",
          );
        }

        await assertRoomTypeCapacityForUnassignedReservations(tx, {
          hotelId: input.hotelId,
          roomId: input.roomId,
          roomTypeId: room.roomTypeId,
          checkInAt: input.startAt,
          checkOutAt: input.endAt,
          errorMessage:
            "Không thể khóa/bảo trì phòng vì hạng phòng này đang có đơn đặt trước chưa gán số phòng cần giữ chỗ trong khoảng thời gian đã chọn",
        });

        return tx.roomBlock.create({
          data: {
            hotelId: input.hotelId,
            roomId: input.roomId,
            kind: input.kind,
            startAt: input.startAt,
            endAt: input.endAt,
            reason: input.reason ?? null,
            createdByUserId: input.actorUserId,
          },
        });
      },
      "ROOM_BLOCK_CONCURRENCY_CONFLICT",
    );
  }

  async releaseRoomBlock(hotelId: string, roomId: string, blockId: string, actorUserId: string) {
    const existing = await this.prisma.roomBlock.findFirst({
      where: {
        id: blockId,
        hotelId,
        roomId,
        releasedAt: null,
      },
    });
    if (!existing) {
      return null;
    }

    return this.prisma.roomBlock.update({
      where: { id: existing.id },
      data: {
        releasedAt: new Date(),
        releasedByUserId: actorUserId,
      },
    });
  }

  async createStay(input: {
    hotelId: string;
    roomId: string;
    guestDisplayName: string;
    guestPhone?: string;
    guestIdentityNumber?: string;
    guestDateOfBirth?: string;
    guestGender?: string;
    guestNationality?: string;
    guestResidencePlace?: string;
    plannedCheckInAt: Date;
    plannedCheckOutAt: Date;
    billingMode?: "NIGHTLY" | "HOURLY";
    hourlyDurationHours?: number | null;
    nightlyRateSnapshot?: Prisma.Decimal | number | string | null;
    createdByUserId: string;
    tenantId: string;
    occupants?: Array<{
      fullName: string;
      phone?: string;
      identityNumber?: string;
      dateOfBirth?: string;
      gender?: string;
      nationality?: string;
      residencePlace?: string;
      isPrimary?: boolean;
    }>;
    reservationCode?: string;
    generateReservationCode: (tx: Prisma.TransactionClient) => Promise<string>;
    generateFolioNumber: (tx: Prisma.TransactionClient) => Promise<string>;
  }) {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        if (input.plannedCheckOutAt <= input.plannedCheckInAt) {
          throw new BadRequestException("Thời gian check-out phải sau thời gian check-in");
        }

        await lockHotelRoomForUpdate(tx, input.hotelId, input.roomId);

        const room = await tx.room.findFirst({
          where: { id: input.roomId, hotelId: input.hotelId },
          select: {
            id: true,
            status: true,
            price: true,
            roomTypeId: true,
            roomType: { select: { id: true, maxOccupancy: true } },
          },
        });

        if (!room) {
          throw new NotFoundException("Không tìm thấy phòng");
        }

        if (NON_SELLABLE_ROOM_STATUSES.includes(room.status)) {
          throw new ConflictException("Phòng đang bảo trì hoặc tạm khóa");
        }

        const primaryName = input.guestDisplayName.trim();
        const rawExtraOccupants = (input.occupants ?? []).filter(
          (occ) =>
            occ.fullName.trim() &&
            !(
              occ.fullName.trim() === primaryName &&
              (!occ.identityNumber?.trim() ||
                occ.identityNumber?.trim() === (input.guestIdentityNumber?.trim() ?? ""))
            ),
        );
        const totalOccupants = 1 + rawExtraOccupants.length;
        const roomCapacity = (room as any)?.roomType?.maxOccupancy;
        if (roomCapacity != null && totalOccupants > roomCapacity) {
          throw new ConflictException("ROOM_CAPACITY_OVERFLOW");
        }

        if (typeof tx.guestStay?.findFirst === "function") {
          const overlappingStay = await tx.guestStay.findFirst({
            where: {
              hotelId: input.hotelId,
              roomId: input.roomId,
              status: { in: ACTIVE_STAY_STATUSES },
              checkedOutAt: null,
              plannedCheckInAt: { lt: input.plannedCheckOutAt },
              plannedCheckOutAt: { gt: input.plannedCheckInAt },
            },
            select: { id: true },
          });
          if (overlappingStay) {
            throw new ConflictException(
              "Phòng đã có khách lưu trú hoặc đặt giữ chỗ trùng thời gian",
            );
          }
        }

        if (typeof tx.reservation?.findFirst === "function") {
          const overlappingReservation = await tx.reservation.findFirst({
            where: {
              hotelId: input.hotelId,
              roomId: input.roomId,
              status: { in: ACTIVE_RESERVATION_STATUSES },
              plannedCheckInAt: { lt: input.plannedCheckOutAt },
              plannedCheckOutAt: { gt: input.plannedCheckInAt },
            },
            select: { id: true },
          });
          if (overlappingReservation) {
            throw new ConflictException("Phòng đã có đặt trước trùng trong khoảng thời gian này");
          }
        }

        if (typeof (tx as any).directBookingHoldRoom?.findFirst === "function") {
          const overlappingHold = await (tx as any).directBookingHoldRoom.findFirst({
            where: {
              roomId: input.roomId,
              hold: {
                hotelId: input.hotelId,
                status: "PENDING",
                expiresAt: { gt: new Date() },
                checkInAt: { lt: input.plannedCheckOutAt },
                checkOutAt: { gt: input.plannedCheckInAt },
              },
            },
            select: { holdCode: true },
          });
          if (overlappingHold) {
            throw new ConflictException(
              "Phòng đang được giữ chỗ chờ thanh toán cọc trực tuyến trong khoảng thời gian này",
            );
          }
        }

        const overlappingBlock = await findOverlappingRoomBlock(tx, {
          hotelId: input.hotelId,
          roomId: input.roomId,
          checkInAt: input.plannedCheckInAt,
          checkOutAt: input.plannedCheckOutAt,
        });
        if (overlappingBlock) {
          throw new ConflictException(
            "Phòng đang có lịch khóa hoặc bảo trì trong khoảng thời gian này",
          );
        }

        await assertRoomTypeCapacityForUnassignedReservations(tx, {
          hotelId: input.hotelId,
          roomId: input.roomId,
          roomTypeId: room.roomTypeId,
          checkInAt: input.plannedCheckInAt,
          checkOutAt: input.plannedCheckOutAt,
        });

        const now = new Date();
        const isFuture = input.plannedCheckInAt > now;
        if (!isFuture && tx.room?.updateMany) {
          const reservedRoom = await tx.room.updateMany({
            where: { id: input.roomId, hotelId: input.hotelId, status: RoomStatus.AVAILABLE },
            data: { status: RoomStatus.RESERVED },
          });
          if (reservedRoom.count !== 1) {
            throw new ConflictException("Phòng đã thay đổi trạng thái trong lúc đặt giữ chỗ");
          }
        }

        const reservationCode =
          input.reservationCode?.trim() || (await input.generateReservationCode(tx));
        const appliedNightlyRate =
          input.nightlyRateSnapshot !== undefined ? input.nightlyRateSnapshot : room.price;
        const stay = await tx.guestStay.create({
          data: {
            hotelId: input.hotelId,
            roomId: input.roomId,
            reservationCode,
            guestDisplayName: input.guestDisplayName,
            guestPhone: input.guestPhone,
            guestIdentityNumber: input.guestIdentityNumber,
            guestDateOfBirth: input.guestDateOfBirth,
            guestGender: input.guestGender,
            guestNationality: input.guestNationality,
            guestResidencePlace: input.guestResidencePlace,
            plannedCheckInAt: input.plannedCheckInAt,
            plannedCheckOutAt: input.plannedCheckOutAt,
            billingMode: input.billingMode ?? "NIGHTLY",
            hourlyDurationHours:
              input.billingMode === "HOURLY" ? (input.hourlyDurationHours ?? null) : null,
            baseNightlyRateSnapshot: room.price,
            nightlyRateSnapshot: appliedNightlyRate,
            createdByUserId: input.createdByUserId,
            status: GuestStayStatus.RESERVED,
            occupants: {
              create: [
                {
                  hotelId: input.hotelId,
                  fullName: input.guestDisplayName.trim(),
                  phone: input.guestPhone,
                  identityNumber: input.guestIdentityNumber,
                  dateOfBirth: input.guestDateOfBirth,
                  gender: input.guestGender,
                  nationality: input.guestNationality,
                  residencePlace: input.guestResidencePlace,
                  citizenshipKind: inferCitizenshipKind({
                    identityNumber: input.guestIdentityNumber,
                    nationality: input.guestNationality,
                  }),
                  isPrimary: true,
                },
                ...(input.occupants ?? [])
                  .filter(
                    (occ) =>
                      occ.fullName.trim() &&
                      !(
                        occ.fullName.trim() === input.guestDisplayName.trim() &&
                        (!occ.identityNumber?.trim() ||
                          occ.identityNumber?.trim() === input.guestIdentityNumber?.trim())
                      ),
                  )
                  .map((occ) => ({
                    hotelId: input.hotelId,
                    fullName: occ.fullName.trim(),
                    phone: occ.phone?.trim(),
                    identityNumber: occ.identityNumber?.trim(),
                    dateOfBirth: occ.dateOfBirth?.trim(),
                    gender: occ.gender?.trim(),
                    nationality: occ.nationality?.trim(),
                    residencePlace: occ.residencePlace?.trim(),
                    citizenshipKind: inferCitizenshipKind(occ),
                    isPrimary: false,
                  })),
              ],
            },
          },
          include: {
            occupants: {
              orderBy: {
                createdAt: "asc",
              },
            },
          },
        });

        await this.createOpenFolioForStay(tx, {
          hotelId: input.hotelId,
          stayId: stay.id,
          roomId: input.roomId,
          createdByUserId: input.createdByUserId,
          generateFolioNumber: input.generateFolioNumber,
        });

        await this.createDomainEvent(tx, {
          eventType: "ROOM_RESERVED",
          aggregateType: "GuestStay",
          aggregateId: stay.id,
          hotelId: input.hotelId,
          tenantId: input.tenantId,
          payload: { stayId: stay.id, roomId: input.roomId },
        });

        return stay;
      },
      "STAY_RESERVATION_CONCURRENCY_CONFLICT",
    );
  }

  async findStayInHotel(hotelId: string, stayId: string) {
    return this.prisma.guestStay.findFirst({
      where: { id: stayId, hotelId },
      include: { occupants: { orderBy: { createdAt: "asc" } } },
    });
  }

  async findNextReservationInRoom(
    hotelId: string,
    roomId: string,
    afterDate: Date,
    beforeDate: Date,
  ) {
    return this.prisma.reservation.findFirst({
      where: {
        hotelId,
        roomId,
        status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.ARRIVAL_READY] },
        plannedCheckInAt: {
          gte: afterDate,
          lt: beforeDate,
        },
      },
      select: {
        id: true,
        guestDisplayName: true,
        plannedCheckInAt: true,
      },
    });
  }

  async findBlockingBillingFolio(hotelId: string, stayId: string) {
    return this.prisma.folio.findFirst({
      where: {
        hotelId,
        stayId,
        status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
      },
      select: { id: true, status: true, folioNumber: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  async checkInStay(input: {
    hotelId: string;
    stayId: string;
    roomId: string;
    accessCodeHash: string;
    accessCodeExpiresAt: Date;
    actorUserId: string;
    tenantId: string;
    generateFolioNumber: (tx: Prisma.TransactionClient) => Promise<string>;
  }) {
    const now = new Date();

    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await lockHotelRoomForUpdate(tx, input.hotelId, input.roomId);

        const stayForCheckIn = await tx.guestStay.findFirst({
          where: { id: input.stayId, hotelId: input.hotelId },
        });

        if (!stayForCheckIn) {
          throw new BadRequestException("Không tìm thấy lượt lưu trú");
        }

        if (
          stayForCheckIn.status !== GuestStayStatus.RESERVED &&
          stayForCheckIn.status !== GuestStayStatus.ACTIVE
        ) {
          throw new BadRequestException("Không thể check-in lượt lưu trú từ trạng thái hiện tại");
        }

        const room = await tx.room.findFirst({
          where: { id: input.roomId, hotelId: input.hotelId },
          select: { id: true, status: true, price: true },
        });

        if (!room) {
          throw new BadRequestException("Không tìm thấy phòng");
        }

        if (room.status !== RoomStatus.RESERVED && room.status !== RoomStatus.AVAILABLE) {
          throw new ConflictException("Phòng chưa sẵn sàng để check-in");
        }

        await assertRoomClearForCheckIn(tx, {
          hotelId: input.hotelId,
          roomId: input.roomId,
          checkInAt: stayForCheckIn.plannedCheckInAt,
          checkOutAt: stayForCheckIn.plannedCheckOutAt,
          excludeStayId: input.stayId,
          excludeReservationId: (stayForCheckIn as any).reservationId ?? undefined,
          conflictErrorMessage: "Phòng đang có lượt lưu trú hoặc công nợ chưa đóng",
          overlapErrorMessage: "Phòng đã có đặt phòng khác trùng khoảng thời gian lưu trú",
        });

        const qr = await findUsableRoomQr(
          tx,
          input.hotelId,
          input.roomId,
          now,
          "Phòng chưa có QR. Vui lòng tạo QR trước khi check-in.",
        );

        const guardedRoomUpdate = await tx.room.updateMany({
          where: {
            id: input.roomId,
            hotelId: input.hotelId,
            status: { in: [RoomStatus.AVAILABLE, RoomStatus.RESERVED] },
          },
          data: { status: RoomStatus.OCCUPIED },
        });

        if (guardedRoomUpdate.count !== 1) {
          throw new ConflictException("Phòng đang được check-in bởi yêu cầu khác");
        }

        const unclassifiedOccupants = await tx.guestStayOccupant.findMany({
          where: {
            hotelId: input.hotelId,
            stayId: input.stayId,
            citizenshipKind: null,
          },
          select: { id: true, identityNumber: true, nationality: true },
        });
        for (const occupant of unclassifiedOccupants) {
          const citizenshipKind = inferCitizenshipKind(occupant);
          if (citizenshipKind) {
            await tx.guestStayOccupant.update({
              where: { id: occupant.id },
              data: { citizenshipKind },
            });
          }
        }

        const stay = await tx.guestStay.update({
          where: { id: input.stayId },
          data: {
            status: GuestStayStatus.ACTIVE,
            checkedInAt: now,
            activatedAt: now,
            baseNightlyRateSnapshot:
              stayForCheckIn.baseNightlyRateSnapshot ??
              room.price ??
              stayForCheckIn.nightlyRateSnapshot,
            nightlyRateSnapshot: stayForCheckIn.nightlyRateSnapshot ?? room.price,
            accessCodeHash: input.accessCodeHash,
            accessCodeExpiresAt: input.accessCodeExpiresAt,
          },
          include: {
            occupants: {
              orderBy: {
                createdAt: "asc",
              },
            },
          },
        });

        await this.createOpenFolioForStay(tx, {
          hotelId: input.hotelId,
          stayId: stay.id,
          roomId: input.roomId,
          createdByUserId: input.actorUserId,
          generateFolioNumber: input.generateFolioNumber,
        });

        const activeQr = await activateRoomQr(tx, input.hotelId, input.roomId, qr.id, now);

        await this.createDomainEvent(tx, {
          eventType: "GUEST_CHECKED_IN",
          aggregateType: "GuestStay",
          aggregateId: stay.id,
          hotelId: input.hotelId,
          tenantId: input.tenantId,
          payload: { stayId: stay.id, roomId: input.roomId, actorUserId: input.actorUserId },
        });

        await this.createDomainEvent(tx, {
          eventType: "ROOM_QR_ACTIVATED",
          aggregateType: "RoomQRCode",
          aggregateId: activeQr.id,
          hotelId: input.hotelId,
          tenantId: input.tenantId,
          payload: { roomQrCodeId: activeQr.id, roomId: input.roomId, stayId: stay.id },
        });

        if (tx.auditLog?.create) {
          let tenantId: string | undefined = input.tenantId;
          if (!tenantId && tx.hotel?.findUnique) {
            const hotel = await tx.hotel.findUnique({
              where: { id: input.hotelId },
              select: { tenantId: true },
            });
            tenantId = hotel?.tenantId ?? undefined;
          }
          if (tenantId) {
            await tx.auditLog.create({
              data: {
                actorId: input.actorUserId,
                tenantId,
                action: "GUEST_CHECKED_IN",
                entityType: "GuestStay",
                entityId: stay.id,
                metadata: {
                  stayId: stay.id,
                  roomId: input.roomId,
                  checkedInAt: now.toISOString(),
                  actorUserId: input.actorUserId,
                },
              },
            });
          }
        }

        return { stay, roomQrCode: activeQr };
      },
      "STAY_CHECK_IN_CONCURRENCY_CONFLICT",
    );
  }

  async createAndCheckInStay(input: {
    hotelId: string;
    roomId: string;
    guestDisplayName: string;
    groupCode?: string;
    groupLeadGuestName?: string;
    groupLeadGuestPhone?: string;
    guestPhone?: string;
    guestIdentityNumber?: string;
    guestDateOfBirth?: string;
    guestGender?: string;
    guestNationality?: string;
    guestResidencePlace?: string;
    plannedCheckInAt: Date;
    plannedCheckOutAt: Date;
    billingMode?: "NIGHTLY" | "HOURLY";
    hourlyDurationHours?: number | null;
    nightlyRateSnapshot?: Prisma.Decimal | number | string | null;
    createdByUserId: string;
    accessCodeHash: string;
    accessCodeExpiresAt: Date;
    actorUserId: string;
    tenantId?: string;
    occupants?: Array<{
      fullName: string;
      phone?: string;
      identityNumber?: string;
      dateOfBirth?: string;
      gender?: string;
      nationality?: string;
      residencePlace?: string;
      isPrimary?: boolean;
    }>;
    reservationCode?: string;
    generateReservationCode: (tx: Prisma.TransactionClient) => Promise<string>;
    generateFolioNumber: (tx: Prisma.TransactionClient) => Promise<string>;
  }) {
    const now = new Date();

    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        if (!input.guestDisplayName.trim()) {
          throw new BadRequestException("Tên khách là bắt buộc để check-in");
        }

        if (input.plannedCheckOutAt <= input.plannedCheckInAt) {
          throw new BadRequestException("Thời gian check-out phải sau thời gian check-in");
        }

        await lockHotelRoomForUpdate(tx, input.hotelId, input.roomId);

        const room = await tx.room.findFirst({
          where: { id: input.roomId, hotelId: input.hotelId },
          select: {
            id: true,
            status: true,
            price: true,
            roomTypeId: true,
            roomType: { select: { id: true, maxOccupancy: true } },
          },
        });

        if (!room) {
          throw new BadRequestException("Không tìm thấy phòng");
        }

        if (room.status !== RoomStatus.AVAILABLE) {
          throw new ConflictException("Phòng không khả dụng để check-in");
        }

        const primaryName = input.guestDisplayName.trim();
        const rawExtraOccupants = (input.occupants ?? []).filter(
          (occ) =>
            occ.fullName.trim() &&
            !(
              occ.fullName.trim() === primaryName &&
              (!occ.identityNumber?.trim() ||
                occ.identityNumber?.trim() === (input.guestIdentityNumber?.trim() ?? ""))
            ),
        );
        const totalOccupants = 1 + rawExtraOccupants.length;
        const roomCapacity = (room as any)?.roomType?.maxOccupancy;
        if (roomCapacity != null && totalOccupants > roomCapacity) {
          throw new ConflictException("ROOM_CAPACITY_OVERFLOW");
        }

        await assertRoomClearForCheckIn(tx, {
          hotelId: input.hotelId,
          roomId: input.roomId,
          checkInAt: input.plannedCheckInAt,
          checkOutAt: input.plannedCheckOutAt,
          conflictErrorMessage: "Phòng đang có lượt lưu trú hoặc công nợ chưa đóng",
          overlapErrorMessage: "Phòng đã có đặt trước trong khoảng thời gian này",
        });

        if (typeof (tx as any).directBookingHoldRoom?.findFirst === "function") {
          const overlappingHold = await (tx as any).directBookingHoldRoom.findFirst({
            where: {
              roomId: input.roomId,
              hold: {
                hotelId: input.hotelId,
                status: "PENDING",
                expiresAt: { gt: now },
                checkInAt: { lt: input.plannedCheckOutAt },
                checkOutAt: { gt: input.plannedCheckInAt },
              },
            },
            select: { holdCode: true },
          });
          if (overlappingHold) {
            throw new ConflictException(
              "Phòng đang được giữ chỗ chờ thanh toán cọc trực tuyến trong khoảng thời gian này",
            );
          }
        }

        await assertRoomTypeCapacityForUnassignedReservations(tx, {
          hotelId: input.hotelId,
          roomId: input.roomId,
          roomTypeId: room.roomTypeId,
          checkInAt: input.plannedCheckInAt,
          checkOutAt: input.plannedCheckOutAt,
        });

        const qr = await findUsableRoomQr(
          tx,
          input.hotelId,
          input.roomId,
          now,
          "Phòng chưa có QR. Vui lòng tạo QR trước khi check-in.",
        );

        const guardedRoomUpdate = await tx.room.updateMany({
          where: {
            id: input.roomId,
            hotelId: input.hotelId,
            status: RoomStatus.AVAILABLE,
          },
          data: { status: RoomStatus.OCCUPIED },
        });

        if (guardedRoomUpdate.count !== 1) {
          throw new ConflictException("Phòng đang được check-in bởi yêu cầu khác");
        }

        const reservationCode =
          input.reservationCode?.trim() || (await input.generateReservationCode(tx));
        const appliedNightlyRate =
          input.nightlyRateSnapshot !== undefined ? input.nightlyRateSnapshot : room.price;
        const groupCode = input.groupCode?.trim() || null;
        let reservationId: string | undefined;

        if (groupCode && tx.reservationGroup?.upsert && tx.reservation?.create) {
          const groupLeadGuestName =
            input.groupLeadGuestName?.trim() || input.guestDisplayName.trim();
          const group = await tx.reservationGroup.upsert({
            where: {
              hotelId_groupCode: { hotelId: input.hotelId, groupCode },
            },
            update: {
              leadGuestName: groupLeadGuestName,
              leadGuestPhone: input.groupLeadGuestPhone?.trim() || input.guestPhone || null,
            },
            create: {
              hotelId: input.hotelId,
              groupCode,
              groupName: `Đoàn ${groupLeadGuestName}`,
              leadGuestName: groupLeadGuestName,
              leadGuestPhone: input.groupLeadGuestPhone?.trim() || input.guestPhone || null,
              sourceCategory: "DIRECT",
              createdByUserId: input.createdByUserId,
            },
          });

          const reservation = await tx.reservation.create({
            data: {
              hotelId: input.hotelId,
              roomId: input.roomId,
              roomTypeId: room.roomTypeId,
              reservationCode,
              groupCode,
              groupId: group.id,
              guestDisplayName: input.guestDisplayName.trim(),
              guestPhone: input.guestPhone,
              guestCount: totalOccupants,
              plannedCheckInAt: input.plannedCheckInAt,
              plannedCheckOutAt: input.plannedCheckOutAt,
              baseNightlyRateSnapshot: room.price,
              nightlyRateSnapshot: appliedNightlyRate,
              status: ReservationStatus.CHECKED_IN,
              assignedAt: now,
              assignedByUserId: input.createdByUserId,
              checkedInAt: now,
              checkedInByUserId: input.actorUserId,
              createdByUserId: input.createdByUserId,
            },
          });
          reservationId = reservation.id;
        }

        const stay = await tx.guestStay.create({
          data: {
            reservationId,
            hotelId: input.hotelId,
            roomId: input.roomId,
            reservationCode,
            guestDisplayName: input.guestDisplayName.trim(),
            guestPhone: input.guestPhone,
            guestIdentityNumber: input.guestIdentityNumber,
            guestDateOfBirth: input.guestDateOfBirth,
            guestGender: input.guestGender,
            guestNationality: input.guestNationality,
            guestResidencePlace: input.guestResidencePlace,
            plannedCheckInAt: input.plannedCheckInAt,
            plannedCheckOutAt: input.plannedCheckOutAt,
            billingMode: input.billingMode ?? "NIGHTLY",
            hourlyDurationHours:
              input.billingMode === "HOURLY" ? (input.hourlyDurationHours ?? null) : null,
            baseNightlyRateSnapshot: room.price,
            nightlyRateSnapshot: appliedNightlyRate,
            createdByUserId: input.createdByUserId,
            status: GuestStayStatus.ACTIVE,
            checkedInAt: now,
            activatedAt: now,
            accessCodeHash: input.accessCodeHash,
            accessCodeExpiresAt: input.accessCodeExpiresAt,
            occupants: {
              create: [
                {
                  hotelId: input.hotelId,
                  fullName: input.guestDisplayName.trim(),
                  phone: input.guestPhone,
                  identityNumber: input.guestIdentityNumber,
                  dateOfBirth: input.guestDateOfBirth,
                  gender: input.guestGender,
                  nationality: input.guestNationality,
                  residencePlace: input.guestResidencePlace,
                  citizenshipKind: inferCitizenshipKind({
                    identityNumber: input.guestIdentityNumber,
                    nationality: input.guestNationality,
                  }),
                  isPrimary: true,
                },
                ...(input.occupants ?? [])
                  .filter(
                    (occ) =>
                      occ.fullName.trim() &&
                      !(
                        occ.fullName.trim() === input.guestDisplayName.trim() &&
                        (!occ.identityNumber?.trim() ||
                          occ.identityNumber?.trim() === input.guestIdentityNumber?.trim())
                      ),
                  )
                  .map((occ) => ({
                    hotelId: input.hotelId,
                    fullName: occ.fullName.trim(),
                    phone: occ.phone?.trim(),
                    identityNumber: occ.identityNumber?.trim(),
                    dateOfBirth: occ.dateOfBirth?.trim(),
                    gender: occ.gender?.trim(),
                    nationality: occ.nationality?.trim(),
                    residencePlace: occ.residencePlace?.trim(),
                    citizenshipKind: inferCitizenshipKind(occ),
                    isPrimary: false,
                  })),
              ],
            },
          },
          include: {
            occupants: true,
          },
        });

        await this.createOpenFolioForStay(tx, {
          hotelId: input.hotelId,
          stayId: stay.id,
          roomId: input.roomId,
          createdByUserId: input.createdByUserId,
          generateFolioNumber: input.generateFolioNumber,
        });

        const activeQr = await activateRoomQr(tx, input.hotelId, input.roomId, qr.id, now);

        await this.createDomainEvent(tx, {
          eventType: "GUEST_CHECKED_IN",
          aggregateType: "GuestStay",
          aggregateId: stay.id,
          hotelId: input.hotelId,
          tenantId: input.tenantId,
          payload: { stayId: stay.id, roomId: input.roomId, actorUserId: input.actorUserId },
        });

        await this.createDomainEvent(tx, {
          eventType: "ROOM_QR_ACTIVATED",
          aggregateType: "RoomQRCode",
          aggregateId: activeQr.id,
          hotelId: input.hotelId,
          tenantId: input.tenantId,
          payload: { roomQrCodeId: activeQr.id, roomId: input.roomId, stayId: stay.id },
        });

        if (tx.auditLog?.create) {
          let tenantId: string | undefined = input.tenantId;
          if (!tenantId && tx.hotel?.findUnique) {
            const hotel = await tx.hotel.findUnique({
              where: { id: input.hotelId },
              select: { tenantId: true },
            });
            tenantId = hotel?.tenantId ?? undefined;
          }
          if (tenantId) {
            await tx.auditLog.create({
              data: {
                actorId: input.actorUserId,
                tenantId,
                action: "GUEST_CHECKED_IN",
                entityType: "GuestStay",
                entityId: stay.id,
                metadata: {
                  stayId: stay.id,
                  roomId: input.roomId,
                  checkedInAt: now.toISOString(),
                  actorUserId: input.actorUserId,
                },
              },
            });
          }
        }

        return { stay, roomQrCode: activeQr };
      },
      "WALK_IN_CHECK_IN_CONCURRENCY_CONFLICT",
    );
  }

  async updateStay(
    hotelId: string,
    stayId: string,
    input: {
      plannedCheckOutAt?: Date;
      guestDisplayName?: string;
      guestPhone?: string;
      nightlyRateSnapshot?: number;
      roomId?: string;
      previousRoomStatus?: "PROCESSING" | "AVAILABLE" | "BLOCKED";
      roomMovePricingMode?: "KEEP_CURRENT" | "APPLY_FROM_TODAY";
      newNightlyRate?: number;
      expectedUpdatedAt?: Date;
    },
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "GuestStay"
        WHERE id = ${stayId} AND "hotelId" = ${hotelId}
        FOR UPDATE
      `;
      const existingStay = await tx.guestStay.findFirst({
        where: { id: stayId, hotelId },
        include: { hotel: { select: { tenantId: true, timezone: true } } },
      });
      if (!existingStay) return null;

      if (
        input.expectedUpdatedAt &&
        existingStay.updatedAt &&
        existingStay.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()
      ) {
        throw new ConflictException("Dữ liệu lưu trú đã thay đổi, vui lòng làm mới");
      }

      const isEndedStay = Boolean(
        existingStay.checkedOutAt ||
        existingStay.status === GuestStayStatus.CHECKED_OUT ||
        existingStay.status === GuestStayStatus.CANCELLED,
      );
      const isRoomMove = Boolean(input.roomId && input.roomId !== existingStay.roomId);

      if (isRoomMove && isEndedStay) {
        throw new ConflictException("Không thể đổi phòng cho lượt lưu trú đã kết thúc");
      }

      if (input.nightlyRateSnapshot !== undefined && isEndedStay) {
        throw new ConflictException("Không thể đổi giá lượt lưu trú đã kết thúc");
      }

      if (
        input.plannedCheckOutAt &&
        input.plannedCheckOutAt.getTime() !== existingStay.plannedCheckOutAt.getTime() &&
        isEndedStay
      ) {
        throw new ConflictException("Không thể gia hạn lượt lưu trú đã kết thúc");
      }
      if (input.plannedCheckOutAt && input.plannedCheckOutAt < existingStay.plannedCheckOutAt) {
        throw new BadRequestException("Thời gian gia hạn phải sau hạn trả phòng hiện tại");
      }
      if (
        input.plannedCheckOutAt &&
        input.plannedCheckOutAt > existingStay.plannedCheckOutAt &&
        input.plannedCheckOutAt.getTime() <= Date.now()
      ) {
        throw new BadRequestException("Thời gian gia hạn phải ở tương lai");
      }

      const effectiveCheckOutAt = input.plannedCheckOutAt ?? existingStay.plannedCheckOutAt;
      const effectiveRoomId = isRoomMove && input.roomId ? input.roomId : existingStay.roomId;
      const stayStartBound = existingStay.plannedCheckInAt ?? existingStay.plannedCheckOutAt;
      const hotelTimezone = resolveTimeZone((existingStay as any).hotel?.timezone);

      if (isRoomMove && input.roomId) {
        const roomIdsToLock = [existingStay.roomId, input.roomId].sort((a, b) =>
          a.localeCompare(b),
        );
        for (const rId of roomIdsToLock) {
          await lockHotelRoomForUpdate(tx, hotelId, rId);
        }

        const targetRoom = await tx.room.findFirst({
          where: { id: input.roomId, hotelId },
          select: {
            id: true,
            roomNumber: true,
            status: true,
            roomTypeId: true,
            price: true,
            roomType: { select: { basePrice: true } },
          },
        });
        if (!targetRoom) {
          throw new NotFoundException("Không tìm thấy phòng đích trong khách sạn");
        }
        if (
          targetRoom.status === RoomStatus.BLOCKED ||
          targetRoom.status === RoomStatus.MAINTENANCE ||
          targetRoom.status === RoomStatus.OUT_OF_SERVICE
        ) {
          throw new ConflictException(
            `Không thể đổi sang phòng ${targetRoom.roomNumber}: Phòng đang bị khóa hoặc bảo trì`,
          );
        }

        const activeStayInTarget = await tx.guestStay.findFirst({
          where: {
            hotelId,
            roomId: input.roomId,
            id: { not: existingStay.id },
            checkedOutAt: null,
            status: {
              in: [
                GuestStayStatus.CHECKED_IN,
                GuestStayStatus.ACTIVE,
                GuestStayStatus.CHECKOUT_PENDING,
              ],
            },
          },
          select: { id: true, guestDisplayName: true },
        });
        if (activeStayInTarget) {
          throw new ConflictException(
            `Không thể đổi sang phòng ${targetRoom.roomNumber}: Phòng đang có khách ${activeStayInTarget.guestDisplayName} lưu trú`,
          );
        }

        const nextReservationInTarget = await tx.reservation.findFirst({
          where: {
            hotelId,
            roomId: input.roomId,
            ...(existingStay.reservationId ? { id: { not: existingStay.reservationId } } : {}),
            status: { in: ACTIVE_RESERVATION_STATUSES },
            plannedCheckInAt: { lt: effectiveCheckOutAt },
            plannedCheckOutAt: { gt: stayStartBound },
          },
          select: { id: true, guestDisplayName: true, plannedCheckInAt: true },
          orderBy: [{ plannedCheckInAt: "asc" }],
        });
        if (nextReservationInTarget) {
          const nextDate = toYmd(nextReservationInTarget.plannedCheckInAt, hotelTimezone);
          throw new ConflictException(
            `Không thể đổi sang phòng ${targetRoom.roomNumber}: Phòng đã có lịch đặt của khách ${nextReservationInTarget.guestDisplayName} từ ngày ${nextDate}`,
          );
        }

        const reservedStayInTarget = await tx.guestStay.findFirst({
          where: {
            hotelId,
            roomId: input.roomId,
            id: { not: existingStay.id },
            status: GuestStayStatus.RESERVED,
            plannedCheckInAt: { lt: effectiveCheckOutAt },
            plannedCheckOutAt: { gt: stayStartBound },
          },
          select: { id: true, guestDisplayName: true, plannedCheckInAt: true },
          orderBy: [{ plannedCheckInAt: "asc" }],
        });
        if (reservedStayInTarget) {
          const nextDate = toYmd(reservedStayInTarget.plannedCheckInAt, hotelTimezone);
          throw new ConflictException(
            `Không thể đổi sang phòng ${targetRoom.roomNumber}: Phòng đã có lịch đặt của khách ${reservedStayInTarget.guestDisplayName} từ ngày ${nextDate}`,
          );
        }

        const blockInTarget = await findOverlappingRoomBlock(tx, {
          hotelId,
          roomId: input.roomId,
          checkInAt: stayStartBound,
          checkOutAt: effectiveCheckOutAt,
        });
        if (blockInTarget) {
          const blockFromDate = toYmd(new Date(blockInTarget.startAt), hotelTimezone);
          const blockToDate = toYmd(new Date(blockInTarget.endAt), hotelTimezone);
          throw new ConflictException(
            `Không thể đổi sang phòng ${targetRoom.roomNumber}: Phòng có lịch khóa/bảo trì từ ngày ${blockFromDate} đến ngày ${blockToDate}`,
          );
        }

        await assertRoomTypeCapacityForUnassignedReservations(tx, {
          hotelId,
          roomId: input.roomId,
          roomTypeId: targetRoom.roomTypeId,
          checkInAt: stayStartBound,
          checkOutAt: effectiveCheckOutAt,
          excludeReservationId: existingStay.reservationId ?? undefined,
          errorMessage: `Không thể đổi sang phòng ${targetRoom.roomNumber}: Hạng phòng này đã có khách đặt trước trong khoảng thời gian lưu trú`,
        });
      }

      if (
        !isRoomMove &&
        input.plannedCheckOutAt &&
        input.plannedCheckOutAt > existingStay.plannedCheckOutAt &&
        effectiveRoomId
      ) {
        const hasReservationCheck = typeof tx.reservation?.findFirst === "function";
        const hasReservedStayCheck = typeof tx.guestStay?.findFirst === "function";
        const hasRoomBlockCheck = typeof (tx as any).roomBlock?.findFirst === "function";
        if (hasReservationCheck || hasReservedStayCheck || hasRoomBlockCheck) {
          await lockHotelRoomForUpdate(tx, hotelId, effectiveRoomId);
        }

        if (hasReservationCheck) {
          const nextReservation = await tx.reservation.findFirst({
            where: {
              hotelId,
              roomId: existingStay.roomId,
              ...(existingStay.reservationId ? { id: { not: existingStay.reservationId } } : {}),
              status: { in: ACTIVE_RESERVATION_STATUSES },
              plannedCheckInAt: { lt: input.plannedCheckOutAt },
              plannedCheckOutAt: { gt: stayStartBound },
            },
            select: {
              id: true,
              guestDisplayName: true,
              plannedCheckInAt: true,
            },
            orderBy: [{ plannedCheckInAt: "asc" }],
          });
          if (nextReservation) {
            const nextDate = toYmd(nextReservation.plannedCheckInAt, hotelTimezone);
            throw new ConflictException(
              `Không thể gia hạn: Phòng đã có lịch đặt của khách ${nextReservation.guestDisplayName} từ ngày ${nextDate}`,
            );
          }
        }

        if (hasReservedStayCheck) {
          const nextReservedStay = await tx.guestStay.findFirst({
            where: {
              hotelId,
              roomId: existingStay.roomId,
              id: { not: existingStay.id },
              status: GuestStayStatus.RESERVED,
              plannedCheckInAt: { lt: input.plannedCheckOutAt },
              plannedCheckOutAt: { gt: stayStartBound },
            },
            select: {
              id: true,
              status: true,
              guestDisplayName: true,
              plannedCheckInAt: true,
            },
            orderBy: [{ plannedCheckInAt: "asc" }],
          });
          if (
            nextReservedStay &&
            nextReservedStay.id !== existingStay.id &&
            (nextReservedStay.status === undefined ||
              nextReservedStay.status === GuestStayStatus.RESERVED)
          ) {
            const nextDate = toYmd(nextReservedStay.plannedCheckInAt, hotelTimezone);
            throw new ConflictException(
              `Không thể gia hạn: Phòng đã có lịch đặt của khách ${nextReservedStay.guestDisplayName} từ ngày ${nextDate}`,
            );
          }
        }

        const overlappingBlock = await findOverlappingRoomBlock(tx, {
          hotelId,
          roomId: existingStay.roomId,
          checkInAt: stayStartBound,
          checkOutAt: input.plannedCheckOutAt,
        });
        if (overlappingBlock) {
          const blockFromDate = toYmd(new Date(overlappingBlock.startAt), hotelTimezone);
          const blockToDate = toYmd(new Date(overlappingBlock.endAt), hotelTimezone);
          throw new ConflictException(
            `Không thể gia hạn: Phòng có lịch khóa/bảo trì từ ngày ${blockFromDate} đến ngày ${blockToDate}`,
          );
        }

        if (typeof tx.room?.findFirst === "function") {
          const currentRoom = await tx.room.findFirst({
            where: { id: existingStay.roomId, hotelId },
            select: { roomTypeId: true },
          });
          if (currentRoom?.roomTypeId) {
            await assertRoomTypeCapacityForUnassignedReservations(tx, {
              hotelId,
              roomId: existingStay.roomId,
              roomTypeId: currentRoom.roomTypeId,
              checkInAt: existingStay.plannedCheckOutAt,
              checkOutAt: input.plannedCheckOutAt,
              excludeReservationId: existingStay.reservationId ?? undefined,
              errorMessage:
                "Không thể gia hạn: Hạng phòng này đã có đơn đặt trước khác cần giữ chỗ trong khoảng thời gian gia hạn",
            });
          }
        }
      }

      const primaryOccupantUpdates: { fullName?: string; phone?: string | null } = {};
      if (input.guestDisplayName !== undefined) {
        primaryOccupantUpdates.fullName = input.guestDisplayName.trim();
      }
      if (input.guestPhone !== undefined) {
        primaryOccupantUpdates.phone = input.guestPhone;
      }

      if (Object.keys(primaryOccupantUpdates).length > 0) {
        await tx.guestStayOccupant.updateMany({
          where: {
            hotelId,
            stayId,
            isPrimary: true,
          },
          data: primaryOccupantUpdates,
        });
      }

      if (
        input.nightlyRateSnapshot !== undefined &&
        existingStay.reservationId &&
        typeof (tx as any).reservationChargeLine?.updateMany === "function"
      ) {
        const nextRateDecimal = new Prisma.Decimal(input.nightlyRateSnapshot);
        await (tx as any).reservationChargeLine.updateMany({
          where: {
            hotelId,
            reservationId: existingStay.reservationId,
            lineType: "ROOM_NIGHT",
          },
          data: {
            unitPriceSnapshot: nextRateDecimal,
            totalSnapshot: nextRateDecimal,
          },
        });
      }

      let roomMoveAppliedNightlyRate: Prisma.Decimal | undefined;
      if (isRoomMove && input.roomId) {
        if (
          input.roomMovePricingMode === "APPLY_FROM_TODAY" &&
          (existingStay as any).billingMode !== "HOURLY"
        ) {
          const targetRoomInfo = await tx.room.findFirst({
            where: { id: input.roomId, hotelId },
            select: {
              id: true,
              roomNumber: true,
              price: true,
              roomType: { select: { basePrice: true } },
            },
          });
          const oldRoomInfo =
            typeof tx.room?.findFirst === "function"
              ? await tx.room.findFirst({
                  where: { id: existingStay.roomId, hotelId },
                  select: { roomNumber: true },
                })
              : null;
          const fallbackCurrentRate = Number(
            existingStay.nightlyRateSnapshot ?? existingStay.baseNightlyRateSnapshot ?? 0,
          );
          const resolvedNewRate =
            input.newNightlyRate !== undefined
              ? Number(input.newNightlyRate)
              : Number(
                  targetRoomInfo?.price ??
                    targetRoomInfo?.roomType?.basePrice ??
                    fallbackCurrentRate,
                );
          roomMoveAppliedNightlyRate = new Prisma.Decimal(resolvedNewRate);

          const moveYmd = toYmd(new Date(), hotelTimezone);
          const stayStartYmd = toYmd(
            existingStay.checkedInAt ?? existingStay.plannedCheckInAt,
            hotelTimezone,
          );

          if (
            typeof (tx as any).folio?.findMany === "function" &&
            typeof (tx as any).folio?.update === "function"
          ) {
            const moveFolios = await (tx as any).folio.findMany({
              where: {
                hotelId,
                stayId,
                status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
              },
              select: { id: true, metadataJson: true },
            });
            for (const folio of moveFolios) {
              const activeInvoice =
                typeof (tx as any).invoice?.findFirst === "function"
                  ? await (tx as any).invoice.findFirst({
                      where: { hotelId, folioId: folio.id, voidedAt: null },
                      orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
                    })
                  : null;
              if (
                activeInvoice &&
                (activeInvoice.status === InvoiceStatus.PAID ||
                  new Prisma.Decimal(activeInvoice.paidAmount ?? 0).gt(0))
              ) {
                throw new ConflictException(
                  "Không thể đổi đơn giá khi hóa đơn đã ghi nhận thanh toán. Vui lòng xử lý tại Thu ngân.",
                );
              }

              const existingMeta =
                folio.metadataJson &&
                typeof folio.metadataJson === "object" &&
                !Array.isArray(folio.metadataJson)
                  ? { ...(folio.metadataJson as Record<string, unknown>) }
                  : {};
              const existingSegments = Array.isArray(existingMeta.roomRateSegments)
                ? (existingMeta.roomRateSegments as Array<{
                    effectiveFromYmd: string;
                    nightlyRate: number;
                    roomId?: string;
                    roomNumber?: string | null;
                  }>)
                : [
                    {
                      effectiveFromYmd: stayStartYmd,
                      nightlyRate: fallbackCurrentRate,
                      roomId: existingStay.roomId,
                      roomNumber: oldRoomInfo?.roomNumber ?? null,
                    },
                  ];
              const nextSegments = existingSegments
                .filter(
                  (seg) =>
                    seg &&
                    typeof seg.effectiveFromYmd === "string" &&
                    seg.effectiveFromYmd < moveYmd,
                )
                .concat({
                  effectiveFromYmd: moveYmd,
                  nightlyRate: resolvedNewRate,
                  roomId: input.roomId,
                  roomNumber: targetRoomInfo?.roomNumber ?? null,
                });

              await (tx as any).folio.update({
                where: { id: folio.id },
                data: {
                  metadataJson: {
                    ...existingMeta,
                    roomRateSegments: nextSegments,
                  } as Prisma.InputJsonValue,
                },
              });
            }
          }

          if (
            existingStay.reservationId &&
            typeof (tx as any).reservationChargeLine?.findMany === "function" &&
            typeof (tx as any).reservationChargeLine?.updateMany === "function"
          ) {
            const chargeLines = await (tx as any).reservationChargeLine.findMany({
              where: {
                hotelId,
                reservationId: existingStay.reservationId,
                lineType: "ROOM_NIGHT",
              },
              select: { id: true, serviceDate: true },
            });
            const futureLineIds = chargeLines
              .filter((line: any) => {
                if (!line.serviceDate) return false;
                const lineDate =
                  line.serviceDate instanceof Date ? line.serviceDate : new Date(line.serviceDate);
                return toYmd(lineDate, hotelTimezone) >= moveYmd;
              })
              .map((line: any) => line.id);
            if (futureLineIds.length > 0) {
              const nextRateDecimal = new Prisma.Decimal(resolvedNewRate);
              await (tx as any).reservationChargeLine.updateMany({
                where: { id: { in: futureLineIds } },
                data: {
                  unitPriceSnapshot: nextRateDecimal,
                  totalSnapshot: nextRateDecimal,
                },
              });
            }
          }
        }

        if (existingStay.reservationId && typeof tx.reservation?.updateMany === "function") {
          await tx.reservation.updateMany({
            where: { id: existingStay.reservationId, hotelId },
            data: { roomId: input.roomId },
          });
        }

        if (typeof (tx as any).folio?.updateMany === "function") {
          await (tx as any).folio.updateMany({
            where: {
              hotelId,
              stayId,
              status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
            },
            data: { roomId: input.roomId },
          });
        }

        await moveOpenBreakfastOrders(tx, hotelId, stayId, input.roomId);

        if (typeof (tx as any).guestRequest?.updateMany === "function") {
          await (tx as any).guestRequest.updateMany({
            where: {
              hotelId,
              stayId,
              status: { in: ["PENDING", "ACKNOWLEDGED"] },
            },
            data: { roomId: input.roomId },
          });
        }

        if (typeof (tx as any).guestSession?.updateMany === "function") {
          const targetQr =
            typeof (tx as any).roomQRCode?.findFirst === "function"
              ? await (tx as any).roomQRCode.findFirst({
                  where: {
                    hotelId,
                    roomId: input.roomId,
                    status: RoomQRCodeStatus.ACTIVE,
                  },
                  orderBy: [{ activatedAt: "desc" }, { createdAt: "desc" }],
                  select: { id: true },
                })
              : null;
          if (targetQr?.id) {
            await (tx as any).guestSession.updateMany({
              where: {
                hotelId,
                stayId,
                status: { in: [GuestSessionStatus.ACTIVE, GuestSessionStatus.IDLE] },
              },
              data: {
                roomId: input.roomId,
                roomQrCodeId: targetQr.id,
              },
            });
          } else {
            await (tx as any).guestSession.updateMany({
              where: {
                hotelId,
                stayId,
                status: {
                  in: [
                    GuestSessionStatus.ACTIVE,
                    GuestSessionStatus.IDLE,
                    GuestSessionStatus.CREATED,
                  ],
                },
              },
              data: {
                status: GuestSessionStatus.CLOSED,
                closedAt: new Date(),
              },
            });
          }
        }

        const isCheckedInStay =
          !existingStay.checkedOutAt &&
          existingStay.status !== GuestStayStatus.RESERVED &&
          existingStay.status !== GuestStayStatus.CANCELLED &&
          existingStay.status !== GuestStayStatus.CHECKED_OUT;

        if (isCheckedInStay && typeof tx.room?.update === "function") {
          await tx.room.update({
            where: { id: existingStay.roomId },
            data: {
              status:
                input.previousRoomStatus === "AVAILABLE"
                  ? RoomStatus.AVAILABLE
                  : input.previousRoomStatus === "BLOCKED"
                    ? RoomStatus.BLOCKED
                    : RoomStatus.PROCESSING,
            },
          });
          await tx.room.update({
            where: { id: input.roomId },
            data: { status: RoomStatus.OCCUPIED },
          });
        }
      }

      const updatedStay = await tx.guestStay.update({
        where: { id: stayId },
        data: {
          ...(isRoomMove && input.roomId ? { roomId: input.roomId } : {}),
          ...(input.plannedCheckOutAt ? { plannedCheckOutAt: input.plannedCheckOutAt } : {}),
          ...(input.guestDisplayName ? { guestDisplayName: input.guestDisplayName } : {}),
          ...(input.guestPhone !== undefined ? { guestPhone: input.guestPhone } : {}),
          ...(input.nightlyRateSnapshot !== undefined
            ? { nightlyRateSnapshot: new Prisma.Decimal(input.nightlyRateSnapshot) }
            : roomMoveAppliedNightlyRate !== undefined
              ? { nightlyRateSnapshot: roomMoveAppliedNightlyRate }
              : {}),
        },
        include: {
          occupants: {
            orderBy: {
              createdAt: "asc",
            },
          },
        },
      });

      // Keep any already-posted ROOM_CHARGE item on OPEN/CHECKOUT_PENDING folios in sync
      // so billing, checkout settlement, revenue book, and reports reflect the new stay rate immediately.
      if (
        input.nightlyRateSnapshot !== undefined &&
        typeof (tx as any).folio?.findMany === "function" &&
        typeof (tx as any).folioItem?.findMany === "function" &&
        typeof (tx as any).folioItem?.update === "function"
      ) {
        const openFolios = await (tx as any).folio.findMany({
          where: {
            hotelId,
            stayId,
            status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
          },
          select: { id: true, currency: true },
        });
        const isHourlyStay = (existingStay as any).billingMode === "HOURLY";
        for (const folio of openFolios) {
          const activeInvoice =
            typeof (tx as any).invoice?.findFirst === "function"
              ? await (tx as any).invoice.findFirst({
                  where: { hotelId, folioId: folio.id, voidedAt: null },
                  orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
                })
              : null;
          if (
            activeInvoice &&
            (activeInvoice.status === InvoiceStatus.PAID ||
              new Prisma.Decimal(activeInvoice.paidAmount ?? 0).gt(0))
          ) {
            throw new ConflictException(
              "Không thể đổi đơn giá khi hóa đơn đã ghi nhận thanh toán. Vui lòng xử lý tại Thu ngân.",
            );
          }

          const isVnd = ((folio.currency ?? "VND") as string).toUpperCase() === "VND";
          const rawUnitPrice = new Prisma.Decimal(input.nightlyRateSnapshot);
          const nextUnitPrice = isVnd
            ? rawUnitPrice.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
            : rawUnitPrice;

          const activeItems = await (tx as any).folioItem.findMany({
            where: { folioId: folio.id, voidedAt: null },
          });
          const roomChargeItems = activeItems.filter(
            (it: any) => it.itemType === FolioItemType.ROOM_CHARGE || it.itemType === "ROOM_CHARGE",
          );
          if (roomChargeItems.length === 0) continue;

          for (const rcItem of roomChargeItems) {
            const quantity = isHourlyStay ? 1 : Math.max(1, Number(rcItem.quantity || 1));
            const subtotal = nextUnitPrice.mul(quantity);
            const prevSnapshot =
              rcItem.billingSourceSnapshot && typeof rcItem.billingSourceSnapshot === "object"
                ? rcItem.billingSourceSnapshot
                : {};
            await (tx as any).folioItem.update({
              where: { id: rcItem.id },
              data: {
                quantity,
                unitPriceSnapshot: nextUnitPrice,
                subtotalSnapshot: subtotal,
                taxAmountSnapshot: new Prisma.Decimal(0),
                discountAmountSnapshot: new Prisma.Decimal(0),
                totalSnapshot: subtotal,
                billingSourceSnapshot: {
                  ...prevSnapshot,
                  billingMode: isHourlyStay ? "HOURLY" : "NIGHTLY",
                  nightlyRate: nextUnitPrice.toString(),
                  nights: quantity,
                },
              },
            });
          }

          if (typeof (tx as any).folio?.update === "function") {
            const refreshedItems = await (tx as any).folioItem.findMany({
              where: { folioId: folio.id, voidedAt: null },
            });
            const totals = refreshedItems.reduce(
              (acc: any, item: any) => {
                const isDiscount =
                  item.itemType === FolioItemType.DISCOUNT || item.itemType === "DISCOUNT";
                if (isDiscount) {
                  const rawDiscount = new Prisma.Decimal(
                    item.discountAmountSnapshot ?? item.totalSnapshot ?? 0,
                  ).abs();
                  return {
                    subtotalAmount: acc.subtotalAmount,
                    taxAmount: acc.taxAmount,
                    discountAmount: acc.discountAmount.add(rawDiscount),
                    totalAmount: acc.totalAmount.sub(rawDiscount),
                  };
                }
                return {
                  subtotalAmount: acc.subtotalAmount.add(item.subtotalSnapshot ?? 0),
                  taxAmount: acc.taxAmount.add(item.taxAmountSnapshot ?? 0),
                  discountAmount: acc.discountAmount.add(item.discountAmountSnapshot ?? 0),
                  totalAmount: acc.totalAmount.add(item.totalSnapshot ?? 0),
                };
              },
              {
                subtotalAmount: new Prisma.Decimal(0),
                taxAmount: new Prisma.Decimal(0),
                discountAmount: new Prisma.Decimal(0),
                totalAmount: new Prisma.Decimal(0),
              },
            );
            if (totals.totalAmount.lt(0)) {
              throw new BadRequestException(
                "Đơn giá mới nhỏ hơn khoản giảm giá hiện có trên bảng kê",
              );
            }
            await (tx as any).folio.update({
              where: { id: folio.id },
              data: {
                subtotalAmount: totals.subtotalAmount,
                taxAmount: totals.taxAmount,
                discountAmount: totals.discountAmount,
                totalAmount: totals.totalAmount,
              },
            });

            if (
              activeInvoice &&
              activeInvoice.status === InvoiceStatus.ISSUED &&
              new Prisma.Decimal(activeInvoice.paidAmount ?? 0).eq(0) &&
              typeof (tx as any).invoice?.update === "function"
            ) {
              await (tx as any).invoice.update({
                where: { id: activeInvoice.id },
                data: {
                  subtotalAmount: totals.subtotalAmount,
                  taxAmount: totals.taxAmount,
                  discountAmount: totals.discountAmount,
                  totalAmount: totals.totalAmount,
                  balanceAmount: totals.totalAmount,
                },
              });
            }
          }
        }
      }

      if (
        input.plannedCheckOutAt &&
        input.plannedCheckOutAt.getTime() !== existingStay.plannedCheckOutAt.getTime()
      ) {
        const changedAt = new Date();
        await this.createDomainEvent(tx, {
          eventType: "GUEST_STAY_DEPARTURE_CHANGED",
          aggregateType: "GuestStay",
          aggregateId: stayId,
          hotelId,
          tenantId: existingStay.hotel.tenantId,
          payload: {
            version: 1,
            stayId,
            previousPlannedCheckOutAt: existingStay.plannedCheckOutAt.toISOString(),
            plannedCheckOutAt: updatedStay.plannedCheckOutAt.toISOString(),
            wasOverdue: existingStay.plannedCheckOutAt.getTime() < changedAt.getTime(),
            changedAt: changedAt.toISOString(),
          },
        });
      }

      return updatedStay;
    });
  }

  async checkOutStay(input: {
    hotelId: string;
    stayId: string;
    roomId: string;
    actorUserId: string;
    tenantId: string;
    nextRoomStatus: RoomStatus;
    cleaningPriority?: "NORMAL" | "URGENT";
    notes?: string;
    checkedOutAt?: Date;
  }) {
    const now = new Date();
    const effectiveCheckOutAt = input.checkedOutAt ?? now;

    const result = await this.prisma.$transaction(async (tx) => {
      let createdHousekeepingTask: any = null;
      const checkedOut = await tx.guestStay.updateMany({
        where: {
          id: input.stayId,
          hotelId: input.hotelId,
          roomId: input.roomId,
          status: { in: [GuestStayStatus.ACTIVE, GuestStayStatus.CHECKED_IN] },
        },
        data: {
          status: GuestStayStatus.CHECKED_OUT,
          checkedOutAt: effectiveCheckOutAt,
          closedByUserId: input.actorUserId,
          accessCodeHash: null,
          accessCodeExpiresAt: null,
        },
      });
      if (checkedOut.count !== 1) {
        throw new ConflictException("Lượt lưu trú đã thay đổi trong lúc check-out");
      }

      const { breakfastOrders, ...stay } = await tx.guestStay.findUniqueOrThrow({
        where: { id: input.stayId, hotelId: input.hotelId },
        include: { breakfastOrders: firstOpenBreakfast(input.hotelId) },
      });
      await reconcileBreakfastCheckout(tx, input, breakfastOrders?.[0]);

      const roomTransition = await tx.room.updateMany({
        where: {
          id: input.roomId,
          hotelId: input.hotelId,
          status: RoomStatus.OCCUPIED,
        },
        data: { status: input.nextRoomStatus },
      });
      if (roomTransition.count !== 1) {
        throw new ConflictException("Trạng thái phòng đã thay đổi trong lúc check-out");
      }

      // PROCESSING checkout creates exactly one active cleaning task. MAINTENANCE creates none.
      if (input.nextRoomStatus === RoomStatus.PROCESSING) {
        if (typeof tx.housekeepingTask?.findFirst === "function") {
          const existingActiveTask = await tx.housekeepingTask.findFirst({
            where: {
              hotelId: input.hotelId,
              roomId: input.roomId,
              status: {
                in: [
                  HousekeepingTaskStatus.QUEUED,
                  HousekeepingTaskStatus.CLAIMED,
                  HousekeepingTaskStatus.IN_PROGRESS,
                  HousekeepingTaskStatus.BLOCKED,
                ],
              },
            },
            select: { id: true },
          });

          if (!existingActiveTask) {
            const taskPriority =
              input.cleaningPriority === "URGENT"
                ? HousekeepingTaskPriority.URGENT
                : HousekeepingTaskPriority.NORMAL;
            const room = await tx.room.findUnique({
              where: { id: input.roomId },
              select: { roomNumber: true },
            });

            const task = await tx.housekeepingTask.create({
              data: {
                hotelId: input.hotelId,
                roomId: input.roomId,
                stayId: input.stayId,
                status: HousekeepingTaskStatus.QUEUED,
                priority: taskPriority,
                notes: input.notes ?? null,
                version: 1,
              },
            });
            createdHousekeepingTask = {
              ...task,
              roomNumber: room?.roomNumber ?? null,
            };

            if (typeof tx.housekeepingTaskHistory?.create === "function") {
              await tx.housekeepingTaskHistory.create({
                data: {
                  taskId: task.id,
                  fromStatus: null,
                  toStatus: HousekeepingTaskStatus.QUEUED,
                  actorUserId: input.actorUserId,
                  reason: "CHECKOUT",
                  notes: input.notes ?? null,
                },
              });
            }

            if (typeof tx.housekeepingNotification?.create === "function") {
              await tx.housekeepingNotification.create({
                data: {
                  hotelId: input.hotelId,
                  taskId: task.id,
                  title: "Yêu cầu dọn phòng mới",
                  message: `Phòng ${room?.roomNumber ?? ""} vừa check-out, cần dọn dẹp`,
                  status: HousekeepingNotificationStatus.UNREAD,
                },
              });
            }
          }
        }
      }

      await tx.guestSession.updateMany({
        where: {
          stayId: input.stayId,
          status: {
            in: [GuestSessionStatus.ACTIVE, GuestSessionStatus.IDLE, GuestSessionStatus.CREATED],
          },
        },
        data: {
          status: GuestSessionStatus.CLOSED,
          closedAt: now,
        },
      });

      if (typeof tx.folio?.updateMany === "function") {
        await tx.folio.updateMany({
          where: {
            stayId: input.stayId,
            hotelId: input.hotelId,
            status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
          },
          data: {
            status: FolioStatus.CLOSED,
            closedAt: now,
          },
        });
      }

      await this.createDomainEvent(tx, {
        eventType: "GUEST_CHECKED_OUT",
        aggregateType: "GuestStay",
        aggregateId: input.stayId,
        hotelId: input.hotelId,
        tenantId: input.tenantId,
        payload: {
          version: 1,
          stayId: input.stayId,
          roomId: input.roomId,
          checkedOutAt: effectiveCheckOutAt.toISOString(),
          recordedAt: now.toISOString(),
          actorUserId: input.actorUserId,
          closureReason: "CHECKOUT",
        },
      });

      await this.createDomainEvent(tx, {
        eventType: "GUEST_SESSION_REVOKED",
        aggregateType: "GuestStay",
        aggregateId: input.stayId,
        hotelId: input.hotelId,
        tenantId: input.tenantId,
        payload: { stayId: input.stayId, reason: "CHECKOUT" },
      });

      return {
        stay,
        housekeepingTask: createdHousekeepingTask,
      };
    });

    if (result.housekeepingTask) {
      emitHousekeepingTaskRealtime(() =>
        RequestRealtimeEmitter.emitHousekeepingTaskCreated({
          hotelId: input.hotelId,
          taskId: result.housekeepingTask.id,
          roomId: result.housekeepingTask.roomId ?? input.roomId,
          roomNumber: result.housekeepingTask.roomNumber ?? null,
          status: HousekeepingTaskStatus.QUEUED,
          previousStatus: null,
          priority: result.housekeepingTask.priority ?? input.cleaningPriority ?? "NORMAL",
          notes: input.notes ?? null,
          reason: "CHECKOUT",
          createdAt: result.housekeepingTask.createdAt ?? now,
          updatedAt: result.housekeepingTask.updatedAt ?? now,
        }),
      );
    }

    return result.stay;
  }

  async rotateQr(input: {
    hotelId: string;
    roomId: string;
    publicCode: string;
    tenantId: string;
    reason?: string;
  }) {
    const hotelId = input.hotelId?.trim();
    const roomId = input.roomId?.trim();
    const publicCode = input.publicCode?.trim();
    const tenantId = input.tenantId?.trim();

    if (!hotelId) {
      throw new BadRequestException("Thiếu khách sạn khi xoay mã QR");
    }

    if (!roomId) {
      throw new BadRequestException("Thiếu phòng khi xoay mã QR");
    }

    if (!publicCode) {
      throw new BadRequestException("Thiếu token QR khi xoay mã QR");
    }

    if (!tenantId) {
      throw new BadRequestException("Thiếu tenant khi xoay mã QR");
    }

    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const latest = await tx.roomQRCode.findFirst({
        where: { hotelId, roomId },
        orderBy: { version: "desc" },
      });

      await tx.roomQRCode.updateMany({
        where: {
          hotelId,
          roomId,
          status: { not: RoomQRCodeStatus.REVOKED },
        },
        data: {
          status: RoomQRCodeStatus.REVOKED,
          deactivatedAt: now,
          revokedAt: now,
        },
      });

      const rotated = await tx.roomQRCode.create({
        data: {
          hotelId,
          roomId,
          publicCode,
          status:
            latest?.status === RoomQRCodeStatus.ACTIVE
              ? RoomQRCodeStatus.ACTIVE
              : RoomQRCodeStatus.INACTIVE,
          version: (latest?.version ?? 0) + 1,
          activatedAt: latest?.status === RoomQRCodeStatus.ACTIVE ? now : null,
          deactivatedAt: null,
          expiresAt: null,
          revokedAt: null,
        },
      });

      await this.createDomainEvent(tx, {
        eventType: "ROOM_QR_ROTATED",
        aggregateType: "RoomQRCode",
        aggregateId: rotated.id,
        hotelId,
        tenantId,
        payload: { roomId, reason: input.reason ?? "ROTATED", previousQrCodeId: latest?.id },
      });

      return rotated;
    });
  }

  async activateQr(input: {
    hotelId: string;
    roomId: string;
    tenantId: string;
    publicCode: string;
  }) {
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const activeStay = await tx.guestStay.findFirst({
        where: {
          hotelId: input.hotelId,
          roomId: input.roomId,
          status: GuestStayStatus.ACTIVE,
        },
      });

      const latestQr = await tx.roomQRCode.findFirst({
        where: {
          hotelId: input.hotelId,
          roomId: input.roomId,
          status: { not: RoomQRCodeStatus.REVOKED },
        },
        orderBy: { version: "desc" },
      });

      const qr =
        latestQr ??
        (await tx.roomQRCode.create({
          data: {
            hotelId: input.hotelId,
            roomId: input.roomId,
            publicCode: input.publicCode,
            status: RoomQRCodeStatus.INACTIVE,
            version: 1,
          },
        }));

      await tx.roomQRCode.updateMany({
        where: {
          roomId: input.roomId,
          id: { not: qr.id },
          status: RoomQRCodeStatus.ACTIVE,
        },
        data: { status: RoomQRCodeStatus.INACTIVE, deactivatedAt: now },
      });

      const activated = await tx.roomQRCode.update({
        where: { id: qr.id },
        data: {
          status: RoomQRCodeStatus.ACTIVE,
          activatedAt: now,
          deactivatedAt: null,
          expiresAt: null,
        },
      });

      await this.createDomainEvent(tx, {
        eventType: "ROOM_QR_ACTIVATED",
        aggregateType: "RoomQRCode",
        aggregateId: activated.id,
        hotelId: input.hotelId,
        tenantId: input.tenantId,
        payload: { roomId: input.roomId, stayId: activeStay?.id ?? null },
      });

      return activated;
    });
  }

  async deactivateQr(input: {
    hotelId: string;
    roomId: string;
    tenantId: string;
    reason?: string;
  }) {
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const result = await tx.roomQRCode.updateMany({
        where: {
          hotelId: input.hotelId,
          roomId: input.roomId,
          status: RoomQRCodeStatus.ACTIVE,
        },
        data: {
          status: RoomQRCodeStatus.INACTIVE,
          deactivatedAt: now,
        },
      });

      await this.createDomainEvent(tx, {
        eventType: "ROOM_QR_DEACTIVATED",
        aggregateType: "Room",
        aggregateId: input.roomId,
        hotelId: input.hotelId,
        tenantId: input.tenantId,
        payload: { roomId: input.roomId, reason: input.reason ?? "MANUAL" },
      });

      return result;
    });
  }

  private async createOpenFolioForStay(
    tx: Prisma.TransactionClient,
    input: {
      hotelId: string;
      stayId: string;
      roomId: string;
      createdByUserId: string;
      generateFolioNumber: (tx: Prisma.TransactionClient) => Promise<string>;
    },
  ) {
    const existing = await tx.folio.findFirst({
      where: {
        hotelId: input.hotelId,
        stayId: input.stayId,
        status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
      },
      select: { id: true },
    });

    if (existing) {
      return existing;
    }

    return tx.folio.create({
      data: {
        hotelId: input.hotelId,
        stayId: input.stayId,
        roomId: input.roomId,
        folioNumber: await input.generateFolioNumber(tx),
        status: FolioStatus.OPEN,
        createdByUserId: input.createdByUserId,
      },
      select: { id: true },
    });
  }

  private async createDomainEvent(
    tx: Prisma.TransactionClient,
    input: {
      eventType: string;
      aggregateType: string;
      aggregateId: string;
      hotelId?: string;
      tenantId?: string;
      payload: Prisma.InputJsonValue;
    },
  ) {
    return tx.domainEvent.create({
      data: {
        ...input,
        status: DomainEventStatus.PENDING,
      },
    });
  }

  private async findUsableQr(
    tx: Prisma.TransactionClient,
    input: {
      hotelId: string;
      roomId: string;
    },
  ) {
    const existingQr = await tx.roomQRCode.findFirst({
      where: {
        hotelId: input.hotelId,
        roomId: input.roomId,
        status: { not: RoomQRCodeStatus.REVOKED },
      },
      orderBy: { version: "desc" },
    });

    if (!existingQr) {
      throw new BadRequestException("Phòng chưa có QR. Vui lòng tạo QR trước khi check-in.");
    }

    return existingQr;
  }

  countActiveStayOccupantsByHotel(
    hotelId: string,
    options?: Pick<ActiveOccupantQuery, "roomIds" | "stayIds" | "arrivalStart" | "arrivalEnd">,
  ) {
    return this.prisma.guestStayOccupant.count({
      where: this.activeStayOccupantWhere(hotelId, options),
    });
  }

  private activeStayOccupantWhere(
    hotelId: string,
    options?: ActiveOccupantQuery,
  ): Prisma.GuestStayOccupantWhereInput {
    const cursor = options?.cursor?.trim() ? options.cursor.trim() : undefined;
    const hasArrivalBounds =
      options?.arrivalStart !== undefined || options?.arrivalEnd !== undefined;
    const arrivalBounds = hasArrivalBounds
      ? {
          ...(options?.arrivalStart ? { gte: options.arrivalStart } : {}),
          ...(options?.arrivalEnd ? { lt: options.arrivalEnd } : {}),
        }
      : undefined;

    return {
      hotelId,
      ...(cursor ? { id: { gt: cursor } } : {}),
      ...(options?.stayIds ? { stayId: { in: options.stayIds } } : {}),
      ...(options?.kbttFilter === "UNSYNCHRONIZED"
        ? {
            kbttGuestDeclarations: {
              none: {
                status: { in: ["SUBMITTED", "UNKNOWN", "CANCELLED"] },
              },
            },
          }
        : options?.kbttFilter === "UNKNOWN_ONLY"
          ? {
              kbttGuestDeclarations: {
                some: {
                  status: "UNKNOWN",
                },
              },
            }
          : {}),
      stay: {
        hotelId,
        checkedOutAt: null,
        ...(options?.roomIds ? { roomId: { in: options.roomIds } } : {}),
        status: {
          in: [
            GuestStayStatus.ACTIVE,
            GuestStayStatus.CHECKED_IN,
            GuestStayStatus.CHECKOUT_PENDING,
          ],
        },
        ...(arrivalBounds
          ? {
              OR: [
                {
                  checkedInAt: {
                    not: null,
                    ...arrivalBounds,
                  },
                },
                {
                  checkedInAt: null,
                  plannedCheckInAt: arrivalBounds,
                },
              ],
            }
          : {}),
      },
    };
  }

  async findActiveStayOccupantsByHotel(hotelId: string, options?: ActiveOccupantQuery) {
    // Cursor-based scans keep ID order; offset pages use the operational room order.
    const take =
      options?.take !== undefined && Number.isFinite(options.take)
        ? Math.min(Math.max(Math.trunc(options.take), 1), 501)
        : undefined;
    const skip = options?.offset;
    return this.prisma.guestStayOccupant.findMany({
      where: this.activeStayOccupantWhere(hotelId, options),
      ...(skip === undefined ? {} : { skip }),
      take,
      include: {
        stay: {
          select: {
            id: true,
            hotelId: true,
            roomId: true,
            reservationCode: true,
            reservation: { select: { groupCode: true } },
            status: true,
            billingMode: true,
            plannedCheckInAt: true,
            plannedCheckOutAt: true,
            checkedInAt: true,
            room: {
              select: {
                id: true,
                roomNumber: true,
              },
            },
          },
        },
      },
      orderBy:
        options?.cursor || (options?.take && skip === undefined)
          ? [{ id: "asc" }]
          : [
              { stay: { room: { roomNumber: "asc" } } },
              { stayId: "asc" },
              { isPrimary: "desc" },
              { createdAt: "asc" },
              { id: "asc" },
            ],
    });
  }

  async findDailyMovementsByHotel(
    hotelId: string,
    params: {
      kind: "ARRIVAL" | "DEPARTURE";
      start: Date;
      end: Date;
      q?: string;
      allowedRoomId?: string | null;
      allowedRoomIds?: string[] | null;
      departureStatus?: "due_today" | "overdue" | "checked_out";
      includeOverdue?: boolean;
      page: number;
      limit: number;
    },
  ): Promise<{
    items: Array<{
      kind: "ARRIVAL" | "DEPARTURE";
      reservationId: string | null;
      stayId: string | null;
      reservationCode: string | null;
      groupCode: string | null;
      roomId: string | null;
      roomNumber: string | null;
      guestDisplayName: string;
      guestPhone: string | null;
      status: string;
      plannedCheckInAt: Date | null;
      plannedCheckOutAt: Date | null;
      checkedInAt: Date | null;
      checkedOutAt: Date | null;
      occupantCount: number;
      canCheckIn: boolean;
      canCheckOut: boolean;
    }>;
    total: number;
  }> {
    const { kind, start, end, q, allowedRoomId, allowedRoomIds, page, limit } = params;
    const skip = (page - 1) * limit;

    if (kind === "ARRIVAL") {
      let matchingRoomIds: string[] | undefined;
      if (q) {
        const matchingRooms = await this.prisma.room.findMany({
          where: {
            hotelId,
            roomNumber: { contains: q, mode: "insensitive" },
          },
          select: { id: true },
        });
        matchingRoomIds = matchingRooms.map((r) => r.id);
      }

      const searchConditions: Prisma.ReservationWhereInput[] = q
        ? [
            { guestDisplayName: { contains: q, mode: "insensitive" } },
            { guestPhone: { contains: q, mode: "insensitive" } },
            { reservationCode: { contains: q, mode: "insensitive" } },
            { groupCode: { contains: q, mode: "insensitive" } },
            {
              group: {
                OR: [
                  { groupCode: { contains: q, mode: "insensitive" } },
                  { groupName: { contains: q, mode: "insensitive" } },
                  { leadGuestName: { contains: q, mode: "insensitive" } },
                ],
              },
            },
            ...(matchingRoomIds && matchingRoomIds.length > 0
              ? [{ roomId: { in: matchingRoomIds } }]
              : []),
          ]
        : [];

      const where: Prisma.ReservationWhereInput = {
        AND: [
          { hotelId },
          {
            status: {
              in: [
                ReservationStatus.CONFIRMED,
                ReservationStatus.ARRIVAL_READY,
                ReservationStatus.CHECKED_IN,
              ],
            },
          },
          { plannedCheckInAt: { gte: start, lt: end } },
          ...(allowedRoomId ? [{ roomId: allowedRoomId }] : []),
          ...(searchConditions.length > 0 ? [{ OR: searchConditions }] : []),
        ],
      };

      const [total, reservations] = await Promise.all([
        this.prisma.reservation.count({ where }),
        this.prisma.reservation.findMany({
          where,
          select: {
            id: true,
            hotelId: true,
            roomId: true,
            reservationCode: true,
            groupCode: true,
            guestDisplayName: true,
            guestPhone: true,
            guestCount: true,
            status: true,
            plannedCheckInAt: true,
            plannedCheckOutAt: true,
            checkedInAt: true,
            stay: {
              select: {
                id: true,
                checkedInAt: true,
                _count: {
                  select: {
                    occupants: true,
                  },
                },
              },
            },
          },
          orderBy: [{ plannedCheckInAt: "asc" }, { reservationCode: "asc" }, { id: "asc" }],
          skip,
          take: limit,
        }),
      ]);

      const roomIdsToFetch = reservations
        .map((r) => r.roomId)
        .filter((id): id is string => Boolean(id));

      const rooms =
        roomIdsToFetch.length > 0
          ? await this.prisma.room.findMany({
              where: { id: { in: roomIdsToFetch } },
              select: { id: true, roomNumber: true },
            })
          : [];
      const roomMap = new Map(rooms.map((r) => [r.id, r.roomNumber]));

      const items = reservations.map((res: any) => {
        const activeStay = res.stay ?? res.guestStays?.[0] ?? null;
        const stayCheckInDate =
          activeStay?.checkedInAt ?? activeStay?.checkInAt ?? res.checkedInAt ?? null;
        const stayOccupantCount =
          activeStay?._count?.occupants ??
          activeStay?._count?.stayOccupants ??
          (Array.isArray(activeStay?.occupants) ? activeStay.occupants.length : undefined);

        return {
          kind: "ARRIVAL" as const,
          reservationId: res.id,
          stayId: activeStay?.id ?? null,
          reservationCode: res.reservationCode ?? null,
          groupCode: res.groupCode ?? null,
          roomId: res.roomId ?? null,
          roomNumber: res.roomId ? (roomMap.get(res.roomId) ?? null) : null,
          guestDisplayName: res.guestDisplayName,
          guestPhone: res.guestPhone ?? null,
          status: res.status,
          plannedCheckInAt: res.plannedCheckInAt ?? null,
          plannedCheckOutAt: res.plannedCheckOutAt ?? null,
          checkedInAt: stayCheckInDate ? new Date(stayCheckInDate) : null,
          actualCheckInAt: stayCheckInDate ? new Date(stayCheckInDate).toISOString() : null,
          checkedOutAt: null,
          occupantCount:
            stayOccupantCount && stayOccupantCount > 0 ? stayOccupantCount : (res.guestCount ?? 1),
          canCheckIn:
            res.status === ReservationStatus.CONFIRMED ||
            res.status === ReservationStatus.ARRIVAL_READY,
          canCheckOut: false,
        };
      });

      return { items, total };
    }

    // DEPARTURE
    const openStay: Prisma.GuestStayWhereInput = {
      checkedOutAt: null,
      status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
    };
    const dueToday: Prisma.GuestStayWhereInput = {
      ...openStay,
      plannedCheckOutAt: { gte: start, lt: end },
    };
    const overdue: Prisma.GuestStayWhereInput = { ...openStay, plannedCheckOutAt: { lt: start } };
    const checkedOut: Prisma.GuestStayWhereInput = { checkedOutAt: { gte: start, lt: end } };
    const conditionsByStatus = { due_today: dueToday, overdue, checked_out: checkedOut };
    const departureConditions = params.departureStatus
      ? [conditionsByStatus[params.departureStatus]]
      : [dueToday, checkedOut, ...(params.includeOverdue ? [overdue] : [])];

    const searchConditions: Prisma.GuestStayWhereInput[] = q
      ? [
          { guestDisplayName: { contains: q, mode: "insensitive" } },
          { guestPhone: { contains: q, mode: "insensitive" } },
          { reservationCode: { contains: q, mode: "insensitive" } },
          { room: { roomNumber: { contains: q, mode: "insensitive" } } },
          {
            reservation: {
              OR: [
                { reservationCode: { contains: q, mode: "insensitive" } },
                { groupCode: { contains: q, mode: "insensitive" } },
                {
                  group: {
                    OR: [
                      { groupCode: { contains: q, mode: "insensitive" } },
                      { groupName: { contains: q, mode: "insensitive" } },
                      { leadGuestName: { contains: q, mode: "insensitive" } },
                    ],
                  },
                },
              ],
            },
          },
        ]
      : [];

    const where: Prisma.GuestStayWhereInput = {
      AND: [
        { hotelId },
        ...(allowedRoomId ? [{ roomId: allowedRoomId }] : []),
        ...(allowedRoomIds ? [{ roomId: { in: allowedRoomIds } }] : []),
        { OR: departureConditions },
        ...(searchConditions.length > 0 ? [{ OR: searchConditions }] : []),
      ],
    };

    const [total, stays] = await Promise.all([
      this.prisma.guestStay.count({ where }),
      this.prisma.guestStay.findMany({
        where,
        select: {
          id: true,
          hotelId: true,
          roomId: true,
          reservationCode: true,
          guestDisplayName: true,
          guestPhone: true,
          status: true,
          plannedCheckInAt: true,
          plannedCheckOutAt: true,
          checkedInAt: true,
          checkedOutAt: true,
          room: {
            select: {
              id: true,
              roomNumber: true,
            },
          },
          _count: { select: { occupants: true } },
        },
        orderBy: [{ plannedCheckOutAt: "asc" }, { reservationCode: "asc" }, { id: "asc" }],
        skip,
        take: limit,
      }),
    ]);

    const items = stays.map((stay) => {
      const isOperationallyActive =
        (stay.status === GuestStayStatus.ACTIVE ||
          stay.status === GuestStayStatus.CHECKED_IN ||
          stay.status === GuestStayStatus.CHECKOUT_PENDING) &&
        !stay.checkedOutAt;

      return {
        kind: "DEPARTURE" as const,
        reservationId: null,
        stayId: stay.id,
        reservationCode: stay.reservationCode ?? null,
        groupCode: null,
        roomId: stay.roomId ?? null,
        roomNumber: stay.room?.roomNumber ?? null,
        guestDisplayName: stay.guestDisplayName,
        guestPhone: stay.guestPhone ?? null,
        status: stay.status,
        plannedCheckInAt: stay.plannedCheckInAt ?? null,
        plannedCheckOutAt: stay.plannedCheckOutAt ?? null,
        checkedInAt: stay.checkedInAt ?? null,
        checkedOutAt: stay.checkedOutAt ?? null,
        occupantCount: stay._count?.occupants || 1,
        canCheckIn: false,
        canCheckOut: Boolean(isOperationallyActive),
      };
    });

    return { items, total };
  }
}
