import type { InventoryLedgerResponse } from "../types/inventory-ledger-contract";

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatDateVi(ymd?: string | null): string {
  if (!ymd) return "";
  const parts = ymd.split("-");
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function exportS2dLedgerCsv(data: InventoryLedgerResponse): void {
  const ledger = data.ledger;
  if (!ledger) return;

  const lines: string[] = [];
  lines.push(
    csvCell(
      "6. Mẫu S2d-HKD (Theo dõi VL, DC, SP, hàng hóa) Mở cho từng loại sản phẩm, hàng hóa",
    ),
  );
  lines.push(csvCell(`Khách sạn: ${data.hotelName}`));
  lines.push(csvCell(`Tên vật liệu/Hàng hóa: ${ledger.itemName} (${ledger.itemCode})`));
  lines.push(csvCell(`Đơn vị tính: ${ledger.unit}`));
  lines.push(csvCell(`Kỳ sổ: ${formatDateVi(data.from)} - ${formatDateVi(data.to)}`));
  lines.push(
    [
      "STT",
      "Ngày, tháng ghi sổ",
      "Chứng từ - Số hiệu Nhập",
      "Chứng từ - Số hiệu Xuất",
      "Chứng từ - Ngày, tháng",
      "Diễn giải",
      "ĐVT",
      "Nhập - Số lượng",
      "Nhập - Đơn giá",
      "Nhập - Thành tiền",
      "Xuất - Số lượng",
      "Xuất - Đơn giá",
      "Xuất - Thành tiền",
      "Tồn - Số lượng",
      "Tồn - Thành tiền",
    ]
      .map(csvCell)
      .join(","),
  );
  lines.push(
    ["A", "B", "C", "D", "E", "G", "", "1", "2", "3=1x2", "4", "5", "6=4x5", "7", "8"]
      .map(csvCell)
      .join(","),
  );
  lines.push(
    [
      "",
      "",
      "",
      "",
      "",
      "Số dư đầu kỳ:",
      ledger.unit,
      "",
      "",
      "",
      "",
      "",
      "",
      ledger.openingQty,
      ledger.openingAmount,
    ]
      .map(csvCell)
      .join(","),
  );

  for (const row of ledger.rows) {
    if (row.voidedAt) continue;
    lines.push(
      [
        row.stt,
        formatDateVi(row.recordDate),
        row.importVoucherNo ?? "",
        row.exportVoucherNo ?? "",
        formatDateVi(row.voucherDate),
        row.description,
        row.unit,
        row.importQty ?? "",
        row.importUnitPrice ?? "",
        row.importAmount ?? "",
        row.exportQty ?? "",
        row.exportUnitPrice ?? "",
        row.exportAmount ?? "",
        row.balanceQty,
        row.balanceAmount,
      ]
        .map(csvCell)
        .join(","),
    );
  }

  lines.push(
    [
      "",
      "",
      "",
      "",
      "",
      "Cộng phát sinh & Tồn cuối kỳ:",
      ledger.unit,
      ledger.periodImportQty,
      "",
      ledger.periodImportAmount,
      ledger.periodExportQty,
      "",
      ledger.periodExportAmount,
      ledger.closingQty,
      ledger.closingAmount,
    ]
      .map(csvCell)
      .join(","),
  );

  const bom = "\uFEFF";
  const blob = new Blob([bom + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `S2d-HKD_${ledger.itemCode}_${data.from}_${data.to}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
