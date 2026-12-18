import { BadRequestException } from "@nestjs/common";
import type ExcelJS from "exceljs";
import { parseFlexibleYmd, readCellRawValue, readCellText } from "./report-excel-utils";
import type {
  OnboardingBookingRow,
  OnboardingExpandedRoomPreview,
  OnboardingValidationIssue,
} from "./schemas/hotel-onboarding-excel.schema";

const SHEET = "4_DatPhong";
const HEADERS = [
  "Số phòng (*)",
  "Tên khách (*)",
  "Điện thoại",
  "Nhận phòng (*)",
  "Trả phòng (*)",
  "Số khách",
  "Giá / đêm (VNĐ)",
  "Ghi chú",
];

export function buildBookingSheet(workbook: ExcelJS.Workbook): void {
  const sheet = workbook.addWorksheet(SHEET, { views: [{ state: "frozen", ySplit: 3 }] });
  sheet.columns = [16, 28, 20, 23, 23, 14, 21, 35].map((width) => ({ width }));
  for (const index of [1, 3]) sheet.getColumn(index).numFmt = "@";
  for (const index of [4, 5]) sheet.getColumn(index).numFmt = "dd/mm/yyyy hh:mm";
  sheet.getColumn(7).numFmt = "#,##0.##";
  sheet.mergeCells("A1:H1");
  sheet.getCell("A1").value = "4. ĐẶT PHÒNG TƯƠNG LAI (KHÔNG BẮT BUỘC)";
  sheet.mergeCells("A2:H2");
  sheet.getCell("A2").value =
    "Mỗi dòng một lượt đặt cho một phòng trong 3_SoDoPhong, tối đa 500 dòng. Nhập ngày giờ Việt Nam theo dd/MM/yyyy HH:mm. Ví dụ 25/12/2030 14:00.";
  sheet.getCell("A2").alignment = { wrapText: true, vertical: "middle" };
  sheet.getRow(2).height = 34;
  sheet.getRow(3).values = HEADERS;
  for (const n of [1, 3]) {
    const row = sheet.getRow(n);
    row.height = 26;
    row.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF183E35" } };
      cell.alignment = { vertical: "middle", indent: 1 };
    });
  }
}

