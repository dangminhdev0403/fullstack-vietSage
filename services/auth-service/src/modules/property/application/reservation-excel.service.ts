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
import { CodesService } from "../../codes/codes-public";
import { decodeExcelBase64 } from "../domain/report-excel-utils";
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
  roomType: { select: { maxOccupancy: true, basePrice: true } },
} satisfies Prisma.RoomSelect;
const reservationSelect = {
  id: true,
  reservationCode: true,
  status: true,
  updatedAt: true,
  room: { select: roomSelect },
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
type Reservation = Prisma.ReservationGetPayload<{ select: typeof reservationSelect }>;
type PreviewRow = ReservationExcelPreview["rows"][number];
type PreparedRow = {
  input: ReservationExcelRow;
  existing?: Reservation;
  room: Room | null;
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

function detailsFor(
  input: ReservationExcelRow,
  existing: Reservation | undefined,
  room: Room | null,
) {
  const formatRate = (rate: number | Prisma.Decimal | null | undefined) =>
    rate == null ? undefined : `${new Intl.NumberFormat("vi-VN").format(Number(rate))} ₫`;
  const fields = [
    ["Tên khách", input.guestName, existing?.guestDisplayName],
    ["Số phòng", input.roomNumber, existing?.room?.roomNumber],
    ["Điện thoại", input.phone, existing?.guestPhone],
    ["Số khách", input.guestCount?.toString(), existing?.guestCount?.toString()],
    [
      "Giá đêm",
      formatRate(
        input.nightlyRate ?? (existing ? null : (room?.price ?? room?.roomType?.basePrice)),
      ),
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
  rooms: Map<string, Room>,
  partners: ReservationExcelPartner[],
  duplicated: Set<string>,
  timeZone: string,
  now: Date,
): PreparedRow | PreviewRow {
  const preview: PreviewRow = {
    row: input.row,
    action: input.reservationCode ? "update" : "create",
    reservationCode: input.reservationCode,
    guestName: input.guestName,
    roomNumber: input.roomNumber,
    changes: [],
  };
  const fail = (error: string) => ({ ...preview, error });
  if (input.error) return fail(input.error);
  if (input.reservationCode && duplicated.has(input.reservationCode)) {
    return fail("Mã đặt phòng xuất hiện nhiều lần trong file.");
  }
  if (matches.length > 1)
    return fail("Mã đặt phòng khớp nhiều đơn. Hãy kiểm tra mã trong VietSage.");
  const existing = matches[0];
  if (input.reservationCode && !existing)
    return fail("Không tìm thấy mã đặt phòng tại khách sạn này.");
  if (existing && !ACTIVE_RESERVATION_STATUSES.includes(existing.status)) {
    return fail("Chỉ cập nhật đơn đã xác nhận hoặc chờ đón khách.");
  }
  const previousSource = currentSourceLabel(existing);
  if (
    input.source &&
    (existing?.bookingChannel === "VIETSAGE_BOOKING" || existing?.groupCode?.startsWith("CHANNEX:"))
  ) {
    return fail("Đặt phòng đồng bộ giữ kênh gốc. Để trống cột Kênh đặt phòng khi cập nhật.");
  }
  const source = input.source
    ? resolveReservationExcelSource(input.source, partners)
    : existing
      ? undefined
      : {
          category: BookingSourceCategory.DIRECT,
          partner: null,
          channel: RESERVATION_EXCEL_SOURCE_LABELS.DIRECT,
        };
  if (input.source && !source) {
    return fail("Kênh đặt phòng không hợp lệ. Chọn một kênh trong danh sách của file mẫu.");
  }
  const sourceLabel = source
    ? (source.partner?.name ?? source.channel ?? RESERVATION_EXCEL_SOURCE_LABELS[source.category])
    : previousSource;
  if (!existing && (!input.roomNumber || !input.guestName || input.guestName.length < 2)) {
    return fail("Dòng tạo mới cần số phòng và tên khách từ 2 ký tự.");
  }
  const room = input.roomNumber ? rooms.get(input.roomNumber) : existing?.room;
  if (input.roomNumber && !room) return fail("Không tìm thấy số phòng tại khách sạn này.");
  if (room && NON_SELLABLE_ROOM_STATUSES.includes(room.status)) {
    return fail("Phòng đang khóa hoặc bảo trì.");
  }
  const count = input.guestCount ?? existing?.guestCount;
  const capacity = room?.roomType?.maxOccupancy;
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
  const changes = detailsFor(input, existing, room ?? null);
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
    room: room ?? null,
    checkIn,
    checkOut,
    source,
    preview: {
      ...preview,
      guestName: input.guestName ?? existing?.guestDisplayName,
      roomNumber: room?.roomNumber,
      checkIn: checkIn.toISOString(),
      checkOut: checkOut.toISOString(),
      bookingSourceLabel: sourceLabel,
      changes,
    },
  };
}

function rowMutationError(error: unknown, row: number) {
  if (!(
    error instanceof BadRequestException ||
    error instanceof ConflictException ||
    error instanceof NotFoundException
  )) {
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
    return buildReservationExcelTemplate(await this.listActivePartners(this.prisma, hotel.id));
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
        for (const { input: row, existing, room, checkIn, checkOut, source } of ready) {
          const fields = {
            hotelId,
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
              await this.repository.updateReservation(
                {
                  ...fields,
                  tenantId: hotel.tenantId,
                  reservationId: existing.id,
                  expectedUpdatedAt: existing.updatedAt.toISOString(),
                  guestDisplayName: row.guestName,
                  ...(row.roomNumber && room
                    ? { roomId: room.id, roomTypeId: room.roomTypeId }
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
              const reservation = await this.repository.createReservation(
                {
                  ...fields,
                  reservationCode: codes.shift()!,
                  roomId: room!.id,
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
    const numbers = [
      ...new Set(inputs.flatMap(({ roomNumber }) => (roomNumber ? [roomNumber] : []))),
    ];
    const [existing, rooms, partners] = await Promise.all([
      codes.length
        ? db.reservation.findMany({
            where: { hotelId: hotel.id, reservationCode: { in: codes } },
            select: reservationSelect,
          })
        : [],
      numbers.length
        ? db.room.findMany({
            where: { hotelId: hotel.id, roomNumber: { in: numbers } },
            select: roomSelect,
          })
        : [],
      inputs.some((input) => input.source) ? this.listActivePartners(db, hotel.id) : [],
    ]);
    const bookingsByCode = new Map<string, Reservation[]>();
    for (const booking of existing) {
      const matches = bookingsByCode.get(booking.reservationCode) ?? [];
      matches.push(booking);
      bookingsByCode.set(booking.reservationCode, matches);
    }
    const roomsByNumber = new Map(rooms.map((room: Room) => [room.roomNumber, room] as const));
    const duplicated = duplicateCodes(inputs);
    const now = new Date();
    const reviewed = inputs.map((input) =>
      prepareRow(
        input,
        bookingsByCode.get(input.reservationCode ?? "") ?? [],
        roomsByNumber,
        partners,
        duplicated,
        hotel.timezone,
        now,
      ),
    );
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
              ready.map(({ existing, room, source }) => [
                existing?.id,
                existing?.updatedAt,
                room?.id,
                room?.updatedAt,
                room?.roomType?.basePrice,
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
