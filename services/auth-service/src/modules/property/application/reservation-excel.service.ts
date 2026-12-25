import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { BookingSourceCategory, Prisma } from "@prisma/client";
import { diffCalendarDays } from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import { CodesService, formatReservationCodeWithOtaPrefix } from "../../codes/codes-public";
import { decodeExcelBase64, normalizeHeaderKey } from "../domain/report-excel-utils";
import {
  buildReservationExcelTemplate,
  readReservationExcel,
  type ReservationExcelRow,
} from "../domain/reservation-excel";
import {
  CHANNEX_RESERVATION_EXCEL_CHANNELS,
  RESERVATION_EXCEL_SOURCE_LABELS,
  resolveReservationExcelSource,
  type ReservationExcelPartner,
  type ReservationExcelSource,
} from "../domain/reservation-excel-sources";
import {
  RESERVATION_EXCEL_MAX_BYTES,
  reservationExcelResultSchema,
  type ReservationExcelCommit,
  type ReservationExcelFile,
  type ReservationExcelPreview,
  type ReservationExcelResult,
} from "../domain/schemas/reservation-excel.schema";
import type { HotelDetailRow } from "../infrastructure/repositories/hotel-repository.types";
import { ReservationsRepository } from "../infrastructure/repositories/reservations.repository";
import {
  ACTIVE_RESERVATION_STATUSES,
  ACTIVE_STAY_STATUSES,
  NON_SELLABLE_ROOM_STATUSES,
  runSerializableTransaction,
} from "../infrastructure/repositories/room-checkin-guard.helper";
import { HotelAccessService } from "./hotel-access.service";
import { ReservationsService } from "./reservations.service";

const AUDIT_ACTION = "RESERVATIONS_EXCEL_IMPORTED";
const roomSelect = {
  id: true,
  roomNumber: true,
  roomTypeId: true,
  status: true,
  updatedAt: true,
  price: true,
  roomType: { select: { id: true, name: true, maxOccupancy: true, basePrice: true } },
} satisfies Prisma.RoomSelect;
const roomTypeSelect = {
  id: true,
  name: true,
  normalizedKey: true,
  maxOccupancy: true,
  basePrice: true,
  updatedAt: true,
} satisfies Prisma.RoomTypeSelect;
const reservationSelect = {
  id: true,
  reservationCode: true,
  externalBookingCode: true,
  status: true,
  updatedAt: true,
  room: { select: roomSelect },
  roomTypeId: true,
  roomType: { select: { id: true, name: true, maxOccupancy: true, basePrice: true } },
  guestDisplayName: true,
  guestPhone: true,
  guestCount: true,
  notes: true,
  nightlyRateSnapshot: true,
  plannedCheckInAt: true,
  plannedCheckOutAt: true,
  bookingChannel: true,
  groupCode: true,
  sourceCategory: true,
  sourcePartner: { select: { id: true, name: true } },
} satisfies Prisma.ReservationSelect;

type Room = Prisma.RoomGetPayload<{ select: typeof roomSelect }>;
type RoomTypeRow = Prisma.RoomTypeGetPayload<{ select: typeof roomTypeSelect }>;
type Reservation = Prisma.ReservationGetPayload<{ select: typeof reservationSelect }>;
type PreviewRow = ReservationExcelPreview["rows"][number];
type PreparedRow = {
  input: ReservationExcelRow;
  existing?: Reservation;
  room: Room | null;
  roomType: RoomTypeRow | null;
  checkIn: Date;
  checkOut: Date;
  source?: ReservationExcelSource;
  preview: PreviewRow;
};

function currentSourceLabel(existing?: Reservation) {
  if (!existing) return undefined;
  if (existing.bookingChannel === "VIETSAGE_BOOKING") return "VietSage Booking";
  if (existing.groupCode?.startsWith("CHANNEX:")) {
    const code = existing.reservationCode.toLowerCase();
    return (
      CHANNEX_RESERVATION_EXCEL_CHANNELS.find((name) =>
        code.startsWith(`${name.toLowerCase()}-`),
      ) ?? RESERVATION_EXCEL_SOURCE_LABELS.OTA
    );
  }
  return (
    existing.sourcePartner?.name ??
    existing.bookingChannel ??
    (existing.sourceCategory ? RESERVATION_EXCEL_SOURCE_LABELS[existing.sourceCategory] : undefined)
  );
}

