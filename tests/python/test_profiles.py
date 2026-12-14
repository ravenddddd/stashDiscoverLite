"""Tests for the entity pages' full profiles (`box.profile`/`studio`/`tag`).

The three ops share one cache shape: a source answer kept for a week, forced
on request, and left in place when the source fails. Each kind's subclass adds
what its record carries beyond the basics; the performer's two extra tests
cover the crawl that writes a profile inline.
"""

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


class ProfileOpMixin:
    """The cache behaviour every entity page shares."""

    op = ""
    id_key = ""
    entity_id = ""
    detail = ""
    table = ""
    result_key = ""
    # The source's answer for the caching tests, and a check of what it
    # proves was kept (each kind's record carries different fields).
    answer = {}
    assert_profile = None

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
        return store_ops.run(self.op, payload, self.dir)

    def payload(self, **extra):
        return dict(
            {"endpoint": ENDPOINT, self.id_key: self.entity_id, "boxes": BOXES},
            **extra
        )

    def patch_detail(self, data, calls=None):
        def fetch(_box, _entity_id, timeout=None):
            if calls is not None:
                calls.append(_entity_id)
            return data

        return mock.patch.object(box_service, self.detail, fetch)

    def test_the_schema_carries_the_profile_columns(self):
        # The source is not this test's subject, and a real request makes it
        # depend on the network answering.
        with self.patch_detail({"id": self.entity_id}):
            self.run_op(self.payload())
        conn = db.connect(db.db_path(self.dir))
        try:
            columns = {
                row[1]
                for row in conn.execute(
                    "PRAGMA table_info({})".format(self.table)
                )
            }
        finally:
            conn.close()
        self.assertIn("profile_json", columns)
        self.assertIn("profile_at", columns)

    def test_the_first_open_fetches_and_the_next_reads_the_store(self):
        calls = []
        with self.patch_detail(self.answer, calls):
            first = self.run_op(self.payload())
            second = self.run_op(self.payload())

        self.assertEqual(len(calls), 1)
        self.assert_profile(first[self.result_key])
        self.assertTrue(second["cached"])

    def test_a_profile_with_no_extra_fields_is_still_cached(self):
        # The common case: a source that returns only the basics. The stored
        # profile JSON is empty, but the answer is still fresh for the week.
        calls = []
        with self.patch_detail(
            {"id": self.entity_id, "name": "A"}, calls
        ):
            first = self.run_op(self.payload())
            second = self.run_op(self.payload())

        self.assertEqual(len(calls), 1)
        self.assertFalse(first["cached"])
        self.assertTrue(second["cached"])
        self.assertEqual(second[self.result_key]["name"], "A")

    def test_force_asks_the_source_again(self):
        calls = []
        with self.patch_detail({"id": self.entity_id, "name": "A"}, calls):
            self.run_op(self.payload())
            self.run_op(self.payload(force=True))

        self.assertEqual(len(calls), 2)

    def test_a_source_failure_keeps_the_stored_profile(self):
        def broken(*_args, **_kwargs):
            raise box_service.BoxError("network", "unreachable")

        with self.patch_detail(self.answer):
            self.run_op(self.payload())
        # Age the cache so the next call tries the source.
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "UPDATE {} SET profile_at = 0".format(self.table)
            )
            conn.commit()
        finally:
            conn.close()
        with mock.patch.object(box_service, self.detail, broken):
            result = self.run_op(self.payload())

        self.assert_profile(result[self.result_key])
        self.assertIn("unreachable", result["error"])


