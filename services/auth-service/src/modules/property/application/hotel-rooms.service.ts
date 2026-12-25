import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  GuestStayStatus,
  Prisma,
  ReservationStatus,
  RoomBlockKind,
  RoomQRCodeStatus,
  RoomStatus,
} from "@prisma/client";
import {
  addDaysYmd,
  getDayBounds,
  plainDateAtTime,
  resolveTimeZone,
  toYmd,
  todayYmd,
} from "../../../common/time/vietnam-temporal";
import {
  addHours,
  generateOpaqueToken,
  hashOpaqueToken,
} from "../../../common/security/token-hash.util";
import { AppLogger } from "../../../common/logging/app-logger.service";
import {
  ChannexAriSyncTrigger,
  GUEST_REQUEST_EVENT_PUBLISHER,
  NOOP_GUEST_REQUEST_EVENT_PUBLISHER,
  STAY_CHECK_IN_EVENT_PUBLISHER,
  type GuestRequestEventPublisher,
  type StayCheckInEventPublisher,
} from "../../../shared/events";
import { CodesService } from "../../codes/codes-public";
import { HotelAccessService } from "./hotel-access.service";
import { HotelRoomsRepository } from "../infrastructure/repositories/hotel-rooms.repository";
import { NON_SELLABLE_ROOM_STATUSES } from "../infrastructure/repositories/room-checkin-guard.helper";
import type { RoomListRow } from "../infrastructure/repositories/hotel-repository.types";
import type {
  CheckOutBodyInput,
  ConfirmRoomReadyBodyInput,
  CreateRoomBlockBodyInput,
  CreateRoomTypeBodyInput,
  CreateRoomBodyInput,
  CreateRoomsBodyInput,
  CreateStayBodyInput,
  HotelDeparturesQueryInput,
  ListRoomBlocksQueryInput,
  ListRoomsQueryInput,
  QrReasonBodyInput,
  UpdateRoomBodyInput,
  UpdateRoomStatusBodyInput,
  UpdateStayBodyInput,
} from "../domain/schemas/rooms.schema";

import { RequestRealtimeEmitter } from "../../../request-realtime.emitter";

const MANUAL_ROOM_STATUSES = new Set<RoomStatus>([
  RoomStatus.AVAILABLE,
  RoomStatus.PROCESSING,
  RoomStatus.MAINTENANCE,
  RoomStatus.BLOCKED,
]);

const MANUAL_ROOM_STATUS_TRANSITIONS: Partial<Record<RoomStatus, ReadonlySet<RoomStatus>>> = {
  [RoomStatus.AVAILABLE]: new Set([
    RoomStatus.PROCESSING,
    RoomStatus.MAINTENANCE,
    RoomStatus.BLOCKED,
  ]),
  [RoomStatus.PROCESSING]: new Set([RoomStatus.MAINTENANCE, RoomStatus.BLOCKED]),
  [RoomStatus.MAINTENANCE]: new Set([
    RoomStatus.AVAILABLE,
    RoomStatus.PROCESSING,
    RoomStatus.BLOCKED,
  ]),
  [RoomStatus.OUT_OF_SERVICE]: new Set([
    RoomStatus.AVAILABLE,
    RoomStatus.PROCESSING,
    RoomStatus.BLOCKED,
  ]),
  [RoomStatus.BLOCKED]: new Set([
    RoomStatus.AVAILABLE,
    RoomStatus.PROCESSING,
    RoomStatus.MAINTENANCE,
  ]),
};

// Only orphaned OCCUPIED rooms (no active in-house stay) may be reset manually.
const ORPHANED_OCCUPIED_MANUAL_TRANSITIONS: ReadonlySet<RoomStatus> = new Set([
  RoomStatus.AVAILABLE,
  RoomStatus.PROCESSING,
  RoomStatus.MAINTENANCE,
  RoomStatus.BLOCKED,
]);

@Injectable()
export class HotelRoomsService {
  private readonly eventPublisher: GuestRequestEventPublisher;

  constructor(
    private readonly hotelRoomsRepository: HotelRoomsRepository,
    private readonly codesService: CodesService,
    private readonly hotelAccessService: HotelAccessService,
    private readonly logger: AppLogger = new AppLogger(),
    @Optional()
    @Inject(GUEST_REQUEST_EVENT_PUBLISHER)
    eventPublisher?: GuestRequestEventPublisher,
    @Optional()
    @Inject(STAY_CHECK_IN_EVENT_PUBLISHER)
    private readonly stayCheckInPublisher?: StayCheckInEventPublisher,
    @Optional()
    private readonly channexAriSyncTrigger?: ChannexAriSyncTrigger,
  ) {
    this.eventPublisher = eventPublisher ?? NOOP_GUEST_REQUEST_EVENT_PUBLISHER;
  }

  private triggerBlockAvailabilitySync(
    hotelId: string,
    startAt: Date,
    endAt: Date,
    timezone: string,
  ): void {
    const startDate = toYmd(startAt, timezone);
    const rawEndDate = toYmd(endAt, timezone);
    const endDate = rawEndDate > startDate ? addDaysYmd(rawEndDate, -1) : startDate;
    this.channexAriSyncTrigger?.triggerAvailabilitySync(hotelId, startDate, endDate);
  }

  private async emitRoomStatusUpdated(input: {
    hotelId: string;
    roomId: string;
    previousStatus?: RoomStatus | null;
    onlyIfStatusChanged?: boolean;
    room?: {
      roomNumber?: string | null;
      status: RoomStatus;
      updatedAt?: Date | string | null;
    } | null;
  }) {
    try {
      const room =
        input.room ??
        (await this.hotelRoomsRepository.findRoomInHotel(input.hotelId, input.roomId));
      if (!room || (input.onlyIfStatusChanged && room.status === input.previousStatus)) return;

      RequestRealtimeEmitter.emitRoomStatusUpdated({
        hotelId: input.hotelId,
        roomId: input.roomId,
        roomNumber: room.roomNumber ?? null,
        status: room.status,
        previousStatus: input.previousStatus ?? null,
        updatedAt: room.updatedAt ?? null,
      });
    } catch (emitErr) {
      this.logger.warn(`[HotelRoomsService] Realtime room status emit failed: ${emitErr}`);
    }
  }

