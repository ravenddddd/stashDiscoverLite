"""Tests for the plugin's own SQLite store.

The store is the half that survives a private window, so these cover the rules
the browser cannot enforce on its own: normalization, upserts, deletion and
independent application of a bad op.
"""

import os
import pathlib
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import store as store_ops  # noqa: E402
from backend.services import images as image_service  # noqa: E402
from backend.services import r18 as r18_service  # noqa: E402
from backend.store import catalog, db, decisions, schema  # noqa: E402


def load_store():
    """The store's public surface, as one object the tests can call into.

    The implementation is a package now; this keeps the assertions about
    `run`, `connect` and the clock reading the same as before.
    """
    return SimpleNamespace(
        run=store_ops.run,
        connect=db.connect,
        db_path=db.db_path,
        now_ms=db.now_ms,
        _r18_json_url=r18_service.r18_json_url,
    )


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def patch(self, *ops):
        return self.run_op("patch", {"ops": list(ops)})

    def test_empty_load_has_the_expected_shape(self):
        data = self.run_op("load")
        self.assertEqual(data["version"], 16)
        self.assertEqual(data["ignore_scenes"], [])
        self.assertEqual(data["ignore_performers"], [])
        self.assertEqual(data["followed"], [])
        self.assertEqual(data["prefs"], {})

    def test_schema_version_is_written(self):
        self.run_op("load")
        conn = self.store.connect(self.store.db_path(self.dir))
        try:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(version, 16)

    def test_ignore_roundtrip_and_delete(self):
        result = self.patch(
            {
                "op": "ignore_scene.set",
                "endpoint": "HTTPS://EXAMPLE/GRAPHQL",
                "id": "ABC",
                "snapshot": '{"title":"x"}',
                "created_at": 100,
            },
            {
                "op": "ignore_performer.set",
                "endpoint": "https://example/graphql",
                "id": "P1",
                "snapshot": '{"name":"A"}',
            },
        )
        self.assertEqual(result, {"applied": 2, "errors": []})

        data = self.run_op("load")
        self.assertEqual(data["ignore_scenes"][0]["endpoint"], "https://example/graphql")
        self.assertEqual(data["ignore_scenes"][0]["id"], "abc")
        self.assertEqual(data["ignore_performers"][0]["id"], "p1")

        self.patch(
            {
                "op": "ignore_scene.del",
                "endpoint": "https://example/graphql",
                "id": "abc",
            }
        )
        self.assertEqual(self.run_op("load")["ignore_scenes"], [])

    def test_upsert_replaces_the_snapshot(self):
        self.patch(
            {
                "op": "ignore_scene.set",
                "endpoint": "e",
                "id": "1",
                "snapshot": '{"title":"old"}',
                "created_at": 1,
            }
        )
        self.patch(
            {
                "op": "ignore_scene.set",
                "endpoint": "e",
                "id": "1",
                "snapshot": '{"title":"new"}',
                "created_at": 2,
            }
        )
        rows = self.run_op("load")["ignore_scenes"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["snapshot"], '{"title":"new"}')

    def test_follow_and_prefs_roundtrip(self):
        self.patch(
            {
                "op": "follow.set",
                "endpoint": "e",
                "id": "p1",
                "meta": '{"name":"A"}',
                "created_at": 5,
            },
            {"op": "pref.set", "key": "recentDays", "value": "30"},
        )
        data = self.run_op("load")
        self.assertEqual(data["followed"][0]["meta"], '{"name":"A"}')
        self.assertEqual(data["prefs"], {"recentDays": "30"})

        self.patch({"op": "follow.del", "endpoint": "e", "id": "p1"})
        self.patch({"op": "pref.del", "key": "recentDays"})
        data = self.run_op("load")
        self.assertEqual(data["followed"], [])
        self.assertEqual(data["prefs"], {})

    def test_a_bad_op_does_not_discard_the_others(self):
        result = self.patch(
            {"op": "nonsense"},
            {"op": "pref.set", "key": "k", "value": "v"},
        )
        self.assertEqual(result["applied"], 1)
        self.assertEqual(len(result["errors"]), 1)
        self.assertEqual(self.run_op("load")["prefs"], {"k": "v"})

    def test_unknown_op_raises(self):
        with self.assertRaises(ValueError):
            self.run_op("explode")

    def test_data_survives_a_reconnect(self):
        self.patch({"op": "pref.set", "key": "k", "value": "v"})
        # run() opens and closes a connection per call; a second call reads it.
        self.assertEqual(self.run_op("load")["prefs"], {"k": "v"})


def scene(scene_id, **overrides):
    base = {
        "id": scene_id,
        "code": "ABC-001",
        "title": "T" + scene_id,
        "release_date": "2024-01-01",
        "duration": 3600,
        "studio": {"id": "st1", "name": "Studio"},
        "details": "d" * 1000,
        "images": ["https://i/1.jpg", "https://i/2.jpg", "https://i/3.jpg", "https://i/4.jpg"],
        "urls": ["https://u/1"],
        "tags": ["tag1", "tag2"],
        "performers": [
            {"id": "p1", "name": "A", "image": "https://p/a.jpg"},
            {"id": "p2", "name": "B"},
        ],
    }
    base.update(overrides)
    return base


class R18UrlTest(unittest.TestCase):
    def setUp(self):
        self.store = load_store()

    def test_an_underscored_id_maps(self):
        self.assertEqual(
            self.store._r18_json_url(
                [
                    {
                        "url": "https://r18.dev/videos/vod/movies/detail/-/"
                        "id=h_1324skmj00785/"
                    }
                ]
            ),
            "https://r18.dev/videos/vod/movies/detail/-/"
            "combined=h_1324skmj00785/json",
        )

    def test_a_plain_id_maps(self):
        self.assertEqual(
            self.store._r18_json_url(
                [
                    {
                        "url": "https://r18.dev/videos/vod/movies/detail/-/"
                        "id=atkd447"
                    }
                ]
            ),
            "https://r18.dev/videos/vod/movies/detail/-/combined=atkd447/json",
        )

    def test_other_links_are_ignored(self):
        self.assertIsNone(
            self.store._r18_json_url([{"url": "https://dmm.co.jp/x"}])
        )


