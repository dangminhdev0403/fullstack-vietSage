import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { BreakfastMenuCategoryType, Prisma, ServiceCatalogStatus } from "@prisma/client";
import crypto from "node:crypto";
import { HOTEL_BREAKFAST_ORDERING } from "../../../common/config/hotel-features.registry";
import {
  batchGetSpreadsheetValues,
  getSpreadsheetSheetTitles,
} from "../../../common/import/google-sheets.client";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  HotelAccessService,
  HotelFeatureEntitlementsService,
} from "../../property/property-public";

type SyncMode = "upsert" | "replace";

const LOCALE_ALIASES = [
  { locale: "en", terms: ["tieng anh", "english", "(en)", "_en"] },
  { locale: "zh", terms: ["tieng trung", "chinese", "(zh)", "_zh"] },
  { locale: "ko", terms: ["tieng han", "korean", "(ko)", "_ko"] },
  { locale: "ru", terms: ["tieng nga", "russian", "(ru)", "_ru"] },
  { locale: "hi", terms: ["tieng an do", "hindi", "(hi)", "_hi"] },
] as const;

const PLACEHOLDER_NAMES = new Set(["nhap ten", "enter name", "ten mon", "ten mon an"]);

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function extractSpreadsheetId(urlOrId: string): string {
  const trimmed = urlOrId.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9_-]{20,100}$/.test(trimmed)) return trimmed;
  throw new BadRequestException("URL Google Sheets không hợp lệ. Vui lòng kiểm tra lại đường dẫn.");
}

function parsePrice(raw: string): number {
  const cleaned = raw
    .replace(/[^\d.,-]/g, "")
    .replace(/\./g, "")
    .replace(",", ".");
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : NaN;
}

function parseBooleanCell(raw: string, fallback = true): boolean {
  const norm = normalizeText(raw);
  if (!norm) return fallback;
  if (["co", "yes", "true", "1", "mo", "active", "hien", "bat"].includes(norm)) return true;
  if (["khong", "no", "false", "0", "an", "tat", "inactive", "het"].includes(norm)) return false;
  return fallback;
}

interface ParsedRow {
  rowNumber: number;
  name: string;
  description: string | null;
  price: number;
  isAvailableToday: boolean;
  maxQuantityPerOrder: number;
  sortOrder: number;
  translations: Array<{ locale: string; name: string; description: string | null }>;
}

