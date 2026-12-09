import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { resolveTimeZone, todayYmd, toYmd } from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import { roundInventoryMoney } from "../domain/hotel-inventory-ledger";
import {
  decodeExcelBase64,
  loadExcelWorkbook,
  MAX_EXCEL_ROWS,
  normalizeHeaderKey,
  parseFlexibleYmd,
  readCellNumber,
  readCellText,
  readCellYmd,
  sanitizeSafeExcelText,
  sha256Hex,
  XLSX_MIME_TYPE,
  type ExcelImportFileInput,
  type ReportExcelIssue,
  type ReportExcelTemplateResponse,
} from "../domain/report-excel-utils";
import type { InventoryTransactionType } from "../domain/schemas/hotel-inventory-ledger.schema";
import { HotelAccessService } from "./hotel-access.service";

const plainDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

function toAutoInventoryCode(name: string): string {
  const normalized = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return normalized || "MAT_HANG";
}

function normalizeNameKey(raw: string): string {
  return normalizeHeaderKey(raw);
}

function parseInventoryTxType(raw: string): InventoryTransactionType | null {
  const norm = normalizeHeaderKey(raw);
  if (!norm) return null;
  if (norm === "import" || norm === "nhap" || norm === "nhap kho" || norm === "nhap hang") {
    return "IMPORT";
  }
  if (
    norm === "export sale" ||
    norm === "export_sale" ||
    norm === "xuat ban" ||
    norm === "xuat" ||
    norm === "xuat kho" ||
    norm === "ban"
  ) {
    return "EXPORT_SALE";
  }
  if (
    norm === "export free" ||
    norm === "export_free" ||
    norm === "xuat tang" ||
    norm === "xuat mien phi" ||
    norm === "tang" ||
    norm === "mien phi" ||
    norm === "tieu hao"
  ) {
    return "EXPORT_FREE";
  }
  if (
    norm === "adjustment" ||
    norm === "dieu chinh" ||
    norm === "kiem ke" ||
    norm === "dieu chinh kho"
  ) {
    return "ADJUSTMENT";
  }
  return null;
}

interface ParsedInventoryItemRow {
  sheet: string;
  rowNumber: number;
  code: string;
  name: string;
  categoryName: string;
  unit: string;
  defaultImportPrice: number;
  defaultExportPrice: number;
  minStockAlert: number;
  openingPeriodMonth: string | null;
  openingQty: number | null;
  openingAmount: number | null;
}

interface ParsedInventoryTxRow {
  sheet: string;
  rowNumber: number;
  recordDate: string;
  itemCodeOrName: string;
  type: InventoryTransactionType;
  voucherNo: string | null;
  voucherDate: string | null;
  roomNumber: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  notes: string | null;
}

export type InventoryExcelDetectedFormat = "TEMPLATE" | "VIETSAGE_S2D_EXPORT";

export interface InventoryExcelPreviewRow {
  kind: "ITEM" | "OPENING_BALANCE" | "TRANSACTION";
  action: "create" | "update" | "skipped";
  sheet: string;
  rowNumber: number;
  itemCode: string;
  itemName: string;
  dateOrPeriod: string;
  typeLabel: string;
  quantity: number | null;
  amount: number | null;
  description: string;
}

export interface InventoryExcelImportSummary {
  create: number;
  update: number;
  skipped: number;
  errors: number;
  warnings: number;
  itemsCreate: number;
  itemsUpdate: number;
  openingBalancesUpsert: number;
  transactionsCreate: number;
  transactionsSkipped: number;
}

export interface InventoryExcelPreviewResponse {
  detectedFormat: InventoryExcelDetectedFormat;
  fileName: string;
  summary: InventoryExcelImportSummary;
  issues: ReportExcelIssue[];
  previewRows: InventoryExcelPreviewRow[];
  totalPreviewRows: number;
}

export interface InventoryExcelCommitResponse {
  detectedFormat: InventoryExcelDetectedFormat;
  fileName: string;
  summary: InventoryExcelImportSummary;
}

interface PlannedInventoryPlan {
  detectedFormat: InventoryExcelDetectedFormat;
  issues: ReportExcelIssue[];
  categoriesToCreate: string[];
  itemsToCreate: Array<{
    sheet: string;
    rowNumber: number;
    code: string;
    name: string;
    unit: string;
    categoryName: string;
    defaultImportPrice: number;
    defaultExportPrice: number;
    minStockAlert: number;
  }>;
  itemsToUpdate: Array<{
    sheet: string;
    rowNumber: number;
    id: string;
    code: string;
    name: string;
    unit: string;
    categoryName: string;
    defaultImportPrice: number;
    defaultExportPrice: number;
    minStockAlert: number;
  }>;
  openingBalancesToUpsert: Array<{
    sheet: string;
    rowNumber: number;
    itemKey: string;
    itemCode: string;
    itemName: string;
    periodMonth: string;
    openingQty: number;
    openingAmount: number;
    isUpdate: boolean;
  }>;
  transactionsToCreate: Array<{
    sheet: string;
    rowNumber: number;
    itemKey: string;
    itemCode: string;
    itemName: string;
    unit: string;
    type: InventoryTransactionType;
    recordDate: string;
    voucherNo: string | null;
    voucherDate: string | null;
    roomId: string | null;
    roomNumberSnapshot: string | null;
    description: string;
    quantity: number;
    unitPrice: number;
    totalAmount: number;
    notes: string | null;
    idempotencyKey: string;
  }>;
  previewRows: InventoryExcelPreviewRow[];
  summary: InventoryExcelImportSummary;
}

const PREVIEW_ROW_CAP = 200;