  async listRoomTypes(actorUserId: string, activeRoleId: string, hotelId: string) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    return { items: await this.hotelRoomsRepository.listRoomTypes(hotelId) };
  }

  async createRoomType(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: CreateRoomTypeBodyInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    return this.hotelRoomsRepository.createRoomType(
      hotelId,
      dto.name,
      dto.basePrice,
      dto.maxOccupancy,
    );
  }

  async updateRoomTypePrice(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    roomTypeId: string,
    basePrice?: number,
    maxOccupancy?: number | null,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    return this.hotelRoomsRepository.updateRoomTypePrice(
      hotelId,
      roomTypeId,
      basePrice,
      maxOccupancy,
    );
  }
  async createRoom(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: CreateRoomBodyInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    return this.createRoomRecord(hotelId, dto);
  }

  async createRooms(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: CreateRoomsBodyInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const seenRoomNumbers = new Set<string>();
    for (const item of dto.items) {
      const normalizedRoomNumber = item.roomNumber.trim().toLowerCase();
      if (seenRoomNumbers.has(normalizedRoomNumber)) {
        throw new ConflictException(
          `Số phòng bị trùng lặp trong danh sách: ${item.roomNumber.trim()}`,
        );
      }
      seenRoomNumbers.add(normalizedRoomNumber);
    }

    const items: Array<Awaited<ReturnType<typeof this.createRoomRecord>>> = [];

    for (const item of dto.items) {
      items.push(await this.createRoomRecord(hotelId, item));
    }

    return { total: items.length, items };
  }

  private async createRoomRecord(hotelId: string, dto: CreateRoomBodyInput) {
    const roomCode = await this.codesService.generateEntityCode("ROOM");
    const publicCode = this.generateQrCode();
    const normalizedFloor = dto.floor
      ?.replace(/\u00a0/g, " ")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/\s*,\s*/g, ", ")
      .replace(/^(?:tầng|tang|lầu|lau|floor)\s+/i, "")
      .trim();
    const room = await this.hotelRoomsRepository.createRoomWithQr({
      hotelId,
      code: roomCode,
      roomNumber: dto.roomNumber.trim(),
      floor: normalizedFloor || undefined,
      zone: dto.zone === null ? null : dto.zone?.trim(),
      type: dto.type?.trim(),
      roomTypeId: dto.roomTypeId,
      newRoomType: dto.newRoomType,
      price: dto.price,
      maxActiveGuestDevices: dto.maxActiveGuestDevices,
      publicCode,
    });

    this.logBusinessEvent("Room created with initial QR code", "ROOM_CREATED", "createRoomRecord", {
      hotelId,
      roomId: room.id,
      roomNumber: room.roomNumber,
      qrCodeId: room.qrCodes[0]?.id,
    });
    return this.toRoomData(room);
  }

  async listRooms(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    query: ListRoomsQueryInput,
  ) {
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.RoomWhereInput = {
      hotelId,
    };

    if (scope.allowedRoomId !== null) {
      where.id = scope.allowedRoomId;
    } else if (scope.allowedRoomIds !== undefined && scope.allowedRoomIds !== null) {
      where.id = { in: scope.allowedRoomIds };
    }

    if (query.unassignedOnly) {
      const assignedRoomIds = await this.hotelRoomsRepository.listAssignedRoomIds(hotelId);
      if (assignedRoomIds.length > 0) {
        if (typeof where.id === "string") {
          where.id = assignedRoomIds.includes(where.id) ? { in: [] } : where.id;
        } else {
          where.id = { ...(where.id as Prisma.StringFilter | undefined), notIn: assignedRoomIds };
        }
      }
    }

    const conditions: Prisma.RoomWhereInput[] = [];

    if (query.status && !query.businessDate) {
      if (query.status === "AVAILABLE") {
        conditions.push({
          status: RoomStatus.AVAILABLE,
          guestStays: {
            none: {
              status: {
                in: [
                  GuestStayStatus.ACTIVE,
                  GuestStayStatus.CHECKED_IN,
                  GuestStayStatus.CHECKOUT_PENDING,
                ],
              },
              checkedOutAt: null,
            },
          },
        });
      } else if (query.status === "OCCUPIED") {
        conditions.push({
          OR: [
            { status: { in: [RoomStatus.OCCUPIED, RoomStatus.RESERVED] } },
            {
              guestStays: {
                some: {
                  status: {
                    in: [
                      GuestStayStatus.ACTIVE,
                      GuestStayStatus.CHECKED_IN,
                      GuestStayStatus.CHECKOUT_PENDING,
                    ],
                  },
                  checkedOutAt: null,
                },
              },
            },
          ],
        });
      } else if (query.status === "RESERVED") {
        const timezone = resolveTimeZone(
          (scope.hotel as { timezone?: string | null } | undefined)?.timezone,
        );
        const now = new Date();
        const { end: todayEnd } = getDayBounds(todayYmd(timezone), timezone);
        conditions.push({
          OR: [
            { status: RoomStatus.RESERVED },
            {
              status: RoomStatus.AVAILABLE,
              reservations: {
                some: {
                  status: {
                    in: [ReservationStatus.CONFIRMED, ReservationStatus.ARRIVAL_READY],
                  },
                  plannedCheckInAt: { lt: todayEnd },
                  plannedCheckOutAt: { gt: now },
                },
              },
            },
            {
              status: RoomStatus.AVAILABLE,
              guestStays: {
                some: {
                  status: GuestStayStatus.RESERVED,
                  plannedCheckInAt: { lt: todayEnd },
                  plannedCheckOutAt: { gt: now },
                },
              },
            },
          ],
        });
      } else if (query.status === "IN_HOUSE") {
        conditions.push({
          guestStays: {
            some: {
              status: {
                in: [
                  GuestStayStatus.ACTIVE,
                  GuestStayStatus.CHECKED_IN,
                  GuestStayStatus.CHECKOUT_PENDING,
                ],
              },
              checkedOutAt: null,
            },
          },
        });
      } else if (query.status === "PROCESSING") {
        conditions.push({ status: RoomStatus.PROCESSING });
      } else if (query.status === "MAINTENANCE") {
        conditions.push({ status: { in: [RoomStatus.MAINTENANCE, RoomStatus.OUT_OF_SERVICE] } });
      } else if (query.status === "BLOCKED") {
        conditions.push({ status: RoomStatus.BLOCKED });
      } else if (query.status === "OVERDUE") {
        conditions.push({
          guestStays: {
            some: {
              status: {
                in: [
                  GuestStayStatus.ACTIVE,
                  GuestStayStatus.CHECKED_IN,
                  GuestStayStatus.CHECKOUT_PENDING,
                ],
              },
              checkedOutAt: null,
              plannedCheckOutAt: { lt: new Date() },
            },
          },
        });
      }
    }

    if (query.floor) {
      where.floor = { equals: query.floor.trim(), mode: "insensitive" };
    }

    if (query.zone) {
      (where as any).zone = { equals: query.zone.trim(), mode: "insensitive" };
    }

    if (query.type) {
      where.type = { equals: query.type.trim(), mode: "insensitive" };
    }
    if (query.roomTypeId) {
      where.roomTypeId = query.roomTypeId;
    }
    if (query.qrStatus) {
      const roomIds = await this.hotelRoomsRepository.findRoomIdsByLatestQrStatus(
        hotelId,
        query.qrStatus,
      );
      conditions.push({ id: { in: roomIds } });
    }

    if (query.vipOnly) {
      conditions.push({
        OR: [
          { type: { contains: "suite", mode: "insensitive" } },
          { type: { contains: "vip", mode: "insensitive" } },
          { type: { contains: "premium", mode: "insensitive" } },
          { type: { contains: "penthouse", mode: "insensitive" } },
        ],
      });
    }

    const q = query.q?.trim();
    if (q) {
      const cleanRoomQ = q.replace(/^(p\.|p|phòng\s*)/i, "").trim();
      const roomNumberConditions: Prisma.RoomWhereInput[] = [
        { roomNumber: { contains: q, mode: "insensitive" } },
      ];
      if (cleanRoomQ && cleanRoomQ !== q) {
        roomNumberConditions.push({ roomNumber: { contains: cleanRoomQ, mode: "insensitive" } });
      }

      if (query.status === "IN_HOUSE") {
        conditions.push({
          OR: [
            ...roomNumberConditions,
            {
              guestStays: {
                some: {
                  status: {
                    in: [
                      GuestStayStatus.ACTIVE,
                      GuestStayStatus.CHECKED_IN,
                      GuestStayStatus.CHECKOUT_PENDING,
                    ],
                  },
                  checkedOutAt: null,
                  OR: [
                    { guestDisplayName: { contains: q, mode: "insensitive" } },
                    { guestPhone: { contains: q } },
                    { reservationCode: { contains: q, mode: "insensitive" } },
                    {
                      reservation: {
                        OR: [
                          { reservationCode: { contains: q, mode: "insensitive" } },
                          { externalBookingCode: { contains: q, mode: "insensitive" } },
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
                  ],
                },
              },
            },
          ],
        });
      } else if (
        query.status === "AVAILABLE" ||
        query.status === "PROCESSING" ||
        query.status === "MAINTENANCE" ||
        query.status === "BLOCKED"
      ) {
        if (roomNumberConditions.length === 1) {
          where.roomNumber = roomNumberConditions[0].roomNumber;
        } else {
          conditions.push({ OR: roomNumberConditions });
        }
      } else {
        // Universal search: roomNumber, active/checked-in guest stays (with occupants), or confirmed reservations
        conditions.push({
          OR: [
            ...roomNumberConditions,
            {
              guestStays: {
                some: {
                  status: {
                    in: [
                      GuestStayStatus.ACTIVE,
                      GuestStayStatus.CHECKED_IN,
                      GuestStayStatus.CHECKOUT_PENDING,
                    ],
                  },
                  checkedOutAt: null,
                  OR: [
                    { guestDisplayName: { contains: q, mode: "insensitive" } },
                    { guestPhone: { contains: q } },
                    { reservationCode: { contains: q, mode: "insensitive" } },
                    {
                      reservation: {
                        OR: [
                          { reservationCode: { contains: q, mode: "insensitive" } },
                          { externalBookingCode: { contains: q, mode: "insensitive" } },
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
                    {
                      occupants: {
                        some: {
                          OR: [
                            { fullName: { contains: q, mode: "insensitive" } },
                            { phone: { contains: q } },
                          ],
                        },
                      },
                    },
                  ],
                },
              },
            },
            {
              reservations: {
                some: {
                  status: {
                    in: [
                      ReservationStatus.CONFIRMED,
                      ReservationStatus.ARRIVAL_READY,
                      ReservationStatus.CHECKED_IN,
                    ],
                  },
                  OR: [
                    { guestDisplayName: { contains: q, mode: "insensitive" } },
                    { guestPhone: { contains: q } },
                    { reservationCode: { contains: q, mode: "insensitive" } },
                    { externalBookingCode: { contains: q, mode: "insensitive" } },
                    { groupCode: { contains: q, mode: "insensitive" } },
                    {
                      group: {
                        OR: [
                          { groupCode: { contains: q, mode: "insensitive" } },
                          { groupName: { contains: q, mode: "insensitive" } },
                          { leadGuestName: { contains: q, mode: "insensitive" } },
                          { leadGuestPhone: { contains: q } },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          ],
        });
      }
    }

    if (conditions.length > 0) {
      where.AND = conditions;
    }

    const result = query.businessDate
      ? await this.hotelRoomsRepository.listRooms(where, (page - 1) * limit, limit, {
          businessDate: query.businessDate,
          ...(query.businessEndDate ? { businessEndDate: query.businessEndDate } : {}),
          timezone: scope.hotel?.timezone,
          ...(query.status ? { filterStatus: query.status } : {}),
        })
      : query.sortBy
        ? await this.hotelRoomsRepository.listRooms(where, (page - 1) * limit, limit, {
            sortBy: query.sortBy,
            sortDirection: query.sortDirection,
          })
        : await this.hotelRoomsRepository.listRooms(where, (page - 1) * limit, limit);
    const actor = await this.hotelAccessService.loadActorContext(actorUserId, activeRoleId);
    const permissions = actor.permissions ?? new Set<string>();
    const canViewStayContext = [
      "hotel.stays.view",
      "hotel.stays.manage",
      "hotel.stays.check-in",
      "hotel.stays.check-out",
    ].some((permission) => permissions.has(permission));
    const canViewReservationContext = [
      "hotel.reservations.view",
      "hotel.reservations.manage",
      "hotel.stays.check-in",
    ].some((permission) => permissions.has(permission));
    const totalPages = Math.ceil(result.total / limit);
    return {
      businessDate: query.businessDate ?? null,
      page,
      limit,
      total: result.total,
      totalItems: result.total,
      totalPages,
      floors: result.floors,
      types: result.types,
      totalAvailable: result.totalAvailable,
      byStatus: result.byStatus,
      items: result.items.map((row) =>
        this.toRoomData(
          row,
          { canViewStayContext, canViewReservationContext },
          (scope.hotel as { timezone?: string | null } | undefined)?.timezone,
        ),
      ),
    };
  }

  async listPriorityAlerts(actorUserId: string, activeRoleId: string, hotelId: string) {
    const scope = (await this.hotelAccessService.resolveRoomScope?.(
      actorUserId,
      activeRoleId,
      hotelId,
    )) ?? { hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" };
    const actor = await this.hotelAccessService.loadActorContext?.(actorUserId, activeRoleId);
    const permissions = actor?.permissions ?? new Set<string>();
    const hasElevatedView = Boolean(actor?.isSuperAdmin || actor?.isTenantOwner);
    const canViewStayContext =
      hasElevatedView ||
      [
        "hotel.stays.view",
        "hotel.stays.manage",
        "hotel.stays.check-in",
        "hotel.stays.check-out",
      ].some((permission) => permissions.has(permission));
    const canViewReservationContext =
      hasElevatedView ||
      ["hotel.reservations.view", "hotel.reservations.manage", "hotel.stays.check-in"].some(
        (permission) => permissions.has(permission),
      );

    const timezone = resolveTimeZone((scope.hotel as any)?.timezone);
    const businessDate = todayYmd(timezone);
    const { start: todayStart, end: todayEnd } = getDayBounds(businessDate, timezone);
    const now = new Date();

    const inputs = await this.hotelRoomsRepository.findPriorityAlertInputs(hotelId, {
      allowedRoomId: scope.allowedRoomId,
      allowedRoomIds: scope.allowedRoomIds,
      todayEnd,
    });

    const arrivalRoomIds = new Set<string>();
    for (const r of inputs.reservations) {
      if (r.roomId) arrivalRoomIds.add(r.roomId);
    }
    for (const s of inputs.reservedStays) {
      if (s.roomId) arrivalRoomIds.add(s.roomId);
    }

    const activeStayByRoomId = new Map<string, (typeof inputs.activeStays)[number]>();
    for (const stay of inputs.activeStays) {
      if (stay.roomId && !activeStayByRoomId.has(stay.roomId)) {
        activeStayByRoomId.set(stay.roomId, stay);
      }
    }

    type AlertCategory =
      | "OVERDUE_ARRIVAL"
      | "DUE_TODAY_ARRIVAL"
      | "OVERDUE_CHECKOUT"
      | "DUE_TODAY_CHECKOUT"
      | "DIRTY_ROOM"
      | "BLOCKED_OR_MAINTENANCE";

    type PriorityAlertItem = {
      id: string;
      category: AlertCategory;
      severity: "CRITICAL" | "HIGH" | "MEDIUM";
      priorityRank: number;
      roomId: string | null;
      roomNumber: string | null;
      floor: string | null;
      zone: string | null;
      roomType: string | null;
      roomStatus: string | null;
      roomUpdatedAt: Date | null;
      reservationId: string | null;
      stayId: string | null;
      reservationCode: string | null;
      externalBookingCode?: string | null;
      bookingChannel?: string | null;
      groupCode: string | null;
      sourceType: "RESERVATION" | "STAY" | "ROOM";
      status: string;
      guestDisplayName: string | null;
      guestPhone: string | null;
      guestCount: number | null;
      plannedCheckInAt: Date | null;
      plannedCheckOutAt: Date | null;
      createdAt?: Date | null;
      blockerCode: string | null;
    };

    const items: PriorityAlertItem[] = [];
    const summary = {
      overdueArrivals: 0,
      dueTodayArrivals: 0,
      overdueCheckouts: 0,
      dueTodayCheckouts: 0,
      dirtyRooms: 0,
      blockedOrMaintenance: 0,
      turnaroundConflicts: 0,
    };

    const getArrivalBlockerCode = (roomId: string | null, roomStatus?: string | null) => {
      if (!roomId) return "UNASSIGNED_ROOM";
      if (roomStatus === RoomStatus.PROCESSING) return "ROOM_PROCESSING";
      if (roomStatus === RoomStatus.OCCUPIED) return "ROOM_OCCUPIED";
      if (roomStatus === RoomStatus.MAINTENANCE || roomStatus === RoomStatus.OUT_OF_SERVICE) {
        return "ROOM_MAINTENANCE";
      }
      if (roomStatus === RoomStatus.BLOCKED) return "ROOM_BLOCKED";
      return null;
    };

    if (canViewReservationContext) {
      for (const res of inputs.reservations) {
        const timeoutBase = res.createdAt ?? res.plannedCheckInAt;
        const isOverdue = timeoutBase.getTime() + 12 * 60 * 60 * 1000 < now.getTime();
        const blockerCode = getArrivalBlockerCode(res.roomId, res.room?.status);
        if (blockerCode) summary.turnaroundConflicts += 1;
        if (isOverdue) summary.overdueArrivals += 1;
        else summary.dueTodayArrivals += 1;

        items.push({
          id: `res:${res.id}`,
          category: isOverdue ? "OVERDUE_ARRIVAL" : "DUE_TODAY_ARRIVAL",
          severity: isOverdue ? "CRITICAL" : blockerCode ? "HIGH" : "MEDIUM",
          priorityRank: isOverdue ? 1 : blockerCode ? 4 : 5,
          roomId: res.roomId ?? null,
          roomNumber: res.room?.roomNumber ?? null,
          floor: res.room?.floor ?? null,
          zone: (res.room as any)?.zone ?? null,
          roomType: res.room?.type ?? res.roomTypeSnapshot ?? null,
          roomStatus: res.room?.status ?? null,
          roomUpdatedAt: res.room?.updatedAt ?? null,
          reservationId: res.id,
          stayId: null,
          reservationCode: res.reservationCode,
          externalBookingCode: res.externalBookingCode ?? null,
          bookingChannel: res.bookingChannel ?? null,
          groupCode: res.groupCode ?? null,
          sourceType: "RESERVATION",
          status: res.status,
          guestDisplayName: res.guestDisplayName,
          guestPhone: res.guestPhone ?? null,
          guestCount: res.guestCount ?? null,
          plannedCheckInAt: res.plannedCheckInAt,
          plannedCheckOutAt: res.plannedCheckOutAt,
          createdAt: res.createdAt ?? null,
          blockerCode,
        });
      }

      for (const stay of inputs.reservedStays) {
        const timeoutBase = stay.createdAt ?? stay.plannedCheckInAt;
        const isOverdue = timeoutBase.getTime() + 12 * 60 * 60 * 1000 < now.getTime();
        const blockerCode = getArrivalBlockerCode(stay.roomId, stay.room?.status);
        if (blockerCode) summary.turnaroundConflicts += 1;
        if (isOverdue) summary.overdueArrivals += 1;
        else summary.dueTodayArrivals += 1;

        items.push({
          id: `reserved-stay:${stay.id}`,
          category: isOverdue ? "OVERDUE_ARRIVAL" : "DUE_TODAY_ARRIVAL",
          severity: isOverdue ? "CRITICAL" : blockerCode ? "HIGH" : "MEDIUM",
          priorityRank: isOverdue ? 1 : blockerCode ? 4 : 5,
          roomId: stay.roomId,
          roomNumber: stay.room?.roomNumber ?? null,
          floor: stay.room?.floor ?? null,
          zone: (stay.room as any)?.zone ?? null,
          roomType: stay.room?.type ?? null,
          roomStatus: stay.room?.status ?? null,
          roomUpdatedAt: stay.room?.updatedAt ?? null,
          reservationId: null,
          stayId: stay.id,
          reservationCode: stay.reservationCode,
          groupCode: null,
          sourceType: "STAY",
          status: stay.status,
          guestDisplayName: stay.guestDisplayName,
          guestPhone: stay.guestPhone ?? null,
          guestCount: null,
          plannedCheckInAt: stay.plannedCheckInAt,
          plannedCheckOutAt: stay.plannedCheckOutAt,
          createdAt: stay.createdAt ?? null,
          blockerCode,
        });
      }
    }

    if (canViewStayContext) {
      for (const stay of inputs.activeStays) {
        const isOverdue = stay.plannedCheckOutAt.getTime() < now.getTime();
        const hasArrivalToday = Boolean(stay.roomId && arrivalRoomIds.has(stay.roomId));
        const isNonSellableRoom = Boolean(
          stay.room &&
          (stay.room.status === RoomStatus.MAINTENANCE ||
            stay.room.status === RoomStatus.BLOCKED ||
            stay.room.status === RoomStatus.OUT_OF_SERVICE),
        );
        const blockerCode = isNonSellableRoom
          ? "NON_SELLABLE_WITH_ACTIVE_STAY"
          : hasArrivalToday
            ? "ROOM_OCCUPIED"
            : null;
        if (isOverdue) summary.overdueCheckouts += 1;
        else if (stay.plannedCheckOutAt.getTime() < todayEnd.getTime())
          summary.dueTodayCheckouts += 1;

        items.push({
          id: `stay:${stay.id}`,
          category: isOverdue ? "OVERDUE_CHECKOUT" : "DUE_TODAY_CHECKOUT",
          severity: isOverdue
            ? "CRITICAL"
            : hasArrivalToday || isNonSellableRoom
              ? "HIGH"
              : "MEDIUM",
          priorityRank: isOverdue ? 2 : hasArrivalToday ? 3 : 4,
          roomId: stay.roomId,
          roomNumber: stay.room?.roomNumber ?? null,
          floor: stay.room?.floor ?? null,
          zone: (stay.room as any)?.zone ?? null,
          roomType: stay.room?.type ?? null,
          roomStatus: stay.room?.status ?? null,
          roomUpdatedAt: stay.room?.updatedAt ?? null,
          reservationId: stay.reservation?.id ?? null,
          stayId: stay.id,
          reservationCode: stay.reservationCode,
          groupCode: stay.reservation?.groupCode ?? null,
          sourceType: "STAY",
          status: stay.status,
          guestDisplayName: stay.guestDisplayName,
          guestPhone: stay.guestPhone ?? null,
          guestCount: null,
          plannedCheckInAt: stay.plannedCheckInAt,
          plannedCheckOutAt: stay.plannedCheckOutAt,
          blockerCode,
        });
      }
    }

    for (const room of inputs.operationalRooms) {
      if (room.status === RoomStatus.PROCESSING) {
        summary.dirtyRooms += 1;
        const hasArrivalToday = arrivalRoomIds.has(room.id);
        items.push({
          id: `room:${room.id}`,
          category: "DIRTY_ROOM",
          severity: hasArrivalToday ? "HIGH" : "MEDIUM",
          priorityRank: hasArrivalToday ? 3 : 6,
          roomId: room.id,
          roomNumber: room.roomNumber,
          floor: room.floor ?? null,
          zone: (room as any).zone ?? null,
          roomType: room.type ?? null,
          roomStatus: room.status,
          roomUpdatedAt: room.updatedAt,
          reservationId: null,
          stayId: null,
          reservationCode: null,
          groupCode: null,
          sourceType: "ROOM",
          status: room.status,
          guestDisplayName: null,
          guestPhone: null,
          guestCount: null,
          plannedCheckInAt: null,
          plannedCheckOutAt: null,
          blockerCode: hasArrivalToday ? "RESERVATION_TODAY_ON_DIRTY_ROOM" : null,
        });
      } else {
        const hasArrivalToday = arrivalRoomIds.has(room.id);
        const hasActiveStay = activeStayByRoomId.has(room.id);
        if (hasArrivalToday || hasActiveStay) {
          summary.blockedOrMaintenance += 1;
          items.push({
            id: `room:${room.id}`,
            category: "BLOCKED_OR_MAINTENANCE",
            severity: "HIGH",
            priorityRank: 3,
            roomId: room.id,
            roomNumber: room.roomNumber,
            floor: room.floor ?? null,
            zone: (room as any).zone ?? null,
            roomType: room.type ?? null,
            roomStatus: room.status,
            roomUpdatedAt: room.updatedAt,
            reservationId: null,
            stayId: null,
            reservationCode: null,
            groupCode: null,
            sourceType: "ROOM",
            status: room.status,
            guestDisplayName: null,
            guestPhone: null,
            guestCount: null,
            plannedCheckInAt: null,
            plannedCheckOutAt: null,
            blockerCode: hasActiveStay ? "NON_SELLABLE_WITH_ACTIVE_STAY" : "ROOM_BLOCKED",
          });
        }
      }
    }

    items.sort((a, b) => {
      if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
      const aTime =
        (a.plannedCheckInAt ?? a.plannedCheckOutAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const bTime =
        (b.plannedCheckInAt ?? b.plannedCheckOutAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      if (aTime !== bTime) return aTime - bTime;
      return (a.roomNumber ?? "ZZZ").localeCompare(b.roomNumber ?? "ZZZ");
    });

    return {
      generatedAt: now.toISOString(),
      businessDate,
      timezone,
      total: items.length,
      summary,
      items,
    };
  }

  async updateRoom(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    roomId: string,
    dto: UpdateRoomBodyInput,
  ) {
    if (this.hotelAccessService.assertRoomAccess) {
      await this.hotelAccessService.assertRoomAccess(actorUserId, activeRoleId, hotelId, roomId);
    } else {
      await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    }

    const currentRoom = await this.hotelRoomsRepository.findRoomInHotel(hotelId, roomId);
    if (!currentRoom) {
      throw new NotFoundException("Không tìm thấy phòng");
    }

    const selectedType =
      dto.roomTypeId || dto.type
        ? await this.hotelRoomsRepository.resolveRoomType(hotelId, dto)
        : null;
    const normalizedUpdateFloor =
      dto.floor === null
        ? null
        : dto.floor
            ?.replace(/\u00a0/g, " ")
            .trim()
            .replace(/\s+/g, " ")
            .replace(/\s*,\s*/g, ", ")
            .replace(/^(?:tầng|tang|lầu|lau|floor)\s+/i, "")
            .trim() || undefined;
    const room = await this.hotelRoomsRepository.updateRoomInHotel(hotelId, roomId, {
      roomNumber: dto.roomNumber?.trim(),
      floor: normalizedUpdateFloor,
      zone: dto.zone === null ? null : dto.zone?.trim(),
      ...(selectedType
        ? { type: selectedType.name, roomType: { connect: { id: selectedType.id } } }
        : {}),
      price: dto.price,
      maxActiveGuestDevices: dto.maxActiveGuestDevices,
    } satisfies Prisma.RoomUpdateInput);

    if (!room) {
      throw new NotFoundException("Không tìm thấy phòng");
    }

    this.logBusinessEvent("Room updated", "ROOM_UPDATED", "updateRoom", {
      actorUserId,
      hotelId,
      roomId,
    });
    return this.toRoomData(room);
  }

  async updateRoomStatus(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    roomId: string,
    dto: UpdateRoomStatusBodyInput,
  ) {
    const hotel = this.hotelAccessService.assertRoomAccess
      ? await this.hotelAccessService.assertRoomAccess(actorUserId, activeRoleId, hotelId, roomId)
      : await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);

    if (dto.status && !MANUAL_ROOM_STATUSES.has(dto.status)) {
      throw new BadRequestException(
        "Chỉ có thể đổi phòng sang TRỐNG, CHỜ DỌN, BẢO TRÌ hoặc ĐÃ KHÓA.",
      );
    }

    const currentRoom = await this.hotelRoomsRepository.findRoomInHotel(hotelId, roomId);
    if (!currentRoom) {
      throw new NotFoundException("Không tìm thấy phòng");
    }

    if (currentRoom.status === dto.status) {
      return this.toRoomData(currentRoom);
    }

    if (dto.status === RoomStatus.BLOCKED && currentRoom.guestStays.length > 0) {
      throw new ConflictException(
        "Không thể khóa phòng khi khách đang lưu trú. Hãy xử lý hoặc chuyển phòng cho khách trước.",
      );
    }

    if (dto.status === RoomStatus.BLOCKED || dto.status === RoomStatus.MAINTENANCE) {
      const conflictingReservation =
        await this.hotelRoomsRepository.findActiveFutureReservationsForRoom?.(hotelId, roomId);
      if (conflictingReservation) {
        const timezone = resolveTimeZone(
          (hotel as { timezone?: string | null } | undefined)?.timezone,
        );
        const fromYmd = toYmd(new Date(conflictingReservation.plannedCheckInAt), timezone);
        const toYmdStr = toYmd(new Date(conflictingReservation.plannedCheckOutAt), timezone);
        throw new ConflictException(
          `Không thể ${dto.status === RoomStatus.BLOCKED ? "khóa" : "chuyển bảo trì"} phòng khi đang có đơn đặt trước hiệu lực (${conflictingReservation.reservationCode} - ${conflictingReservation.guestDisplayName}, từ ${fromYmd} đến ${toYmdStr}). Vui lòng đổi phòng hoặc hủy đơn đặt trước.`,
        );
      }
    }

    const isOrphanedOccupied =
      currentRoom.status === RoomStatus.OCCUPIED && currentRoom.guestStays.length === 0;
    const allowedTransitions = isOrphanedOccupied
      ? ORPHANED_OCCUPIED_MANUAL_TRANSITIONS
      : MANUAL_ROOM_STATUS_TRANSITIONS[currentRoom.status];

    if (!allowedTransitions?.has(dto.status)) {
      throw new ConflictException(
        dto.status === RoomStatus.AVAILABLE && currentRoom.status === RoomStatus.PROCESSING
          ? "Phòng CHỜ DỌN chỉ được chuyển sang TRỐNG bằng thao tác xác nhận đã dọn xong."
          : `Không thể chuyển trạng thái phòng từ ${currentRoom.status} sang ${dto.status}.`,
      );
    }

    const room = await this.hotelRoomsRepository.updateRoomInHotel(
      hotelId,
      roomId,
      { status: dto.status } satisfies Prisma.RoomUpdateInput,
      { status: currentRoom.status, updatedAt: dto.expectedUpdatedAt },
    );

    if (!room) {
      throw new NotFoundException("Không tìm thấy phòng");
    }

    this.logBusinessEvent("Room status updated", "ROOM_STATUS_UPDATED", "updateRoomStatus", {
      actorUserId,
      hotelId,
      roomId,
      status: room.status,
    });

    await this.emitRoomStatusUpdated({
      hotelId,
      roomId: room.id,
      previousStatus: currentRoom.status,
      room,
    });

    if (
      NON_SELLABLE_ROOM_STATUSES.includes(currentRoom.status) !==
      NON_SELLABLE_ROOM_STATUSES.includes(room.status)
    ) {
      const timezone = resolveTimeZone(
        (hotel as { timezone?: string | null } | undefined)?.timezone,
      );
      const today = todayYmd(timezone);
      this.channexAriSyncTrigger?.triggerAvailabilitySync(hotelId, today, addDaysYmd(today, 30));
    }

    return this.toRoomData(room);
  }

  async confirmRoomReady(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    roomId: string,
    dto: ConfirmRoomReadyBodyInput,
  ) {
    if (this.hotelAccessService.assertRoomAccess) {
      await this.hotelAccessService.assertRoomAccess(actorUserId, activeRoleId, hotelId, roomId);
    } else {
      await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    }

    const room = await this.hotelRoomsRepository.confirmRoomReady(
      hotelId,
      roomId,
      dto.expectedUpdatedAt,
    );
    if (!room) {
      throw new NotFoundException("Không tìm thấy phòng");
    }

    this.logBusinessEvent("Room confirmed ready", "ROOM_READY_CONFIRMED", "confirmRoomReady", {
      actorUserId,
      hotelId,
      roomId,
      previousStatus: RoomStatus.PROCESSING,
      newStatus: RoomStatus.AVAILABLE,
    });

    await this.emitRoomStatusUpdated({
      hotelId,
      roomId: room.id,
      previousStatus: RoomStatus.PROCESSING,
      room,
    });

    return this.toRoomData(room);
  }

  async listRoomBlocks(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    roomId: string,
    query: ListRoomBlocksQueryInput = {},
  ) {
    const hotel = this.hotelAccessService.assertRoomAccess
      ? await this.hotelAccessService.assertRoomAccess(actorUserId, activeRoleId, hotelId, roomId)
      : await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertRoomInHotel(hotelId, roomId);
    const timezone = resolveTimeZone((hotel as { timezone?: string | null } | undefined)?.timezone);
    const from = query.from ? getDayBounds(query.from, timezone).start : undefined;
    const to = query.to ? getDayBounds(query.to, timezone).end : undefined;
    const blocks = await this.hotelRoomsRepository.listActiveRoomBlocks(
      hotelId,
      roomId,
      from || to ? { from, to } : undefined,
    );

    return {
      items: blocks.map((block: any) => this.toRoomBlockData(block, timezone)),
    };
  }

  async createRoomBlock(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    roomId: string,
    dto: CreateRoomBlockBodyInput,
  ) {
    const hotel = this.hotelAccessService.assertRoomAccess
      ? await this.hotelAccessService.assertRoomAccess(actorUserId, activeRoleId, hotelId, roomId)
      : await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertRoomInHotel(hotelId, roomId);
    const timezone = resolveTimeZone((hotel as { timezone?: string | null } | undefined)?.timezone);
    const startAt = dto.startAt
      ? new Date(dto.startAt)
      : plainDateAtTime(dto.startDate!, "14:00:00", timezone);
    const endAt = dto.endAt
      ? new Date(dto.endAt)
      : plainDateAtTime(dto.endDate!, "12:00:00", timezone);

    if (endAt <= startAt) {
      throw new BadRequestException("Thời điểm kết thúc phải sau thời điểm bắt đầu");
    }

    const created = await this.hotelRoomsRepository.createRoomBlock({
      hotelId,
      roomId,
      kind: dto.kind ?? RoomBlockKind.BLOCKED,
      startAt,
      endAt,
      reason: dto.reason ?? null,
      actorUserId,
      timezone,
    });

    this.logBusinessEvent("Room block created", "ROOM_BLOCK_CREATED", "createRoomBlock", {
      actorUserId,
      hotelId,
      roomId,
      blockId: created.id,
      kind: created.kind,
    });

    await this.emitRoomStatusUpdated({
      hotelId,
      roomId,
    });

    this.triggerBlockAvailabilitySync(hotelId, created.startAt, created.endAt, timezone);

    return this.toRoomBlockData(created, timezone);
  }

  async releaseRoomBlock(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    roomId: string,
    blockId: string,
  ) {
    const hotel = this.hotelAccessService.assertRoomAccess
      ? await this.hotelAccessService.assertRoomAccess(actorUserId, activeRoleId, hotelId, roomId)
      : await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    await this.assertRoomInHotel(hotelId, roomId);

    const released = await this.hotelRoomsRepository.releaseRoomBlock(
      hotelId,
      roomId,
      blockId,
      actorUserId,
    );
    if (!released) {
      throw new NotFoundException("Không tìm thấy lịch khóa/bảo trì đang hiệu lực");
    }

    this.logBusinessEvent("Room block released", "ROOM_BLOCK_RELEASED", "releaseRoomBlock", {
      actorUserId,
      hotelId,
      roomId,
      blockId: released.id,
    });

    await this.emitRoomStatusUpdated({
      hotelId,
      roomId,
    });

    const timezone = resolveTimeZone((hotel as { timezone?: string | null } | undefined)?.timezone);
    this.triggerBlockAvailabilitySync(hotelId, released.startAt, released.endAt, timezone);

    return {
      id: released.id,
      roomId: released.roomId,
      releasedAt: released.releasedAt,
    };
  }

  async createStay(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: CreateStayBodyInput,
  ) {
    const hotel =
      (await this.hotelAccessService.assertRoomAccess?.(
        actorUserId,
        activeRoleId,
        hotelId,
        dto.roomId,
      )) ?? (await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId));
    const room = await this.hotelRoomsRepository.findRoomInHotel(hotelId, dto.roomId);
    if (!room) {
      throw new NotFoundException("Không tìm thấy phòng");
    }

    if (dto.plannedCheckInAt > new Date()) {
      if (NON_SELLABLE_ROOM_STATUSES.includes(room.status)) {
        throw new ConflictException("Phòng đang bảo trì hoặc tạm khóa");
      }
    } else if (room.status !== RoomStatus.AVAILABLE) {
      throw new BadRequestException("Phòng không khả dụng để đặt giữ chỗ");
    }

    const stay = await this.hotelRoomsRepository.createStay({
      hotelId,
      roomId: dto.roomId,
      guestDisplayName: dto.guestDisplayName.trim(),
      guestPhone: dto.guestPhone?.trim(),
      guestIdentityNumber: dto.guestIdentityNumber,
      guestDateOfBirth: dto.guestDateOfBirth?.trim(),
      guestGender: dto.guestGender?.trim(),
      guestNationality: dto.guestNationality?.trim(),
      guestResidencePlace: dto.guestResidencePlace?.trim(),
      plannedCheckInAt: dto.plannedCheckInAt,
      plannedCheckOutAt: dto.plannedCheckOutAt,
      billingMode: dto.billingMode,
      hourlyDurationHours: dto.billingMode === "HOURLY" ? (dto.hourlyDurationHours ?? null) : null,
      nightlyRateSnapshot: dto.nightlyRateSnapshot,
      createdByUserId: actorUserId,
      tenantId: hotel.tenantId,
      occupants: dto.occupants,
      reservationCode: dto.reservationCode?.trim() || undefined,
      generateReservationCode: (tx) => this.codesService.generateEntityCode("RESERVATION", tx),
      generateFolioNumber: (tx) => this.codesService.generateEntityCode("FOLIO", tx),
    });

    await this.emitRoomStatusUpdated({
      hotelId,
      roomId: dto.roomId,
      previousStatus: room.status,
      onlyIfStatusChanged: true,
    });

    return this.toStayData(stay);
  }

  async listDepartures(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    query: HotelDeparturesQueryInput,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const scope = await this.hotelAccessService.resolveRoomScope(
      actorUserId,
      activeRoleId,
      hotelId,
    );
    const allowedRoomIds = scope.allowedRoomId
      ? [scope.allowedRoomId]
      : (scope.allowedRoomIds ?? (scope.mode === "ROOM_EXCLUSIVE" ? [] : null));
    const { start, end } = getDayBounds(query.date);
    const { total, items } = await this.hotelRoomsRepository.findDailyMovementsByHotel(hotelId, {
      kind: "DEPARTURE",
      start,
      end,
      allowedRoomIds,
      page: query.page,
      limit: query.limit,
      q: query.q,
      includeOverdue: true,
      departureStatus: query.status,
    });
    return {
      total,
      page: query.page,
      limit: query.limit,
      items: items.map((item) => ({
        id: item.stayId,
        roomId: item.roomId,
        roomNumber: item.roomNumber,
        guestDisplayName: item.guestDisplayName,
        plannedCheckOutAt: item.plannedCheckOutAt,
        checkedOutAt: item.checkedOutAt,
        status: item.checkedOutAt
          ? "CHECKED_OUT"
          : item.plannedCheckOutAt && item.plannedCheckOutAt < start
            ? "OVERDUE"
            : "DUE_TODAY",
      })),
    };
  }

  async getDepartureRoom(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    stayId: string,
  ) {
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);
    const stay = await this.hotelRoomsRepository.findStayInHotel(hotelId, stayId);
    if (!stay) throw new NotFoundException("Không tìm thấy lượt lưu trú");
    await this.hotelAccessService.assertRoomAccess(actorUserId, activeRoleId, hotelId, stay.roomId);
    const room = await this.hotelRoomsRepository.findRoomInHotel(hotelId, stay.roomId);
    if (!room) throw new NotFoundException("Không tìm thấy phòng");
    return {
      id: room.id,
      roomNumber: room.roomNumber,
      type: room.type,
      floor: room.floor,
      status: room.status,
      price: room.price,
      activeStay: this.toStayData(stay),
    };
  }

  async checkInStay(actorUserId: string, activeRoleId: string, hotelId: string, stayId: string) {
    const stay = await this.hotelRoomsRepository.findStayInHotel(hotelId, stayId);
    if (!stay) {
      throw new NotFoundException("Không tìm thấy lượt lưu trú");
    }
    const hotel =
      (await this.hotelAccessService.assertRoomAccess?.(
        actorUserId,
        activeRoleId,
        hotelId,
        stay.roomId,
      )) ?? (await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId));

    if (stay.status !== GuestStayStatus.RESERVED && stay.status !== GuestStayStatus.ACTIVE) {
      throw new BadRequestException("Không thể check-in lượt lưu trú từ trạng thái hiện tại");
    }

    const room = await this.hotelRoomsRepository.findRoomInHotel(hotelId, stay.roomId);
    if (!room) {
      throw new NotFoundException("Không tìm thấy phòng");
    }

    if (room.status !== RoomStatus.RESERVED && room.status !== RoomStatus.AVAILABLE) {
      throw new ConflictException("Phòng chưa sẵn sàng để check-in");
    }

    const accessCode = this.generateAccessCode();
    const result = await this.hotelRoomsRepository.checkInStay({
      hotelId,
      stayId,
      roomId: stay.roomId,
      actorUserId,
      accessCodeHash: hashOpaqueToken(accessCode),
      accessCodeExpiresAt: addHours(new Date(), 24),
      tenantId: hotel.tenantId,
      generateFolioNumber: (tx) => this.codesService.generateEntityCode("FOLIO", tx),
    });

    this.stayCheckInPublisher?.publishStayCheckedIn({
      hotelId,
      stayId: result.stay.id,
      actorUserId,
    });

    await this.emitRoomStatusUpdated({
      hotelId,
      roomId: stay.roomId,
      previousStatus: room.status,
    });

    return {
      stay: this.toStayData(result.stay),
      roomQrCode: this.toQrData(result.roomQrCode),
      accessCode,
    };
  }

  async updateStay(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    stayId: string,
    dto: UpdateStayBodyInput,
  ) {
    const stay = await this.hotelRoomsRepository.findStayInHotel(hotelId, stayId);
    if (!stay) {
      throw new NotFoundException("Không tìm thấy lượt lưu trú");
    }
    const scope =
      (await this.hotelAccessService.resolveRoomScope?.(actorUserId, activeRoleId, hotelId)) ??
      ({ hotel: {} as any, allowedRoomId: null, mode: "HOTEL_WIDE" } as const);
    const hotel = this.hotelAccessService.assertRoomAccess
      ? await this.hotelAccessService.assertRoomAccess(
          actorUserId,
          activeRoleId,
          hotelId,
          stay.roomId,
        )
      : await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);

    const isRoomMove = Boolean(dto.roomId && dto.roomId !== stay.roomId);
    if (isRoomMove && dto.roomId && this.hotelAccessService.assertRoomAccess) {
      await this.hotelAccessService.assertRoomAccess(
        actorUserId,
        activeRoleId,
        hotelId,
        dto.roomId,
      );
    }

    const effectiveRoomIdForCheck =
      dto.roomId && dto.roomId !== stay.roomId ? dto.roomId : stay.roomId;

    if (dto.plannedCheckOutAt && dto.plannedCheckOutAt <= stay.plannedCheckInAt) {
      throw new BadRequestException("Thời gian check-out mới phải sau thời gian check-in");
    }

    if (dto.plannedCheckOutAt && dto.plannedCheckOutAt > stay.plannedCheckOutAt) {
      const nextReservation = await this.hotelRoomsRepository.findNextReservationInRoom(
        hotelId,
        effectiveRoomIdForCheck,
        stay.plannedCheckInAt,
        dto.plannedCheckOutAt,
      );
      if (nextReservation) {
        const nextDate = toYmd(
          nextReservation.plannedCheckInAt,
          resolveTimeZone((hotel as any)?.timezone ?? (scope.hotel as any)?.timezone),
        );
        throw new ConflictException(
          `Không thể gia hạn: Phòng đã có lịch đặt của khách ${nextReservation.guestDisplayName} từ ngày ${nextDate}`,
        );
      }
    }

    const updated = await this.hotelRoomsRepository.updateStay(hotelId, stayId, dto);
    if (!updated) {
      throw new NotFoundException("Không tìm thấy lượt lưu trú");
    }

    if (dto.plannedCheckOutAt) {
      this.stayCheckInPublisher?.publishStayDepartureChanged?.({
        hotelId,
        stayId,
        actorUserId,
      });
    }

    if (isRoomMove && dto.roomId) {
      await this.emitRoomStatusUpdated({
        hotelId,
        roomId: stay.roomId,
        previousStatus: RoomStatus.OCCUPIED,
      });
      await this.emitRoomStatusUpdated({
        hotelId,
        roomId: dto.roomId,
        previousStatus: RoomStatus.AVAILABLE,
      });
    } else {
      await this.emitRoomStatusUpdated({
        hotelId,
        roomId: stay.roomId,
        previousStatus: RoomStatus.OCCUPIED,
      });
    }

    return this.toStayData(updated);
  }

  async createAndCheckInStay(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: CreateStayBodyInput,
  ) {
    const hotel =
      (await this.hotelAccessService.assertRoomAccess?.(
        actorUserId,
        activeRoleId,
        hotelId,
        dto.roomId,
      )) ?? (await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId));

    if (!dto.guestDisplayName?.trim()) {
      throw new BadRequestException("Tên khách là bắt buộc để check-in");
    }

    if (dto.plannedCheckOutAt <= dto.plannedCheckInAt) {
      throw new BadRequestException("Thời gian check-out phải sau thời gian check-in");
    }

    const accessCode = this.generateAccessCode();
    const result = await this.hotelRoomsRepository.createAndCheckInStay({
      hotelId,
      roomId: dto.roomId,
      guestDisplayName: dto.guestDisplayName.trim(),
      groupCode: dto.groupCode?.trim() || undefined,
      groupLeadGuestName: dto.groupLeadGuestName?.trim() || undefined,
      groupLeadGuestPhone: dto.groupLeadGuestPhone?.trim() || undefined,
      guestPhone: dto.guestPhone?.trim(),
      guestIdentityNumber: dto.guestIdentityNumber,
      guestDateOfBirth: dto.guestDateOfBirth?.trim(),
      guestGender: dto.guestGender?.trim(),
      guestNationality: dto.guestNationality?.trim(),
      guestResidencePlace: dto.guestResidencePlace?.trim(),
      plannedCheckInAt: dto.plannedCheckInAt,
      plannedCheckOutAt: dto.plannedCheckOutAt,
      billingMode: dto.billingMode,
      hourlyDurationHours: dto.billingMode === "HOURLY" ? (dto.hourlyDurationHours ?? null) : null,
      nightlyRateSnapshot: dto.nightlyRateSnapshot,
      createdByUserId: actorUserId,
      actorUserId,
      occupants: dto.occupants,
      accessCodeHash: hashOpaqueToken(accessCode),
      accessCodeExpiresAt: addHours(new Date(), 24),
      tenantId: hotel.tenantId,
      reservationCode: dto.reservationCode?.trim() || undefined,
      generateReservationCode: (tx) => this.codesService.generateEntityCode("RESERVATION", tx),
      generateFolioNumber: (tx) => this.codesService.generateEntityCode("FOLIO", tx),
    });

    this.stayCheckInPublisher?.publishStayCheckedIn({
      hotelId,
      stayId: result.stay.id,
      actorUserId,
    });

    await this.emitRoomStatusUpdated({
      hotelId,
      roomId: dto.roomId,
      previousStatus: RoomStatus.AVAILABLE,
    });

    return {
      stay: this.toStayData(result.stay),
      roomQrCode: this.toQrData(result.roomQrCode),
      accessCode,
    };
  }

  async checkOutStay(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    stayId: string,
    dto: CheckOutBodyInput,
  ) {
    const stay = await this.hotelRoomsRepository.findStayInHotel(hotelId, stayId);
    if (!stay) {
      throw new NotFoundException("Không tìm thấy lượt lưu trú");
    }
    const hotel =
      (await this.hotelAccessService.assertRoomAccess?.(
        actorUserId,
        activeRoleId,
        hotelId,
        stay.roomId,
      )) ?? (await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId));

    if (stay.status !== GuestStayStatus.ACTIVE && stay.status !== GuestStayStatus.CHECKED_IN) {
      throw new BadRequestException("Không thể check-out lượt lưu trú từ trạng thái hiện tại");
    }

    const blockingFolio = await this.hotelRoomsRepository.findBlockingBillingFolio(hotelId, stayId);
    if (blockingFolio) {
      throw new ConflictException("Please complete billing checkout before closing the stay.");
    }

    let resolvedCheckOutAt: Date | undefined;
    if (dto.effectiveCheckOutAt !== undefined) {
      const candidate =
        dto.effectiveCheckOutAt instanceof Date
          ? dto.effectiveCheckOutAt
          : new Date(dto.effectiveCheckOutAt);
      if (!Number.isFinite(candidate.getTime())) {
        throw new BadRequestException("Thời gian trả phòng không hợp lệ");
      }
      const stayStart = stay.checkedInAt ?? stay.plannedCheckInAt;
      if (stayStart && candidate.getTime() <= new Date(stayStart).getTime()) {
        throw new BadRequestException("Thời gian trả phòng phải sau thời gian nhận phòng");
      }
      if (candidate.getTime() > Date.now() + 5 * 60 * 1000) {
        throw new BadRequestException("Thời gian trả phòng không được lớn hơn thời điểm hiện tại");
      }
      resolvedCheckOutAt = candidate;
    }

    const checkedOut = await this.hotelRoomsRepository.checkOutStay({
      hotelId,
      stayId,
      roomId: stay.roomId,
      actorUserId,
      tenantId: hotel.tenantId,
      nextRoomStatus: dto.nextRoomStatus ?? RoomStatus.PROCESSING,
      cleaningPriority: dto.cleaningPriority,
      notes: dto.notes,
      checkedOutAt: resolvedCheckOutAt,
    });

    this.channexAriSyncTrigger?.triggerCheckoutAvailabilitySync(hotelId, stay.plannedCheckOutAt);
    this.stayCheckInPublisher?.publishStayDepartureChanged?.({
      hotelId,
      stayId,
      actorUserId,
    });

    this.eventPublisher.publishConversationClosed({
      hotelId,
      stayId,
      roomId: stay.roomId,
    });

    await this.emitRoomStatusUpdated({
      hotelId,
      roomId: stay.roomId,
      previousStatus: RoomStatus.OCCUPIED,
    });

    return this.toStayData(checkedOut);
  }

  async rotateQr(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    roomId: string,
    dto: QrReasonBodyInput,
  ) {
    const hotel =
      (await this.hotelAccessService.assertRoomAccess?.(
        actorUserId,
        activeRoleId,
        hotelId,
        roomId,
      )) ?? (await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId));

    const publicCode = this.generateQrCode();
    const qr = await this.hotelRoomsRepository.rotateQr({
      hotelId,
      roomId,
      publicCode,
      tenantId: hotel.tenantId,
      reason: dto.reason?.trim(),
    });

    return this.toQrData(qr);
  }

  async activateQr(actorUserId: string, activeRoleId: string, hotelId: string, roomId: string) {
    const hotel =
      (await this.hotelAccessService.assertRoomAccess?.(
        actorUserId,
        activeRoleId,
        hotelId,
        roomId,
      )) ?? (await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId));
    const qr = await this.hotelRoomsRepository.activateQr({
      hotelId,
      roomId,
      tenantId: hotel.tenantId,
      publicCode: this.generateQrCode(),
    });
    return this.toQrData(qr);
  }

  async deactivateQr(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    roomId: string,
    dto: QrReasonBodyInput,
  ) {
    const hotel =
      (await this.hotelAccessService.assertRoomAccess?.(
        actorUserId,
        activeRoleId,
        hotelId,
        roomId,
      )) ?? (await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId));
    await this.assertRoomInHotel(hotelId, roomId);
    const result = await this.hotelRoomsRepository.deactivateQr({
      hotelId,
      roomId,
      tenantId: hotel.tenantId,
      reason: dto.reason?.trim(),
    });

    return { deactivated: result.count };
  }

  private async assertRoomInHotel(hotelId: string, roomId: string) {
    const room = await this.hotelRoomsRepository.findRoomInHotel(hotelId, roomId);
    if (!room) {
      throw new NotFoundException("Không tìm thấy phòng");
    }

    return room;
  }

  private logBusinessEvent(
    message: string,
    event: string,
    operation: string,
    metadata: Record<string, unknown>,
  ): void {
    this.logger.info(message, {
      module: "hotels",
      service: "HotelRoomsService",
      operation,
      event,
      ...metadata,
    });
  }

  private generateQrCode(): string {
    return generateOpaqueToken(24);
  }

  private generateAccessCode(): string {
    return generateOpaqueToken(9).slice(0, 12).toUpperCase();
  }

  private toRoomData(
    row: RoomListRow,
    visibility: { canViewStayContext: boolean; canViewReservationContext: boolean } = {
      canViewStayContext: true,
      canViewReservationContext: true,
    },
    timezone?: string | null,
  ) {
    const latestQr = row.qrCodes[0] ?? null;
    const activeStay = row.guestStays[0] ?? null;
    const projectedStay = row.projectedStay ?? null;
    const projectedReservation = row.projectedReservation ?? null;
    const projectedBlock = row.projectedBlock ?? null;
    const upcomingReservation = row.upcomingReservation ?? null;

    return {
      id: row.id,
      hotelId: row.hotelId,
      code: row.code,
      roomNumber: row.roomNumber,
      floor: row.floor,
      zone: (row as any).zone ?? null,
      type: row.type,
      roomTypeId: row.roomTypeId,
      maxOccupancy: (row as any).maxOccupancy ?? (row as any).roomType?.maxOccupancy ?? null,
      price: row.price,
      maxActiveGuestDevices: row.maxActiveGuestDevices ?? 3,
      activeGuestDeviceCount: row.activeGuestDeviceCount,
      status: row.status,
      physicalStatus: (row as any).physicalStatus ?? row.status,
      projectedStatus: (row as any).projectedStatus ?? row.status,
      statusConflictCode: (row as any).statusConflictCode ?? null,
      businessDate: (row as any).businessDate ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      qr: latestQr ? this.toQrData(latestQr) : null,
      activeStay:
        visibility.canViewStayContext && activeStay
          ? this.toStayData(activeStay)
          : visibility.canViewStayContext && projectedStay
            ? this.toStayData(projectedStay)
            : null,
      projectedStay:
        visibility.canViewStayContext && projectedStay ? this.toStayData(projectedStay) : null,
      projectedReservation:
        visibility.canViewReservationContext && projectedReservation
          ? this.toReservationData(projectedReservation)
          : null,
      projectedBlock: projectedBlock ? this.toRoomBlockData(projectedBlock, timezone) : null,
      upcomingReservation:
        visibility.canViewReservationContext && upcomingReservation
          ? this.toReservationData(upcomingReservation)
          : null,
    };
  }

  private toRoomBlockData(
    row: {
      id: string;
      hotelId?: string;
      roomId?: string;
      kind: RoomBlockKind | (string & {});
      startAt: Date;
      endAt: Date;
      reason?: string | null;
      createdByUserId?: string | null;
      createdAt?: Date;
      updatedAt?: Date;
    },
    timezone?: string | null,
  ) {
    const tz = resolveTimeZone(timezone);
    const startAt = new Date(row.startAt);
    const endAt = new Date(row.endAt);
    return {
      id: row.id,
      hotelId: row.hotelId ?? null,
      roomId: row.roomId ?? null,
      kind: row.kind,
      startAt,
      endAt,
      startDate: toYmd(startAt, tz),
      endDate: toYmd(endAt, tz),
      reason: row.reason ?? null,
      createdByUserId: row.createdByUserId ?? null,
      createdAt: row.createdAt ?? null,
      updatedAt: row.updatedAt ?? null,
    };
  }

  private toReservationData(row: {
    id: string;
    sourceType?: "RESERVATION" | "STAY";
    hotelId?: string;
    roomId?: string | null;
    roomTypeSnapshot?: string | null;
    reservationCode: string;
    externalBookingCode?: string | null;
    groupCode?: string | null;
    guestDisplayName: string;
    guestPhone?: string | null;
    status: string;
    plannedCheckInAt: Date;
    plannedCheckOutAt: Date;
    nightlyRateSnapshot?: Prisma.Decimal | number | string | null;
    guestCount?: number | null;
    notes?: string | null;
    assignedAt?: Date | null;
    assignedByUserId?: string | null;
    checkedInAt?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
  }) {
    const rawRate = row.nightlyRateSnapshot;
    const nightlyRateSnapshot = rawRate !== undefined && rawRate !== null ? Number(rawRate) : null;

    return {
      id: row.id,
      sourceType: row.sourceType ?? "RESERVATION",
      hotelId: row.hotelId,
      roomId: row.roomId ?? null,
      roomTypeSnapshot: row.roomTypeSnapshot ?? null,
      reservationCode: row.reservationCode,
      externalBookingCode: row.externalBookingCode ?? null,
      groupCode: (row as any).groupCode ?? null,
      guestDisplayName: row.guestDisplayName,
      guestPhone: row.guestPhone ?? null,
      status: row.status,
      billingMode: (row as any).billingMode ?? "NIGHTLY",
      hourlyDurationHours: (row as any).hourlyDurationHours ?? null,
      plannedCheckInAt: row.plannedCheckInAt,
      plannedCheckOutAt: row.plannedCheckOutAt,
      nightlyRateSnapshot,
      guestCount: (row as any).guestCount ?? null,
      notes: (row as any).notes ?? null,
      assignedAt: row.assignedAt ?? null,
      assignedByUserId: row.assignedByUserId ?? null,
      checkedInAt: row.checkedInAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private toStayData(row: {
    id: string;
    hotelId: string;
    roomId: string;
    reservationId?: string | null;
    reservationCode: string;
    guestDisplayName: string;
    guestPhone?: string | null;
    guestPhoneMasked?: string | null;
    guestIdentityNumber?: string | null;
    guestDateOfBirth?: string | null;
    guestGender?: string | null;
    guestNationality?: string | null;
    guestResidencePlace?: string | null;
    status: GuestStayStatus;
    plannedCheckInAt: Date;
    plannedCheckOutAt: Date;
    checkedInAt: Date | null;
    activatedAt: Date | null;
    checkedOutAt: Date | null;
    accessCodeExpiresAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    occupants?: Array<{
      id: string;
      fullName: string;
      phone?: string | null;
      identityNumber?: string | null;
      dateOfBirth?: string | null;
      gender?: string | null;
      nationality?: string | null;
      residencePlace?: string | null;
      isPrimary: boolean;
    }> | null;
  }) {
    const now = new Date();
    const isOverdueCheckOut =
      (row.status === GuestStayStatus.ACTIVE ||
        row.status === GuestStayStatus.CHECKED_IN ||
        row.status === GuestStayStatus.CHECKOUT_PENDING) &&
      row.checkedOutAt === null &&
      Boolean(row.plannedCheckOutAt) &&
      new Date(row.plannedCheckOutAt).getTime() < now.getTime();
    const overdueHours = isOverdueCheckOut
      ? Number(
          ((now.getTime() - new Date(row.plannedCheckOutAt).getTime()) / (1000 * 60 * 60)).toFixed(
            1,
          ),
        )
      : 0;

    return {
      id: row.id,
      hotelId: row.hotelId,
      roomId: row.roomId,
      reservationId: row.reservationId ?? null,
      reservationCode: row.reservationCode,
      guestDisplayName: row.guestDisplayName,
      guestPhone: row.guestPhone ?? row.guestPhoneMasked ?? null,
      guestIdentityNumber: row.guestIdentityNumber ?? null,
      guestDateOfBirth: row.guestDateOfBirth ?? null,
      guestGender: row.guestGender ?? null,
      guestNationality: row.guestNationality ?? null,
      guestResidencePlace: row.guestResidencePlace ?? null,
      status: row.status,
      billingMode: (row as any).billingMode ?? "NIGHTLY",
      hourlyDurationHours: (row as any).hourlyDurationHours ?? null,
      plannedCheckInAt: row.plannedCheckInAt,
      plannedCheckOutAt: row.plannedCheckOutAt,
      nightlyRateSnapshot:
        (row as any).nightlyRateSnapshot !== undefined && (row as any).nightlyRateSnapshot !== null
          ? Number((row as any).nightlyRateSnapshot)
          : null,
      checkedInAt: row.checkedInAt,
      activatedAt: row.activatedAt,
      checkedOutAt: row.checkedOutAt,
      accessCodeExpiresAt: row.accessCodeExpiresAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      isOverdueCheckOut,
      overdueHours,
      occupants: row.occupants
        ? row.occupants.map((occ) => ({
            id: occ.id,
            fullName: occ.fullName,
            phone: occ.phone ?? null,
            identityNumber: occ.identityNumber ?? null,
            dateOfBirth: occ.dateOfBirth ?? null,
            gender: occ.gender ?? null,
            nationality: occ.nationality ?? null,
            residencePlace: occ.residencePlace ?? null,
            isPrimary: occ.isPrimary,
          }))
        : [],
    };
  }

  private toQrData(row: {
    id: string;
    hotelId: string;
    roomId: string;
    publicCode: string;
    status: RoomQRCodeStatus;
    version: number;
    activatedAt: Date | null;
    deactivatedAt: Date | null;
    expiresAt: Date | null;
    revokedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      hotelId: row.hotelId,
      roomId: row.roomId,
      publicCode: row.publicCode,
      status: row.status,
      version: row.version,
      activatedAt: row.activatedAt,
      deactivatedAt: row.deactivatedAt,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