function decodeFile(input: ReservationExcelFile) {
  const buffer = decodeExcelBase64(input.fileBase64);
  if (buffer.length > RESERVATION_EXCEL_MAX_BYTES) {
    throw new BadRequestException("File Excel vượt quá giới hạn 1 MB.");
  }
  return buffer;
}

function receiptIdFor(hotelId: string, buffer: Buffer) {
  const digest = createHash("sha256").update(hotelId).update("\0").update(buffer).digest("hex");
  return `reservation-excel-${digest}`;
}

function duplicateCodes(rows: ReservationExcelRow[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { reservationCode } of rows) {
    if (!reservationCode) continue;
    if (seen.has(reservationCode)) duplicates.add(reservationCode);
    seen.add(reservationCode);
  }
  return duplicates;
}

function resolveRoomSelection(
  rawValue: string | undefined,
  rooms: Room[],
  roomTypes: RoomTypeRow[],
): { room: Room | null; roomType: RoomTypeRow | null } {
  const trimmed = rawValue?.trim();
  if (!trimmed) return { room: null, roomType: null };

  const lower = trimmed.toLowerCase();
  const exactRoom = rooms.find((item) => item.roomNumber.trim().toLowerCase() === lower);
  if (exactRoom) return { room: exactRoom, roomType: null };

  // Dropdown format: "<roomNumber> - <roomTypeName>"
  const dashIndex = trimmed.indexOf(" - ");
  if (dashIndex > 0) {
    const prefix = trimmed.slice(0, dashIndex).trim().toLowerCase();
    const byPrefix = rooms.find((item) => item.roomNumber.trim().toLowerCase() === prefix);
    if (byPrefix) return { room: byPrefix, roomType: null };
  }

  const normalized = normalizeHeaderKey(trimmed);
  const exactRoomType = roomTypes.find(
    (item) => normalizeHeaderKey(item.name) === normalized || item.normalizedKey === normalized,
  );
  if (exactRoomType) return { room: null, roomType: exactRoomType };

  // Handle sales export bracket labels such as:
  // "TuTi Blue Studio [TuTi Blue Studio]" or "[TuTi Grey Studio] - [TuTi Grey Studio]"
  const candidates = new Set<string>();
  const withoutBrackets = trimmed.replace(/\[[^\]]*\]/g, " ").replace(/[-–—]+/g, " ").trim();
  if (withoutBrackets) candidates.add(normalizeHeaderKey(withoutBrackets));
  const firstBracket = /\[([^\]]+)\]/.exec(trimmed)?.[1]?.trim();
  if (firstBracket) candidates.add(normalizeHeaderKey(firstBracket));

  for (const key of candidates) {
    if (!key) continue;
    const roomMatch = rooms.find((item) => normalizeHeaderKey(item.roomNumber) === key);
    if (roomMatch) return { room: roomMatch, roomType: null };
    const typeMatch = roomTypes.find(
      (item) => normalizeHeaderKey(item.name) === key || item.normalizedKey === key,
    );
    if (typeMatch) return { room: null, roomType: typeMatch };
  }

  return { room: null, roomType: null };
}