class CatalogTest(unittest.TestCase):
    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.endpoint = "https://e/graphql"

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def upsert(self, *scenes):
        return self.run_op(
            "catalog.upsert",
            {"endpoint": self.endpoint, "scenes": list(scenes)},
        )

    def query(self, **payload):
        return self.run_op(
            "catalog.query",
            {"endpoint": self.endpoint, **payload},
        )

    def detail(self, scene_id, endpoint=None):
        """The full row the modal reads; `query` returns the card projection."""
        return self.run_op(
            "catalog.scene",
            {"endpoint": endpoint or self.endpoint, "scene_id": scene_id},
        )["scene"]

    def test_url_sites_keep_the_box_category_and_icon(self):
        self.upsert(
            scene(
                "1",
                urls=[
                    {
                        "url": "https://attackers.test/a",
                        "site": {
                            "name": "Attackers",
                            "icon": "https://box.test/icon",
                            "category": {
                                "name": "Primary sources",
                                "sort_order": 0,
                            },
                        },
                    }
                ],
            )
        )
        row = self.detail("1")
        self.assertEqual(
            row["urls"],
            [
                {
                    "url": "https://attackers.test/a",
                    "site": "Attackers",
                    "icon": "https://box.test/icon",
                    "category": "Primary sources",
                    "category_order": 0,
                    "icon_local": "",
                }
            ],
        )

    def test_a_page_reads_performers_in_batches(self):
        """One page must not cost one query per scene."""
        self.upsert(
            *[
                scene(
                    str(index),
                    performers=[
                        {"id": "p%d" % index, "name": "P%d" % index}
                    ],
                )
                for index in range(30)
            ]
        )
        conn = self.store.connect(self.store.db_path(self.dir))
        self.addCleanup(conn.close)
        statements = []
        conn.set_trace_callback(statements.append)
        page = catalog.query(conn, {"endpoint": self.endpoint, "limit": 30})
        conn.set_trace_callback(None)

        self.assertEqual(len(page["scenes"]), 30)
        self.assertEqual(page["scenes"][0]["performers"][0]["name"], "P0")
        selects = [
            statement
            for statement in statements
            if statement.lstrip().upper().startswith("SELECT")
        ]
        # COUNT + the page itself + one performers query + no icon query.
        self.assertLessEqual(len(selects), 4)

    def test_the_ownership_key_is_backfilled_on_migration(self):
        conn = self.store.connect(self.store.db_path(self.dir))
        self.addCleanup(conn.close)
        for target, migrate in schema.MIGRATIONS:
            if target <= 8:
                migrate(conn)
        conn.execute("PRAGMA user_version = 8")
        conn.execute(
            "INSERT INTO scenes(endpoint, box_scene_id, dedupe_key,"
            " first_seen_at, last_seen_at) VALUES(?, ?, ?, 1, 1)",
            (self.endpoint, "Old-1", "id:%s:old-1" % self.endpoint),
        )
        conn.commit()

        schema.ensure_schema(conn)
        key = conn.execute("SELECT stash_key FROM scenes").fetchone()[0]
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        self.assertEqual(key, self.endpoint + ":old-1")
        self.assertEqual(version, 16)

    def url_keys(self, scene_id):
        conn = self.store.connect(self.store.db_path(self.dir))
        try:
            return sorted(
                row[0]
                for row in conn.execute(
                    "SELECT url_key FROM scene_urls"
                    " WHERE endpoint = ? AND box_scene_id = ?",
                    (self.endpoint, scene_id),
                )
            )
        finally:
            conn.close()

    def test_a_scene_gets_identity_keys(self):
        self.upsert(scene("1", urls=["https://www.u.test/1/?ref=x"]))
        # The listed page plus the row's own source page.
        self.assertEqual(self.url_keys("1"), ["e/scenes/1", "u.test/1"])

    def test_an_upsert_replaces_the_keys(self):
        self.upsert(scene("1", urls=["https://u.test/1"]))
        self.upsert(scene("1", urls=["https://u.test/2"]))
        # The dropped URL must stop matching: a stale key would merge films.
        self.assertEqual(self.url_keys("1"), ["e/scenes/1", "u.test/2"])

    def test_a_scene_without_urls_keeps_its_own_page(self):
        self.upsert(scene("1", urls=[]))
        self.assertEqual(self.url_keys("1"), ["e/scenes/1"])

    def test_the_identity_keys_are_backfilled_on_migration(self):
        conn = self.store.connect(self.store.db_path(self.dir))
        self.addCleanup(conn.close)
        for target, migrate in schema.MIGRATIONS:
            if target <= 10:
                migrate(conn)
        conn.execute("PRAGMA user_version = 10")
        conn.execute(
            "INSERT INTO scenes(endpoint, box_scene_id, dedupe_key,"
            " urls_json, first_seen_at, last_seen_at)"
            " VALUES(?, ?, ?, ?, 1, 1)",
            (
                self.endpoint,
                "Old-1",
                "id:%s:old-1" % self.endpoint,
                '[{"url": "https://www.u.test/1/"}]',
            ),
        )
        conn.commit()

        schema.ensure_schema(conn)
        keys = sorted(
            row[0] for row in conn.execute("SELECT url_key FROM scene_urls")
        )
        self.assertEqual(keys, ["e/scenes/old-1", "u.test/1"])

    def test_clearing_the_catalog_clears_the_keys(self):
        self.upsert(scene("1"))
        self.run_op("catalog.clear", {})
        conn = self.store.connect(self.store.db_path(self.dir))
        try:
            left = conn.execute("SELECT COUNT(*) FROM scene_urls").fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(left, 0)

    def test_the_list_clips_details_but_the_detail_read_does_not(self):
        long_details = "x" * 1000
        self.upsert(scene("1", details=long_details))
        row = self.query()["scenes"][0]
        self.assertEqual(len(row["details"]), catalog.LIST_DETAIL_CHARS)
        detail = self.run_op(
            "catalog.scene", {"endpoint": self.endpoint, "scene_id": "1"}
        )["scene"]
        self.assertEqual(detail["details"], long_details)

    def test_the_list_row_carries_only_the_card_fields(self):
        self.upsert(scene("1"))
        row = self.query()["scenes"][0]
        self.assertEqual(
            sorted(row),
            sorted([
                "id", "code", "title", "release_date", "duration", "studio",
                "details", "images", "tags", "cover_local", "shots_status",
                "performers",
            ]),
        )
        self.assertEqual(
            sorted(row["performers"][0]),
            ["id", "image", "image_local", "name"],
        )

    def test_a_page_roundtrip(self):
        result = self.upsert(
            scene("1"),
            scene("2", code="XYZ-002", release_date="2024-02-01"),
        )
        self.assertEqual(result, {"upserted": 2, "known": 0, "errors": []})

        page = self.query()
        self.assertEqual(page["count"], 2)
        self.assertEqual([s["id"] for s in page["scenes"]], ["2", "1"])
        first = page["scenes"][1]
        self.assertEqual(first["duration"], 3600)
        # The box lists cover plus community uploads; only the cover is kept.
        self.assertEqual(first["images"], ["https://i/1.jpg"])
        self.assertEqual(first["cover_local"], "")
        # Everything the card does not draw comes from the detail read.
        full = self.detail("1")
        self.assertEqual(full["dedupe_key"], "code:abc-001")
        self.assertEqual(len(full["details"]), 1000)
        self.assertEqual(
            full["performers"],
            [
                {
                    "id": "p1",
                    "name": "A",
                    "image": "https://p/a.jpg",
                    "gender": "",
                    "birth_date": "",
                    "country": "",
                    "image_local": "",
                },
                {
                    "id": "p2",
                    "name": "B",
                    "image": "",
                    "gender": "",
                    "birth_date": "",
                    "country": "",
                    "image_local": "",
                },
            ],
        )
        self.assertEqual(
            [performer["name"] for performer in first["performers"]],
            ["A", "B"],
        )

    def test_a_second_upsert_reports_the_rows_as_known(self):
        self.upsert(scene("1"))
        again = self.upsert(scene("1", title="changed"))
        self.assertEqual(again, {"upserted": 1, "known": 1, "errors": []})
        self.assertEqual(self.query()["scenes"][0]["title"], "changed")

    def test_relations_are_replaced_not_merged(self):
        self.upsert(scene("1"))
        self.upsert(scene("1", performers=[{"id": "p3", "name": "C"}]))
        page = self.query()
        self.assertEqual(
            [performer["name"] for performer in page["scenes"][0]["performers"]],
            ["C"],
        )
        self.assertEqual(
            self.detail("1")["performers"],
            [
                {
                    "id": "p3",
                    "name": "C",
                    "image": "",
                    "gender": "",
                    "birth_date": "",
                    "country": "",
                    "image_local": "",
                }
            ],
        )

    def test_image_ensure_writes_the_cover_and_reports_it(self):
        self.upsert(scene("1"))
        calls = []

        def fake_fetch(url):
            calls.append(url)
            return b"bytes", "image/jpeg", "jpg"

        with mock.patch.object(image_service, "image_fetch", fake_fetch):
            result = self.run_op(
                "image.ensure", {"urls": ["https://i/1.jpg", "not-a-url"]}
            )
        self.assertEqual(calls, ["https://i/1.jpg"])
        rel = result["files"]["https://i/1.jpg"]
        self.assertTrue(rel.startswith("cache/"))
        self.assertTrue(os.path.exists(os.path.join(self.dir, "assets", rel)))
        self.assertEqual(self.query()["scenes"][0]["cover_local"], rel)

    def test_performer_image_local_is_reported(self):
        self.upsert(scene("1"))
        with mock.patch.object(
            image_service, "image_fetch", lambda url: (b"b", "image/jpeg", "jpg")
        ):
            self.run_op("image.ensure", {"urls": ["https://p/a.jpg"]})
        performer = self.query()["scenes"][0]["performers"][0]
        self.assertTrue(performer["image_local"].startswith("cache/"))

    def test_image_missing_sweep_covers_scenes_and_performers(self):
        self.upsert(scene("1"))
        calls = []

        def fake_fetch(url):
            calls.append(url)
            return b"b", "image/jpeg", "jpg"

        with mock.patch.object(image_service, "image_fetch", fake_fetch):
            result = self.run_op("image.ensure", {"missing": True})
        self.assertEqual(
            sorted(calls), ["https://i/1.jpg", "https://p/a.jpg"]
        )
        self.assertEqual(result["remaining"], 0)

    def test_image_missing_sweep_skips_recent_failures(self):
        self.upsert(scene("1"))
        calls = []

        def fail(url):
            calls.append(url)
            raise ValueError("nope")

        with mock.patch.object(image_service, "image_fetch", fail):
            first = self.run_op("image.ensure", {"missing": True})
            second = self.run_op("image.ensure", {"missing": True})
        self.assertEqual(len(first["errors"]), 2)
        self.assertEqual(len(calls), 2)
        self.assertEqual(second["remaining"], 0)

    def test_image_ensure_remembers_failures(self):
        calls = []

        def fail(url):
            calls.append(url)
            raise ValueError("nope")

        with mock.patch.object(image_service, "image_fetch", fail):
            first = self.run_op("image.ensure", {"urls": ["https://i/x.jpg"]})
            second = self.run_op("image.ensure", {"urls": ["https://i/x.jpg"]})
        self.assertIn("https://i/x.jpg", first["errors"])
        self.assertIn("https://i/x.jpg", second["errors"])
        self.assertEqual(len(calls), 1)

    def test_image_reconcile_drops_rows_whose_files_are_gone(self):
        self.upsert(scene("1"))
        with mock.patch.object(
            image_service, "image_fetch", lambda url: (b"b", "image/jpeg", "jpg")
        ):
            rel = self.run_op(
                "image.ensure", {"urls": ["https://i/1.jpg"]}
            )["files"]["https://i/1.jpg"]
        os.remove(os.path.join(self.dir, "assets", rel))
        result = self.run_op("image.reconcile")
        self.assertEqual(result, {"rows": 1, "files": 0})
        self.assertEqual(self.query()["scenes"][0]["cover_local"], "")

    def test_urls_keep_their_site_name(self):
        self.upsert(
            scene(
                "1",
                urls=[
                    {"url": "https://dahlia-av.jp/works/dldss561/", "site": "DAHLIA"},
                    "https://plain.example/x",
                ],
            )
        )
        urls = self.detail("1")["urls"]
        self.assertEqual(
            urls,
            [
                {
                    "url": "https://dahlia-av.jp/works/dldss561/",
                    "site": "DAHLIA",
                    "icon": "",
                    "category": "",
                    "category_order": 0,
                },
                {
                    "url": "https://plain.example/x",
                    "site": "",
                    "icon": "",
                    "category": "",
                    "category_order": 0,
                },
            ],
        )

    def test_modal_fields_roundtrip(self):
        self.upsert(
            scene(
                "1",
                production_date="2023-12-01",
                director="Director",
                performers=[
                    {
                        "id": "p1",
                        "name": "A",
                        "gender": "FEMALE",
                        "birth_date": "1990-01-02",
                        "country": "JP",
                    },
                ],
            )
        )
        first = self.detail("1")
        self.assertEqual(first["production_date"], "2023-12-01")
        self.assertEqual(first["director"], "Director")
        performer = first["performers"][0]
        self.assertEqual(performer["gender"], "FEMALE")
        self.assertEqual(performer["birth_date"], "1990-01-02")
        self.assertEqual(performer["country"], "JP")
        # The card row carries the performer but not the modal-only fields.
        listed = self.query()["scenes"][0]["performers"][0]
        self.assertEqual(
            sorted(listed), ["id", "image", "image_local", "name"]
        )

    def test_catalog_scene_reads_one_row(self):
        self.upsert(scene("1"), scene("2"))
        found = self.run_op(
            "catalog.scene", {"endpoint": self.endpoint, "scene_id": "2"}
        )
        self.assertEqual(found["scene"]["id"], "2")
        missing = self.run_op(
            "catalog.scene", {"endpoint": self.endpoint, "scene_id": "nope"}
        )
        self.assertIsNone(missing["scene"])

    def test_the_performer_profile_reads_the_stored_fields(self):
        self.upsert(
            scene(
                "1",
                performers=[
                    {
                        "id": "p-1",
                        "name": "A",
                        "image": "https://p/a.jpg",
                        "gender": "FEMALE",
                        "birth_date": "1990-01-02",
                        "country": "JP",
                        "aliases": ["B", "C"],
                    }
                ],
            )
        )
        result = self.run_op(
            "catalog.performer",
            {"endpoint": self.endpoint, "performer_id": "p-1"},
        )
        self.assertEqual(
            result["performer"],
            {
                "id": "p-1",
                "name": "A",
                "image": "https://p/a.jpg",
                "gender": "FEMALE",
                "birth_date": "1990-01-02",
                "country": "JP",
                "aliases": ["B", "C"],
            },
        )
        missing = self.run_op(
            "catalog.performer",
            {"endpoint": self.endpoint, "performer_id": "nope"},
        )
        self.assertIsNone(missing["performer"])

    def test_query_by_performer_and_studio(self):
        self.upsert(scene("1"), scene("2", performers=[{"id": "p9", "name": "Z"}]))
        by_performer = self.query(performer="p9")
        self.assertEqual([s["id"] for s in by_performer["scenes"]], ["2"])
        by_studio = self.query(studio="st1")
        self.assertEqual(by_studio["count"], 2)
        self.assertEqual(self.query(performer="nobody")["count"], 0)

    def test_scene_without_a_code_uses_its_id_as_the_dedupe_key(self):
        self.upsert(scene("3", code=""))
        self.assertEqual(
            self.detail("3")["dedupe_key"], "id:https://e/graphql:3"
        )

    def test_owned_keys_filter_the_catalog(self):
        self.upsert(
            scene("1"),
            scene("2", code="XYZ-002"),
            scene("3", code=""),
        )
        replaced = self.run_op(
            "catalog.replace_owned",
            {"keys": ["code:xyz-002", "https://e/graphql:3", " code:xyz-002 "]},
        )
        self.assertEqual(replaced["count"], 2)

        missing = self.query(missing_only=True)
        self.assertEqual([s["id"] for s in missing["scenes"]], ["1"])

    def test_a_bad_scene_does_not_lose_the_page(self):
        result = self.upsert(scene("1"), {"title": "no id"}, scene("2"))
        self.assertEqual(result["upserted"], 2)
        self.assertEqual(len(result["errors"]), 1)

    def test_remove_drops_only_the_named_rows(self):
        self.upsert(scene("1"), scene("2"))
        result = self.run_op(
            "catalog.remove",
            {"endpoint": self.endpoint, "scenes": ["1"]},
        )
        self.assertEqual(result["removed"], 1)
        self.assertEqual([s["id"] for s in self.query()["scenes"]], ["2"])

    def test_remove_requires_an_endpoint_and_ids(self):
        with self.assertRaises(ValueError):
            self.run_op("catalog.remove", {"scenes": ["1"]})

    def test_clear_removes_the_catalog_but_not_decisions(self):
        self.upsert(scene("1"))
        self.run_op("patch", {"ops": [{"op": "pref.set", "key": "k", "value": "v"}]})
        self.run_op("catalog.clear")
        self.assertEqual(self.query()["count"], 0)
        self.assertEqual(self.run_op("load")["prefs"], {"k": "v"})

    def test_query_paging(self):
        self.upsert(*[scene(str(i), release_date="2024-01-0{}".format(i)) for i in range(1, 6)])
        page = self.query(limit=2, offset=2)
        self.assertEqual(page["count"], 5)
        self.assertEqual([s["id"] for s in page["scenes"]], ["3", "2"])


