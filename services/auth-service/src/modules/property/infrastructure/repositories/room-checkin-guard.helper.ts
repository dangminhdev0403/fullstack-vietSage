import { BadRequestException, ConflictException } from "@nestjs/common";
import {
  FolioItemType,
  FolioStatus,
  GuestSessionStatus,
  GuestStayStatus,
  InvoiceStatus,
  PaymentStatus,
  Prisma,
  ReservationStatus,
  RoomQRCodeStatus,
  RoomStatus,
} from "@prisma/client";
import type { PrismaService } from "../../../../prisma/prisma.service";

export const ACTIVE_RESERVATION_STATUSES: ReservationStatus[] = [
  ReservationStatus.CONFIRMED,
  ReservationStatus.ARRIVAL_READY,
];

export const ACTIVE_STAY_STATUSES: GuestStayStatus[] = [
  GuestStayStatus.CHECKED_IN,
  GuestStayStatus.ACTIVE,
  GuestStayStatus.CHECKOUT_PENDING,
  GuestStayStatus.RESERVED,
];

export const ACTIVE_IN_HOUSE_STAY_STATUSES: GuestStayStatus[] = [
  GuestStayStatus.CHECKED_IN,
  GuestStayStatus.ACTIVE,
  GuestStayStatus.CHECKOUT_PENDING,
];

export const NON_SELLABLE_ROOM_STATUSES: RoomStatus[] = [
  RoomStatus.BLOCKED,
  RoomStatus.MAINTENANCE,
  RoomStatus.OUT_OF_SERVICE,
];

export function isRetryableTransactionError(error: unknown): boolean {
  if (error instanceof ConflictException) {
    const response = error.getResponse();
    const message = typeof response === "string" ? response : (response as any)?.message;
    if (message === "RESERVATION_ROOM_ASSIGNMENT_CONCURRENCY_CONFLICT") {
      return true;
    }
  }
  const err = error as any;
  if (err?.code === "40001" || err?.code === "40P01") return true;

  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034") return true;
  if (error.code !== "P2002") return false;

  const target = error.meta?.target;
  const fields = Array.isArray(target)
    ? target.filter((field): field is string => typeof field === "string")
    : typeof target === "string"
      ? [target]
      : [];
  return fields.some((field) => field.includes("reservationId") || field.includes("folioNumber"));
}

export async function runSerializableTransaction<T>(
  prisma: Pick<PrismaService, "$transaction">,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  conflictCode: string,
  timeoutMs?: number,
): Promise<T> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
      });
    } catch (error) {
      if (!isRetryableTransactionError(error)) {
        throw error;
      }
      if (attempt === maxAttempts) {
        throw new ConflictException(conflictCode);
      }
    }
  }
  throw new ConflictException(conflictCode);
}

export async function lockHotelRoomForUpdate(
  tx: Prisma.TransactionClient,
  hotelId: string,
  roomId: string,
) {
  if (typeof (tx as any).$queryRawUnsafe === "function") {
    await (tx as any).$queryRawUnsafe(
      'SELECT id FROM "Room" WHERE id = $1 AND "hotelId" = $2 FOR UPDATE',
      roomId,
      hotelId,
    );
  } else if (typeof (tx as any).$queryRaw === "function") {
    await (tx as any)
      .$queryRaw`SELECT id FROM "Room" WHERE id = ${roomId} AND "hotelId" = ${hotelId} FOR UPDATE`;
  }
}

export async function lockHotelRoomsForUpdate(
  tx: Prisma.TransactionClient,
  hotelId: string,
  roomIds: string[],
) {
  const sortedRoomIds = Array.from(new Set(roomIds)).sort();
  if (sortedRoomIds.length === 0) return;
  if (typeof (tx as any).$queryRawUnsafe === "function") {
    await (tx as any).$queryRawUnsafe(
      'SELECT id FROM "Room" WHERE id = ANY($1) AND "hotelId" = $2 ORDER BY id ASC FOR UPDATE',
      sortedRoomIds,
      hotelId,
    );
  }
}

