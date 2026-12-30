import { ConflictException, ForbiddenException } from "@nestjs/common";
import { BookingSourceCategory, ReservationStatus, RoomStatus } from "@prisma/client";
import ExcelJS from "exceljs";
import { ReservationExcelService } from "../application/reservation-excel.service";
import { loadExcelWorkbook } from "../domain/report-excel-utils";
import { buildReservationExcelTemplate, readBookingDate } from "../domain/reservation-excel";

const deluxeType = {
  id: "room-type-deluxe",
  name: "Deluxe",
  normalizedKey: "deluxe",
  maxOccupancy: 2,
  basePrice: 650000,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};
const studioType = {
  id: "room-type-studio",
  name: "TuTi Blue Studio",
  normalizedKey: "tuti blue studio",
  maxOccupancy: 3,
  basePrice: 360000,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};
const room = {
  id: "room-101",
  roomNumber: "101",
  roomTypeId: deluxeType.id,
  status: RoomStatus.AVAILABLE,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  price: null,
  roomType: {
    id: deluxeType.id,
    name: deluxeType.name,
    maxOccupancy: deluxeType.maxOccupancy,
    basePrice: deluxeType.basePrice,
  },
};
const existing = {
  id: "reservation-1",
  reservationCode: "DP-001",
  externalBookingCode: "OTA-EXISTING-001",
  status: ReservationStatus.ARRIVAL_READY,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  room: { ...room, id: "room-102", roomNumber: "102" },
  roomTypeId: deluxeType.id,
  roomType: {
    id: deluxeType.id,
    name: deluxeType.name,
    maxOccupancy: deluxeType.maxOccupancy,
    basePrice: deluxeType.basePrice,
  },
  guestDisplayName: "Khách hiện tại",
  guestPhone: "0910000000",
  guestCount: 2,
  notes: "Ghi chú cũ",
  nightlyRateSnapshot: 650000,
  bookingChannel: "Booking.com",
  sourceCategory: BookingSourceCategory.OTA,
  sourcePartner: null as { id: string; name: string } | null,
  groupCode: null as string | null,
  plannedCheckInAt: new Date("2040-12-25T07:00:00Z"),
  plannedCheckOutAt: new Date("2040-12-26T05:00:00Z"),
};

async function workbookWithRows(rows: ExcelJS.CellValue[][]) {
  const template = await buildReservationExcelTemplate({
    rooms: [{ roomNumber: room.roomNumber, roomTypeName: deluxeType.name }],
    roomTypes: [{ name: deluxeType.name }, { name: studioType.name }],
  });
  const workbook = await loadExcelWorkbook(Buffer.from(template.base64, "base64"));
  const sheet = workbook.getWorksheet("Dat phong")!;
  rows.forEach((values, index) => {
    sheet.getRow(3 + index).values = values;
  });
  return { fileBase64: Buffer.from(await workbook.xlsx.writeBuffer()).toString("base64") };
}

// Primary 10-column row (Column A = Mã đặt phòng OTA):
// [otaCode, room, guestName, phone, checkIn, checkOut, guestCount, nightlyRate, source, notes]
const newRow: ExcelJS.CellValue[] = [
  "6277999105",
  "101 - Deluxe",
  "Khách mới",
  "0900000001",
  new Date("2040-12-25T14:00:00Z"),
  "26/12/2040 12:00",
  2,
  0,
];
const updateByOtaRow: ExcelJS.CellValue[] = [
  existing.externalBookingCode,
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "Ghi chú mới",
];
const unchangedByOtaRow: ExcelJS.CellValue[] = [
  existing.externalBookingCode,
  "Deluxe",
  existing.guestDisplayName,
  existing.guestPhone,
  "25/12/2040 14:00",
  "26/12/2040 12:00",
  existing.guestCount,
  existing.nightlyRateSnapshot,
  "Booking.com",
  existing.notes,
];
const partner = {
  id: "partner-1",
  code: "LOCAL-TA",
  name: "Đại lý thử nghiệm",
  category: BookingSourceCategory.TRAVEL_AGENCY,
};

