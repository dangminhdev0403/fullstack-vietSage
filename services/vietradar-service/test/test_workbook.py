import io
import json
from pathlib import Path
import subprocess
import sys
import unittest
from xml.etree import ElementTree
from zipfile import ZipFile


def export(rows):
    request = {"title": "Hội An", "note": "Mẫu kiểm thử", "rows": rows}
    path = Path(__file__).resolve().parents[1] / "scripts" / "workbook.py"
    data = subprocess.check_output([sys.executable, str(path)], input=json.dumps(request).encode())
    with ZipFile(io.BytesIO(data)) as archive:
        assert archive.testzip() is None
        sheets = ElementTree.fromstring(archive.read("xl/workbook.xml")).findall(".//{*}sheet")
        assert [s.get("name") for s in sheets] == ["Cơ sở lưu trú"]
        return ElementTree.fromstring(archive.read("xl/worksheets/sheet1.xml"))


class WorkbookTests(unittest.TestCase):
    def test_one_filtered_table_without_internal_fields(self):
        row = dict(radar_id="VR123", hotel_name="=1+2", market="Hội An", phone="00123456789",
                   release="2026-12-16.0", first_seen="2026-11-03", sales_decision="KEEP",
                   website="https://example.org", room_count=0, business_status="OPERATIONAL", status="CLAIMED",
                   assignee="internal", sales_reason="private", geo_status="LAND", overture_id="id-a")
        sheet = export([row, dict(row, overture_id="id-b")])
        self.assertEqual(len(sheet.findall(".//{*}row")), 3)
        self.assertEqual(sheet.find("{*}autoFilter").get("ref"), "A1:J3")
        self.assertIsNone(sheet.find(".//{*}f"))
        self.assertIsNone(sheet.find(".//{*}hyperlink"))
        text = " ".join(sheet.itertext())
        for value in ["internal", "CLAIMED", "KEEP", "private", "LAND", "phụ trách"]:
            self.assertNotIn(value, text)
        for cell, value in {"A2":"VR123", "B2":"=1+2", "C2":"Hội An", "D2":"Đang hoạt động", "E2":"00123456789", "A3":"VR123"}.items():
            self.assertEqual(sheet.findtext(f".//{{*}}c[@r='{cell}']/{{*}}is/{{*}}t"), value)
        for cell, value in {"G2":"0", "I2":"46329", "J2":"46372"}.items():
            self.assertEqual(sheet.findtext(f".//{{*}}c[@r='{cell}']/{{*}}v"), value)

    def test_missing_fields_are_blank(self):
        sheet = export([dict(hotel_name="Example", phone=None)])
        for cell in ["E2", "I2", "G2"]:
            self.assertIsNone(sheet.find(f".//{{*}}c[@r='{cell}']"))
