import { computeS2dLedger, roundInventoryMoney } from "../domain/hotel-inventory-ledger";

describe("hotel-inventory-ledger domain (S2d-HKD)", () => {
  it("computes S2d-HKD running quantity and weighted average valuation without float drift", () => {
    const result = computeS2dLedger({
      openingQty: 50,
      openingAmount: 250,
      from: "2026-07-01",
      defaultImportPrice: 7.7,
      transactions: [
        {
          id: "tx-1",
          itemId: "coca",
          itemName: "Coca",
          itemCode: "COCA",
          defaultImportPrice: 7.7,
          type: "IMPORT",
          recordDate: "2026-07-16",
          voucherNo: "1",
          voucherDate: "2026-07-16",
          roomId: null,
          roomNumber: null,
          description: "Nhập kho coca từ đại lý",
          unitSnapshot: "lon",
          quantity: 72,
          unitPrice: 7.7,
          totalAmount: 554.4,
          notes: null,
          createdByName: "Lễ tân",
          version: 0,
          voidedAt: null,
          voidReason: null,
        },
        {
          id: "tx-2",
          itemId: "coca",
          itemName: "Coca",
          itemCode: "COCA",
          defaultImportPrice: 7.7,
          type: "EXPORT_SALE",
          recordDate: "2026-07-18",
          voucherNo: "1",
          voucherDate: "2026-07-18",
          roomId: "r-403",
          roomNumber: "403",
          description: "Xuất coca P.403",
          unitSnapshot: "lon",
          quantity: 1,
          unitPrice: 15,
          totalAmount: 15,
          notes: null,
          createdByName: "Lễ tân",
          version: 0,
          voidedAt: null,
          voidReason: null,
        },
        {
          id: "tx-3",
          itemId: "coca",
          itemName: "Coca",
          itemCode: "COCA",
          defaultImportPrice: 7.7,
          type: "EXPORT_SALE",
          recordDate: "2026-07-22",
          voucherNo: null,
          voucherDate: "2026-07-22",
          roomId: "r-302",
          roomNumber: "302",
          description: "Xuất coca P.302",
          unitSnapshot: "lon",
          quantity: 2,
          unitPrice: 15,
          totalAmount: 30,
          notes: null,
          createdByName: "Lễ tân",
          version: 0,
          voidedAt: null,
          voidReason: null,
        },
      ],
    });

    expect(result.openingQty).toBe(50);
    expect(result.openingAmount).toBe(250);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]?.balanceQty).toBe(122);
    expect(result.rows[0]?.balanceAmount).toBe(804.4);
    expect(result.rows[1]?.balanceQty).toBe(121);
    expect(result.rows[2]?.balanceQty).toBe(119);
    expect(result.periodImportQty).toBe(72);
    expect(result.periodImportAmount).toBe(554.4);
    expect(result.periodExportQty).toBe(3);
    expect(result.periodExportAmount).toBe(45);
    expect(result.closingQty).toBe(119);
    expect(roundInventoryMoney(0.1 + 0.2)).toBe(0.3);
  });

  it("handles EXPORT_FREE with 0 export revenue while deducting stock and cost", () => {
    const result = computeS2dLedger({
      openingQty: 0,
      openingAmount: 0,
      from: "2026-07-01",
      defaultImportPrice: 3.55,
      transactions: [
        {
          id: "tx-1",
          itemId: "lavie",
          itemName: "Nước Lavie",
          itemCode: "LAVIE",
          defaultImportPrice: 3.55,
          type: "IMPORT",
          recordDate: "2026-07-22",
          voucherNo: "01",
          voucherDate: "2026-07-22",
          roomId: null,
          roomNumber: null,
          description: "Nhập nước lavie ĐL Hằng Hiển",
          unitSnapshot: "chai",
          quantity: 120,
          unitPrice: 3.55,
          totalAmount: 426,
          notes: null,
          createdByName: "Lễ tân",
          version: 0,
          voidedAt: null,
          voidReason: null,
        },
        {
          id: "tx-2",
          itemId: "lavie",
          itemName: "Nước Lavie",
          itemCode: "LAVIE",
          defaultImportPrice: 3.55,
          type: "EXPORT_FREE",
          recordDate: "2026-07-22",
          voucherNo: null,
          voucherDate: "2026-07-22",
          roomId: "r-403",
          roomNumber: "403",
          description: "Xuất nước Free P.403",
          unitSnapshot: "chai",
          quantity: 2,
          unitPrice: 0,
          totalAmount: 0,
          notes: null,
          createdByName: "Lễ tân",
          version: 0,
          voidedAt: null,
          voidReason: null,
        },
      ],
    });

    expect(result.closingQty).toBe(118);
    expect(result.closingAmount).toBe(418.9);
    expect(result.rows[1]?.exportUnitPrice).toBe(0);
    expect(result.rows[1]?.exportAmount).toBe(0);
  });
});
