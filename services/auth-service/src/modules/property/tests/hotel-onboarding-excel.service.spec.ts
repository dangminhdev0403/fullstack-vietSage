import { BadRequestException, ForbiddenException } from "@nestjs/common";
import ExcelJS from "exceljs";
import { buildBookingSheet } from "../domain/onboarding-bookings";
import { onboardingExcelCommitBodySchema } from "../domain/schemas/hotel-onboarding-excel.schema";
import {
  expandDeclaredFloors,
  expandRoomNumbers,
  HotelOnboardingExcelService,
  normalizeFloorValue,
} from "../application/hotel-onboarding-excel.service";

async function workbookToBase64(workbook: ExcelJS.Workbook): Promise<string> {
  const buf = await workbook.xlsx.writeBuffer();
  return Buffer.from(buf).toString("base64");
}

function buildSampleWorkbook(options?: {
  hotelName?: string;
  includeReceptionist?: boolean;
  includePriceColumn?: boolean;
  includeFloor?: boolean;
  extraBadRoomRow?: boolean;
}): ExcelJS.Workbook {
  const {
    hotelName = "Khách sạn Grand Saigon",
    includeReceptionist = true,
    includePriceColumn = true,
    includeFloor = true,
    extraBadRoomRow = false,
  } = options ?? {};

  const wb = new ExcelJS.Workbook();

  const wsHotel = wb.addWorksheet("1_CoSoLuuTru");
  wsHotel.addRow(["Thông tin", "Giá trị nhập"]);
  wsHotel.addRow(["Tên cơ sở lưu trú (*)", hotelName]);
  wsHotel.addRow(["Loại hình", "Khách sạn"]);
  wsHotel.addRow(["Tỉnh / Thành phố", "TP. Hồ Chí Minh"]);
  wsHotel.addRow(["Phường / Xã", "Phường Bến Nghé"]);
  wsHotel.addRow(["Địa chỉ", "123 Đồng Khởi"]);
  wsHotel.addRow(["Tổng số phòng", 7]);
  wsHotel.addRow(["Số tầng", 3]);

  const wsAcc = wb.addWorksheet("2_TaiKhoan");
  wsAcc.addRow(["Vai trò (*)", "Họ và tên (*)", "Điện thoại", "Email (*)"]);
  wsAcc.addRow(["VD: Chủ sở hữu", "VD: Mẫu bỏ qua", "0900000000", "VD: sample@vietsage.vn"]);
  wsAcc.addRow(["Chủ sở hữu", "Nguyễn Văn An", "0901234567", "owner@grandsaigon.vn"]);
  if (includeReceptionist) {
    wsAcc.addRow(["Lễ tân", "Trần Thị Bình", "0907654321", "frontdesk@grandsaigon.vn"]);
  }

  const wsRooms = wb.addWorksheet("3_SoDoPhong");
  if (includePriceColumn) {
    wsRooms.addRow([
      "Loại phòng (*)",
      "Tầng",
      "Số hiệu các phòng (*)",
      "Số lượng",
      "Giá / đêm (VNĐ)",
      "Sức chứa tối đa",
    ]);
    wsRooms.addRow(["VD: Phòng đôi", "2", "201, 202", 2, 450000, 2]);
    wsRooms.addRow(["Phòng đôi", includeFloor ? "2" : "", "201, 202, 203", 3, 450000, 2]);
    wsRooms.addRow(["Phòng gia đình", includeFloor ? "3" : "", "301-304", 4, 650000, 4]);
    if (extraBadRoomRow) {
      wsRooms.addRow(["", "4", "401, 402", 2, 500000, 2]);
    }
  } else {
    wsRooms.addRow(["Loại phòng", "Số hiệu các phòng"]);
    wsRooms.addRow(["Phòng đôi", "201, 202"]);
  }

  return wb;
}