export async function lockReservationForUpdate(
  tx: Prisma.TransactionClient,
  hotelId: string,
  reservationId: string,
) {
  if (typeof (tx as any).$queryRawUnsafe === "function") {
    await (tx as any).$queryRawUnsafe(
      'SELECT id FROM "Reservation" WHERE id = $1 AND "hotelId" = $2 FOR UPDATE',
      reservationId,
      hotelId,
    );
  } else if (typeof (tx as any).$queryRaw === "function") {
    await (tx as any)
      .$queryRaw`SELECT id FROM "Reservation" WHERE id = ${reservationId} AND "hotelId" = ${hotelId} FOR UPDATE`;
  }
}

export async function findUsableRoomQr(
  tx: Prisma.TransactionClient,
  hotelId: string,
  roomId: string,
  now: Date = new Date(),
  missingMessage = "Phòng chưa có QR khả dụng để check-in.",
) {
  const qr = await tx.roomQRCode.findFirst({
    where: {
      hotelId,
      roomId,
      status: { in: [RoomQRCodeStatus.INACTIVE, RoomQRCodeStatus.ACTIVE] },
    },
    orderBy: { version: "desc" },
  });
  if (
    !qr ||
    (qr as any).revokedAt ||
    ((qr as any).expiresAt && new Date((qr as any).expiresAt).getTime() <= now.getTime())
  ) {
    throw new BadRequestException(missingMessage);
  }
  return qr;
}

export async function activateRoomQr(
  tx: Prisma.TransactionClient,
  hotelId: string,
  roomId: string,
  qrId: string,
  now: Date = new Date(),
) {
  if (typeof tx.roomQRCode?.updateMany === "function") {
    await tx.roomQRCode.updateMany({
      where: {
        hotelId,
        roomId,
        id: { not: qrId },
        status: RoomQRCodeStatus.ACTIVE,
      },
      data: { status: RoomQRCodeStatus.INACTIVE, deactivatedAt: now },
    });
  }
  return tx.roomQRCode.update({
    where: { id: qrId },
    data: {
      status: RoomQRCodeStatus.ACTIVE,
      activatedAt: now,
      deactivatedAt: null,
      expiresAt: null,
    },
  });
}

export async function closeDanglingSettledFolios(
  tx: Prisma.TransactionClient,
  hotelId: string,
  roomId: string,
  now: Date,
) {
  if (typeof tx.folio?.findMany !== "function") return;
  const danglingFolios = await tx.folio.findMany({
    where: {
      hotelId,
      roomId,
      status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
      stay: { status: { in: [GuestStayStatus.CHECKED_OUT, GuestStayStatus.CANCELLED] } },
    },
    select: { id: true },
  });

  if (danglingFolios.length > 0 && typeof tx.folio.updateMany === "function") {
    await tx.folio.updateMany({
      where: { id: { in: danglingFolios.map((f) => f.id) } },
      data: { status: FolioStatus.CLOSED, closedAt: now },
    });
  }
}