function detailsFor(
  input: ReservationExcelRow,
  existing: Reservation | undefined,
  room: Room | null,
  roomType: RoomTypeRow | null,
) {
  const formatRate = (rate: number | Prisma.Decimal | null | undefined) =>
    rate == null ? undefined : `${new Intl.NumberFormat("vi-VN").format(Number(rate))} ₫`;
  const defaultRate = room?.price ?? room?.roomType?.basePrice ?? roomType?.basePrice;
  const fields: Array<[string, string | null | undefined, string | null | undefined]> = [
    ["Mã đặt phòng OTA", input.externalBookingCode, existing?.externalBookingCode],
    ["Tên khách", input.guestName, existing?.guestDisplayName],
    ...(room
      ? ([["Số phòng", room.roomNumber, existing?.room?.roomNumber]] as Array<
          [string, string | null | undefined, string | null | undefined]
        >)
      : roomType
        ? ([
            [
              "Hạng phòng",
              roomType.name,
              existing?.roomType?.name ?? existing?.room?.roomType?.name,
            ],
          ] as Array<[string, string | null | undefined, string | null | undefined]>)
        : []),
    ["Điện thoại", input.phone, existing?.guestPhone],
    ["Số khách", input.guestCount?.toString(), existing?.guestCount?.toString()],
    [
      "Giá đêm",
      formatRate(input.nightlyRate ?? (existing ? null : defaultRate)),
      formatRate(existing?.nightlyRateSnapshot),
    ],
    ["Ghi chú", input.notes, existing?.notes],
  ];
  return fields.flatMap(([label, value, previous]) =>
    label && value !== undefined && value !== null && value !== previous
      ? [{ label, value: previous ? `${previous} → ${value}` : value }]
      : [],
  );
}