class SubscriptionsTest(unittest.TestCase):
    """The plugin's own follow flag on a library entity."""

    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def set(self, **payload):
        return self.run_op("subscriptions.set", payload)

    def listed(self, **payload):
        return self.run_op("subscriptions.list", payload)["subscriptions"]

    def test_roundtrip(self):
        result = self.set(
            entity_type="Performer",
            local_id="7",
            endpoint="https://E/graphql",
            stash_id="P-1",
        )
        self.assertEqual(result["subscribed"], True)
        [row] = self.listed()
        self.assertEqual(row["entity_type"], "performer")
        self.assertEqual(row["local_id"], "7")
        self.assertEqual(row["endpoint"], "https://e/graphql")
        self.assertEqual(row["stash_id"], "p-1")

    def test_a_performer_and_a_studio_can_share_an_id(self):
        self.set(entity_type="performer", local_id="7")
        self.set(entity_type="studio", local_id="7")
        self.assertEqual(len(self.listed()), 2)

    def test_setting_twice_updates_the_link(self):
        self.set(entity_type="performer", local_id="7", stash_id="old")
        self.set(entity_type="performer", local_id="7", stash_id="new")
        [row] = self.listed()
        self.assertEqual(row["stash_id"], "new")

    def test_clear(self):
        self.set(entity_type="studio", local_id="3", stash_id="S-1")
        result = self.run_op(
            "subscriptions.clear", {"entity_type": "studio", "local_id": "3"}
        )
        self.assertEqual(result["subscribed"], False)
        self.assertEqual(self.listed(), [])

    def test_filters_by_entity_type(self):
        self.set(entity_type="performer", local_id="1")
        self.set(entity_type="studio", local_id="2")
        self.assertEqual(
            [row["local_id"] for row in self.listed(entity_type="studio")], ["2"]
        )

    def test_rejects_an_unknown_entity_type(self):
        with self.assertRaises(ValueError):
            self.set(entity_type="tag", local_id="1")