export async function checkStayHasUnpaidOrPendingFolio(
  tx: Prisma.TransactionClient,
  hotelId: string,
  stayId: string,
  stayContext?: {
    billingMode?: string | null;
    hourlyDurationHours?: number | null;
    nightlyRateSnapshot?: Prisma.Decimal | number | null;
    baseNightlyRateSnapshot?: Prisma.Decimal | number | null;
    plannedCheckInAt?: Date | null;
    plannedCheckOutAt?: Date | null;
    checkedInAt?: Date | null;
  } | null,
): Promise<boolean> {
  if (typeof tx.folio?.findMany !== "function") {
    return false;
  }

  const openFolios = await tx.folio.findMany({
    where: {
      hotelId,
      stayId,
      status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
    },
    select: { id: true, status: true },
  });

  if (!openFolios || openFolios.length === 0) {
    return false;
  }

  if (openFolios.some((f: any) => f.status === FolioStatus.CHECKOUT_PENDING)) {
    return true;
  }

  if (typeof tx.invoice?.findMany === "function") {
    const unpaidInvoices = await tx.invoice.findMany({
      where: {
        hotelId,
        stayId,
        status: { not: InvoiceStatus.VOID },
        balanceAmount: { gt: 0 },
      },
      select: { id: true },
      take: 1,
    });
    if (unpaidInvoices.length > 0) {
      return true;
    }
  }

  if (typeof (tx as any).hotelReceivable?.findMany === "function") {
    const unpaidReceivables = await (tx as any).hotelReceivable.findMany({
      where: {
        hotelId,
        stayId,
        outstandingAmount: { gt: 0 },
      },
      select: { id: true },
      take: 1,
    });
    if (unpaidReceivables.length > 0) {
      return true;
    }
  }

  const folioIds = openFolios.map((f: any) => f.id);
  const items =
    typeof tx.folioItem?.findMany === "function"
      ? await tx.folioItem.findMany({
          where: {
            hotelId,
            folioId: { in: folioIds },
            voidedAt: null,
          },
          select: { totalSnapshot: true, itemType: true },
        })
      : [];

  const postedChargeTotal = items.reduce(
    (sum: number, item: any) => sum + Number(item.totalSnapshot ?? 0),
    0,
  );
  const hasPostedRoomCharge = items.some(
    (item: any) => item.itemType === FolioItemType.ROOM_CHARGE || item.itemType === "ROOM_CHARGE",
  );

  let unpostedRoomCharge = 0;
  let stay = stayContext;
  if (
    (!stay ||
      (stay.nightlyRateSnapshot === undefined && (stay as any).room?.price === undefined)) &&
    typeof tx.guestStay?.findUnique === "function"
  ) {
    stay = await tx.guestStay.findUnique({
      where: { id: stayId },
      select: {
        id: true,
        billingMode: true,
        hourlyDurationHours: true,
        nightlyRateSnapshot: true,
        baseNightlyRateSnapshot: true,
        plannedCheckInAt: true,
        plannedCheckOutAt: true,
        checkedInAt: true,
        room: { select: { price: true } },
      },
    });
  }

  if (stay && !hasPostedRoomCharge) {
    const rate = Number(
      stay.nightlyRateSnapshot ?? stay.baseNightlyRateSnapshot ?? (stay as any).room?.price ?? 0,
    );
    if (rate > 0) {
      if (stay.billingMode === "HOURLY") {
        unpostedRoomCharge = rate;
      } else {
        const start = stay.checkedInAt ?? stay.plannedCheckInAt ?? new Date();
        const end = stay.plannedCheckOutAt ?? new Date();
        const diffMs = Math.max(0, new Date(end).getTime() - new Date(start).getTime());
        const nights = Math.max(1, Math.round(diffMs / (24 * 60 * 60 * 1000)));
        unpostedRoomCharge = rate * nights;
      }
    }
  }

  const totalCharges = postedChargeTotal + unpostedRoomCharge;

  const allocations =
    typeof tx.bookingPaymentAllocation?.findMany === "function"
      ? await tx.bookingPaymentAllocation.findMany({
          where: { hotelId, folioId: { in: folioIds } },
          select: { allocatedAmount: true },
        })
      : [];
  const payments =
    typeof (tx as any).payment?.findMany === "function"
      ? await (tx as any).payment.findMany({
          where: {
            hotelId,
            OR: [
              { folioId: { in: folioIds } },
              { invoice: { stayId, status: { not: InvoiceStatus.VOID } } },
            ],
            status: PaymentStatus.SUCCEEDED,
          },
          select: { amount: true, paidAmount: true },
        })
      : [];
  const paidTotal =
    allocations.reduce((s: number, a: any) => s + Number(a.allocatedAmount ?? 0), 0) +
    payments.reduce((s: number, p: any) => s + Number(p.paidAmount ?? p.amount ?? 0), 0);

  if (totalCharges > 0) {
    if (totalCharges - paidTotal > 0.01) {
      return true;
    }
  } else {
    // An open folio without posted items, no payments, and unresolved room charges
    // cannot be assumed settled since room charges are materialized at checkout (billing.service.ts).
    if (paidTotal <= 0.01) {
      return true;
    }
  }

  return false;
}

