"""Tests for the tag page's full profile (`box.tag`)."""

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


class TagProfileTest(unittest.TestCase):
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
        return store_ops.run("box.tag", payload, self.dir)

    def payload(self, **extra):
        return dict(
            {"endpoint": ENDPOINT, "tag_id": "t1", "boxes": BOXES},
            **extra
        )

    def test_the_schema_carries_the_profile_columns(self):
        self.run_op(self.payload())
        conn = db.connect(db.db_path(self.dir))
        try:
            columns = {
                row[1] for row in conn.execute("PRAGMA table_info(box_tags)")
            }
        finally:
            conn.close()
        self.assertIn("profile_json", columns)
        self.assertIn("profile_at", columns)

    def test_the_first_open_fetches_and_the_next_reads_the_store(self):
        data = {
            "id": "t1",
            "name": "A",
            "description": "About A",
            "aliases": ["One"],
            "category": {"id": "c1", "name": "Fetish"},
        }
        calls = []

        def fake(box, tag_id, timeout=None):
            calls.append(tag_id)
            return data

        with mock.patch.object(box_service, "tag_detail", fake):
            first = self.run_op(self.payload())
            second = self.run_op(self.payload())

        self.assertEqual(len(calls), 1)
        self.assertEqual(first["tag"]["description"], "About A")
        self.assertEqual(first["tag"]["aliases"], ["One"])
        self.assertEqual(first["tag"]["category"]["name"], "Fetish")
        self.assertTrue(second["cached"])

    def test_force_asks_the_source_again(self):
        calls = []

        def fake(box, tag_id, timeout=None):
            calls.append(tag_id)
            return {"id": "t1", "name": "A"}

        with mock.patch.object(box_service, "tag_detail", fake):
            self.run_op(self.payload())
            self.run_op(self.payload(force=True))

        self.assertEqual(len(calls), 2)

    def test_a_source_failure_keeps_the_stored_profile(self):
        def ok(box, tag_id, timeout=None):
            return {"id": "t1", "name": "A", "description": "About A"}

        def broken(box, tag_id, timeout=None):
            raise box_service.BoxError("network", "unreachable")

        with mock.patch.object(box_service, "tag_detail", ok):
            self.run_op(self.payload())
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute("UPDATE box_tags SET profile_at = 0")
            conn.commit()
        finally:
            conn.close()
        with mock.patch.object(box_service, "tag_detail", broken):
            result = self.run_op(self.payload())

        self.assertEqual(result["tag"]["description"], "About A")
        self.assertIn("unreachable", result["error"])
