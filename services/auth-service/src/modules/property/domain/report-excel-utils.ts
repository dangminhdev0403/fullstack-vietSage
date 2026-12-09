import { Temporal } from "@js-temporal/polyfill";
import { BadRequestException } from "@nestjs/common";
import ExcelJS from "exceljs";
import { createHash } from "node:crypto";
import { z } from "zod";

export const MAX_EXCEL_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_EXCEL_ROWS = 2_000;
export const XLSX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const excelImportFileSchema = z
  .object({
    fileName: z
      .string()
      .trim()
      .min(1, "Vui lòng chọn file Excel (.xlsx)")
      .max(200, "Tên file quá dài")
      .refine(
        (name) => name.toLowerCase().endsWith(".xlsx"),
        "Chỉ hỗ trợ file Excel định dạng .xlsx",
      ),
    fileBase64: z
      .string()
      .trim()
      .min(1, "Nội dung file Excel trống")
      .max(8_000_000, "Dung lượng file Excel vượt quá giới hạn 5MB"),
  })
  .strict();

export type ExcelImportFileInput = z.infer<typeof excelImportFileSchema>;

export interface ReportExcelTemplateResponse {
  fileName: string;
  mimeType: string;
  base64: string;
}

export interface ReportExcelIssue {
  severity: "error" | "warning";
  sheet: string;
  row?: number;
  column?: string;
  code: string;
  message: string;
}

export function decodeExcelBase64(fileBase64: string): Buffer {
  const cleaned = fileBase64.includes(",")
    ? fileBase64.slice(fileBase64.indexOf(",") + 1).trim()
    : fileBase64.trim();

  if (!cleaned) {
    throw new BadRequestException("Nội dung file Excel trống.");
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(cleaned, "base64");
  } catch {
    throw new BadRequestException("Không thể đọc dữ liệu file Excel.");
  }

  if (buffer.length === 0) {
    throw new BadRequestException("File Excel trống.");
  }
  if (buffer.length > MAX_EXCEL_FILE_BYTES) {
    throw new BadRequestException("File Excel vượt quá giới hạn 5MB.");
  }
  // OOXML (.xlsx) is a ZIP archive starting with local file header PK\x03\x04
  if (
    buffer.length < 4 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    throw new BadRequestException(
      "File không đúng định dạng Excel .xlsx hợp lệ. Vui lòng lưu lại dưới dạng .xlsx.",
    );
  }
  return buffer;
}

export async function loadExcelWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  try {
    // ExcelJS typing expects Node Buffer (generic Buffer<ArrayBufferLike> in @types/node 24)
    await workbook.xlsx.load(buffer as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
  } catch {
    throw new BadRequestException(
      "Không thể đọc file Excel .xlsx. File có thể bị hỏng hoặc đang được bảo vệ mật khẩu.",
    );
  }
  if (workbook.worksheets.length === 0) {
    throw new BadRequestException("File Excel không có trang tính (sheet) nào.");
  }
  return workbook;
}