@Injectable()
export class HotelInventoryExcelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
  ) {}

  private async assertCanImport(userId: string, roleId: string, hotelId: string) {
    const scope = await this.access.resolveRoomScope(userId, roleId, hotelId);
    const actor = await this.access.loadActorContext(userId, roleId);
    if (!actor.isSuperAdmin && !actor.isTenantOwner) {
      throw new ForbiddenException(
        "Chỉ chủ khách sạn hoặc quản trị nền tảng mới có quyền nhập file Excel sổ xuất nhập kho.",
      );
    }
    return { scope, actor };
  }

  async generateTemplate(
    userId: string,
    roleId: string,
    hotelId: string,
    periodMonthInput?: string,
  ): Promise<ReportExcelTemplateResponse> {
    const { scope } = await this.assertCanImport(userId, roleId, hotelId);
    const timeZone = resolveTimeZone(scope.hotel.timezone);
    const today = todayYmd(timeZone);
    const periodMonth = periodMonthInput || today.slice(0, 7);

    const [categories, items, openingBalances, rooms] = await Promise.all([
      this.prisma.hotelInventoryCategory.findMany({
        where: { hotelId },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      }),
      this.prisma.hotelInventoryItem.findMany({
        where: { hotelId, isActive: true },
        include: { categoryRef: { select: { name: true } } },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      }),
      this.prisma.hotelInventoryOpeningBalance.findMany({
        where: { hotelId, periodMonth },
      }),
      this.prisma.room.findMany({
        where: { hotelId },
        select: { roomNumber: true },
        orderBy: { roomNumber: "asc" },
      }),
    ]);

    const openingMap = new Map(openingBalances.map((b) => [b.itemId, b]));
    const wb = new ExcelJS.Workbook();
    wb.creator = "VietSage PMS";
    wb.created = new Date();

    // Sheet 1: Danh mục mặt hàng & Tồn đầu kỳ
    const itemSheet = wb.addWorksheet("Danh_muc_Ton_dau_ky");
    itemSheet.columns = [
      { header: "Mã hàng", key: "code", width: 20 },
      { header: "Tên hàng hóa (*)", key: "name", width: 30 },
      { header: "Nhóm hàng", key: "category", width: 20 },
      { header: "Đơn vị tính (*)", key: "unit", width: 15 },
      { header: "Giá nhập mặc định", key: "defaultImportPrice", width: 20 },
      { header: "Giá bán mặc định", key: "defaultExportPrice", width: 20 },
      { header: "Cảnh báo tồn tối thiểu", key: "minStockAlert", width: 22 },
      { header: "Kỳ đầu kỳ (YYYY-MM)", key: "periodMonth", width: 20 },
      { header: "Tồn đầu kỳ (SL)", key: "openingQty", width: 16 },
      { header: "Tồn đầu kỳ (Thành tiền)", key: "openingAmount", width: 24 },
    ];
    this.styleHeaderRow(itemSheet.getRow(1));
    itemSheet.views = [{ state: "frozen", ySplit: 1 }];

    if (items.length > 0) {
      for (const item of items) {
        const bal = openingMap.get(item.id);
        itemSheet.addRow({
          code: item.code,
          name: sanitizeSafeExcelText(item.name),
          category: sanitizeSafeExcelText(item.categoryRef?.name ?? item.category ?? ""),
          unit: sanitizeSafeExcelText(item.unit),
          defaultImportPrice: Number(item.defaultImportPrice),
          defaultExportPrice: Number(item.defaultExportPrice),
          minStockAlert: item.minStockAlert,
          periodMonth,
          openingQty: bal ? Number(bal.openingQty) : 0,
          openingAmount: bal ? Number(bal.openingAmount) : 0,
        });
      }
    } else {
      itemSheet.addRow({
        code: "NUOC_SUOI_500ML",
        name: "Nước suối Lavie 500ml",
        category: categories[0]?.name ?? "Minibar",
        unit: "chai",
        defaultImportPrice: 5000,
        defaultExportPrice: 15000,
        minStockAlert: 24,
        periodMonth,
        openingQty: 48,
        openingAmount: 240000,
      });
    }

    // Sheet 2: Phát sinh nhập - xuất kho
    const txSheet = wb.addWorksheet("Phat_sinh_nhap_xuat");
    txSheet.columns = [
      { header: "Ngày ghi sổ (*)", key: "recordDate", width: 16 },
      { header: "Mã hàng (*)", key: "itemCode", width: 22 },
      { header: "Loại phiếu (*)", key: "type", width: 18 },
      { header: "Số hiệu chứng từ", key: "voucherNo", width: 18 },
      { header: "Ngày chứng từ", key: "voucherDate", width: 16 },
      { header: "Số phòng", key: "roomNumber", width: 14 },
      { header: "Diễn giải (*)", key: "description", width: 34 },
      { header: "Số lượng (*)", key: "quantity", width: 14 },
      { header: "Đơn giá", key: "unitPrice", width: 16 },
      { header: "Ghi chú", key: "notes", width: 28 },
    ];
    this.styleHeaderRow(txSheet.getRow(1));
    txSheet.views = [{ state: "frozen", ySplit: 1 }];

    const sampleItemCode = items[0]?.code ?? "NUOC_SUOI_500ML";
    const sampleImportPrice = items[0] ? Number(items[0].defaultImportPrice) : 5000;
    txSheet.addRow({
      recordDate: today,
      itemCode: sampleItemCode,
      type: "IMPORT",
      voucherNo: "PN-001",
      voucherDate: today,
      roomNumber: "",
      description: "Nhập hàng bổ sung đầu tháng",
      quantity: 24,
      unitPrice: sampleImportPrice,
      notes: "",
    });

    for (let rowIdx = 2; rowIdx <= 200; rowIdx += 1) {
      txSheet.getCell(`C${rowIdx}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: ['"IMPORT,EXPORT_SALE,EXPORT_FREE,ADJUSTMENT"'],
      };
    }

    // Sheet 3: Hướng dẫn & danh sách tham chiếu
    const guideSheet = wb.addWorksheet("Huong_dan");
    guideSheet.columns = [
      { header: "Mục", key: "topic", width: 28 },
      { header: "Hướng dẫn sử dụng", key: "detail", width: 80 },
    ];
    this.styleHeaderRow(guideSheet.getRow(1));
    const guideRows = [
      [
        "Cấu trúc file mẫu",
        "Sheet 1 (Danh_muc_Ton_dau_ky) dùng để thêm/cập nhật mặt hàng và tồn đầu kỳ. Sheet 2 (Phat_sinh_nhap_xuat) dùng để nạp các phiếu nhập/xuất kho.",
      ],
      [
        "Tương thích file xuất cũ",
        "Hệ thống cũng hỗ trợ nạp trực tiếp file Excel xuất từ nút Xuất Excel Sổ xuất nhập kho (mẫu S2d-HKD nhiều sheet).",
      ],
      [
        "Loại phiếu hợp lệ",
        "IMPORT (Nhập kho), EXPORT_SALE (Xuất bán), EXPORT_FREE (Xuất tặng/tiêu hao, đơn giá = 0), ADJUSTMENT (Điều chỉnh kho).",
      ],
      [
        "Định dạng ngày",
        "Hỗ trợ YYYY-MM-DD (VD: 2026-12-09) hoặc DD/MM/YYYY (VD: 09/12/2026).",
      ],
      [
        "Chống nạp trùng & khóa kỳ",
        "Các dòng giao dịch trùng hoàn toàn sẽ tự động bỏ qua. Kỳ sổ đã khóa không cho phép ghi đè hoặc thêm phát sinh.",
      ],
      [
        "Danh sách số phòng hiện có",
        rooms.length > 0 ? rooms.map((r) => r.roomNumber).join(", ") : "Chưa có phòng nào.",
      ],
    ];
    for (const [topic, detail] of guideRows) {
      guideSheet.addRow({ topic, detail });
    }

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const safeHotel =
      scope.hotel.name
        .trim()
        .replace(/[\\/:*?"<>|]+/g, "")
        .replace(/\s+/g, "_") || "Khach_san";

    return {
      fileName: `mau_nhap_kho_${periodMonth}_${safeHotel}.xlsx`,
      mimeType: XLSX_MIME_TYPE,
      base64: buffer.toString("base64"),
    };
  }

  async previewImport(
    userId: string,
    roleId: string,
    hotelId: string,
    input: ExcelImportFileInput,
  ): Promise<InventoryExcelPreviewResponse> {
    const { scope } = await this.assertCanImport(userId, roleId, hotelId);
    const timeZone = resolveTimeZone(scope.hotel.timezone);
    const plan = await this.buildImportPlan(hotelId, timeZone, input);
    return {
      detectedFormat: plan.detectedFormat,
      fileName: input.fileName,
      summary: plan.summary,
      issues: plan.issues,
      previewRows: plan.previewRows.slice(0, PREVIEW_ROW_CAP),
      totalPreviewRows: plan.previewRows.length,
    };
  }

  async commitImport(
    userId: string,
    roleId: string,
    hotelId: string,
    input: ExcelImportFileInput,
  ): Promise<InventoryExcelCommitResponse> {
    const { scope } = await this.assertCanImport(userId, roleId, hotelId);
    const timeZone = resolveTimeZone(scope.hotel.timezone);
    const plan = await this.buildImportPlan(hotelId, timeZone, input);

    if (plan.summary.errors > 0) {
      throw new BadRequestException(
        `File Excel có ${plan.summary.errors} lỗi cần sửa trước khi nhập kho. Vui lòng kiểm tra bảng xem trước.`,
      );
    }

    const actionable =
      plan.itemsToCreate.length +
      plan.itemsToUpdate.length +
      plan.openingBalancesToUpsert.length +
      plan.transactionsToCreate.length;

    if (actionable === 0) {
      return {
        detectedFormat: plan.detectedFormat,
        fileName: input.fileName,
        summary: plan.summary,
      };
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, email: true },
    });
    const actorName = user?.fullName || user?.email || null;

    await this.prisma.$transaction(
      async (tx) => {
        const categoryIdByNorm = new Map<string, { id: string; name: string }>();
        const existingCategories = await tx.hotelInventoryCategory.findMany({
          where: { hotelId },
          select: { id: true, name: true },
        });
        for (const cat of existingCategories) {
          categoryIdByNorm.set(normalizeNameKey(cat.name), cat);
        }

        for (const catName of plan.categoriesToCreate) {
          const norm = normalizeNameKey(catName);
          if (categoryIdByNorm.has(norm)) continue;
          const createdCat = await tx.hotelInventoryCategory.create({
            data: { hotelId, name: catName, sortOrder: categoryIdByNorm.size },
            select: { id: true, name: true },
          });
          categoryIdByNorm.set(norm, createdCat);
        }

        const itemIdByKey = new Map<string, string>();
        const existingItems = await tx.hotelInventoryItem.findMany({
          where: { hotelId },
          select: { id: true, code: true },
        });
        for (const item of existingItems) {
          itemIdByKey.set(item.code.toUpperCase(), item.id);
        }

        for (const item of plan.itemsToCreate) {
          const cat = item.categoryName
            ? categoryIdByNorm.get(normalizeNameKey(item.categoryName))
            : undefined;
          const created = await tx.hotelInventoryItem.create({
            data: {
              hotelId,
              code: item.code,
              name: item.name,
              unit: item.unit,
              categoryId: cat?.id ?? null,
              category: cat?.name ?? item.categoryName,
              defaultImportPrice: item.defaultImportPrice,
              defaultExportPrice: item.defaultExportPrice,
              minStockAlert: item.minStockAlert,
              sortOrder: itemIdByKey.size,
            },
            select: { id: true, code: true },
          });
          itemIdByKey.set(created.code.toUpperCase(), created.id);
        }

        for (const item of plan.itemsToUpdate) {
          const cat = item.categoryName
            ? categoryIdByNorm.get(normalizeNameKey(item.categoryName))
            : undefined;
          await tx.hotelInventoryItem.update({
            where: { id_hotelId: { id: item.id, hotelId } },
            data: {
              name: item.name,
              unit: item.unit,
              ...(item.categoryName
                ? { categoryId: cat?.id ?? null, category: cat?.name ?? item.categoryName }
                : {}),
              defaultImportPrice: item.defaultImportPrice,
              defaultExportPrice: item.defaultExportPrice,
              minStockAlert: item.minStockAlert,
              isActive: true,
            },
          });
          itemIdByKey.set(item.code.toUpperCase(), item.id);
        }

        for (const ob of plan.openingBalancesToUpsert) {
          const itemId = itemIdByKey.get(ob.itemKey);
          if (!itemId) continue;
          const existingOb = await tx.hotelInventoryOpeningBalance.findUnique({
            where: {
              hotelId_itemId_periodMonth: {
                hotelId,
                itemId,
                periodMonth: ob.periodMonth,
              },
            },
            select: { isLocked: true },
          });
          if (existingOb?.isLocked) {
            throw new ForbiddenException(
              `Kỳ sổ ${ob.periodMonth} của mặt hàng "${ob.itemName}" đã bị khóa.`,
            );
          }
          await tx.hotelInventoryOpeningBalance.upsert({
            where: {
              hotelId_itemId_periodMonth: {
                hotelId,
                itemId,
                periodMonth: ob.periodMonth,
              },
            },
            create: {
              hotelId,
              itemId,
              periodMonth: ob.periodMonth,
              openingQty: roundInventoryMoney(ob.openingQty),
              openingAmount: roundInventoryMoney(ob.openingAmount),
              isLocked: false,
              updatedByUserId: userId,
            },
            update: {
              openingQty: roundInventoryMoney(ob.openingQty),
              openingAmount: roundInventoryMoney(ob.openingAmount),
              updatedByUserId: userId,
            },
          });
        }

        for (const row of plan.transactionsToCreate) {
          const itemId = itemIdByKey.get(row.itemKey);
          if (!itemId) continue;
          const existingTx = await tx.hotelInventoryTransaction.findUnique({
            where: {
              hotelId_idempotencyKey: { hotelId, idempotencyKey: row.idempotencyKey },
            },
            select: { id: true },
          });
          if (existingTx) continue;

          await tx.hotelInventoryTransaction.create({
            data: {
              hotelId,
              itemId,
              type: row.type,
              recordDate: plainDate(row.recordDate),
              voucherNo: row.voucherNo,
              voucherDate: row.voucherDate ? plainDate(row.voucherDate) : null,
              roomId: row.roomId,
              roomNumberSnapshot: row.roomNumberSnapshot,
              description: row.description,
              unitSnapshot: row.unit,
              quantity: roundInventoryMoney(row.quantity),
              unitPrice: roundInventoryMoney(row.unitPrice),
              totalAmount: roundInventoryMoney(row.totalAmount),
              notes: row.notes,
              idempotencyKey: row.idempotencyKey,
              createdByUserId: userId,
              createdByName: actorName,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: userId,
            tenantId: scope.hotel.tenantId,
            entityType: "HotelInventoryLedger",
            entityId: hotelId,
            action: "HOTEL_INVENTORY_EXCEL_IMPORTED",
            metadata: {
              hotelId,
              fileName: input.fileName,
              detectedFormat: plan.detectedFormat,
              summary: plan.summary,
            } as unknown as Prisma.InputJsonObject,
          },
        });
      },
      { timeout: 30_000 },
    );

    return {
      detectedFormat: plan.detectedFormat,
      fileName: input.fileName,
      summary: plan.summary,
    };
  }

  private styleHeaderRow(row: ExcelJS.Row) {
    row.font = { bold: true, size: 11 };
    row.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    row.height = 28;
    row.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE2E8F0" },
      };
      cell.border = {
        top: { style: "thin", color: { argb: "FFCBD5E1" } },
        bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
        left: { style: "thin", color: { argb: "FFCBD5E1" } },
        right: { style: "thin", color: { argb: "FFCBD5E1" } },
      };
    });
  }

  private async buildImportPlan(
    hotelId: string,
    timeZone: string,
    input: ExcelImportFileInput,
  ): Promise<PlannedInventoryPlan> {
    const buffer = decodeExcelBase64(input.fileBase64);
    const workbook = await loadExcelWorkbook(buffer);
    const defaultMonth = todayYmd(timeZone).slice(0, 7);

    const issues: ReportExcelIssue[] = [];
    const parsedItems: ParsedInventoryItemRow[] = [];
    const parsedTxs: ParsedInventoryTxRow[] = [];
    let detectedFormat: InventoryExcelDetectedFormat = "TEMPLATE";

    const s2dSheets = workbook.worksheets.filter((ws) => this.isS2dExportSheet(ws));
    if (s2dSheets.length > 0 && !this.findTemplateSheets(workbook).hasTemplate) {
      detectedFormat = "VIETSAGE_S2D_EXPORT";
      let totalRows = 0;
      for (const ws of s2dSheets) {
        totalRows = this.parseS2dSheet(
          ws,
          defaultMonth,
          parsedItems,
          parsedTxs,
          issues,
          totalRows,
        );
      }
    } else {
      const tpl = this.findTemplateSheets(workbook);
      if (!tpl.itemSheet && !tpl.txSheet) {
        throw new BadRequestException(
          "Không nhận diện được cấu trúc file Excel sổ kho. Vui lòng dùng File mẫu nhập kho hoặc file Xuất Excel Sổ xuất nhập kho (S2d-HKD).",
        );
      }
      detectedFormat = "TEMPLATE";
      let totalRows = 0;
      if (tpl.itemSheet) {
        totalRows = this.parseTemplateItemSheet(
          tpl.itemSheet,
          defaultMonth,
          parsedItems,
          issues,
          totalRows,
        );
      }
      if (tpl.txSheet) {
        totalRows = this.parseTemplateTxSheet(tpl.txSheet, parsedTxs, issues, totalRows);
      }
    }

    if (parsedItems.length === 0 && parsedTxs.length === 0 && issues.length === 0) {
      issues.push({
        severity: "error",
        sheet: workbook.worksheets[0]?.name ?? "Sheet1",
        code: "EMPTY_WORKBOOK",
        message: "File Excel không có dòng dữ liệu mặt hàng hoặc phát sinh nhập xuất nào.",
      });
    }

    const [existingCategories, existingItems, rooms, openingBalances, existingTxs] =
      await Promise.all([
        this.prisma.hotelInventoryCategory.findMany({
          where: { hotelId },
          select: { id: true, name: true },
        }),
        this.prisma.hotelInventoryItem.findMany({
          where: { hotelId },
          include: { categoryRef: { select: { id: true, name: true } } },
        }),
        this.prisma.room.findMany({
          where: { hotelId },
          select: { id: true, roomNumber: true },
        }),
        this.prisma.hotelInventoryOpeningBalance.findMany({
          where: { hotelId },
        }),
        this.prisma.hotelInventoryTransaction.findMany({
          where: { hotelId, voidedAt: null },
          select: {
            id: true,
            itemId: true,
            type: true,
            recordDate: true,
            voucherNo: true,
            description: true,
            quantity: true,
            unitPrice: true,
            idempotencyKey: true,
          },
        }),
      ]);

    const existingCatNorms = new Set(existingCategories.map((c) => normalizeNameKey(c.name)));
    const categoriesToCreateSet = new Map<string, string>();

    const itemByCode = new Map(existingItems.map((i) => [i.code.toUpperCase(), i]));
    const itemByNameNorm = new Map(existingItems.map((i) => [normalizeNameKey(i.name), i]));
    const roomByNumber = new Map(rooms.map((r) => [r.roomNumber.trim().toLowerCase(), r]));
    const openingByKey = new Map(
      openingBalances.map((b) => [`${b.itemId}:${b.periodMonth}`, b]),
    );
    const existingIdemKeys = new Set(existingTxs.map((t) => t.idempotencyKey));
    const existingTxFingerprints = new Map<string, number>();
    for (const tx of existingTxs) {
      const fp = this.buildInventoryTxFingerprint(
        tx.itemId,
        tx.type,
        toYmd(tx.recordDate, "UTC"),
        tx.voucherNo ?? "",
        tx.description,
        Number(tx.quantity),
        Number(tx.unitPrice),
      );
      existingTxFingerprints.set(fp, (existingTxFingerprints.get(fp) ?? 0) + 1);
    }

    // Track virtual items (existing + newly created in this workbook)
    const resolvedItemsByCode = new Map<
      string,
      {
        id: string | null;
        code: string;
        name: string;
        unit: string;
        defaultImportPrice: number;
      }
    >();
    const resolvedItemsByName = new Map<string, string>();

    for (const item of existingItems) {
      const codeKey = item.code.toUpperCase();
      resolvedItemsByCode.set(codeKey, {
        id: item.id,
        code: item.code,
        name: item.name,
        unit: item.unit,
        defaultImportPrice: Number(item.defaultImportPrice),
      });
      resolvedItemsByName.set(normalizeNameKey(item.name), codeKey);
    }

    const itemsToCreate: PlannedInventoryPlan["itemsToCreate"] = [];
    const itemsToUpdate: PlannedInventoryPlan["itemsToUpdate"] = [];
    const openingBalancesToUpsert: PlannedInventoryPlan["openingBalancesToUpsert"] = [];
    const transactionsToCreate: PlannedInventoryPlan["transactionsToCreate"] = [];
    const previewRows: InventoryExcelPreviewRow[] = [];

    const seenItemCodesInFile = new Set<string>();
    let itemsSkipped = 0;
    let openingSkipped = 0;

    for (const row of parsedItems) {
      const normalizedCode = row.code
        ? row.code.trim().toUpperCase().replace(/\s+/g, "_")
        : toAutoInventoryCode(row.name);
      const nameNorm = normalizeNameKey(row.name);

      const matched =
        itemByCode.get(normalizedCode) ?? itemByNameNorm.get(nameNorm) ?? null;
      const effectiveCode = matched ? matched.code.toUpperCase() : normalizedCode;

      if (seenItemCodesInFile.has(effectiveCode)) {
        issues.push({
          severity: "warning",
          sheet: row.sheet,
          row: row.rowNumber,
          column: "Mã hàng",
          code: "DUPLICATE_ITEM_IN_FILE",
          message: `Mặt hàng "${row.name}" (${effectiveCode}) xuất hiện lặp lại trong file, hệ thống chỉ lấy dòng đầu tiên.`,
        });
        itemsSkipped += 1;
        continue;
      }
      seenItemCodesInFile.add(effectiveCode);

      if (row.categoryName) {
        const catNorm = normalizeNameKey(row.categoryName);
        if (!existingCatNorms.has(catNorm) && !categoriesToCreateSet.has(catNorm)) {
          categoriesToCreateSet.set(catNorm, row.categoryName);
        }
      }

      if (!matched) {
        itemsToCreate.push({
          sheet: row.sheet,
          rowNumber: row.rowNumber,
          code: effectiveCode,
          name: row.name,
          unit: row.unit,
          categoryName: row.categoryName,
          defaultImportPrice: row.defaultImportPrice,
          defaultExportPrice: row.defaultExportPrice,
          minStockAlert: row.minStockAlert,
        });
        resolvedItemsByCode.set(effectiveCode, {
          id: null,
          code: effectiveCode,
          name: row.name,
          unit: row.unit,
          defaultImportPrice: row.defaultImportPrice,
        });
        resolvedItemsByName.set(nameNorm, effectiveCode);
        previewRows.push({
          kind: "ITEM",
          action: "create",
          sheet: row.sheet,
          rowNumber: row.rowNumber,
          itemCode: effectiveCode,
          itemName: row.name,
          dateOrPeriod: row.openingPeriodMonth ?? defaultMonth,
          typeLabel: "Tạo mặt hàng mới",
          quantity: null,
          amount: row.defaultImportPrice > 0 ? row.defaultImportPrice : null,
          description: `ĐVT: ${row.unit}${row.categoryName ? ` · Nhóm: ${row.categoryName}` : ""}`,
        });
      } else {
        const nextCategory = row.categoryName || matched.categoryRef?.name || matched.category;
        const nextImportPrice =
          detectedFormat === "VIETSAGE_S2D_EXPORT"
            ? Number(matched.defaultImportPrice)
            : row.defaultImportPrice;
        const nextExportPrice =
          detectedFormat === "VIETSAGE_S2D_EXPORT"
            ? Number(matched.defaultExportPrice)
            : row.defaultExportPrice;
        const nextMinAlert =
          detectedFormat === "VIETSAGE_S2D_EXPORT"
            ? matched.minStockAlert
            : row.minStockAlert;

        const changed =
          matched.name !== row.name ||
          matched.unit !== row.unit ||
          (matched.categoryRef?.name ?? matched.category) !== nextCategory ||
          Number(matched.defaultImportPrice) !== nextImportPrice ||
          Number(matched.defaultExportPrice) !== nextExportPrice ||
          matched.minStockAlert !== nextMinAlert ||
          !matched.isActive;

        if (changed) {
          itemsToUpdate.push({
            sheet: row.sheet,
            rowNumber: row.rowNumber,
            id: matched.id,
            code: effectiveCode,
            name: row.name,
            unit: row.unit,
            categoryName: nextCategory,
            defaultImportPrice: nextImportPrice,
            defaultExportPrice: nextExportPrice,
            minStockAlert: nextMinAlert,
          });
          previewRows.push({
            kind: "ITEM",
            action: "update",
            sheet: row.sheet,
            rowNumber: row.rowNumber,
            itemCode: effectiveCode,
            itemName: row.name,
            dateOrPeriod: row.openingPeriodMonth ?? defaultMonth,
            typeLabel: "Cập nhật mặt hàng",
            quantity: null,
            amount: nextImportPrice > 0 ? nextImportPrice : null,
            description: `ĐVT: ${row.unit}`,
          });
        } else {
          itemsSkipped += 1;
        }
      }

      if (
        row.openingPeriodMonth &&
        row.openingQty !== null &&
        row.openingAmount !== null
      ) {
        const existingOb = matched
          ? openingByKey.get(`${matched.id}:${row.openingPeriodMonth}`)
          : undefined;
        if (existingOb?.isLocked) {
          issues.push({
            severity: "error",
            sheet: row.sheet,
            row: row.rowNumber,
            column: "Kỳ đầu kỳ",
            code: "PERIOD_LOCKED",
            message: `Kỳ sổ ${row.openingPeriodMonth} của mặt hàng "${row.name}" đã khóa. Không thể cập nhật tồn đầu kỳ.`,
          });
        } else {
          const unchangedOb =
            existingOb &&
            roundInventoryMoney(Number(existingOb.openingQty)) ===
              roundInventoryMoney(row.openingQty) &&
            roundInventoryMoney(Number(existingOb.openingAmount)) ===
              roundInventoryMoney(row.openingAmount);
          if (unchangedOb) {
            openingSkipped += 1;
          } else if (row.openingQty > 0 || row.openingAmount > 0 || existingOb) {
            openingBalancesToUpsert.push({
              sheet: row.sheet,
              rowNumber: row.rowNumber,
              itemKey: effectiveCode,
              itemCode: effectiveCode,
              itemName: row.name,
              periodMonth: row.openingPeriodMonth,
              openingQty: roundInventoryMoney(row.openingQty),
              openingAmount: roundInventoryMoney(row.openingAmount),
              isUpdate: Boolean(existingOb),
            });
            previewRows.push({
              kind: "OPENING_BALANCE",
              action: existingOb ? "update" : "create",
              sheet: row.sheet,
              rowNumber: row.rowNumber,
              itemCode: effectiveCode,
              itemName: row.name,
              dateOrPeriod: row.openingPeriodMonth,
              typeLabel: "Tồn đầu kỳ",
              quantity: roundInventoryMoney(row.openingQty),
              amount: roundInventoryMoney(row.openingAmount),
              description: `Số dư đầu kỳ tháng ${row.openingPeriodMonth}`,
            });
          }
        }
      }
    }

    // Track occurrences inside the same uploaded file for identical transactions
    const fileTxOccurrences = new Map<string, number>();
    const consumedExistingFp = new Map<string, number>();
    let transactionsSkipped = 0;

    for (const tx of parsedTxs) {
      const codeLookup = tx.itemCodeOrName.trim().toUpperCase().replace(/\s+/g, "_");
      const nameLookup = normalizeNameKey(tx.itemCodeOrName);
      const resolvedCode = resolvedItemsByCode.has(codeLookup)
        ? codeLookup
        : resolvedItemsByName.get(nameLookup);
      const resolvedItem = resolvedCode ? resolvedItemsByCode.get(resolvedCode) : undefined;

      if (!resolvedItem || !resolvedCode) {
        issues.push({
          severity: "error",
          sheet: tx.sheet,
          row: tx.rowNumber,
          column: "Mã hàng",
          code: "ITEM_NOT_FOUND",
          message: `Không tìm thấy mặt hàng "${tx.itemCodeOrName}". Vui lòng khai báo ở sheet Danh_muc_Ton_dau_ky trước.`,
        });
        continue;
      }

      const periodMonth = tx.recordDate.slice(0, 7);
      if (resolvedItem.id) {
        const ob = openingByKey.get(`${resolvedItem.id}:${periodMonth}`);
        if (ob?.isLocked) {
          issues.push({
            severity: "error",
            sheet: tx.sheet,
            row: tx.rowNumber,
            column: "Ngày ghi sổ",
            code: "PERIOD_LOCKED",
            message: `Kỳ sổ ${periodMonth} của mặt hàng "${resolvedItem.name}" đã khóa. Không thể nạp phát sinh ngày ${tx.recordDate}.`,
          });
          continue;
        }
      }

      let roomId: string | null = null;
      let roomNumberSnapshot: string | null = null;
      if (tx.roomNumber) {
        const room = roomByNumber.get(tx.roomNumber.trim().toLowerCase());
        if (!room) {
          issues.push({
            severity: "error",
            sheet: tx.sheet,
            row: tx.rowNumber,
            column: "Số phòng",
            code: "ROOM_NOT_FOUND",
            message: `Không tìm thấy phòng "${tx.roomNumber}" trong khách sạn.`,
          });
          continue;
        }
        roomId = room.id;
        roomNumberSnapshot = room.roomNumber;
      }

      const effectiveUnitPrice =
        tx.type === "EXPORT_FREE" ? 0 : roundInventoryMoney(tx.unitPrice);
      const totalAmount = roundInventoryMoney(tx.quantity * effectiveUnitPrice);

      const baseTupleKey = [
        resolvedCode,
        tx.type,
        tx.recordDate,
        tx.voucherNo ?? "",
        roomNumberSnapshot ?? "",
        tx.description,
        roundInventoryMoney(tx.quantity),
        effectiveUnitPrice,
      ].join("|");
      const occ = (fileTxOccurrences.get(baseTupleKey) ?? 0) + 1;
      fileTxOccurrences.set(baseTupleKey, occ);

      const idempotencyKey = `excel-inv-v1:${sha256Hex([hotelId, baseTupleKey, occ]).slice(0, 48)}`;

      // Check duplicate via idempotencyKey OR existing identical non-voided transaction
      let isDuplicate = existingIdemKeys.has(idempotencyKey);
      if (!isDuplicate && resolvedItem.id) {
        const fp = this.buildInventoryTxFingerprint(
          resolvedItem.id,
          tx.type,
          tx.recordDate,
          tx.voucherNo ?? "",
          tx.description,
          roundInventoryMoney(tx.quantity),
          effectiveUnitPrice,
        );
        const existingCount = existingTxFingerprints.get(fp) ?? 0;
        const usedCount = consumedExistingFp.get(fp) ?? 0;
        if (usedCount < existingCount) {
          consumedExistingFp.set(fp, usedCount + 1);
          isDuplicate = true;
        }
      }

      if (isDuplicate) {
        transactionsSkipped += 1;
        previewRows.push({
          kind: "TRANSACTION",
          action: "skipped",
          sheet: tx.sheet,
          rowNumber: tx.rowNumber,
          itemCode: resolvedItem.code,
          itemName: resolvedItem.name,
          dateOrPeriod: tx.recordDate,
          typeLabel: this.txTypeLabel(tx.type),
          quantity: roundInventoryMoney(tx.quantity),
          amount: totalAmount,
          description: `${tx.description} (đã tồn tại — bỏ qua)`,
        });
        continue;
      }

      transactionsToCreate.push({
        sheet: tx.sheet,
        rowNumber: tx.rowNumber,
        itemKey: resolvedCode,
        itemCode: resolvedItem.code,
        itemName: resolvedItem.name,
        unit: resolvedItem.unit,
        type: tx.type,
        recordDate: tx.recordDate,
        voucherNo: tx.voucherNo,
        voucherDate: tx.voucherDate,
        roomId,
        roomNumberSnapshot,
        description: tx.description,
        quantity: roundInventoryMoney(tx.quantity),
        unitPrice: effectiveUnitPrice,
        totalAmount,
        notes: tx.notes,
        idempotencyKey,
      });

      previewRows.push({
        kind: "TRANSACTION",
        action: "create",
        sheet: tx.sheet,
        rowNumber: tx.rowNumber,
        itemCode: resolvedItem.code,
        itemName: resolvedItem.name,
        dateOrPeriod: tx.recordDate,
        typeLabel: this.txTypeLabel(tx.type),
        quantity: roundInventoryMoney(tx.quantity),
        amount: totalAmount,
        description: tx.description,
      });
    }

    const errors = issues.filter((i) => i.severity === "error").length;
    const warnings = issues.filter((i) => i.severity === "warning").length;
    const createCount =
      itemsToCreate.length +
      openingBalancesToUpsert.filter((o) => !o.isUpdate).length +
      transactionsToCreate.length;
    const updateCount =
      itemsToUpdate.length + openingBalancesToUpsert.filter((o) => o.isUpdate).length;

    return {
      detectedFormat,
      issues,
      categoriesToCreate: [...categoriesToCreateSet.values()],
      itemsToCreate,
      itemsToUpdate,
      openingBalancesToUpsert,
      transactionsToCreate,
      previewRows,
      summary: {
        create: createCount,
        update: updateCount,
        skipped: itemsSkipped + openingSkipped + transactionsSkipped,
        errors,
        warnings,
        itemsCreate: itemsToCreate.length,
        itemsUpdate: itemsToUpdate.length,
        openingBalancesUpsert: openingBalancesToUpsert.length,
        transactionsCreate: transactionsToCreate.length,
        transactionsSkipped,
      },
    };
  }

  private buildInventoryTxFingerprint(
    itemId: string,
    type: string,
    recordDate: string,
    voucherNo: string,
    description: string,
    quantity: number,
    unitPrice: number,
  ): string {
    return [
      itemId,
      type,
      recordDate,
      voucherNo.trim().toLowerCase(),
      description.trim().toLowerCase(),
      roundInventoryMoney(quantity),
      roundInventoryMoney(unitPrice),
    ].join("|");
  }

  private txTypeLabel(type: InventoryTransactionType): string {
    switch (type) {
      case "IMPORT":
        return "Nhập kho";
      case "EXPORT_SALE":
        return "Xuất bán";
      case "EXPORT_FREE":
        return "Xuất tặng";
      case "ADJUSTMENT":
        return "Điều chỉnh";
    }
  }

  private findTemplateSheets(workbook: ExcelJS.Workbook): {
    hasTemplate: boolean;
    itemSheet: ExcelJS.Worksheet | null;
    txSheet: ExcelJS.Worksheet | null;
  } {
    let itemSheet: ExcelJS.Worksheet | null = null;
    let txSheet: ExcelJS.Worksheet | null = null;

    for (const ws of workbook.worksheets) {
      const sheetNorm = normalizeHeaderKey(ws.name);
      if (sheetNorm === "huong dan") continue;
      const headers = this.extractRowHeaders(ws.getRow(1));
      const headerSet = new Set(headers.keys());

      if (
        !itemSheet &&
        (sheetNorm.includes("danh muc") ||
          sheetNorm.includes("ton dau ky") ||
          (headerSet.has("ten hang hoa") && headerSet.has("don vi tinh")))
      ) {
        itemSheet = ws;
        continue;
      }

      if (
        !txSheet &&
        (sheetNorm.includes("phat sinh") ||
          sheetNorm.includes("nhap xuat") ||
          (headerSet.has("ngay ghi so") &&
            (headerSet.has("ma hang") || headerSet.has("ten hang hoa")) &&
            headerSet.has("so luong")))
      ) {
        txSheet = ws;
      }
    }

    return {
      hasTemplate: Boolean(itemSheet || txSheet),
      itemSheet,
      txSheet,
    };
  }

  private extractRowHeaders(row: ExcelJS.Row): Map<string, number> {
    const map = new Map<string, number>();
    row.eachCell((cell, colNumber) => {
      const norm = normalizeHeaderKey(readCellText(cell));
      if (norm && !map.has(norm)) {
        map.set(norm, colNumber);
      }
    });
    return map;
  }

  private findCol(headers: Map<string, number>, aliases: string[]): number | null {
    for (const alias of aliases) {
      const hit = headers.get(alias);
      if (hit) return hit;
    }
    for (const [key, col] of headers.entries()) {
      for (const alias of aliases) {
        if (key.includes(alias)) return col;
      }
    }
    return null;
  }

  private isS2dExportSheet(ws: ExcelJS.Worksheet): boolean {
    const row2 = normalizeHeaderKey(readCellText(ws.getRow(2).getCell(1)));
    const row3 = normalizeHeaderKey(readCellText(ws.getRow(3).getCell(1)));
    const row6Col2 = normalizeHeaderKey(readCellText(ws.getRow(6).getCell(2)));
    return (
      row2.startsWith("ten vat lieu") &&
      row3.startsWith("don vi tinh") &&
      row6Col2.includes("ngay thang ghi so")
    );
  }

  private parseS2dSheet(
    ws: ExcelJS.Worksheet,
    defaultMonth: string,
    itemsOut: ParsedInventoryItemRow[],
    txsOut: ParsedInventoryTxRow[],
    issues: ReportExcelIssue[],
    totalRowsStart: number,
  ): number {
    let totalRows = totalRowsStart;
    const rawNameLine = readCellText(ws.getRow(2).getCell(1));
    const rawUnitLine = readCellText(ws.getRow(3).getCell(1));
    const rawPeriodLine = readCellText(ws.getRow(5).getCell(1));

    const itemName = rawNameLine.includes(":")
      ? rawNameLine.slice(rawNameLine.indexOf(":") + 1).trim()
      : ws.name.trim();
    const unit = rawUnitLine.includes(":")
      ? rawUnitLine.slice(rawUnitLine.indexOf(":") + 1).trim()
      : "cái";

    if (!itemName) {
      issues.push({
        severity: "error",
        sheet: ws.name,
        row: 2,
        code: "MISSING_ITEM_NAME",
        message: `Không đọc được tên hàng hóa ở dòng 2 của sheet "${ws.name}".`,
      });
      return totalRows;
    }

    let periodMonth = defaultMonth;
    const periodMatch = /(\d{2}\/\d{2}\/\d{4})/.exec(rawPeriodLine);
    if (periodMatch) {
      const startYmd = parseFlexibleYmd(periodMatch[1]);
      if (startYmd) periodMonth = startYmd.slice(0, 7);
    }

    const row8 = ws.getRow(8);
    const openingQtyRes = readCellNumber(row8.getCell(14)); // N: Tồn - SL
    const openingAmtRes = readCellNumber(row8.getCell(15)); // O: Tồn - Thành tiền
    const openingQty =
      openingQtyRes.value !== null && openingQtyRes.value >= 0 ? openingQtyRes.value : 0;
    const openingAmount =
      openingAmtRes.value !== null && openingAmtRes.value >= 0 ? openingAmtRes.value : 0;

    const itemCode = toAutoInventoryCode(itemName);
    itemsOut.push({
      sheet: ws.name,
      rowNumber: 2,
      code: itemCode,
      name: itemName,
      categoryName: "",
      unit: unit || "cái",
      defaultImportPrice:
        openingQty > 0 ? roundInventoryMoney(openingAmount / openingQty) : 0,
      defaultExportPrice: 0,
      minStockAlert: 0,
      openingPeriodMonth: periodMonth,
      openingQty,
      openingAmount,
    });

    for (let r = 9; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const desc = readCellText(row.getCell(6));
      const descNorm = normalizeHeaderKey(desc);
      if (descNorm.startsWith("cong phat sinh") || descNorm.startsWith("ton cuoi ky")) {
        break;
      }

      const dateCell = readCellYmd(row.getCell(2));
      const importQtyRes = readCellNumber(row.getCell(8));
      const importPriceRes = readCellNumber(row.getCell(9));
      const importAmtRes = readCellNumber(row.getCell(10));
      const exportQtyRes = readCellNumber(row.getCell(11));
      const exportPriceRes = readCellNumber(row.getCell(12));
      const exportAmtRes = readCellNumber(row.getCell(13));

      const isBlankRow =
        !dateCell.value &&
        !dateCell.invalid &&
        !desc &&
        importQtyRes.value === null &&
        exportQtyRes.value === null;
      if (isBlankRow) continue;

      totalRows += 1;
      if (totalRows > MAX_EXCEL_ROWS) {
        throw new BadRequestException(
          `File Excel vượt quá giới hạn tối đa ${MAX_EXCEL_ROWS} dòng mỗi lần nhập.`,
        );
      }

      if (dateCell.invalid || !dateCell.value) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Ngày, tháng ghi sổ",
          code: "INVALID_DATE",
          message: `Ngày ghi sổ không hợp lệ ở dòng ${r}.`,
        });
        continue;
      }

      const voucherDateRes = readCellYmd(row.getCell(5));
      const hasImport = (importQtyRes.value ?? 0) > 0;
      const hasExport = (exportQtyRes.value ?? 0) > 0;

      if (!hasImport && !hasExport) {
        issues.push({
          severity: "warning",
          sheet: ws.name,
          row: r,
          column: "Số lượng",
          code: "ZERO_QUANTITY_ROW",
          message: `Dòng ${r} không có số lượng nhập hoặc xuất > 0, hệ thống sẽ bỏ qua.`,
        });
        continue;
      }

      if (hasImport) {
        const qty = importQtyRes.value!;
        const unitPrice =
          importPriceRes.value !== null && importPriceRes.value >= 0
            ? importPriceRes.value
            : importAmtRes.value !== null && qty > 0
              ? roundInventoryMoney(importAmtRes.value / qty)
              : 0;
        txsOut.push({
          sheet: ws.name,
          rowNumber: r,
          recordDate: dateCell.value,
          itemCodeOrName: itemName,
          type: "IMPORT",
          voucherNo: readCellText(row.getCell(3)) || null,
          voucherDate: voucherDateRes.value,
          roomNumber: null,
          description: desc || `Nhập kho ${itemName}`,
          quantity: qty,
          unitPrice,
          notes: null,
        });
      }

      if (hasExport) {
        const qty = exportQtyRes.value!;
        const unitPrice =
          exportPriceRes.value !== null && exportPriceRes.value >= 0
            ? exportPriceRes.value
            : exportAmtRes.value !== null && qty > 0
              ? roundInventoryMoney(exportAmtRes.value / qty)
              : 0;
        txsOut.push({
          sheet: ws.name,
          rowNumber: r,
          recordDate: dateCell.value,
          itemCodeOrName: itemName,
          type: unitPrice === 0 ? "EXPORT_FREE" : "EXPORT_SALE",
          voucherNo: readCellText(row.getCell(4)) || null,
          voucherDate: voucherDateRes.value,
          roomNumber: null,
          description: desc || `Xuất kho ${itemName}`,
          quantity: qty,
          unitPrice,
          notes: null,
        });
      }
    }

    return totalRows;
  }

  private parseTemplateItemSheet(
    ws: ExcelJS.Worksheet,
    defaultMonth: string,
    itemsOut: ParsedInventoryItemRow[],
    issues: ReportExcelIssue[],
    totalRowsStart: number,
  ): number {
    let totalRows = totalRowsStart;
    const headers = this.extractRowHeaders(ws.getRow(1));
    const colCode = this.findCol(headers, ["ma hang", "code", "ma"]);
    const colName = this.findCol(headers, ["ten hang hoa", "ten mat hang", "name"]);
    const colCategory = this.findCol(headers, ["nhom hang", "danh muc", "category"]);
    const colUnit = this.findCol(headers, ["don vi tinh", "dvt", "unit"]);
    const colImportPrice = this.findCol(headers, ["gia nhap mac dinh", "gia nhap"]);
    const colExportPrice = this.findCol(headers, ["gia ban mac dinh", "gia xuat", "gia ban"]);
    const colMinAlert = this.findCol(headers, ["canh bao ton", "ton toi thieu"]);
    const colPeriod = this.findCol(headers, ["ky dau ky", "ky so", "thang"]);
    const colOpeningQty = this.findCol(headers, ["ton dau ky sl", "so luong dau ky"]);
    const colOpeningAmount = this.findCol(headers, [
      "ton dau ky thanh tien",
      "thanh tien dau ky",
      "gia tri dau ky",
    ]);

    if (!colName || !colUnit) {
      issues.push({
        severity: "error",
        sheet: ws.name,
        row: 1,
        code: "MISSING_REQUIRED_HEADERS",
        message: `Sheet "${ws.name}" thiếu cột bắt buộc "Tên hàng hóa (*)" hoặc "Đơn vị tính (*)".`,
      });
      return totalRows;
    }

    for (let r = 2; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const code = colCode ? readCellText(row.getCell(colCode)) : "";
      const name = readCellText(row.getCell(colName));
      const categoryName = colCategory ? readCellText(row.getCell(colCategory)) : "";
      const unit = readCellText(row.getCell(colUnit));

      if (!code && !name && !categoryName && !unit) continue;

      totalRows += 1;
      if (totalRows > MAX_EXCEL_ROWS) {
        throw new BadRequestException(
          `File Excel vượt quá giới hạn tối đa ${MAX_EXCEL_ROWS} dòng mỗi lần nhập.`,
        );
      }

      if (!name) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Tên hàng hóa",
          code: "REQUIRED_FIELD",
          message: `Dòng ${r}: Thiếu tên hàng hóa.`,
        });
        continue;
      }
      if (!unit) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Đơn vị tính",
          code: "REQUIRED_FIELD",
          message: `Dòng ${r}: Thiếu đơn vị tính cho "${name}".`,
        });
        continue;
      }

      const importPriceRes = colImportPrice
        ? readCellNumber(row.getCell(colImportPrice))
        : { value: 0, invalid: false };
      const exportPriceRes = colExportPrice
        ? readCellNumber(row.getCell(colExportPrice))
        : { value: 0, invalid: false };
      const minAlertRes = colMinAlert
        ? readCellNumber(row.getCell(colMinAlert))
        : { value: 0, invalid: false };
      const openingQtyRes = colOpeningQty
        ? readCellNumber(row.getCell(colOpeningQty))
        : { value: null, invalid: false };
      const openingAmtRes = colOpeningAmount
        ? readCellNumber(row.getCell(colOpeningAmount))
        : { value: null, invalid: false };

      if (
        importPriceRes.invalid ||
        (importPriceRes.value !== null && importPriceRes.value < 0)
      ) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Giá nhập mặc định",
          code: "INVALID_NUMBER",
          message: `Dòng ${r}: Giá nhập mặc định không hợp lệ.`,
        });
        continue;
      }
      if (
        exportPriceRes.invalid ||
        (exportPriceRes.value !== null && exportPriceRes.value < 0)
      ) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Giá bán mặc định",
          code: "INVALID_NUMBER",
          message: `Dòng ${r}: Giá bán mặc định không hợp lệ.`,
        });
        continue;
      }
      if (minAlertRes.invalid || (minAlertRes.value !== null && minAlertRes.value < 0)) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Cảnh báo tồn tối thiểu",
          code: "INVALID_NUMBER",
          message: `Dòng ${r}: Mức cảnh báo tồn không hợp lệ.`,
        });
        continue;
      }

      let openingPeriodMonth: string | null = null;
      let openingQty: number | null = null;
      let openingAmount: number | null = null;

      if (openingQtyRes.invalid || (openingQtyRes.value !== null && openingQtyRes.value < 0)) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Tồn đầu kỳ (SL)",
          code: "INVALID_NUMBER",
          message: `Dòng ${r}: Tồn đầu kỳ (SL) không hợp lệ.`,
        });
        continue;
      }
      if (openingAmtRes.invalid || (openingAmtRes.value !== null && openingAmtRes.value < 0)) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Tồn đầu kỳ (Thành tiền)",
          code: "INVALID_NUMBER",
          message: `Dòng ${r}: Tồn đầu kỳ (Thành tiền) không hợp lệ.`,
        });
        continue;
      }

      if (openingQtyRes.value !== null || openingAmtRes.value !== null) {
        const rawPeriod = colPeriod ? readCellText(row.getCell(colPeriod)) : "";
        const normalizedPeriod = rawPeriod
          ? /^\d{4}-\d{2}$/.test(rawPeriod)
            ? rawPeriod
            : (parseFlexibleYmd(rawPeriod)?.slice(0, 7) ?? null)
          : defaultMonth;

        if (!normalizedPeriod || !/^\d{4}-(0[1-9]|1[0-2])$/.test(normalizedPeriod)) {
          issues.push({
            severity: "error",
            sheet: ws.name,
            row: r,
            column: "Kỳ đầu kỳ",
            code: "INVALID_PERIOD",
            message: `Dòng ${r}: Kỳ đầu kỳ phải có định dạng YYYY-MM (VD: 2026-12).`,
          });
          continue;
        }
        openingPeriodMonth = normalizedPeriod;
        openingQty = openingQtyRes.value ?? 0;
        openingAmount =
          openingAmtRes.value ??
          roundInventoryMoney(openingQty * (importPriceRes.value ?? 0));
      }

      itemsOut.push({
        sheet: ws.name,
        rowNumber: r,
        code,
        name: name.slice(0, 160),
        categoryName: categoryName.slice(0, 120),
        unit: unit.slice(0, 40),
        defaultImportPrice: roundInventoryMoney(importPriceRes.value ?? 0),
        defaultExportPrice: roundInventoryMoney(exportPriceRes.value ?? 0),
        minStockAlert: Math.round(minAlertRes.value ?? 0),
        openingPeriodMonth,
        openingQty,
        openingAmount,
      });
    }

    return totalRows;
  }

  private parseTemplateTxSheet(
    ws: ExcelJS.Worksheet,
    txsOut: ParsedInventoryTxRow[],
    issues: ReportExcelIssue[],
    totalRowsStart: number,
  ): number {
    let totalRows = totalRowsStart;
    const headers = this.extractRowHeaders(ws.getRow(1));
    const colDate = this.findCol(headers, ["ngay ghi so", "ngay"]);
    const colItem = this.findCol(headers, ["ma hang", "ten hang hoa", "mat hang"]);
    const colType = this.findCol(headers, ["loai phieu", "loai"]);
    const colVoucherNo = this.findCol(headers, ["so hieu chung tu", "so chung tu"]);
    const colVoucherDate = this.findCol(headers, ["ngay chung tu"]);
    const colRoom = this.findCol(headers, ["so phong", "phong"]);
    const colDesc = this.findCol(headers, ["dien giai", "mo ta"]);
    const colQty = this.findCol(headers, ["so luong", "sl"]);
    const colPrice = this.findCol(headers, ["don gia", "gia"]);
    const colNotes = this.findCol(headers, ["ghi chu"]);

    if (!colDate || !colItem || !colType || !colQty || !colDesc) {
      issues.push({
        severity: "error",
        sheet: ws.name,
        row: 1,
        code: "MISSING_REQUIRED_HEADERS",
        message: `Sheet "${ws.name}" thiếu cột bắt buộc (Ngày ghi sổ, Mã hàng, Loại phiếu, Diễn giải, Số lượng).`,
      });
      return totalRows;
    }

    for (let r = 2; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const dateRes = readCellYmd(row.getCell(colDate));
      const itemRef = readCellText(row.getCell(colItem));
      const rawType = readCellText(row.getCell(colType));
      const desc = readCellText(row.getCell(colDesc));
      const qtyRes = readCellNumber(row.getCell(colQty));

      if (
        !dateRes.value &&
        !dateRes.invalid &&
        !itemRef &&
        !rawType &&
        !desc &&
        qtyRes.value === null
      ) {
        continue;
      }

      totalRows += 1;
      if (totalRows > MAX_EXCEL_ROWS) {
        throw new BadRequestException(
          `File Excel vượt quá giới hạn tối đa ${MAX_EXCEL_ROWS} dòng mỗi lần nhập.`,
        );
      }

      if (dateRes.invalid || !dateRes.value) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Ngày ghi sổ",
          code: "INVALID_DATE",
          message: `Dòng ${r}: Ngày ghi sổ không hợp lệ (dùng YYYY-MM-DD hoặc DD/MM/YYYY).`,
        });
        continue;
      }
      if (!itemRef) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Mã hàng",
          code: "REQUIRED_FIELD",
          message: `Dòng ${r}: Thiếu mã hoặc tên mặt hàng.`,
        });
        continue;
      }
      const parsedType = parseInventoryTxType(rawType);
      if (!parsedType) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Loại phiếu",
          code: "INVALID_TYPE",
          message: `Dòng ${r}: Loại phiếu "${rawType}" không hợp lệ (chấp nhận IMPORT, EXPORT_SALE, EXPORT_FREE, ADJUSTMENT).`,
        });
        continue;
      }
      if (!desc) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Diễn giải",
          code: "REQUIRED_FIELD",
          message: `Dòng ${r}: Thiếu diễn giải phát sinh.`,
        });
        continue;
      }
      if (qtyRes.invalid || qtyRes.value === null || qtyRes.value <= 0) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Số lượng",
          code: "INVALID_QUANTITY",
          message: `Dòng ${r}: Số lượng phải lớn hơn 0.`,
        });
        continue;
      }

      const priceRes = colPrice
        ? readCellNumber(row.getCell(colPrice))
        : { value: 0, invalid: false };
      if (priceRes.invalid || (priceRes.value !== null && priceRes.value < 0)) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Đơn giá",
          code: "INVALID_PRICE",
          message: `Dòng ${r}: Đơn giá không được âm.`,
        });
        continue;
      }

      const voucherDateRes = colVoucherDate
        ? readCellYmd(row.getCell(colVoucherDate))
        : { value: null, invalid: false };
      if (voucherDateRes.invalid) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Ngày chứng từ",
          code: "INVALID_DATE",
          message: `Dòng ${r}: Ngày chứng từ không hợp lệ.`,
        });
        continue;
      }

      txsOut.push({
        sheet: ws.name,
        rowNumber: r,
        recordDate: dateRes.value,
        itemCodeOrName: itemRef,
        type: parsedType,
        voucherNo: colVoucherNo ? readCellText(row.getCell(colVoucherNo)).slice(0, 40) || null : null,
        voucherDate: voucherDateRes.value,
        roomNumber: colRoom ? readCellText(row.getCell(colRoom)) || null : null,
        description: desc.slice(0, 300),
        quantity: roundInventoryMoney(qtyRes.value),
        unitPrice: roundInventoryMoney(priceRes.value ?? 0),
        notes: colNotes ? readCellText(row.getCell(colNotes)).slice(0, 500) || null : null,
      });
    }

    return totalRows;
  }
}
