"""The image cache statistics (`stats.images`): the ledger, read back."""

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import stats as stats_ops  # noqa: E402
from backend.ops import store as store_ops  # noqa: E402
from backend.store import db, schema  # noqa: E402

ENDPOINT = "https://box.test/graphql"
DAY = 24 * 60 * 60 * 1000


class ImageStatsTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        schema.ensure_schema(self.conn)

    def tearDown(self):
        self.conn.close()
        self._tmp.cleanup()

    def image(self, url, size, status="ok", fetched_at=0, accessed_at=0):
        self.conn.execute(
            "INSERT INTO image_files(source_url, rel_path, content_type,"
            " bytes, status, fetched_at, accessed_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                url,
                "cache/" + url.rsplit("/", 1)[-1],
                "image/jpeg",
                size,
                status,
                fetched_at,
                accessed_at,
            ),
        )

    def test_the_op_is_registered(self):
        self.assertIn("stats.images", store_ops.OPS)

    def test_reads_the_ledger(self):
        now = db.now_ms()
        self.image("https://cdn/1.jpg", 1000, fetched_at=now, accessed_at=now)
        self.image(
            "https://cdn/2.jpg",
            3000,
            fetched_at=now - 2 * DAY,
            accessed_at=now - 2 * DAY,
        )
        self.image(
            "https://cdn/3.jpg", 0, status="error", fetched_at=now
        )
        self.conn.execute(
            "INSERT INTO scenes(endpoint, box_scene_id, cover_url)"
            " VALUES (?, ?, ?)",
            (ENDPOINT, "s1", "https://cdn/missing.jpg"),
        )
        self.conn.commit()

        result = stats_ops.image_stats(self.conn, {"budget_mb": 64})

        self.assertEqual(result["files"], 2)
        self.assertEqual(result["bytes"], 4000)
        self.assertEqual(result["avg_bytes"], 2000)
        self.assertEqual(result["failed"], 1)
        self.assertEqual(result["missing"], 1)
        self.assertEqual(result["budget_bytes"], 64 * 1024 * 1024)
        self.assertEqual(result["fetched_day"], 2)
        self.assertEqual(result["fetched_bytes_day"], 1000)
        self.assertEqual(result["accessed_day"], 1)
        self.assertEqual(result["oldest_access"], now - 2 * DAY)
        self.assertEqual(
            {row["status"] for row in result["by_status"]},
            {"ok", "error"},
        )

    def test_the_budget_defaults_and_clamps(self):
        self.assertEqual(
            stats_ops.image_stats(self.conn, {})["budget_bytes"],
            512 * 1024 * 1024,
        )
        self.assertEqual(
            stats_ops.image_stats(self.conn, {"budget_mb": 1})["budget_bytes"],
            16 * 1024 * 1024,
        )

    def test_missing_counts_distinct_urls_and_recent_failures(self):
        now = db.now_ms()
        self.image("https://cdn/cached.jpg", 1000, fetched_at=now)
        self.image("https://cdn/recent.jpg", 0, status="error", fetched_at=now)
        self.image(
            "https://cdn/stale.jpg",
            0,
            status="error",
            fetched_at=now - 2 * DAY,
        )
        self.conn.executemany(
            "INSERT INTO scenes(endpoint, box_scene_id, cover_url)"
            " VALUES (?, ?, ?)",
            [
                (ENDPOINT, "s1", "https://cdn/shared.jpg"),
                (ENDPOINT, "s2", "https://cdn/cached.jpg"),
                (ENDPOINT, "s3", "https://cdn/recent.jpg"),
                (ENDPOINT, "s4", "https://cdn/stale.jpg"),
            ],
        )
        self.conn.execute(
            "INSERT INTO box_performers(endpoint, box_performer_id, image)"
            " VALUES (?, ?, ?)",
            (ENDPOINT, "p1", "https://cdn/shared.jpg"),
        )
        self.conn.execute(
            "INSERT INTO box_studios(endpoint, box_studio_id, image)"
            " VALUES (?, ?, ?)",
            (ENDPOINT, "st1", "https://cdn/other.jpg"),
        )
        self.conn.commit()

        result = stats_ops.image_stats(self.conn, {"budget_mb": 64})

        self.assertEqual(result["missing"], 3)
