import { Temporal } from "@js-temporal/polyfill";
import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { createHash } from "node:crypto";
import {
  addDaysYmd,
  resolveTimeZone,
  startOfPlainDate,
  todayYmd,
  toYmd,
} from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  decodeExcelBase64,
  loadExcelWorkbook,
  MAX_EXCEL_ROWS,
  normalizeHeaderKey,
  readCellNumber,
  readCellText,
  readCellTimeHm,
  readCellYmd,
  sanitizeSafeExcelText,
  sha256Hex,
  XLSX_MIME_TYPE,
  type ExcelImportFileInput,
  type ReportExcelIssue,
  type ReportExcelTemplateResponse,
} from "../domain/report-excel-utils";
import type { RevenueBookCategory } from "../domain/schemas/hotel-revenue-book.schema";
import { HotelAccessService } from "./hotel-access.service";

const plainDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

function parseRevenueCategory(raw: string): RevenueBookCategory | null {
  const norm = normalizeHeaderKey(raw);
  if (!norm) return null;
  if (
    norm === "room" ||
    norm === "tien phong" ||
    norm === "doanh thu tien phong" ||
    norm === "phong" ||
    norm === "luu tru" ||
    norm === "kenh ban"
  ) {
    return "ROOM";
  }
  if (norm === "minibar" || norm === "do uong" || norm === "nuoc" || norm === "f b") {
    return "MINIBAR";
  }
  if (norm === "laundry" || norm === "giat ui" || norm === "giat la" || norm === "giat") {
    return "LAUNDRY";
  }
  if (norm === "other" || norm === "khac" || norm === "dich vu khac") {
    return "OTHER";
  }
  return null;
}

function classifyExportServiceColumn(headerNorm: string): RevenueBookCategory {
  if (/giat|laundry/.test(headerNorm)) return "LAUNDRY";
  if (/minibar|do uong|nuoc|bep|an uong|f b/.test(headerNorm)) return "MINIBAR";
  return "OTHER";
}

function categoryLabel(category: RevenueBookCategory): string {
  switch (category) {
    case "ROOM":
      return "Tiền phòng";
    case "MINIBAR":
      return "Minibar";
    case "LAUNDRY":
      return "Giặt ủi";
    case "OTHER":
      return "Dịch vụ khác";
  }
}

function toZonedInstant(
  ymd: string,
  timeZone: string,
  hm?: { hour: number; minute: number } | null,
): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  const hour = hm?.hour ?? 12;
  const minute = hm?.minute ?? 0;
  try {
    const zdt = Temporal.ZonedDateTime.from({
      year: y,
      month: m,
      day: d,
      hour,
      minute,
      second: 0,
      timeZone,
    });
    const result = new Date(zdt.epochMilliseconds);
    // If no explicit time was given and default noon is still slightly in the future for today, clamp to now.
    if (!hm && result.getTime() > Date.now()) {
      return new Date();
    }
    return result;
  } catch {
    return startOfPlainDate(ymd, timeZone);
  }
}

export type RevenueExcelDetectedFormat = "TEMPLATE" | "VIETSAGE_REVENUE_EXPORT";

interface ParsedPaymentLeg {
  method: "CASH" | "BANK_TRANSFER" | "OTHER";
  amount: number;
  receivedAt: Date;
  reference: string | null;
  destinationAccount: string | null;
}

interface ParsedRevenueRow {
  sheet: string;
  rowNumber: number;
  sourceRowTotal: number;
  rowCode: string | null;
  date: string;
  roomNumber: string | null;
  documentNumber: string | null;
  description: string;
  category: RevenueBookCategory;
  amount: number;
  notes: string | null;
  collections: ParsedPaymentLeg[];
}

export interface RevenueExcelPreviewRow {
  action: "create" | "skipped";
  sheet: string;
  rowNumber: number;
  date: string;
  roomNumber: string | null;
  categoryLabel: string;
  description: string;
  amount: number;
  collectedAmount: number;
  unpaidAmount: number;
  note: string | null;
}

export interface RevenueExcelImportSummary {
  create: number;
  update: number;
  skipped: number;
  errors: number;
  warnings: number;
  totalRevenueToAdd: number;
  totalCollectedToAdd: number;
  totalUnpaidToAdd: number;
  pmsOverlapSkipped: number;
}

export interface RevenueExcelPreviewResponse {
  detectedFormat: RevenueExcelDetectedFormat;
  fileName: string;
  summary: RevenueExcelImportSummary;
  issues: ReportExcelIssue[];
  previewRows: RevenueExcelPreviewRow[];
  totalPreviewRows: number;
}

export interface RevenueExcelCommitResponse {
  detectedFormat: RevenueExcelDetectedFormat;
  fileName: string;
  summary: RevenueExcelImportSummary;
}

interface PlannedRevenueImport {
  detectedFormat: RevenueExcelDetectedFormat;
  minDate: string | null;
  maxDate: string | null;
  issues: ReportExcelIssue[];
  entriesToCreate: Array<{
    sheet: string;
    rowNumber: number;
    date: string;
    roomId: string | null;
    roomNumberSnapshot: string | null;
    documentNumber: string | null;
    description: string;
    category: RevenueBookCategory;
    amount: number;
    notes: string | null;
    idempotencyKey: string;
    requestHash: string;
    collections: ParsedPaymentLeg[];
  }>;
  previewRows: RevenueExcelPreviewRow[];
  summary: RevenueExcelImportSummary;
}

const PREVIEW_ROW_CAP = 200;