function bookingCell(cell: ExcelJS.Cell, column: number): string {
  const value = readCellRawValue(cell);
  if (value instanceof Date && Number.isFinite(value.getTime()) && (column === 4 || column === 5)) {
    // Excel stores wall-clock fields. ExcelJS exposes these in UTC even for Vietnamese dates.
    const iso = value.toISOString();
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`;
  }
  if (cell.value == null) return "";
  if (typeof value !== "number" && typeof value !== "string") {
    throw new BadRequestException(
      `Không đọc được ô ${SHEET}!${cell.address}. Hãy dán dưới dạng giá trị.`,
    );
  }
  return String(value).trim();
}

export function parseBookingSheet(sheet: ExcelJS.Worksheet): OnboardingBookingRow[] {
  if (HEADERS.some((label, i) => readCellText(sheet.getCell(3, i + 1)) !== label)) {
    throw new BadRequestException(`Hãy giữ nguyên tiêu đề và thứ tự cột dòng 3 của ${SHEET}.`);
  }
  const rows: OnboardingBookingRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= 3) return;
    const cells = HEADERS.map((_, i) => bookingCell(row.getCell(i + 1), i + 1));
    if (!cells.some(Boolean)) return;
    if (rows.length >= 500)
      throw new BadRequestException(`${SHEET} chỉ hỗ trợ tối đa 500 lượt đặt phòng.`);
    const [roomNumber, guestDisplayName, guestPhone, checkIn, checkOut, count, rate, notes] = cells;
    if ((count && !/^\d+$/.test(count)) || (rate && !/^\d+(\.\d{1,2})?$/.test(rate))) {
      throw new BadRequestException(
        `${SHEET} dòng ${rowNumber} có số khách hoặc giá đêm không hợp lệ. Hãy nhập dạng số.`,
      );
    }
    rows.push({
      rowNumber,
      roomNumber,
      guestDisplayName,
      guestPhone,
      checkIn,
      checkOut,
      notes,
      guestCount: count ? Number(count) : null,
      nightlyRate: rate ? Number(rate) : null,
    });
  });
  return rows;
}

function bookingTime(text: string): Date | null {
  const match = /^(\d{1,2}\/\d{1,2}\/\d{4})\s+([01]?\d|2[0-3]):([0-5]\d)$/.exec(text);
  if (!match) return null;
  const date = parseFlexibleYmd(match[1]);
  return date ? new Date(`${date}T${match[2].padStart(2, "0")}:${match[3]}:00+07:00`) : null;
}

type Booking = OnboardingBookingRow & { plannedCheckInAt: Date; plannedCheckOutAt: Date };

export function evaluateBookings(
  rows: OnboardingBookingRow[],
  rooms: OnboardingExpandedRoomPreview[],
  issues: OnboardingValidationIssue[],
): Booking[] {
  if (rows.length > 500)
    throw new BadRequestException(`${SHEET} chỉ hỗ trợ tối đa 500 lượt đặt phòng.`);
  const byRoom = new Map(rooms.map((room) => [room.roomNumber.toUpperCase(), room]));
  const valid: Booking[] = [];
  const now = Date.now();
  for (const row of rows) {
    const fail = (code: string, message: string) => {
      issues.push({ severity: "error", sheet: SHEET, row: row.rowNumber, code, message });
    };
    const room = byRoom.get(row.roomNumber.trim().toUpperCase());
    const plannedCheckInAt = bookingTime(row.checkIn);
    const plannedCheckOutAt = bookingTime(row.checkOut);
    if (!room || row.roomNumber.length > 80) {
      fail("BOOKING_ROOM", "Số phòng phải khớp với một phòng hợp lệ trong sơ đồ phòng.");
    } else if (row.guestDisplayName.trim().length < 2 || row.guestDisplayName.length > 120) {
      fail("BOOKING_NAME", "Tên khách cần từ 2 đến 120 ký tự.");
    } else if (row.guestPhone.length > 40 || row.notes.length > 500) {
      fail("BOOKING_TEXT", "Điện thoại tối đa 40 ký tự và ghi chú tối đa 500 ký tự.");
    } else if (
      row.guestCount !== null &&
      (!Number.isInteger(row.guestCount) ||
        row.guestCount < 1 ||
        row.guestCount > (room.maxOccupancy ?? 50))
    ) {
      fail("BOOKING_CAPACITY", `Số khách phải từ 1 đến ${room.maxOccupancy ?? 50}.`);
    } else if (
      row.nightlyRate !== null &&
      (!Number.isFinite(row.nightlyRate) || row.nightlyRate < 0 || row.nightlyRate > 1_000_000_000)
    ) {
      fail("BOOKING_RATE", "Giá đêm không hợp lệ.");
    } else if (!plannedCheckInAt || !plannedCheckOutAt) {
      fail("BOOKING_DATE", "Nhập ngày giờ nhận và trả phòng theo dd/MM/yyyy HH:mm.");
    } else if (plannedCheckInAt.getTime() <= now || plannedCheckOutAt <= plannedCheckInAt) {
      fail("BOOKING_TIME", "Giờ nhận phải ở tương lai và giờ trả phải sau giờ nhận.");
    } else {
      const conflict = valid.find(
        (other) =>
          other.roomNumber === room.roomNumber &&
          other.plannedCheckInAt < plannedCheckOutAt &&
          plannedCheckInAt < other.plannedCheckOutAt,
      );
      if (conflict) {
        fail(
          "BOOKING_OVERLAP",
          `Phòng ${room.roomNumber} bị trùng lịch với dòng ${conflict.rowNumber}.`,
        );
      } else {
        valid.push({ ...row, roomNumber: room.roomNumber, plannedCheckInAt, plannedCheckOutAt });
      }
    }
  }
  return valid;
}