describe("HotelOnboardingExcelService", () => {
  const createMocks = (opts?: {
    isSuperAdmin?: boolean;
    isTenantOwner?: boolean;
    existingEmails?: string[];
  }) => {
    let seq = 0;
    const tx = {
      role: {
        findFirst: jest.fn(({ where }: { where: { code: string } }) =>
          Promise.resolve({ id: `role-${where.code}` }),
        ),
      },
      tenant: {
        create: jest.fn(({ data }) =>
          Promise.resolve({ id: "tenant-1", code: data.code, name: data.name }),
        ),
      },
      hotel: {
        create: jest.fn(({ data }) =>
          Promise.resolve({
            id: "hotel-1",
            code: data.code,
            name: data.name,
            province: data.province ?? null,
            area: data.area ?? null,
            hotlinePhone: data.hotlinePhone ?? null,
          }),
        ),
      },
      user: {
        createManyAndReturn: jest.fn(
          ({ data }: { data: Array<{ email: string; fullName: string }> }) =>
            Promise.resolve(
              data.map((row) => {
                seq += 1;
                return {
                  id: `user-${seq}`,
                  email: row.email,
                  fullName: row.fullName,
                };
              }),
            ),
        ),
      },
      tenantUser: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      userRole: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      hotelStaffAssignment: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      roomType: {
        createManyAndReturn: jest.fn(
          ({
            data,
          }: {
            data: Array<{ name: string; normalizedKey: string; basePrice: number | null }>;
          }) =>
            Promise.resolve(
              data.map((row) => {
                seq += 1;
                return {
                  id: `rt-${seq}`,
                  name: row.name,
                  normalizedKey: row.normalizedKey,
                  basePrice: row.basePrice,
                };
              }),
            ),
        ),
      },
      room: {
        createManyAndReturn: jest.fn(({ data }: { data: Array<{ roomNumber: string }> }) =>
          Promise.resolve(
            data.map((row) => {
              seq += 1;
              return { ...row, id: `room-${seq}` };
            }),
          ),
        ),
      },
      reservation: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
      roomQRCode: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };

    const prisma = {
      user: {
        findMany: jest
          .fn()
          .mockResolvedValue((opts?.existingEmails ?? []).map((email) => ({ email }))),
      },
      $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };

    let codeCounter = 0;
    const codesService = {
      generateEntityCode: jest.fn((prefix: string) => {
        codeCounter += 1;
        return Promise.resolve(`VSH_${prefix}_${String(codeCounter).padStart(4, "0")}`);
      }),
      generateEntityCodes: jest.fn((prefix: string, count: number) =>
        Promise.resolve(
          Array.from({ length: count }, () => {
            codeCounter += 1;
            return `VSH_${prefix}_${String(codeCounter).padStart(4, "0")}`;
          }),
        ),
      ),
    };

    const hotelAccessService = {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "admin-1",
        isSuperAdmin: opts?.isSuperAdmin ?? !opts?.isTenantOwner,
        isTenantOwner: Boolean(opts?.isTenantOwner),
      }),
    };

    const logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    const service = new HotelOnboardingExcelService(
      prisma as never,
      codesService as never,
      hotelAccessService as never,
      logger as never,
    );

    return { service, prisma, tx, codesService };
  };

  it("expands comma lists and room ranges accurately", () => {
    const res = expandRoomNumbers("201, 202; 301-303, P401-P402");
    expect(res.invalidTokens).toEqual([]);
    expect(res.rooms).toEqual(["201", "202", "301", "302", "303", "P401", "P402"]);
  });

  it("generates a valid 4-sheet onboarding Excel template", async () => {
    const { service } = createMocks();
    const tpl = await service.generateTemplate("admin-1", "role-admin");

    expect(tpl.fileName).toBe("VietSage_Phieu_Onboarding_KhachSan_Mau.xlsx");
    expect(tpl.base64.length).toBeGreaterThan(100);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(tpl.base64, "base64") as never);
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      "1_CoSoLuuTru",
      "2_TaiKhoan",
      "3_SoDoPhong",
      "4_DatPhong",
    ]);
  });

  it("maps future bookings to newly created rooms and rechecks edited rows at commit", async () => {
    const { service, tx, prisma } = createMocks();
    const workbook = buildSampleWorkbook();
    buildBookingSheet(workbook);
    const sheet = workbook.getWorksheet("4_DatPhong")!;
    sheet.getRow(4).values = [
      "301",
      "Mai Anh",
      "0901234567",
      "21/02/2099 14:00",
      "22/02/2099 12:00",
      3,
    ];
    sheet.getRow(5).values = [
      "201",
      "Thanh An",
      "",
      "21/02/2099 14:00",
      "22/02/2099 12:00",
      2,
      420000,
    ];
    const preview = await service.previewImport("admin-1", "role-admin", {
      fileName: "bookings.xlsx",
      fileBase64: await workbookToBase64(workbook),
    });
    expect(preview.summary.canCommitAll).toBe(true);
    const input = onboardingExcelCommitBodySchema.parse({
      payload: preview.payload,
      skipInvalidRoomRows: true,
    });
    const rows = input.payload!.bookingRows!;
    rows[1].roomNumber = "301";
    await expect(service.commitImport("admin-1", "role-admin", input)).rejects.toThrow(
      BadRequestException,
    );
    rows[1].roomNumber = "404";
    await expect(service.commitImport("admin-1", "role-admin", input)).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    rows[1].roomNumber = "201";
    const result = await service.commitImport("admin-1", "role-admin", input);
    expect(result.createdBookingCount).toBe(2);
    expect(tx.reservation.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          hotelId: result.hotel.id,
          status: "ARRIVAL_READY",
          guestPhone: "0901234567",
          nightlyRateSnapshot: 650000,
          plannedCheckInAt: new Date("2099-02-21T07:00:00Z"),
        }),
        expect.objectContaining({
          guestDisplayName: "Thanh An",
          nightlyRateSnapshot: 420000,
          baseNightlyRateSnapshot: 450000,
        }),
      ],
    });
  });

  it("previews and commits a complete valid workbook atomically", async () => {
    const { service, tx } = createMocks();
    const fileBase64 = await workbookToBase64(buildSampleWorkbook());

    const preview = await service.previewImport("admin-1", "role-admin", {
      fileName: "onboarding.xlsx",
      fileBase64,
    });

    expect(preview.summary.errorCount).toBe(0);
    expect(preview.summary.canCommitAll).toBe(true);
    expect(preview.summary.ownerCount).toBe(1);
    expect(preview.summary.receptionistCount).toBe(1);
    expect(preview.summary.roomTypeCount).toBe(2);
    expect(preview.summary.totalRooms).toBe(7);

    const commit = await service.commitImport("admin-1", "role-admin", {
      payload: preview.payload,
      skipInvalidRoomRows: false,
    });

    expect(commit.hotel.name).toBe("Khách sạn Grand Saigon");
    expect(commit.summary.accountsCreated).toBe(2);
    expect(commit.summary.roomTypesCreated).toBe(2);
    expect(commit.summary.roomsCreated).toBe(7);
    expect(commit.createdBookingCount).toBe(0);
    expect(tx.reservation.createMany).not.toHaveBeenCalled();
    expect(commit.createdAccounts).toHaveLength(2);
    expect(commit.createdAccounts[0].temporaryPassword.length).toBeGreaterThanOrEqual(8);
    expect(tx.hotelStaffAssignment.createMany).toHaveBeenCalledTimes(1);
    expect(tx.room.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(tx.roomQRCode.createMany).toHaveBeenCalledTimes(1);
  });

  it("handles missing optional columns/cells with warnings and still allows commit", async () => {
    const { service } = createMocks();
    const wb = buildSampleWorkbook({
      includeReceptionist: false,
      includePriceColumn: false,
      includeFloor: false,
    });
    const fileBase64 = await workbookToBase64(wb);

    const preview = await service.previewImport("admin-1", "role-admin", {
      fileName: "partial-optional.xlsx",
      fileBase64,
    });

    expect(preview.summary.errorCount).toBe(0);
    expect(preview.summary.warningCount).toBeGreaterThan(0);
    expect(preview.summary.canCommitAll).toBe(true);
    // Floor inferred from "201", "202" -> "2"
    expect(preview.expandedRooms[0].floor).toBe("2");
    expect(preview.expandedRooms[0].pricePerNight).toBeNull();
  });

  it("flags missing required fields and existing emails, and supports skipInvalidRoomRows", async () => {
    const { service } = createMocks({ existingEmails: ["owner@grandsaigon.vn"] });
    const wb = buildSampleWorkbook({
      hotelName: "",
      extraBadRoomRow: true,
    });
    const fileBase64 = await workbookToBase64(wb);

    const preview = await service.previewImport("admin-1", "role-admin", {
      fileName: "with-errors.xlsx",
      fileBase64,
    });

    expect(preview.summary.canCommitAll).toBe(false);
    expect(preview.issues.some((i) => i.code === "MISSING_HOTEL_NAME")).toBe(true);
    expect(preview.issues.some((i) => i.code === "EMAIL_ALREADY_EXISTS")).toBe(true);
    expect(preview.issues.some((i) => i.code === "MISSING_ROOM_TYPE")).toBe(true);

    // Now test skipInvalidRoomRows when hotel & accounts are valid
    const { service: service2 } = createMocks();
    const wb2 = buildSampleWorkbook({ extraBadRoomRow: true });
    const preview2 = await service2.previewImport("admin-1", "role-admin", {
      fileName: "bad-room-row.xlsx",
      fileBase64: await workbookToBase64(wb2),
    });

    expect(preview2.summary.canCommitAll).toBe(false);
    expect(preview2.summary.canCommitPartial).toBe(true);

    await expect(
      service2.commitImport("admin-1", "role-admin", {
        payload: preview2.payload,
        skipInvalidRoomRows: false,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const partialCommit = await service2.commitImport("admin-1", "role-admin", {
      payload: preview2.payload,
      skipInvalidRoomRows: true,
    });

    expect(partialCommit.summary.roomsCreated).toBe(7);
    expect(partialCommit.summary.skippedRoomRowsCount).toBe(1);
    expect(partialCommit.skippedRoomRows[0].roomNumbersRaw).toBe("401, 402");
  });

  it("forbids non-SUPER_ADMIN actors (TENANT_OWNER and HOTEL_FRONTDESK) from using platform onboarding Excel", async () => {
    const { service: ownerService } = createMocks({ isTenantOwner: true });
    await expect(ownerService.generateTemplate("owner-1", "role-owner")).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    const { service: staffService } = createMocks({ isSuperAdmin: false, isTenantOwner: false });
    await expect(staffService.generateTemplate("staff-1", "role-staff")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("parses a filled-in official generated template with merged banner rows without misaligning headers", async () => {
    const { service } = createMocks();
    const tpl = await service.generateTemplate("admin-1", "role-admin");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(tpl.base64, "base64") as unknown as ArrayBuffer);

    const wsHotel = wb.getWorksheet("1_CoSoLuuTru")!;
    wsHotel.getCell("B4").value = "Khách sạn Mẫu Chuẩn";
    wsHotel.getCell("B6").value = "Đà Nẵng";

    const wsAcc = wb.getWorksheet("2_TaiKhoan")!;
    wsAcc.getCell("A6").value = "Chủ sở hữu";
    wsAcc.getCell("B6").value = "Lê Minh Chủ";
    wsAcc.getCell("C6").value = "0909000111";
    wsAcc.getCell("D6").value = "owner.template@vietsage.vn";

    const wsRooms = wb.getWorksheet("3_SoDoPhong")!;
    wsRooms.getCell("A6").value = "Phòng Deluxe";
    wsRooms.getCell("B6").value = "2";
    wsRooms.getCell("C6").value = "201-203";
    wsRooms.getCell("D6").value = 3;
    wsRooms.getCell("E6").value = 500000;
    wsRooms.getCell("F6").value = 2;

    const preview = await service.previewImport("admin-1", "role-admin", {
      fileName: tpl.fileName,
      fileBase64: await workbookToBase64(wb),
    });

    expect(preview.payload.hotel.name).toBe("Khách sạn Mẫu Chuẩn");
    expect(preview.payload.accounts).toHaveLength(1);
    expect(preview.payload.accounts[0].email).toBe("owner.template@vietsage.vn");
    expect(preview.payload.roomRows).toHaveLength(1);
    expect(preview.summary.totalRooms).toBe(3);
    expect(preview.summary.errorCount).toBe(0);
    expect(preview.summary.canCommitAll).toBe(true);
  });

  it("normalizes whitespace/prefixes and splits multi-floor room rows per room number", async () => {
    expect(normalizeFloorValue("  Tầng  2, 3, 4,  5\u00a0")).toBe("2, 3, 4, 5");
    expect(expandDeclaredFloors("2, 3, 4,  5")).toEqual(["2", "3", "4", "5"]);
    expect(expandDeclaredFloors("2-5")).toEqual(["2", "3", "4", "5"]);

    const { service } = createMocks();
    const tpl = await service.generateTemplate("admin-1", "role-admin");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(tpl.base64, "base64") as unknown as ArrayBuffer);

    const wsHotel = wb.getWorksheet("1_CoSoLuuTru")!;
    wsHotel.getCell("B4").value = "TUTI APARTMENT";
    wsHotel.getCell("B6").value = "Đà Nẵng";

    const wsAccounts = wb.getWorksheet("2_TaiKhoan")!;
    wsAccounts.getCell("A6").value = "Chủ sở hữu";
    wsAccounts.getCell("B6").value = "Tuti Owner";
    wsAccounts.getCell("C6").value = "0909000112";
    wsAccounts.getCell("D6").value = "owner.tuti@vietsage.vn";

    const wsRooms = wb.getWorksheet("3_SoDoPhong")!;
    wsRooms.getCell("A6").value = "TuTi Blue – Suite Apartment";
    wsRooms.getCell("B6").value = "2, 3, 4,  5";
    wsRooms.getCell("C6").value = "203, 303, 403, 503";
    wsRooms.getCell("D6").value = 4;
    wsRooms.getCell("E6").value = 900000;

    const preview = await service.previewImport("admin-1", "role-admin", {
      fileName: tpl.fileName,
      fileBase64: await workbookToBase64(wb),
    });

    expect(preview.payload.roomRows[0].floor).toBe("2, 3, 4, 5");
    expect(preview.expandedRooms.map((r) => ({ room: r.roomNumber, floor: r.floor }))).toEqual([
      { room: "203", floor: "2" },
      { room: "303", floor: "3" },
      { room: "403", floor: "4" },
      { room: "503", floor: "5" },
    ]);
    expect(preview.issues.some((i) => i.code === "SPLIT_MULTI_FLOOR_ROW")).toBe(true);
    expect(preview.summary.errorCount).toBe(0);
    expect(preview.summary.canCommitAll).toBe(true);
  });
});
