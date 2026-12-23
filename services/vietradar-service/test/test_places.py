import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import duckdb

from scripts import overture_places as places


class TestPlaces(unittest.TestCase):
    def test_latest_release_uses_catalog_flag(self):
        catalog = b"""{"links":[
          {"rel":"child","href":"https://stac.overturemaps.org/2026-11-18.0/catalog.json"},
          {"rel":"child","latest":true,"href":"https://stac.overturemaps.org/2026-12-16.0/catalog.json"}]}"""
        with patch.object(places, "urlopen", return_value=io.BytesIO(catalog)):
            self.assertEqual(places.latest_release(), "2026-12-16.0")
        with self.assertRaises(ValueError):
            places.extract("../invalid", Path("."))

    def test_missing_snapshot_is_not_an_empty_release(self):
        with patch.object(places, "urlopen", return_value=io.BytesIO(b"<ListBucketResult/>")):
            with self.assertRaisesRegex(ValueError, "No parquet"):
                places._files("release/")

    def test_snapshot_added_and_nearest_market(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            with duckdb.connect() as db:
                db.execute("LOAD spatial")
                db.execute("""
                    CREATE TABLE items AS SELECT id, basic_category,
                      {'primary': 'Test ' || id} AS names,
                      []::STRUCT(freeform VARCHAR)[] AS addresses,
                      []::VARCHAR[] AS phones, ['example.test'] AS websites,
                      ST_Point(x::DOUBLE, y::DOUBLE) AS geometry,
                      {'xmin':x, 'ymin':y} AS bbox
                    FROM (VALUES
                        ('a','hotel',105.852,21.029),
                        ('b','resort',108.280,15.970),
                        ('c','hotel',105.000,21.029),
                        ('d','cafe',105.852,21.029),
                        ('e','hotel',105.852,21.030)
                    ) AS x(id,basic_category,x,y)
                """)
                db.execute("COPY items TO ? (FORMAT PARQUET)", [str(path / "places.parquet")])
                db.execute("COPY (SELECT id,bbox FROM items WHERE id!='e') TO ? (FORMAT PARQUET)",
                           [str(path / "changes.parquet")])
            with patch.object(places, "_files", side_effect=lambda prefix: [
                str(path / ("changes.parquet" if prefix.startswith("changelog/") else "places.parquet"))
            ]), patch.object(places, "MARKETS", places.MARKETS + [("Near", 108.280, 15.971, 2000)]):
                rows, ids = places.extract("2026-12-16.0", path, full=True)
                checked, candidates, boxes = places.extract("2026-12-16.0", path, stage=True)
                self.assertEqual((checked, candidates), (rows, ids))
                self.assertEqual([(b[0], b[-1]) for b in boxes],
                                 [("a", True), ("b", True), ("e", False)])
                self.assertEqual(ids, {"a", "b"})
                self.assertEqual({row["overture_id"]: row["market"] for row in rows},
                                 {"a": "Hà Nội", "b": "Near", "e": "Hà Nội"})
                self.assertEqual(rows[0]["matching_records"], 2)
                self.assertIsNone(rows[0]["phone"])
                self.assertIsNone(rows[0]["room_count"])
                new = places.extract("2026-12-16.0", path)
                self.assertEqual({r["overture_id"] for r in new}, ids)
                self.assertTrue(all(r["matching_records"] == 1 for r in new))