function prepareRow(
  input: ReservationExcelRow,
  matches: Reservation[],
  matchedByExternalCode: boolean,
  rooms: Room[],
  roomTypes: RoomTypeRow[],
  partners: ReservationExcelPartner[],
  duplicated: Set<string>,
  timeZone: string,
  now: Date,
): PreparedRow | PreviewRow | null {
  const activeMatches = matchedByExternalCode
    ? matches.filter((item) => ACTIVE_RESERVATION_STATUSES.includes(item.status))
    : matches;
  const effectiveMatches =
    matchedByExternalCode && activeMatches.length > 0 ? activeMatches : matches;
  const existing = effectiveMatches[0];
  const isUpdate = Boolean(input.reservationCode || (matchedByExternalCode && existing));

  const preview: PreviewRow = {
    row: input.row,
    action: isUpdate ? "update" : "create",
    reservationCode: input.reservationCode ?? existing?.reservationCode,
    guestName: input.guestName,
    roomNumber: input.roomNumber,
    changes: [],
  };
  const fail = (error: string) => ({ ...preview, error });
  if (input.error) return fail(input.error);
  if (input.reservationCode && duplicated.has(input.reservationCode)) {
    return fail("Mã đặt phòng xuất hiện nhiều lần trong file.");
  }
  if (effectiveMatches.length > 1) {
    return fail(
      matchedByExternalCode
        ? "Mã đặt phòng OTA khớp nhiều đơn. Hãy kiểm tra trong VietSage."
        : "Mã đặt phòng khớp nhiều đơn. Hãy kiểm tra mã trong VietSage.",
    );
  }
  if (input.reservationCode && !existing) {
    return fail("Không tìm thấy mã đặt phòng tại khách sạn này.");
  }
  if (existing && !ACTIVE_RESERVATION_STATUSES.includes(existing.status)) {
    return fail("Chỉ cập nhật đơn đã xác nhận hoặc chờ đón khách.");
  }
  const previousSource = currentSourceLabel(existing);
  const isSyncedBooking =
    existing?.bookingChannel === "VIETSAGE_BOOKING" || existing?.groupCode?.startsWith("CHANNEX:");
  const resolvedSource = input.source
    ? resolveReservationExcelSource(input.source, partners)
    : existing
      ? undefined
      : {
          category: BookingSourceCategory.DIRECT,
          partner: null,
          channel: RESERVATION_EXCEL_SOURCE_LABELS.DIRECT,
        };
  if (input.source && !resolvedSource) {
    return fail("Kênh đặt phòng không hợp lệ. Chọn một kênh trong danh sách của file mẫu.");
  }
  const resolvedSourceLabel = resolvedSource
    ? (resolvedSource.partner?.name ??
      resolvedSource.channel ??
      RESERVATION_EXCEL_SOURCE_LABELS[resolvedSource.category])
    : previousSource;
  if (input.source && isSyncedBooking) {
    const unchangedSyncedSource =
      matchedByExternalCode &&
      previousSource &&
      resolvedSourceLabel &&
      normalizeHeaderKey(previousSource) === normalizeHeaderKey(resolvedSourceLabel);
    if (!unchangedSyncedSource) {
      return fail("Đặt phòng đồng bộ giữ kênh gốc. Để trống cột Kênh đặt phòng khi cập nhật.");
    }
  }
  const source = isSyncedBooking ? undefined : resolvedSource;
  const sourceLabel = source
    ? (source.partner?.name ?? source.channel ?? RESERVATION_EXCEL_SOURCE_LABELS[source.category])
    : previousSource;

  if (!existing && (!input.roomNumber || !input.guestName || input.guestName.length < 2)) {
    return fail("Dòng tạo mới cần phòng (hoặc hạng phòng) và tên khách từ 2 ký tự.");
  }
  const resolved = input.roomNumber
    ? resolveRoomSelection(input.roomNumber, rooms, roomTypes)
    : { room: existing?.room ?? null, roomType: null };
  if (input.roomNumber && !resolved.room && !resolved.roomType) {
    return fail("Không tìm thấy phòng hoặc hạng phòng tại khách sạn này.");
  }
  const room = resolved.room;
  const roomType = resolved.roomType;
  if (room && NON_SELLABLE_ROOM_STATUSES.includes(room.status)) {
    return fail("Phòng đang khóa hoặc bảo trì.");
  }
  const count = input.guestCount ?? existing?.guestCount;
  const capacity =
    room?.roomType?.maxOccupancy ??
    roomType?.maxOccupancy ??
    existing?.room?.roomType?.maxOccupancy ??
    existing?.roomType?.maxOccupancy;
  if (capacity != null && count != null && count > capacity) {
    return fail(`Số khách vượt sức chứa của phòng (${capacity}).`);
  }
  const checkIn = input.checkIn ?? existing?.plannedCheckInAt;
  const checkOut = input.checkOut ?? existing?.plannedCheckOutAt;
  if (!checkIn || !checkOut || checkOut <= checkIn) {
    return fail("Cần ngày nhận và ngày trả phòng. Giờ trả phòng phải sau giờ nhận.");
  }
  if (!existing && checkIn <= now) return fail("Giờ nhận của đặt phòng mới phải ở tương lai.");
  if (
    (!existing || input.checkIn || input.checkOut) &&
    diffCalendarDays(checkIn, checkOut, timeZone) > 366
  ) {
    return fail("Thời gian lưu trú tối đa 366 đêm mỗi đơn.");
  }
  const changes = detailsFor(input, existing, room, roomType);
  if (
    source &&
    sourceLabel &&
    (source.category !== existing?.sourceCategory ||
      source.channel !== (existing?.bookingChannel ?? null) ||
      (source.partner?.id ?? null) !== (existing?.sourcePartner?.id ?? null))
  ) {
    changes.push({
      label: "Kênh đặt phòng",
      value:
        previousSource && previousSource !== sourceLabel
          ? `${previousSource} → ${sourceLabel}`
          : sourceLabel,
    });
  }
  const datesChanged =
    existing &&
    (checkIn.getTime() !== existing.plannedCheckInAt.getTime() ||
      checkOut.getTime() !== existing.plannedCheckOutAt.getTime());
  if (existing && !changes.length && !datesChanged) {
    // When matched by OTA booking code with no changes, clear/skip the duplicate row automatically.
    if (matchedByExternalCode) return null;
    return fail("Dòng này chưa có thông tin thay đổi.");
  }
  if (datesChanged) {
    const dateFormat = new Intl.DateTimeFormat("vi-VN", {
      timeZone,
      dateStyle: "short",
      timeStyle: "short",
    });
    changes.push({
      label: "Lịch lưu trú hiện tại",
      value: `${dateFormat.format(existing.plannedCheckInAt)} – ${dateFormat.format(existing.plannedCheckOutAt)}`,
    });
  }
  return {
    input,
    existing,
    room,
    roomType,
    checkIn,
    checkOut,
    source,
    preview: {
      ...preview,
      reservationCode: existing?.reservationCode ?? input.reservationCode,
      guestName: input.guestName ?? existing?.guestDisplayName,
      roomNumber:
        room?.roomNumber ??
        roomType?.name ??
        existing?.room?.roomNumber ??
        existing?.roomType?.name,
      checkIn: checkIn.toISOString(),
      checkOut: checkOut.toISOString(),
      bookingSourceLabel: sourceLabel,
      changes,
    },
  };
}

