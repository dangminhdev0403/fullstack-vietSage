import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  BookingSourceCategory,
  GuestStayStatus,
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
import { RequestRealtimeEmitter } from "../../../request-realtime.emitter";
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
  PublicQuoteRoomItemDto,
} from "../domain/schemas/direct-booking.schema";
import {
  ensureHotelConfirmationTemplate,
  normalizePhoneDigits,
  normalizeRoomTypeKey,
  resolveCanonicalPhoneForStorage,
} from "./direct-booking-config.helper";
import { sepayEnvironment, sepayReady } from "./sepay-config";
import {
  MEDIA_STORAGE_PORT,
  type MediaStoragePort,
} from "../infrastructure/storage/media-storage.port";

const NON_SELLABLE_ROOM_STATUSES: RoomStatus[] = [
  RoomStatus.BLOCKED,
  RoomStatus.MAINTENANCE,
  RoomStatus.OUT_OF_SERVICE,
];

const ACTIVE_BOOKING_STATUSES = new Set<ReservationStatus>([
  ReservationStatus.CONFIRMED,
  ReservationStatus.ARRIVAL_READY,
  ReservationStatus.CHECKED_IN,
]);

interface NormalizedRoomRequestItem {
  roomTypeId: string;
  roomsCount: number;
}

interface QuoteNightlyItem {
  date: string;
  unitRate: number;
  roomsCount: number;
  lineTotal: number;
  ratePlanCode: string;
}

interface EvaluatedRoomItemQuote {
  roomType: {
    id: string;
    name: string;
    normalizedKey: string;
    basePrice: Prisma.Decimal | number | null;
    maxOccupancy: number | null;
  };
  roomsCount: number;
  availableRooms: number;
  perRoomTotal: number;
  subtotalAmount: number;
  nightlyBreakdown: QuoteNightlyItem[];
}

@Injectable()
export class DirectBookingPublicService {
  private readonly logger = new Logger(DirectBookingPublicService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ariCoreService: AriCoreService,
    private readonly roomAllocationService: ReservationRoomAllocationService,
    @Optional() private readonly channexAriSyncService?: ChannexAriSyncService,
    @Optional()
    @Inject(MEDIA_STORAGE_PORT)
    private readonly mediaStorage?: MediaStoragePort,
  ) {}

  async readPublicMedia(key: string) {
    if (!this.mediaStorage) {
      throw new NotFoundException("MEDIA_NOT_FOUND");
    }
    const found = await this.mediaStorage.readImage(key);
    if (!found) {
      throw new NotFoundException("MEDIA_NOT_FOUND");
    }
    return found;
  }

