import { Temporal } from "@js-temporal/polyfill";
import { BadRequestException } from "@nestjs/common";
import ExcelJS from "exceljs";
import { z } from "zod";
import { plainDateAtTime } from "../../../common/time/vietnam-temporal";
import {
  loadExcelWorkbook,
  normalizeHeaderKey,
  readCellNumber,
  readCellRawValue,
  readCellText,
  XLSX_MIME_TYPE,
} from "./report-excel-utils";
import {
  CHANNEX_RESERVATION_EXCEL_CHANNELS,
  RESERVATION_EXCEL_SOURCE_LABELS,
  reservationExcelPartnerLabel,
  type ReservationExcelPartner,
} from "./reservation-excel-sources";
import { RESERVATION_EXCEL_MAX_ROWS } from "./schemas/reservation-excel.schema";

const SHEET_NAME = "Dat phong";
const ROOM_SHEET = "Phong";
const ROOM_RANGE = "DanhSachPhong";
const SOURCE_SHEET = "Kenh dat";
const SOURCE_RANGE = "KenhDatPhong";
const EXAMPLE_NOTE = "DÒNG MẪU - Hệ thống sẽ bỏ qua dòng này";
const EXAMPLE_NOTES = [EXAMPLE_NOTE, "VÍ DỤ"];
const LEGACY_EXAMPLE_NOTES = ["VÍ DỤ · Tạo mới", "VÍ DỤ · Cập nhật"];

// Current primary 10-column template (column A = Mã đặt phòng OTA; VietSage auto-generates internal code)
const HEADERS = [
  "Mã đặt phòng OTA",
  "Phòng",
  "Tên khách",
  "Điện thoại",
  "Nhận phòng",
  "Trả phòng",
  "Số khách",
  "Giá đêm (VNĐ)",
  "Kênh đặt phòng",
  "Ghi chú",
];

// Previous templates retained for backward compatibility
const V3_HEADERS = [
  "Mã đặt phòng",
  "Mã đặt phòng OTA",
  "Phòng",
  "Tên khách",
  "Điện thoại",
  "Nhận phòng",
  "Trả phòng",
  "Số khách",
  "Giá đêm (VNĐ)",
  "Kênh đặt phòng",
  "Ghi chú",
];

const V2_HEADERS = [
  "Mã đặt phòng",
  "Số phòng",
  "Tên khách",
  "Điện thoại",
  "Nhận phòng",
  "Trả phòng",
  "Số khách",
  "Giá đêm (VNĐ)",
  "Kênh đặt phòng",
  "Ghi chú",
];

const LEGACY_HEADERS = [
  "Mã đặt phòng",
  "Số phòng",
  "Tên khách",
  "Điện thoại",
  "Nhận phòng",
  "Trả phòng",
  "Số khách",
  "Giá đêm (VNĐ)",
  "Ghi chú",
];

export type ReservationExcelRoomOption = {
  roomNumber: string;
  roomTypeName?: string | null;
};

export type ReservationExcelTemplateOptions = {
  partners?: ReservationExcelPartner[];
  rooms?: ReservationExcelRoomOption[];
  roomTypes?: Array<{ name: string }>;
};

const cellsSchema = z.object({
  reservationCode: z.string().max(80, "Mã đặt phòng tối đa 80 ký tự."),
  externalBookingCode: z.string().max(120, "Mã đặt phòng OTA tối đa 120 ký tự."),
  roomNumber: z.string().max(160, "Phòng tối đa 160 ký tự."),
  guestName: z.string().max(120, "Tên khách tối đa 120 ký tự."),
  phone: z.string().max(40, "Điện thoại tối đa 40 ký tự."),
  count: z.string().regex(/^(?:[1-9]|[1-4]\d|50)?$/, "Số khách phải là số nguyên từ 1 đến 50."),
  notes: z.string().max(500, "Ghi chú tối đa 500 ký tự."),
  source: z.string().max(170, "Kênh đặt phòng tối đa 170 ký tự."),
});

type RowIdentity = {
  row: number;
  reservationCode?: string;
  guestName?: string;
  roomNumber?: string;
};