function setup(isSuperAdmin = true) {
  let receipt: unknown = null;
  let booking = existing;
  const db = {
    reservation: {
      findMany: jest.fn(async ({ where }) => {
        if (where.reservationCode?.in?.includes(booking.reservationCode)) return [booking];
        if (where.externalBookingCode?.in?.includes(booking.externalBookingCode)) return [booking];
        return [];
      }),
    },
    room: { findMany: jest.fn().mockResolvedValue([room]) },
    roomType: { findMany: jest.fn().mockResolvedValue([deluxeType, studioType]) },
    bookingSourcePartner: { findMany: jest.fn().mockResolvedValue([partner]) },
    guestStay: { findMany: jest.fn().mockResolvedValue([]) },
    roomBlock: { findMany: jest.fn().mockResolvedValue([]) },
    auditLog: {
      findUnique: jest.fn(async () => receipt),
      create: jest.fn(async ({ data }: { data: { metadata: unknown } }) => {
        receipt = { metadata: data.metadata };
      }),
    },
    $transaction: jest.fn(async (apply: (tx: unknown) => Promise<unknown>) => apply(db)),
  };
  const access = {
    assertHotelAccessWithActor: jest.fn().mockResolvedValue({
      actor: { isSuperAdmin },
      hotel: { id: "hotel", tenantId: "tenant", timezone: "Asia/Ho_Chi_Minh" },
    }),
  };
  const codes = { generateEntityCodes: jest.fn().mockResolvedValue(["DP-NEW", "DP-NEW-2"]) };
  const repository = {
    updateReservation: jest.fn().mockResolvedValue(existing),
    createReservation: jest.fn().mockImplementation(async ({ reservationCode }) => ({
      reservationCode,
    })),
  };
  const reservations = { notifyImportedRoomChanges: jest.fn() };
  const service = new ReservationExcelService(
    db as never,
    access as never,
    codes as never,
    repository as never,
    reservations as never,
  );
  const resolveReservations = (current: typeof existing) => {
    booking = current;
  };
  return { service, db, repository, reservations, resolveReservations };
}