export async function closeActiveGuestSessionsForStay(
  tx: Prisma.TransactionClient,
  hotelId: string,
  stayId: string,
  now: Date,
) {
  if (typeof tx.guestSession?.updateMany !== "function") return;
  await tx.guestSession.updateMany({
    where: {
      hotelId,
      stayId,
      status: {
        in: [GuestSessionStatus.CREATED, GuestSessionStatus.ACTIVE, GuestSessionStatus.IDLE],
      },
    },
    data: {
      status: GuestSessionStatus.CLOSED,
      closedAt: now,
    },
  });
}

export async function hasOverdueActiveStayOnRoom(
  tx: Prisma.TransactionClient,
  input: {
    hotelId: string;
    roomId: string;
    now?: Date;
    checkInAt?: Date;
    checkOutAt?: Date;
    excludedReservationId?: string;
  },
): Promise<boolean> {
  if (typeof tx.guestStay?.findFirst !== "function") {
    return false;
  }
  const now = input.now ?? new Date();
  if (input.checkInAt && input.checkInAt >= now) {
    return false;
  }

  const overdue = await tx.guestStay.findFirst({
    where: {
      hotelId: input.hotelId,
      roomId: input.roomId,
      status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
      ...(input.excludedReservationId
        ? {
            OR: [{ reservationId: null }, { reservationId: { not: input.excludedReservationId } }],
          }
        : {}),
      checkedOutAt: null,
      plannedCheckOutAt: { lt: now },
      ...(input.checkOutAt ? { plannedCheckInAt: { lt: input.checkOutAt } } : {}),
    },
    select: { id: true },
  });

  return Boolean(overdue);
}

export async function assertRoomClearForCheckIn(
  tx: Prisma.TransactionClient,
  input: {
    hotelId: string;
    roomId: string;
    checkInAt?: Date;
    checkOutAt?: Date;
    excludeReservationId?: string;
    excludeStayId?: string;
    conflictErrorMessage?: string;
    overlapErrorMessage?: string;
    blockErrorMessage?: string;
  },
) {
  const now = new Date();
  await closeDanglingSettledFolios(tx, input.hotelId, input.roomId, now);

  if (typeof tx.guestStay?.findFirst === "function") {
    const collidingStay = await tx.guestStay.findFirst({
      where: {
        hotelId: input.hotelId,
        roomId: input.roomId,
        status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
        ...(input.excludeStayId ? { id: { not: input.excludeStayId } } : {}),
        ...(input.excludeReservationId
          ? {
              OR: [{ reservationId: null }, { reservationId: { not: input.excludeReservationId } }],
            }
          : {}),
      },
      select: { id: true, status: true },
    });
    if (
      collidingStay &&
      (!input.excludeStayId || collidingStay.id !== input.excludeStayId) &&
      (!(collidingStay as any).status ||
        ACTIVE_IN_HOUSE_STAY_STATUSES.includes((collidingStay as any).status))
    ) {
      throw new ConflictException(
        input.conflictErrorMessage ?? "ROOM_ALREADY_HAS_ACTIVE_STAY_OR_FOLIO",
      );
    }
  } else if (typeof tx.guestStay?.count === "function") {
    const activeStayCount = await tx.guestStay.count({
      where: {
        hotelId: input.hotelId,
        roomId: input.roomId,
        status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
        ...(input.excludeStayId ? { id: { not: input.excludeStayId } } : {}),
      },
    });
    if (activeStayCount > 0) {
      throw new ConflictException(
        input.conflictErrorMessage ?? "ROOM_ALREADY_HAS_ACTIVE_STAY_OR_FOLIO",
      );
    }
  }

  if (typeof tx.folio?.count === "function") {
    const openFolioCount = await tx.folio.count({
      where: {
        hotelId: input.hotelId,
        roomId: input.roomId,
        status: { in: [FolioStatus.OPEN, FolioStatus.CHECKOUT_PENDING] },
        ...(input.excludeStayId ? { stayId: { not: input.excludeStayId } } : {}),
      },
    });
    if (openFolioCount > 0) {
      throw new ConflictException(
        input.conflictErrorMessage ?? "ROOM_ALREADY_HAS_ACTIVE_STAY_OR_FOLIO",
      );
    }
  }

  if (input.checkInAt && input.checkOutAt && typeof tx.reservation?.findFirst === "function") {
    const overlappingReservation = await tx.reservation.findFirst({
      where: {
        hotelId: input.hotelId,
        roomId: input.roomId,
        ...(input.excludeReservationId ? { id: { not: input.excludeReservationId } } : {}),
        status: { in: ACTIVE_RESERVATION_STATUSES },
        plannedCheckInAt: { lt: input.checkOutAt },
        plannedCheckOutAt: { gt: input.checkInAt },
      },
      select: { id: true },
    });
    if (overlappingReservation) {
      throw new ConflictException(input.overlapErrorMessage ?? "ROOM_RESERVATION_OVERLAP");
    }
  }

  if (input.checkInAt && input.checkOutAt) {
    const overlappingBlock = await findOverlappingRoomBlock(tx, {
      hotelId: input.hotelId,
      roomId: input.roomId,
      checkInAt: input.checkInAt,
      checkOutAt: input.checkOutAt,
    });
    if (overlappingBlock) {
      throw new ConflictException(
        input.blockErrorMessage ??
          "Phòng đang có lịch khóa hoặc bảo trì trong khoảng thời gian này",
      );
    }
  }
}

