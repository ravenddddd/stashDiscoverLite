"""Tests for the studio page's full profile (`box.studio`)."""

import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import store as store_ops  # noqa: E402
from backend.services.source import client as box_service  # noqa: E402
from backend.store import db, schema, source_caps  # noqa: E402

ENDPOINT = "https://javstash.org/graphql"
BOXES = [{"endpoint": ENDPOINT, "api_key": "k"}]


class StudioProfileTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            source_caps.put(conn, ENDPOINT, "ok", "v1", "OFFICIAL")
        finally:
            conn.close()

    def run_op(self, payload):
        return store_ops.run("box.studio", payload, self.dir)

    def payload(self, **extra):
        return dict(
            {"endpoint": ENDPOINT, "studio_id": "s1", "boxes": BOXES},
            **extra
        )

    def test_the_schema_carries_the_profile_columns(self):
        self.run_op(self.payload())
        conn = db.connect(db.db_path(self.dir))
        try:
            columns = {
                row[1] for row in conn.execute("PRAGMA table_info(box_studios)")
            }
        finally:
            conn.close()
        self.assertIn("profile_json", columns)
        self.assertIn("profile_at", columns)

    def test_the_first_open_fetches_and_the_next_reads_the_store(self):
        data = {
            "id": "s1",
            "name": "A",
            "aliases": ["One"],
            "urls": [{"url": "https://studio.example/"}],
            "parent": {"id": "p9", "name": "Parent"},
            "images": [{"url": "https://img/logo.png"}],
        }
        calls = []

        def fake(box, studio_id, timeout=None):
            calls.append(studio_id)
            return data

        with mock.patch.object(box_service, "studio_detail", fake):
            first = self.run_op(self.payload())
            second = self.run_op(self.payload())

        self.assertEqual(len(calls), 1)
        self.assertEqual(first["studio"]["aliases"], ["One"])
        self.assertEqual(first["studio"]["urls"], ["https://studio.example/"])
        self.assertEqual(first["studio"]["parent"]["name"], "Parent")
        self.assertEqual(first["studio"]["image"], "https://img/logo.png")
        self.assertTrue(second["cached"])

    def test_a_studio_with_no_extra_fields_is_still_cached(self):
        calls = []

        def fake(box, studio_id, timeout=None):
            calls.append(studio_id)
            return {"id": "s1", "name": "A"}

        with mock.patch.object(box_service, "studio_detail", fake):
            self.run_op(self.payload())
            second = self.run_op(self.payload())

        self.assertEqual(len(calls), 1)
        self.assertTrue(second["cached"])

    def test_force_asks_the_source_again(self):
        calls = []

        def fake(box, studio_id, timeout=None):
            calls.append(studio_id)
            return {"id": "s1", "name": "A"}

        with mock.patch.object(box_service, "studio_detail", fake):
            self.run_op(self.payload())
            self.run_op(self.payload(force=True))

        self.assertEqual(len(calls), 2)

    def test_a_source_failure_keeps_the_stored_profile(self):
        def ok(box, studio_id, timeout=None):
            return {"id": "s1", "name": "A", "aliases": ["One"]}

        def broken(box, studio_id, timeout=None):
            raise box_service.BoxError("network", "unreachable")

        with mock.patch.object(box_service, "studio_detail", ok):
            self.run_op(self.payload())
        # Age the cache so the next call tries the source.
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute("UPDATE box_studios SET profile_at = 0")
            conn.commit()
        finally:
            conn.close()
        with mock.patch.object(box_service, "studio_detail", broken):
            result = self.run_op(self.payload())

        self.assertEqual(result["studio"]["aliases"], ["One"])
        self.assertIn("unreachable", result["error"])