class DecisionsTest(unittest.TestCase):
    """Wanted and ignored: one decision per film, keyed by its pages."""

    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.endpoint = "https://e/graphql"

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def upsert(self, *scenes):
        return self.run_op(
            "catalog.upsert",
            {"endpoint": self.endpoint, "scenes": list(scenes)},
        )

    def set_decision(self, kind, scene_id, endpoint=None):
        return self.run_op(
            "decisions.set",
            {"kind": kind, "endpoint": endpoint or self.endpoint,
             "scene_id": scene_id},
        )

    def clear_decision(self, kind, scene_id):
        return self.run_op(
            "decisions.clear",
            {"kind": kind, "endpoint": self.endpoint, "scene_id": scene_id},
        )

    def decisions(self, kind=None):
        payload = {"kind": kind} if kind else {}
        return self.run_op("decisions.list", payload)["decisions"]

    def states(self):
        result = self.run_op("catalog.films", {"endpoint": self.endpoint})
        return {film["scene"]["id"]: film["state"] for film in result["films"]}

    def test_a_decision_reaches_every_page_of_the_film(self):
        # Two rows of one film, sharing a page: the decision written on one
        # answers for the other.
        self.upsert(
            scene("1", code="ABC-001", urls=["https://shared.test/p"]),
            scene("2", code="ABC-002", urls=["https://shared.test/p"]),
        )
        result = self.set_decision("wanted", "1")
        # Both rows' pages, so either source answers the same.
        self.assertGreaterEqual(result["keys"], 2)
        # One film, two rows: the card is the first row, the state the film's.
        films = self.run_op("catalog.films", {"endpoint": self.endpoint})["films"]
        self.assertEqual(len(films), 1)
        self.assertEqual(len(films[0]["sources"]), 2)
        self.assertEqual(films[0]["state"], "wanted")

    def test_wanted_and_ignored_are_exclusive(self):
        self.upsert(scene("1", urls=["https://u.test/1"]))
        self.set_decision("wanted", "1")
        self.set_decision("ignored", "1")
        self.assertEqual(self.decisions("wanted"), [])
        self.assertEqual(self.states(), {"1": "ignored"})

    def test_clearing_removes_the_decision(self):
        self.upsert(scene("1", urls=["https://u.test/1"]))
        self.set_decision("ignored", "1")
        self.clear_decision("ignored", "1")
        self.assertEqual(self.states(), {"1": "none"})

    def test_owned_outranks_a_decision(self):
        self.upsert(scene("1", code="ABC-001", urls=["https://u.test/1"]))
        self.set_decision("ignored", "1")
        self.run_op("catalog.replace_owned", {"keys": ["code:abc-001"]})
        self.assertEqual(self.states(), {"1": "owned"})

    def test_a_decision_made_before_the_sync_expands_on_upsert(self):
        # The tab can ignore a scene the catalog has never seen; the row key
        # holds it until the row arrives.
        self.set_decision("ignored", "abc")
        self.assertEqual(
            [row["key_kind"] for row in self.decisions("ignored")], ["row"]
        )
        self.upsert(scene("abc", urls=["https://u.test/1"]))
        kinds = [row["key_kind"] for row in self.decisions("ignored")]
        self.assertNotIn("row", kinds)
        self.assertEqual(self.states(), {"abc": "ignored"})

    def test_a_hub_page_does_not_carry_a_decision(self):
        self.upsert(
            *[
                scene(
                    str(index),
                    code="ABC-00%d" % index,
                    urls=["https://hub.test/list", "https://x.test/%d" % index],
                )
                for index in range(1, 7)
            ],
        )
        self.set_decision("ignored", "1")
        states = self.states()
        self.assertEqual(states["1"], "ignored")
        self.assertEqual(
            [state for key, state in states.items() if key != "1"],
            ["none"] * 5,
        )

    def test_the_ignore_op_writes_the_url_decision(self):
        # The current UI still sends `ignore_scene.set`; the film state reads
        # the URL decisions, so the two must not drift.
        self.upsert(scene("1", urls=["https://u.test/1"]))
        self.run_op("patch", {"ops": [{
            "op": "ignore_scene.set",
            "endpoint": self.endpoint,
            "id": "1",
            "snapshot": "{}",
        }]})
        self.assertEqual(self.states(), {"1": "ignored"})
        self.run_op("patch", {"ops": [{
            "op": "ignore_scene.del",
            "endpoint": self.endpoint,
            "id": "1",
        }]})
        self.assertEqual(self.states(), {"1": "none"})