@Injectable()
export class HotelRevenueBookExcelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
  ) {}

  private async assertRevenueBookImportActor(userId: string, roleId: string, hotelId: string) {
    const scope = await this.access.resolveRoomScope(userId, roleId, hotelId);
    const actor = await this.access.loadActorContext(userId, roleId);
    if (!actor.isSuperAdmin && !actor.isTenantOwner) {
      throw new ForbiddenException(
        "Chỉ chủ khách sạn (Tenant) mới có quyền nhập file Excel vào sổ doanh thu.",
      );
    }
    return { scope, actor };
  }

  async generateTemplate(
    userId: string,
    roleId: string,
    hotelId: string,
  ): Promise<ReportExcelTemplateResponse> {
    const { scope } = await this.assertRevenueBookImportActor(userId, roleId, hotelId);
    const timeZone = resolveTimeZone(scope.hotel.timezone);
    const today = todayYmd(timeZone);

    const rooms = await this.prisma.room.findMany({
      where: { hotelId },
      select: { roomNumber: true },
      orderBy: { roomNumber: "asc" },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = "VietSage PMS";
    wb.created = new Date();

    const sheet = wb.addWorksheet("So_doanh_thu_nhap");
    sheet.columns = [
      { header: "Mã dòng (tùy chọn)", key: "rowCode", width: 18 },
      { header: "Ngày phát sinh (*)", key: "date", width: 16 },
      { header: "Số phòng", key: "roomNumber", width: 14 },
      { header: "Số chứng từ", key: "documentNumber", width: 20 },
      { header: "Diễn giải (*)", key: "description", width: 36 },
      { header: "Nhóm doanh thu (*)", key: "category", width: 18 },
      { header: "Số tiền phát sinh (*)", key: "amount", width: 20 },
      { header: "Ngày thu tiền", key: "paymentDate", width: 16 },
      { header: "Tiền mặt", key: "cash", width: 16 },
      { header: "Chuyển khoản", key: "bankTransfer", width: 16 },
      { header: "Thanh toán khác", key: "otherPayment", width: 16 },
      { header: "Tài khoản đích", key: "destinationAccount", width: 22 },
      { header: "Mã tham chiếu", key: "reference", width: 18 },
      { header: "Ghi chú", key: "notes", width: 28 },
    ];
    this.styleHeaderRow(sheet.getRow(1));
    sheet.views = [{ state: "frozen", ySplit: 1 }];

    sheet.addRow({
      rowCode: "SYNC-001",
      date: today,
      roomNumber: rooms[0]?.roomNumber ?? "",
      documentNumber: "HD-001",
      description: sanitizeSafeExcelText("Doanh thu lưu trú đồng bộ từ sổ cũ"),
      category: "ROOM",
      amount: 850000,
      paymentDate: today,
      cash: 350000,
      bankTransfer: 500000,
      otherPayment: 0,
      destinationAccount: "",
      reference: "",
      notes: "",
    });

    for (let r = 2; r <= 200; r += 1) {
      sheet.getCell(`F${r}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: ['"ROOM,MINIBAR,LAUNDRY,OTHER"'],
      };
    }

    const guide = wb.addWorksheet("Huong_dan");
    guide.columns = [
      { header: "Mục", key: "topic", width: 28 },
      { header: "Hướng dẫn", key: "detail", width: 82 },
    ];
    this.styleHeaderRow(guide.getRow(1));
    const guideRows = [
      [
        "Phạm vi ghi nhận",
        "Mọi dòng nhập từ Excel được ghi dưới dạng khoản phát sinh thủ công (MANUAL), hoàn toàn không ảnh hưởng đến check-in/check-out hay Folio tự động của PMS.",
      ],
      [
        "Tương thích file xuất cũ",
        "Hệ thống hỗ trợ nạp cả File mẫu này lẫn file Excel tải ra từ nút Xuất Excel trên Sổ doanh thu (tự bỏ qua dòng Cộng ngày, TỔNG KỲ và các dòng Folio đã có trên PMS).",
      ],
      [
        "Nhóm doanh thu hợp lệ",
        "ROOM (Tiền phòng), MINIBAR (Minibar), LAUNDRY (Giặt ủi), OTHER (Dịch vụ khác).",
      ],
      [
        "Thanh toán & Công nợ",
        "Tổng Tiền mặt + Chuyển khoản + Thanh toán khác không vượt quá Số tiền phát sinh. Nếu để trống các cột thanh toán, khoản sẽ ghi nhận là còn nợ.",
      ],
      [
        "Định dạng ngày",
        "Hỗ trợ YYYY-MM-DD (VD: 2026-12-09) hoặc DD/MM/YYYY (VD: 09/12/2026). Ngày thu tiền không được ở tương lai.",
      ],
      [
        "Danh sách số phòng hiện có",
        rooms.length > 0 ? rooms.map((r) => r.roomNumber).join(", ") : "Chưa có phòng nào.",
      ],
    ];
    for (const [topic, detail] of guideRows) {
      guide.addRow({ topic, detail });
    }

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const safeHotel =
      scope.hotel.name
        .trim()
        .replace(/[\\/:*?"<>|]+/g, "")
        .replace(/\s+/g, "_") || "Khach_san";

    return {
      fileName: `mau_nhap_so_doanh_thu_${safeHotel}.xlsx`,
      mimeType: XLSX_MIME_TYPE,
      base64: buffer.toString("base64"),
    };
  }

  async previewImport(
    userId: string,
    roleId: string,
    hotelId: string,
    input: ExcelImportFileInput,
  ): Promise<RevenueExcelPreviewResponse> {
    const { scope } = await this.assertRevenueBookImportActor(userId, roleId, hotelId);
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
  ): Promise<RevenueExcelCommitResponse> {
    const { scope } = await this.assertRevenueBookImportActor(userId, roleId, hotelId);
    const timeZone = resolveTimeZone(scope.hotel.timezone);
    const plan = await this.buildImportPlan(hotelId, timeZone, input);

    if (plan.summary.errors > 0) {
      throw new BadRequestException(
        `File Excel có ${plan.summary.errors} lỗi cần xử lý trước khi nhập vào sổ doanh thu.`,
      );
    }

    if (plan.entriesToCreate.length === 0) {
      return {
        detectedFormat: plan.detectedFormat,
        fileName: input.fileName,
        summary: plan.summary,
      };
    }

    await this.prisma.$transaction(
      async (tx) => {
        // Full-overwrite mode: replace all existing manual entries in the imported date range
        if (plan.minDate && plan.maxDate) {
          await tx.hotelRevenueEntry.deleteMany({
            where: {
              hotelId,
              date: {
                gte: plainDate(plan.minDate),
                lte: plainDate(plan.maxDate),
              },
            },
          });
        }

        for (const item of plan.entriesToCreate) {
          const existing = await tx.hotelRevenueEntry.findUnique({
            where: {
              hotelId_idempotencyKey: { hotelId, idempotencyKey: item.idempotencyKey },
            },
            select: { id: true },
          });
          if (existing) continue;

          const collectionsCreate =
            item.collections.length === 1
              ? {
                  amount: item.collections[0].amount,
                  method: item.collections[0].method,
                  receivedAt: item.collections[0].receivedAt,
                  reference: item.collections[0].reference,
                  destinationAccount: item.collections[0].destinationAccount,
                  idempotencyKey: `initial:${item.requestHash}`,
                  requestHash: fingerprint(item.collections[0]),
                  createdByUserId: userId,
                }
              : item.collections.length > 1
                ? item.collections.map((leg, idx) => ({
                    amount: leg.amount,
                    method: leg.method,
                    receivedAt: leg.receivedAt,
                    reference: leg.reference,
                    destinationAccount: leg.destinationAccount,
                    idempotencyKey: `split:${item.requestHash.slice(0, 48)}:${idx}`,
                    requestHash: fingerprint({ ...leg, splitIndex: idx }),
                    createdByUserId: userId,
                  }))
                : undefined;

          await tx.hotelRevenueEntry.create({
            data: {
              hotelId,
              roomId: item.roomId,
              roomNumberSnapshot: item.roomNumberSnapshot,
              date: plainDate(item.date),
              description: item.description,
              category: item.category,
              amount: item.amount,
              documentNumber: item.documentNumber,
              notes: item.notes,
              idempotencyKey: item.idempotencyKey,
              requestHash: item.requestHash,
              createdByUserId: userId,
              ...(collectionsCreate ? { collections: { create: collectionsCreate } } : {}),
            },
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: userId,
            tenantId: scope.hotel.tenantId,
            entityType: "HotelRevenueEntry",
            entityId: hotelId,
            action: "HOTEL_REVENUE_EXCEL_IMPORTED",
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
  ): Promise<PlannedRevenueImport> {
    const buffer = decodeExcelBase64(input.fileBase64);
    const workbook = await loadExcelWorkbook(buffer);

    const issues: ReportExcelIssue[] = [];
    const parsedRows: ParsedRevenueRow[] = [];
    let detectedFormat: RevenueExcelDetectedFormat = "TEMPLATE";

    const exportSheet = workbook.worksheets.find((ws) => this.isVietSageRevenueExportSheet(ws));
    const templateSheet = workbook.worksheets.find((ws) => this.isTemplateRevenueSheet(ws));

    if (templateSheet) {
      detectedFormat = "TEMPLATE";
      this.parseTemplateSheet(templateSheet, timeZone, parsedRows, issues);
    } else if (exportSheet) {
      detectedFormat = "VIETSAGE_REVENUE_EXPORT";
      this.parseVietSageExportSheet(exportSheet, timeZone, parsedRows, issues);
    } else {
      throw new BadRequestException(
        "Không nhận diện được cấu trúc file Excel sổ doanh thu. Vui lòng dùng File mẫu nhập sổ doanh thu hoặc file Xuất Excel Sổ doanh thu của VietSage.",
      );
    }

    if (parsedRows.length === 0 && issues.length === 0) {
      issues.push({
        severity: "error",
        sheet: workbook.worksheets[0]?.name ?? "Sheet1",
        code: "EMPTY_WORKBOOK",
        message: "File Excel không có dòng doanh thu hợp lệ nào để nhập.",
      });
    }

    const dates = parsedRows.map((r) => r.date).sort();
    const minDate = dates[0];
    const maxDate = dates[dates.length - 1];

    const [rooms, existingManualEntries, existingFolios] = await Promise.all([
      this.prisma.room.findMany({
        where: { hotelId },
        select: { id: true, roomNumber: true },
      }),
      minDate && maxDate
        ? this.prisma.hotelRevenueEntry.findMany({
            where: {
              hotelId,
              voidedAt: null,
              date: { gte: plainDate(minDate), lte: plainDate(maxDate) },
            },
            select: {
              id: true,
              date: true,
              roomNumberSnapshot: true,
              category: true,
              amount: true,
              description: true,
              idempotencyKey: true,
            },
          })
        : Promise.resolve([]),
      minDate && maxDate
        ? this.prisma.folio.findMany({
            where: {
              hotelId,
              items: {
                some: {
                  voidedAt: null,
                  postedAt: {
                    gte: startOfPlainDate(minDate, timeZone),
                    lt: startOfPlainDate(addDaysYmd(maxDate, 1), timeZone),
                  },
                },
              },
            },
            select: {
              id: true,
              room: { select: { roomNumber: true } },
              items: {
                where: {
                  voidedAt: null,
                  postedAt: {
                    gte: startOfPlainDate(minDate, timeZone),
                    lt: startOfPlainDate(addDaysYmd(maxDate, 1), timeZone),
                  },
                },
                select: {
                  postedAt: true,
                  totalSnapshot: true,
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const roomByNumber = new Map(rooms.map((r) => [r.roomNumber.trim().toLowerCase(), r]));
    const normalizeRoomAlias = (value: string) =>
      value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .toLowerCase()
        .replace(/^(phong|p\.?)\s*/i, "")
        .trim();
    const roomByAlias = new Map<string, (typeof rooms)[number] | null>();
    for (const r of rooms) {
      const alias = normalizeRoomAlias(r.roomNumber);
      if (!alias) continue;
      roomByAlias.set(alias, roomByAlias.has(alias) ? null : r);
    }
    const resolveRoomMatch = (rawRoom: string) => {
      const exact = roomByNumber.get(rawRoom.trim().toLowerCase());
      if (exact) return exact;
      const alias = normalizeRoomAlias(rawRoom);
      return alias ? (roomByAlias.get(alias) ?? undefined) : undefined;
    };
    const existingIdemKeys = new Set(existingManualEntries.map((e) => e.idempotencyKey));
    const existingManualFpCount = new Map<string, number>();
    for (const entry of existingManualEntries) {
      const fp = this.buildManualFingerprint(
        entry.date.toISOString().slice(0, 10),
        entry.roomNumberSnapshot ?? "",
        entry.category,
        Number(entry.amount),
        entry.description,
      );
      existingManualFpCount.set(fp, (existingManualFpCount.get(fp) ?? 0) + 1);
    }

    // Build PMS Folio daily revenue totals per (date, roomNumber, totalAmount) to prevent double counting
    const pmsFolioKeyCounts = new Map<string, number>();
    for (const folio of existingFolios) {
      const roomNum = (folio.room?.roomNumber ?? "").trim().toLowerCase();
      const dayTotals = new Map<string, number>();
      for (const item of folio.items) {
        const ymd = toYmd(item.postedAt, timeZone);
        dayTotals.set(ymd, roundMoney((dayTotals.get(ymd) ?? 0) + Number(item.totalSnapshot)));
      }
      for (const [ymd, total] of dayTotals.entries()) {
        if (total <= 0) continue;
        const key = `${ymd}|${roomNum}|${roundMoney(total)}`;
        pmsFolioKeyCounts.set(key, (pmsFolioKeyCounts.get(key) ?? 0) + 1);
      }
    }

    const entriesToCreate: PlannedRevenueImport["entriesToCreate"] = [];
    const previewRows: RevenueExcelPreviewRow[] = [];

    const fileOccurrenceCounter = new Map<string, number>();
    const consumedManualFp = new Map<string, number>();
    const consumedPmsExportRows = new Set<string>();
    const consumedPmsKeyCounts = new Map<string, number>();

    let skippedCount = issues.filter((issue) => issue.code === "BREAKFAST_FOLIO_ROW").length;
    let pmsOverlapSkipped = 0;
    let totalRevenueToAdd = 0;
    let totalCollectedToAdd = 0;

    for (const row of parsedRows) {
      let roomId: string | null = null;
      let roomNumberSnapshot: string | null = null;
      if (row.roomNumber) {
        const room = resolveRoomMatch(row.roomNumber);
        if (!room) {
          // Preserve room number snapshot with non-blocking warning so metadata differences never block financial sync
          roomNumberSnapshot = row.roomNumber.trim().slice(0, 40);
          issues.push({
            severity: "warning",
            sheet: row.sheet,
            row: row.rowNumber,
            column: "Số phòng",
            code: "ROOM_SNAPSHOT_ONLY",
            message: `Dòng ${row.rowNumber}: Phòng "${row.roomNumber}" không có trong danh sách hiện tại, sẽ lưu theo số phòng ghi nhận.`,
          });
        } else {
          roomId = room.id;
          roomNumberSnapshot = room.roomNumber;
        }
      }

      const collectedSum = roundMoney(row.collections.reduce((sum, leg) => sum + leg.amount, 0));
      const unpaid = roundMoney(Math.max(0, row.amount - collectedSum));

      // Check PMS Folio overlap
      const pmsKey = `${row.date}|${(roomNumberSnapshot ?? "").trim().toLowerCase()}|${roundMoney(row.sourceRowTotal)}`;
      const sourceRowId = `${row.sheet}:${row.rowNumber}`;
      if (detectedFormat === "VIETSAGE_REVENUE_EXPORT") {
        const isAlreadyMarkedPms = consumedPmsExportRows.has(sourceRowId);
        const availablePms = pmsFolioKeyCounts.get(pmsKey) ?? 0;
        const usedPms = consumedPmsKeyCounts.get(pmsKey) ?? 0;
        if (isAlreadyMarkedPms || usedPms < availablePms) {
          if (!isAlreadyMarkedPms) {
            consumedPmsExportRows.add(sourceRowId);
            consumedPmsKeyCounts.set(pmsKey, usedPms + 1);
            issues.push({
              severity: "warning",
              sheet: row.sheet,
              row: row.rowNumber,
              code: "ALREADY_IN_PMS_FOLIO",
              message: `Dòng ${row.rowNumber} (${row.date}${roomNumberSnapshot ? ` · P.${roomNumberSnapshot}` : ""}) trùng doanh thu đã có sẵn trên Folio PMS — tự động bỏ qua để không nhân đôi doanh thu.`,
            });
          }
          skippedCount += 1;
          pmsOverlapSkipped += 1;
          previewRows.push({
            action: "skipped",
            sheet: row.sheet,
            rowNumber: row.rowNumber,
            date: row.date,
            roomNumber: roomNumberSnapshot,
            categoryLabel: categoryLabel(row.category),
            description: `${row.description} (đã có trên Folio PMS — bỏ qua)`,
            amount: row.amount,
            collectedAmount: collectedSum,
            unpaidAmount: unpaid,
            note: row.notes,
          });
          continue;
        }
      } else if ((pmsFolioKeyCounts.get(pmsKey) ?? 0) > 0) {
        issues.push({
          severity: "warning",
          sheet: row.sheet,
          row: row.rowNumber,
          code: "PMS_FOLIO_OVERLAP_WARNING",
          message: `Dòng ${row.rowNumber} (${row.date}${roomNumberSnapshot ? ` · P.${roomNumberSnapshot}` : ""}) có cùng ngày, phòng và số tiền với một Folio PMS đang tồn tại. Hãy kiểm tra để tránh ghi trùng doanh thu.`,
        });
      }

      const baseKey = [
        row.rowCode ?? "",
        row.date,
        roomNumberSnapshot ?? "",
        row.category,
        roundMoney(row.amount),
        row.description,
        row.documentNumber ?? "",
      ].join("|");
      const occ = (fileOccurrenceCounter.get(baseKey) ?? 0) + 1;
      fileOccurrenceCounter.set(baseKey, occ);

      const idempotencyKey = `excel-rev-v1:${sha256Hex([hotelId, baseKey, occ]).slice(0, 48)}`;

      const requestHash = fingerprint({
        hotelId,
        idempotencyKey,
        date: row.date,
        roomNumberSnapshot,
        category: row.category,
        amount: row.amount,
        description: row.description,
        documentNumber: row.documentNumber,
      });

      entriesToCreate.push({
        sheet: row.sheet,
        rowNumber: row.rowNumber,
        date: row.date,
        roomId,
        roomNumberSnapshot,
        documentNumber: row.documentNumber,
        description: row.description,
        category: row.category,
        amount: row.amount,
        notes: row.notes,
        idempotencyKey,
        requestHash,
        collections: row.collections,
      });

      totalRevenueToAdd = roundMoney(totalRevenueToAdd + row.amount);
      totalCollectedToAdd = roundMoney(totalCollectedToAdd + collectedSum);

      previewRows.push({
        action: "create",
        sheet: row.sheet,
        rowNumber: row.rowNumber,
        date: row.date,
        roomNumber: roomNumberSnapshot,
        categoryLabel: categoryLabel(row.category),
        description: row.description,
        amount: row.amount,
        collectedAmount: collectedSum,
        unpaidAmount: unpaid,
        note: row.notes,
      });
    }

    const errors = issues.filter((i) => i.severity === "error").length;
    const warnings = issues.filter((i) => i.severity === "warning").length;

    return {
      detectedFormat,
      minDate,
      maxDate,
      issues,
      entriesToCreate,
      previewRows,
      summary: {
        create: entriesToCreate.length,
        update: 0,
        skipped: skippedCount,
        errors,
        warnings,
        totalRevenueToAdd,
        totalCollectedToAdd,
        totalUnpaidToAdd: roundMoney(Math.max(0, totalRevenueToAdd - totalCollectedToAdd)),
        pmsOverlapSkipped,
      },
    };
  }

  private buildManualFingerprint(
    date: string,
    roomNumber: string,
    category: string,
    amount: number,
    description: string,
  ): string {
    return [
      date,
      roomNumber.trim().toLowerCase(),
      category.toUpperCase(),
      roundMoney(amount),
      description.trim().toLowerCase(),
    ].join("|");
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
      const exact = headers.get(alias);
      if (exact) return exact;
    }
    for (const [key, col] of headers.entries()) {
      for (const alias of aliases) {
        if (key.includes(alias)) return col;
      }
    }
    return null;
  }

  private isTemplateRevenueSheet(ws: ExcelJS.Worksheet): boolean {
    const sheetNorm = normalizeHeaderKey(ws.name);
    if (sheetNorm === "huong dan") return false;
    const headers = this.extractRowHeaders(ws.getRow(1));
    const hasDate = Boolean(this.findCol(headers, ["ngay phat sinh", "ngay"]));
    const hasDesc = Boolean(this.findCol(headers, ["dien giai"]));
    const hasAmount = Boolean(this.findCol(headers, ["so tien phat sinh", "so tien"]));
    return hasDate && hasDesc && hasAmount;
  }

  private isVietSageRevenueExportSheet(ws: ExcelJS.Worksheet): boolean {
    const row5Headers = this.extractRowHeaders(ws.getRow(5));
    const row6Headers = this.extractRowHeaders(ws.getRow(6));
    return (
      Boolean(this.findCol(row5Headers, ["ngay thang"])) &&
      Boolean(this.findCol(row5Headers, ["dien giai"])) &&
      Boolean(this.findCol(row6Headers, ["doanh thu tien phong"]))
    );
  }

  private parseTemplateSheet(
    ws: ExcelJS.Worksheet,
    timeZone: string,
    out: ParsedRevenueRow[],
    issues: ReportExcelIssue[],
  ) {
    const headers = this.extractRowHeaders(ws.getRow(1));
    const colRowCode = this.findCol(headers, ["ma dong", "id"]);
    const colDate = this.findCol(headers, ["ngay phat sinh", "ngay"]);
    const colRoom = this.findCol(headers, ["so phong", "phong"]);
    const colDoc = this.findCol(headers, ["so chung tu", "chung tu", "hoa don"]);
    const colDesc = this.findCol(headers, ["dien giai", "mo ta"]);
    const colCategory = this.findCol(headers, ["nhom doanh thu", "nhom", "loai doanh thu"]);
    const colAmount = this.findCol(headers, ["so tien phat sinh", "so tien", "doanh thu"]);
    const colPayDate = this.findCol(headers, ["ngay thu tien", "ngay thanh toan"]);
    const colCash = this.findCol(headers, ["tien mat", "cash"]);
    const colBank = this.findCol(headers, ["chuyen khoan", "bank"]);
    const colOtherPay = this.findCol(headers, ["thanh toan khac"]);
    const colDest = this.findCol(headers, ["tai khoan dich"]);
    const colRef = this.findCol(headers, ["ma tham chieu", "tham chieu"]);
    const colNotes = this.findCol(headers, ["ghi chu"]);

    if (!colDate || !colDesc || !colCategory || !colAmount) {
      issues.push({
        severity: "error",
        sheet: ws.name,
        row: 1,
        code: "MISSING_REQUIRED_HEADERS",
        message: `Sheet "${ws.name}" thiếu cột bắt buộc (Ngày phát sinh, Diễn giải, Nhóm doanh thu, Số tiền phát sinh).`,
      });
      return;
    }

    let rowCount = 0;
    const nowLimitMs = Date.now() + 60_000;

    for (let r = 2; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const dateRes = readCellYmd(row.getCell(colDate));
      const desc = readCellText(row.getCell(colDesc));
      const rawCat = readCellText(row.getCell(colCategory));
      const amountRes = readCellNumber(row.getCell(colAmount));

      if (!dateRes.value && !dateRes.invalid && !desc && !rawCat && amountRes.value === null) {
        continue;
      }

      rowCount += 1;
      if (rowCount > MAX_EXCEL_ROWS) {
        throw new BadRequestException(
          `File Excel vượt quá giới hạn tối đa ${MAX_EXCEL_ROWS} dòng mỗi lần nhập.`,
        );
      }

      if (dateRes.invalid || !dateRes.value) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Ngày phát sinh",
          code: "INVALID_DATE",
          message: `Dòng ${r}: Ngày phát sinh không hợp lệ (dùng YYYY-MM-DD hoặc DD/MM/YYYY).`,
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
          message: `Dòng ${r}: Thiếu diễn giải khoản phát sinh.`,
        });
        continue;
      }
      const category = parseRevenueCategory(rawCat);
      if (!category) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Nhóm doanh thu",
          code: "INVALID_CATEGORY",
          message: `Dòng ${r}: Nhóm doanh thu "${rawCat}" không hợp lệ (chấp nhận ROOM, MINIBAR, LAUNDRY, OTHER).`,
        });
        continue;
      }
      if (amountRes.invalid || amountRes.value === null || amountRes.value <= 0) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Số tiền phát sinh",
          code: "INVALID_AMOUNT",
          message: `Dòng ${r}: Số tiền phát sinh phải lớn hơn 0.`,
        });
        continue;
      }
      if (amountRes.value > 9_999_999_999.99) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Số tiền phát sinh",
          code: "AMOUNT_TOO_LARGE",
          message: `Dòng ${r}: Số tiền phát sinh vượt giới hạn cho phép.`,
        });
        continue;
      }

      const cashRes = colCash ? readCellNumber(row.getCell(colCash)) : { value: 0, invalid: false };
      const bankRes = colBank ? readCellNumber(row.getCell(colBank)) : { value: 0, invalid: false };
      const otherPayRes = colOtherPay
        ? readCellNumber(row.getCell(colOtherPay))
        : { value: 0, invalid: false };

      if (
        cashRes.invalid ||
        bankRes.invalid ||
        otherPayRes.invalid ||
        (cashRes.value ?? 0) < 0 ||
        (bankRes.value ?? 0) < 0 ||
        (otherPayRes.value ?? 0) < 0
      ) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Thanh toán",
          code: "INVALID_PAYMENT_AMOUNT",
          message: `Dòng ${r}: Số tiền thanh toán không hợp lệ hoặc bị âm.`,
        });
        continue;
      }

      const cash = roundMoney(cashRes.value ?? 0);
      const bank = roundMoney(bankRes.value ?? 0);
      const otherPay = roundMoney(otherPayRes.value ?? 0);
      const totalPaid = roundMoney(cash + bank + otherPay);
      const amount = roundMoney(amountRes.value);

      if (totalPaid > amount + 0.001) {
        issues.push({
          severity: "error",
          sheet: ws.name,
          row: r,
          column: "Thanh toán",
          code: "COLLECTION_EXCEEDS_AMOUNT",
          message: `Dòng ${r}: Tổng tiền thu (${totalPaid.toLocaleString("vi-VN")}) vượt quá số tiền phát sinh (${amount.toLocaleString("vi-VN")}).`,
        });
        continue;
      }

      const collections: ParsedPaymentLeg[] = [];
      if (totalPaid > 0) {
        const payDateRes = colPayDate
          ? readCellYmd(row.getCell(colPayDate))
          : { value: null, invalid: false };
        if (payDateRes.invalid) {
          issues.push({
            severity: "error",
            sheet: ws.name,
            row: r,
            column: "Ngày thu tiền",
            code: "INVALID_DATE",
            message: `Dòng ${r}: Ngày thu tiền không hợp lệ.`,
          });
          continue;
        }
        const effectivePayYmd = payDateRes.value ?? dateRes.value;
        const receivedAt = toZonedInstant(effectivePayYmd, timeZone, null);
        if (receivedAt.getTime() > nowLimitMs) {
          issues.push({
            severity: "error",
            sheet: ws.name,
            row: r,
            column: "Ngày thu tiền",
            code: "FUTURE_COLLECTION_DATE",
            message: `Dòng ${r}: Ngày thu tiền (${effectivePayYmd}) không được ở tương lai.`,
          });
          continue;
        }
        const reference = colRef ? readCellText(row.getCell(colRef)).slice(0, 120) || null : null;
        const destinationAccount = colDest
          ? readCellText(row.getCell(colDest)).slice(0, 120) || null
          : null;
        if (cash > 0) {
          collections.push({
            method: "CASH",
            amount: cash,
            receivedAt,
            reference,
            destinationAccount,
          });
        }
        if (bank > 0) {
          collections.push({
            method: "BANK_TRANSFER",
            amount: bank,
            receivedAt,
            reference,
            destinationAccount,
          });
        }
        if (otherPay > 0) {
          collections.push({
            method: "OTHER",
            amount: otherPay,
            receivedAt,
            reference,
            destinationAccount,
          });
        }
      }

      out.push({
        sheet: ws.name,
        rowNumber: r,
        sourceRowTotal: amount,
        rowCode: colRowCode ? readCellText(row.getCell(colRowCode)).slice(0, 60) || null : null,
        date: dateRes.value,
        roomNumber: colRoom ? readCellText(row.getCell(colRoom)) || null : null,
        documentNumber: colDoc ? readCellText(row.getCell(colDoc)).slice(0, 80) || null : null,
        description: desc.slice(0, 300),
        category,
        amount,
        notes: colNotes ? readCellText(row.getCell(colNotes)).slice(0, 1000) || null : null,
        collections,
      });
    }
  }

  private parseVietSageExportSheet(
    ws: ExcelJS.Worksheet,
    timeZone: string,
    out: ParsedRevenueRow[],
    issues: ReportExcelIssue[],
  ) {
    // Map column positions dynamically from header rows 5..8 produced by revenue-book-export.ts
    const row5 = ws.getRow(5);
    const row6 = ws.getRow(6);
    const row7 = ws.getRow(7);
    const row8 = ws.getRow(8);

    const colCount = Math.max(ws.columnCount, row5.cellCount, row6.cellCount);
    let colDate = 2;
    let colRoom = 3;
    let colDoc = 4;
    let colDesc = 5;
    let colRoomRev = -1;
    let colChannelRev = -1;
    const dynamicServiceCols: Array<{ col: number; category: RevenueBookCategory }> = [];
    let colBreakfast = -1;
    let colOtherServiceRev = -1;
    let colPayDate = -1;
    let colCash = -1;
    let colBankTime = -1;
    let colBank = -1;
    let colOtherPay = -1;
    let colNote = -1;

    for (let c = 1; c <= colCount; c += 1) {
      const h5 = normalizeHeaderKey(readCellText(row5.getCell(c)));
      const h6 = normalizeHeaderKey(readCellText(row6.getCell(c)));
      const h7 = normalizeHeaderKey(readCellText(row7.getCell(c)));
      const h8 = normalizeHeaderKey(readCellText(row8.getCell(c)));

      if (h5 === "ngay thang") colDate = c;
      else if (h5 === "so phong") colRoom = c;
      else if (h5.startsWith("so chung tu")) colDoc = c;
      else if (h5 === "dien giai") colDesc = c;
      else if (h5 === "thanh toan khac") colOtherPay = c;
      else if (h5 === "ghi chu") colNote = c;

      if (h6 === "doanh thu tien phong") colRoomRev = c;
      else if (h6 === "doanh thu kenh ban") colChannelRev = c;
      else if (h6 === "an sang" || h6 === "doanh thu an sang") colBreakfast = c;
      else if (h6 === "doanh thu dich vu khac") colOtherServiceRev = c;
      else if (h6 === "ngay thang thanh toan") colPayDate = c;
      else if (
        c >= 6 &&
        h6 &&
        h6 !== "tong doanh thu hang ngay" &&
        h6 !== "so tien" &&
        colPayDate === -1
      ) {
        dynamicServiceCols.push({ col: c, category: classifyExportServiceColumn(h6) });
      }

      if (h7 === "tien mat") colCash = c;
      if (h8 === "gio ck") colBankTime = c;
      if (h8 === "so tien" && colBankTime > 0 && colBank === -1) colBank = c;
    }

    if (colRoomRev === -1) {
      issues.push({
        severity: "error",
        sheet: ws.name,
        row: 6,
        code: "INVALID_EXPORT_HEADER",
        message: "Không tìm thấy cột 'Doanh thu Tiền phòng' ở dòng tiêu đề 6.",
      });
      return;
    }

    let processedRows = 0;
    let afterBreakfastRow = false;
    const nowLimitMs = Date.now() + 60_000;

    for (let r = 9; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const ttRaw = readCellText(row.getCell(1));
      const ttNorm = normalizeHeaderKey(ttRaw);
      if (
        !ttRaw ||
        ttNorm.startsWith("cong ngay") ||
        ttNorm.startsWith("tong ky") ||
        ttNorm.startsWith("dieu chinh") ||
        !/^\d+$/.test(ttRaw)
      ) {
        continue;
      }

      const rawNotes = colNote > 0 ? readCellText(row.getCell(colNote)) : "";
      if (normalizeHeaderKey(rawNotes).includes("da huy khoan phat sinh")) {
        continue;
      }

      const dateRes = readCellYmd(row.getCell(colDate));
      const roomNumber = readCellText(row.getCell(colRoom)) || null;
      const documentNumber = readCellText(row.getCell(colDoc)).slice(0, 80) || null;
      const description = readCellText(row.getCell(colDesc)).slice(0, 300);

      if (dateRes.invalid || !dateRes.value) {
        issues.push({
          severity: "warning",
          sheet: ws.name,
          row: r,
          column: "Ngày/Tháng",
          code: "SKIP_NO_DATE",
          message: `Dòng ${r} không có ngày phát sinh hợp lệ (có thể là dòng số dư kỳ trước) — hệ thống bỏ qua.`,
        });
        continue;
      }

      processedRows += 1;
      if (processedRows > MAX_EXCEL_ROWS) {
        throw new BadRequestException(
          `File Excel vượt quá giới hạn tối đa ${MAX_EXCEL_ROWS} dòng mỗi lần nhập.`,
        );
      }

      // This column exists only on automatic folio rows. Never turn a posting or
      // its reversal into a manual entry, even when the folio total has changed.
      if (colBreakfast > 0) {
        const breakfast = readCellNumber(row.getCell(colBreakfast));
        if (breakfast.invalid || breakfast.value) {
          issues.push({
            severity: breakfast.invalid ? "error" : "warning",
            sheet: ws.name,
            row: r,
            column: "Ăn sáng",
            code: breakfast.invalid ? "INVALID_BREAKFAST_AMOUNT" : "BREAKFAST_FOLIO_ROW",
            message: breakfast.invalid
              ? `Dòng ${r} có số tiền ăn sáng không hợp lệ.`
              : `Bỏ qua dòng ${r} vì tiền ăn sáng được ghi tự động theo hóa đơn lưu trú.`,
          });
          afterBreakfastRow = true;
          continue;
        }
      }

      // Sum revenue buckets
      const buckets: Record<RevenueBookCategory, number> = {
        ROOM: 0,
        MINIBAR: 0,
        LAUNDRY: 0,
        OTHER: 0,
      };
      const addBucket = (cat: RevenueBookCategory, colIdx: number) => {
        if (colIdx <= 0) return;
        const val = readCellNumber(row.getCell(colIdx)).value ?? 0;
        if (val > 0) buckets[cat] = roundMoney(buckets[cat] + val);
      };
      addBucket("ROOM", colRoomRev);
      addBucket("ROOM", colChannelRev);
      for (const svc of dynamicServiceCols) {
        addBucket(svc.category, svc.col);
      }
      addBucket("OTHER", colOtherServiceRev);

      const nonZeroBuckets = (["ROOM", "MINIBAR", "LAUNDRY", "OTHER"] as const)
        .filter((cat) => buckets[cat] > 0)
        .map((cat) => ({ category: cat, amount: buckets[cat] }));

      const rowTotalRevenue = roundMoney(
        nonZeroBuckets.reduce((sum, item) => sum + item.amount, 0),
      );

      // Parse payments on this row
      const cash =
        colCash > 0 ? Math.max(0, roundMoney(readCellNumber(row.getCell(colCash)).value ?? 0)) : 0;
      const bank =
        colBank > 0 ? Math.max(0, roundMoney(readCellNumber(row.getCell(colBank)).value ?? 0)) : 0;
      const otherPay =
        colOtherPay > 0
          ? Math.max(0, roundMoney(readCellNumber(row.getCell(colOtherPay)).value ?? 0))
          : 0;
      const rowTotalPaid = roundMoney(cash + bank + otherPay);

      // Extract clean note & reference
      let cleanNotes = rawNotes;
      let reference: string | null = null;
      const refIdx = rawNotes.indexOf("Tham chiếu:");
      if (refIdx >= 0) {
        reference =
          rawNotes
            .slice(refIdx + "Tham chiếu:".length)
            .trim()
            .slice(0, 120) || null;
        cleanNotes = rawNotes
          .slice(0, refIdx)
          .replace(/[;\s]+$/, "")
          .trim();
      }

      const paymentLegs: Array<{ method: "CASH" | "BANK_TRANSFER" | "OTHER"; amount: number }> = [];
      if (cash > 0) paymentLegs.push({ method: "CASH", amount: cash });
      if (bank > 0) paymentLegs.push({ method: "BANK_TRANSFER", amount: bank });
      if (otherPay > 0) paymentLegs.push({ method: "OTHER", amount: otherPay });

      let receivedAt: Date | null = null;
      if (rowTotalPaid > 0) {
        const payDateRes =
          colPayDate > 0 ? readCellYmd(row.getCell(colPayDate)) : { value: null, invalid: false };
        const bankHm = colBankTime > 0 ? readCellTimeHm(row.getCell(colBankTime)) : null;
        const effectivePayYmd = payDateRes.value ?? dateRes.value;
        receivedAt = toZonedInstant(effectivePayYmd, timeZone, bankHm);
        if (receivedAt.getTime() > nowLimitMs) {
          receivedAt = new Date();
        }
      }

      if (nonZeroBuckets.length === 0) {
        // Payment-only continuation row (e.g., split payment across rows in exported book)
        if (!afterBreakfastRow && rowTotalPaid > 0 && receivedAt && out.length > 0) {
          const prev = out[out.length - 1];
          if (
            prev.date === dateRes.value &&
            (prev.roomNumber ?? "") === (roomNumber ?? "") &&
            prev.description === (description || prev.description)
          ) {
            const alreadyCollected = roundMoney(prev.collections.reduce((s, l) => s + l.amount, 0));
            let remainingCapacity = roundMoney(Math.max(0, prev.amount - alreadyCollected));
            for (const leg of paymentLegs) {
              if (remainingCapacity <= 0) break;
              const take = roundMoney(Math.min(remainingCapacity, leg.amount));
              if (take > 0) {
                prev.collections.push({
                  method: leg.method,
                  amount: take,
                  receivedAt,
                  reference,
                  destinationAccount: null,
                });
                remainingCapacity = roundMoney(remainingCapacity - take);
              }
            }
            continue;
          }
        }
        continue;
      }

      afterBreakfastRow = false;
      if (rowTotalPaid > rowTotalRevenue + 0.01) {
        issues.push({
          severity: "warning",
          sheet: ws.name,
          row: r,
          column: "Thanh toán",
          code: "COLLECTION_CAPPED_AT_ENTRY_AMOUNT",
          message: `Dòng ${r}: Tiền thu (${rowTotalPaid.toLocaleString("vi-VN")}) lớn hơn doanh thu phát sinh trong dòng (${rowTotalRevenue.toLocaleString("vi-VN")}). Hệ thống sẽ ghi nhận tối đa bằng số tiền phát sinh.`,
        });
      }

      // Sequentially allocate payment legs across this row's revenue buckets
      const remainingLegs = paymentLegs.map((l) => ({ ...l }));
      for (const bucket of nonZeroBuckets) {
        const entryCollections: ParsedPaymentLeg[] = [];
        let bucketCapacity = bucket.amount;
        if (receivedAt) {
          for (const leg of remainingLegs) {
            if (bucketCapacity <= 0) break;
            if (leg.amount <= 0) continue;
            const take = roundMoney(Math.min(bucketCapacity, leg.amount));
            if (take > 0) {
              entryCollections.push({
                method: leg.method,
                amount: take,
                receivedAt,
                reference,
                destinationAccount: null,
              });
              leg.amount = roundMoney(leg.amount - take);
              bucketCapacity = roundMoney(bucketCapacity - take);
            }
          }
        }

        const effectiveDesc =
          description ||
          `${roomNumber ? `Phòng ${roomNumber} · ` : ""}${categoryLabel(bucket.category)}`;

        out.push({
          sheet: ws.name,
          rowNumber: r,
          sourceRowTotal: rowTotalRevenue,
          rowCode: null,
          date: dateRes.value,
          roomNumber,
          documentNumber,
          description:
            nonZeroBuckets.length > 1
              ? `${effectiveDesc} (${categoryLabel(bucket.category)})`.slice(0, 300)
              : effectiveDesc,
          category: bucket.category,
          amount: bucket.amount,
          notes: cleanNotes ? cleanNotes.slice(0, 1000) : null,
          collections: entryCollections,
        });
      }
    }
  }
}
