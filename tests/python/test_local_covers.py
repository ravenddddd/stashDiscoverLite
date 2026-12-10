"""The library's own cover, attached to the owned rows of a page."""

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import local_covers  # noqa: E402
from backend.ops import store as store_ops  # noqa: E402
from backend.store import catalog, db, schema  # noqa: E402
from backend.store.mirrors import owned  # noqa: E402

ENDPOINT = "https://box.test/graphql"
KEY = ENDPOINT + ":s1"


class FakeStash:
    def __init__(self, scenes=None, error=None):
        self.scenes = scenes or []
        self.error = error
        self.calls = []

    def graphql(self, _query, variables=None):
        self.calls.append(variables or {})
        if self.error:
            raise self.error
        return {"findScenes": {"scenes": self.scenes}}


class LocalCoverTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.conn = db.connect(db.db_path(self._tmp.name))
        schema.ensure_schema(self.conn)

    def tearDown(self):
        self.conn.close()

    def rows(self):
        return [
            {"key": KEY, "state": "owned", "local_scene_id": "12"},
            {"key": ENDPOINT + ":s2", "state": "none", "local_scene_id": ""},
        ]

    def test_the_mirror_keeps_the_local_scene_id(self):
        owned.refresh_owned(self.conn, {KEY: "12"})
        row = self.conn.execute(
            "SELECT local_id FROM owned_keys WHERE key=?", (KEY,)
        ).fetchone()
        self.assertEqual(row[0], "12")

        # A moved link updates the id without counting a new key.
        result = owned.refresh_owned(self.conn, {KEY: "13"})
        row = self.conn.execute(
            "SELECT local_id FROM owned_keys WHERE key=?", (KEY,)
        ).fetchone()
        self.assertEqual(row[0], "13")
        self.assertEqual(result["added"], 0)
        self.assertTrue(result["changed"])

    def test_a_replace_keeps_the_local_ids_it_does_not_know(self):
        # The caller names keys, not local scene ids: replacing the set must
        # not take away a cover the ownership read already resolved, and it
        # must skip values that cannot be keys.
        owned.refresh_owned(self.conn, {KEY: "12"})
        owned.replace_owned(
            self.conn, {"keys": [KEY, KEY + "x", None, 3]}
        )
        rows = dict(
            self.conn.execute("SELECT key, local_id FROM owned_keys")
        )
        self.assertEqual(rows[KEY], "12")
        self.assertEqual(sorted(rows), sorted([KEY, KEY + "x"]))

    def test_an_owned_row_gets_the_library_screenshot(self):
        owned.refresh_owned(self.conn, {KEY: "12"})
        stash = FakeStash(
            [
                {
                    "id": "12",
                    "paths": {
                        "screenshot": "http://nas:9998/scene/12/screenshot?t=5"
                    },
                }
            ]
        )
        rows = self.rows()

        local_covers.attach(stash, rows)

        self.assertEqual(rows[0]["local_cover"], "/scene/12/screenshot?t=5")
        self.assertNotIn("local_cover", rows[1])
        self.assertEqual(stash.calls, [{"ids": ["12"]}])

    def test_the_catalog_read_attaches_the_covered_rows(self):
        catalog.upsert(
            self.conn,
            {
                "endpoint": ENDPOINT,
                "scenes": [
                    {
                        "id": "s1",
                        "title": "T",
                        "images": ["https://img/1.jpg"],
                        "performers": [],
                        "tags": [],
                        "urls": [],
                    }
                ],
            },
        )
        owned.refresh_owned(self.conn, {KEY: "12"})
        stash = FakeStash(
            [
                {
                    "id": "12",
                    "paths": {"screenshot": "http://nas/scene/12/screenshot"},
                }
            ]
        )

        result = store_ops.catalog_scenes(
            self.conn, {"endpoint": ENDPOINT}, stash=stash
        )

        self.assertEqual(
            result["scenes"][0]["local_cover"], "/scene/12/screenshot"
        )

    def test_the_detail_read_keeps_the_local_cover(self):
        # The dialog re-reads this row on refresh and rebuilds its slides from
        # it: a detail read without the cover would swap the library picture
        # back to the source still.
        catalog.upsert(
            self.conn,
            {
                "endpoint": ENDPOINT,
                "scenes": [
                    {
                        "id": "s1",
                        "title": "T",
                        "images": ["https://img/1.jpg"],
                        "performers": [],
                        "tags": [],
                        "urls": [],
                    }
                ],
            },
        )
        owned.refresh_owned(self.conn, {KEY: "12"})
        stash = FakeStash(
            [
                {
                    "id": "12",
                    "paths": {"screenshot": "http://nas/scene/12/screenshot"},
                }
            ]
        )

        result = store_ops.catalog_scene(
            self.conn, {"endpoint": ENDPOINT, "scene_id": "s1"}, stash=stash
        )

        self.assertEqual(result["scene"]["state"], "owned")
        self.assertEqual(result["scene"]["local_cover"], "/scene/12/screenshot")

    def test_a_page_without_owned_rows_asks_nothing(self):
        stash = FakeStash()
        rows = [{"key": KEY, "state": "none", "local_scene_id": ""}]
        local_covers.attach(stash, rows)
        self.assertEqual(stash.calls, [])

    def test_a_failed_lookup_leaves_the_source_cover(self):
        owned.refresh_owned(self.conn, {KEY: "12"})
        rows = self.rows()
        local_covers.attach(FakeStash(error=RuntimeError("down")), rows)
        self.assertNotIn("local_cover", rows[0])