export async function findOverlappingRoomBlock(
  tx: Prisma.TransactionClient,
  input: {
    hotelId: string;
    roomId: string;
    checkInAt: Date;
    checkOutAt: Date;
    excludeBlockId?: string;
  },
): Promise<{
  id: string;
  kind: string;
  startAt: Date;
  endAt: Date;
  reason: string | null;
} | null> {
  const roomBlockDelegate = (tx as any).roomBlock;
  if (typeof roomBlockDelegate?.findFirst !== "function") {
    return null;
  }

  return roomBlockDelegate.findFirst({
    where: {
      hotelId: input.hotelId,
      roomId: input.roomId,
      releasedAt: null,
      ...(input.excludeBlockId ? { id: { not: input.excludeBlockId } } : {}),
      startAt: { lt: input.checkOutAt },
      endAt: { gt: input.checkInAt },
    },
    select: {
      id: true,
      kind: true,
      startAt: true,
      endAt: true,
      reason: true,
    },
    orderBy: [{ startAt: "asc" }],
  });
}

export async function hasOverlappingRoomBlock(
  tx: Prisma.TransactionClient,
  input: {
    hotelId: string;
    roomId: string;
    checkInAt: Date;
    checkOutAt: Date;
    excludeBlockId?: string;
  },
): Promise<boolean> {
  const found = await findOverlappingRoomBlock(tx, input);
  return Boolean(found);
}

/**
 * Ensures occupying/holding `roomId` during `[checkInAt, checkOutAt]` does not
 * starve unassigned active reservations (`roomId: null`, CONFIRMED/ARRIVAL_READY)
 * of the same `roomTypeId`.
 */