class OwnedTest(unittest.TestCase):
    """The library mirror: keys arrive, the URL pages are derived from them."""

    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.endpoint = "https://e/graphql"

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def upsert(self, *scenes):
        return self.run_op(
            "catalog.upsert",
            {"endpoint": self.endpoint, "scenes": list(scenes)},
        )

    def replace_owned(self, keys):
        return self.run_op("catalog.replace_owned", {"keys": keys})

    def owned_urls(self):
        conn = self.store.connect(self.store.db_path(self.dir))
        try:
            return sorted(row[0] for row in conn.execute("SELECT url_key FROM owned_urls"))
        finally:
            conn.close()

    def meta(self):
        conn = self.store.connect(self.store.db_path(self.dir))
        try:
            return dict(conn.execute("SELECT key, value FROM owned_meta"))
        finally:
            conn.close()

    def test_an_owned_key_marks_its_rows_pages(self):
        self.upsert(scene("1", urls=["https://u.test/1"]))
        result = self.replace_owned([self.endpoint + ":1"])
        self.assertEqual(result, {"count": 1, "urls": 2})
        self.assertEqual(self.owned_urls(), ["e/scenes/1", "u.test/1"])

    def test_a_code_key_marks_the_same_way(self):
        self.upsert(scene("1", code="ABC-001", urls=["https://u.test/1"]))
        self.replace_owned(["code:abc-001"])
        self.assertIn("u.test/1", self.owned_urls())

    def test_unowned_rows_are_not_marked(self):
        self.upsert(
            scene("1", code="ABC-001", urls=["https://u.test/1"]),
            scene("2", code="XYZ-002", urls=["https://u.test/2"]),
        )
        self.replace_owned(["code:abc-001"])
        self.assertEqual(self.owned_urls(), ["e/scenes/1", "u.test/1"])

    def test_replacing_with_nothing_clears_the_mirror(self):
        self.upsert(scene("1", urls=["https://u.test/1"]))
        self.replace_owned([self.endpoint + ":1"])
        self.replace_owned([])
        self.assertEqual(self.owned_urls(), [])
        self.assertEqual(self.meta().get("urls"), "0")

    def test_the_meta_counts_what_was_written(self):
        self.upsert(scene("1", urls=["https://u.test/1"]))
        self.replace_owned([self.endpoint + ":1", "code:abc-001", " "])
        self.assertEqual(self.meta().get("keys"), "2")
        self.assertEqual(self.meta().get("urls"), "2")

    def test_films_report_the_owned_state(self):
        self.upsert(
            scene("1", code="ABC-001", urls=["https://u.test/1"], release_date="2024-01-01"),
            scene("2", code="XYZ-002", urls=["https://u.test/2"], release_date="2024-02-01"),
        )
        self.replace_owned(["code:abc-001"])
        result = self.run_op("catalog.films", {"endpoint": self.endpoint})
        states = {film["scene"]["id"]: film["state"] for film in result["films"]}
        self.assertEqual(states, {"1": "owned", "2": "none"})

    def test_a_hub_page_on_an_owned_row_marks_nothing_else(self):
        # Six rows on one landing page make it a hub. Owning one of those rows
        # must not claim the other five (measured on a real library: one owned
        # scene marked 191 unrelated films).
        self.upsert(
            *[
                scene(
                    str(index),
                    code="ABC-00%d" % index,
                    urls=["https://hub.test/list", "https://x.test/%d" % index],
                )
                for index in range(1, 7)
            ],
        )
        self.replace_owned(["code:abc-001"])
        result = self.run_op("catalog.films", {"endpoint": self.endpoint})
        states = [film["state"] for film in result["films"]]
        self.assertEqual(states.count("owned"), 1)
        self.assertEqual(states.count("none"), 5)

    def test_a_shared_page_makes_the_whole_film_owned(self):
        # Two rows of one film, only one of them in the library.
        self.upsert(
            scene("1", code="ABC-001", urls=["https://shared.test/p"]),
            scene("2", code="ABC-002", urls=["https://shared.test/p"]),
        )
        self.replace_owned(["code:abc-001"])
        result = self.run_op("catalog.films", {"endpoint": self.endpoint})
        self.assertEqual(len(result["films"]), 1)
        self.assertEqual(result["films"][0]["state"], "owned")


