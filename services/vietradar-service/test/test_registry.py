import unittest
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from scripts import overture_registry as registry

RELEASE = "2026-12-16.0"
KEY = "5ea30a53-bb0f-43c8-9395-a519be024ec3"


class RegistryTest(unittest.TestCase):
    def test_invalid_parallelism_stops_before_source_access(self):
        for value in ("0", "33", "invalid"):
            with patch.dict(os.environ, {"RADAR_GERS_WORKERS": value}):
                with self.assertRaises(ValueError):
                    self.read()
        self.source.assert_not_called()

    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.listing = patch.object(registry, "_listing", return_value=[("part", "v1", 100)])
        self.source = self.listing.start()
        self.addCleanup(self.listing.stop)
        scan = patch.object(registry, "_scan", return_value={KEY: RELEASE})
        self.scan = scan.start()
        self.addCleanup(scan.stop)

    def read(self, release=RELEASE):
        return registry.lookup(release, [KEY], self.root)

    def test_cache_binds_object_and_release(self):
        self.assertEqual(self.read(), {KEY: RELEASE})
        self.assertEqual(self.read(), {KEY: RELEASE})
        self.scan.assert_called_once()
        self.source.return_value = [("part", "v2", 100)]
        self.read()
        self.read("2027-01-01.0")
        self.assertEqual(self.scan.call_count, 3)

    def test_reject_cache_corruption(self):
        self.read()
        cache = next(self.root.rglob("*.json"))
        cache.write_text(cache.read_text().replace(RELEASE, "2025-12-16.0"))
        with self.assertRaisesRegex(ValueError, "Corrupt"):
            self.read()

    def test_missing_id(self):
        self.scan.return_value = {}
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            self.read()

    def test_duplicate_id(self):
        self.source.return_value = [("a", "v1", 100), ("b", "v1", 100)]
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            self.read()

    def test_future_revision(self):
        self.scan.return_value = {KEY: "2026-12-16.1"}
        with self.assertRaisesRegex(ValueError, "future"):
            self.read()

    def test_invalid_input_before_network(self):
        with self.assertRaises(ValueError):
            registry.lookup(RELEASE, ["not-an-id"], self.root)
        with self.assertRaises(ValueError):
            self.read("../other")
        self.assertEqual(registry.lookup(RELEASE, [], self.root), {})
        self.source.assert_not_called()

    def test_refuse_unbounded_read(self):
        with registry._Remote(("part", "etag", 100000000)) as remote:
            with self.assertRaises(ValueError):
                remote.read()
            with self.assertRaises(ValueError):
                remote.fetch(0, remote.size)
