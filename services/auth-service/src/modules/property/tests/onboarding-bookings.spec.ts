import ExcelJS from "exceljs";
import {
  buildBookingSheet,
  evaluateBookings,
  parseBookingSheet,
} from "../domain/onboarding-bookings";
import type { OnboardingValidationIssue } from "../domain/schemas/hotel-onboarding-excel.schema";

const rooms = [
  {
    rowNumber: 4,
    roomNumber: "001",
    roomTypeName: "Đơn",
    floor: null,
    pricePerNight: 300000,
    maxOccupancy: 2,
  },
];
const booking = {
  rowNumber: 4,
  roomNumber: "001",
  guestDisplayName: "An Nguyễn",
  guestPhone: "0901234567",
  checkIn: "20/01/2099 14:00",
  checkOut: "21/01/2099 12:00",
  guestCount: 2,
  nightlyRate: 0,
  notes: "",
};

describe("4_DatPhong", () => {
  it("roundtrips text, zero and Excel dates as Vietnam wall time", async () => {
    const workbook = new ExcelJS.Workbook();
    buildBookingSheet(workbook);
    const sheet = workbook.getWorksheet("4_DatPhong")!;
    expect(parseBookingSheet(sheet)).toEqual([]);
    sheet.addRow([
      "001",
      booking.guestDisplayName,
      booking.guestPhone,
      new Date("2099-01-20T14:00:00Z"),
      booking.checkOut,
      2,
      0,
    ]);
    const copy = new ExcelJS.Workbook();
    await copy.xlsx.load(await workbook.xlsx.writeBuffer());
    const rows = parseBookingSheet(copy.worksheets[0]);
    expect(rows).toEqual([booking]);
    expect(evaluateBookings(rows, rooms, [])[0].plannedCheckInAt.toISOString()).toBe(
      "2099-01-20T07:00:00.000Z",
    );
  });

  it("rejects overlap while allowing same-minute turnover", () => {
    const issues: OnboardingValidationIssue[] = [];
    const bookings = evaluateBookings(
      [
        booking,
        { ...booking, rowNumber: 5 },
        { ...booking, rowNumber: 6, checkIn: booking.checkOut, checkOut: "22/01/2099 12:00" },
      ],
      rooms,
      issues,
    );
    expect(bookings.map((row) => row.rowNumber)).toEqual([4, 6]);
    expect(issues).toEqual([
      expect.objectContaining({ row: 5, severity: "error", code: "BOOKING_OVERLAP" }),
    ]);
  });

  it.each([
    { roomNumber: "002" },
    { guestCount: 3 },
    { guestCount: 0 },
    { nightlyRate: -1 },
    { guestDisplayName: "" },
    { checkIn: "31/02/2099 12:00" },
    { checkIn: "01/01/2000 12:00" },
    { checkIn: booking.checkOut },
  ])("blocks invalid booking %j", (overrides) => {
    const issues: OnboardingValidationIssue[] = [];
    expect(evaluateBookings([{ ...booking, ...overrides }], rooms, issues)).toEqual([]);
    expect(issues[0]).toMatchObject({ sheet: "4_DatPhong", severity: "error", row: 4 });
  });

  it("does not silently default invalid prices or accept more than 500 bookings", () => {
    const workbook = new ExcelJS.Workbook();
    buildBookingSheet(workbook);
    const sheet = workbook.worksheets[0];
    sheet.getCell("G4").value = "lỗi";
    expect(() => parseBookingSheet(sheet)).toThrow(/dòng 4/);
    for (let i = 4; i <= 504; i++) sheet.getCell(i, 7).value = 0;
    expect(() => parseBookingSheet(sheet)).toThrow(/500/);
  });
});
