"""Generate a VietRadar property list. UTF-8 JSON in, XLSX out."""
import json
import sys
from datetime import date
from io import BytesIO

import xlsxwriter


COLUMNS = [
    ("market", "Khu vực", 18),
    ("hotel_name", "Tên cơ sở", 44),
    ("address", "Địa chỉ", 55),
    ("phone", "Điện thoại", 23),
    ("website", "Website", 39),
    ("room_count", "Số phòng", 16),
    ("category", "Loại hình", 21),
    ("first_seen", "Ghi nhận lần đầu", 24),
    ("release", "Ngày bản quét", 21),
    ("latitude", "Vĩ độ", 17),
    ("longitude", "Kinh độ", 17),
    ("room_count_source_url", "Nguồn số phòng", 45),
    ("entity_keyword", "Từ khóa", 42),
    ("matching_records", "Bản ghi khớp", 19),
    ("overture_id", "Mã Overture", 47),
]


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
                elif isinstance(value, str):
                    sheet.write_string(i, j, value, formats["plain"])
                else:
                    sheet.write(i, j, value, formats["plain"])
    return out.getvalue()


if __name__ == "__main__":
    sys.stdout.buffer.write(build(json.load(sys.stdin.buffer)))