describe("reservation Excel import", () => {
  it("creates new bookings with auto-generated VietSage code, updates by OTA code, and replays receipt", async () => {
    const { service, db, repository, reservations } = setup();
    const file = await workbookWithRows([newRow, updateByOtaRow]);
    const preview = await service.preview("admin", "role", "hotel", file);
    expect(preview).toMatchObject({ created: 1, updated: 1, alreadyImported: null });
    expect(preview.rows[0]).toMatchObject({
      action: "create",
      roomNumber: "101",
      checkIn: "2040-12-25T07:00:00.000Z",
      bookingSourceLabel: "Tự đặt",
      changes: expect.arrayContaining([{ label: "Mã đặt phòng OTA", value: "6277999105" }]),
    });
    expect(preview.rows[1]).toMatchObject({
      action: "update",
      reservationCode: "DP-001",
      changes: expect.arrayContaining([{ label: "Ghi chú", value: "Ghi chú cũ → Ghi chú mới" }]),
    });
    expect(db.$transaction).not.toHaveBeenCalled();

    const input = { ...file, previewVersion: preview.previewVersion! };
    const result = await service.commit("admin", "role", "hotel", input);
    expect(result).toEqual({
      created: 1,
      updated: 1,
      rows: [
        { row: 3, action: "create", reservationCode: "DP-NEW" },
        { row: 4, action: "update", reservationCode: "DP-001" },
      ],
    });
    expect(repository.createReservation).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel",
        roomId: "room-101",
        roomTypeId: deluxeType.id,
        externalBookingCode: "6277999105",
        guestPhone: "0900000001",
        nightlyRateSnapshot: 0,
        sourceCategory: BookingSourceCategory.DIRECT,
        bookingChannel: "Tự đặt",
      }),
      db,
    );
    expect(repository.updateReservation).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel",
        reservationId: existing.id,
        notes: "Ghi chú mới",
        expectedUpdatedAt: existing.updatedAt.toISOString(),
      }),
      db,
    );
    expect(reservations.notifyImportedRoomChanges).toHaveBeenCalledWith("hotel", [
      "room-102",
      "room-101",
    ]);
    await expect(service.commit("admin", "role", "hotel", input)).resolves.toEqual(result);
    await expect(service.preview("admin", "role", "hotel", file)).resolves.toMatchObject({
      alreadyImported: result,
    });
    expect(repository.createReservation).toHaveBeenCalledTimes(1);
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it("clears duplicate OTA codes in-file and clears unchanged existing OTA bookings", async () => {
    const { service } = setup();
    const file = await workbookWithRows([
      newRow,
      newRow, // duplicate OTA code 6277999105 in-file -> cleared automatically
      unchangedByOtaRow, // already exists in DB with identical fields -> cleared automatically
    ]);
    const preview = await service.preview("admin", "role", "hotel", file);
    expect(preview.previewVersion).toBeTruthy();
    expect(preview.created).toBe(1);
    expect(preview.updated).toBe(0);
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0].row).toBe(3);

    // File containing ONLY unchanged existing OTA bookings rejects with a clear message
    const onlyUnchanged = await workbookWithRows([unchangedByOtaRow]);
    await expect(service.preview("admin", "role", "hotel", onlyUnchanged)).rejects.toThrow(
      "đều trùng với đặt phòng đã có",
    );
  });

  it("reports formulas and competing room slots by row", async () => {
    const { service, db } = setup();
    db.reservation.findMany.mockReset().mockResolvedValue([]);
    const input = await workbookWithRows([
      newRow,
      ["OTA-OTHER", ...newRow.slice(1)],
      ["", "101", { formula: '"Tên khách"', result: "Tên khách" }],
    ]);
    const preview = await service.preview("admin", "role", "hotel", input);
    expect(preview.previewVersion).toBeNull();
    expect(preview.rows.map((row) => row.error)).toEqual([
      undefined,
      expect.stringContaining("trùng lịch với dòng 3"),
      expect.stringContaining("không dùng công thức"),
    ]);
  });

  it("rejects an optimistic update when the reservation changes after preview", async () => {
    const { service, repository, resolveReservations } = setup();
    const file = await workbookWithRows([updateByOtaRow]);
    const preview = await service.preview("admin", "role", "hotel", file);
    resolveReservations({ ...existing, updatedAt: new Date("2026-01-02T00:00:00Z") });
    expect(preview.previewVersion).toBeTruthy();
    await expect(
      service.commit("admin", "role", "hotel", {
        ...file,
        previewVersion: preview.previewVersion!,
      }),
    ).rejects.toThrow("Dữ liệu đã thay đổi");
    expect(repository.updateReservation).not.toHaveBeenCalled();
  });

  it("fails with the Excel row when the reservation repository finds a late conflict", async () => {
    const { service, db, repository, reservations } = setup();
    const file = await workbookWithRows([newRow]);
    db.reservation.findMany.mockReset().mockResolvedValue([]);
    const preview = await service.preview("admin", "role", "hotel", file);
    repository.createReservation.mockRejectedValueOnce(
      new ConflictException("ROOM_RESERVATION_OVERLAP"),
    );
    await expect(
      service.commit("admin", "role", "hotel", {
        ...file,
        previewVersion: preview.previewVersion!,
      }),
    ).rejects.toThrow("Dòng 3: Phòng đã có đặt phòng hoặc lượt lưu trú trùng giờ.");
    expect(db.auditLog.create).not.toHaveBeenCalled();
    expect(reservations.notifyImportedRoomChanges).not.toHaveBeenCalled();
  });

  it("denies other hotel roles before any workbook loading or database writes", async () => {
    const { service, db } = setup(false);
    await expect(
      service.preview("staff", "role", "hotel", {
        fileBase64: "bad-file",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.commit("staff", "role", "hotel", {
        fileBase64: "bad-file",
        previewVersion: "",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.auditLog.findUnique).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("builds a clean 10-column template with OTA code in column A, muted example row, and hotel dropdowns", async () => {
    const { service, db } = setup();
    const template = await service.template("admin", "role", "hotel");
    const workbook = await loadExcelWorkbook(Buffer.from(template.base64, "base64"));
    const sheet = workbook.getWorksheet("Dat phong")!;
    const roomSheet = workbook.getWorksheet("Phong")!;
    const sources = workbook.getWorksheet("Kenh dat")!;

    // Row 1: 10 Vietnamese columns starting with Mã đặt phòng OTA, no fill, no merges
    expect(sheet.getCell("A1").value).toBe("Mã đặt phòng OTA");
    expect(sheet.getCell("B1").value).toBe("Phòng");
    expect(sheet.getCell("C1").value).toBe("Tên khách");
    expect(sheet.getCell("A1").fill).toMatchObject({ pattern: "none" });
    expect(sheet.hasMerges).toBe(false);

    // Row 2: single muted italic example row
    expect(sheet.getCell("J2").value).toBe("DÒNG MẪU - Hệ thống sẽ bỏ qua dòng này");
    expect(sheet.getCell("J2").font).toMatchObject({
      italic: true,
      color: { argb: "FF8C959F" },
    });
    expect(sheet.getCell("J2").fill).toMatchObject({ pattern: "none" });

    // Hotel rooms & room types dropdown on Column B
    const roomOptions = roomSheet.getColumn(1).values;
    expect(roomOptions).toEqual(
      expect.arrayContaining(["Deluxe", "TuTi Blue Studio", "101 - Deluxe"]),
    );
    expect(sheet.getCell("B3").dataValidation).toMatchObject({
      type: "list",
      formulae: ["DanhSachPhong"],
    });
    expect(workbook.definedNames.getRanges("DanhSachPhong").ranges).toEqual([
      `Phong!$A$2:$A$${roomSheet.rowCount}`,
    ]);

    // Source dropdown on Column I
    const options = sources.getColumn(1).values;
    expect(options).toEqual(
      expect.arrayContaining([
        "Tự đặt",
        "Booking.com",
        "Agoda",
        "Airbnb",
        "Expedia",
        "Traveloka",
        "Trip.com",
        "VRBO",
        "Đại lý thử nghiệm [LOCAL-TA]",
      ]),
    );
    expect(sheet.getCell("I3").dataValidation).toMatchObject({
      type: "list",
      formulae: ["KenhDatPhong"],
    });
    expect(workbook.definedNames.getRanges("KenhDatPhong").ranges).toEqual([
      `'Kenh dat'!$A$2:$A$${sources.rowCount}`,
    ]);
    expect(db.bookingSourcePartner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { hotelId: "hotel", isActive: true },
      }),
    );

    // Uploading untouched template skips row 2 example
    await expect(
      service.preview("admin", "role", "hotel", { fileBase64: template.base64 }),
    ).rejects.toThrow("File chưa có dòng đặt phòng");
  });

  it("supports room-type bookings, sales bracket labels, Corporate (Offline), and all Excel date formats", async () => {
    const { service, db, repository } = setup();
    const file = await workbookWithRows([
      [
        "6216181288",
        "TuTi Blue Studio [TuTi Blue Studio]",
        "Danica Calomadre",
        "",
        "29 Jan 2041",
        "05 Feb 2041",
        2,
        "360,000",
        "Booking.com",
        "",
      ],
      [
        "-",
        "TuTi Blue Studio",
        "Malai Mr",
        "",
        51495, // Excel serial date (2040-12-25)
        "20401228", // pure 8-digit numeric date
        1,
        350000,
        "Corporate  (Offline)",
        "Sales import",
      ],
    ]);
    const preview = await service.preview("admin", "role", "hotel", file);
    expect(preview.previewVersion).toBeTruthy();
    expect(preview.created).toBe(2);
    expect(preview.rows[0]).toMatchObject({
      roomNumber: "TuTi Blue Studio",
      bookingSourceLabel: "Booking.com",
      checkIn: "2041-01-29T07:00:00.000Z",
      checkOut: "2041-02-05T05:00:00.000Z",
    });
    expect(preview.rows[1]).toMatchObject({
      roomNumber: "TuTi Blue Studio",
      bookingSourceLabel: "Doanh nghiệp",
      checkIn: "2040-12-25T07:00:00.000Z",
      checkOut: "2040-12-28T05:00:00.000Z",
    });

    await service.commit("admin", "role", "hotel", {
      ...file,
      previewVersion: preview.previewVersion!,
    });
    expect(repository.createReservation).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        roomId: null,
        roomTypeId: studioType.id,
        reservationCode: "BO-DP-NEW",
        externalBookingCode: "6216181288",
        nightlyRateSnapshot: 360000,
        sourceCategory: BookingSourceCategory.OTA,
        bookingChannel: "Booking.com",
      }),
      db,
    );
    expect(repository.createReservation).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        roomId: null,
        roomTypeId: studioType.id,
        reservationCode: "DP-NEW-2",
        sourceCategory: BookingSourceCategory.CORPORATE,
        bookingChannel: null,
      }),
      db,
    );
  });

  it("parses diverse Excel date formats accurately", () => {
    const tz = "Asia/Ho_Chi_Minh";
    expect(readBookingDate("26 Dec 2026", "14:00:00", tz)?.toISOString()).toBe(
      "2026-12-26T07:00:00.000Z",
    );
    expect(readBookingDate("16 Dec 2026 15:39:26", "14:00:00", tz)?.toISOString()).toBe(
      "2026-12-16T08:39:26.000Z",
    );
    expect(readBookingDate("Dec 26, 2026 2:30 PM", "14:00:00", tz)?.toISOString()).toBe(
      "2026-12-26T07:30:00.000Z",
    );
    expect(readBookingDate("04-Jan-27", "12:00:00", tz)?.toISOString()).toBe(
      "2027-01-04T05:00:00.000Z",
    );
    expect(readBookingDate(46382, "14:00:00", tz)?.toISOString()).toBe("2026-12-26T07:00:00.000Z");
    expect(readBookingDate(46382.5, "14:00:00", tz)?.toISOString()).toBe(
      "2026-12-26T05:00:00.000Z",
    );
    expect(readBookingDate("46382", "12:00:00", tz)?.toISOString()).toBe(
      "2026-12-26T05:00:00.000Z",
    );
    expect(readBookingDate(20261226, "14:00:00", tz)?.toISOString()).toBe(
      "2026-12-26T07:00:00.000Z",
    );
    expect(readBookingDate("26122026", "12:00:00", tz)?.toISOString()).toBe(
      "2026-12-26T05:00:00.000Z",
    );
    expect(readBookingDate(new Date("2026-12-26T00:00:00Z"), "14:00:00", tz)?.toISOString()).toBe(
      "2026-12-26T07:00:00.000Z",
    );
  });

  it("records the exact OTA and can update the source to an active hotel partner", async () => {
    const { service, db, repository } = setup();
    const file = await workbookWithRows([
      [...newRow, "Traveloka"],
      [existing.externalBookingCode, "", "", "", "", "", "", "", "Đại lý thử nghiệm [LOCAL-TA]"],
    ]);
    const preview = await service.preview("admin", "role", "hotel", file);
    expect(preview.rows.map((row) => row.bookingSourceLabel)).toEqual([
      "Traveloka",
      "Đại lý thử nghiệm",
    ]);
    await service.commit("admin", "role", "hotel", {
      ...file,
      previewVersion: preview.previewVersion!,
    });
    expect(repository.createReservation).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceCategory: BookingSourceCategory.OTA,
        bookingChannel: "Traveloka",
        sourcePartnerId: null,
        reservationCode: "TV-DP-NEW",
      }),
      db,
    );
    expect(repository.updateReservation).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceCategory: BookingSourceCategory.TRAVEL_AGENCY,
        bookingChannel: null,
        sourcePartnerId: partner.id,
      }),
      db,
    );
  });

  it("rejects unknown channels, copied examples, and reattributing a synced reservation", async () => {
    const { service, resolveReservations } = setup();
    resolveReservations({ ...existing, groupCode: "CHANNEX:example" });
    const file = await workbookWithRows([
      ["OTA-1", ...newRow.slice(1), "Unknown OTA"],
      ["OTA-2", ...newRow.slice(1), "Tự đặt", "DÒNG MẪU - Hệ thống sẽ bỏ qua dòng này"],
      [existing.externalBookingCode, "", "", "", "", "", "", "", "Agoda"],
    ]);
    const preview = await service.preview("admin", "role", "hotel", file);
    expect(preview.previewVersion).toBeNull();
    expect(preview.rows.map(({ error }) => error)).toEqual([
      expect.stringContaining("Kênh đặt phòng không hợp lệ"),
      expect.stringContaining("còn ghi chú ví dụ"),
      expect.stringContaining("giữ kênh gốc"),
    ]);
  });

  it("still reads the old nine-column workbook starting at row two", async () => {
    const { service } = setup();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Dat phong");
    sheet.addRow([
      "Mã đặt phòng",
      "Số phòng",
      "Tên khách",
      "Điện thoại",
      "Nhận phòng",
      "Trả phòng",
      "Số khách",
      "Giá đêm (VNĐ)",
      "Ghi chú",
    ]);
    sheet.addRow([
      "",
      "101",
      "Khách mới",
      "0900000001",
      "25/12/2040 14:00",
      "26/12/2040 12:00",
      2,
      0,
      "Ghi chú từ mẫu cũ",
    ]);
    const preview = await service.preview("admin", "role", "hotel", {
      fileBase64: Buffer.from(await workbook.xlsx.writeBuffer()).toString("base64"),
    });
    expect(preview.rows[0]).toMatchObject({
      row: 2,
      action: "create",
      bookingSourceLabel: "Tự đặt",
      changes: expect.arrayContaining([{ label: "Ghi chú", value: "Ghi chú từ mẫu cũ" }]),
    });
    expect(preview.previewVersion).toBeTruthy();
  });
});