export type ReservationExcelRow = RowIdentity & {
  externalBookingCode?: string;
  phone?: string;
  checkIn?: Date;
  checkOut?: Date;
  guestCount?: number;
  nightlyRate?: number;
  notes?: string;
  source?: string;
  error?: string;
};

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function styleHeaderRow(row: ExcelJS.Row, columnCount: number) {
  row.height = 24;
  for (let index = 1; index <= columnCount; index += 1) {
    const cell = row.getCell(index);
    cell.font = { name: "Calibri", size: 11, bold: true };
    cell.border = { bottom: { style: "thin", color: { argb: "FFD0D7DE" } } };
    cell.alignment = { vertical: "middle" };
  }
}

export function formatReservationExcelRoomOption(room: ReservationExcelRoomOption): string {
  const number = room.roomNumber.trim();
  const typeName = room.roomTypeName?.trim();
  if (!typeName || normalizeHeaderKey(number) === normalizeHeaderKey(typeName)) {
    return number;
  }
  return `${number} - ${typeName}`;
}

export async function buildReservationExcelTemplate(
  input: ReservationExcelPartner[] | ReservationExcelTemplateOptions = {},
) {
  const options: ReservationExcelTemplateOptions = Array.isArray(input)
    ? { partners: input }
    : input;
  const partners = options.partners ?? [];
  const rooms = options.rooms ?? [];
  const roomTypes = options.roomTypes ?? [];

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME, {
    views: [{ state: "frozen", ySplit: 1, showGridLines: true }],
  });
  sheet.columns = [22, 26, 24, 16, 20, 20, 11, 16, 24, 38].map((width) => ({ width }));
  for (const column of [1, 2, 4, 9]) sheet.getColumn(column).numFmt = "@";
  for (const column of [5, 6]) sheet.getColumn(column).numFmt = "dd/mm/yyyy hh:mm";
  sheet.getColumn(8).numFmt = "#,##0";

  const header = sheet.getRow(1);
  header.values = HEADERS;
  styleHeaderRow(header, HEADERS.length);

  // Build room & room-type options sheet (Phong)
  const roomRows: Array<[string, string]> = [];
  const seenRoomOptions = new Set<string>();
  for (const rt of roomTypes) {
    const label = rt.name.trim();
    if (!label) continue;
    const key = normalizeHeaderKey(label);
    if (seenRoomOptions.has(key)) continue;
    seenRoomOptions.add(key);
    roomRows.push([label, "Hạng phòng"]);
  }
  for (const room of rooms) {
    const label = formatReservationExcelRoomOption(room);
    if (!label) continue;
    const key = normalizeHeaderKey(label);
    if (seenRoomOptions.has(key)) continue;
    seenRoomOptions.add(key);
    roomRows.push([label, "Phòng"]);
  }

  if (roomRows.length > 0) {
    const roomSheet = workbook.addWorksheet(ROOM_SHEET, {
      views: [{ state: "frozen", ySplit: 1, showGridLines: true }],
    });
    roomSheet.columns = [{ width: 34 }, { width: 16 }];
    const roomHeader = roomSheet.getRow(1);
    roomHeader.values = ["Giá trị trong file", "Loại"];
    styleHeaderRow(roomHeader, 2);
    for (const values of roomRows) {
      roomSheet.addRow(values);
    }
    workbook.definedNames.add(`'${ROOM_SHEET}'!$A$2:$A$${roomSheet.rowCount}`, ROOM_RANGE);
  }

  // Build single muted example row (row 2)
  const exampleRoom = roomRows[0]?.[0] ?? "101";
  const exampleRow = sheet.getRow(2);
  exampleRow.values = [
    "6277999105",
    exampleRoom,
    "Nguyễn Minh An",
    "0900000000",
    "25/12/2030 14:00",
    "27/12/2030 12:00",
    2,
    650000,
    "Booking.com",
    EXAMPLE_NOTE,
  ];
  for (let index = 1; index <= HEADERS.length; index += 1) {
    exampleRow.getCell(index).font = {
      name: "Calibri",
      size: 11,
      italic: true,
      color: { argb: "FF8C959F" },
    };
  }

  // Build booking source sheet (Kenh dat)
  const sources = workbook.addWorksheet(SOURCE_SHEET, {
    views: [{ state: "frozen", ySplit: 1, showGridLines: true }],
  });
  sources.columns = [{ width: 42 }, { width: 20 }];
  const sourceHeader = sources.getRow(1);
  sourceHeader.values = ["Giá trị trong file", "Nhóm kênh"];
  styleHeaderRow(sourceHeader, 2);
  const sourceOptions = [
    ...Object.values(RESERVATION_EXCEL_SOURCE_LABELS).map((label) => [label, label]),
    ...CHANNEX_RESERVATION_EXCEL_CHANNELS.map((channel) => [
      channel,
      RESERVATION_EXCEL_SOURCE_LABELS.OTA,
    ]),
    ...partners.map((partner) => [
      reservationExcelPartnerLabel(partner),
      RESERVATION_EXCEL_SOURCE_LABELS[partner.category],
    ]),
  ];
  for (const values of sourceOptions) {
    sources.addRow(values);
  }
  workbook.definedNames.add(`'${SOURCE_SHEET}'!$A$2:$A$${sources.rowCount}`, SOURCE_RANGE);

  // Apply data validations to input rows (row 2..row 52 so users can overwrite row 2 or start at row 3)
  for (let rowNumber = 2; rowNumber <= RESERVATION_EXCEL_MAX_ROWS + 2; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    if (roomRows.length > 0) {
      row.getCell(2).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [ROOM_RANGE],
        errorStyle: "warning",
        showErrorMessage: true,
        errorTitle: "Phòng",
        error: "Chọn phòng hoặc hạng phòng trong danh sách của khách sạn.",
      };
    }
    row.getCell(9).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [SOURCE_RANGE],
      errorStyle: "warning",
      showErrorMessage: true,
      errorTitle: "Kênh đặt phòng",
      error: "Chọn nhóm kênh hoặc đối tác trong danh sách.",
    };
  }

  return {
    fileName: "mau-nhap-dat-phong.xlsx",
    mimeType: XLSX_MIME_TYPE,
    base64: Buffer.from(await workbook.xlsx.writeBuffer()).toString("base64"),
  };
}