class FilmsTest(unittest.TestCase):
    """`catalog.films`: the same rows, grouped into one card per release."""

    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def upsert(self, endpoint, *scenes):
        return self.run_op(
            "catalog.upsert",
            {"endpoint": endpoint, "scenes": list(scenes)},
        )

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def films(self, **payload):
        return self.run_op("catalog.films", payload)

    def test_two_sources_of_one_release_are_one_film(self):
        self.upsert("https://a.test/graphql", scene("1", urls=["https://x.test/p"]))
        self.upsert("https://b.test/graphql", scene("1", urls=["https://x.test/p"]))
        result = self.films()
        self.assertEqual(result["count"], 1)
        film = result["films"][0]
        self.assertEqual(len(film["sources"]), 2)
        self.assertEqual(
            sorted(source["endpoint"] for source in film["sources"]),
            ["https://a.test/graphql", "https://b.test/graphql"],
        )
        # The card is the list projection, as `catalog.query` returns it.
        self.assertEqual(film["scene"]["title"], "T1")

    def test_the_relation_is_transitive_across_three_sources(self):
        self.upsert("https://a.test/graphql", scene("1", urls=["https://x.test/1", "https://x.test/2"]))
        self.upsert("https://b.test/graphql", scene("1", urls=["https://x.test/2", "https://x.test/3"]))
        self.upsert("https://c.test/graphql", scene("1", urls=["https://x.test/3", "https://x.test/4"]))
        result = self.films()
        self.assertEqual(result["count"], 1)
        self.assertEqual(len(result["films"][0]["sources"]), 3)

    def test_unrelated_rows_stay_separate(self):
        self.upsert(
            "https://a.test/graphql",
            scene("1", urls=["https://x.test/1"]),
            scene("2", urls=["https://x.test/2"]),
        )
        result = self.films()
        self.assertEqual(result["count"], 2)
        self.assertEqual(len(result["films"]), 2)

    def test_a_hub_url_does_not_merge(self):
        # HUB_MIN_ROWS is 5: six rows on the same landing page stay six films.
        self.upsert(
            "https://a.test/graphql",
            *[
                scene(str(index), urls=["https://hub.test/list"])
                for index in range(1, 7)
            ],
        )
        result = self.films()
        self.assertEqual(result["count"], 6)
        self.assertEqual(
            [len(film["sources"]) for film in result["films"]], [1] * 6
        )

    def test_a_few_rows_on_one_page_still_merge(self):
        self.upsert(
            "https://a.test/graphql",
            *[
                scene(str(index), urls=["https://hub.test/list"])
                for index in range(1, 4)
            ],
        )
        self.assertEqual(self.films()["count"], 1)

    def test_paging_is_over_films(self):
        self.upsert(
            "https://a.test/graphql",
            scene("1", urls=["https://x.test/1"], release_date="2024-01-01"),
            scene("2", urls=["https://x.test/2"], release_date="2024-02-01"),
            scene("3", urls=["https://x.test/3"], release_date="2024-03-01"),
        )
        first = self.films(limit=2)
        self.assertEqual(first["count"], 3)
        self.assertEqual(
            [film["scene"]["id"] for film in first["films"]], ["3", "2"]
        )
        second = self.films(limit=2, offset=2)
        self.assertEqual(
            [film["scene"]["id"] for film in second["films"]], ["1"]
        )

    def test_a_row_without_urls_is_one_film(self):
        self.upsert(
            "https://a.test/graphql",
            scene("1", urls=[]),
            scene("2", urls=[]),
        )
        self.assertEqual(self.films()["count"], 2)

