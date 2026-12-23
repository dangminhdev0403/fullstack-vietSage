import unittest
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import overture


class CollectTest(unittest.TestCase):
    def test_no_download_if_unchanged(self):
        with patch.object(overture, 'latest_release', return_value='2026-12-16.0'), \
                patch.object(overture, 'extract') as extract:
            self.assertIsNone(overture.collect('2026-12-16.0'))
            self.assertEqual(overture.collect(None, True)['release'], '2026-12-16.0')
            extract.assert_not_called()

    def test_require_exact_registry_and_keep_all(self):
        rows = [dict(market=m[0], overture_id=str(i)) for i, m in enumerate(overture.MARKETS)]
        for seen in [{}, {'1': '2027-01-01.0'}, {'2': '2026-12-16.0'}]:
            with self.assertRaises(ValueError):
                overture.assemble('2026-12-16.0', rows, {'1'}, seen)
        snapshot = overture.assemble('2026-12-16.0', rows, {'1'}, {'1':'2025-06-25.0'})
        self.assertEqual(len(snapshot['rows']), 6)
        self.assertIsNone(rows[0]['first_seen'])
        self.assertEqual(rows[1]['first_seen'], '2025-06-25')
