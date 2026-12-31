import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { HotelInventoryExcelService } from "../application/hotel-inventory-excel.service";
import { HotelRevenueBookExcelService } from "../application/hotel-revenue-book-excel.service";

const HOTEL_ID = "hotel_test_1";
const TENANT_ID = "tenant_test_1";
const USER_ID = "user_test_1";
const ROLE_ID = "role_test_1";

function buildAccessMock(flags: {
  isSuperAdmin: boolean;
  isTenantOwner: boolean;
  permissions?: string[];
}) {
  return {
    resolveRoomScope: jest.fn().mockResolvedValue({
      hotel: {
        id: HOTEL_ID,
        tenantId: TENANT_ID,
        name: "Grand Saigon",
        timezone: "Asia/Ho_Chi_Minh",
      },
      allowedRoomId: null,
      allowedRoomIds: null,
    }),
    loadActorContext: jest.fn().mockResolvedValue({
      userId: USER_ID,
      roleCodes: new Set([
        flags.isSuperAdmin
          ? "SUPER_ADMIN"
          : flags.isTenantOwner
            ? "TENANT_OWNER"
            : "HOTEL_FRONTDESK",
      ]),
      baseRoleCodes: new Set(),
      tenantIds: new Set([TENANT_ID]),
      isSuperAdmin: flags.isSuperAdmin,
      isTenantOwner: flags.isTenantOwner,
      permissions: new Set(flags.permissions ?? ["hotel.billing.view", "hotel.billing.manage"]),
    }),
  };
}

async function workbookToBase64(wb: ExcelJS.Workbook): Promise<string> {
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return buf.toString("base64");
}