class RanksTest(unittest.TestCase):
    """Ranking snapshots: an observation with a time, stored once."""

    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.endpoint = "https://e/graphql"

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def capture(self, scenes):
        return self.run_op(
            "ranks.capture",
            {"endpoint": self.endpoint, "list": "trending", "scenes": scenes},
        )

    def upsert(self, *scenes):
        return self.run_op(
            "catalog.upsert",
            {"endpoint": self.endpoint, "scenes": list(scenes)},
        )

    def latest(self):
        return self.run_op(
            "ranks.latest", {"endpoint": self.endpoint, "list": "trending"}
        )

    def test_a_capture_keeps_the_order(self):
        result = self.capture([{"id": "a"}, {"id": "b"}, {"id": "c"}])
        self.assertEqual(result["captured"], True)
        self.assertEqual(result["count"], 3)
        latest = self.latest()
        self.assertEqual(
            [(row["id"], row["rank"]) for row in latest["rows"]],
            [("a", 1), ("b", 2), ("c", 3)],
        )
        self.assertEqual(latest["snapshot"]["list"], "trending")

    def test_an_unchanged_list_is_not_stored_again(self):
        self.capture([{"id": "a"}, {"id": "b"}])
        again = self.capture([{"id": "a"}, {"id": "b"}])
        self.assertEqual(again["captured"], False)
        conn = self.store.connect(self.store.db_path(self.dir))
        try:
            count = conn.execute("SELECT COUNT(*) FROM rank_snapshots").fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(count, 1)

    def test_a_changed_order_is_a_new_snapshot(self):
        self.capture([{"id": "a"}, {"id": "b"}])
        changed = self.capture([{"id": "b"}, {"id": "a"}])
        self.assertEqual(changed["captured"], True)
        self.assertEqual([row["id"] for row in self.latest()["rows"]], ["b", "a"])

    def test_an_explicit_rank_wins_over_the_position(self):
        self.capture([{"id": "a", "rank": 10}, {"id": "b", "rank": 2}])
        self.assertEqual(
            [(row["id"], row["rank"]) for row in self.latest()["rows"]],
            [("b", 2), ("a", 10)],
        )

    def test_an_empty_list_has_no_snapshot(self):
        self.assertEqual(self.latest(), {"snapshot": None, "rows": []})

    def test_films_join_the_snapshot_to_the_catalog(self):
        self.upsert(scene("a"), scene("b"), scene("c"))
        self.capture([{"id": "c"}, {"id": "a"}, {"id": "missing"}])
        result = self.run_op(
            "ranks.films", {"endpoint": self.endpoint, "list": "trending"}
        )
        # The order is the source's, and a row the catalog lacks is skipped.
        self.assertEqual(
            [film["scene"]["id"] for film in result["films"]], ["c", "a"]
        )
        self.assertEqual([film["rank"] for film in result["films"]], [1, 2])
        self.assertEqual(result["snapshot"]["list"], "trending")
        self.assertEqual(result["count"], 2)

    def test_films_honour_the_limit(self):
        self.upsert(scene("a"), scene("b"), scene("c"))
        self.capture([{"id": "a"}, {"id": "b"}, {"id": "c"}])
        result = self.run_op(
            "ranks.films",
            {"endpoint": self.endpoint, "list": "trending", "limit": 2},
        )
        self.assertEqual(
            [film["scene"]["id"] for film in result["films"]], ["a", "b"]
        )

    def test_an_empty_snapshot_has_no_films(self):
        result = self.run_op(
            "ranks.films", {"endpoint": self.endpoint, "list": "trending"}
        )
        self.assertEqual(result, {"snapshot": None, "count": 0, "films": []})

    def test_performers_come_from_the_snapshot_in_rank_order(self):
        self.upsert(
            scene(
                "a",
                performers=[
                    {"id": "p1", "name": "A", "gender": "FEMALE"},
                    {"id": "p2", "name": "B", "gender": "MALE"},
                ],
            ),
            scene(
                "b",
                performers=[
                    {"id": "p1", "name": "A", "gender": "FEMALE"},
                    {"id": "p3", "name": "C", "gender": "FEMALE"},
                ],
            ),
        )
        self.capture([{"id": "b"}, {"id": "a"}])
        result = self.run_op(
            "ranks.performers",
            {
                "endpoint": self.endpoint,
                "list": "trending",
                "genders": ["FEMALE"],
            },
        )
        self.assertEqual(
            [performer["id"] for performer in result["performers"]],
            ["p1", "p3"],
        )
        self.assertEqual(
            {
                performer["id"]: performer["scene_count"]
                for performer in result["performers"]
            },
            {"p1": 2, "p3": 1},
        )

    def test_a_missing_gender_filter_keeps_everyone(self):
        self.upsert(
            scene(
                "a",
                performers=[
                    {"id": "p1", "name": "A", "gender": "FEMALE"},
                    {"id": "p2", "name": "B", "gender": "MALE"},
                ],
            )
        )
        self.capture([{"id": "a"}])
        result = self.run_op(
            "ranks.performers", {"endpoint": self.endpoint, "list": "trending"}
        )
        self.assertEqual(
            [performer["id"] for performer in result["performers"]],
            ["p1", "p2"],
        )

    def test_unknown_list_is_rejected(self):
        with self.assertRaises(ValueError):
            self.run_op(
                "ranks.capture",
                {"endpoint": self.endpoint, "list": "weekly", "scenes": []},
            )


class SyncTest(unittest.TestCase):
    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def targets(self, *pairs):
        return self.run_op(
            "sync.targets",
            {
                "targets": [
                    {"endpoint": "e", "kind": kind, "target_id": target_id}
                    for kind, target_id in pairs
                ]
            },
        )

    def test_targets_are_idempotent(self):
        first = self.targets(("performer", "P1"), ("studio", "S1"))
        self.assertEqual(first, {"added": 2, "total": 2, "at": first["at"]})
        second = self.targets(("performer", "p1"), ("studio", "s1"))
        self.assertEqual(second["added"], 0)
        self.assertEqual(second["total"], 2)

    def test_a_recent_target_carries_its_group(self):
        # `recent` is one query per subscription group ("performer"/"studio"),
        # so the group name is the id; an empty one would mean "the whole
        # source", which is not a target anyone asked for.
        result = self.run_op(
            "sync.targets",
            {"targets": [{"endpoint": "e", "kind": "recent", "target_id": "performer"}]},
        )
        self.assertEqual(result["total"], 1)
        target = self.run_op("sync.next")["target"]
        self.assertEqual(target["kind"], "recent")
        self.assertEqual(target["target_id"], "performer")
        empty = self.run_op(
            "sync.targets",
            {"targets": [{"endpoint": "e", "kind": "recent", "target_id": ""}]},
        )
        self.assertEqual(empty["total"], 1)

    def test_a_recent_target_reports_its_progress(self):
        self.run_op(
            "sync.targets",
            {"targets": [{"endpoint": "e", "kind": "recent", "target_id": "studio"}]},
        )
        self.run_op(
            "sync.report",
            {
                "endpoint": "e",
                "kind": "recent",
                "target_id": "studio",
                "cursor_page": 2,
                "status": "done",
                "pages": 1,
                "upserts": 100,
            },
        )
        target = self.run_op("sync.next")["target"]
        self.assertEqual(target["cursor_page"], 2)
        self.assertEqual(target["target_id"], "studio")

    def test_a_trending_target_has_an_empty_id_too(self):
        result = self.run_op(
            "sync.targets",
            {"targets": [{"endpoint": "e", "kind": "trending", "target_id": ""}]},
        )
        self.assertEqual(result["total"], 1)
        self.run_op(
            "sync.report",
            {
                "endpoint": "e",
                "kind": "trending",
                "target_id": "",
                "cursor_page": 1,
                "status": "done",
                "pages": 1,
                "upserts": 100,
            },
        )
        target = self.run_op("sync.next")["target"]
        self.assertEqual(target["kind"], "trending")

    def test_a_target_no_longer_listed_is_dropped(self):
        # The target list is derived from the subscriptions, so it is also the
        # answer to what to forget: an unsubscribed entity must stop crawling.
        self.targets(("performer", "p1"), ("studio", "s1"))
        self.run_op(
            "sync.report",
            {
                "endpoint": "e",
                "kind": "performer",
                "target_id": "p1",
                "cursor_page": 3,
                "pages": 2,
                "upserts": 10,
            },
        )
        result = self.targets(("performer", "p1"))
        self.assertEqual(result["total"], 1)
        # The kept target keeps its cursor; pruning does not restart it.
        target = self.run_op("sync.next")["target"]
        self.assertEqual(target["target_id"], "p1")
        self.assertEqual(target["cursor_page"], 3)

    def test_next_walks_unseen_targets_first(self):
        self.targets(("performer", "p1"), ("performer", "p2"))
        first = self.run_op("sync.next")["target"]
        self.assertEqual(first["target_id"], "p1")

        self.run_op(
            "sync.report",
            {
                "endpoint": "e",
                "kind": "performer",
                "target_id": "p1",
                "cursor_page": 3,
                "pages": 2,
                "upserts": 50,
            },
        )
        second = self.run_op("sync.next")["target"]
        self.assertEqual(second["target_id"], "p2")

        reported = self.run_op("sync.next", {"endpoint": "e"})["target"]
        self.assertEqual(reported["target_id"], "p2")

    def test_report_updates_the_cursor_and_writes_a_run(self):
        self.targets(("performer", "p1"))
        self.run_op(
            "sync.report",
            {
                "endpoint": "e",
                "kind": "performer",
                "target_id": "p1",
                "cursor_page": 4,
                "status": "done",
                "pages": 4,
                "upserts": 400,
            },
        )
        conn = self.store.connect(self.store.db_path(self.dir))
        try:
            cursor = conn.execute(
                "SELECT cursor_page, status FROM sync_targets"
            ).fetchone()
            run = conn.execute(
                "SELECT pages, upserts, status FROM sync_runs"
            ).fetchone()
        finally:
            conn.close()
        self.assertEqual(tuple(cursor), (4, "done"))
        self.assertEqual(tuple(run), (4, 400, "done"))


