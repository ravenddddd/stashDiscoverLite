"""`image.ensure` with the cache switched off writes nothing."""

import json
import os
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
from backend.store.cache import images as images_store  # noqa: E402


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
                {"enabled": False, "items": []},
                self.dir,
            )
        self.assertEqual(result["files"], {})
        self.assertEqual(result["errors"], {})
        self.assertTrue(result.get("disabled"))
        self.assertEqual(self.count(), 0)

    def cover(self, endpoint, scene_id, url):
        self.conn.execute(
            "INSERT INTO scenes(endpoint, box_scene_id, cover_url)"
            " VALUES(?, ?, ?)",
            (endpoint, scene_id, url),
        )
        self.conn.commit()

    def test_an_enabled_batch_still_fetches(self):
        self.cover("e", "s1", "https://cdn/1.jpg")
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ):
            result = images_store.ensure(
                self.conn,
                {
                    "enabled": True,
                    "items": [
                        {"kind": "cover", "endpoint": "e", "id": "s1"}
                    ],
                },
                self.dir,
            )
        self.assertIn("https://cdn/1.jpg", result["files"])
        self.assertEqual(self.count(), 1)

    def test_a_rules_image_host_sends_its_headers(self):
        root = os.path.join(self.dir, "assets", "scrapers")
        os.makedirs(root)
        with open(os.path.join(root, "data18.json"), "w") as handle:
            json.dump(
                {
                    "id": "data18",
                    "order": 10,
                    "shots": {
                        "hosts": ["dt18.com"],
                        "headers": {"Referer": "https://www.data18.com/"},
                        "cache": "always",
                    },
                },
                handle,
            )
        seen = {}

        def fake_fetch(url, headers=None):
            seen[url] = headers
            return (b"x", "image/jpeg", "jpg")

        self.cover("e", "s1", "https://cvs.dt18.com/img/1.jpg")
        with mock.patch.object(image_service, "image_fetch", fake_fetch):
            result = images_store.ensure(
                self.conn,
                {
                    "items": [
                        {"kind": "cover", "endpoint": "e", "id": "s1"}
                    ],
                },
                self.dir,
            )
        self.assertIn("https://cvs.dt18.com/img/1.jpg", result["files"])
        self.assertEqual(
            seen["https://cvs.dt18.com/img/1.jpg"],
            {"Referer": "https://www.data18.com/"},
        )


if __name__ == "__main__":
    unittest.main()
