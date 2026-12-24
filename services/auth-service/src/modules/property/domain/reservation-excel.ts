import { BadRequestException } from "@nestjs/common";
import ExcelJS from "exceljs";
import { z } from "zod";
import { plainDateAtTime } from "../../../common/time/vietnam-temporal";
import {
  loadExcelWorkbook,
  parseFlexibleYmd,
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
const SOURCE_SHEET = "Kenh dat";
const SOURCE_RANGE = "KenhDatPhong";
const HEADER_ROW = 4;
const FIRST_INPUT_ROW = 8;
const EXAMPLE_NOTES = ["VÍ DỤ · Tạo mới", "VÍ DỤ · Cập nhật"];
const BASE_HEADERS = [
  "Mã đặt phòng",
  "Số phòng",
  "Tên khách",
  "Điện thoại",
  "Nhận phòng",
  "Trả phòng",
  "Số khách",
  "Giá đêm (VNĐ)",
];
const LEGACY_HEADERS = [...BASE_HEADERS, "Ghi chú"];
const HEADERS = [...BASE_HEADERS, "Kênh đặt phòng", "Ghi chú"];
const COLORS = {
  brand: "FF065F46",
  title: "FFD1FAE5",
  header: "FFECFDF5",
  border: "FFD7E7DF",
  white: "FFFFFFFF",
  stripe: "FFF5FAF8",
  ink: "FF1A1C1C",
  muted: "FF464653",
  example: "FFFFF6DB",
  exampleText: "FF735C00",
};
const COLUMN_NOTES = [
  "Để trống khi tạo mới. Dùng mã đặt phòng VietSage khi cập nhật.",
  "Điền đúng số phòng của khách sạn. Bắt buộc khi tạo mới.",
  "Điền tên khách khi tạo mới.",
  "Nhập dạng văn bản để giữ số 0 ở đầu.",
  "Nhập theo dd/mm/yyyy hh:mm, theo giờ khách sạn. Bắt buộc khi tạo mới.",
  "Nhập giờ trả sau giờ nhận phòng. Bắt buộc khi tạo mới.",
  "Nhập số nguyên từ 1 đến 50, trong giới hạn sức chứa của phòng.",
  "Đơn giá một đêm bằng VNĐ. Tạo mới bỏ trống sẽ dùng giá mặc định của phòng.",
  "Chọn nhóm kênh hoặc đối tác của khách sạn trong sheet Kenh dat.",
  "Tối đa 500 ký tự. Với dòng cập nhật, ô trống giữ ghi chú đang có.",
];

const cellsSchema = z.object({
  reservationCode: z.string().max(80, "Mã đặt phòng tối đa 80 ký tự."),
  roomNumber: z.string().max(40, "Số phòng tối đa 40 ký tự."),
  guestName: z.string().max(120, "Tên khách tối đa 120 ký tự."),
  phone: z.string().max(40, "Điện thoại tối đa 40 ký tự."),
  count: z.string().regex(/^(?:[1-9]|[1-4]\d|50)?$/, "Số khách phải là số nguyên từ 1 đến 50."),
  rate: z
    .string()
    .regex(
      /^(?:\d{1,9}(?:\.\d{1,2})?|1000000000(?:\.0{1,2})?)?$/,
      "Giá đêm phải là số từ 0 đến 1 tỷ đồng, tối đa hai chữ số thập phân.",
    ),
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
  phone?: string;
  checkIn?: Date;
  checkOut?: Date;
  guestCount?: number;
  nightlyRate?: number;
  notes?: string;
  source?: string;
  error?: string;
};

function banner(
  sheet: ExcelJS.Worksheet,
  row: number,
  text: string,
  fill: string,
  color: string,
  height: number,
  size = 12,
) {
  sheet.mergeCells(row, 1, row, sheet.columns.length);
  const cell = sheet.getCell(row, 1);
  cell.value = text;
  cell.font = { name: "Calibri", size, bold: true, color: { argb: color } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
  cell.alignment = { vertical: "middle", indent: 1, wrapText: true };
  sheet.getRow(row).height = height;
}

function styleCells(
  row: ExcelJS.Row,
  columnCount: number,
  fill: string,
  color: string,
  bold = false,
) {
  row.height = 23;
  for (let index = 1; index <= columnCount; index += 1) {
    const cell = row.getCell(index);
    cell.font = { name: "Calibri", size: 12, bold, color: { argb: color } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    cell.border = { bottom: { style: "thin", color: { argb: COLORS.border } } };
    cell.alignment = { vertical: "middle", wrapText: true };
  }
}

export async function buildReservationExcelTemplate(partners: ReservationExcelPartner[] = []) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME, {
    views: [{ state: "frozen", ySplit: HEADER_ROW, showGridLines: false }],
  });
  sheet.columns = [19, 12, 24, 17, 22, 22, 11, 18, 30, 32].map((width) => ({ width }));
  for (const column of [1, 2, 4, 9]) sheet.getColumn(column).numFmt = "@";
  for (const column of [5, 6]) sheet.getColumn(column).numFmt = "dd/mm/yyyy hh:mm";
  sheet.getColumn(8).numFmt = "#,##0.##";
  banner(sheet, 1, "Nhập đặt phòng", COLORS.title, COLORS.brand, 34, 18);
  banner(
    sheet,
    2,
    "Tạo mới để trống mã đặt phòng và điền phòng, tên khách, giờ nhận và giờ trả. Cập nhật dùng mã VietSage. Ô trống giữ dữ liệu cũ.",
    COLORS.white,
    COLORS.muted,
    27,
  );
  banner(
    sheet,
    3,
    "Hệ thống bỏ qua hai dòng ví dụ màu vàng. Chọn kênh trong danh sách tại cột Kênh đặt phòng.",
    COLORS.example,
    COLORS.exampleText,
    26,
  );
  const header = sheet.getRow(HEADER_ROW);
  header.values = HEADERS;
  styleCells(header, HEADERS.length, COLORS.header, COLORS.brand, true);
  COLUMN_NOTES.forEach((note, index) => {
    header.getCell(index + 1).note = note;
  });
  header.height = 27;

  const examples = [
    [
      "",
      "101",
      "Nguyễn Minh An",
      "0900000000",
      "25/12/2030 14:00",
      "27/12/2030 12:00",
      2,
      650000,
      "Tự đặt",
      EXAMPLE_NOTES[0],
    ],
    ["DP-MAU-001", "", "", "", "", "28/12/2030 12:00", "", "", "Booking.com", EXAMPLE_NOTES[1]],
  ];
  for (const [index, values] of examples.entries()) {
    const row = sheet.getRow(HEADER_ROW + index + 1);
    row.values = values;
    styleCells(row, HEADERS.length, COLORS.example, COLORS.exampleText);
  }
  banner(
    sheet,
    FIRST_INPUT_ROW - 1,
    `Dữ liệu thật nhập từ dòng ${FIRST_INPUT_ROW} · Tối đa ${RESERVATION_EXCEL_MAX_ROWS} đơn · Ngày giờ theo dd/mm/yyyy hh:mm`,
    COLORS.title,
    COLORS.brand,
    27,
  );

  const sources = workbook.addWorksheet(SOURCE_SHEET, {
    views: [{ state: "frozen", ySplit: 3, showGridLines: false }],
  });
  sources.columns = [{ width: 60 }, { width: 26 }];
  banner(sources, 1, "Kênh đặt phòng", COLORS.title, COLORS.brand, 34, 18);
  banner(
    sources,
    2,
    "Chọn Tự đặt cho lễ tân. Các kênh OTA lấy từ danh mục Channex.",
    COLORS.white,
    COLORS.muted,
    30,
  );
  const sourceHeader = sources.getRow(3);
  sourceHeader.values = ["Giá trị trong file", "Nhóm kênh"];
  styleCells(sourceHeader, 2, COLORS.header, COLORS.brand, true);
  const options = [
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
  for (const [index, values] of options.entries()) {
    const option = sources.addRow(values);
    styleCells(option, 2, index % 2 ? COLORS.stripe : COLORS.white, COLORS.ink);
  }
  workbook.definedNames.add(`'${SOURCE_SHEET}'!$A$4:$A$${sources.rowCount}`, SOURCE_RANGE);

  for (let index = 0; index < RESERVATION_EXCEL_MAX_ROWS; index += 1) {
    const row = sheet.getRow(FIRST_INPUT_ROW + index);
    styleCells(row, HEADERS.length, index % 2 ? COLORS.stripe : COLORS.white, COLORS.ink);
    row.getCell(9).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [SOURCE_RANGE],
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

function readBookingDate(value: unknown, defaultTime: string, timeZone: string): Date | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const iso = value.toISOString();
    return plainDateAtTime(iso.slice(0, 10), iso.slice(11, 19), timeZone);
  }
  if (typeof value !== "string") {
    throw new BadRequestException("Ngày phải theo dd/mm/yyyy hoặc dd/mm/yyyy hh:mm.");
  }
  const match =
    /^(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})(?:[ T]([01]?\d|2[0-3]):([0-5]\d))?$/.exec(
      value.trim(),
    );
  const date = match && parseFlexibleYmd(match[1]);
  if (!date) throw new BadRequestException("Ngày phải theo dd/mm/yyyy hoặc dd/mm/yyyy hh:mm.");
  return plainDateAtTime(
    date,
    match[2] ? `${match[2].padStart(2, "0")}:${match[3]}:00` : defaultTime,
    timeZone,
  );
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
  const matchesHeaders = (headers: string[], row: number) =>
    headers.every((header, index) => readCellText(sheet.getCell(row, index + 1)) === header);
  const useCurrentLayout = matchesHeaders(HEADERS, HEADER_ROW);
  if (!useCurrentLayout && !matchesHeaders(LEGACY_HEADERS, 1)) {
    throw new BadRequestException(
      "Hãy dùng file mẫu và giữ nguyên tên sheet, tiêu đề và thứ tự cột.",
    );
  }
  const inputStart = useCurrentLayout ? FIRST_INPUT_ROW : 2;
  const columns = useCurrentLayout ? HEADERS : LEGACY_HEADERS;
  const rows: ReservationExcelRow[] = [];
  sheet.eachRow((excelRow, row) => {
    if (row < inputStart) return;
    const cells = columns.map((_, index) => excelRow.getCell(index + 1));
    const texts = cells.map(readCellText);
    if (cells.every(({ value }) => value == null || (typeof value === "string" && !value.trim()))) {
      return;
    }
    if (rows.length >= RESERVATION_EXCEL_MAX_ROWS) {
      throw new BadRequestException(
        `Mỗi file chỉ hỗ trợ tối đa ${RESERVATION_EXCEL_MAX_ROWS} đặt phòng.`,
      );
    }
    const [reservationCode, roomNumber, guestName, phone, , , count, rate] = texts;
    const source = useCurrentLayout ? texts[8] : "";
    const notes = texts[useCurrentLayout ? 9 : 8];
    const identity = {
      row,
      reservationCode: reservationCode.slice(0, 80) || undefined,
      roomNumber: roomNumber.slice(0, 40) || undefined,
      guestName: guestName.slice(0, 120) || undefined,
    };
    const invalidCell = cells.find((cell, index) => {
      const value = readCellRawValue(cell);
      return (
        cell.formula ||
        (cell.value != null &&
          typeof value !== "string" &&
          typeof value !== "number" &&
          !((index === 4 || index === 5) && value instanceof Date))
      );
    });
    if (invalidCell) {
      rows.push({
        ...identity,
        error: `Ô ${invalidCell.address} phải chứa giá trị, không dùng công thức.`,
      });
      return;
    }
    if (useCurrentLayout && EXAMPLE_NOTES.includes(notes)) {
      rows.push({
        ...identity,
        error: "Dòng này còn ghi chú ví dụ. Xóa ghi chú mẫu sau khi điền dữ liệu thật.",
      });
      return;
    }
    const result = cellsSchema.safeParse({
      reservationCode,
      roomNumber,
      guestName,
      phone,
      count,
      rate,
      source,
      notes,
    });
    if (!result.success) {
      rows.push({ ...identity, error: result.error.issues[0].message });
      return;
    }
    try {
      const checkIn = readBookingDate(readCellRawValue(cells[4]), "14:00:00", timeZone);
      const checkOut = readBookingDate(readCellRawValue(cells[5]), "12:00:00", timeZone);
      rows.push({
        ...identity,
        phone: phone || undefined,
        checkIn,
        checkOut,
        guestCount: count ? Number(count) : undefined,
        nightlyRate: rate ? Number(rate) : undefined,
        notes: notes || undefined,
        source: source || undefined,
      });
    } catch (error) {
      if (!(error instanceof BadRequestException || error instanceof RangeError)) throw error;
      rows.push({
        ...identity,
        error: "Ngày nhận hoặc trả phòng không hợp lệ. Dùng dd/mm/yyyy hh:mm.",
      });
    }
  });
  if (!rows.length) throw new BadRequestException("File chưa có dòng đặt phòng.");
  return rows;
}