export async function assertRoomTypeCapacityForUnassignedReservations(
  tx: Prisma.TransactionClient,
  input: {
    hotelId: string;
    roomId: string;
    additionalOccupiedRoomIds?: string[];
    roomTypeId: string | null | undefined;
    checkInAt: Date;
    checkOutAt: Date;
    excludeReservationId?: string;
    errorMessage?: string;
  },
): Promise<void> {
  if (!input.roomTypeId) return;
  if (typeof tx.reservation?.count !== "function" || typeof tx.room?.findMany !== "function") {
    return;
  }

  const unassignedCount = await tx.reservation.count({
    where: {
      hotelId: input.hotelId,
      roomTypeId: input.roomTypeId,
      roomId: null,
      status: { in: ACTIVE_RESERVATION_STATUSES },
      ...(input.excludeReservationId ? { id: { not: input.excludeReservationId } } : {}),
      plannedCheckInAt: { lt: input.checkOutAt },
      plannedCheckOutAt: { gt: input.checkInAt },
    },
  });

  if (unassignedCount <= 0) {
    return;
  }

  const sellableRooms = await tx.room.findMany({
    where: {
      hotelId: input.hotelId,
      roomTypeId: input.roomTypeId,
      status: { notIn: NON_SELLABLE_ROOM_STATUSES },
    },
    select: { id: true, status: true },
  });

  const excludedRoomSet = new Set<string>([
    input.roomId,
    ...(input.additionalOccupiedRoomIds ?? []),
  ]);
  const otherSellableRooms = sellableRooms.filter((r) => !excludedRoomSet.has(r.id));
  const otherRoomIds = otherSellableRooms.map((r) => r.id);

  if (otherRoomIds.length < unassignedCount) {
    throw new ConflictException(
      input.errorMessage ??
        "Loại phòng này đã có khách đặt trước trong khoảng thời gian này. Không thể nhận thêm khách lẻ vì sẽ thiếu phòng cho khách đặt trước.",
    );
  }

  const now = new Date();
  const overlapsTodayOrNow = input.checkInAt <= now && input.checkOutAt > now;

  const [stayRooms, reservedRooms, blockedRooms] = await Promise.all([
    typeof tx.guestStay?.findMany === "function"
      ? tx.guestStay.findMany({
          where: {
            hotelId: input.hotelId,
            roomId: { in: otherRoomIds },
            status: { in: ACTIVE_STAY_STATUSES },
            checkedOutAt: null,
            OR: [
              {
                plannedCheckInAt: { lt: input.checkOutAt },
                plannedCheckOutAt: { gt: input.checkInAt },
              },
              ...(overlapsTodayOrNow
                ? [
                    {
                      status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES },
                    },
                  ]
                : []),
            ],
          },
          select: { roomId: true },
        })
      : Promise.resolve([]),
    typeof tx.reservation?.findMany === "function"
      ? tx.reservation.findMany({
          where: {
            hotelId: input.hotelId,
            roomId: { in: otherRoomIds },
            status: { in: [...ACTIVE_RESERVATION_STATUSES, ReservationStatus.CHECKED_IN] },
            ...(input.excludeReservationId ? { id: { not: input.excludeReservationId } } : {}),
            plannedCheckInAt: { lt: input.checkOutAt },
            plannedCheckOutAt: { gt: input.checkInAt },
          },
          select: { roomId: true },
        })
      : Promise.resolve([]),
    typeof (tx as any).roomBlock?.findMany === "function"
      ? (tx as any).roomBlock.findMany({
          where: {
            hotelId: input.hotelId,
            roomId: { in: otherRoomIds },
            releasedAt: null,
            startAt: { lt: input.checkOutAt },
            endAt: { gt: input.checkInAt },
          },
          select: { roomId: true },
        })
      : Promise.resolve([]),
  ]);

  const occupiedOtherRoomIds = new Set<string>();
  if (overlapsTodayOrNow) {
    for (const r of otherSellableRooms) {
      if (r.status === RoomStatus.OCCUPIED || r.status === RoomStatus.RESERVED) {
        occupiedOtherRoomIds.add(r.id);
      }
    }
  }
  for (const row of stayRooms as Array<{ roomId: string | null }>) {
    if (row.roomId) occupiedOtherRoomIds.add(row.roomId);
  }
  for (const row of reservedRooms as Array<{ roomId: string | null }>) {
    if (row.roomId) occupiedOtherRoomIds.add(row.roomId);
  }
  for (const row of blockedRooms as Array<{ roomId: string | null }>) {
    if (row.roomId) occupiedOtherRoomIds.add(row.roomId);
  }

  const freeOtherRooms = otherRoomIds.length - occupiedOtherRoomIds.size;
  if (freeOtherRooms < unassignedCount) {
    throw new ConflictException(
      input.errorMessage ??
        "Loại phòng này đã có khách đặt trước trong khoảng thời gian này. Không thể nhận thêm khách lẻ vì sẽ thiếu phòng cho khách đặt trước.",
    );
  }
}

/**
 * Ensures at least `requiredCount` physical rooms of `roomTypeId` remain available
 * in `[checkInAt, checkOutAt)` for unassigned reservations.
 */
