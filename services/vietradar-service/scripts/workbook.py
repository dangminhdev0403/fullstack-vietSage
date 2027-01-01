"""Generate a VietRadar property list. UTF-8 JSON in, XLSX out."""
import json
import sys
from datetime import date
from io import BytesIO

import xlsxwriter


COLUMNS = [
    ("radar_id", "Mã VR", 14),
    ("hotel_name", "Tên cơ sở", 44),
    ("market", "Khu vực", 18),
    ("business_status", "Trạng thái", 22),
    ("phone", "Điện thoại", 23),
    ("address", "Địa chỉ", 55),
    ("room_count", "Số phòng", 16),
    ("website", "Website", 39),
    ("first_seen", "Ghi nhận lần đầu", 24),
    ("release", "Ngày phát hành", 21),
]

BUSINESS_STATUS_LABELS = {
    "OPERATIONAL": "Đang hoạt động",
    "CLOSED_TEMPORARILY": "Tạm đóng",
    "CLOSED_PERMANENTLY": "Đã đóng",
    "FUTURE_OPENING": "Sắp khai trương",
}


def build(payload):
    out = BytesIO()
    # Imported places can contain formula-like names, links and phone numbers.
    with xlsxwriter.Workbook(out, {"constant_memory": True, "strings_to_formulas": False,
                                   "strings_to_urls": False}) as book:
        def style(bg, color="#18334B", **extra):
            return book.add_format(dict(bg_color=bg, font_color=color, valign="vcenter",
                                        font_name="Calibri", font_size=11, **extra))

        header = style("#245474", "#FFFFFF", bold=True, indent=1)
        cells = [{kind: style(bg, num_format=fmt) for kind, fmt in
                  [("plain", "General"), ("text", "@"), ("date", "dd/mm/yyyy"),
                   ("number", "#,##0")]} for bg in ("#F1F6FA", "#FFFFFF")]

        sheet = book.add_worksheet("Cơ sở lưu trú")
        sheet.hide_gridlines(2)
        sheet.set_tab_color("#08756D")
        sheet.freeze_panes(1, 2)
        sheet.set_default_row(22)
        sheet.set_row(0, 30)
        sheet.write_row(0, 0, [label for _, label, _ in COLUMNS], header)
        for j, (_, _, width) in enumerate(COLUMNS):
            sheet.set_column(j, j, width)
        rows = payload["rows"]
        if rows:
            sheet.autofilter(0, 0, len(rows), len(COLUMNS) - 1)
        for i, row in enumerate(rows, 1):
            formats = cells[i % 2]
            for j, (field, _, _) in enumerate(COLUMNS):
                value = row.get(field)
                if value in (None, ""):
                    continue
                if field in ("release", "first_seen"):
                    sheet.write_datetime(i, j, date.fromisoformat(value[:10]), formats["date"])
                elif field == "phone":
                    sheet.write_string(i, j, str(value), formats["text"])
                elif field == "business_status":
                    label = BUSINESS_STATUS_LABELS.get(str(value or "").strip().upper(), "Chưa xác định")
                    sheet.write_string(i, j, label, formats["plain"])
                elif field == "lead_status":
                    sheet.write_string(i, j, {"NEW": "Chưa nhận", "CLAIMED": "Đã nhận", "CALLED": "Đã gọi"}.get(str(value), str(value)), formats["plain"])
                elif isinstance(value, str):
                    sheet.write_string(i, j, value, formats["plain"])
                else:
                    sheet.write(i, j, value, formats["plain"])
    return out.getvalue()


if __name__ == "__main__":
    sys.stdout.buffer.write(build(json.load(sys.stdin.buffer)))
