import ExcelJS from "exceljs";
import { KbttExcelExportService } from "../application/kbtt-excel-export.service";
import {
  BCA_FOREIGN_LOOKUP_SHEET_NAME,
  BCA_FOREIGN_SHEET_NAME,
  BCA_VN_SHEET_NAME,
  formatIsoYmdToBcaExcelDate,
} from "../domain/kbtt-excel-template";
import { getKbttSubmissionDateContext } from "../domain/schemas/kbtt.schema";

describe("KbttExcelExportService", () => {
  const dateCtx = getKbttSubmissionDateContext(new Date());
  const todayIso = `${dateCtx.todayYmd}T07:00:00.000Z`;
  const tomorrowDate = new Date(Date.now() + 2 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const tomorrowIso = `${tomorrowDate}T05:00:00.000Z`;
  const oldArrivalDate = new Date(Date.now() - 5 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const oldArrivalIso = `${oldArrivalDate}T07:00:00.000Z`;
  const oldDepartureDate = new Date(Date.now() - 2 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const oldDepartureIso = `${oldDepartureDate}T05:00:00.000Z`;

  function createService(occupants: any[], declarations: any[] = []) {
    const access = {
      assertHotelAccess: jest.fn().mockResolvedValue(undefined),
      resolveRoomScope: jest.fn().mockResolvedValue({
        hotel: {},
        allowedRoomId: null,
        mode: "HOTEL_WIDE",
      }),
    } as any;
    const repository = {
      findDeclarationsByHotel: jest.fn().mockResolvedValue(declarations),
      listCatalogItems: jest.fn().mockResolvedValue([]),
    } as any;
    const occupantsReadService = {
      getActiveStayOccupants: jest.fn().mockResolvedValue(occupants),
    } as any;

    return new KbttExcelExportService(access, repository, occupantsReadService);
  }

  it("excludes invalid & out-of-window rows by default and exports clean VN + Foreign workbooks without sample data", async () => {
    const occupants = [
      {
        id: "occ-vn-valid",
        stayId: "stay-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        roomNumber: "101",
        isPrimary: true,
        fullName: "Nguyễn Văn An",
        phone: "0912345678",
        identityNumber: "034090001234",
        dateOfBirth: "1990-05-15",
        gender: "M",
        nationality: "VNM",
        residencePlace: "123 Lê Lợi",
        citizenshipKind: "VIETNAMESE",
        stayStatus: "CHECKED_IN",
        reservationCode: "RES-01",
        checkedInAt: new Date(todayIso),
        plannedCheckInAt: new Date(todayIso),
        plannedCheckOutAt: new Date(tomorrowIso),
      },
      {
        id: "occ-vn-invalid",
        stayId: "stay-2",
        hotelId: "hotel-1",
        roomId: "room-2",
        roomNumber: "102",
        isPrimary: true,
        fullName: "Trần Thị Lỗi",
        phone: null,
        identityNumber: null,
        dateOfBirth: "1992-03-10",
        gender: "F",
        nationality: "VNM",
        residencePlace: null,
        citizenshipKind: "VIETNAMESE",
        stayStatus: "CHECKED_IN",
        reservationCode: "RES-02",
        checkedInAt: new Date(todayIso),
        plannedCheckInAt: new Date(todayIso),
        plannedCheckOutAt: new Date(tomorrowIso),
      },
      {
        id: "occ-foreign-valid",
        stayId: "stay-3",
        hotelId: "hotel-1",
        roomId: "room-3",
        roomNumber: "201",
        isPrimary: true,
        fullName: "Hans Mueller",
        phone: null,
        identityNumber: "C01X00T47",
        dateOfBirth: "1988-08-20",
        gender: "M",
        nationality: "DEU",
        residencePlace: null,
        citizenshipKind: "FOREIGN",
        stayStatus: "CHECKED_IN",
        reservationCode: "RES-03",
        checkedInAt: new Date(todayIso),
        plannedCheckInAt: new Date(todayIso),
        plannedCheckOutAt: new Date(tomorrowIso),
      },
      {
        id: "occ-vn-old",
        stayId: "stay-4",
        hotelId: "hotel-1",
        roomId: "room-4",
        roomNumber: "104",
        isPrimary: true,
        fullName: "Lê Minh Cũ",
        phone: "0988777666",
        identityNumber: "034095009999",
        dateOfBirth: "1995-02-20",
        gender: "M",
        nationality: "VNM",
        residencePlace: null,
        citizenshipKind: "VIETNAMESE",
        stayStatus: "CHECKED_IN",
        reservationCode: "RES-04",
        checkedInAt: new Date(oldArrivalIso),
        plannedCheckInAt: new Date(oldArrivalIso),
        plannedCheckOutAt: new Date(oldDepartureIso),
      },
    ];

    const service = createService(occupants);

    // Default: out-of-window blocked
    const preview = await service.previewExport("u1", "r1", "hotel-1", {
      includeSubmitted: false,
      rebaseOutOfWindowToToday: false,
    });

    expect(preview.summary.vietnameseValidCount).toBe(1);
    expect(preview.summary.foreignValidCount).toBe(1);
    expect(preview.summary.invalidCount).toBe(2);
    expect(preview.summary.outOfWindowBlockedCount).toBe(1);

    // Download VN workbook and verify exact structure + zero sample rows
    const vnResult = await service.generateWorkbookBuffer("u1", "r1", "hotel-1", {
      kind: "VIETNAMESE",
      includeSubmitted: false,
      rebaseOutOfWindowToToday: false,
    });
    const vnWb = new ExcelJS.Workbook();
    await vnWb.xlsx.load(vnResult.buffer as any);
    expect(vnWb.worksheets.map((w) => w.name)).toEqual([
      "DS_KHACH_VIET_NAM_LUU_TRU",
      "TINH_THANH",
      "PHUONG_XA",
      "DANH_MUC",
    ]);
    expect(BCA_VN_SHEET_NAME).toBe("DS_KHACH_VIET_NAM_LUU_TRU");
    const vnSheet = vnWb.getWorksheet(BCA_VN_SHEET_NAME)!;
    // Row 1: Title, Row 2: Header, Row 3: Mẫu dữ liệu, Row 4: [EXAMPLE] test row, Row 5: 1 real guest (bold)
    expect(vnSheet.rowCount).toBe(5);
    expect(vnSheet.getRow(4).getCell(1).value).toBe("[EXAMPLE]");
    expect(vnSheet.getRow(4).getCell(2).value).toBe("[TEST] NGUYỄN QUANG MINH");
    expect(vnSheet.getRow(5).getCell(1).value).toBe(1);
    expect(vnSheet.getRow(5).getCell(2).value).toBe("NGUYỄN VĂN AN");
    expect(vnSheet.getRow(5).getCell(2).font?.bold).toBe(true);
    expect(vnSheet.getRow(5).getCell(8).value).toBe("034090001234");
    expect(vnSheet.getRow(5).getCell(8).numFmt).toBe("@");
    expect(vnSheet.getRow(5).getCell(5).value).toBe("VNM - Viet Nam");

    // Download Foreign workbook and verify DEU -> D - Germany mapping & start at Row 4
    const foreignResult = await service.generateWorkbookBuffer("u1", "r1", "hotel-1", {
      kind: "FOREIGN",
      includeSubmitted: false,
      rebaseOutOfWindowToToday: false,
    });
    const foreignWb = new ExcelJS.Workbook();
    await foreignWb.xlsx.load(foreignResult.buffer as any);
    expect(foreignWb.worksheets.map((w) => w.name)).toEqual([
      BCA_FOREIGN_LOOKUP_SHEET_NAME,
      BCA_FOREIGN_SHEET_NAME,
    ]);
    expect(BCA_FOREIGN_LOOKUP_SHEET_NAME).toBe("Lookup");
    expect(BCA_FOREIGN_SHEET_NAME).toBe("KBTT");
    expect(foreignWb.views?.[0]?.activeTab).toBe(1);
    const foreignSheet = foreignWb.getWorksheet(BCA_FOREIGN_SHEET_NAME)!;
    // Row 1: Title, Row 2: Header, Row 3: [TEST] SAMPLE row, Row 4: 1 real foreign guest (bold)
    expect(foreignSheet.rowCount).toBe(4);
    expect(foreignSheet.getRow(3).getCell(1).value).toBe(1);
    expect(foreignSheet.getRow(3).getCell(2).value).toBe("[TEST] SAMPLE");
    expect(foreignSheet.getRow(4).getCell(1).value).toBe(1);
    expect(foreignSheet.getRow(4).getCell(2).value).toBe("HANS MUELLER");
    expect(foreignSheet.getRow(4).getCell(2).font?.bold).toBe(true);
    expect(foreignSheet.getRow(4).getCell(6).value).toBe("D - Germany");
    expect(foreignSheet.getRow(4).getCell(7).value).toBe("C01X00T47");

    // With rebaseOutOfWindowToToday = true: occ-vn-old becomes valid with arrival = today
    const rebasedPreview = await service.previewExport("u1", "r1", "hotel-1", {
      includeSubmitted: false,
      rebaseOutOfWindowToToday: true,
    });
    expect(rebasedPreview.summary.vietnameseValidCount).toBe(2);
    expect(rebasedPreview.summary.rebasedCount).toBe(1);
    expect(rebasedPreview.summary.invalidCount).toBe(1);
    const rebasedRow = rebasedPreview.vietnameseValid.find(
      (r) => r.occupantId === "occ-vn-old",
    );
    expect(rebasedRow?.rebasedToToday).toBe(true);
    expect(rebasedRow?.arrivalDate).toBe(
      formatIsoYmdToBcaExcelDate(dateCtx.todayYmd),
    );
  });
});