export function normalizeHeaderKey(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function readCellRawValue(cell: ExcelJS.Cell | undefined): unknown {
  if (!cell) return null;
  const val = cell.value;
  if (val === null || val === undefined) return null;
  if (typeof val === "object") {
    if (val instanceof Date) return val;
    if ("result" in val) {
      return (val as { result?: unknown }).result ?? null;
    }
    if ("richText" in val && Array.isArray((val as { richText?: unknown }).richText)) {
      return (val as { richText: Array<{ text?: string }> }).richText
        .map((part) => part.text ?? "")
        .join("");
    }
    if ("text" in val && typeof (val as { text?: unknown }).text === "string") {
      return (val as { text: string }).text;
    }
  }
  return val;
}

function stringifyPrimitiveCellValue(raw: unknown): string {
  if (
    typeof raw === "string" ||
    typeof raw === "number" ||
    typeof raw === "boolean" ||
    typeof raw === "bigint"
  ) {
    return String(raw).trim();
  }
  return "";
}

export function readCellText(cell: ExcelJS.Cell | undefined): string {
  const raw = readCellRawValue(cell);
  if (raw === null || raw === undefined) return "";
  if (raw instanceof Date) {
    return formatUtcDateYmd(raw);
  }
  return stringifyPrimitiveCellValue(raw);
}

export function readCellNumber(cell: ExcelJS.Cell | undefined): {
  value: number | null;
  invalid: boolean;
} {
  const raw = readCellRawValue(cell);
  if (raw === null || raw === undefined) return { value: null, invalid: false };
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? { value: raw, invalid: false } : { value: null, invalid: true };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { value: null, invalid: false };
    // Strip currency labels / spaces
    const compact = trimmed.replace(/\s+/g, "").replace(/(vnd|vnđ|đ|₫)$/i, "");
    if (!compact) return { value: null, invalid: false };
    let normalized = compact;
    const dotCount = (compact.match(/\./g) ?? []).length;
    const commaCount = (compact.match(/,/g) ?? []).length;
    if (dotCount > 0 && commaCount > 0) {
      // Determine decimal separator by rightmost punctuation
      if (compact.lastIndexOf(",") > compact.lastIndexOf(".")) {
        normalized = compact.replace(/\./g, "").replace(",", ".");
      } else {
        normalized = compact.replace(/,/g, "");
      }
    } else if (dotCount > 1) {
      normalized = compact.replace(/\./g, "");
    } else if (commaCount > 1) {
      normalized = compact.replace(/,/g, "");
    } else if (dotCount === 1) {
      const [, dec = ""] = compact.split(".");
      // e.g. "120.000" -> thousands separator; "12.5" -> decimal
      normalized = dec.length === 3 ? compact.replace(".", "") : compact;
    } else if (commaCount === 1) {
      const [, dec = ""] = compact.split(",");
      normalized = dec.length === 3 ? compact.replace(",", "") : compact.replace(",", ".");
    }
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed)) {
      return { value: null, invalid: true };
    }
    return { value: parsed, invalid: false };
  }
  return { value: null, invalid: true };
}

function formatUtcDateYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isValidPlainDate(ymd: string): boolean {
  try {
    return Temporal.PlainDate.from(ymd).toString() === ymd;
  } catch {
    return false;
  }
}

export function parseFlexibleYmd(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (isoMatch) {
    const ymd = `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
    return isValidPlainDate(ymd) ? ymd : null;
  }

  const vnMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (vnMatch) {
    const ymd = `${vnMatch[3]}-${vnMatch[2].padStart(2, "0")}-${vnMatch[1].padStart(2, "0")}`;
    return isValidPlainDate(ymd) ? ymd : null;
  }

  return null;
}

export function readCellYmd(cell: ExcelJS.Cell | undefined): {
  value: string | null;
  invalid: boolean;
} {
  const raw = readCellRawValue(cell);
  if (raw === null || raw === undefined) return { value: null, invalid: false };
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { value: null, invalid: true };
    const ymd = formatUtcDateYmd(raw);
    return isValidPlainDate(ymd) ? { value: ymd, invalid: false } : { value: null, invalid: true };
  }
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 20_000 && raw < 80_000) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Math.round((raw - 25569) * 86_400_000);
    const ymd = formatUtcDateYmd(new Date(utcMs));
    return isValidPlainDate(ymd) ? { value: ymd, invalid: false } : { value: null, invalid: true };
  }
  const text = stringifyPrimitiveCellValue(raw);
  if (!text) return { value: null, invalid: false };
  const parsed = parseFlexibleYmd(text);
  return parsed ? { value: parsed, invalid: false } : { value: null, invalid: true };
}

export function readCellTimeHm(
  cell: ExcelJS.Cell | undefined,
): { hour: number; minute: number } | null {
  const raw = readCellRawValue(cell);
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return { hour: raw.getUTCHours(), minute: raw.getUTCMinutes() };
  }
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw < 1) {
    const totalMinutes = Math.round(raw * 24 * 60);
    const hour = Math.floor(totalMinutes / 60) % 24;
    const minute = totalMinutes % 60;
    return { hour, minute };
  }
  const text = stringifyPrimitiveCellValue(raw);
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

export function sha256Hex(parts: Array<string | number | null | undefined>): string {
  return createHash("sha256")
    .update(parts.map((part) => String(part ?? "")).join("|"))
    .digest("hex");
}

export function sanitizeSafeExcelText(value: string): string {
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}