function isValidPlainDate(ymd: string): boolean {
  try {
    return Temporal.PlainDate.from(ymd).toString() === ymd;
  } catch {
    return false;
  }
}

function formatYmd(year: number, month: number, day: number): string | null {
  const ymd = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isValidPlainDate(ymd) ? ymd : null;
}

function normalizeYear(raw: string): number {
  const year = Number(raw);
  return raw.length === 2 ? 2000 + year : year;
}

function parseExcelSerialDate(serial: number, defaultTime: string, timeZone: string): Date {
  const wholeDays = Math.floor(serial);
  const fraction = serial - wholeDays;
  let dayOffset = 0;
  let time = defaultTime;
  if (fraction > 1e-6) {
    const totalSeconds = Math.round(fraction * 86_400);
    if (totalSeconds >= 86_400) {
      dayOffset = 1;
      time = "00:00:00";
    } else {
      const hours = Math.floor(totalSeconds / 3_600);
      const minutes = Math.floor((totalSeconds % 3_600) / 60);
      const seconds = totalSeconds % 60;
      time = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    }
  }
  const utcDate = new Date(Math.round((wholeDays + dayOffset - 25569) * 86_400_000));
  const ymd = utcDate.toISOString().slice(0, 10);
  if (!isValidPlainDate(ymd)) {
    throw new BadRequestException("Ngày nhận hoặc trả phòng không hợp lệ.");
  }
  return plainDateAtTime(ymd, time, timeZone);
}