function rowMutationError(error: unknown, row: number) {
  if (
    !(
      error instanceof BadRequestException ||
      error instanceof ConflictException ||
      error instanceof NotFoundException
    )
  ) {
    throw error;
  }
  const messages: Record<string, string> = {
    ROOM_RESERVATION_OVERLAP: "Phòng đã có đặt phòng hoặc lượt lưu trú trùng giờ.",
    ROOM_NOT_AVAILABLE: "Phòng đang khóa, bảo trì hoặc không còn khả dụng.",
    ROOM_CAPACITY_OVERFLOW: "Số khách vượt sức chứa của phòng.",
    ROOM_OVERDUE_STAY_CONFLICT: "Phòng đang có khách quá giờ trả.",
    ROOM_TYPE_MISMATCH: "Hạng phòng đã thay đổi.",
  };
  const message = `Dòng ${row}: ${messages[error.message] ?? error.message}`;
  return error instanceof ConflictException
    ? new ConflictException(message)
    : new BadRequestException(message);
}

@Injectable()
export class ReservationExcelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly codes: CodesService,
    private readonly repository: ReservationsRepository,
    private readonly reservations: ReservationsService,
  ) {}

  async template(userId: string, roleId: string, hotelId: string) {
    const hotel = await this.authorize(userId, roleId, hotelId);
    const [partners, rooms, roomTypes] = await Promise.all([
      this.listActivePartners(this.prisma, hotel.id),
      this.listHotelRooms(this.prisma, hotel.id),
      this.listHotelRoomTypes(this.prisma, hotel.id),
    ]);
    return buildReservationExcelTemplate({
      partners,
      rooms: rooms.map((room) => ({
        roomNumber: room.roomNumber,
        roomTypeName: room.roomType?.name ?? null,
      })),
      roomTypes: roomTypes.map((rt) => ({ name: rt.name })),
    });
  }

  async preview(
    userId: string,
    roleId: string,
    hotelId: string,
    input: ReservationExcelFile,
  ): Promise<ReservationExcelPreview> {
    const hotel = await this.authorize(userId, roleId, hotelId);
    const buffer = decodeFile(input);
    const receiptId = receiptIdFor(hotel.id, buffer);
    const saved = await this.findReceipt(this.prisma, hotel, receiptId);
    if (saved) {
      return {
        previewVersion: null,
        created: saved.created,
        updated: saved.updated,
        alreadyImported: saved,
        rows: [],
      };
    }
    const rows = await readReservationExcel(buffer, hotel.timezone);
    const plan = await this.plan(this.prisma, hotel, rows, receiptId);
    return { ...plan.preview, alreadyImported: null };
  }

  async commit(
    userId: string,
    roleId: string,
    hotelId: string,
    input: ReservationExcelCommit,
  ): Promise<ReservationExcelResult> {
    const hotel = await this.authorize(userId, roleId, hotelId);
    const buffer = decodeFile(input);
    const receiptId = receiptIdFor(hotel.id, buffer);
    const saved = await this.findReceipt(this.prisma, hotel, receiptId);
    if (saved) return saved;
    const rows = await readReservationExcel(buffer, hotel.timezone);

    const applied = await runSerializableTransaction(
      this.prisma,
      async (tx) => {
        const repeated = await this.findReceipt(tx, hotel, receiptId);
        if (repeated) return { result: repeated, rooms: [] };
        const { ready, preview } = await this.plan(tx, hotel, rows, receiptId);
        if (!preview.previewVersion || preview.previewVersion !== input.previewVersion) {
          const row = preview.rows.find((item) => item.error);
          throw new ConflictException(
            row
              ? `Dòng ${row.row}: ${row.error} Hãy xem trước lại.`
              : "Dữ liệu đã thay đổi. Hãy xem trước lại trước khi ghi đặt phòng.",
          );
        }
        const result: ReservationExcelResult = {
          created: preview.created,
          updated: preview.updated,
          rows: [],
        };
        const codes = await this.codes.generateEntityCodes("RESERVATION", result.created, tx);
        const rooms = new Set<string>();
        for (const { input: row, existing, room, roomType, checkIn, checkOut, source } of ready) {
          const fields = {
            hotelId,
            ...(row.externalBookingCode ? { externalBookingCode: row.externalBookingCode } : {}),
            guestPhone: row.phone,
            guestCount: row.guestCount,
            notes: row.notes,
            plannedCheckInAt: checkIn,
            plannedCheckOutAt: checkOut,
            nightlyRateSnapshot: row.nightlyRate,
            ...(source
              ? {
                  sourceCategory: source.category,
                  sourcePartnerId: source.partner?.id ?? null,
                  bookingChannel: source.channel,
                }
              : {}),
          };
          try {
            if (existing) {
              const existingRoomTypeId = existing.roomTypeId ?? existing.room?.roomTypeId ?? null;
              await this.repository.updateReservation(
                {
                  ...fields,
                  tenantId: hotel.tenantId,
                  reservationId: existing.id,
                  expectedUpdatedAt: existing.updatedAt.toISOString(),
                  guestDisplayName: row.guestName,
                  ...(row.roomNumber && room
                    ? { roomId: room.id, roomTypeId: room.roomTypeId }
                    : row.roomNumber && roomType && roomType.id !== existingRoomTypeId
                      ? { roomTypeId: roomType.id }
                      : {}),
                  actorUserId: userId,
                },
                tx,
              );
              result.rows.push({
                row: row.row,
                action: "update",
                reservationCode: existing.reservationCode,
              });
            } else {
              const reservationCode = formatReservationCodeWithOtaPrefix(codes.shift()!, {
                isOta: source?.category === BookingSourceCategory.OTA,
                channelName: source?.channel ?? source?.partner?.name,
              });
              const reservation = await this.repository.createReservation(
                {
                  ...fields,
                  reservationCode,
                  roomId: room?.id ?? null,
                  roomTypeId: room ? room.roomTypeId : (roomType?.id ?? null),
                  guestDisplayName: row.guestName!,
                  createdByUserId: userId,
                },
                tx,
              );
              result.rows.push({
                row: row.row,
                action: "create",
                reservationCode: reservation.reservationCode,
              });
            }
          } catch (error) {
            throw rowMutationError(error, row.row);
          }
          if (existing?.room) rooms.add(existing.room.id);
          if (room) rooms.add(room.id);
        }
        result.rows.sort((left, right) => left.row - right.row);
        await tx.auditLog.create({
          data: {
            id: receiptId,
            actorId: userId,
            tenantId: hotel.tenantId,
            action: AUDIT_ACTION,
            entityType: "Hotel",
            entityId: hotel.id,
            metadata: result,
          },
        });
        return { result, rooms: [...rooms] };
      },
      "Dữ liệu đặt phòng đang được cập nhật. Hãy xem trước và thử lại.",
      15_000,
    ).catch(async (error: unknown) => {
      // A concurrent confirmation can win the unique audit receipt or a room lock.
      const repeated = await this.findReceipt(this.prisma, hotel, receiptId);
      if (!repeated) throw error;
      return { result: repeated, rooms: [] };
    });
    await this.reservations.notifyImportedRoomChanges(hotel.id, applied.rooms);
    return applied.result;
  }

  private async authorize(userId: string, roleId: string, hotelId: string) {
    const { actor, hotel } = await this.access.assertHotelAccessWithActor(userId, roleId, hotelId);
    if (!actor.isSuperAdmin)
      throw new ForbiddenException("Chỉ SUPER_ADMIN được nhập đặt phòng Excel.");
    return hotel;
  }

  private async findReceipt(db: Prisma.TransactionClient, hotel: HotelDetailRow, id: string) {
    const row = await db.auditLog.findUnique({
      where: { id, tenantId: hotel.tenantId, entityId: hotel.id, action: AUDIT_ACTION },
      select: { metadata: true },
    });
    return row ? reservationExcelResultSchema.parse(row.metadata) : null;
  }

  private listActivePartners(db: Prisma.TransactionClient, hotelId: string) {
    return db.bookingSourcePartner.findMany({
      where: { hotelId, isActive: true },
      select: { id: true, name: true, code: true, category: true },
      orderBy: { name: "asc" },
    });
  }

  private listHotelRooms(db: Prisma.TransactionClient, hotelId: string) {
    return db.room.findMany({
      where: { hotelId },
      select: roomSelect,
      orderBy: { roomNumber: "asc" },
    });
  }

  private listHotelRoomTypes(db: Prisma.TransactionClient, hotelId: string) {
    return db.roomType.findMany({
      where: { hotelId },
      select: roomTypeSelect,
      orderBy: { name: "asc" },
    });
  }

  private async plan(
    db: Prisma.TransactionClient,
    hotel: HotelDetailRow,
    inputs: ReservationExcelRow[],
    receiptId: string,
  ) {
    const codes = [
      ...new Set(
        inputs.flatMap(({ reservationCode }) => (reservationCode ? [reservationCode] : [])),
      ),
    ];
    const externalCodes = [
      ...new Set(
        inputs.flatMap(({ reservationCode, externalBookingCode }) =>
          !reservationCode && externalBookingCode ? [externalBookingCode] : [],
        ),
      ),
    ];
    const hasRoomInputs = inputs.some(({ roomNumber }) => Boolean(roomNumber));
    const [existingByCode, existingByExternal, rooms, roomTypes, partners] = await Promise.all([
      codes.length
        ? db.reservation.findMany({
            where: { hotelId: hotel.id, reservationCode: { in: codes } },
            select: reservationSelect,
          })
        : [],
      externalCodes.length
        ? db.reservation.findMany({
            where: { hotelId: hotel.id, externalBookingCode: { in: externalCodes } },
            select: reservationSelect,
          })
        : [],
      hasRoomInputs ? this.listHotelRooms(db, hotel.id) : [],
      hasRoomInputs ? this.listHotelRoomTypes(db, hotel.id) : [],
      inputs.some((input) => input.source) ? this.listActivePartners(db, hotel.id) : [],
    ]);
    const bookingsByCode = new Map<string, Reservation[]>();
    for (const booking of existingByCode) {
      const matches = bookingsByCode.get(booking.reservationCode) ?? [];
      matches.push(booking);
      bookingsByCode.set(booking.reservationCode, matches);
    }
    const bookingsByExternal = new Map<string, Reservation[]>();
    for (const booking of existingByExternal) {
      if (!booking.externalBookingCode) continue;
      const key = booking.externalBookingCode.trim().toLowerCase();
      const matches = bookingsByExternal.get(key) ?? [];
      matches.push(booking);
      bookingsByExternal.set(key, matches);
    }
    const duplicated = duplicateCodes(inputs);
    const now = new Date();
    const reviewed = inputs
      .map((input) => {
        if (input.reservationCode) {
          return prepareRow(
            input,
            bookingsByCode.get(input.reservationCode) ?? [],
            false,
            rooms,
            roomTypes,
            partners,
            duplicated,
            hotel.timezone,
            now,
          );
        }
        const externalKey = input.externalBookingCode?.trim().toLowerCase();
        const externalMatches = externalKey ? (bookingsByExternal.get(externalKey) ?? []) : [];
        return prepareRow(
          input,
          externalMatches,
          Boolean(externalKey),
          rooms,
          roomTypes,
          partners,
          duplicated,
          hotel.timezone,
          now,
        );
      })
      .filter((item): item is PreparedRow | PreviewRow => item !== null);

    if (!reviewed.length) {
      throw new BadRequestException(
        "Tất cả các dòng trong file đều trùng với đặt phòng đã có và không có thay đổi mới.",
      );
    }

    // Preserve workbook order within each action and release updated bookings' former slots before creating.
    const ready = reviewed
      .filter((row): row is PreparedRow => "preview" in row)
      .sort((left, right) => Number(Boolean(right.existing)) - Number(Boolean(left.existing)));
    await this.checkRoomConflicts(db, hotel.id, ready);
    const rows = reviewed.map((item) => ("preview" in item ? item.preview : item));
    const previewVersion = rows.some((row) => row.error)
      ? null
      : createHash("sha256")
          .update(
            JSON.stringify([
              receiptId,
              hotel.timezone,
              ready.map(({ existing, room, roomType, source }) => [
                existing?.id,
                existing?.updatedAt,
                room?.id,
                room?.updatedAt,
                room?.roomType?.basePrice,
                roomType?.id,
                roomType?.updatedAt,
                roomType?.basePrice,
                source,
              ]),
            ]),
          )
          .digest("hex");
    return {
      ready,
      preview: {
        previewVersion,
        created: rows.filter((row) => !row.error && row.action === "create").length,
        updated: rows.filter((row) => !row.error && row.action === "update").length,
        rows,
      },
    };
  }

  private async checkRoomConflicts(
    db: Prisma.TransactionClient,
    hotelId: string,
    rows: PreparedRow[],
  ) {
    const intervals = rows.flatMap(({ room, checkIn, checkOut }) =>
      room
        ? [
            {
              roomId: room.id,
              plannedCheckInAt: { lt: checkOut },
              plannedCheckOutAt: { gt: checkIn },
            },
          ]
        : [],
    );
    if (!intervals.length) return;
    const [bookings, stays, blocks] = await Promise.all([
      db.reservation.findMany({
        where: { hotelId, status: { in: ACTIVE_RESERVATION_STATUSES }, OR: intervals },
        select: { id: true, roomId: true, plannedCheckInAt: true, plannedCheckOutAt: true },
      }),
      db.guestStay.findMany({
        where: { hotelId, status: { in: ACTIVE_STAY_STATUSES }, OR: intervals },
        select: { roomId: true, plannedCheckInAt: true, plannedCheckOutAt: true },
      }),
      db.roomBlock.findMany({
        where: {
          hotelId,
          releasedAt: null,
          OR: intervals.map((interval) => ({
            roomId: interval.roomId,
            startAt: interval.plannedCheckInAt,
            endAt: interval.plannedCheckOutAt,
          })),
        },
        select: { roomId: true, startAt: true, endAt: true },
      }),
    ]);
    const placed: PreparedRow[] = [];
    const moved = new Set<string>();
    for (const row of rows) {
      const overlap = (roomId: string | null, start: Date, end: Date) =>
        roomId === row.room?.id && start < row.checkOut && row.checkIn < end;
      const other = placed.find((item) =>
        overlap(item.room?.id ?? null, item.checkIn, item.checkOut),
      );
      if (other) {
        row.preview.error = `Phòng trùng lịch với dòng ${other.input.row}.`;
      } else if (
        bookings.some(
          (item) =>
            item.id !== row.existing?.id &&
            !moved.has(item.id) &&
            overlap(item.roomId, item.plannedCheckInAt, item.plannedCheckOutAt),
        )
      ) {
        row.preview.error = "Phòng đã có đơn đặt khác trùng giờ.";
      } else if (
        stays.some((item) => overlap(item.roomId, item.plannedCheckInAt, item.plannedCheckOutAt))
      ) {
        row.preview.error = "Phòng đã có lượt lưu trú trùng giờ.";
      } else if (blocks.some((item) => overlap(item.roomId, item.startAt, item.endAt))) {
        row.preview.error = "Phòng có lịch khóa hoặc bảo trì trùng giờ.";
      } else {
        placed.push(row);
        if (row.existing) moved.add(row.existing.id);
      }
    }
  }
}
