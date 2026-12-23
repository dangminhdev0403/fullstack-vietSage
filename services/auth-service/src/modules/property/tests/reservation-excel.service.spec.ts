import { ConflictException, ForbiddenException } from "@nestjs/common";
import { BookingSourceCategory, ReservationStatus, RoomStatus } from "@prisma/client";
import ExcelJS from "exceljs";
import { ReservationExcelService } from "../application/reservation-excel.service";
import { loadExcelWorkbook } from "../domain/report-excel-utils";
import { buildReservationExcelTemplate } from "../domain/reservation-excel";

const room = {
  id: "room-101",
  roomNumber: "101",
  roomTypeId: "room-type",
  status: RoomStatus.AVAILABLE,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  price: null,
  roomType: { maxOccupancy: 2, basePrice: null },
};
const existing = {
  id: "reservation-1",
  reservationCode: "DP-001",
  status: ReservationStatus.ARRIVAL_READY,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  room: { ...room, id: "room-102", roomNumber: "102" },
  guestDisplayName: "Khách hiện tại",
  guestPhone: "0910000000",
  guestCount: 2,
  notes: "Ghi chú cũ",
  nightlyRateSnapshot: null,
  groupCode: null as string | null,
  plannedCheckInAt: new Date("2040-12-25T07:00:00Z"),
  plannedCheckOutAt: new Date("2040-12-26T05:00:00Z"),
};

async function workbookWithRows(rows: ExcelJS.CellValue[][]) {
  const template = await buildReservationExcelTemplate();
  const workbook = await loadExcelWorkbook(Buffer.from(template.base64, "base64"));
  const sheet = workbook.getWorksheet("Dat phong")!;
  rows.forEach((values, index) => {
    sheet.getRow(8 + index).values = values;
  });
  return { fileBase64: Buffer.from(await workbook.xlsx.writeBuffer()).toString("base64") };
}

const newRow = [
  "",
  "101",
  "Khách mới",
  "0900000001",
  new Date("2040-12-25T14:00:00Z"),
  "26/12/2040 12:00",
  2,
  0,
];
const updateRow = [existing.reservationCode, "", "", "", "", "", "", "", "", "Ghi chú mới"];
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
      findMany: jest.fn(async ({ where }) => (where.reservationCode ? [booking] : [])),
    },
    room: { findMany: jest.fn().mockResolvedValue([room]) },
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
  const codes = { generateEntityCodes: jest.fn().mockResolvedValue(["DP-NEW"]) };
  const repository = {
    updateReservation: jest.fn().mockResolvedValue(existing),
    createReservation: jest.fn().mockResolvedValue({ reservationCode: "DP-NEW" }),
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
  it("previews and commits mixed rows to the selected hotel, preserving omitted values and replaying the receipt", async () => {
    const { service, db, repository, reservations } = setup();
    const file = await workbookWithRows([newRow, updateRow]);
    const preview = await service.preview("admin", "role", "hotel", file);
    expect(preview).toMatchObject({ created: 1, updated: 1, alreadyImported: null });
    expect(preview.rows[0]).toMatchObject({
      roomNumber: "101",
      checkIn: "2040-12-25T07:00:00.000Z",
      bookingSourceLabel: "Tự đặt",
    });
    expect(db.$transaction).not.toHaveBeenCalled();
    const input = { ...file, previewVersion: preview.previewVersion! };
    const result = await service.commit("admin", "role", "hotel", input);
    expect(result).toEqual({
      created: 1,
      updated: 1,
      rows: [
        { row: 8, action: "create", reservationCode: "DP-NEW" },
        { row: 9, action: "update", reservationCode: "DP-001" },
      ],
    });
    expect(db.room.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { hotelId: "hotel", roomNumber: { in: ["101"] } },
      }),
    );
    expect(repository.createReservation).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel",
        roomId: "room-101",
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
        guestPhone: undefined,
        guestCount: undefined,
        nightlyRateSnapshot: undefined,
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

  it("reports missing and repeated codes, a formula, and competing room slots by row", async () => {
    const { service, db } = setup();
    db.reservation.findMany.mockReset().mockResolvedValue([]);
    const input = await workbookWithRows([
      newRow,
      newRow,
      ["INEXISTANT", "", "Tên sửa"],
      updateRow,
      updateRow,
      ["", "101", { formula: '"Tên khách"', result: "Tên khách" }],
    ]);
    const preview = await service.preview("admin", "role", "hotel", input);
    expect(preview.previewVersion).toBeNull();
    expect(preview.rows.map((row) => row.error)).toEqual([
      undefined,
      expect.stringContaining("trùng lịch với dòng 8"),
      expect.stringContaining("Không tìm thấy mã"),
      expect.stringContaining("nhiều lần"),
      expect.stringContaining("nhiều lần"),
      expect.stringContaining("không dùng công thức"),
    ]);
  });

  it("rejects an optimistic update when the reservation changes after preview", async () => {
    const { service, repository, resolveReservations } = setup();
    const file = await workbookWithRows([updateRow]);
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
    ).rejects.toThrow("Dòng 8: Phòng đã có đặt phòng hoặc lượt lưu trú trùng giờ.");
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

  it("builds a prefilled dropdown and skips the instructions and both example rows", async () => {
    const { service, db } = setup();
    const template = await service.template("admin", "role", "hotel");
    const workbook = await loadExcelWorkbook(Buffer.from(template.base64, "base64"));
    const sheet = workbook.getWorksheet("Dat phong")!;
    const sources = workbook.getWorksheet("Kenh dat")!;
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
    expect(sheet.getCell("I8").dataValidation).toMatchObject({
      type: "list",
      formulae: ["KenhDatPhong"],
    });
    expect(workbook.definedNames.getRanges("KenhDatPhong").ranges).toEqual([
      `'Kenh dat'!$A$4:$A$${sources.rowCount}`,
    ]);
    expect(sheet.getCell("A4").fill).toMatchObject({ fgColor: { argb: "FFECFDF5" } });
    expect(sheet.getCell("J5").value).toBe("VÍ DỤ · Tạo mới");
    expect(sheet.getCell("J6").value).toBe("VÍ DỤ · Cập nhật");
    expect(db.bookingSourcePartner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { hotelId: "hotel", isActive: true },
      }),
    );
    await expect(
      service.preview("admin", "role", "hotel", { fileBase64: template.base64 }),
    ).rejects.toThrow("File chưa có dòng đặt phòng");
  });

  it("records the exact OTA and can update the source to an active hotel partner", async () => {
    const { service, db, repository } = setup();
    const file = await workbookWithRows([
      [...newRow, "Traveloka"],
      [existing.reservationCode, "", "", "", "", "", "", "", "Đại lý thử nghiệm [LOCAL-TA]"],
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
        reservationCode: "DP-NEW",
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
      [...newRow, "Unknown OTA"],
      [...newRow, "Tự đặt", "VÍ DỤ · Tạo mới"],
      [existing.reservationCode, "", "", "", "", "", "", "", "Booking.com"],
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
      ...newRow.slice(0, 4),
      "25/12/2040 14:00",
      ...newRow.slice(5),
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