function extractTrailingTime(raw: string): { datePart: string; time?: string } {
  const trimmed = raw.trim().replace(/\s+/g, " ");
  const match =
    /^(.*?)(?:[ T]|,\s*)(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:\s*(AM|PM))?(?:Z|[+-]\d{2}:?\d{2})?$/i.exec(
      trimmed,
    );
  if (!match || !match[1].trim()) {
    return { datePart: trimmed };
  }
  let hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = match[4] ? Number(match[4]) : 0;
  const meridiem = match[5]?.toUpperCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return { datePart: trimmed };
    if (meridiem === "AM") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    throw new BadRequestException("Giờ không hợp lệ.");
  }
  return {
    datePart: match[1].trim().replace(/,$/, "").trim(),
    time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`,
  };
}

function parseFlexibleDateString(datePart: string): string | null {
  const cleaned = datePart.trim().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!cleaned) return null;

  // 1. ISO / Y-M-D: 2026-12-26, 2026/12/26, 2026.12.26
  const ymdMatch = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(cleaned);
  if (ymdMatch) {
    return formatYmd(Number(ymdMatch[1]), Number(ymdMatch[2]), Number(ymdMatch[3]));
  }

  // 2. D/M/Y, D-M-Y, D.M.Y (2 or 4 digit year)
  const dmyMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(cleaned);
  if (dmyMatch) {
    return formatYmd(normalizeYear(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]));
  }

  // 3. DD Mon YYYY / DD-Mon-YYYY / DD Mon YY (e.g. "26 Dec 2026", "04 Jan 2027", "26-Dec-26")
  const dMonY = /^(\d{1,2})[\s/.-]+([A-Za-z]+)[\s/.-]+(\d{2}|\d{4})$/.exec(cleaned);
  if (dMonY) {
    const month = MONTH_MAP[dMonY[2].toLowerCase()];
    if (month) return formatYmd(normalizeYear(dMonY[3]), month, Number(dMonY[1]));
  }

  // 4. Mon DD YYYY / Mon-DD-YYYY (e.g. "Dec 26 2026", "December 26, 2026")
  const monDY = /^([A-Za-z]+)[\s/.-]+(\d{1,2})[\s/.-]+(\d{2}|\d{4})$/.exec(cleaned);
  if (monDY) {
    const month = MONTH_MAP[monDY[1].toLowerCase()];
    if (month) return formatYmd(normalizeYear(monDY[3]), month, Number(monDY[2]));
  }

  // 5. YYYY Mon DD / YYYY-Mon-DD (e.g. "2026 Dec 26")
  const yMonD = /^(\d{4})[\s/.-]+([A-Za-z]+)[\s/.-]+(\d{1,2})$/.exec(cleaned);
  if (yMonD) {
    const month = MONTH_MAP[yMonD[2].toLowerCase()];
    if (month) return formatYmd(Number(yMonD[1]), month, Number(yMonD[3]));
  }

  // 6. Vietnamese month label: "26 Thg 12 2026", "26 Tháng 12 2026"
  const viMon = /^(\d{1,2})\s+(?:thg|thang|tháng)\s*(\d{1,2})(?:\s+|[/.-])(\d{2}|\d{4})$/i.exec(
    cleaned,
  );
  if (viMon) {
    return formatYmd(normalizeYear(viMon[3]), Number(viMon[2]), Number(viMon[1]));
  }

  // 7. Pure 8-digit number: YYYYMMDD or DDMMYYYY
  if (/^\d{8}$/.test(cleaned)) {
    const asYmd =
      cleaned.startsWith("19") || cleaned.startsWith("20")
        ? formatYmd(
            Number(cleaned.slice(0, 4)),
            Number(cleaned.slice(4, 6)),
            Number(cleaned.slice(6, 8)),
          )
        : null;
    if (asYmd) return asYmd;
    return formatYmd(
      Number(cleaned.slice(4, 8)),
      Number(cleaned.slice(2, 4)),
      Number(cleaned.slice(0, 2)),
    );
  }

  return null;
}

export function readBookingDate(
  value: unknown,
  defaultTime: string,
  timeZone: string,
): Date | undefined {
  if (value === null || value === undefined || value === "") return undefined;

  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const iso = value.toISOString();
    const hms = iso.slice(11, 19);
    return plainDateAtTime(iso.slice(0, 10), hms === "00:00:00" ? defaultTime : hms, timeZone);
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    if (value > 20_000 && value < 80_000) {
      return parseExcelSerialDate(value, defaultTime, timeZone);
    }
    if (Number.isInteger(value) && value >= 10_000_000 && value <= 99_999_999) {
      const ymd = parseFlexibleDateString(String(value));
      if (ymd) return plainDateAtTime(ymd, defaultTime, timeZone);
    }
    throw new BadRequestException("Ngày nhận hoặc trả phòng không hợp lệ.");
  }

  if (typeof value !== "string") {
    throw new BadRequestException("Ngày nhận hoặc trả phòng không hợp lệ.");
  }

  const trimmed = value.trim();
  if (!trimmed) return undefined;

  // Excel serial number stored as text (e.g. "46382" or "46382.583333")
  if (/^\d{5}(?:\.\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed);
    if (serial > 20_000 && serial < 80_000) {
      return parseExcelSerialDate(serial, defaultTime, timeZone);
    }
  }

  const { datePart, time } = extractTrailingTime(trimmed);
  const ymd = parseFlexibleDateString(datePart);
  if (!ymd) {
    throw new BadRequestException("Ngày nhận hoặc trả phòng không hợp lệ.");
  }
  return plainDateAtTime(ymd, time ?? defaultTime, timeZone);
}

type DetectedLayout = {
  kind: "v4" | "v3" | "v2" | "legacy";
  inputStart: number;
  columnCount: number;
  indices: {
    reservationCode?: number;
    externalBookingCode?: number;
    roomNumber: number;
    guestName: number;
    phone: number;
    checkIn: number;
    checkOut: number;
    count: number;
    rate: number;
    source?: number;
    notes: number;
  };
};

function detectLayout(sheet: ExcelJS.Worksheet): DetectedLayout | null {
  const matchesHeaders = (headers: string[], row: number) =>
    headers.every((header, index) => readCellText(sheet.getCell(row, index + 1)) === header);

  if (matchesHeaders(HEADERS, 1)) {
    return {
      kind: "v4",
      inputStart: 2,
      columnCount: HEADERS.length,
      indices: {
        externalBookingCode: 0,
        roomNumber: 1,
        guestName: 2,
        phone: 3,
        checkIn: 4,
        checkOut: 5,
        count: 6,
        rate: 7,
        source: 8,
        notes: 9,
      },
    };
  }
  if (matchesHeaders(V3_HEADERS, 1)) {
    return {
      kind: "v3",
      inputStart: 2,
      columnCount: V3_HEADERS.length,
      indices: {
        reservationCode: 0,
        externalBookingCode: 1,
        roomNumber: 2,
        guestName: 3,
        phone: 4,
        checkIn: 5,
        checkOut: 6,
        count: 7,
        rate: 8,
        source: 9,
        notes: 10,
      },
    };
  }
  if (matchesHeaders(V2_HEADERS, 4)) {
    return {
      kind: "v2",
      inputStart: 8,
      columnCount: V2_HEADERS.length,
      indices: {
        reservationCode: 0,
        roomNumber: 1,
        guestName: 2,
        phone: 3,
        checkIn: 4,
        checkOut: 5,
        count: 6,
        rate: 7,
        source: 8,
        notes: 9,
      },
    };
  }
  if (matchesHeaders(LEGACY_HEADERS, 1)) {
    return {
      kind: "legacy",
      inputStart: 2,
      columnCount: LEGACY_HEADERS.length,
      indices: {
        reservationCode: 0,
        roomNumber: 1,
        guestName: 2,
        phone: 3,
        checkIn: 4,
        checkOut: 5,
        count: 6,
        rate: 7,
        notes: 8,
      },
    };
  }
  return null;
}

export async function readReservationExcel(
  buffer: Buffer,
  timeZone: string,
): Promise<ReservationExcelRow[]> {
  const workbook = await loadExcelWorkbook(buffer);
  const sheet = workbook.getWorksheet(SHEET_NAME);
  if (!sheet) {
    throw new BadRequestException("Không tìm thấy sheet Dat phong. Hãy dùng file mẫu.");
  }
  const layout = detectLayout(sheet);
  if (!layout) {
    throw new BadRequestException(
      "Hãy dùng file mẫu và giữ nguyên tên sheet, tiêu đề và thứ tự cột.",
    );
  }
  const { indices } = layout;
  const rows: ReservationExcelRow[] = [];
  const seenExternalCodes = new Set<string>();

  sheet.eachRow((excelRow, row) => {
    if (row < layout.inputStart) return;
    const cells = Array.from({ length: layout.columnCount }, (_, index) =>
      excelRow.getCell(index + 1),
    );
    const texts = cells.map(readCellText);
    if (cells.every(({ value }) => value == null || (typeof value === "string" && !value.trim()))) {
      return;
    }

    const notes = texts[indices.notes];
    // In v4/v3 layouts, row 2 is the single muted example row — skip automatically if untouched.
    if (
      (layout.kind === "v4" || layout.kind === "v3") &&
      row === 2 &&
      EXAMPLE_NOTES.includes(notes)
    ) {
      return;
    }

    const reservationCode =
      indices.reservationCode !== undefined ? texts[indices.reservationCode] : "";
    const rawExternalCode =
      indices.externalBookingCode !== undefined ? texts[indices.externalBookingCode] : "";
    const externalBookingCode =
      rawExternalCode === "-" || rawExternalCode === "—" ? "" : rawExternalCode;

    // Deduplicate identical OTA booking codes within the same file (keep first occurrence, clear duplicates).
    if (!reservationCode && externalBookingCode) {
      const normalizedOtaKey = externalBookingCode.trim().toLowerCase();
      if (seenExternalCodes.has(normalizedOtaKey)) {
        return;
      }
      seenExternalCodes.add(normalizedOtaKey);
    }

    if (rows.length >= RESERVATION_EXCEL_MAX_ROWS) {
      throw new BadRequestException(
        `Mỗi file chỉ hỗ trợ tối đa ${RESERVATION_EXCEL_MAX_ROWS} đặt phòng.`,
      );
    }

    const roomNumber = texts[indices.roomNumber];
    const guestName = texts[indices.guestName];
    const phone = texts[indices.phone];
    const count = texts[indices.count];
    const source = indices.source !== undefined ? texts[indices.source] : "";

    const identity = {
      row,
      reservationCode: reservationCode.slice(0, 80) || undefined,
      roomNumber: roomNumber.slice(0, 160) || undefined,
      guestName: guestName.slice(0, 120) || undefined,
    };

    const invalidCell = cells.find((cell, index) => {
      const value = readCellRawValue(cell);
      return (
        cell.formula ||
        (cell.value != null &&
          typeof value !== "string" &&
          typeof value !== "number" &&
          !((index === indices.checkIn || index === indices.checkOut) && value instanceof Date))
      );
    });
    if (invalidCell) {
      rows.push({
        ...identity,
        error: `Ô ${invalidCell.address} phải chứa giá trị, không dùng công thức.`,
      });
      return;
    }

    if (
      ((layout.kind === "v4" || layout.kind === "v3") && EXAMPLE_NOTES.includes(notes)) ||
      (layout.kind === "v2" && LEGACY_EXAMPLE_NOTES.includes(notes))
    ) {
      rows.push({
        ...identity,
        error: "Dòng này còn ghi chú ví dụ. Xóa ghi chú mẫu sau khi điền dữ liệu thật.",
      });
      return;
    }

    const rateParsed = readCellNumber(cells[indices.rate]);
    if (
      rateParsed.invalid ||
      (rateParsed.value !== null &&
        (rateParsed.value < 0 ||
          rateParsed.value > 1_000_000_000 ||
          Math.round(rateParsed.value * 100) !== rateParsed.value * 100))
    ) {
      rows.push({
        ...identity,
        error: "Giá đêm phải là số từ 0 đến 1 tỷ đồng, tối đa hai chữ số thập phân.",
      });
      return;
    }

    const result = cellsSchema.safeParse({
      reservationCode,
      externalBookingCode,
      roomNumber,
      guestName,
      phone,
      count,
      source,
      notes,
    });
    if (!result.success) {
      rows.push({ ...identity, error: result.error.issues[0].message });
      return;
    }

    try {
      const checkIn = readBookingDate(
        readCellRawValue(cells[indices.checkIn]),
        "14:00:00",
        timeZone,
      );
      const checkOut = readBookingDate(
        readCellRawValue(cells[indices.checkOut]),
        "12:00:00",
        timeZone,
      );
      rows.push({
        ...identity,
        externalBookingCode: externalBookingCode || undefined,
        phone: phone || undefined,
        checkIn,
        checkOut,
        guestCount: count ? Number(count) : undefined,
        nightlyRate: rateParsed.value ?? undefined,
        notes: notes || undefined,
        source: source || undefined,
      });
    } catch (error) {
      if (!(error instanceof BadRequestException || error instanceof RangeError)) throw error;
      rows.push({
        ...identity,
        error:
          "Ngày nhận hoặc trả phòng không hợp lệ. Hỗ trợ dd/mm/yyyy, yyyy-mm-dd, 26 Dec 2026 hoặc ngày Excel.",
      });
    }
  });
  if (!rows.length) throw new BadRequestException("File chưa có dòng đặt phòng.");
  return rows;
}
