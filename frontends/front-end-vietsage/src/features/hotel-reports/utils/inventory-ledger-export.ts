import type {
  InventoryItemLedger,
  InventoryLedgerResponse,
} from "../types/inventory-ledger-contract";

type CellValue = string | number | null | undefined;

const encoder = new TextEncoder();

function columnName(index: number): string {
  let n = index + 1;
  let label = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatDateVi(ymd?: string | null): string {
  if (!ymd) return "";
  const parts = ymd.split("-");
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned = raw
    .replace(/[\\/*?:[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^'+|'+$/g, "");
  const base = cleaned || "Vat_tu";
  let candidate = base.slice(0, 31).replace(/'+$/g, "") || "Vat_tu";
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tag = ` (${suffix++})`;
    candidate = `${base.slice(0, 31 - tag.length).replace(/'+$/g, "")}${tag}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export function buildInventoryExportFilename(
  data: Pick<InventoryLedgerResponse, "from" | "to" | "hotelName">,
): string {
  const fromYm = data.from.slice(0, 7);
  const toYm = data.to.slice(0, 7);
  const [fy, fm] = fromYm.split("-");
  const [ty, tm] = toYm.split("-");
  const monthPart =
    fromYm === toYm
      ? `Tháng_${fm}_${fy}`
      : `Tháng_${fm}_${fy}-${tm}_${ty}`;
  const safeHotel =
    data.hotelName
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, "_") || "Khach_san";
  return `phiếu_kho_${monthPart}_${safeHotel}.xlsx`;
}

function cellXml(
  value: CellValue,
  column: number,
  row: number,
  styleIndex: number,
): string {
  const address = `${columnName(column)}${row}`;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return `<c r="${address}" s="${styleIndex}"/>`;
    }
    return `<c r="${address}" s="${styleIndex}"><v>${value}</v></c>`;
  }
  if (value === null || value === undefined || value === "") {
    return `<c r="${address}" s="${styleIndex}"/>`;
  }
  return `<c r="${address}" s="${styleIndex}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function rowXml(rowNumber: number, cells: string[], height?: number): string {
  const ht = height ? ` ht="${height}" customHeight="1"` : "";
  return `<row r="${rowNumber}"${ht}>${cells.join("")}</row>`;
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf><xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

const COLUMN_WIDTHS = [
  7, // A: STT
  16, // B: Ngày, tháng ghi sổ
  15, // C: Số hiệu Nhập
  15, // D: Số hiệu Xuất
  16, // E: Chứng từ - Ngày, tháng
  36, // F: Diễn giải
  10, // G: ĐVT
  12, // H: Nhập - SL
  14, // I: Nhập - Đơn giá
  16, // J: Nhập - Thành tiền
  12, // K: Xuất - SL
  14, // L: Xuất - Đơn giá
  16, // M: Xuất - Thành tiền
  12, // N: Tồn - SL
  16, // O: Tồn - Thành tiền
];

function ledgerSheetXml(
  data: Pick<InventoryLedgerResponse, "hotelName" | "from" | "to">,
  ledger: InventoryItemLedger,
): string {
  const colsXml = COLUMN_WIDTHS.map(
    (width, idx) =>
      `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`,
  ).join("");

  const rows: string[] = [];
  rows.push(rowXml(1, [cellXml(`Khách sạn: ${data.hotelName}`, 0, 1, 2)]));
  rows.push(
    rowXml(2, [
      cellXml(`Tên vật liệu/Hàng hóa: ${ledger.itemName}`, 0, 2, 2),
    ]),
  );
  rows.push(rowXml(3, [cellXml(`Đơn vị tính: ${ledger.unit}`, 0, 3, 2)]));
  rows.push(rowXml(4, [cellXml("Đơn vị tiền tệ: VND", 0, 4, 2)]));
  rows.push(
    rowXml(5, [
      cellXml(`Kỳ sổ: ${formatDateVi(data.from)} - ${formatDateVi(data.to)}`, 0, 5, 2),
    ]),
  );

  const headers = [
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
  ];
  rows.push(
    rowXml(
      6,
      headers.map((h, i) => cellXml(h, i, 6, 3)),
      30,
    ),
  );

  const subHeaders = [
    "A",
    "B",
    "C",
    "D",
    "E",
    "G",
    "",
    "1",
    "2",
    "3=1x2",
    "4",
    "5",
    "6=4x5",
    "7",
    "8",
  ];
  rows.push(
    rowXml(
      7,
      subHeaders.map((h, i) => cellXml(h, i, 7, 3)),
      20,
    ),
  );

  rows.push(
    rowXml(8, [
      cellXml("", 0, 8, 8),
      cellXml("", 1, 8, 8),
      cellXml("", 2, 8, 8),
      cellXml("", 3, 8, 8),
      cellXml("", 4, 8, 8),
      cellXml("Số dư đầu kỳ:", 5, 8, 8),
      cellXml(ledger.unit, 6, 8, 8),
      cellXml("", 7, 8, 9),
      cellXml("", 8, 8, 9),
      cellXml("", 9, 8, 9),
      cellXml("", 10, 8, 9),
      cellXml("", 11, 8, 9),
      cellXml("", 12, 8, 9),
      cellXml(ledger.openingQty, 13, 8, 9),
      cellXml(Math.round(ledger.openingAmount), 14, 8, 9),
    ]),
  );

  let currentRow = 9;
  for (const row of ledger.rows) {
    if (row.voidedAt) continue;
    rows.push(
      rowXml(currentRow, [
        cellXml(row.stt, 0, currentRow, 5),
        cellXml(formatDateVi(row.recordDate), 1, currentRow, 5),
        cellXml(row.importVoucherNo ?? "", 2, currentRow, 5),
        cellXml(row.exportVoucherNo ?? "", 3, currentRow, 5),
        cellXml(formatDateVi(row.voucherDate), 4, currentRow, 5),
        cellXml(row.description, 5, currentRow, 4),
        cellXml(row.unit, 6, currentRow, 5),
        cellXml(row.importQty && row.importQty > 0 ? row.importQty : "", 7, currentRow, 6),
        cellXml(
          row.importUnitPrice !== null && row.importUnitPrice !== undefined
            ? Math.round(row.importUnitPrice)
            : "",
          8,
          currentRow,
          7,
        ),
        cellXml(
          row.importAmount !== null && row.importAmount !== undefined
            ? Math.round(row.importAmount)
            : "",
          9,
          currentRow,
          7,
        ),
        cellXml(row.exportQty && row.exportQty > 0 ? row.exportQty : "", 10, currentRow, 6),
        cellXml(
          row.exportUnitPrice !== null && row.exportUnitPrice !== undefined
            ? Math.round(row.exportUnitPrice)
            : "",
          11,
          currentRow,
          7,
        ),
        cellXml(
          row.exportAmount !== null && row.exportAmount !== undefined
            ? Math.round(row.exportAmount)
            : "",
          12,
          currentRow,
          7,
        ),
        cellXml(row.balanceQty, 13, currentRow, 6),
        cellXml(Math.round(row.balanceAmount), 14, currentRow, 7),
      ]),
    );
    currentRow++;
  }

  rows.push(
    rowXml(currentRow, [
      cellXml("", 0, currentRow, 8),
      cellXml("", 1, currentRow, 8),
      cellXml("", 2, currentRow, 8),
      cellXml("", 3, currentRow, 8),
      cellXml("", 4, currentRow, 8),
      cellXml("Cộng phát sinh & Tồn cuối kỳ:", 5, currentRow, 8),
      cellXml(ledger.unit, 6, currentRow, 8),
      cellXml(ledger.periodImportQty, 7, currentRow, 9),
      cellXml("", 8, currentRow, 9),
      cellXml(Math.round(ledger.periodImportAmount), 9, currentRow, 9),
      cellXml(ledger.periodExportQty, 10, currentRow, 9),
      cellXml("", 11, currentRow, 9),
      cellXml(Math.round(ledger.periodExportAmount), 12, currentRow, 9),
      cellXml(ledger.closingQty, 13, currentRow, 9),
      cellXml(Math.round(ledger.closingAmount), 14, currentRow, 9),
    ]),
  );

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"/></sheetViews>',
    `<cols>${colsXml}</cols>`,
    `<sheetData>${rows.join("")}</sheetData>`,
    "</worksheet>",
  ].join("");
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(parts: Record<string, string>): Uint8Array {
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const header = (size: number) => new Uint8Array(size);
  for (const [name, xml] of Object.entries(parts)) {
    const filename = encoder.encode(name);
    const data = encoder.encode(xml);
    const crc = crc32(data);
    const entry = header(30 + filename.length);
    const view = new DataView(entry.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x800, true);
    view.setUint16(12, 33, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, filename.length, true);
    entry.set(filename, 30);
    local.push(entry, data);

    const directory = header(46 + filename.length);
    const dv = new DataView(directory.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 20, true);
    dv.setUint16(8, 0x800, true);
    dv.setUint16(14, 33, true);
    dv.setUint32(16, crc, true);
    dv.setUint32(20, data.length, true);
    dv.setUint32(24, data.length, true);
    dv.setUint16(28, filename.length, true);
    dv.setUint32(42, offset, true);
    directory.set(filename, 46);
    central.push(directory);
    offset += entry.length + data.length;
  }
  const centralSize = central.reduce((sum, entry) => sum + entry.length, 0);
  const end = header(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, central.length, true);
  endView.setUint16(10, central.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);

  const result = new Uint8Array(offset + centralSize + end.length);
  let cursor = 0;
  for (const part of [...local, ...central, end]) {
    result.set(part, cursor);
    cursor += part.length;
  }
  return result;
}

export function buildS2dLedgerWorkbook(data: InventoryLedgerResponse): Uint8Array {
  const ledgers =
    data.ledgers && data.ledgers.length > 0
      ? data.ledgers
      : data.ledger
        ? [data.ledger]
        : [];
  if (ledgers.length === 0) {
    throw new Error("Không có dữ liệu mặt hàng để xuất Excel.");
  }

  const usedNames = new Set<string>();
  const sheetEntries = ledgers.map((ledger, idx) => ({
    index: idx + 1,
    name: sanitizeSheetName(ledger.itemName, usedNames),
    xml: ledgerSheetXml(data, ledger),
  }));

  const parts: Record<string, string> = {
    "[Content_Types].xml": [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      ...sheetEntries.map(
        (s) =>
          `<Override PartName="/xl/worksheets/sheet${s.index}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      ),
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
      "</Types>",
    ].join(""),
    "_rels/.rels":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      '<bookViews><workbookView activeTab="0"/></bookViews>',
      "<sheets>",
      ...sheetEntries.map(
        (s) =>
          `<sheet name="${escapeXml(s.name)}" sheetId="${s.index}" r:id="rId${s.index}"/>`,
      ),
      "</sheets>",
      "</workbook>",
    ].join(""),
    "xl/_rels/workbook.xml.rels": [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      ...sheetEntries.map(
        (s) =>
          `<Relationship Id="rId${s.index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.index}.xml"/>`,
      ),
      `<Relationship Id="rId${sheetEntries.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
      "</Relationships>",
    ].join(""),
    "xl/styles.xml": STYLES_XML,
  };

  for (const s of sheetEntries) {
    parts[`xl/worksheets/sheet${s.index}.xml`] = s.xml;
  }

  return zip(parts);
}

export function exportS2dLedgerExcel(data: InventoryLedgerResponse): void {
  const bytes = new Uint8Array(buildS2dLedgerWorkbook(data));
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = buildInventoryExportFilename(data);
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