describe("HotelInventoryExcelService", () => {
  function createInventoryPrismaMock(overrides?: {
    items?: Array<Record<string, unknown>>;
    openingBalances?: Array<Record<string, unknown>>;
    transactions?: Array<Record<string, unknown>>;
  }) {
    const createdCategories: unknown[] = [];
    const createdItems: unknown[] = [];
    const upsertedOpenings: unknown[] = [];
    const createdTxs: unknown[] = [];
    const audits: unknown[] = [];

    const items = overrides?.items ?? [];
    const openingBalances = overrides?.openingBalances ?? [];
    const transactions = overrides?.transactions ?? [];

    const tx = {
      hotelInventoryCategory: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(({ data }) => {
          const rec = { id: `cat_${createdCategories.length + 1}`, name: data.name };
          createdCategories.push(data);
          return Promise.resolve(rec);
        }),
      },
      hotelInventoryItem: {
        findMany: jest.fn().mockResolvedValue(items),
        create: jest.fn().mockImplementation(({ data }) => {
          const rec = { id: `item_${createdItems.length + 1}`, code: data.code };
          createdItems.push(data);
          return Promise.resolve(rec);
        }),
        update: jest.fn().mockResolvedValue({ id: "item_1" }),
      },
      hotelInventoryOpeningBalance: {
        findUnique: jest.fn().mockImplementation(({ where }) => {
          const hit = openingBalances.find(
            (b) =>
              b.itemId === where.hotelId_itemId_periodMonth.itemId &&
              b.periodMonth === where.hotelId_itemId_periodMonth.periodMonth,
          );
          return Promise.resolve(hit ?? null);
        }),
        upsert: jest.fn().mockImplementation(({ create }) => {
          upsertedOpenings.push(create);
          return Promise.resolve({ id: `ob_${upsertedOpenings.length}` });
        }),
      },
      hotelInventoryTransaction: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }) => {
          createdTxs.push(data);
          return Promise.resolve({ id: `tx_${createdTxs.length}` });
        }),
      },
      auditLog: {
        create: jest.fn().mockImplementation(({ data }) => {
          audits.push(data);
          return Promise.resolve({ id: "audit_1" });
        }),
      },
    };

    const prisma = {
      hotelInventoryCategory: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      hotelInventoryItem: {
        findMany: jest.fn().mockResolvedValue(items),
      },
      hotelInventoryOpeningBalance: {
        findMany: jest.fn().mockResolvedValue(openingBalances),
      },
      hotelInventoryTransaction: {
        findMany: jest.fn().mockResolvedValue(transactions),
      },
      room: {
        findMany: jest.fn().mockResolvedValue([{ id: "room_101", roomNumber: "101" }]),
      },
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ fullName: "Chủ khách sạn", email: "owner@hotel.vn" }),
      },
      $transaction: jest
        .fn()
        .mockImplementation((cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };

    return { prisma, tx, createdCategories, createdItems, upsertedOpenings, createdTxs, audits };
  }

  it("blocks actor without hotel.billing.manage from downloading template, previewing, and committing", async () => {
    const { prisma } = createInventoryPrismaMock();
    const service = new HotelInventoryExcelService(
      prisma as never,
      buildAccessMock({
        isSuperAdmin: false,
        isTenantOwner: false,
        permissions: ["hotel.billing.view"],
      }) as never,
    );

    await expect(service.generateTemplate(USER_ID, ROLE_ID, HOTEL_ID)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      service.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
        fileName: "kho.xlsx",
        fileBase64: "UEsDBAo=",
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.commitImport(USER_ID, ROLE_ID, HOTEL_ID, {
        fileName: "kho.xlsx",
        fileBase64: "UEsDBAo=",
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it("allows HOTEL_FRONTDESK with hotel.billing.manage to generate Inventory Excel template", async () => {
    const { prisma } = createInventoryPrismaMock();
    const service = new HotelInventoryExcelService(
      prisma as never,
      buildAccessMock({ isSuperAdmin: false, isTenantOwner: false }) as never,
    );

    const tpl = await service.generateTemplate(USER_ID, ROLE_ID, HOTEL_ID, "2026-12");
    expect(tpl.fileName).toContain("mau_nhap_kho_2026-12");
  });

  it("allows TENANT_OWNER to round-trip template, commit atomically, and skip duplicates on re-import", async () => {
    const { prisma, createdCategories, createdItems, upsertedOpenings, createdTxs, audits } =
      createInventoryPrismaMock();
    const service = new HotelInventoryExcelService(
      prisma as never,
      buildAccessMock({ isSuperAdmin: false, isTenantOwner: true }) as never,
    );

    const tpl = await service.generateTemplate(USER_ID, ROLE_ID, HOTEL_ID, "2026-12");
    expect(tpl.fileName).toContain("mau_nhap_kho_2026-12");

    const preview = await service.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: tpl.fileName,
      fileBase64: tpl.base64,
    });
    expect(preview.detectedFormat).toBe("TEMPLATE");
    expect(preview.summary.errors).toBe(0);
    expect(preview.summary.itemsCreate).toBe(1);
    expect(preview.summary.openingBalancesUpsert).toBe(1);
    expect(preview.summary.transactionsCreate).toBe(1);

    const committed = await service.commitImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: tpl.fileName,
      fileBase64: tpl.base64,
    });
    expect(committed.summary.transactionsCreate).toBe(1);
    expect(createdCategories).toHaveLength(1);
    expect(createdItems).toHaveLength(1);
    expect(upsertedOpenings).toHaveLength(1);
    expect(createdTxs).toHaveLength(1);
    expect(audits).toHaveLength(1);

    // Re-importing the exact same file with that transaction already in DB skips it cleanly
    const existingItem = {
      id: "item_1",
      code: "NUOC_SUOI_500ML",
      name: "Nước suối Lavie 500ml",
      unit: "chai",
      category: "Minibar",
      categoryRef: { id: "cat_1", name: "Minibar" },
      defaultImportPrice: new Prisma.Decimal(5000),
      defaultExportPrice: new Prisma.Decimal(15000),
      minStockAlert: 24,
      isActive: true,
    };
    const existingTx = createdTxs[0] as Record<string, unknown>;
    const reimportMock = createInventoryPrismaMock({
      items: [existingItem],
      openingBalances: [
        {
          id: "ob_1",
          itemId: "item_1",
          periodMonth: "2026-12",
          openingQty: new Prisma.Decimal(48),
          openingAmount: new Prisma.Decimal(240000),
          isLocked: false,
        },
      ],
      transactions: [
        {
          id: "tx_1",
          itemId: "item_1",
          type: existingTx.type,
          recordDate: existingTx.recordDate,
          voucherNo: existingTx.voucherNo,
          description: existingTx.description,
          quantity: new Prisma.Decimal(Number(existingTx.quantity)),
          unitPrice: new Prisma.Decimal(Number(existingTx.unitPrice)),
          idempotencyKey: existingTx.idempotencyKey,
        },
      ],
    });
    const service2 = new HotelInventoryExcelService(
      reimportMock.prisma as never,
      buildAccessMock({ isSuperAdmin: false, isTenantOwner: true }) as never,
    );
    const rePreview = await service2.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: tpl.fileName,
      fileBase64: tpl.base64,
    });
    expect(rePreview.summary.errors).toBe(0);
    expect(rePreview.summary.transactionsCreate).toBe(0);
    expect(rePreview.summary.transactionsSkipped).toBe(1);
  });

  it("rejects imports targeting a locked inventory period", async () => {
    const lockedMock = createInventoryPrismaMock({
      items: [
        {
          id: "item_1",
          code: "NUOC_SUOI_500ML",
          name: "Nước suối Lavie 500ml",
          unit: "chai",
          category: "Minibar",
          categoryRef: { id: "cat_1", name: "Minibar" },
          defaultImportPrice: new Prisma.Decimal(5000),
          defaultExportPrice: new Prisma.Decimal(15000),
          minStockAlert: 24,
          isActive: true,
        },
      ],
      openingBalances: [
        {
          id: "ob_locked",
          itemId: "item_1",
          periodMonth: "2026-11",
          openingQty: new Prisma.Decimal(10),
          openingAmount: new Prisma.Decimal(50000),
          isLocked: true,
        },
      ],
    });

    const wb = new ExcelJS.Workbook();
    const txSheet = wb.addWorksheet("Phat_sinh_nhap_xuat");
    txSheet.addRow([
      "Ngày ghi sổ (*)",
      "Mã hàng (*)",
      "Loại phiếu (*)",
      "Số hiệu chứng từ",
      "Ngày chứng từ",
      "Số phòng",
      "Diễn giải (*)",
      "Số lượng (*)",
      "Đơn giá",
      "Ghi chú",
    ]);
    txSheet.addRow([
      "2026-11-15",
      "NUOC_SUOI_500ML",
      "IMPORT",
      "PN-09",
      "2026-11-15",
      "",
      "Nhập bổ sung",
      12,
      5000,
      "",
    ]);

    const fileBase64 = await workbookToBase64(wb);
    const service = new HotelInventoryExcelService(
      lockedMock.prisma as never,
      buildAccessMock({ isSuperAdmin: false, isTenantOwner: true }) as never,
    );

    const preview = await service.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: "locked.xlsx",
      fileBase64,
    });
    expect(preview.summary.errors).toBe(1);
    expect(preview.issues[0]?.code).toBe("PERIOD_LOCKED");

    await expect(
      service.commitImport(USER_ID, ROLE_ID, HOTEL_ID, {
        fileName: "locked.xlsx",
        fileBase64,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("auto-detects and parses VietSage S2d-HKD multi-sheet exported Excel files", async () => {
    const { prisma } = createInventoryPrismaMock();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Bia Tiger Lon");
    ws.addRow(["Khách sạn: Grand Saigon"]);
    ws.addRow(["Tên vật liệu/Hàng hóa: Bia Tiger Lon"]);
    ws.addRow(["Đơn vị tính: lon"]);
    ws.addRow(["Đơn vị tiền tệ: VND"]);
    ws.addRow(["Kỳ sổ: 01/11/2026 - 30/11/2026"]);
    ws.addRow([
      "STT",
      "Ngày, tháng ghi sổ",
      "Chứng từ - Số hiệu Nhập",
      "Chứng từ - Số hiệu Xuất",
      "Chứng từ - Ngày, tháng",
      "Diễn giải",
      "ĐVT",
      "Nhập - Số lượng",
      "Nhập - Đơn giá",
      "Nhập - Thành tiền",
      "Xuất - Số lượng",
      "Xuất - Đơn giá",
      "Xuất - Thành tiền",
      "Tồn - Số lượng",
      "Tồn - Thành tiền",
    ]);
    ws.addRow(["A", "B", "C", "D", "E", "G", "", "1", "2", "3=1x2", "4", "5", "6=4x5", "7", "8"]);
    ws.addRow(["", "", "", "", "", "Số dư đầu kỳ:", "lon", "", "", "", "", "", "", 20, 300000]);
    ws.addRow([
      1,
      "05/11/2026",
      "PN-01",
      "",
      "05/11/2026",
      "Nhập bia thùng",
      "lon",
      24,
      15000,
      360000,
      "",
      "",
      "",
      44,
      660000,
    ]);
    ws.addRow([
      2,
      "06/11/2026",
      "",
      "PX-01",
      "06/11/2026",
      "Xuất minibar phòng 101",
      "lon",
      "",
      "",
      "",
      4,
      35000,
      140000,
      40,
      600000,
    ]);
    ws.addRow([
      "",
      "",
      "",
      "",
      "",
      "Cộng phát sinh & Tồn cuối kỳ:",
      "lon",
      24,
      "",
      360000,
      4,
      "",
      140000,
      40,
      600000,
    ]);

    const service = new HotelInventoryExcelService(
      prisma as never,
      buildAccessMock({ isSuperAdmin: false, isTenantOwner: true }) as never,
    );

    const preview = await service.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: "phiếu_kho_Tháng_11_2026.xlsx",
      fileBase64: await workbookToBase64(wb),
    });
    expect(preview.detectedFormat).toBe("VIETSAGE_S2D_EXPORT");
    expect(preview.summary.errors).toBe(0);
    expect(preview.summary.itemsCreate).toBe(1);
    expect(preview.summary.openingBalancesUpsert).toBe(1);
    expect(preview.summary.transactionsCreate).toBe(2);
  });
});

