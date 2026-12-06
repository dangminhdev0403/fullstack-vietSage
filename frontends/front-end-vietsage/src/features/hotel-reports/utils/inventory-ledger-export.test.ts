import assert from "node:assert/strict";
import test from "node:test";
import type { InventoryLedgerResponse } from "../types/inventory-ledger-contract";
// @ts-expect-error Node strip-types requires explicit extensions.
import { buildInventoryExportFilename, buildS2dLedgerWorkbook } from "./inventory-ledger-export.ts";

function unzipEntries(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map<string, string>();
  let offset = 0;
  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const dataLen = view.getUint32(offset + 18, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const xml = decoder.decode(bytes.subarray(dataStart, dataStart + dataLen));
    entries.set(name, xml);
    offset = dataStart + dataLen;
  }
  return entries;
}

function sampleResponse(): InventoryLedgerResponse {
  return {
    hotelId: "hotel-1",
    hotelName: "A21 Hotel",
    timeZone: "Asia/Ho_Chi_Minh",
    currency: "VND",
    from: "2026-12-01",
    to: "2026-12-06",
    periodMonth: "2026-12",
    canManageItems: true,
    canLockPeriod: true,
    canInsertTransactions: true,
    selectedItemId: "item-1",
    categories: [],
    items: [],
    rooms: [],
    ledger: null,
    ledgers: [
      {
        itemId: "item-1",
        itemCode: "COCA",
        itemName: "Coca",
        unit: "lon",
        openingQty: 10,
        openingAmount: 77000,
        rows: [
          {
            id: "tx-1",
            stt: 1,
            itemId: "item-1",
            itemName: "Coca",
            itemCode: "COCA",
            type: "IMPORT",
            recordDate: "2026-12-06",
            importVoucherNo: "PN01",
            exportVoucherNo: null,
            voucherDate: "2026-12-06",
            roomId: null,
            roomNumber: null,
            description: "Nhập kho Coca từ đại lý",
            unit: "lon",
            importQty: 1,
            importUnitPrice: 7700,
            importAmount: 7700,
            exportQty: null,
            exportUnitPrice: null,
            exportAmount: null,
            balanceQty: 11,
            balanceAmount: 84700,
            notes: null,
            createdByName: null,
            version: 1,
            voidedAt: null,
            voidReason: null,
          },
          {
            id: "tx-void",
            stt: 2,
            itemId: "item-1",
            itemName: "Coca",
            itemCode: "COCA",
            type: "EXPORT_SALE",
            recordDate: "2026-12-06",
            importVoucherNo: null,
            exportVoucherNo: null,
            voucherDate: "2026-12-06",
            roomId: null,
            roomNumber: null,
            description: "Đã hủy",
            unit: "lon",
            importQty: null,
            importUnitPrice: null,
            importAmount: null,
            exportQty: 1,
            exportUnitPrice: 15000,
            exportAmount: 15000,
            balanceQty: 10,
            balanceAmount: 77000,
            notes: null,
            createdByName: null,
            version: 1,
            voidedAt: "2026-12-06T10:00:00.000Z",
            voidReason: "Sai số",
          },
        ],
        periodImportQty: 1,
        periodImportAmount: 7700,
        periodExportQty: 0,
        periodExportAmount: 0,
        closingQty: 11,
        closingAmount: 84700,
        isLocked: false,
      },
      {
        itemId: "item-2",
        itemCode: "LAVIE",
        itemName: "Nước suối Lavie [500ml]",
        unit: "chai",
        openingQty: 20,
        openingAmount: 70000,
        rows: [],
        periodImportQty: 0,
        periodImportAmount: 0,
        periodExportQty: 0,
        periodExportAmount: 0,
        closingQty: 20,
        closingAmount: 70000,
        isLocked: false,
      },
    ],
  };
}

test("buildInventoryExportFilename formats phiếu_kho_Tháng_tên_khach_sạn", () => {
  assert.equal(
    buildInventoryExportFilename({
      from: "2026-12-01",
      to: "2026-12-06",
      hotelName: "A21 Hotel",
    }),
    "phiếu_kho_Tháng_12_2026_A21_Hotel.xlsx",
  );
  assert.equal(
    buildInventoryExportFilename({
      from: "2026-11-01",
      to: "2026-12-06",
      hotelName: "A21 / Hotel",
    }),
    "phiếu_kho_Tháng_11_2026-12_2026_A21_Hotel.xlsx",
  );
});

test("buildS2dLedgerWorkbook exports all items as sheets with wide date columns", () => {
  const entries = unzipEntries(buildS2dLedgerWorkbook(sampleResponse()));
  const workbook = entries.get("xl/workbook.xml") ?? "";
  assert.match(workbook, /sheet name="Coca"/);
  assert.match(workbook, /sheet name="Nước suối Lavie 500ml"/);

  const sheet1 = entries.get("xl/worksheets/sheet1.xml") ?? "";
  assert.match(sheet1, /<col min="2" max="2" width="16" customWidth="1"\/>/);
  assert.match(sheet1, /<col min="5" max="5" width="16" customWidth="1"\/>/);
  assert.match(sheet1, /06\/12\/2026/);
  assert.doesNotMatch(sheet1, /Đã hủy/);
  assert.ok(entries.has("xl/worksheets/sheet2.xml"));
});
