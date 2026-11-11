"""`image.ensure` with the cache switched off writes nothing."""

import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import images as image_service  # noqa: E402
from backend.store import db, schema  # noqa: E402
from backend.store import images as images_store  # noqa: E402


class ImageCacheSwitchTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def count(self):
        return self.conn.execute(
            "SELECT COUNT(*) FROM image_files"
        ).fetchone()[0]

    def test_a_disabled_cache_fetches_and_writes_nothing(self):
        with mock.patch.object(
            image_service,
            "image_fetch",
            side_effect=AssertionError("must not fetch"),
        ):
            result = images_store.ensure(
                self.conn,
                {"enabled": False, "urls": ["https://cdn/1.jpg"]},
                self.dir,
            )
        self.assertEqual(result["files"], {})
        self.assertEqual(result["errors"], {})
        self.assertTrue(result.get("disabled"))
        self.assertEqual(self.count(), 0)

    def test_an_enabled_batch_still_fetches(self):
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ):
            result = images_store.ensure(
                self.conn,
                {"enabled": True, "urls": ["https://cdn/1.jpg"]},
                self.dir,
            )
        self.assertIn("https://cdn/1.jpg", result["files"])
        self.assertEqual(self.count(), 1)


if __name__ == "__main__":
    unittest.main()
