import unittest
from unittest.mock import patch

import shapely

from scripts import overture_geography as geo


def borders():
    return [(country, land, not land, shapely.box(lo, 0, hi, 1).wkb)
            for country, land, lo, hi in [
                ("VN", True, 1, 3), ("VN", False, 0, 4),
                ("KH", True, 2, 2.5), ("KH", False, 2, 2.75)]]


class TestGeography(unittest.TestCase):
    def test_land_coast_exclusions_and_boundaries(self):
        rows = [{"longitude": x, "latitude": 0.5} for x in [1, 1.5, 3.5, 2, 2.7, 5]]
        with patch.object(geo, "_borders", return_value=borders()):
            geo.classify("2026-12-16.0", rows)
        self.assertEqual([r["geo_status"] for r in rows],
                         ["LAND", "LAND", "COAST", "OUT", "OUT", "OUT"])

    def test_incomplete_borders_and_invalid_coordinates_never_publish(self):
        for x, areas in [(1, borders()[:-1]), (float("nan"), borders()),
                         (1, borders() + [("VN", True, True, None)])]:
            rows = [{"longitude": x, "latitude": 0.5}]
            with patch.object(geo, "_borders", return_value=areas), self.assertRaises(ValueError):
                geo.classify("2026-12-16.0", rows)
            self.assertNotIn("geo_status", rows[0])