@Injectable()
export class BreakfastGoogleSheetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hotelAccessService: HotelAccessService,
    private readonly hotelFeatureEntitlementsService: HotelFeatureEntitlementsService,
  ) {}

  private async assertAccessAndFeature(actorUserId: string, activeRoleId: string, hotelId: string) {
    const hotel = await this.hotelAccessService.assertHotelAccess(
      actorUserId,
      activeRoleId,
      hotelId,
    );
    const enabled = await this.hotelFeatureEntitlementsService.getEnabledFeaturesForHotel(hotelId);
    if (!enabled.includes(HOTEL_BREAKFAST_ORDERING)) {
      throw new ForbiddenException({
        code: "HOTEL_FEATURE_DISABLED",
        featureKey: HOTEL_BREAKFAST_ORDERING,
        message: "Tính năng đặt bữa sáng trước chưa được kích hoạt cho khách sạn này",
      });
    }
    return hotel;
  }

  private async fetchBreakfastSheetRows(spreadsheetId: string): Promise<{
    sheetTitle: string;
    rows: string[][];
    workbookHash: string;
  }> {
    const titles = await getSpreadsheetSheetTitles(spreadsheetId);
    if (titles.length === 0) {
      throw new BadRequestException("File Google Sheets không có sheet nào.");
    }

    // Breakfast data lives in the third worksheet. Prefer its exact title, then
    // the third tab by position so a renamed tab cannot silently fall back to
    // the first worksheet.
    const targetTitle =
      titles.find((t) => normalizeText(t) === "danh sach mon an") ??
      titles[2] ??
      titles.find((t) => {
        const norm = normalizeText(t);
        return (
          norm.includes("danh sach mon an") ||
          norm.includes("thuc don sang") ||
          norm.includes("breakfast") ||
          norm.includes("mon an sang")
        );
      }) ??
      titles[0];

    const safeTitle = targetTitle.replace(/'/g, "''");
    const valuesMap = await batchGetSpreadsheetValues(spreadsheetId, [`'${safeTitle}'!A1:Z500`]);
    const firstRange = Object.values(valuesMap)[0];
    const rows: string[][] = Array.isArray(firstRange?.values)
      ? firstRange.values.map((r) =>
          Array.isArray(r)
            ? r.map((c) =>
                typeof c === "string"
                  ? c
                  : typeof c === "number" || typeof c === "boolean"
                    ? String(c)
                    : "",
              )
            : [],
        )
      : [];
    const workbookHash = crypto
      .createHash("sha256")
      .update(JSON.stringify({ sheetTitle: targetTitle, rows }))
      .digest("hex");

    return { sheetTitle: targetTitle, rows, workbookHash };
  }

  private parseRows(rows: string[][]): {
    items: ParsedRow[];
    warnings: string[];
    errors: string[];
  } {
    if (rows.length === 0) {
      return {
        items: [],
        warnings: [],
        errors: ["Sheet dữ liệu đang trống."],
      };
    }

    const headers = rows[0].map((cell) => normalizeText(String(cell ?? "")));
    const findCol = (matcher: (h: string) => boolean): number =>
      headers.findIndex((h) => Boolean(h) && matcher(h));

    const nameViCol = findCol(
      (h) =>
        (h.includes("ten") &&
          (h.includes("tieng viet") || h.includes("mon an") || h === "ten mon")) ||
        h === "ten",
    );
    const descViCol = findCol(
      (h) =>
        h.includes("mo ta") &&
        (h.includes("tieng viet") ||
          !LOCALE_ALIASES.some((l) => l.terms.some((t) => h.includes(t)))),
    );
    const priceCol = findCol((h) => h.includes("gia"));
    const availableCol = findCol(
      (h) => h.includes("mo ban") || h.includes("hien thi") || h.includes("trang thai"),
    );
    const maxQtyCol = findCol((h) => h.includes("toi da"));
    const sortCol = findCol((h) => h.includes("thu tu"));

    const translationCols = LOCALE_ALIASES.map((loc) => ({
      locale: loc.locale,
      nameCol: findCol((h) => h.includes("ten") && loc.terms.some((t) => h.includes(t))),
      descCol: findCol((h) => h.includes("mo ta") && loc.terms.some((t) => h.includes(t))),
    }));

    const errors: string[] = [];
    const warnings: string[] = [];

    if (nameViCol === -1) {
      errors.push('Không tìm thấy cột "Tên món ăn (Tiếng Việt)" trên dòng tiêu đề.');
      return { items: [], warnings, errors };
    }

    const items: ParsedRow[] = [];
    const seenNames = new Set<string>();

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i] ?? [];
      const rowNumber = i + 1;
      const rawName = String(row[nameViCol] ?? "").trim();

      if (!rawName) continue;
      if (PLACEHOLDER_NAMES.has(normalizeText(rawName))) {
        warnings.push(`Dòng ${rowNumber}: Đã bỏ qua dòng chữ mẫu "${rawName}".`);
        continue;
      }

      const normName = normalizeText(rawName);
      if (seenNames.has(normName)) {
        errors.push(`Dòng ${rowNumber}: Trùng tên món "${rawName}".`);
        continue;
      }
      seenNames.add(normName);

      const rawPrice = priceCol >= 0 ? String(row[priceCol] ?? "") : "0";
      const price = parsePrice(rawPrice);
      if (Number.isNaN(price)) {
        errors.push(`Dòng ${rowNumber}: Giá không hợp lệ ("${rawPrice}").`);
        continue;
      }

      const description = descViCol >= 0 ? String(row[descViCol] ?? "").trim() || null : null;
      const isAvailableToday =
        availableCol >= 0 ? parseBooleanCell(String(row[availableCol] ?? ""), true) : true;
      const rawMax = maxQtyCol >= 0 ? Number(row[maxQtyCol] ?? "") : 10;
      const maxQuantityPerOrder =
        Number.isInteger(rawMax) && rawMax >= 1 && rawMax <= 50 ? rawMax : 10;
      const rawSort = sortCol >= 0 ? Number(row[sortCol] ?? "") : i;
      const sortOrder = Number.isInteger(rawSort) && rawSort >= 0 ? rawSort : i;

      const translations: Array<{ locale: string; name: string; description: string | null }> = [];
      for (const tc of translationCols) {
        const trName = tc.nameCol >= 0 ? String(row[tc.nameCol] ?? "").trim() : "";
        const trDesc = tc.descCol >= 0 ? String(row[tc.descCol] ?? "").trim() || null : null;
        if (trName) {
          translations.push({ locale: tc.locale, name: trName, description: trDesc });
        }
      }

      items.push({
        rowNumber,
        name: rawName.slice(0, 160),
        description: description ? description.slice(0, 600) : null,
        price,
        isAvailableToday,
        maxQuantityPerOrder,
        sortOrder,
        translations,
      });
    }

    if (items.length === 0 && errors.length === 0) {
      errors.push("Không có dòng món ăn hợp lệ nào trong sheet.");
    }

    return { items, warnings, errors };
  }

  async preview(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    input: { spreadsheetUrl?: string; mode: SyncMode },
  ) {
    const hotel = await this.assertAccessAndFeature(actorUserId, activeRoleId, hotelId);
    const spreadsheetId = input.spreadsheetUrl?.trim()
      ? extractSpreadsheetId(input.spreadsheetUrl)
      : hotel.googleSheetId;

    if (!spreadsheetId) {
      throw new BadRequestException("Vui lòng nhập đường dẫn Google Sheets để đồng bộ thực đơn.");
    }

    const { sheetTitle, rows, workbookHash } = await this.fetchBreakfastSheetRows(spreadsheetId);
    const parsed = this.parseRows(rows);

    const existingItems = await this.prisma.hotelBreakfastMenuItem.findMany({
      where: { hotelId },
      select: { id: true, name: true, price: true, isAvailableToday: true },
    });
    const existingByNormName = new Map(
      existingItems.map((item) => [normalizeText(item.name), item]),
    );

    const incomingNormNames = new Set(parsed.items.map((item) => normalizeText(item.name)));

    const diff: Array<{
      action: "create" | "update" | "delete";
      name: string;
      price: number;
      isAvailableToday: boolean;
    }> = [];

    let creates = 0;
    let updates = 0;
    let deletes = 0;

    for (const item of parsed.items) {
      const existing = existingByNormName.get(normalizeText(item.name));
      if (existing) {
        updates += 1;
        diff.push({
          action: "update",
          name: item.name,
          price: item.price,
          isAvailableToday: item.isAvailableToday,
        });
      } else {
        creates += 1;
        diff.push({
          action: "create",
          name: item.name,
          price: item.price,
          isAvailableToday: item.isAvailableToday,
        });
      }
    }

    if (input.mode === "replace") {
      for (const existing of existingItems) {
        if (!incomingNormNames.has(normalizeText(existing.name))) {
          deletes += 1;
          diff.push({
            action: "delete",
            name: existing.name,
            price: Number(existing.price),
            isAvailableToday: existing.isAvailableToday,
          });
        }
      }
    }

    return {
      sheetTitle,
      workbookHash,
      mode: input.mode,
      summary: {
        creates,
        create: creates,
        updates,
        update: updates,
        deletes,
        delete: deletes,
        errors: parsed.errors.length,
        warnings: parsed.warnings.length,
      },
      errors: parsed.errors,
      warnings: parsed.warnings,
      diff,
    };
  }

  async commit(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    input: { spreadsheetUrl?: string; expectedHash: string; mode: SyncMode },
  ) {
    const hotel = await this.assertAccessAndFeature(actorUserId, activeRoleId, hotelId);
    const spreadsheetId = input.spreadsheetUrl?.trim()
      ? extractSpreadsheetId(input.spreadsheetUrl)
      : hotel.googleSheetId;

    if (!spreadsheetId) {
      throw new BadRequestException("Vui lòng nhập đường dẫn Google Sheets.");
    }

    const { rows, workbookHash } = await this.fetchBreakfastSheetRows(spreadsheetId);
    if (workbookHash !== input.expectedHash) {
      throw new ConflictException(
        "Dữ liệu trên Google Sheets đã thay đổi. Vui lòng bấm Xem trước lại.",
      );
    }

    const parsed = this.parseRows(rows);
    if (parsed.errors.length > 0) {
      throw new BadRequestException(parsed.errors[0]);
    }

    return this.prisma.$transaction(async (tx) => {
      const existingItems = await tx.hotelBreakfastMenuItem.findMany({
        where: { hotelId },
        select: { id: true, name: true },
      });
      const existingByNormName = new Map<string, { id: string; name: string }>(
        existingItems.map((item) => [normalizeText(item.name), item]),
      );
      const incomingNormNames = new Set(parsed.items.map((item) => normalizeText(item.name)));

      let creates = 0;
      let updates = 0;
      let deletes = 0;

      for (const item of parsed.items) {
        const existing = existingByNormName.get(normalizeText(item.name));
        if (existing) {
          updates += 1;
          await tx.hotelBreakfastMenuItemTranslation.deleteMany({
            where: { menuItemId: existing.id },
          });
          await tx.hotelBreakfastMenuItem.update({
            where: { id: existing.id },
            data: {
              name: item.name,
              description: item.description,
              price: new Prisma.Decimal(item.price),
              isAvailableToday: item.isAvailableToday,
              maxQuantityPerOrder: item.maxQuantityPerOrder,
              sortOrder: item.sortOrder,
              status: ServiceCatalogStatus.ACTIVE,
              translations:
                item.translations.length > 0
                  ? {
                      create: item.translations.map((tr) => ({
                        locale: tr.locale,
                        name: tr.name,
                        description: tr.description,
                      })),
                    }
                  : undefined,
            },
          });
        } else {
          creates += 1;
          await tx.hotelBreakfastMenuItem.create({
            data: {
              hotelId,
              categoryType: BreakfastMenuCategoryType.MAIN,
              name: item.name,
              description: item.description,
              price: new Prisma.Decimal(item.price),
              currency: "VND",
              maxQuantityPerOrder: item.maxQuantityPerOrder,
              sortOrder: item.sortOrder,
              isAvailableToday: item.isAvailableToday,
              status: ServiceCatalogStatus.ACTIVE,
              translations:
                item.translations.length > 0
                  ? {
                      create: item.translations.map((tr) => ({
                        locale: tr.locale,
                        name: tr.name,
                        description: tr.description,
                      })),
                    }
                  : undefined,
            },
          });
        }
      }

      if (input.mode === "replace") {
        const idsToDelete = existingItems
          .filter((existing) => !incomingNormNames.has(normalizeText(existing.name)))
          .map((existing) => existing.id);
        if (idsToDelete.length > 0) {
          const deleted = await tx.hotelBreakfastMenuItem.deleteMany({
            where: { hotelId, id: { in: idsToDelete } },
          });
          deletes = deleted.count;
        }
      }

      return {
        summary: {
          creates,
          create: creates,
          updates,
          update: updates,
          deletes,
          delete: deletes,
        },
      };
    });
  }
}