describe("HotelRevenueBookExcelService", () => {
  function createRevenuePrismaMock(overrides?: {
    existingManual?: Array<Record<string, unknown>>;
    existingFolios?: Array<Record<string, unknown>>;
  }) {
    const createdEntries: unknown[] = [];
    const audits: unknown[] = [];

    const tx = {
      hotelRevenueEntry: {
        findUnique: jest.fn().mockResolvedValue(null),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockImplementation(({ data }) => {
          createdEntries.push(data);
          return Promise.resolve({ id: `rev_${createdEntries.length}` });
        }),
      },
      auditLog: {
        create: jest.fn().mockImplementation(({ data }) => {
          audits.push(data);
          return Promise.resolve({ id: "audit_rev_1" });
        }),
      },
    };

    const prisma = {
      room: {
        findMany: jest.fn().mockResolvedValue([
          { id: "room_101", roomNumber: "101" },
          { id: "room_201", roomNumber: "201" },
        ]),
      },
      hotelRevenueEntry: {
        findMany: jest.fn().mockResolvedValue(overrides?.existingManual ?? []),
      },
      folio: {
        findMany: jest.fn().mockResolvedValue(overrides?.existingFolios ?? []),
      },
      $transaction: jest
        .fn()
        .mockImplementation((cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };

    return { prisma, tx, createdEntries, audits };
  }

  it("blocks actor without hotel.billing.manage from Revenue Book Excel import", async () => {
    const { prisma } = createRevenuePrismaMock();
    const restrictedService = new HotelRevenueBookExcelService(
      prisma as never,
      buildAccessMock({
        isSuperAdmin: false,
        isTenantOwner: false,
        permissions: ["hotel.billing.view"],
      }) as never,
    );

    await expect(restrictedService.generateTemplate(USER_ID, ROLE_ID, HOTEL_ID)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      restrictedService.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
        fileName: "rev.xlsx",
        fileBase64: "UEsDBAo=",
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      restrictedService.commitImport(USER_ID, ROLE_ID, HOTEL_ID, {
        fileName: "rev.xlsx",
        fileBase64: "UEsDBAo=",
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it("blocks HOTEL_FRONTDESK even with hotel.billing.manage from Revenue Book Excel import", async () => {
    const { prisma } = createRevenuePrismaMock();
    const frontdeskService = new HotelRevenueBookExcelService(
      prisma as never,
      buildAccessMock({ isSuperAdmin: false, isTenantOwner: false }) as never,
    );

    await expect(frontdeskService.generateTemplate(USER_ID, ROLE_ID, HOTEL_ID)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      frontdeskService.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
        fileName: "rev.xlsx",
        fileBase64: "UEsDBAo=",
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      frontdeskService.commitImport(USER_ID, ROLE_ID, HOTEL_ID, {
        fileName: "rev.xlsx",
        fileBase64: "UEsDBAo=",
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it("allows TENANT_OWNER to generate template, preview, and commit Revenue Book Excel import", async () => {
    const { prisma, createdEntries, audits } = createRevenuePrismaMock();
    const tenantOwnerService = new HotelRevenueBookExcelService(
      prisma as never,
      buildAccessMock({ isSuperAdmin: false, isTenantOwner: true }) as never,
    );

    const tpl = await tenantOwnerService.generateTemplate(USER_ID, ROLE_ID, HOTEL_ID);
    const preview = await tenantOwnerService.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: tpl.fileName,
      fileBase64: tpl.base64,
    });
    expect(preview.detectedFormat).toBe("TEMPLATE");
    expect(preview.summary.errors).toBe(0);
    expect(preview.summary.create).toBe(1);

    const commit = await tenantOwnerService.commitImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: tpl.fileName,
      fileBase64: tpl.base64,
    });
    expect(commit.summary.create).toBe(1);
    expect(createdEntries).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });

  it("allows SUPER_ADMIN to round-trip Revenue template and writes only to HotelRevenueEntry without touching Folio", async () => {
    const { prisma, tx, createdEntries, audits } = createRevenuePrismaMock();
    const service = new HotelRevenueBookExcelService(
      prisma as never,
      buildAccessMock({ isSuperAdmin: true, isTenantOwner: false }) as never,
    );

    const tpl = await service.generateTemplate(USER_ID, ROLE_ID, HOTEL_ID);
    const preview = await service.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: tpl.fileName,
      fileBase64: tpl.base64,
    });
    expect(preview.detectedFormat).toBe("TEMPLATE");
    expect(preview.summary.errors).toBe(0);
    expect(preview.summary.create).toBe(1);
    expect(preview.summary.totalRevenueToAdd).toBe(850_000);
    expect(preview.summary.totalCollectedToAdd).toBe(850_000);
    expect(preview.summary.totalUnpaidToAdd).toBe(0);

    const commit = await service.commitImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: tpl.fileName,
      fileBase64: tpl.base64,
    });
    expect(commit.summary.create).toBe(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(createdEntries).toHaveLength(1);
    expect(audits).toHaveLength(1);

    // Re-importing in full-overwrite mode clears the date range and recreates without skipping
    const reimport = await service.commitImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: tpl.fileName,
      fileBase64: tpl.base64,
    });
    expect(reimport.summary.create).toBe(1);
    expect(reimport.summary.skipped).toBe(0);
    expect(tx.hotelRevenueEntry.deleteMany).toHaveBeenCalledTimes(2);
  });

  it("auto-detects VietSage Revenue Book export, splits multi-bucket rows, and skips rows already on PMS Folio", async () => {
    const { prisma } = createRevenuePrismaMock({
      existingFolios: [
        {
          id: "folio_1",
          room: { roomNumber: "101" },
          items: [
            {
              postedAt: new Date("2026-11-10T05:00:00.000Z"),
              totalSnapshot: new Prisma.Decimal(500_000),
            },
          ],
        },
      ],
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("So doanh thu");
    ws.addRow(["GRAND SAIGON"]);
    ws.addRow(["SỔ THEO DÕI DOANH THU THÁNG 11/2026"]);
    ws.addRow(["Từ 01/11/2026 đến 30/11/2026 · VND"]);
    ws.addRow(["Điều chỉnh công nợ không qua thu tiền"]);
    ws.addRow([
      "TT",
      "Ngày/Tháng",
      "Số phòng",
      "Số chứng từ (Hóa đơn/Phiếu thu)",
      "Diễn giải",
      "Doanh thu",
      "",
      "",
      "",
      "Khách hàng thanh toán",
      "",
      "",
      "",
      "Tổng tiền thanh toán",
      "Thanh toán khác",
      "KS trả lại",
      "Còn nợ",
      "Thu nợ tháng trước",
      "+ Cộng nợ tháng sau",
      "Khai báo",
      "Ghi chú",
    ]);
    ws.addRow([
      "",
      "",
      "",
      "",
      "",
      "Doanh thu Tiền phòng",
      "Minibar",
      "Doanh thu Dịch vụ khác",
      "Tổng doanh thu hằng ngày",
      "Ngày tháng thanh toán",
      "Số tiền",
      "",
      "",
    ]);
    ws.addRow(["", "", "", "", "", "", "", "", "", "", "Tiền mặt", "Chuyển khoản", ""]);
    ws.addRow(["", "", "", "", "", "", "", "", "", "", "", "Giờ CK", "Số tiền"]);
    // Row 9: Matches existing PMS Folio on 2026-11-10 room 101 500k -> MUST SKIP!
    ws.addRow([
      1,
      "10/11/2026",
      "101",
      "INV-101",
      "Phòng 101 · Nguyễn Văn A",
      500_000,
      0,
      0,
      500_000,
      "10/11/2026",
      500_000,
      "",
      0,
      500_000,
      0,
      "",
      0,
      0,
      0,
      "x",
      "",
    ]);
    // Row 10: Historical row with BOTH Room (600k) + Minibar (50k) -> creates 2 balanced entries
    ws.addRow([
      2,
      "11/11/2026",
      "201",
      "HD-201",
      "Phòng 201 · Trần Thị B",
      600_000,
      50_000,
      0,
      650_000,
      "11/11/2026",
      300_000,
      "14:30",
      350_000,
      650_000,
      0,
      "",
      0,
      0,
      0,
      "",
      "Khách đoàn",
    ]);
    // Subtotal & total rows -> MUST IGNORE
    ws.addRow(["Cộng ngày 11/11/2026", "", "", "", "", 600_000, 50_000, 0, 650_000]);
    ws.addRow(["TỔNG KỲ", "", "", "", "", 1_100_000, 50_000, 0, 1_150_000]);

    const service = new HotelRevenueBookExcelService(
      prisma as never,
      buildAccessMock({ isSuperAdmin: true, isTenantOwner: false }) as never,
    );

    const preview = await service.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: "so-doanh-thu-11-2026.xlsx",
      fileBase64: await workbookToBase64(wb),
    });

    expect(preview.detectedFormat).toBe("VIETSAGE_REVENUE_EXPORT");
    expect(preview.summary.errors).toBe(0);
    expect(preview.summary.pmsOverlapSkipped).toBe(1);
    expect(preview.summary.create).toBe(2);
    expect(preview.summary.totalRevenueToAdd).toBe(650_000);
    expect(preview.summary.totalCollectedToAdd).toBe(650_000);
    expect(preview.summary.totalUnpaidToAdd).toBe(0);
  });

  it("never turns breakfast folio rows or later reversals into manual revenue", async () => {
    const { prisma, createdEntries } = createRevenuePrismaMock();
    const service = new HotelRevenueBookExcelService(
      prisma as never,
      buildAccessMock({ isSuperAdmin: true, isTenantOwner: false }) as never,
    );
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("So doanh thu");
    ws.getRow(5).values = ["TT", "Ngày/Tháng", "Số phòng", "Số chứng từ", "Diễn giải"];
    ws.getRow(6).values = [
      "",
      "",
      "",
      "",
      "",
      "Doanh thu Tiền phòng",
      "Ăn sáng",
      "Doanh thu Dịch vụ khác",
    ];
    ws.getRow(9).values = [1, "10/11/2026", "101", "F-1", "Phòng 101", 500000, 80000, 0];
    ws.getRow(10).values = [2, "11/11/2026", "101", "F-1", "Phòng 101", 0, -80000, 12000];
    ws.getRow(11).values = [3, "11/11/2026", "201", "M-1", "Phòng 201", 0, 0, 42000];

    const result = await service.commitImport(USER_ID, ROLE_ID, HOTEL_ID, {
      fileName: "so-doanh-thu.xlsx",
      fileBase64: await workbookToBase64(wb),
    });

    expect(result.summary).toMatchObject({ skipped: 2, create: 1, totalRevenueToAdd: 42000 });
    expect(createdEntries).toHaveLength(1);
  });

  it("rejects non-zip/corrupted base64 files cleanly", async () => {
    const { prisma } = createRevenuePrismaMock();
    const service = new HotelRevenueBookExcelService(
      prisma as never,
      buildAccessMock({ isSuperAdmin: true, isTenantOwner: false }) as never,
    );

    await expect(
      service.previewImport(USER_ID, ROLE_ID, HOTEL_ID, {
        fileName: "fake.xlsx",
        fileBase64: Buffer.from("not-a-zip-file").toString("base64"),
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