export async function assertRoomTypeCapacityForUnassignedSlot(
  tx: Prisma.TransactionClient,
  input: {
    hotelId: string;
    roomTypeId: string | null | undefined;
    checkInAt: Date;
    checkOutAt: Date;
    excludeReservationId?: string;
    additionalRequiredCount?: number;
    errorMessage?: string;
  },
): Promise<void> {
  if (!input.roomTypeId) return;
  if (typeof tx.reservation?.count !== "function" || typeof tx.room?.findMany !== "function") {
    return;
  }

  const existingUnassigned = await tx.reservation.count({
    where: {
      hotelId: input.hotelId,
      roomTypeId: input.roomTypeId,
      roomId: null,
      status: { in: ACTIVE_RESERVATION_STATUSES },
      ...(input.excludeReservationId ? { id: { not: input.excludeReservationId } } : {}),
      plannedCheckInAt: { lt: input.checkOutAt },
      plannedCheckOutAt: { gt: input.checkInAt },
    },
  });

  const requiredUnassigned = existingUnassigned + (input.additionalRequiredCount ?? 1);
  if (requiredUnassigned <= 0) return;

  const sellableRooms = await tx.room.findMany({
    where: {
      hotelId: input.hotelId,
      roomTypeId: input.roomTypeId,
      status: { notIn: NON_SELLABLE_ROOM_STATUSES },
    },
    select: { id: true, status: true },
  });
  const roomIds = sellableRooms.map((r) => r.id);
  if (roomIds.length < requiredUnassigned) {
    throw new ConflictException(
      input.errorMessage ??
        "Loại phòng này không còn đủ phòng trống trong khoảng thời gian đã chọn.",
    );
  }

  const now = new Date();
  const overlapsTodayOrNow = input.checkInAt <= now && input.checkOutAt > now;

  const [stayRooms, reservedRooms, blockedRooms] = await Promise.all([
    typeof tx.guestStay?.findMany === "function"
      ? tx.guestStay.findMany({
          where: {
            hotelId: input.hotelId,
            roomId: { in: roomIds },
            status: { in: ACTIVE_STAY_STATUSES },
            checkedOutAt: null,
            OR: [
              {
                plannedCheckInAt: { lt: input.checkOutAt },
                plannedCheckOutAt: { gt: input.checkInAt },
              },
              ...(overlapsTodayOrNow ? [{ status: { in: ACTIVE_IN_HOUSE_STAY_STATUSES } }] : []),
            ],
          },
          select: { roomId: true },
        })
      : Promise.resolve([]),
    typeof tx.reservation?.findMany === "function"
      ? tx.reservation.findMany({
          where: {
            hotelId: input.hotelId,
            roomId: { in: roomIds },
            status: { in: [...ACTIVE_RESERVATION_STATUSES, ReservationStatus.CHECKED_IN] },
            ...(input.excludeReservationId ? { id: { not: input.excludeReservationId } } : {}),
            plannedCheckInAt: { lt: input.checkOutAt },
            plannedCheckOutAt: { gt: input.checkInAt },
          },
          select: { roomId: true },
        })
      : Promise.resolve([]),
    typeof (tx as any).roomBlock?.findMany === "function"
      ? (tx as any).roomBlock.findMany({
          where: {
            hotelId: input.hotelId,
            roomId: { in: roomIds },
            releasedAt: null,
            startAt: { lt: input.checkOutAt },
            endAt: { gt: input.checkInAt },
          },
          select: { roomId: true },
        })
      : Promise.resolve([]),
  ]);

  const busyRoomIds = new Set<string>();
  if (overlapsTodayOrNow) {
    for (const r of sellableRooms) {
      if (r.status === RoomStatus.OCCUPIED || r.status === RoomStatus.RESERVED) {
        busyRoomIds.add(r.id);
      }
    }
  }
  for (const row of stayRooms as Array<{ roomId: string | null }>) {
    if (row.roomId) busyRoomIds.add(row.roomId);
  }
  for (const row of reservedRooms as Array<{ roomId: string | null }>) {
    if (row.roomId) busyRoomIds.add(row.roomId);
  }
  for (const row of blockedRooms as Array<{ roomId: string | null }>) {
    if (row.roomId) busyRoomIds.add(row.roomId);
  }

  const freeRooms = roomIds.length - busyRoomIds.size;
  if (freeRooms < requiredUnassigned) {
    throw new ConflictException(
      input.errorMessage ??
        "Loại phòng này không còn đủ phòng trống trong khoảng thời gian đã chọn.",
    );
  }
}