class PerformerProfileTest(ProfileOpMixin, unittest.TestCase):
    op = "box.profile"
    id_key = "performer_id"
    entity_id = "p1"
    detail = "performer_detail"
    table = "box_performers"
    result_key = "performer"
    answer = {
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

    def assert_profile(self, profile):
        self.assertEqual(profile["ethnicity"], "Asian")
        self.assertEqual(profile["height"], 156)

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


class StudioProfileTest(ProfileOpMixin, unittest.TestCase):
    op = "box.studio"
    id_key = "studio_id"
    entity_id = "s1"
    detail = "studio_detail"
    table = "box_studios"
    result_key = "studio"
    answer = {
        "id": "s1",
        "name": "A",
        "aliases": ["One"],
        "urls": [{"url": "https://studio.example/"}],
        "parent": {"id": "p9", "name": "Parent"},
        "images": [{"url": "https://img/logo.png"}],
    }

    def assert_profile(self, profile):
        self.assertEqual(profile["aliases"], ["One"])
        self.assertEqual(profile["urls"], ["https://studio.example/"])
        self.assertEqual(profile["parent"]["name"], "Parent")
        self.assertEqual(profile["image"], "https://img/logo.png")


class TagProfileTest(ProfileOpMixin, unittest.TestCase):
    op = "box.tag"
    id_key = "tag_id"
    entity_id = "t1"
    detail = "tag_detail"
    table = "box_tags"
    result_key = "tag"
    answer = {
        "id": "t1",
        "name": "A",
        "description": "About A",
        "aliases": ["One"],
        "category": {"id": "c1", "name": "Fetish"},
    }

    def assert_profile(self, profile):
        self.assertEqual(profile["description"], "About A")
        self.assertEqual(profile["aliases"], ["One"])
        self.assertEqual(profile["category"]["name"], "Fetish")


class ProfileMergeTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.conn = db.connect(db.db_path(self._tmp.name))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def test_ids_are_stored_lowercased(self):
        conn = self.conn
        profiles.save(conn, ENDPOINT, "P1", {"name": "A"})
        profiles.save_studio(conn, ENDPOINT, "ST1", {"name": "S"})
        profiles.save_tag(conn, ENDPOINT, "TG1", {"name": "T"})
        self.assertEqual(
            profiles.load(conn, ENDPOINT, "P1")["performer"]["id"], "p1"
        )
        self.assertEqual(
            profiles.load(conn, ENDPOINT, "p1")["performer"]["id"], "p1"
        )
        self.assertEqual(
            profiles.load_studio(conn, ENDPOINT, "ST1")["studio"]["id"], "st1"
        )
        self.assertEqual(
            profiles.load_tag(conn, ENDPOINT, "TG1")["tag"]["id"], "tg1"
        )

    def test_absent_fields_are_kept_and_empty_ones_cleared(self):
        conn = self.conn
        profiles.save(
            conn,
            ENDPOINT,
            "p1",
            {"name": "A", "gender": "FEMALE", "country": "JP"},
        )
        profiles.save(conn, ENDPOINT, "p1", {"name": ""})
        loaded = profiles.load(conn, ENDPOINT, "p1")["performer"]
        self.assertEqual(loaded["name"], "")
        self.assertEqual(loaded["gender"], "FEMALE")
        self.assertEqual(loaded["country"], "JP")

        profiles.save_studio(
            conn, ENDPOINT, "st1",
            {"name": "A", "images": [{"url": "https://img/1.png"}]},
        )
        profiles.save_studio(conn, ENDPOINT, "st1", {"name": ""})
        studio = profiles.load_studio(conn, ENDPOINT, "st1")["studio"]
        self.assertEqual(studio["name"], "")
        self.assertEqual(studio["image"], "https://img/1.png")

        profiles.save_tag(conn, ENDPOINT, "t1", {"name": "A"})
        profiles.save_tag(conn, ENDPOINT, "t1", {"name": ""})
        self.assertEqual(
            profiles.load_tag(conn, ENDPOINT, "t1")["tag"]["name"], ""
        )

    def test_a_present_image_list_replaces_the_stored_image(self):
        conn = self.conn
        profiles.save(
            conn, ENDPOINT, "p1",
            {"name": "A", "images": [{"url": "https://img/1.png"}]},
        )
        profiles.save(
            conn, ENDPOINT, "p1",
            {"images": [{"url": "https://img/2.png"}]},
        )
        self.assertEqual(
            profiles.load(conn, ENDPOINT, "p1")["performer"]["image"],
            "https://img/2.png",
        )
        profiles.save(conn, ENDPOINT, "p1", {"name": "B"})
        self.assertEqual(
            profiles.load(conn, ENDPOINT, "p1")["performer"]["image"],
            "https://img/2.png",
        )