class ShotsTest(unittest.TestCase):
    """`shots.fetch` turns an r18.dev page URL into its JSON endpoint."""

    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.endpoint = "https://e/graphql"

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def upsert(self, urls):
        self.run_op(
            "catalog.upsert",
            {
                "endpoint": self.endpoint,
                "scenes": [scene("1", urls=urls)],
            },
        )

    def fetch(self, force=False):
        payload = {"endpoint": self.endpoint, "scene_id": "1"}
        if force:
            payload["force"] = True
        return self.run_op("shots.fetch", payload)

    def test_only_r18_dev_links_are_used(self):
        self.upsert(
            [
                {"url": "https://www.r18.com/videos/vod/movies/detail/-/id=abc123/"},
                {"url": "https://www.dmm.co.jp/digital/video/abc123/"},
            ]
        )
        with mock.patch.object(r18_service, "r18_gallery") as gallery:
            result = self.fetch()
        gallery.assert_not_called()
        self.assertEqual(result["status"], "nosource")
        self.assertEqual(result["urls"], [])

    def test_the_upsert_records_a_scene_without_a_source(self):
        self.upsert([{"url": "https://www.dmm.co.jp/digital/video/abc123/"}])
        row = self.run_op(
            "catalog.query", {"endpoint": self.endpoint}
        )["scenes"][0]
        self.assertEqual(row["shots_status"], "nosource")

    def test_the_upsert_clears_nosource_when_a_link_appears(self):
        self.upsert([{"url": "https://example.test/none"}])
        self.upsert(
            [{"url": "https://r18.dev/videos/vod/movies/detail/-/id=abc123/"}]
        )
        row = self.run_op(
            "catalog.query", {"endpoint": self.endpoint}
        )["scenes"][0]
        self.assertEqual(row["shots_status"], "")

    def test_maps_the_page_url_to_its_json_endpoint(self):
        self.upsert(
            [{"url": "https://r18.dev/videos/vod/movies/detail/-/id=1dldss561/"}]
        )
        shots = [
            "https://pics.dmm.co.jp/digital/video/1dldss561/1dldss561-1.jpg"
        ]
        with mock.patch.object(
            r18_service, "r18_gallery", return_value=shots
        ) as gallery:
            result = self.fetch()
        gallery.assert_called_once_with(
            "https://r18.dev/videos/vod/movies/detail/-/combined=1dldss561/json"
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["urls"], shots)
        self.assertFalse(result["cached"])

    def test_a_cached_result_does_not_fetch_again(self):
        self.upsert(
            [{"url": "https://r18.dev/videos/vod/movies/detail/-/id=abc123/"}]
        )
        shots = ["https://pics.dmm.co.jp/x/abc123-1.jpg"]
        with mock.patch.object(
            r18_service, "r18_gallery", return_value=shots
        ) as gallery:
            self.fetch()
            second = self.fetch()
        self.assertEqual(gallery.call_count, 1)
        self.assertTrue(second["cached"])
        self.assertEqual(second["urls"], shots)

    def test_force_bypasses_the_cache(self):
        self.upsert(
            [{"url": "https://r18.dev/videos/vod/movies/detail/-/id=abc123/"}]
        )
        with mock.patch.object(
            r18_service, "r18_gallery", return_value=[]
        ) as gallery:
            self.fetch(force=True)
            self.fetch(force=True)
        self.assertEqual(gallery.call_count, 2)

    def test_a_failure_is_cached_for_a_day(self):
        self.upsert(
            [{"url": "https://r18.dev/videos/vod/movies/detail/-/id=abc123/"}]
        )
        with mock.patch.object(
            r18_service, "r18_gallery", side_effect=OSError("no proxy")
        ) as gallery:
            first = self.fetch()
            second = self.fetch()
        self.assertEqual(first["status"], "error")
        self.assertEqual(second["status"], "error")
        self.assertTrue(second["cached"])
        self.assertEqual(gallery.call_count, 1)

    def test_a_sync_does_not_wipe_the_cache(self):
        self.upsert(
            [{"url": "https://r18.dev/videos/vod/movies/detail/-/id=abc123/"}]
        )
        shots = ["https://pics.dmm.co.jp/x/abc123-1.jpg"]
        with mock.patch.object(r18_service, "r18_gallery", return_value=shots):
            self.fetch()
        # The next sync page for the same scene updates metadata only.
        self.upsert(
            [{"url": "https://r18.dev/videos/vod/movies/detail/-/id=abc123/"}]
        )
        with mock.patch.object(r18_service, "r18_gallery") as gallery:
            cached = self.fetch()
        gallery.assert_not_called()
        self.assertEqual(cached["urls"], shots)

    def test_an_unknown_scene_is_reported_as_missing(self):
        result = self.fetch()
        self.assertEqual(result["status"], "missing")


if __name__ == "__main__":
    unittest.main()
