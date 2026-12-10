"""Tests for the performer page's full profile (`box.profile`)."""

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
from backend.services.source import queries  # noqa: E402
from backend.store import (  # noqa: E402
    catalog,
    db,
    profiles,
    schema,
    source_caps,
)

ENDPOINT = "https://javstash.org/graphql"
BOXES = [{"endpoint": ENDPOINT, "api_key": "k"}]


class ProfileTest(unittest.TestCase):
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
        return store_ops.run("box.profile", payload, self.dir)

    def payload(self, **extra):
        return dict(
            {"endpoint": ENDPOINT, "performer_id": "p1", "boxes": BOXES},
            **extra
        )

    def test_the_schema_carries_the_profile_columns(self):
        # The source is not this test's subject, and a real request makes it
        # depend on the network answering.
        with mock.patch.object(
            box_service, "performer_detail", lambda *_args, **_kwargs: {"id": "p1"}
        ):
            self.run_op(self.payload())
        conn = db.connect(db.db_path(self.dir))
        try:
            columns = {
                row[1]
                for row in conn.execute("PRAGMA table_info(box_performers)")
            }
        finally:
            conn.close()
        self.assertIn("profile_json", columns)
        self.assertIn("profile_at", columns)

    def test_the_first_open_fetches_and_the_next_reads_the_store(self):
        data = {
            "id": "p1",
            "name": "A",
            "gender": "FEMALE",
            "country": "JP",
            "ethnicity": "Asian",
            "height": 156,
            "band_size": 86,
            "cup_size": "D",
            "waist_size": 58,
            "hip_size": 85,
        }
        calls = []

        def fake(box, performer_id, timeout=None):
            calls.append(performer_id)
            return data

        with mock.patch.object(box_service, "performer_detail", fake):
            first = self.run_op(self.payload())
            second = self.run_op(self.payload())

        self.assertEqual(len(calls), 1)
        self.assertEqual(first["performer"]["ethnicity"], "Asian")
        self.assertEqual(second["performer"]["height"], 156)
        self.assertTrue(second["cached"])

    def test_a_profile_with_no_extra_fields_is_still_cached(self):
        # The common case: a source that returns only the basics. The stored
        # profile JSON is empty, but the answer is still fresh for the week.
        calls = []

        def fake(box, performer_id, timeout=None):
            calls.append(performer_id)
            return {
                "id": "p1",
                "name": "A",
                "gender": "FEMALE",
                "country": "JP",
            }

        with mock.patch.object(box_service, "performer_detail", fake):
            first = self.run_op(self.payload())
            second = self.run_op(self.payload())

        self.assertEqual(len(calls), 1)
        self.assertFalse(first["cached"])
        self.assertTrue(second["cached"])
        self.assertEqual(second["performer"]["name"], "A")

    def test_force_asks_the_source_again(self):
        calls = []

        def fake(box, performer_id, timeout=None):
            calls.append(performer_id)
            return {"id": "p1", "name": "A", "height": 150}

        with mock.patch.object(box_service, "performer_detail", fake):
            self.run_op(self.payload())
            self.run_op(self.payload(force=True))

        self.assertEqual(len(calls), 2)

    def test_a_source_failure_keeps_the_stored_profile(self):
        def ok(box, performer_id, timeout=None):
            return {"id": "p1", "name": "A", "height": 156}

        def broken(box, performer_id, timeout=None):
            raise box_service.BoxError("network", "unreachable")

        with mock.patch.object(box_service, "performer_detail", ok):
            self.run_op(self.payload())
        # Age the cache so the next call tries the source.
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute("UPDATE box_performers SET profile_at = 0")
            conn.commit()
        finally:
            conn.close()
        with mock.patch.object(box_service, "performer_detail", broken):
            result = self.run_op(self.payload())

        self.assertEqual(result["performer"]["height"], 156)
        self.assertIn("unreachable", result["error"])

    def test_a_scene_crawl_stores_the_page_only_fields(self):
        # `SCENE_FIELDS` asks for the performer page's fields inside every
        # scene, so a crawl leaves a full profile behind and the page opens
        # as a local read.
        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            rows = queries.catalog_rows({
                "scenes": [{
                    "id": "s1",
                    "performers": [{
                        "performer": {
                            "id": "p1",
                            "name": "A",
                            "gender": "FEMALE",
                            "birth_date": "1990-01-02",
                            "country": "JP",
                            "aliases": ["Alias"],
                            "images": [{"url": "https://img.test/p1.jpg"}],
                            "ethnicity": "Asian",
                            "height": 156,
                            "tattoos": [
                                {"location": "arm", "description": "x"}
                            ],
                        }
                    }],
                }]
            })
            catalog.upsert(conn, {"endpoint": ENDPOINT, "scenes": rows})
            stored = profiles.load(conn, ENDPOINT, "p1")
        finally:
            conn.close()

        self.assertGreater(stored["at"], 0)
        self.assertEqual(stored["performer"]["ethnicity"], "Asian")
        self.assertEqual(stored["performer"]["height"], 156)
        self.assertEqual(
            stored["performer"]["tattoos"],
            [{"location": "arm", "description": "x"}],
        )

        def should_not_ask(*_args, **_kwargs):
            raise AssertionError("the crawl already stored this profile")

        with mock.patch.object(box_service, "performer_detail", should_not_ask):
            result = self.run_op(self.payload())

        self.assertTrue(result["cached"])
        self.assertEqual(result["performer"]["ethnicity"], "Asian")

    def test_a_hand_built_row_does_not_claim_a_fresh_profile(self):
        # A caller that did not ask for the page-only fields must not mark an
        # empty profile as fresh, or the page would never fetch the real one.
        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            catalog.upsert(conn, {
                "endpoint": ENDPOINT,
                "scenes": [{
                    "id": "s1",
                    "performers": [{"id": "p1", "name": "A"}],
                }],
            })
            stored = profiles.load(conn, ENDPOINT, "p1")
        finally:
            conn.close()
        self.assertEqual(stored["at"], 0)