  private async countUnlinkedSellableRoomsByKey(hotelId: string): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (typeof (this.prisma.room as any)?.findMany !== "function") {
      return counts;
    }
    const unlinkedRooms = await this.prisma.room.findMany({
      where: {
        hotelId,
        roomTypeId: null,
        type: { not: null },
        status: { notIn: NON_SELLABLE_ROOM_STATUSES },
      },
      select: { type: true },
    });
    for (const room of unlinkedRooms) {
      const key = normalizeRoomTypeKey(room.type);
      if (key) {
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return counts;
  }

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

  private resolveDepositOptions(defaultPercent: number): number[] {
    if (defaultPercent >= 100) return [100];
    return [defaultPercent, 100];
  }

  private resolveEffectiveDepositPercent(
    paymentMode: string,
    defaultPercent: number,
    requestedPercent?: number,
  ): number {
    if (paymentMode !== "BANK_DEPOSIT") return 0;
    const allowed = this.resolveDepositOptions(defaultPercent);
    if (requestedPercent === undefined) return defaultPercent;
    if (!allowed.includes(requestedPercent)) {
      throw new BadRequestException("INVALID_DEPOSIT_PERCENT");
    }
    return requestedPercent;
  }

  private async loadDepositPolicy(client: any = this.prisma) {
    const environment = sepayEnvironment();
    const policy =
      environment && typeof client.directBookingPolicy?.findUnique === "function"
        ? await client.directBookingPolicy.findUnique({ where: { id: environment } })
        : null;
    return {
      environment,
      policy,
      depositPercent: policy?.depositPercent ?? 30,
      holdMinutes: policy?.holdMinutes ?? 10,
      paymentReady: Boolean(environment && sepayReady(policy)),
    };
  }

  private buildSepayQrUrl(input: {
    bankCode: string;
    accountNumber: string;
    amount: number;
    code: string;
  }) {
    const params = new URLSearchParams({
      acc: input.accountNumber,
      bank: input.bankCode,
      amount: String(Math.round(input.amount)),
      des: input.code,
      template: "compact",
    });
    return `https://qr.sepay.vn/img?${params.toString()}`;
  }

  private expandCanonicalHoldCodes(rawCode: string): string[] {
    const upper = rawCode.trim().toUpperCase();
    if (!upper) return [];
    const compact = upper.replace(/[^A-Z0-9]/g, "");
    const codes = new Set<string>([upper]);
    if (compact) codes.add(compact);
    if (/^VSB\d{6}[A-Z0-9]{4}$/.test(compact)) {
      codes.add(`${compact.slice(0, 3)}-${compact.slice(3, 9)}-${compact.slice(9)}`);
    }
    return Array.from(codes);
  }

  private async findHoldForPublicLookup(code: string, contact?: string, lookupToken?: string) {
    const candidateCodes = this.expandCanonicalHoldCodes(code);
    if (
      candidateCodes.length === 0 ||
      typeof (this.prisma as any).directBookingHold?.findFirst !== "function"
    ) {
      return null;
    }
    const hold = await this.prisma.directBookingHold.findFirst({
      where: { code: { in: candidateCodes } },
      include: {
        rooms: true,
        hotel: { include: { directBookingConfig: true, confirmationTemplate: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!hold) return null;
    const tokenOk = lookupToken ? this.verifyLookupToken(lookupToken, hold.lookupTokenHash) : false;
    const contactOk = contact
      ? this.verifyContactMatch(contact, hold.guestPhone, hold.guestEmail)
      : false;
    if (!tokenOk && !contactOk) throw new NotFoundException("BOOKING_NOT_FOUND");
    return hold;
  }

  private buildHoldResponse(hold: any, lookupToken: string | null = null) {
    const snapshot = hold.snapshot ?? {};
    const config = snapshot.config ?? hold.hotel?.directBookingConfig ?? {};
    const hotel = snapshot.hotel ?? hold.hotel ?? {};
    const items = Array.isArray(snapshot.itemQuotes) ? snapshot.itemQuotes : [];
    const roomItems = items.map((item: any) => ({
      roomTypeId: item.roomType?.id ?? item.roomTypeId ?? "",
      roomTypeName: item.roomType?.name ?? item.roomTypeName ?? "Phòng tiêu chuẩn",
      roomsCount: Number(item.roomsCount ?? 1),
      perRoomTotal: Number(item.perRoomTotal ?? 0),
      subtotalAmount: Number(item.subtotalAmount ?? 0),
      nightlyBreakdown: item.nightlyBreakdown ?? [],
    }));
    const first = roomItems[0] ?? { roomTypeId: "", roomTypeName: "Phòng tiêu chuẩn" };
    const pending = hold.status === "PENDING" && new Date(hold.expiresAt).getTime() > Date.now();
    const status =
      hold.status === "PENDING"
        ? pending
          ? "PAYMENT_PENDING"
          : "PAYMENT_EXPIRED"
        : hold.status === "EXPIRED"
          ? "PAYMENT_EXPIRED"
          : "CANCELLED";
    const paymentAccount = pending
      ? {
          bankCode: hold.bankCode,
          accountNumber: hold.accountNumber,
          accountName: hold.accountName,
        }
      : null;
    return {
      depositPercent: Number(hold.depositPercent ?? 30),
      depositAmount: Number(hold.depositAmount ?? 0),
      paidAmount: 0,
      paymentExpiresAt: pending ? new Date(hold.expiresAt).toISOString() : null,
      paymentAccount,
      qrUrl: paymentAccount
        ? this.buildSepayQrUrl({
            bankCode: hold.bankCode,
            accountNumber: hold.accountNumber,
            amount: hold.depositAmount,
            code: hold.code.replace(/-/g, ""),
          })
        : null,
      paymentCode: pending ? hold.code.replace(/-/g, "") : null,
      sandbox: hold.environment === "sandbox",
      bookingCode: hold.code,
      groupCode: null,
      lookupToken,
      status,
      paymentMode: "BANK_DEPOSIT" as const,
      paymentStatusLabel:
        Number(hold.depositPercent) === 100
          ? "Thanh toán trước 100% qua SePay"
          : `Thanh toán trước ${hold.depositPercent}% qua SePay`,
      bookingChannel: "VIETSAGE_BOOKING" as const,
      hotel: {
        id: hold.hotelId,
        slug: config.slug ?? "",
        name: hotel.name ?? "Khách sạn",
        address: hotel.area ?? null,
        city: hotel.province ?? null,
        hotlinePhone: hotel.hotlinePhone ?? null,
      },
      roomType: {
        id: first.roomTypeId,
        name:
          roomItems.length > 1
            ? roomItems.map((item: any) => `${item.roomsCount} × ${item.roomTypeName}`).join(", ")
            : first.roomTypeName,
      },
      roomItems,
      assignedRooms: (hold.rooms ?? []).map((room: any, index: number) => ({
        reservationId: `hold:${hold.code}:${index + 1}`,
        reservationCode: hold.code,
        roomTypeId: room.roomTypeId,
        roomTypeName:
          roomItems.find((item: any) => item.roomTypeId === room.roomTypeId)?.roomTypeName ?? null,
        roomNumber: null,
        floor: null,
      })),
      checkInDate: snapshot.checkInDate ?? toYmd(hold.checkInAt, VIETNAM_TIME_ZONE),
      checkOutDate: snapshot.checkOutDate ?? toYmd(hold.checkOutAt, VIETNAM_TIME_ZONE),
      nights: Number(
        snapshot.nightsCount ??
          Math.max(
            1,
            diffCalendarDays(
              toYmd(hold.checkInAt, VIETNAM_TIME_ZONE),
              toYmd(hold.checkOutAt, VIETNAM_TIME_ZONE),
              VIETNAM_TIME_ZONE,
            ),
          ),
      ),
      roomsCount:
        (hold.rooms ?? []).length ||
        roomItems.reduce((sum: number, item: any) => sum + item.roomsCount, 0),
      guestName: hold.guestName ?? snapshot.guestName ?? "",
      guestPhone: hold.guestPhone ?? "",
      guestEmail: hold.guestEmail ?? null,
      guestCount: Number(snapshot.guestCount ?? 1),
      notes: snapshot.notes ?? null,
      currency: "VND" as const,
      nightlyBreakdown:
        snapshot.nightlyBreakdown ?? roomItems.flatMap((item: any) => item.nightlyBreakdown),
      totalAmount: Number(hold.totalAmount ?? 0),
      confirmationTemplate: this.mapConfirmationTemplate(hold.hotel?.confirmationTemplate ?? {}),
      canSelfCancel: pending,
      createdAt: new Date(hold.createdAt).toISOString(),
    };
  }

  private async materializePaidHold(
    tx: any,
    hold: any,
    receivedAt: Date,
    reference: string | null,
  ) {
    const existingRows = await tx.reservation.findMany({
      where: {
        hotelId: hold.hotelId,
        OR: [{ groupCode: hold.code }, { reservationCode: hold.code }],
      },
      include: {
        chargeLines: true,
        room: { select: { roomNumber: true, floor: true } },
        roomType: { select: { id: true, name: true } },
      },
      orderBy: { reservationCode: "asc" },
    });
    if (existingRows.length > 0) return existingRows;

    const snapshot = hold.snapshot;
    const itemQuotes = Array.isArray(snapshot?.itemQuotes) ? snapshot.itemQuotes : [];
    const totalRoomsCount =
      Number(snapshot?.totalRoomsCount) ||
      itemQuotes.reduce((sum: number, item: any) => sum + Number(item.roomsCount ?? 1), 0) ||
      1;
    const totalGuests = Math.max(1, Number(snapshot?.guestCount ?? totalRoomsCount));
    const basePerRoomGuest = Math.max(1, Math.floor(totalGuests / totalRoomsCount));
    const extraGuestRemainder = Math.max(0, totalGuests - basePerRoomGuest * totalRoomsCount);
    const groupCode = totalRoomsCount > 1 ? hold.code : null;

    let groupId: string | null = null;
    if (groupCode && tx.reservationGroup?.upsert) {
      const savedGroup = await tx.reservationGroup.upsert({
        where: {
          hotelId_groupCode: { hotelId: hold.hotelId, groupCode },
        },
        update: {
          leadGuestName: snapshot.guestName,
          leadGuestPhone: hold.guestPhone,
        },
        create: {
          hotelId: hold.hotelId,
          groupCode,
          leadGuestName: snapshot.guestName,
          leadGuestPhone: hold.guestPhone,
          sourceCategory: BookingSourceCategory.DIRECT,
          notes: snapshot.notes ?? null,
        },
        select: { id: true },
      });
      groupId = savedGroup?.id ?? null;
    }

    const rows: any[] = [];
    const allocatedRoomIds: string[] = [];
    let sequence = 0;
    const holdRooms = [...(hold.rooms ?? [])];
    const nightsCount = Math.max(1, Number(snapshot?.nightsCount ?? 1));

    for (const item of itemQuotes) {
      const avgNightlyRate = new Prisma.Decimal(Number(item.perRoomTotal ?? 0))
        .div(nightsCount)
        .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
      for (let i = 0; i < Number(item.roomsCount ?? 1); i += 1) {
        sequence += 1;
        const roomGuestCount =
          sequence <= extraGuestRemainder ? basePerRoomGuest + 1 : basePerRoomGuest;
        const heldRoom = holdRooms.find(
          (room: any) => !room.__used && room.roomTypeId === item.roomType.id,
        );
        if (heldRoom) heldRoom.__used = true;

        let assignedRoomId: string | null = null;
        let assignedAt: Date | null = null;
        let status: ReservationStatus = ReservationStatus.CONFIRMED;

        if (snapshot.autoAssignRoom) {
          let allocated: Awaited<
            ReturnType<ReservationRoomAllocationService["allocateRoom"]>
          > | null = null;
          if (heldRoom?.roomId) {
            try {
              allocated = await this.roomAllocationService.allocateRoom(tx, {
                hotelId: hold.hotelId,
                roomTypeId: item.roomType.id,
                requestedRoomId: heldRoom.roomId,
                interval: { checkInAt: hold.checkInAt, checkOutAt: hold.checkOutAt },
                mode: "manual",
                excludedRoomIds: allocatedRoomIds,
                guestCount: roomGuestCount,
              });
            } catch (err) {
              if (!(err instanceof ConflictException)) throw err;
              this.logger.warn(
                `[DirectBooking] Held room ${heldRoom.roomId} unavailable on payment for ${hold.code}; falling back to auto allocation`,
              );
            }
          }
          if (!allocated) {
            try {
              allocated = await this.roomAllocationService.allocateRoom(tx, {
                hotelId: hold.hotelId,
                roomTypeId: item.roomType.id,
                interval: { checkInAt: hold.checkInAt, checkOutAt: hold.checkOutAt },
                mode: "auto",
                excludedRoomIds: allocatedRoomIds,
                guestCount: roomGuestCount,
              });
            } catch (err) {
              if (!(err instanceof ConflictException)) throw err;
              this.logger.warn(
                `[DirectBooking] No physical room available for auto-assign on paid hold ${hold.code}; creating unassigned CONFIRMED reservation`,
              );
            }
          }
          if (allocated) {
            assignedRoomId = allocated.roomId;
            assignedAt = receivedAt;
            status = ReservationStatus.ARRIVAL_READY;
            allocatedRoomIds.push(allocated.roomId);
          }
        }

        const reservationCode = totalRoomsCount > 1 ? `${hold.code}-R${sequence}` : hold.code;
        const created = await tx.reservation.create({
          data: {
            hotelId: hold.hotelId,
            roomId: assignedRoomId,
            roomTypeId: item.roomType.id,
            roomTypeSnapshot: item.roomType.name,
            reservationCode,
            groupCode,
            groupId,
            guestDisplayName: snapshot.guestName,
            guestPhone: hold.guestPhone,
            guestEmail: hold.guestEmail,
            bookingChannel: "VIETSAGE_BOOKING",
            sourceCategory: BookingSourceCategory.DIRECT,
            lookupTokenHash: hold.lookupTokenHash,
            idempotencyKey: `${hold.idempotencyKey}#paid-${sequence}`,
            status,
            plannedCheckInAt: hold.checkInAt,
            plannedCheckOutAt: hold.checkOutAt,
            baseNightlyRateSnapshot: avgNightlyRate,
            nightlyRateSnapshot: avgNightlyRate,
            guestCount: roomGuestCount,
            notes: snapshot.notes ?? null,
            assignedAt,
            chargeLines: {
              create: (item.nightlyBreakdown ?? []).map((night: any) => ({
                hotelId: hold.hotelId,
                lineType: ReservationChargeLineType.ROOM_NIGHT,
                serviceDate: new Date(`${night.date}T00:00:00.000Z`),
                nameSnapshot: `Tiền phòng đêm ${night.date} (${item.roomType.name})`,
                codeSnapshot: item.roomType.normalizedKey,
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
            chargeLines: true,
            room: { select: { roomNumber: true, floor: true } },
            roomType: { select: { id: true, name: true } },
          },
        });
        rows.push(created);
      }
    }
    let allocated = 0;
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      const amount =
        index === rows.length - 1
          ? hold.depositAmount - allocated
          : Math.floor(hold.depositAmount / rows.length);
      await tx.bookingPayment.create({
        data: {
          hotelId: hold.hotelId,
          reservationId: row.id,
          intent: hold.depositPercent === 100 ? "FULL" : "DEPOSIT",
          inputMode: hold.depositPercent === 100 ? "FULL" : "PERCENT",
          percentValue: new Prisma.Decimal(hold.depositPercent),
          requestedAmount: new Prisma.Decimal(amount),
          receivedAmount: new Prisma.Decimal(amount),
          paymentMethod: "BANK_TRANSFER",
          status: "COMPLETED",
          destinationAccount: "VIETSAGE_COLLECT",
          transactionReference: reference,
          receivedAt,
          idempotencyKey: `sepay:${hold.code}:${row.id}`,
        },
      });
      allocated += amount;
    }
    return rows;
  }

  async confirmSePay(input: {
    code: string;
    amount: number;
    receivedAt: Date;
    bank: string;
    account: string;
    eventId: string;
    reference: string | null;
  }) {
    const environment = sepayEnvironment();
    if (!environment || !input.eventId) return false;
    const normalized = input.code.trim().toUpperCase();
    const candidateCodes = this.expandCanonicalHoldCodes(normalized);
    return this.prisma.$transaction(async (tx) => {
      const prior = await tx.sePayEvent.findUnique({ where: { id: input.eventId } });
      if (prior) return prior.success;
      if (normalized) {
        await tx.$executeRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
          "sepay",
          normalized.replace(/[^A-Z0-9]/g, ""),
        );
      }
      const hold =
        candidateCodes.length > 0
          ? await tx.directBookingHold.findFirst({
              where: { environment, code: { in: candidateCodes } },
              include: { rooms: true },
            })
          : null;
      if (
        hold &&
        hold.status === "PAID" &&
        hold.reference &&
        input.reference &&
        hold.reference === input.reference &&
        Number(hold.depositAmount) === Math.round(input.amount) &&
        hold.accountNumber === input.account.trim()
      ) {
        await tx.sePayEvent.create({
          data: {
            id: input.eventId,
            environment,
            code: hold.code,
            amount: new Prisma.Decimal(input.amount),
            reference: input.reference,
            success: true,
          },
        });
        return true;
      }
      const receivedAtOkay =
        input.receivedAt.getTime() >=
          new Date((hold as any)?.createdAt ?? Date.now()).getTime() - 120000 &&
        input.receivedAt.getTime() <= Date.now() + 120000;
      if (
        !hold ||
        hold.status !== "PENDING" ||
        new Date() >= hold.expiresAt ||
        Number(hold.depositAmount) !== Math.round(input.amount) ||
        hold.bankCode.toUpperCase() !== input.bank.trim().toUpperCase() ||
        hold.accountNumber !== input.account.trim() ||
        !receivedAtOkay
      ) {
        await tx.sePayEvent.create({
          data: {
            id: input.eventId,
            environment,
            code: normalized || null,
            amount: new Prisma.Decimal(input.amount),
            reference: input.reference,
            success: false,
          },
        });
        return false;
      }
      const claimed = await tx.directBookingHold.updateMany({
        where: { code: hold.code, status: "PENDING", expiresAt: { gt: new Date() } },
        data: {
          status: "PAID",
          paidAt: input.receivedAt,
          eventId: input.eventId,
          reference: input.reference,
        },
      });
      if (claimed.count !== 1) {
        await tx.sePayEvent.create({
          data: {
            id: input.eventId,
            environment,
            code: hold.code,
            amount: new Prisma.Decimal(input.amount),
            reference: input.reference,
            success: false,
          },
        });
        return false;
      }
      const rows = await this.materializePaidHold(tx, hold, input.receivedAt, input.reference);
      await tx.sePayEvent.create({
        data: {
          id: input.eventId,
          environment,
          code: hold.code,
          amount: new Prisma.Decimal(input.amount),
          reference: input.reference,
          success: true,
        },
      });
      const roomNumbers = rows
        .map((r: any) => r.room?.roomNumber)
        .filter((n: unknown): n is string => typeof n === "string" && n.length > 0);
      setImmediate(() => {
        this.triggerChannexAvailabilitySync(
          hold.hotelId,
          toYmd(hold.checkInAt, VIETNAM_TIME_ZONE),
          addDaysYmd(toYmd(hold.checkOutAt, VIETNAM_TIME_ZONE), -1),
        );
        try {
          RequestRealtimeEmitter.emitChannelBookingCreated({
            hotelId: hold.hotelId,
            bookingId: rows[0]?.id ?? hold.code,
            reservationId: rows[0]?.id,
            otaName: "VietSage Booking",
            reservationCode: hold.code,
            guestName: (hold.snapshot as any)?.guestName ?? "",
            roomNumber: roomNumbers.length > 0 ? roomNumbers.join(", ") : null,
            roomType:
              (hold.snapshot as any)?.itemQuotes
                ?.map((item: any) =>
                  Number(item.roomsCount ?? 1) > 1
                    ? `${item.roomsCount} × ${item.roomType?.name}`
                    : item.roomType?.name,
                )
                .join(", ") ?? "",
            checkInDate: toYmd(hold.checkInAt, VIETNAM_TIME_ZONE),
            checkOutDate: toYmd(hold.checkOutAt, VIETNAM_TIME_ZONE),
            amount: hold.totalAmount,
            depositAmount: hold.depositAmount,
            paidAmount: hold.depositAmount,
            currency: "VND",
          });
        } catch (error) {
          this.logger.warn(`Failed to emit paid booking event: ${String(error)}`);
        }
      });
      return true;
    });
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
      },
      include: {
        hotel: {
          select: {
            id: true,
            name: true,
            code: true,
            province: true,
            area: true,
            hotlinePhone: true,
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
      galleryImages: unknown[];
      minNightlyRate: number | null;
      listedRoomTypesCount: number;
      maxGuests: number;
      createdAt: Date;
    }> = [];

    for (const cfg of configs) {
      const cityValue = (cfg.hotel.province ?? "").trim() || null;
      const unlinkedCounts = await this.countUnlinkedSellableRoomsByKey(cfg.hotelId);
      const roomTypesWithSellableCount = cfg.hotel.roomTypes.map((rt) => ({
        ...rt,
        sellableCount: rt.rooms.length + (unlinkedCounts.get(rt.normalizedKey) ?? 0),
      }));
      const sellableRoomTypes = roomTypesWithSellableCount.filter((rt) => rt.sellableCount > 0);
      if (sellableRoomTypes.length === 0) {
        continue;
      }

      if (cityValue) {
        citiesSet.add(cityValue);
      }

      const displayName = cfg.hotel.name.trim();
      const addressValue = (cfg.hotel.area ?? "").trim() || null;

      if (query.city) {
        const needle = query.city.toLowerCase();
        if (!cityValue || !cityValue.toLowerCase().includes(needle)) {
          continue;
        }
      }

      if (query.keyword) {
        const kw = query.keyword.toLowerCase();
        const haystack = [cfg.hotel.name, cityValue ?? "", addressValue ?? ""]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(kw)) {
          continue;
        }
      }

      const totalSellableCapacity = sellableRoomTypes.reduce(
        (sum, rt) => sum + Math.max(1, rt.maxOccupancy ?? 2) * rt.sellableCount,
        0,
      );
      if (query.guests && totalSellableCapacity < query.guests) {
        continue;
      }
      const guestFilteredRoomTypes = sellableRoomTypes;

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

      const galleryImages = Array.isArray(cfg.galleryImages)
        ? cfg.galleryImages.filter(
            (item): item is string => typeof item === "string" && item.trim().length > 0,
          )
        : [];

      rawItems.push({
        hotelId: cfg.hotelId,
        slug: cfg.slug,
        name: displayName,
        city: cityValue,
        address: addressValue,
        description: null,
        starRating: 4,
        thumbnailUrl: cfg.thumbnailUrl ?? galleryImages[0] ?? null,
        galleryImages,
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
            hotlinePhone: true,
          },
        },
      },
    });
    if (!config) {
      throw new NotFoundException("HOTEL_NOT_FOUND");
    }

    const [template, roomTypes, unlinkedCounts] = await Promise.all([
      ensureHotelConfirmationTemplate(this.prisma, config.hotelId, config.hotel.name),
      this.prisma.roomType.findMany({
        where: {
          hotelId: config.hotelId,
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
        orderBy: [{ basePrice: "asc" }, { name: "asc" }],
      }),
      this.countUnlinkedSellableRoomsByKey(config.hotelId),
    ]);

    const sellableRoomTypes = roomTypes
      .map((rt) => ({
        ...rt,
        sellableCount: rt.rooms.length + (unlinkedCounts.get(rt.normalizedKey) ?? 0),
      }))
      .filter((rt) => rt.sellableCount > 0);
    const today = todayYmd(VIETNAM_TIME_ZONE);
    const hasValidDateRange = Boolean(
      query.checkInDate &&
      query.checkOutDate &&
      query.checkOutDate > query.checkInDate &&
      query.checkInDate >= today,
    );
    const stayNights = hasValidDateRange
      ? listYmdRange(query.checkInDate!, addDaysYmd(query.checkOutDate!, -1))
      : [];

    let grid: Awaited<ReturnType<AriCoreService["getInventoryGrid"]>> | null = null;
    if (hasValidDateRange && stayNights.length > 0 && stayNights.length <= 30) {
      grid = await this.ariCoreService.getInventoryGrid(
        config.hotelId,
        query.checkInDate!,
        query.checkOutDate!,
      );
    }

    const mappedRoomTypes = sellableRoomTypes.map((rt) => {
      const basePrice = rt.basePrice !== null ? Number(rt.basePrice) : null;
      let availableRooms: number = rt.sellableCount;
      let nightlyPriceFrom: number | null = basePrice;
      let isSoldOut = availableRooms <= 0;
      let isBookable = !isSoldOut;
      let unavailableReason: string | null = isSoldOut ? "Hết phòng" : null;

      if (grid && stayNights.length > 0) {
        const rtGrid = grid.roomTypes.find((g) => g.roomType === rt.name);
        if (!rtGrid) {
          availableRooms = 0;
          isSoldOut = true;
          isBookable = false;
          unavailableReason = "Hết phòng";
        } else {
          const dayMap = new Map(rtGrid.days.map((d) => [d.date, d]));
          const stayDays = stayNights
            .map((d) => dayMap.get(d))
            .filter((d): d is NonNullable<typeof d> => Boolean(d));
          const checkInDay = stayDays[0];
          const checkOutDay = dayMap.get(query.checkOutDate!);

          const rates = stayDays.map((d) => d.rate).filter((r): r is number => r !== null && r > 0);
          if (rates.length > 0) {
            nightlyPriceFrom = Math.min(...rates);
          }

          if (stayDays.length !== stayNights.length) {
            availableRooms = 0;
            isSoldOut = true;
            isBookable = false;
            unavailableReason = "Hết phòng";
          } else if (stayDays.some((d) => d.stopSell)) {
            availableRooms = 0;
            isSoldOut = true;
            isBookable = false;
            unavailableReason = "Ngừng mở bán";
          } else if (stayDays.some((d) => d.rate === null || d.rate <= 0)) {
            availableRooms = 0;
            isSoldOut = true;
            isBookable = false;
            unavailableReason = "Chưa mở giá";
          } else {
            const minAvail = Math.max(0, Math.min(...stayDays.map((d) => d.availableRooms)));
            availableRooms = minAvail;
            if (minAvail <= 0) {
              isSoldOut = true;
              isBookable = false;
              unavailableReason = "Hết phòng";
            } else if (checkInDay?.closedToArrival || checkOutDay?.closedToDeparture) {
              isSoldOut = false;
              isBookable = false;
              unavailableReason = "Không nhận/trả phòng ngày này";
            } else if (
              (checkInDay?.minStayArrival ?? 1) > stayNights.length ||
              stayDays.some((d) => d.minStayThrough > stayNights.length)
            ) {
              isSoldOut = false;
              isBookable = false;
              unavailableReason = "Chưa đủ số đêm tối thiểu";
            } else if (stayDays.some((d) => d.maxStay > 0 && stayNights.length > d.maxStay)) {
              isSoldOut = false;
              isBookable = false;
              unavailableReason = "Vượt quá số đêm tối đa";
            } else {
              isSoldOut = false;
              isBookable = true;
              unavailableReason = null;
            }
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
        isSoldOut,
        isBookable,
        unavailableReason,
        physicalRoomsCount: rt.sellableCount,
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

    const paymentPolicy = await this.loadDepositPolicy();
    const depositPercent = config.paymentMode === "BANK_DEPOSIT" ? paymentPolicy.depositPercent : 0;
    const depositOptions =
      config.paymentMode === "BANK_DEPOSIT"
        ? this.resolveDepositOptions(paymentPolicy.depositPercent)
        : [];
    return {
      hotel: {
        id: config.hotelId,
        slug: config.slug,
        name: config.hotel.name,
        city: config.hotel.province ?? null,
        address: config.hotel.area ?? null,
        description: null,
        starRating: 4,
        thumbnailUrl: config.thumbnailUrl ?? null,
        galleryImages: Array.isArray(config.galleryImages) ? config.galleryImages : [],
        hotlinePhone: config.hotel.hotlinePhone ?? null,
        cancellationPolicy: null,
        autoAssignRoom: Boolean(config.autoAssignRoom),
      },
      confirmationTemplate: this.mapConfirmationTemplate(template),
      roomTypes: mappedRoomTypes,
      paymentMode: config.paymentMode,
      depositPercent,
      depositOptions,
      paymentReady: config.paymentMode !== "BANK_DEPOSIT" || paymentPolicy.paymentReady,
    };
  }

  private normalizeRequestedRoomItems(input: {
    items?: PublicQuoteRoomItemDto[];
    roomTypeId?: string;
    roomsCount?: number;
  }): NormalizedRoomRequestItem[] {
    const merged = new Map<string, number>();
    if (input.items && input.items.length > 0) {
      for (const item of input.items) {
        const id = item.roomTypeId.trim();
        if (!id) continue;
        merged.set(id, (merged.get(id) ?? 0) + item.roomsCount);
      }
    } else if (input.roomTypeId) {
      merged.set(input.roomTypeId.trim(), input.roomsCount ?? 1);
    }

    const result = Array.from(merged.entries()).map(([roomTypeId, roomsCount]) => ({
      roomTypeId,
      roomsCount,
    }));
    if (result.length === 0) {
      throw new BadRequestException("NO_ROOMS_SELECTED");
    }
    return result;
  }

  private async loadListedRoomTypes(hotelId: string, roomTypeIds: string[]) {
    if (typeof (this.prisma.roomType as any)?.findMany === "function") {
      return this.prisma.roomType.findMany({
        where: {
          id: { in: roomTypeIds },
          hotelId,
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
    }
    const found = await Promise.all(
      roomTypeIds.map((id) =>
        this.prisma.roomType.findFirst({
          where: { id, hotelId, isListedOnline: true },
          select: {
            id: true,
            name: true,
            normalizedKey: true,
            basePrice: true,
            maxOccupancy: true,
          },
        }),
      ),
    );
    return found.filter((rt): rt is NonNullable<typeof rt> => Boolean(rt));
  }

  private async evaluateQuoteInternal(dto: PublicQuoteBodyDto) {
    const nights = this.validateStayDates(dto.checkInDate, dto.checkOutDate);
    const requestedItems = this.normalizeRequestedRoomItems(dto);
    const totalRoomsCount = requestedItems.reduce((sum, item) => sum + item.roomsCount, 0);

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
            hotlinePhone: true,
          },
        },
      },
    });
    if (!config) {
      throw new NotFoundException("HOTEL_NOT_FOUND");
    }

    const roomTypeIds = requestedItems.map((item) => item.roomTypeId);
    const roomTypes = await this.loadListedRoomTypes(config.hotelId, roomTypeIds);
    const roomTypeById = new Map(roomTypes.map((rt) => [rt.id, rt]));

    for (const item of requestedItems) {
      if (!roomTypeById.has(item.roomTypeId)) {
        throw new NotFoundException("ROOM_TYPE_NOT_FOUND");
      }
    }

    const grid = await this.ariCoreService.getInventoryGrid(
      config.hotelId,
      dto.checkInDate,
      dto.checkOutDate,
      requestedItems.length === 1
        ? roomTypeById.get(requestedItems[0].roomTypeId)?.name
        : undefined,
    );

    const itemQuotes: EvaluatedRoomItemQuote[] = [];
    const aggregatedNightMap = new Map<string, number>();
    let totalAmount = 0;

    for (const item of requestedItems) {
      const roomType = roomTypeById.get(item.roomTypeId)!;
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
      const nightlyBreakdown: QuoteNightlyItem[] = [];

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
        if (day.availableRooms < item.roomsCount) {
          throw new ConflictException("ROOM_NOT_AVAILABLE");
        }
        if (day.rate === null || day.rate <= 0) {
          throw new ConflictException("ROOM_NOT_AVAILABLE");
        }
        minAvailableRooms = Math.min(minAvailableRooms, day.availableRooms);
        const unitRate = Math.round(day.rate);
        const lineTotal = unitRate * item.roomsCount;
        perRoomTotal += unitRate;
        nightlyBreakdown.push({
          date: day.date,
          unitRate,
          roomsCount: item.roomsCount,
          lineTotal,
          ratePlanCode: day.ratePlanCode || "STANDARD",
        });
        aggregatedNightMap.set(day.date, (aggregatedNightMap.get(day.date) ?? 0) + lineTotal);
      }

      const subtotalAmount = perRoomTotal * item.roomsCount;
      totalAmount += subtotalAmount;
      itemQuotes.push({
        roomType,
        roomsCount: item.roomsCount,
        availableRooms: minAvailableRooms === Number.MAX_SAFE_INTEGER ? 0 : minAvailableRooms,
        perRoomTotal,
        subtotalAmount,
        nightlyBreakdown,
      });
    }

    const aggregatedNightlyBreakdown = Array.from(aggregatedNightMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, lineTotal]) => ({
        date,
        unitRate: Math.round(lineTotal / Math.max(1, totalRoomsCount)),
        roomsCount: totalRoomsCount,
        lineTotal: Math.round(lineTotal),
        ratePlanCode: "STANDARD",
      }));

    const primaryItem = itemQuotes[0];

    return {
      config,
      roomType: primaryItem.roomType,
      itemQuotes,
      nightsCount: nights.length,
      totalRoomsCount,
      availableRooms: primaryItem.availableRooms,
      nightlyBreakdown:
        itemQuotes.length === 1 ? primaryItem.nightlyBreakdown : aggregatedNightlyBreakdown,
      perRoomTotal: primaryItem.perRoomTotal,
      totalAmount,
    };
  }

  async quote(dto: PublicQuoteBodyDto) {
    const evaluated = await this.evaluateQuoteInternal(dto);
    const paymentPolicy = await this.loadDepositPolicy();
    const depositOptions =
      evaluated.config.paymentMode === "BANK_DEPOSIT"
        ? this.resolveDepositOptions(paymentPolicy.depositPercent)
        : [];
    const depositPercent = this.resolveEffectiveDepositPercent(
      evaluated.config.paymentMode,
      paymentPolicy.depositPercent,
      dto.depositPercent,
    );
    return {
      depositPercent,
      depositOptions,
      depositAmount:
        evaluated.config.paymentMode === "BANK_DEPOSIT"
          ? Math.round((evaluated.totalAmount * depositPercent) / 100)
          : 0,
      paymentReady: evaluated.config.paymentMode !== "BANK_DEPOSIT" || paymentPolicy.paymentReady,
      hotelId: evaluated.config.hotelId,
      hotelName: evaluated.config.hotel.name,
      slug: evaluated.config.slug,
      roomTypeId: evaluated.roomType.id,
      roomTypeName: evaluated.itemQuotes.map((item) => item.roomType.name).join(", "),
      checkInDate: dto.checkInDate,
      checkOutDate: dto.checkOutDate,
      nights: evaluated.nightsCount,
      roomsCount: evaluated.totalRoomsCount,
      totalRoomsCount: evaluated.totalRoomsCount,
      currency: "VND" as const,
      paymentMode: evaluated.config.paymentMode,
      availableRooms: evaluated.availableRooms,
      items: evaluated.itemQuotes.map((item) => ({
        roomTypeId: item.roomType.id,
        roomTypeName: item.roomType.name,
        roomsCount: item.roomsCount,
        availableRooms: item.availableRooms,
        perRoomTotal: item.perRoomTotal,
        subtotalAmount: item.subtotalAmount,
        nightlyBreakdown: item.nightlyBreakdown,
      })),
      nightlyBreakdown: evaluated.nightlyBreakdown,
      perRoomTotal: evaluated.perRoomTotal,
      totalAmount: evaluated.totalAmount,
    };
  }

  private async buildPublicBookingResponse(
    reservations: Array<any>,
    config: any,
    hotel: any,
    fallbackRoomType: any,
    template: any,
    lookupToken: string | null,
  ) {
    const primary = reservations[0];
    const checkInDate = toYmd(primary.plannedCheckInAt, VIETNAM_TIME_ZONE);
    const checkOutDate = toYmd(primary.plannedCheckOutAt, VIETNAM_TIME_ZONE);
    const nights = Math.max(1, diffCalendarDays(checkInDate, checkOutDate, VIETNAM_TIME_ZONE));

    const linesByDate = new Map<string, number>();
    const byRoomType = new Map<
      string,
      {
        roomTypeId: string;
        roomTypeName: string;
        roomsCount: number;
        subtotalAmount: number;
        linesByDate: Map<string, number>;
      }
    >();
    let totalAmount = 0;

    for (const res of reservations) {
      const rtId = res.roomType?.id ?? res.roomTypeId ?? fallbackRoomType?.id ?? "room-type";
      const rtName =
        res.roomType?.name ?? res.roomTypeSnapshot ?? fallbackRoomType?.name ?? "Phòng tiêu chuẩn";
      const rtGroup = byRoomType.get(rtId) ?? {
        roomTypeId: rtId,
        roomTypeName: rtName,
        roomsCount: 0,
        subtotalAmount: 0,
        linesByDate: new Map<string, number>(),
      };
      rtGroup.roomsCount += 1;

      for (const line of res.chargeLines ?? []) {
        if (line.lineType !== "ROOM_NIGHT") continue;
        const amt = Number(line.totalSnapshot ?? 0);
        totalAmount += amt;
        rtGroup.subtotalAmount += amt;
        if (line.serviceDate) {
          const d = toYmd(new Date(line.serviceDate), VIETNAM_TIME_ZONE);
          linesByDate.set(d, (linesByDate.get(d) ?? 0) + Number(line.unitPriceSnapshot ?? amt));
          rtGroup.linesByDate.set(
            d,
            (rtGroup.linesByDate.get(d) ?? 0) + Number(line.unitPriceSnapshot ?? amt),
          );
        }
      }
      byRoomType.set(rtId, rtGroup);
    }

    const roomItems = Array.from(byRoomType.values()).map((rtGroup) => {
      const rtNightly = Array.from(rtGroup.linesByDate.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, sumUnit]) => ({
          date,
          unitRate: Math.round(sumUnit / Math.max(1, rtGroup.roomsCount)),
          roomsCount: rtGroup.roomsCount,
          lineTotal: Math.round(sumUnit),
        }));
      const subtotalAmount = Math.round(rtGroup.subtotalAmount);
      return {
        roomTypeId: rtGroup.roomTypeId,
        roomTypeName: rtGroup.roomTypeName,
        roomsCount: rtGroup.roomsCount,
        perRoomTotal: Math.round(subtotalAmount / Math.max(1, rtGroup.roomsCount)),
        subtotalAmount,
        nightlyBreakdown: rtNightly,
      };
    });

    const nightlyBreakdown = Array.from(linesByDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, sumUnit]) => ({
        date,
        unitRate: Math.round(sumUnit / Math.max(1, reservations.length)),
        roomsCount: reservations.length,
        lineTotal: Math.round(sumUnit),
      }));

    const bookingCode = primary.groupCode ?? primary.reservationCode;
    const depositHold =
      typeof (this.prisma as any).directBookingHold?.findUnique === "function"
        ? await this.prisma.directBookingHold.findUnique({
            where: { code: bookingCode },
            select: {
              depositPercent: true,
              depositAmount: true,
              status: true,
              expiresAt: true,
              environment: true,
              bankCode: true,
              accountNumber: true,
              accountName: true,
            },
          })
        : null;
    const depositAmount = Number(depositHold?.depositAmount ?? 0);
    const paidAmount = depositHold?.status === "PAID" ? depositAmount : 0;
    const combinedRoomTypeName =
      roomItems.length > 1
        ? roomItems.map((item) => `${item.roomsCount} × ${item.roomTypeName}`).join(", ")
        : (roomItems[0]?.roomTypeName ?? fallbackRoomType?.name ?? "");

    return {
      depositPercent: Number(depositHold?.depositPercent ?? 0),
      depositAmount,
      paidAmount,
      paymentExpiresAt: primary.paymentExpiresAt
        ? new Date(primary.paymentExpiresAt).toISOString()
        : null,
      paymentAccount: null,
      qrUrl: null,
      paymentCode: null,
      sandbox: depositHold?.environment === "sandbox",
      bookingCode,
      groupCode: primary.groupCode ?? null,
      lookupToken,
      status: primary.status,
      paymentMode: config.paymentMode,
      paymentStatusLabel:
        config.paymentMode === "BANK_DEPOSIT"
          ? "Đặt cọc chuyển khoản trước khi nhận phòng"
          : config.paymentMode === "ONLINE_FULL"
            ? "Thanh toán trực tuyến"
            : "Thanh toán tại quầy khi nhận phòng",
      bookingChannel: "VIETSAGE_BOOKING" as const,
      hotel: {
        id: config.hotelId,
        slug: config.slug,
        name: hotel.name,
        address: hotel.area ?? null,
        city: hotel.province ?? null,
        hotlinePhone: hotel.hotlinePhone ?? null,
      },
      roomType: {
        id: roomItems[0]?.roomTypeId ?? fallbackRoomType?.id ?? "",
        name: combinedRoomTypeName,
      },
      roomItems,
      assignedRooms: reservations.map((r) => ({
        reservationId: r.id,
        reservationCode: r.reservationCode,
        roomTypeId: r.roomType?.id ?? r.roomTypeId ?? null,
        roomTypeName: r.roomType?.name ?? r.roomTypeSnapshot ?? fallbackRoomType?.name ?? null,
        roomNumber: r.room?.roomNumber ?? null,
        floor: r.room?.floor ?? null,
      })),
      checkInDate,
      checkOutDate,
      nights,
      roomsCount: reservations.length,
      guestName: primary.guestDisplayName,
      guestPhone: primary.guestPhone ?? "",
      guestEmail: primary.guestEmail ?? null,
      guestCount: reservations.reduce((sum, r) => sum + (Number(r.guestCount) || 0), 0) || 1,
      notes: primary.notes ?? null,
      currency: "VND" as const,
      nightlyBreakdown,
      totalAmount: Math.round(totalAmount),
      confirmationTemplate: this.mapConfirmationTemplate(template),
      createdAt: primary.createdAt.toISOString(),
    };
  }

  private async assertContinuousPhysicalRoomCapacity(
    tx: Prisma.TransactionClient,
    input: {
      hotelId: string;
      roomType: { id: string; normalizedKey: string };
      checkInAt: Date;
      checkOutAt: Date;
      requestedRoomsCount: number;
    },
  ): Promise<void> {
    if (typeof (tx as any).room?.findMany !== "function") {
      return;
    }

    const rooms = await (tx as any).room.findMany({
      where: {
        hotelId: input.hotelId,
        status: { notIn: NON_SELLABLE_ROOM_STATUSES },
        OR: [{ roomTypeId: input.roomType.id }, { roomTypeId: null, type: { not: null } }],
      },
      select: { id: true, roomTypeId: true, type: true },
    });

    const candidateRoomIds: string[] = [];
    for (const room of rooms as Array<{
      id: string;
      roomTypeId: string | null;
      type: string | null;
    }>) {
      if (
        room.roomTypeId === input.roomType.id ||
        (!room.roomTypeId && normalizeRoomTypeKey(room.type) === input.roomType.normalizedKey)
      ) {
        candidateRoomIds.push(room.id);
      }
    }

    if (candidateRoomIds.length < input.requestedRoomsCount) {
      throw new ConflictException("ROOM_NOT_AVAILABLE");
    }

    const now = new Date();
    const checkInYmd = toYmd(input.checkInAt, VIETNAM_TIME_ZONE);
    const currentYmd = todayYmd(VIETNAM_TIME_ZONE);
    const includesCurrentDay = checkInYmd <= currentYmd;

    const [assignedReservations, unassignedCount, stays, blocks, heldRooms] = await Promise.all([
      typeof (tx as any).reservation?.findMany === "function"
        ? (tx as any).reservation.findMany({
            where: {
              hotelId: input.hotelId,
              roomId: { in: candidateRoomIds },
              status: {
                in: [
                  ReservationStatus.CONFIRMED,
                  ReservationStatus.ARRIVAL_READY,
                  ReservationStatus.CHECKED_IN,
                ],
              },
              plannedCheckInAt: { lt: input.checkOutAt },
              plannedCheckOutAt: { gt: input.checkInAt },
            },
            select: { roomId: true },
          })
        : Promise.resolve([]),
      typeof (tx as any).reservation?.count === "function"
        ? (tx as any).reservation.count({
            where: {
              hotelId: input.hotelId,
              roomTypeId: input.roomType.id,
              roomId: null,
              status: {
                in: [ReservationStatus.CONFIRMED, ReservationStatus.ARRIVAL_READY],
              },
              plannedCheckInAt: { lt: input.checkOutAt },
              plannedCheckOutAt: { gt: input.checkInAt },
            },
          })
        : Promise.resolve(0),
      typeof (tx as any).guestStay?.findMany === "function"
        ? (tx as any).guestStay.findMany({
            where: {
              hotelId: input.hotelId,
              roomId: { in: candidateRoomIds },
              checkedOutAt: null,
              status: {
                in: [
                  GuestStayStatus.RESERVED,
                  GuestStayStatus.CHECKED_IN,
                  GuestStayStatus.ACTIVE,
                  GuestStayStatus.CHECKOUT_PENDING,
                ],
              },
              OR: [
                {
                  plannedCheckInAt: { lt: input.checkOutAt },
                  plannedCheckOutAt: { gt: input.checkInAt },
                },
                ...(includesCurrentDay
                  ? [
                      {
                        status: {
                          in: [
                            GuestStayStatus.CHECKED_IN,
                            GuestStayStatus.ACTIVE,
                            GuestStayStatus.CHECKOUT_PENDING,
                          ],
                        },
                        plannedCheckOutAt: { lt: now },
                      },
                    ]
                  : []),
              ],
            },
            select: { roomId: true },
          })
        : Promise.resolve([]),
      typeof (tx as any).roomBlock?.findMany === "function"
        ? (tx as any).roomBlock.findMany({
            where: {
              hotelId: input.hotelId,
              roomId: { in: candidateRoomIds },
              releasedAt: null,
              startAt: { lt: input.checkOutAt },
              endAt: { gt: input.checkInAt },
            },
            select: { roomId: true },
          })
        : Promise.resolve([]),
      typeof (tx as any).directBookingHoldRoom?.findMany === "function"
        ? (tx as any).directBookingHoldRoom.findMany({
            where: {
              OR: [
                { roomId: { in: candidateRoomIds } },
                { roomId: null, roomTypeId: input.roomType.id },
              ],
              hold: {
                hotelId: input.hotelId,
                status: "PENDING",
                expiresAt: { gt: now },
                checkInAt: { lt: input.checkOutAt },
                checkOutAt: { gt: input.checkInAt },
              },
            },
            select: { roomId: true },
          })
        : Promise.resolve([]),
    ]);

    const busyRoomIds = new Set<string>();
    for (const row of assignedReservations as Array<{ roomId: string | null }>) {
      if (row.roomId) busyRoomIds.add(row.roomId);
    }
    for (const row of stays as Array<{ roomId: string | null }>) {
      if (row.roomId) busyRoomIds.add(row.roomId);
    }
    for (const row of blocks as Array<{ roomId: string | null }>) {
      if (row.roomId) busyRoomIds.add(row.roomId);
    }
    let unassignedHeldCount = 0;
    for (const row of heldRooms as Array<{ roomId: string | null }>) {
      if (row.roomId) busyRoomIds.add(row.roomId);
      else unassignedHeldCount += 1;
    }

    const continuousFreeRooms =
      candidateRoomIds.length - busyRoomIds.size - Number(unassignedCount) - unassignedHeldCount;
    if (continuousFreeRooms < input.requestedRoomsCount) {
      throw new ConflictException("ROOM_NOT_AVAILABLE");
    }
  }

  private async buildPaidHoldReplayResponse(hold: any) {
    const paidRows = await this.prisma.reservation.findMany({
      where: {
        hotelId: hold.hotelId,
        OR: [{ groupCode: hold.code }, { reservationCode: hold.code }],
      },
      include: {
        room: { select: { roomNumber: true, floor: true } },
        roomType: { select: { id: true, name: true } },
        chargeLines: true,
      },
      orderBy: { reservationCode: "asc" },
    });
    if (paidRows.length === 0) return null;
    const tpl = await ensureHotelConfirmationTemplate(this.prisma, hold.hotelId, hold.hotel?.name);
    const primary = paidRows[0];
    return this.buildPublicBookingResponse(
      paidRows,
      hold.hotel?.directBookingConfig ?? {
        hotelId: hold.hotelId,
        slug: "",
        paymentMode: "BANK_DEPOSIT",
      },
      hold.hotel,
      primary.roomType ?? { id: primary.roomTypeId ?? "", name: primary.roomTypeSnapshot ?? "" },
      tpl,
      null,
    );
  }

  async createReservation(dto: PublicCreateReservationBodyDto, headerIdempotencyKey?: string) {
    if (dto.website && dto.website.length > 0) {
      throw new BadRequestException("BAD_REQUEST");
    }

    const idempotencyKey =
      headerIdempotencyKey?.trim() || dto.idempotencyKey?.trim() || randomUUID();

    const existingHold =
      typeof (this.prisma as any).directBookingHold?.findUnique === "function"
        ? await this.prisma.directBookingHold.findUnique({
            where: { idempotencyKey },
            include: {
              rooms: true,
              hotel: { include: { directBookingConfig: true, confirmationTemplate: true } },
            },
          })
        : null;
    if (existingHold) {
      if (existingHold.status === "PAID") {
        const paidView = await this.buildPaidHoldReplayResponse(existingHold);
        if (paidView) {
          return { isIdempotentReplay: true, data: paidView };
        }
      }
      return { isIdempotentReplay: true, data: this.buildHoldResponse(existingHold, null) };
    }

    // Check fast-path idempotency first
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
              roomType: { select: { id: true, name: true } },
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

    const evaluated = await this.evaluateQuoteInternal({
      slug: dto.slug,
      roomTypeId: dto.roomTypeId,
      checkInDate: dto.checkInDate,
      checkOutDate: dto.checkOutDate,
      roomsCount: dto.roomsCount,
      items: dto.items,
    });

    const paymentPolicy = await this.loadDepositPolicy();
    const expectedPaymentMode = dto.expectedPaymentMode;
    if (expectedPaymentMode && expectedPaymentMode !== evaluated.config.paymentMode) {
      throw new ConflictException("PAYMENT_MODE_CHANGED");
    }
    if (
      dto.expectedTotalAmount !== undefined &&
      dto.expectedTotalAmount !== evaluated.totalAmount
    ) {
      throw new ConflictException("QUOTE_CHANGED");
    }
    const depositPercent = this.resolveEffectiveDepositPercent(
      evaluated.config.paymentMode,
      paymentPolicy.depositPercent,
      dto.depositPercent,
    );
    const depositAmount =
      evaluated.config.paymentMode === "BANK_DEPOSIT"
        ? Math.round((evaluated.totalAmount * depositPercent) / 100)
        : 0;
    if (dto.expectedDepositAmount !== undefined && dto.expectedDepositAmount !== depositAmount) {
      throw new ConflictException("DEPOSIT_AMOUNT_CHANGED");
    }
    if (
      evaluated.config.paymentMode === "BANK_DEPOSIT" &&
      (!paymentPolicy.policy || !paymentPolicy.paymentReady)
    ) {
      throw new ConflictException("DEPOSIT_PAYMENT_NOT_READY");
    }
    if (evaluated.config.paymentMode === "ONLINE_FULL") {
      throw new ConflictException("ONLINE_FULL_PAYMENT_NOT_SUPPORTED");
    }

    const canonicalPhone = resolveCanonicalPhoneForStorage(dto.guestPhone);
    const cleanEmail = dto.guestEmail?.trim() || null;
    const totalRoomsCount = evaluated.totalRoomsCount;
    const totalGuests = Math.max(1, dto.guestCount ?? totalRoomsCount);

    const checkInAt = plainDateAtTime(dto.checkInDate, "14:00:00", VIETNAM_TIME_ZONE);
    const checkOutAt = plainDateAtTime(dto.checkOutDate, "12:00:00", VIETNAM_TIME_ZONE);
    const lookupToken = randomBytes(24).toString("hex");
    const lookupTokenHash = this.hashLookupToken(lookupToken);

    const dateStamp = dto.checkInDate.replace(/-/g, "").slice(2);
    const bookingCodeBase = `VSB-${dateStamp}-${randomBytes(2).toString("hex").toUpperCase()}`;
    const groupCode = totalRoomsCount > 1 ? bookingCodeBase : null;
    const sortedLockRoomTypeIds = evaluated.itemQuotes.map((q) => q.roomType.id).sort();

    if (evaluated.config.paymentMode === "BANK_DEPOSIT") {
      const holdTxResult = await this.prisma.$transaction(async (tx) => {
        for (const lockRoomTypeId of sortedLockRoomTypeIds) {
          await tx.$executeRawUnsafe(
            "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
            evaluated.config.hotelId,
            lockRoomTypeId,
          );
        }
        await tx.$executeRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
          evaluated.config.hotelId,
          canonicalPhone,
        );
        const replayHold = await tx.directBookingHold.findUnique({
          where: { idempotencyKey },
          include: {
            rooms: true,
            hotel: { include: { directBookingConfig: true, confirmationTemplate: true } },
          },
        });
        if (replayHold) return { isReplay: true as const, hold: replayHold };

        const active = await tx.directBookingHold.findFirst({
          where: {
            hotelId: evaluated.config.hotelId,
            guestPhone: canonicalPhone,
            status: "PENDING",
            expiresAt: { gt: new Date() },
          },
          select: { code: true },
        });
        if (active) {
          throw new ConflictException({
            code: "ACTIVE_PAYMENT_HOLD_EXISTS",
            message: "ACTIVE_PAYMENT_HOLD_EXISTS",
            bookingCode: active.code,
          });
        }
        const live = await this.evaluateQuoteInternal({
          slug: dto.slug,
          roomTypeId: dto.roomTypeId,
          checkInDate: dto.checkInDate,
          checkOutDate: dto.checkOutDate,
          roomsCount: dto.roomsCount,
          items: dto.items,
        });
        if (live.config.paymentMode !== "BANK_DEPOSIT") {
          throw new ConflictException("PAYMENT_MODE_CHANGED");
        }
        if (live.totalAmount !== evaluated.totalAmount) {
          throw new ConflictException("QUOTE_CHANGED");
        }
        const liveDepositAmount = Math.round((live.totalAmount * depositPercent) / 100);
        if (liveDepositAmount !== depositAmount) {
          throw new ConflictException("DEPOSIT_AMOUNT_CHANGED");
        }
        const code = bookingCodeBase;
        const heldRooms: Array<{ roomTypeId: string; roomId: string }> = [];
        const snapshotItems = live.itemQuotes.map((item) => ({
          roomType: {
            id: item.roomType.id,
            name: item.roomType.name,
            normalizedKey: item.roomType.normalizedKey,
          },
          roomsCount: item.roomsCount,
          perRoomTotal: item.perRoomTotal,
          subtotalAmount: item.subtotalAmount,
          nightlyBreakdown: item.nightlyBreakdown,
        }));
        for (const item of live.itemQuotes) {
          for (let i = 0; i < item.roomsCount; i += 1) {
            let allocation: Awaited<ReturnType<ReservationRoomAllocationService["allocateRoom"]>>;
            try {
              allocation = await this.roomAllocationService.allocateRoom(tx, {
                hotelId: live.config.hotelId,
                roomTypeId: item.roomType.id,
                interval: { checkInAt, checkOutAt },
                mode: "auto",
                excludedRoomIds: heldRooms.map((room) => room.roomId),
                guestCount: Math.max(1, Math.floor(totalGuests / totalRoomsCount)),
              });
            } catch (error) {
              if (error instanceof ConflictException)
                throw new ConflictException("ROOM_NOT_AVAILABLE");
              throw error;
            }
            heldRooms.push({ roomTypeId: item.roomType.id, roomId: allocation.roomId });
          }
        }
        const snapshot = JSON.parse(
          JSON.stringify({
            config: {
              hotelId: live.config.hotelId,
              slug: live.config.slug,
              autoAssignRoom: Boolean(live.config.autoAssignRoom),
            },
            hotel: {
              id: live.config.hotel.id,
              name: live.config.hotel.name,
              province: live.config.hotel.province,
              area: live.config.hotel.area,
              hotlinePhone: live.config.hotel.hotlinePhone,
            },
            itemQuotes: snapshotItems,
            nightlyBreakdown: live.nightlyBreakdown,
            checkInDate: dto.checkInDate,
            checkOutDate: dto.checkOutDate,
            nightsCount: live.nightsCount,
            totalRoomsCount,
            guestName: dto.guestName,
            guestCount: totalGuests,
            notes: dto.notes ?? null,
            autoAssignRoom: Boolean(live.config.autoAssignRoom),
          }),
        );
        const createdHold = await tx.directBookingHold.create({
          data: {
            code,
            hotelId: live.config.hotelId,
            environment: paymentPolicy.environment!,
            status: "PENDING",
            idempotencyKey,
            lookupTokenHash,
            guestPhone: canonicalPhone,
            guestEmail: cleanEmail,
            checkInAt,
            checkOutAt,
            expiresAt: new Date(Date.now() + paymentPolicy.holdMinutes * 60_000),
            totalAmount: live.totalAmount,
            depositAmount: liveDepositAmount,
            depositPercent,
            bankCode: paymentPolicy.policy!.bankCode,
            accountNumber: paymentPolicy.policy!.accountNumber,
            accountName: paymentPolicy.policy!.accountName,
            snapshot,
            rooms: { create: heldRooms },
          },
          include: {
            rooms: true,
            hotel: { include: { directBookingConfig: true, confirmationTemplate: true } },
          },
        });
        return { isReplay: false as const, hold: createdHold };
      });
      if (!holdTxResult.isReplay) {
        this.triggerChannexAvailabilitySync(
          evaluated.config.hotelId,
          dto.checkInDate,
          addDaysYmd(dto.checkOutDate, -1),
        );
      } else if (holdTxResult.hold.status === "PAID") {
        const paidView = await this.buildPaidHoldReplayResponse(holdTxResult.hold);
        if (paidView) {
          return { isIdempotentReplay: true, data: paidView };
        }
      }
      return {
        isIdempotentReplay: holdTxResult.isReplay,
        data: this.buildHoldResponse(holdTxResult.hold, holdTxResult.isReplay ? null : lookupToken),
      };
    }

    const txResult = await this.prisma.$transaction(async (tx) => {
      for (const lockRoomTypeId of sortedLockRoomTypeIds) {
        await tx.$executeRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
          evaluated.config.hotelId,
          lockRoomTypeId,
        );
      }

      const replay = await tx.reservation.findUnique({
        where: { idempotencyKey },
        include: {
          room: { select: { roomNumber: true, floor: true } },
          roomType: { select: { id: true, name: true } },
          chargeLines: true,
        },
      });
      if (replay) {
        const siblings = replay.groupCode
          ? await tx.reservation.findMany({
              where: { hotelId: replay.hotelId, groupCode: replay.groupCode },
              include: {
                room: { select: { roomNumber: true, floor: true } },
                roomType: { select: { id: true, name: true } },
                chargeLines: true,
              },
              orderBy: { reservationCode: "asc" },
            })
          : [replay];
        return { isIdempotentReplay: true, reservations: siblings };
      }

      // Re-verify live availability inside advisory locks
      const reEvaluated = await this.evaluateQuoteInternal({
        slug: dto.slug,
        roomTypeId: dto.roomTypeId,
        checkInDate: dto.checkInDate,
        checkOutDate: dto.checkOutDate,
        roomsCount: dto.roomsCount,
        items: dto.items,
      });
      if (reEvaluated.config.paymentMode !== "PAY_AT_HOTEL") {
        throw new ConflictException("PAYMENT_MODE_CHANGED");
      }
      if (
        dto.expectedTotalAmount !== undefined &&
        dto.expectedTotalAmount !== reEvaluated.totalAmount
      ) {
        throw new ConflictException("QUOTE_CHANGED");
      }

      let groupId: string | null = null;
      if (groupCode && (tx as any).reservationGroup?.upsert) {
        const savedGroup = await (tx as any).reservationGroup.upsert({
          where: {
            hotelId_groupCode: { hotelId: reEvaluated.config.hotelId, groupCode },
          },
          update: {
            leadGuestName: dto.guestName,
            leadGuestPhone: canonicalPhone,
          },
          create: {
            hotelId: reEvaluated.config.hotelId,
            groupCode,
            leadGuestName: dto.guestName,
            leadGuestPhone: canonicalPhone,
            sourceCategory: BookingSourceCategory.DIRECT,
            notes: dto.notes ?? null,
          },
          select: { id: true },
        });
        groupId = savedGroup?.id ?? null;
      }

      const createdReservations: Array<any> = [];
      const allocatedRoomIds: string[] = [];
      const basePerRoomGuest = Math.max(1, Math.floor(totalGuests / totalRoomsCount));
      const extraGuestRemainder = Math.max(0, totalGuests - basePerRoomGuest * totalRoomsCount);
      let roomSeq = 0;

      for (const itemQuote of reEvaluated.itemQuotes) {
        if (!reEvaluated.config.autoAssignRoom) {
          await this.assertContinuousPhysicalRoomCapacity(tx, {
            hotelId: reEvaluated.config.hotelId,
            roomType: itemQuote.roomType,
            checkInAt,
            checkOutAt,
            requestedRoomsCount: itemQuote.roomsCount,
          });
        }

        const avgNightlyRate = new Prisma.Decimal(itemQuote.perRoomTotal)
          .div(reEvaluated.nightsCount)
          .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
        const baseNightlyRate =
          itemQuote.roomType.basePrice !== null && Number(itemQuote.roomType.basePrice) > 0
            ? new Prisma.Decimal(itemQuote.roomType.basePrice)
            : avgNightlyRate;

        for (let i = 0; i < itemQuote.roomsCount; i += 1) {
          roomSeq += 1;
          const roomGuestCount =
            roomSeq <= extraGuestRemainder ? basePerRoomGuest + 1 : basePerRoomGuest;

          let assignedRoomId: string | null = null;
          let assignedAt: Date | null = null;
          let status: ReservationStatus = ReservationStatus.CONFIRMED;

          if (reEvaluated.config.autoAssignRoom) {
            let allocated: Awaited<ReturnType<ReservationRoomAllocationService["allocateRoom"]>>;
            try {
              allocated = await this.roomAllocationService.allocateRoom(tx, {
                hotelId: reEvaluated.config.hotelId,
                roomTypeId: itemQuote.roomType.id,
                interval: { checkInAt, checkOutAt },
                mode: "auto",
                excludedRoomIds: allocatedRoomIds,
                guestCount: roomGuestCount,
              });
            } catch (allocError) {
              if (
                allocError instanceof ConflictException &&
                allocError.message === "NO_AVAILABLE_ROOM"
              ) {
                throw new ConflictException("ROOM_NOT_AVAILABLE");
              }
              throw allocError;
            }
            assignedRoomId = allocated.roomId;
            assignedAt = new Date();
            status = ReservationStatus.ARRIVAL_READY;
            allocatedRoomIds.push(allocated.roomId);
          }

          const reservationCode =
            totalRoomsCount > 1 ? `${bookingCodeBase}-R${roomSeq}` : bookingCodeBase;
          const rowIdempotencyKey =
            roomSeq === 1 ? idempotencyKey : `${idempotencyKey}#${roomSeq - 1}`;

          const created = await tx.reservation.create({
            data: {
              hotelId: reEvaluated.config.hotelId,
              roomId: assignedRoomId,
              roomTypeId: itemQuote.roomType.id,
              roomTypeSnapshot: itemQuote.roomType.name,
              reservationCode,
              groupCode,
              groupId,
              guestDisplayName: dto.guestName,
              guestPhone: canonicalPhone,
              guestEmail: cleanEmail,
              bookingChannel: "VIETSAGE_BOOKING",
              sourceCategory: BookingSourceCategory.DIRECT,
              lookupTokenHash,
              idempotencyKey: rowIdempotencyKey,
              status,
              paymentExpiresAt: null,
              plannedCheckInAt: checkInAt,
              plannedCheckOutAt: checkOutAt,
              baseNightlyRateSnapshot: baseNightlyRate,
              nightlyRateSnapshot: avgNightlyRate,
              guestCount: roomGuestCount,
              notes: dto.notes ?? null,
              assignedAt,
              chargeLines: {
                create: itemQuote.nightlyBreakdown.map((night) => ({
                  hotelId: reEvaluated.config.hotelId,
                  lineType: ReservationChargeLineType.ROOM_NIGHT,
                  serviceDate: new Date(`${night.date}T00:00:00.000Z`),
                  nameSnapshot: `Tiền phòng đêm ${night.date} (${itemQuote.roomType.name})`,
                  codeSnapshot: itemQuote.roomType.normalizedKey,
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
              roomType: { select: { id: true, name: true } },
              chargeLines: true,
            },
          });
          createdReservations.push(created);
        }
      }

      return { isIdempotentReplay: false, reservations: createdReservations };
    });

    if (!txResult.isIdempotentReplay) {
      this.triggerChannexAvailabilitySync(
        evaluated.config.hotelId,
        dto.checkInDate,
        addDaysYmd(dto.checkOutDate, -1),
      );

      try {
        const primaryReservation = txResult.reservations[0];
        const roomNumbers = txResult.reservations
          .map((r) => r.room?.roomNumber)
          .filter((n): n is string => Boolean(n));
        const roomTypeSummary = evaluated.itemQuotes
          .map((q) => (q.roomsCount > 1 ? `${q.roomsCount} × ${q.roomType.name}` : q.roomType.name))
          .join(", ");
        const totalAmount = txResult.reservations.reduce(
          (sum, r) =>
            sum + r.chargeLines.reduce((lineSum, cl) => lineSum + Number(cl.totalSnapshot), 0),
          0,
        );

        RequestRealtimeEmitter.emitChannelBookingCreated({
          hotelId: evaluated.config.hotelId,
          bookingId: primaryReservation?.id ?? bookingCodeBase,
          reservationId: primaryReservation?.id,
          otaName: "VietSage Booking",
          reservationCode: groupCode ?? primaryReservation?.reservationCode ?? bookingCodeBase,
          guestName: dto.guestName,
          roomNumber: roomNumbers.length > 0 ? roomNumbers.join(", ") : null,
          roomType: roomTypeSummary || evaluated.roomType.name,
          checkInDate: dto.checkInDate,
          checkOutDate: dto.checkOutDate,
          amount: totalAmount,
          currency: "VND",
        });
      } catch (emitErr) {
        this.logger.warn(
          `[DirectBooking] Failed to emit realtime booking created event: ${String(emitErr)}`,
        );
      }
    }

    const template = await ensureHotelConfirmationTemplate(
      this.prisma,
      evaluated.config.hotelId,
      evaluated.config.hotel.name,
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

    const normalizedCode = bookingCode.trim();
    const rows = await this.prisma.reservation.findMany({
      where: {
        bookingChannel: "VIETSAGE_BOOKING",
        OR: [
          { reservationCode: { equals: normalizedCode, mode: "insensitive" } },
          { groupCode: { equals: normalizedCode, mode: "insensitive" } },
        ],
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

    // If the user looked up by an individual room subcode (-R1) of a multi-room booking, fetch all siblings
    if (
      primary.groupCode &&
      rows.length === 1 &&
      primary.groupCode.toUpperCase() !== normalizedCode.toUpperCase()
    ) {
      const groupRows = await this.prisma.reservation.findMany({
        where: {
          hotelId: primary.hotelId,
          bookingChannel: "VIETSAGE_BOOKING",
          groupCode: primary.groupCode,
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
      if (groupRows.length > 0) {
        return groupRows;
      }
    }

    return rows;
  }

  private getBookingOrderRank(
    booking: {
      status: ReservationStatus;
      checkInDate: string;
      checkOutDate: string;
      createdAt: string;
    },
    today: string,
  ) {
    const isActive = ACTIVE_BOOKING_STATUSES.has(booking.status);
    const isCurrentOrUpcoming = booking.checkOutDate >= today;

    let tier = 3;
    if (isActive && isCurrentOrUpcoming) tier = 0;
    else if (isActive) tier = 1;
    else if (isCurrentOrUpcoming) tier = 2;

    const distanceDays = Math.abs(diffCalendarDays(today, booking.checkInDate, VIETNAM_TIME_ZONE));
    const isFutureOrToday = booking.checkInDate >= today ? 0 : 1;
    return { tier, distanceDays, isFutureOrToday };
  }

  private async buildLookupBookingItem(rows: Array<any>, today: string) {
    const primary = rows[0];
    const tpl =
      primary.hotel?.confirmationTemplate ??
      (await ensureHotelConfirmationTemplate(this.prisma, primary.hotelId, primary.hotel.name));

    const view = await this.buildPublicBookingResponse(
      rows,
      primary.hotel?.directBookingConfig ?? {
        hotelId: primary.hotelId,
        slug: "",
      },
      primary.hotel,
      primary.roomType ?? { id: primary.roomTypeId ?? "", name: primary.roomTypeSnapshot ?? "" },
      tpl,
      null,
    );

    const canSelfCancel =
      rows.every(
        (r) =>
          (r.status === ReservationStatus.CONFIRMED ||
            r.status === ReservationStatus.ARRIVAL_READY) &&
          !r.stay,
      ) &&
      view.paymentMode === "PAY_AT_HOTEL" &&
      view.checkInDate >= today;

    return {
      ...view,
      canSelfCancel,
    };
  }

  async lookup(dto: PublicLookupBodyDto, headerLookupToken?: string) {
    const token = headerLookupToken?.trim() || dto.lookupToken?.trim();
    const bookingCode = dto.bookingCode?.trim() || undefined;
    const today = todayYmd(VIETNAM_TIME_ZONE);

    if (bookingCode) {
      try {
        const rows = await this.findVerifiedReservations(bookingCode, dto.contact, token);
        const item = await this.buildLookupBookingItem(rows, today);
        return {
          items: [
            {
              ...item,
              isNearestUpcoming:
                ACTIVE_BOOKING_STATUSES.has(item.status) && item.checkOutDate >= today,
            },
          ],
        };
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
        const hold = await this.findHoldForPublicLookup(bookingCode, dto.contact, token);
        if (!hold) throw error;
        const item = this.buildHoldResponse(hold, token || null);
        return {
          items: [
            {
              ...item,
              isNearestUpcoming: item.status === "PAYMENT_PENDING" && item.checkOutDate >= today,
            },
          ],
        };
      }
    }

    const contact = dto.contact?.trim() ?? "";
    if (!contact) {
      throw new NotFoundException("BOOKING_NOT_FOUND");
    }

    const isEmailSearch = contact.includes("@");
    const normalizedPhone = isEmailSearch ? "" : normalizePhoneDigits(contact);
    if (!isEmailSearch && normalizedPhone.length < 8) {
      throw new BadRequestException("INVALID_LOOKUP_PHONE");
    }

    const candidateRows = await this.prisma.reservation.findMany({
      where: {
        bookingChannel: "VIETSAGE_BOOKING",
        ...(isEmailSearch
          ? { guestEmail: { equals: contact, mode: "insensitive" } }
          : {
              OR: [
                { guestPhone: normalizedPhone },
                { guestPhone: contact },
                ...(normalizedPhone.length >= 2
                  ? [{ guestPhone: { endsWith: normalizedPhone.slice(-2) } }]
                  : []),
              ],
            }),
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
      orderBy: [{ plannedCheckInAt: "asc" }, { createdAt: "desc" }],
    });

    const verifiedRows = candidateRows.filter((row) =>
      this.verifyContactMatch(contact, row.guestPhone, row.guestEmail),
    );
    const holdCandidates =
      typeof (this.prisma as any).directBookingHold?.findMany === "function"
        ? await this.prisma.directBookingHold.findMany({
            where: {
              status: { in: ["PENDING", "EXPIRED"] },
              ...(isEmailSearch
                ? { guestEmail: { equals: contact, mode: "insensitive" } }
                : { guestPhone: normalizedPhone }),
            },
            include: {
              rooms: true,
              hotel: { include: { directBookingConfig: true, confirmationTemplate: true } },
            },
            orderBy: [{ checkInAt: "asc" }, { createdAt: "desc" }],
          })
        : [];
    const holdItems = holdCandidates
      .filter((hold: any) => this.verifyContactMatch(contact, hold.guestPhone, hold.guestEmail))
      .map((hold: any) => this.buildHoldResponse(hold, null));
    if (verifiedRows.length === 0 && holdItems.length === 0) {
      throw new NotFoundException("BOOKING_NOT_FOUND");
    }

    // Group ONLY by true multi-room booking key (hotelId + groupCode) or individual reservation id.
    // Never deduplicate distinct bookings made with the same phone number.
    const groupedOrders = new Map<string, Array<any>>();
    for (const row of verifiedRows) {
      const orderKey = row.groupCode ? `${row.hotelId}::${row.groupCode}` : row.id;
      const list = groupedOrders.get(orderKey);
      if (list) {
        list.push(row);
      } else {
        groupedOrders.set(orderKey, [row]);
      }
    }

    const items: any[] = await Promise.all(
      Array.from(groupedOrders.values()).map((orderRows) => {
        orderRows.sort((a, b) => a.reservationCode.localeCompare(b.reservationCode));
        return this.buildLookupBookingItem(orderRows, today);
      }),
    );

    items.push(...holdItems);
    items.sort((a, b) => {
      const rankA = this.getBookingOrderRank(a, today);
      const rankB = this.getBookingOrderRank(b, today);
      if (rankA.tier !== rankB.tier) return rankA.tier - rankB.tier;
      if (rankA.distanceDays !== rankB.distanceDays) return rankA.distanceDays - rankB.distanceDays;
      if (rankA.isFutureOrToday !== rankB.isFutureOrToday) {
        return rankA.isFutureOrToday - rankB.isFutureOrToday;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return {
      items: items.map((item, idx) => ({
        ...item,
        isNearestUpcoming:
          idx === 0 && ACTIVE_BOOKING_STATUSES.has(item.status) && item.checkOutDate >= today,
      })),
    };
  }

  async cancelByCode(code: string, dto: PublicCancelBodyDto, headerLookupToken?: string) {
    const token = headerLookupToken?.trim() || dto.lookupToken?.trim();
    const hold = await this.findHoldForPublicLookup(code, dto.contact, token);
    if (hold) {
      if (hold.status === "PAID") {
        throw new ConflictException("PAID_BOOKING_CANNOT_SELF_CANCEL");
      }
      if (hold.status === "PENDING") {
        const changed = await this.prisma.directBookingHold.updateMany({
          where: { code: hold.code, status: "PENDING", expiresAt: { gt: new Date() } },
          data: { status: "CANCELLED" },
        });
        if (changed.count !== 1) throw new ConflictException("RESERVATION_ALREADY_CANCELLED");
        this.triggerChannexAvailabilitySync(
          hold.hotelId,
          toYmd(hold.checkInAt, VIETNAM_TIME_ZONE),
          addDaysYmd(toYmd(hold.checkOutAt, VIETNAM_TIME_ZONE), -1),
        );
        return {
          bookingCode: hold.code,
          status: "CANCELLED" as const,
          cancelledReservationsCount: 0,
          message: "Đã hủy giữ phòng và hoàn tất yêu cầu hủy.",
        };
      }
      throw new ConflictException("RESERVATION_ALREADY_CANCELLED");
    }
    const rows = await this.findVerifiedReservations(code, dto.contact, token);
    const primaryCode = rows[0]?.groupCode ?? rows[0]?.reservationCode;
    if (primaryCode && typeof (this.prisma as any).directBookingHold?.findUnique === "function") {
      const paidHold = await this.prisma.directBookingHold.findUnique({
        where: { code: primaryCode },
        select: { status: true },
      });
      if (paidHold?.status === "PAID") {
        throw new ConflictException("PAID_BOOKING_CANNOT_SELF_CANCEL");
      }
    }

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

    try {
      RequestRealtimeEmitter.emitChannelBookingCancelled({
        hotelId: primary.hotelId,
        bookingId: primary.id,
        reservationId: primary.id,
        otaName: "VietSage Booking",
        reservationCode: primary.groupCode ?? primary.reservationCode ?? code,
      });
    } catch (emitErr) {
      this.logger.warn(
        `[DirectBooking] Failed to emit realtime booking cancelled event: ${String(emitErr)}`,
      );
    }

    return {
      bookingCode: code,
      status: "CANCELLED" as const,
      cancelledReservationsCount: cancellableIds.length,
      message: "Đã hủy đặt phòng thành công.",
    };
  }
}
