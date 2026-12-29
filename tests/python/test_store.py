"""Tests for the store: the catalog, decisions and the ownership mirror.

Every row is a card (one source's scene); there is no URL identity, so these
tests assert the rules that replaced it: `stash_key` ownership, the two
decision filters and the subscription scope.
"""

import os
import pathlib
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.adapters import stash_db  # noqa: E402
from backend.ops import mirrors as mirror_ops  # noqa: E402
from backend.ops import owned as owned_ops  # noqa: E402
from backend.ops import store as store_ops  # noqa: E402
from backend.store import catalog, db, schema, sync_state  # noqa: E402
from backend.store.mirrors import owned as owned_store  # noqa: E402

from .store_call import call as store_call  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"


class FakeStash:
    """The one thing the ownership refresh asks Stash for: its database path."""

    def __init__(self, path):
        self.path = path
        self.calls = 0

    def database_path(self):
        self.calls += 1
        return self.path


class SubscribedStash:
    """The three queries `subscriptions_service.subscribed` runs."""

    def __init__(self, performers=(), studios=(), tags=()):
        self.performers = list(performers)
        self.studios = list(studios)
        self.tags = list(tags)

    def graphql(self, query, variables=None):
        if "findPerformers" in query:
            return {"findPerformers": {"performers": self.performers}}
        if "findTags" in query:
            return {"findTags": {"tags": self.tags}}
        return {"findStudios": {"studios": self.studios}}


def write_stash_db(path, links):
    """A Stash-shaped database: the link table and the entity tables joined."""
    conn = sqlite3.connect(path)
    conn.execute(
        "CREATE TABLE scene_stash_ids ("
        "scene_id INTEGER, endpoint TEXT, stash_id TEXT, updated_at TEXT)"
    )
    conn.executemany(
        "INSERT INTO scene_stash_ids VALUES (?, ?, ?, ?)",
        [
            (index, endpoint, stash_id, "2026-01-01T00:00:00Z")
            for index, (endpoint, stash_id) in enumerate(links)
        ],
    )
    # The count queries join these; empty tables are enough for the tests that
    # only care about the keys, and a test that wants counts fills them. The
    # entity link tables are the shape current Stash uses: an entity has no
    # `stash_id` column, its links are rows in `*_stash_ids`.
    for table, columns in (
        ("performers", "id INTEGER PRIMARY KEY"),
        ("studios", "id INTEGER PRIMARY KEY"),
        ("tags", "id INTEGER PRIMARY KEY"),
        ("scenes", "id INTEGER PRIMARY KEY, studio_id INTEGER"),
        ("performers_scenes", "performer_id INTEGER, scene_id INTEGER"),
        ("scenes_tags", "tag_id INTEGER, scene_id INTEGER"),
        ("performer_stash_ids", "performer_id INTEGER, endpoint TEXT,"
         " stash_id TEXT"),
        ("studio_stash_ids", "studio_id INTEGER, endpoint TEXT, stash_id TEXT"),
        ("tag_stash_ids", "tag_id INTEGER, endpoint TEXT, stash_id TEXT"),
    ):
        conn.execute("CREATE TABLE {}({})".format(table, columns))
    conn.commit()
    conn.close()


def touch(plugin_dir, rel_path):
    """Creates a cached file under the plugin's asset root."""
    path = os.path.join(plugin_dir, "assets", rel_path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as handle:
        handle.write(b"png")
    return path


def scene(scene_id, **overrides):
    row = {
        "id": scene_id,
        "code": "ABC-" + scene_id,
        "title": "Scene " + scene_id,
        "release_date": "2026-01-0{}".format(scene_id[-1]),
        "duration": 3600,
        "studio": {"id": "studio-1", "name": "Studio One"},
        "details": "A scene.",
        "images": ["https://img.example/{}.jpg".format(scene_id)],
        "urls": [],
        "tags": [{"id": "t1", "name": "Tag"}],
        "performers": [
            {"id": "p1", "name": "Performer", "image": "", "gender": "FEMALE"}
        ],
    }
    row.update(overrides)
    return row


def install_write_counter(conn, table_ops):
    """Log one `table:OP` entry per write trigger installed."""
    conn.execute("CREATE TEMP TABLE write_log(entry TEXT)")
    for table, ops in table_ops:
        for op in ops:
            conn.execute(
                "CREATE TEMP TRIGGER {name} AFTER {op} ON {table}"
                " BEGIN INSERT INTO write_log VALUES('{table}:{op}'); END".format(
                    name="{}_{}_writes".format(table, op.lower()),
                    op=op,
                    table=table,
                )
            )


class StoreTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        from .scraper_rules import install_rules

        install_rules(self.dir)
        from backend.services import scrapers

        scrapers.set_config({})

    def run_op(self, op, payload=None, stash=None):
        return store_ops.run(op, payload or {}, self.dir, stash=stash)

    def connect(self):
        return db.connect(db.db_path(self.dir))

    def run_refresh_owned(self, payload, stash):
        # The op entry is gone; the mirror rebuild is an internal call now.
        return store_call(
            self.dir, owned_ops.refresh, payload, self.dir, stash=stash
        )

    def read_performer(self, payload):
        return store_call(self.dir, catalog.performer, payload, self.dir)

    def upsert(self, *rows):
        return store_call(
            self.dir,
            catalog.upsert,
            {"endpoint": ENDPOINT, "scenes": list(rows)},
            self.dir,
        )

    def replace_owned(self, keys):
        return store_call(
            self.dir, owned_store.refresh_owned, {key: "" for key in keys}
        )

    def dead_studio_image(self):
        """A stored studio logo whose cached file is not there."""
        self.upsert(
            scene(
                "s1",
                studio={
                    "id": "studio-1",
                    "name": "Studio One",
                    "image": "https://box.test/studio.png",
                },
            )
        )
        conn = self.connect()
        try:
            conn.execute(
                "INSERT INTO image_files(source_url, rel_path, status)"
                " VALUES(?, ?, 'ok')",
                ("https://box.test/studio.png", "cache/studio.png"),
            )
            conn.commit()
        finally:
            conn.close()

    def test_a_fresh_database_is_at_the_current_version(self):
        self.run_op("decisions.list")
        conn = self.connect()
        try:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            tables = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                )
                if not row[0].startswith("sqlite_")
            }
        finally:
            conn.close()
        self.assertEqual(version, schema.SCHEMA_VERSION)
        self.assertEqual(tables, set(schema._TABLES))

    def test_a_partial_schema_at_the_current_version_is_repaired(self):
        # A racing upgrade (or a killed process) can leave user_version at the
        # current version with tables missing; every read would then fail
        # with "no such table".
        self.run_op("decisions.list")
        conn = self.connect()
        try:
            conn.execute("DROP TABLE image_files")
            conn.commit()
        finally:
            conn.close()
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})
        self.assertEqual(card["count"], 0)
        conn = self.connect()
        try:
            names = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                )
            }
        finally:
            conn.close()
        self.assertIn("image_files", names)

    def test_two_ensure_calls_leave_one_complete_schema(self):
        # Two processes opening the file at once is the normal case (an
        # operation and a task). One must not drop what the other created.
        self.run_op("decisions.list")
        self.run_op("catalog.scenes", {"endpoint": ENDPOINT})
        conn = self.connect()
        try:
            names = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                )
            }
            version = conn.execute("PRAGMA user_version").fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(version, schema.SCHEMA_VERSION)
        for name in ("scenes", "image_files", "stream_state", "trend"):
            self.assertIn(name, names)

    def test_a_read_block_runs_in_one_snapshot(self):
        conn = self.connect()
        self.addCleanup(conn.close)
        self.assertFalse(conn.in_transaction)
        with db.read_snapshot(conn):
            self.assertTrue(conn.in_transaction)
        self.assertFalse(conn.in_transaction)

    def test_a_read_snapshot_isolates_and_does_not_block_a_writer(self):
        self.upsert(scene("s1"))
        conn = self.connect()
        self.addCleanup(conn.close)
        writer = self.connect()
        self.addCleanup(writer.close)
        with db.read_snapshot(conn):
            before = conn.execute(
                "SELECT COUNT(*) FROM scenes"
            ).fetchone()[0]
            with writer:
                writer.execute(
                    "INSERT INTO scenes(endpoint, box_scene_id)"
                    " VALUES(?, ?)",
                    (ENDPOINT, "s2"),
                )
            after = conn.execute(
                "SELECT COUNT(*) FROM scenes"
            ).fetchone()[0]
        self.assertEqual(before, 1)
        self.assertEqual(after, 1)
        self.assertEqual(
            conn.execute("SELECT COUNT(*) FROM scenes").fetchone()[0], 2
        )

    def test_a_read_snapshot_keeps_an_open_transaction(self):
        conn = self.connect()
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        conn.execute("BEGIN IMMEDIATE")
        conn.execute(
            "INSERT INTO sync_state(key, at) VALUES(?, ?)", ("probe", 1)
        )
        with db.read_snapshot(conn):
            self.assertTrue(conn.in_transaction)
        self.assertTrue(conn.in_transaction)
        self.assertEqual(
            conn.execute(
                "SELECT COUNT(*) FROM sync_state WHERE key='probe'"
            ).fetchone()[0],
            1,
        )
        conn.rollback()
        with self.assertRaises(RuntimeError):
            with db.read_snapshot(conn):
                raise RuntimeError("boom")
        self.assertFalse(conn.in_transaction)

    def test_the_data_dir_and_database_are_private(self):
        with mock.patch.object(db, "_POSIX", True), mock.patch(
            "backend.store.db.os.chmod"
        ) as chmod:
            path = db.db_path(self.dir)
            conn = db.connect(path)
            conn.close()
        chmod.assert_any_call(os.path.join(self.dir, "data"), 0o700)
        chmod.assert_any_call(path, 0o600)

    def test_the_studio_filter_uses_the_studio_index(self):
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            plan = [
                row[3]
                for row in conn.execute(
                    "EXPLAIN QUERY PLAN SELECT COUNT(*) FROM scenes s"
                    " WHERE s.endpoint=? AND s.studio_id IN (?)",
                    (ENDPOINT, "st-1"),
                )
            ]
        finally:
            conn.close()
        self.assertTrue(any("scenes_studio" in line for line in plan), plan)

    def test_a_connection_takes_a_page_cache_budget(self):
        small = db.connect(
            db.db_path(self.dir), page_cache_mb=db.SMALL_CACHE_MB
        )
        self.addCleanup(small.close)
        self.assertEqual(
            small.execute("PRAGMA cache_size").fetchone()[0],
            -db.SMALL_CACHE_MB * 1024,
        )
        plain = self.connect()
        self.addCleanup(plain.close)
        self.assertEqual(
            plain.execute("PRAGMA cache_size").fetchone()[0],
            -db.DEFAULT_CACHE_MB * 1024,
        )

    def test_a_page_writes_each_performer_profile_once(self):
        from unittest import mock

        from backend.store import catalog as catalog_store

        with mock.patch.object(
            catalog_store.write,
            "_upsert_box_performer",
            wraps=catalog_store.write._upsert_box_performer,
        ) as write:
            result = self.upsert(scene("s1"), scene("s2"))
        self.assertEqual(result["upserted"], 2)
        self.assertEqual(write.call_count, 1)

    def test_entity_ids_from_the_source_are_stored_lowercased(self):
        self.upsert(
            scene(
                "s1",
                studio={"id": "STUDIO-1", "name": "Studio One"},
                tags=[{"id": "TAG-1", "name": "Tag"}],
                performers=[{"id": "PERF-1", "name": "Performer"}],
            )
        )
        conn = self.connect()
        try:
            self.assertEqual(
                conn.execute(
                    "SELECT studio_id FROM scenes WHERE box_scene_id='s1'"
                ).fetchone()[0],
                "studio-1",
            )
            self.assertEqual(
                conn.execute(
                    "SELECT box_performer_id FROM scene_performers"
                    " WHERE box_scene_id='s1'"
                ).fetchone()[0],
                "perf-1",
            )
            self.assertEqual(
                conn.execute(
                    "SELECT box_tag_id FROM scene_tags"
                    " WHERE box_scene_id='s1'"
                ).fetchone()[0],
                "tag-1",
            )
            self.assertEqual(
                conn.execute(
                    "SELECT box_performer_id FROM box_performers"
                ).fetchone()[0],
                "perf-1",
            )
            self.assertEqual(
                conn.execute(
                    "SELECT box_studio_id FROM box_studios"
                ).fetchone()[0],
                "studio-1",
            )
            tags_json = conn.execute(
                "SELECT tags_json FROM scenes WHERE box_scene_id='s1'"
            ).fetchone()[0]
            self.assertIn("tag-1", tags_json)
            self.assertNotIn("TAG-1", tags_json)
            self.assertEqual(
                catalog.linked_scene_ids(
                    conn, ENDPOINT, "performer", ["PERF-1"]
                ),
                {"s1"},
            )
        finally:
            conn.close()
        result = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "studios": {
                        "modifier": "INCLUDES",
                        "value": ["STUDIO-1"],
                    },
                    "performers": {
                        "modifier": "INCLUDES",
                        "value": ["PERF-1"],
                    },
                },
            },
        )
        self.assertEqual([card["id"] for card in result["scenes"]], ["s1"])

    def test_tag_links_keep_every_tag_beyond_the_display_cap(self):
        from backend.store.catalog.constants import MAX_TAGS

        tags = [
            {"id": "t%02d" % index, "name": "T%d" % index}
            for index in range(MAX_TAGS + 5)
        ]
        self.upsert(scene("s1", tags=tags))
        conn = self.connect()
        try:
            count = conn.execute(
                "SELECT COUNT(*) FROM scene_tags WHERE box_scene_id='s1'"
            ).fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(count, MAX_TAGS + 5)
        result = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "tags": {
                        "modifier": "INCLUDES",
                        "value": ["t%02d" % MAX_TAGS],
                    }
                },
            },
        )
        self.assertEqual([card["id"] for card in result["scenes"]], ["s1"])
        self.assertEqual(len(result["scenes"][0]["tags"]), MAX_TAGS)
        picker = self.run_op(
            "catalog.entities",
            {"endpoint": ENDPOINT, "kind": "tags", "q": "T%d" % MAX_TAGS},
        )
        self.assertEqual(
            [(entry["id"], entry["name"]) for entry in picker],
            [("t%02d" % MAX_TAGS, "T%d" % MAX_TAGS)],
        )

    def test_a_rolled_back_scene_keeps_its_performer_profile_writable(self):
        original = catalog.write._diff_links

        def diff(conn, kind, endpoint, scene_id, wanted, old):
            if kind == "tag" and scene_id == "s1":
                raise RuntimeError("bad tag")
            return original(conn, kind, endpoint, scene_id, wanted, old)

        with mock.patch.object(
            catalog.write, "_diff_links", side_effect=diff
        ):
            result = self.upsert(scene("s1"), scene("s2"))
        self.assertEqual(len(result["errors"]), 1)
        self.assertEqual(result["upserted"], 1)
        conn = self.connect()
        try:
            performers = [
                row[0]
                for row in conn.execute(
                    "SELECT box_performer_id FROM box_performers"
                    " WHERE endpoint=?",
                    (ENDPOINT,),
                )
            ]
        finally:
            conn.close()
        self.assertEqual(performers, ["p1"])

    def test_an_unbounded_read_still_honours_offset(self):
        self.upsert(scene("s1"), scene("s2"), scene("s3"))
        for sort in ("date", "random"):
            with self.subTest(sort=sort):
                result = self.run_op(
                    "catalog.scenes",
                    {
                        "endpoint": ENDPOINT,
                        "limit": 0,
                        "offset": 1,
                        "sort": sort,
                        "seed": 7,
                    },
                )
                self.assertEqual(result["count"], 3)
                self.assertEqual(len(result["scenes"]), 2)
                whole = self.run_op(
                    "catalog.scenes",
                    {
                        "endpoint": ENDPOINT,
                        "limit": 0,
                        "sort": sort,
                        "seed": 7,
                    },
                )
                self.assertEqual(
                    [row["id"] for row in result["scenes"]],
                    [row["id"] for row in whole["scenes"]][1:],
                )

    def test_source_cleared_entity_fields_are_cleared(self):
        performer = {
            "id": "p1",
            "name": "Old",
            "image": "https://img/p1.png",
            "gender": "FEMALE",
            "birth_date": "1990-01-01",
            "country": "JP",
            "aliases": ["Alias"],
        }
        self.upsert(
            scene(
                "s1",
                studio={
                    "id": "st1",
                    "name": "Old Studio",
                    "image": "https://img/st1.png",
                },
                performers=[performer],
            )
        )
        cleared = {
            "id": "p1",
            "name": "",
            "image": "",
            "gender": "",
            "birth_date": "",
            "country": "",
            "aliases": [],
        }
        self.upsert(
            scene(
                "s1",
                studio={"id": "st1", "name": "", "image": ""},
                performers=[cleared],
            )
        )
        conn = self.connect()
        try:
            person = conn.execute(
                "SELECT name, image, gender, birth_date, country, aliases_json"
                " FROM box_performers WHERE box_performer_id='p1'"
            ).fetchone()
            studio = conn.execute(
                "SELECT name, image FROM box_studios"
                " WHERE box_studio_id='st1'"
            ).fetchone()
        finally:
            conn.close()
        self.assertEqual(tuple(person), ("", "", "", "", "", "[]"))
        self.assertEqual(tuple(studio), ("", ""))

    def test_missing_entity_fields_keep_stored_values(self):
        self.upsert(
            scene(
                "s1",
                performers=[
                    {
                        "id": "p1",
                        "name": "Old",
                        "image": "https://img/p1.png",
                        "gender": "FEMALE",
                    }
                ],
            )
        )
        self.upsert(scene("s1", performers=[{"id": "p1", "name": "New"}]))
        conn = self.connect()
        try:
            person = conn.execute(
                "SELECT name, image, gender FROM box_performers"
                " WHERE box_performer_id='p1'"
            ).fetchone()
        finally:
            conn.close()
        self.assertEqual(
            tuple(person), ("New", "https://img/p1.png", "FEMALE")
        )

    def test_a_duplicate_scene_row_keeps_the_later_fields(self):
        outcome = self.upsert(
            scene("s1", title="First"),
            scene("s1", title="Second"),
        )
        self.assertEqual(outcome["known"], 1)
        rows = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT}
        )["scenes"]
        self.assertEqual([card["title"] for card in rows], ["Second"])

    def test_a_row_that_fails_mid_write_leaves_no_partial_row(self):
        from unittest import mock

        from backend.store import catalog as catalog_store

        original = catalog_store.write._upsert_box_performer

        def write(conn, endpoint, performer, now):
            if performer.get("id") == "p2":
                raise ValueError("bad performer")
            return original(conn, endpoint, performer, now)

        second = scene(
            "s2",
            performers=[
                {"id": "p1", "name": "Performer"},
                {"id": "p2", "name": "Other"},
            ],
        )
        with mock.patch.object(catalog_store.write, "_upsert_box_performer", write):
            result = self.upsert(scene("s1"), second)
        self.assertEqual(result["upserted"], 1)
        self.assertEqual(len(result["errors"]), 1)
        data = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})
        self.assertEqual([card["id"] for card in data["scenes"]], ["s1"])

    def test_a_concurrent_writer_does_not_drop_the_page(self):
        # A deferred transaction reads first and writes second; a writer that
        # commits in between turns the write into an upgrade of a stale
        # snapshot, which SQLite refuses with "database is locked" instead of
        # waiting. The page takes the write lock before it reads, so the
        # commit cannot land in that gap.
        second = self.connect()
        self.addCleanup(second.close)
        schema.ensure_schema(second)
        outcome = {}
        connected = threading.Event()
        go = threading.Event()

        def write():
            # The connection is made in this thread, not handed over:
            # sqlite3 refuses a connection shared across threads.
            conn = db.connect(db.db_path(self.dir))
            try:
                connected.set()
                go.wait(5)
                outcome.update(
                    catalog.upsert(
                        conn,
                        {"endpoint": ENDPOINT, "scenes": [scene("s1")]},
                    )
                )
            finally:
                conn.close()

        worker = threading.Thread(target=write)
        worker.start()
        self.assertTrue(connected.wait(5))
        second.execute("BEGIN IMMEDIATE")
        second.execute(
            "INSERT INTO request_pacer(endpoint, next_at) VALUES('probe', 1)"
        )
        go.set()
        time.sleep(0.3)
        second.commit()
        worker.join(10)
        self.assertFalse(worker.is_alive())
        self.assertEqual(outcome.get("errors"), [])
        self.assertEqual(outcome.get("upserted"), 1)
        data = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})
        self.assertEqual([card["id"] for card in data["scenes"]], ["s1"])

    def test_an_open_transaction_does_not_stop_the_page(self):
        # Python opens an implicit transaction at the first DML. A caller
        # that leaves one open is committed by the page; otherwise the
        # BEGIN IMMEDIATE entry would refuse to nest and drop the page.
        conn = self.connect()
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        conn.execute(
            "INSERT INTO request_pacer(endpoint, next_at) VALUES('probe', 1)"
        )
        self.assertTrue(conn.in_transaction)

        result = catalog.upsert(
            conn, {"endpoint": ENDPOINT, "scenes": [scene("s1")]}
        )

        self.assertEqual(result["errors"], [])
        self.assertFalse(conn.in_transaction)
        fresh = self.connect()
        self.addCleanup(fresh.close)
        self.assertEqual(
            fresh.execute("SELECT COUNT(*) FROM request_pacer").fetchone()[0], 1
        )
        data = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})
        self.assertEqual([card["id"] for card in data["scenes"]], ["s1"])

    def test_an_upsert_stores_the_card_fields(self):
        result = self.upsert(scene("s1"))
        self.assertEqual(result["upserted"], 1)
        data = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT}
        )
        self.assertEqual(data["count"], 1)
        card = data["scenes"][0]
        self.assertEqual(card["id"], "s1")
        self.assertEqual(card["key"], "{}:s1".format(ENDPOINT))
        self.assertEqual(card["studio"]["name"], "Studio One")
        self.assertEqual(card["performers"][0]["name"], "Performer")

    def test_the_studio_logo_rides_with_the_scene(self):
        self.upsert(
            scene(
                "s1",
                studio={
                    "id": "studio-1",
                    "name": "Studio One",
                    "image": "https://box.test/studio.png",
                },
            )
        )
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertEqual(card["studio"]["image"], "https://box.test/studio.png")

        # A later upsert that carries no image keeps the stored one.
        self.upsert(scene("s1", title="Renamed"))
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertEqual(card["title"], "Renamed")
        self.assertEqual(card["studio"]["image"], "https://box.test/studio.png")

    def test_catalog_read_sorts_by_date_and_marked_time(self):
        self.upsert(
            scene("s1", release_date="2026-01-01"),
            scene("s2", release_date="2026-01-02"),
            scene("s3", release_date="2026-01-03"),
        )
        keys = ["{}:{}".format(ENDPOINT, sid) for sid in ("s1", "s2", "s3")]
        conn = self.connect()
        try:
            conn.execute(
                "INSERT INTO decisions(kind,key,created_at)"
                " VALUES('wanted',?,300)",
                (keys[0],),
            )
            conn.execute(
                "INSERT INTO decisions(kind,key,created_at)"
                " VALUES('hidden',?,100)",
                (keys[2],),
            )
            conn.commit()
        finally:
            conn.close()

        def ids(sort=None, direction=None, limit=None, offset=None):
            payload = {
                "endpoint": ENDPOINT,
                "criteria": {
                    "scene_state": {
                        "value": ["normal", "wanted", "hidden"],
                        "modifier": "INCLUDES",
                    }
                },
            }
            if sort:
                payload["sort"] = sort
            if direction:
                payload["direction"] = direction
            if limit is not None:
                payload["limit"] = limit
            if offset is not None:
                payload["offset"] = offset
            return [
                row["id"]
                for row in self.run_op("catalog.scenes", payload)["scenes"]
            ]

        self.assertEqual(ids("date", "asc"), ["s1", "s2", "s3"])
        self.assertEqual(ids("marked", "desc"), ["s1", "s3", "s2"])
        self.assertEqual(ids("marked", "asc"), ["s3", "s1", "s2"])
        self.assertEqual(ids("marked", "desc", limit=1, offset=0), ["s1"])
        # A page can span the marked rows and the first unmarked rows.
        self.assertEqual(
            ids("marked", "desc", limit=2, offset=1), ["s3", "s2"]
        )
        self.assertEqual(ids("marked", "desc", limit=2, offset=2), ["s2"])
        self.assertEqual(ids(), ["s3", "s2", "s1"])

    def test_catalog_search_matches_the_stored_text_fields(self):
        self.upsert(
            scene(
                "s1",
                title="Alpha One",
                code="AAA-001",
                details="quiet",
                director="DirAlpha",
                studio={"id": "st1", "name": "Studio One"},
                performers=[{"id": "p1", "name": "Perf One"}],
                tags=[{"id": "t1", "name": "Tag One"}],
            ),
            scene(
                "s2",
                title="Beta Two",
                code="BBB-002",
                details="loud",
                director="DirBeta",
                studio={"id": "st2", "name": "Studio Two"},
                performers=[{"id": "p2", "name": "Perf Two"}],
                tags=[{"id": "t2", "name": "Tag Two"}],
            ),
        )
        conn = self.connect()
        try:
            conn.execute(
                "UPDATE box_performers SET aliases_json='[\"Alias P\"]'"
                " WHERE box_performer_id='p1'"
            )
            conn.execute(
                "UPDATE box_studios SET profile_json='{\"aliases\":[\"Alias S\"]}'"
                " WHERE box_studio_id='st1'"
            )
            conn.execute(
                "UPDATE box_tags SET profile_json='{\"aliases\":[\"Alias T\"]}'"
                " WHERE box_tag_id='t1'"
            )
            conn.commit()
        finally:
            conn.close()

        def ids(q):
            return [
                row["id"]
                for row in self.run_op(
                    "catalog.scenes",
                    {
                        "endpoint": ENDPOINT,
                        "q": q,
                    },
                )["scenes"]
            ]

        self.assertEqual(ids("Alpha"), ["s1"])
        self.assertEqual(ids("BBB-002"), ["s2"])
        self.assertEqual(ids("loud"), ["s2"])
        self.assertEqual(ids("DirAlpha"), ["s1"])
        self.assertEqual(ids("Studio Two"), ["s2"])
        self.assertEqual(ids("Perf One"), ["s1"])
        self.assertEqual(ids("Tag One"), ["s1"])
        self.assertEqual(ids("Alias P"), ["s1"])
        self.assertEqual(ids("Alias S"), ["s1"])
        self.assertEqual(ids("Alias T"), ["s1"])
        # Terms are ANDed: neither row holds both words.
        self.assertEqual(ids("Alpha loud"), [])

    def test_the_count_follows_the_free_text_search(self):
        # The page and its count are one answer: a term matching one of the
        # two rows must not leave the pager counting two.
        self.upsert(
            scene("s1", title="Alpha One"),
            scene("s2", title="Beta Two"),
        )

        result = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "q": "Alpha"}
        )

        self.assertEqual([row["id"] for row in result["scenes"]], ["s1"])
        self.assertEqual(result["count"], 1)
        self.assertEqual(result["excluded_by_state"], 0)

    def test_catalog_read_orders_by_duration_studio_and_code(self):
        self.upsert(
            scene(
                "s1",
                duration=600,
                code="ZZZ-001",
                studio={"id": "st2", "name": "Beta"},
            ),
            scene(
                "s2",
                duration=1800,
                code="AAA-001",
                studio={"id": "st1", "name": "Alpha"},
            ),
            scene(
                "s3",
                duration=3600,
                code="MMM-001",
                studio={"id": "st3", "name": "Gamma"},
            ),
        )

        def ids(sort, direction):
            return [
                row["id"]
                for row in self.run_op(
                    "catalog.scenes",
                    {
                        "endpoint": ENDPOINT,
                        "sort": sort,
                        "direction": direction,
                    },
                )["scenes"]
            ]

        self.assertEqual(ids("duration", "asc"), ["s1", "s2", "s3"])
        self.assertEqual(ids("duration", "desc"), ["s3", "s2", "s1"])
        self.assertEqual(ids("studio", "asc"), ["s2", "s1", "s3"])
        self.assertEqual(ids("code", "asc"), ["s2", "s3", "s1"])

    def test_ranking_read_orders_by_its_own_or_a_stored_key(self):
        from backend.store import trend

        self.upsert(
            scene("s1", duration=600),
            scene("s2", duration=1800),
            # Out of rank order, so the date assertions below cannot pass by
            # reversing the ranks.
            scene("s3", duration=3600, release_date="2025-01-01"),
        )
        conn = self.connect()
        try:
            trend.replace(
                conn, ENDPOINT, [("s1", 1), ("s2", 2), ("s3", 3)]
            )
            ranked = [row[0] for row in trend.page(conn, ENDPOINT, 10, 0)]
            hottest = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0, sort="hot", direction="desc"
                )
            ]
            coldest = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0, sort="hot", direction="asc"
                )
            ]
            by_duration = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0,
                    sort="duration", direction="asc",
                )
            ]
            by_search = [
                row[0]
                for row in trend.page(conn, ENDPOINT, 10, 0, q="Scene s2")
            ]
            by_title = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0,
                    sort="title", direction="asc",
                )
            ]
            by_date_desc = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0,
                    sort="date", direction="desc",
                )
            ]
            by_date_asc = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0,
                    sort="date", direction="asc",
                )
            ]
            shuffled = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0,
                    sort="random", direction="desc", seed=9,
                )
            ]
            shuffled_again = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0,
                    sort="random", direction="desc", seed=9,
                )
            ]
        finally:
            conn.close()

        self.assertEqual(ranked, ["s1", "s2", "s3"])
        self.assertEqual(hottest, ["s1", "s2", "s3"])
        self.assertEqual(coldest, ["s3", "s2", "s1"])
        self.assertEqual(by_duration, ["s1", "s2", "s3"])
        self.assertEqual(by_search, ["s2"])
        self.assertEqual(by_title, ["s1", "s2", "s3"])
        # The date key orders the release date, not the hot rank.
        self.assertEqual(by_date_desc, ["s2", "s1", "s3"])
        self.assertEqual(by_date_asc, ["s3", "s1", "s2"])
        self.assertEqual(shuffled, shuffled_again)

    def test_a_ranking_row_without_a_scene_is_not_served(self):
        from backend.store import trend

        self.upsert(scene("s1"))
        conn = self.connect()
        try:
            trend.replace(conn, ENDPOINT, [("s1", 1), ("ghost", 2)])
            self.assertEqual(trend.count(conn, ENDPOINT), 1)
            normal = {
                "scene_state": {
                    "value": ["normal"],
                    "modifier": "INCLUDES",
                }
            }
            for criteria in (None, normal):
                self.assertEqual(
                    trend.filtered_count(conn, ENDPOINT, criteria=criteria),
                    1,
                )
                self.assertEqual(
                    [
                        row[0]
                        for row in trend.page(
                            conn, ENDPOINT, 10, 0, criteria=criteria
                        )
                    ],
                    ["s1"],
                )
            card = catalog.cards_for(conn, [(ENDPOINT, "s1")])[
                (ENDPOINT, "s1")
            ]
            self.assertEqual(card["trend_total"], 1)
        finally:
            conn.close()

    def test_the_date_sort_keeps_empty_dates_last(self):
        from backend.store import trend

        self.upsert(
            scene("s1", release_date=""),
            scene("s2", release_date="2026-02-01"),
        )
        conn = self.connect()
        try:
            trend.replace(conn, ENDPOINT, [("s1", 1), ("s2", 2)])
            asc = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0,
                    sort="date", direction="asc",
                )
            ]
            desc = [
                row[0]
                for row in trend.page(
                    conn, ENDPOINT, 10, 0,
                    sort="date", direction="desc",
                )
            ]
        finally:
            conn.close()
        self.assertEqual(asc, ["s2", "s1"])
        self.assertEqual(desc, ["s2", "s1"])

    def test_a_card_carries_its_ranking_place(self):
        from backend.store import catalog, trend

        self.upsert(scene("s1"), scene("s2"), scene("s3"))
        conn = self.connect()
        try:
            trend.replace(conn, ENDPOINT, [("s1", 2), ("s2", 1)])
            rows = catalog.scenes(
                conn, {"endpoint": ENDPOINT, "limit": 10}
            )["scenes"]
            by_id = {row["id"]: row for row in rows}
            self.assertEqual(by_id["s2"]["trend_rank"], 1)
            self.assertEqual(by_id["s2"]["trend_total"], 2)
            self.assertEqual(by_id["s1"]["trend_rank"], 2)
            self.assertEqual(by_id["s1"]["trend_total"], 2)
            # A scene outside the ranking carries neither field.
            self.assertNotIn("trend_rank", by_id["s3"])
            self.assertNotIn("trend_total", by_id["s3"])
            # The card projection the tab and search use carries it too.
            cards = catalog.cards_for(
                conn, [(ENDPOINT, "s1"), (ENDPOINT, "s3")]
            )
            self.assertEqual(cards[(ENDPOINT, "s1")]["trend_rank"], 2)
            self.assertNotIn(
                "trend_rank", cards[(ENDPOINT, "s3")]
            )
        finally:
            conn.close()

    def test_catalog_read_orders_by_title_relation_counts_and_seed(self):
        self.upsert(
            scene(
                "s1",
                title="Beta",
                tags=[{"id": "t1", "name": "A"}],
                performers=[],
            ),
            scene(
                "s2",
                title="Alpha",
                tags=[{"id": "t1", "name": "A"}, {"id": "t2", "name": "B"}],
                performers=[{"id": "p1", "name": "P"}],
            ),
            scene(
                "s3",
                title="Gamma",
                tags=[],
                performers=[
                    {"id": "p1", "name": "P"},
                    {"id": "p2", "name": "Q"},
                    {"id": "p3", "name": "R"},
                ],
            ),
        )

        def ids(sort, direction, seed=None):
            payload = {
                "endpoint": ENDPOINT,
                "sort": sort,
                "direction": direction,
            }
            if seed is not None:
                payload["seed"] = seed
            return [
                row["id"]
                for row in self.run_op("catalog.scenes", payload)["scenes"]
            ]

        self.assertEqual(ids("title", "asc"), ["s2", "s1", "s3"])
        self.assertEqual(ids("tag_count", "desc"), ["s2", "s1", "s3"])
        self.assertEqual(ids("tag_count", "asc"), ["s3", "s1", "s2"])
        self.assertEqual(ids("performer_count", "desc"), ["s3", "s2", "s1"])
        self.assertEqual(ids("performer_count", "asc"), ["s1", "s2", "s3"])
        # The shuffle is deterministic for a seed, so page turns agree.
        self.assertEqual(
            ids("random", "desc", seed=7), ids("random", "desc", seed=7)
        )
        self.assertEqual(sorted(ids("random", "desc", seed=7)), ["s1", "s2", "s3"])
        # A new seed is a new shuffle.
        self.assertNotEqual(
            ids("random", "desc", seed=7), ids("random", "desc", seed=9)
        )

    def test_catalog_read_ranked_sorts_tie_break_and_page(self):
        self.upsert(
            scene(
                "s1",
                release_date="2026-01-01",
                tags=[{"id": "t1", "name": "A"}],
                performers=[],
            ),
            scene(
                "s2",
                release_date="2026-01-03",
                tags=[{"id": "t1", "name": "A"}],
                performers=[],
            ),
            scene("s3", release_date="2026-01-02", tags=[], performers=[]),
            scene(
                "s4",
                release_date="2026-01-04",
                tags=[{"id": "t1", "name": "A"}, {"id": "t2", "name": "B"}],
                performers=[],
            ),
            scene("s5", release_date=None, tags=[], performers=[]),
            scene("s6", release_date="", tags=[], performers=[]),
        )
        conn = self.connect()
        try:
            conn.execute(
                "UPDATE scenes SET release_date = NULL"
                " WHERE endpoint = ? AND box_scene_id = ?",
                (ENDPOINT, "s5"),
            )
            conn.commit()
        finally:
            conn.close()

        def ids(sort, direction, limit=None, offset=None):
            payload = {
                "endpoint": ENDPOINT,
                "sort": sort,
                "direction": direction,
            }
            if limit is not None:
                payload["limit"] = limit
            if offset is not None:
                payload["offset"] = offset
            return [
                row["id"]
                for row in self.run_op("catalog.scenes", payload)["scenes"]
            ]

        self.assertEqual(
            ids("tag_count", "desc"),
            ["s4", "s2", "s1", "s3", "s6", "s5"],
        )
        self.assertEqual(
            ids("tag_count", "asc"),
            ["s3", "s6", "s5", "s2", "s1", "s4"],
        )
        self.assertEqual(
            ids("tag_count", "desc", limit=2, offset=1), ["s2", "s1"]
        )
        self.assertEqual(
            ids("tag_count", "desc", limit=2, offset=2), ["s1", "s3"]
        )
        self.assertEqual(ids("tag_count", "desc", limit=2, offset=10), [])

    def test_catalog_read_sparse_ranked_sort_falls_back_cleanly(self):
        rows = [
            scene(
                "s%02d" % index,
                tags=[{"id": "t1", "name": "A"}] if index == 1 else [],
                performers=[],
            )
            for index in range(1, 12)
        ]
        self.upsert(*rows)

        def ids(sort):
            result = self.run_op(
                "catalog.scenes",
                {
                    "endpoint": ENDPOINT,
                    "tag": "t1",
                    "sort": sort,
                    "direction": "desc",
                },
            )
            self.assertEqual(result["count"], 1)
            return [row["id"] for row in result["scenes"]]

        self.assertEqual(ids("tag_count"), ["s01"])
        self.assertEqual(ids("marked"), ["s01"])

    def test_catalog_read_can_be_limited_to_the_newest_window(self):
        self.upsert(
            scene("s1", release_date="2026-01-01"),
            scene("s2", release_date="2026-01-02"),
            scene("s3", release_date="2026-01-03"),
        )
        result = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "newest_rows": 2,
            },
        )
        self.assertEqual([row["id"] for row in result["scenes"]], ["s3", "s2"])
        self.assertEqual(result["count"], 2)
        # Zero rows is an empty window, not "no limit".
        empty = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "newest_rows": 0,
            },
        )
        self.assertEqual(empty["scenes"], [])
        self.assertEqual(empty["count"], 0)

    def test_a_random_sort_stays_inside_the_newest_window(self):
        self.upsert(
            scene("s1", release_date="2026-01-01"),
            scene("s2", release_date="2026-01-02"),
            scene("s3", release_date="2026-01-03"),
        )
        for seed in (1, 2, 3, 4, 5):
            result = self.run_op(
                "catalog.scenes",
                {
                    "endpoint": ENDPOINT,
                    "newest_rows": 2,
                    "sort": "random",
                    "seed": seed,
                },
            )
            # Only the rows the stored pages cover take part; the oldest row
            # never surfaces, and the window still caps the count.
            self.assertEqual(
                sorted(row["id"] for row in result["scenes"]), ["s2", "s3"]
            )
            self.assertEqual(result["count"], 2)

    def test_a_random_read_of_a_large_catalog_returns_every_row(self):
        rows = [scene("s%03d" % index) for index in range(405)]
        self.upsert(*rows)
        result = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "sort": "random",
                "direction": "desc",
                "seed": 11,
                "limit": 0,
            },
        )
        self.assertEqual(result["count"], 405)
        self.assertEqual(
            sorted(row["id"] for row in result["scenes"]),
            sorted(row["id"] for row in rows),
        )

    def test_ranking_performers_can_be_searched_by_name(self):
        from backend.store import trend

        self.upsert(
            scene("s1", performers=[{"id": "p1", "name": "Alpha"}]),
            scene("s2", performers=[{"id": "p2", "name": "Beta"}]),
        )
        conn = self.connect()
        try:
            trend.replace(conn, ENDPOINT, [("s1", 1), ("s2", 2)])
            conn.execute(
                "UPDATE box_performers SET aliases_json='[\"Alias A\"]'"
                " WHERE box_performer_id='p1'"
            )
            conn.commit()
            found = trend.performers(conn, ENDPOINT, 10, q="Alpha")
            by_alias = trend.performers(conn, ENDPOINT, 10, q="Alias")
            everything = trend.performers(conn, ENDPOINT, 10)
        finally:
            conn.close()

        self.assertEqual([p["id"] for p in found], ["p1"])
        self.assertEqual([p["id"] for p in by_alias], ["p1"])
        self.assertEqual([p["id"] for p in everything], ["p1", "p2"])

    def test_ranking_performers_are_ordered_by_coverage(self):
        # A performer carried by three of the hottest scenes outranks one who
        # appears once at the top; the old first-seen order had it the other
        # way around.
        from backend.store import trend

        self.upsert(
            scene("s1", performers=[{"id": "p1", "name": "One"}]),
            scene("s2", performers=[{"id": "p2", "name": "Two"}]),
            scene("s3", performers=[{"id": "p2", "name": "Two"}]),
            scene("s4", performers=[{"id": "p2", "name": "Two"}]),
        )
        conn = self.connect()
        try:
            trend.replace(
                conn,
                ENDPOINT,
                [("s1", 1), ("s2", 2), ("s3", 3), ("s4", 4)],
            )
            ranked = trend.performers(conn, ENDPOINT, 10)
        finally:
            conn.close()

        self.assertEqual([p["id"] for p in ranked], ["p2", "p1"])
        self.assertEqual(ranked[0]["scene_count"], 3)
        self.assertEqual(ranked[0]["best_rank"], 2)
        self.assertEqual(ranked[1]["scene_count"], 1)

    def test_ranking_performers_use_the_scene_filters(self):
        # The performers ride on the same rows the ranking read filters, so a
        # pre-order cannot smuggle its performers into a "released only" list.
        from backend.store import trend

        self.upsert(
            scene(
                "s1",
                release_date="2026-01-01",
                performers=[{"id": "p1", "name": "One"}],
            ),
            scene(
                "s2",
                release_date="2099-01-01",
                performers=[{"id": "p2", "name": "Two"}],
            ),
        )
        conn = self.connect()
        try:
            trend.replace(conn, ENDPOINT, [("s1", 1), ("s2", 2)])
            released = trend.performers(
                conn,
                ENDPOINT,
                10,
                criteria={
                    "released": {
                        "value": ["released"],
                        "modifier": "INCLUDES",
                    }
                },
            )
        finally:
            conn.close()

        self.assertEqual([p["id"] for p in released], ["p1"])

    def test_the_scene_carries_the_cached_studio_logo(self):
        self.upsert(
            scene(
                "s1",
                studio={
                    "id": "studio-1",
                    "name": "Studio One",
                    "image": "https://box.test/studio.png",
                },
            )
        )
        conn = self.connect()
        try:
            conn.execute(
                "INSERT INTO image_files(source_url, rel_path, status)"
                " VALUES(?, ?, 'ok')",
                ("https://box.test/studio.png", "cache/studio.png"),
            )
            conn.commit()
        finally:
            conn.close()
        touch(self.dir, "cache/studio.png")
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertEqual(card["studio"]["image_local"], "cache/studio.png")

    def test_a_ledger_row_whose_file_is_gone_is_hidden_on_read(self):
        # A cleared cache directory leaves rows that promise a file. The read
        # that would have handed the path over hides it instead, so the card
        # falls back to the source URL and the prefetch asks again.
        self.dead_studio_image()
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertEqual(card["studio"]["image_local"], "")
        conn = self.connect()
        try:
            # A read must not write: the dead row waits for reconcile.
            left = conn.execute(
                "SELECT COUNT(*) FROM image_files WHERE rel_path=?",
                ("cache/studio.png",),
            ).fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(left, 1)

    def test_a_read_does_not_take_the_write_lock(self):
        # A dead ledger row used to make the read DELETE and commit. Hold the
        # write lock and expect the card to answer anyway.
        self.dead_studio_image()
        conn = self.connect()
        try:
            result = []

            def read():
                result.append(
                    self.run_op("catalog.scenes", {"endpoint": ENDPOINT})
                )

            conn.execute("BEGIN IMMEDIATE")
            thread = threading.Thread(target=read)
            thread.start()
            thread.join(5)
            blocked = thread.is_alive()
        finally:
            conn.rollback()
            conn.close()
        thread.join(5)
        self.assertFalse(blocked, "the read waited on the database write lock")
        self.assertEqual(result[0]["count"], 1)

    def test_the_missing_sweep_includes_studio_logos(self):
        from backend.store.cache import images as image_store

        self.upsert(
            scene(
                "s1",
                studio={
                    "id": "studio-1",
                    "name": "Studio One",
                    "image": "https://box.test/studio.png",
                },
            )
        )
        conn = self.connect()
        try:
            urls = image_store._missing_urls(conn, 100, 10**13)
        finally:
            conn.close()
        self.assertIn("https://box.test/studio.png", urls)

    def test_a_second_upsert_reports_the_row_as_known(self):
        self.upsert(scene("s1"))
        result = self.upsert(scene("s1", title="Renamed"))
        self.assertEqual(result["known"], 1)
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertEqual(card["title"], "Renamed")

    def test_relations_are_replaced_not_merged(self):
        self.upsert(scene("s1"))
        self.upsert(
            scene(
                "s1",
                performers=[{"id": "p2", "name": "Other", "image": ""}],
                tags=[],
            )
        )
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertEqual([p["id"] for p in card["performers"]], ["p2"])
        self.assertEqual(card["tags"], [])

    def test_a_row_without_a_source_is_marked_nosource(self):
        self.upsert(scene("s1", urls=[]))
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertEqual(card["shots_status"], "nosource")

    def test_a_data18_link_is_a_usable_shots_source(self):
        self.upsert(
            scene(
                "s1",
                urls=[{"url": "https://www.data18.com/scenes/3137737"}],
            )
        )
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertEqual(card["shots_status"], "")

    def test_a_manual_link_scrapes_shots_without_a_stored_source_link(self):
        from unittest import mock

        from backend.store import shots as shots_store

        self.upsert(scene("s1"))
        seen = []

        def find(_plugin_dir, links):
            seen.append([item["url"] for item in links])
            return (
                ["https://pics.dmm.co.jp/a.jpg"],
                "https://dmm.co.jp/a.mp4",
                "auto",
                "r18",
                True,
            )

        box = mock.Mock()
        box.config.return_value = {}
        with mock.patch.object(
            shots_store.scrapers, "find", side_effect=find
        ):
            result = self.run_op(
                "shots.fetch",
                {
                    "endpoint": ENDPOINT,
                    "scene_id": "s1",
                    "link": "https://www.data18.com/scenes/3137737",
                },
                stash=box,
            )
        self.assertEqual(seen[0], ["https://www.data18.com/scenes/3137737"])
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["urls"], ["https://pics.dmm.co.jp/a.jpg"])
        self.assertEqual(result["trailer"], "https://dmm.co.jp/a.mp4")

    def test_shots_source_sees_urls_past_the_display_cap(self):
        from backend.store import shots as shots_store
        from backend.store.catalog.constants import MAX_URLS

        urls = [
            {"url": "https://example.com/%d" % index}
            for index in range(MAX_URLS)
        ]
        urls.append({"url": "https://www.data18.com/scenes/3137737"})
        self.upsert(scene("s1", urls=urls))
        card = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT}
        )["scenes"][0]
        self.assertEqual(card["shots_status"], "")
        detail = self.run_op(
            "catalog.scene", {"endpoint": ENDPOINT, "scene_id": "s1"}
        )["scene"]
        self.assertEqual(len(detail["urls"]), MAX_URLS)
        conn = self.connect()
        try:
            stored = conn.execute(
                "SELECT urls_json FROM scenes WHERE box_scene_id='s1'"
            ).fetchone()[0]
        finally:
            conn.close()
        self.assertIn("https://www.data18.com/scenes/3137737", stored)
        box = mock.Mock()
        box.config.return_value = {"mediaScope": "trailers"}
        seen = []

        def find(_plugin_dir, links):
            seen.append([item["url"] for item in links])
            return ([], "", "always", "data18", True)

        with mock.patch.object(
            shots_store.scrapers, "find", side_effect=find
        ):
            self.run_op(
                "shots.fetch",
                {"endpoint": ENDPOINT, "scene_id": "s1"},
                stash=box,
            )
        self.assertIn(
            "https://www.data18.com/scenes/3137737", seen[0]
        )

    def test_the_media_switch_answers_both_ops_without_a_source(self):
        from unittest import mock

        from backend.store import shots as shots_store
        from backend.store.cache import trailers as trailers_store

        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://r18.dev/videos/vod/movies/detail/-"
                            "/id=ipx00123/"
                        )
                    }
                ],
            )
        )
        box = mock.Mock()
        box.config.return_value = {"mediaScope": "off"}
        with mock.patch.object(
            shots_store.scrapers, "find"
        ) as find, mock.patch.object(
            trailers_store.scrapers, "trailer_only"
        ) as trailer_only:
            shots = self.run_op(
                "shots.fetch",
                {"endpoint": ENDPOINT, "scene_id": "s1"},
                stash=box,
            )
            trailer = self.run_op(
                "trailer.ensure",
                {"endpoint": ENDPOINT, "scene_id": "s1"},
                stash=box,
            )
        self.assertEqual(shots["status"], "off")
        self.assertEqual(shots["urls"], [])
        self.assertEqual(trailer["status"], "off")
        find.assert_not_called()
        trailer_only.assert_not_called()

    def test_the_scope_can_keep_only_the_trailer(self):
        from unittest import mock

        from backend.store import shots as shots_store

        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://r18.dev/videos/vod/movies/detail/-"
                            "/id=ipx00123/"
                        )
                    }
                ],
            )
        )
        shots = [
            "https://pics.dmm.co.jp/digital/video/ipx00123/ipx00123jp-1.jpg"
        ]
        sample = (
            "https://cc3001.dmm.co.jp/litevideo/freepv/i/ipx/ipx00123/"
            "ipx00123_dmb_w.mp4"
        )
        box = mock.Mock()
        box.config.return_value = {"mediaScope": "trailers"}
        with mock.patch.object(
            shots_store.scrapers,
            "find",
            return_value=(shots, sample, "auto", "r18", True),
        ):
            result = self.run_op(
                "shots.fetch",
                {"endpoint": ENDPOINT, "scene_id": "s1", "force": True},
                stash=box,
            )
        self.assertEqual(result["urls"], [])
        self.assertEqual(result["trailer"], sample)
        self.assertEqual(result["status"], "none")

    def test_the_scope_can_keep_only_the_shots(self):
        from unittest import mock

        from backend.store import shots as shots_store

        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://r18.dev/videos/vod/movies/detail/-"
                            "/id=ipx00123/"
                        )
                    }
                ],
            )
        )
        shots = [
            "https://pics.dmm.co.jp/digital/video/ipx00123/ipx00123jp-1.jpg"
        ]
        sample = (
            "https://cc3001.dmm.co.jp/litevideo/freepv/i/ipx/ipx00123/"
            "ipx00123_dmb_w.mp4"
        )
        box = mock.Mock()
        box.config.return_value = {"mediaScope": "shots"}
        with mock.patch.object(
            shots_store.scrapers,
            "find",
            return_value=(shots, sample, "auto", "r18", True),
        ):
            result = self.run_op(
                "shots.fetch",
                {"endpoint": ENDPOINT, "scene_id": "s1", "force": True},
                stash=box,
            )
            trailer = self.run_op(
                "trailer.ensure",
                {"endpoint": ENDPOINT, "scene_id": "s1"},
                stash=box,
            )
        self.assertEqual(result["urls"], shots)
        self.assertEqual(result["trailer"], "")
        self.assertEqual(trailer["status"], "off")

    def test_the_shot_route_direct_uses_the_source(self):
        from unittest import mock

        from backend.services import images as image_service
        from backend.store import shots as shots_store

        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://r18.dev/videos/vod/movies/detail/-"
                            "/id=ipx00123/"
                        )
                    }
                ],
            )
        )
        shots = ["https://pics.dmm.co.jp/a.jpg"]
        box = mock.Mock()
        box.config.return_value = {"shotsRoute": "direct"}
        with mock.patch.object(
            shots_store.scrapers,
            "find",
            return_value=(shots, "", "auto", "r18", True),
        ), mock.patch.object(
            image_service,
            "image_fetch",
            side_effect=AssertionError("must not cache"),
        ):
            result = self.run_op(
                "shots.fetch",
                {"endpoint": ENDPOINT, "scene_id": "s1", "force": True},
                stash=box,
            )
        self.assertEqual(result["urls"], shots)
        self.assertEqual(result["route"], "direct")

    def test_the_direct_route_withholds_a_cache_only_gallery(self):
        from unittest import mock

        from backend.store import shots as shots_store

        self.upsert(
            scene(
                "s1",
                urls=[{"url": "https://data18.com/scenes/1398922-x"}],
            )
        )
        box = mock.Mock()
        box.config.return_value = {"shotsRoute": "direct"}
        with mock.patch.object(
            shots_store, "_write", side_effect=AssertionError("must not store")
        ):
            result = self.run_op(
                "shots.fetch",
                {"endpoint": ENDPOINT, "scene_id": "s1", "force": True},
                stash=box,
            )
        # The rule matched; its gallery can only be served from the cache,
        # and the reader chose direct-only: it is withheld, not "no source".
        self.assertEqual(result["urls"], [])
        self.assertEqual(result["status"], "none")
        self.assertEqual(result["reason"], "withheld")
        self.assertEqual(result["rule"], "data18")

    def test_the_direct_route_withholds_a_stored_cache_only_gallery(self):
        from unittest import mock

        self.upsert(
            scene(
                "s1",
                urls=[{"url": "https://data18.com/scenes/1398922-x"}],
            )
        )
        conn = self.connect()
        try:
            with conn:
                conn.execute(
                    "UPDATE scenes SET shots_json=?, shots_at=?,"
                    " shots_status='ok', shots_cache='always'"
                    " WHERE endpoint=? AND box_scene_id=?",
                    (
                        '["https://imb.dt18.com/a/t01.jpg"]',
                        db.now_ms(),
                        ENDPOINT,
                        "s1",
                    ),
                )
        finally:
            conn.close()
        box = mock.Mock()
        box.config.return_value = {"shotsRoute": "direct"}
        result = self.run_op(
            "shots.fetch", {"endpoint": ENDPOINT, "scene_id": "s1"}, stash=box
        )
        # The row keeps its URLs for when the route changes back.
        self.assertEqual(result["urls"], [])

    def test_the_shot_route_cache_localizes(self):
        from unittest import mock

        from backend.services import images as image_service
        from backend.store import shots as shots_store

        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://r18.dev/videos/vod/movies/detail/-"
                            "/id=ipx00123/"
                        )
                    }
                ],
            )
        )
        shots = ["https://pics.dmm.co.jp/a.jpg"]
        box = mock.Mock()
        box.config.return_value = {"shotsRoute": "cache"}
        with mock.patch.object(
            shots_store.scrapers,
            "find",
            return_value=(shots, "", "auto", "r18", True),
        ), mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ):
            result = self.run_op(
                "shots.fetch",
                {"endpoint": ENDPOINT, "scene_id": "s1", "force": True},
                stash=box,
            )
        self.assertTrue(result["urls"][0].startswith("/plugin/"))
        self.assertEqual(result["route"], "cache")

    def test_prefer_cache_falls_back_to_direct_when_the_download_fails(self):
        from unittest import mock

        from backend.services import images as image_service
        from backend.store import shots as shots_store

        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://r18.dev/videos/vod/movies/detail/-"
                            "/id=ipx00123/"
                        )
                    }
                ],
            )
        )
        shots = ["https://pics.dmm.co.jp/a.jpg"]
        box = mock.Mock()
        box.config.return_value = {"shotsRoute": "prefer-cache"}
        with mock.patch.object(
            shots_store.scrapers,
            "find",
            return_value=(shots, "", "auto", "r18", True),
        ), mock.patch.object(
            image_service,
            "image_fetch",
            side_effect=OSError("no route"),
        ):
            result = self.run_op(
                "shots.fetch",
                {"endpoint": ENDPOINT, "scene_id": "s1", "force": True},
                stash=box,
            )
        self.assertEqual(result["urls"], shots)
        self.assertEqual(result["route"], "auto")

    def test_the_shot_cache_op_localizes_the_stored_gallery(self):
        from unittest import mock

        from backend.services import images as image_service

        self.upsert(scene("s1"))
        conn = self.connect()
        try:
            conn.execute(
                "UPDATE scenes SET shots_json=?"
                " WHERE endpoint=? AND box_scene_id=?",
                ('["https://pics.dmm.co.jp/a.jpg"]', ENDPOINT, "s1"),
            )
            conn.commit()
        finally:
            conn.close()
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ):
            result = self.run_op(
                "shots.cache",
                {"endpoint": ENDPOINT, "scene_id": "s1", "cache_mb": 64},
            )
        self.assertIn(
            "https://pics.dmm.co.jp/a.jpg", result["files"]
        )
        self.assertTrue(
            result["files"]["https://pics.dmm.co.jp/a.jpg"].startswith(
                "cache/shots/"
            )
        )

    def test_the_shots_fetch_falls_back_to_data18(self):
        from unittest import mock

        self.upsert(
            scene(
                "s1",
                urls=[{"url": "https://www.data18.com/scenes/3137737"}],
            )
        )
        urls = [
            "https://cvs.dt18.com/img/3/6/137737/01.jpg",
            "https://cvs.dt18.com/img/3/6/137737/02.jpg",
        ]
        from backend.services import images as image_service
        from backend.store import shots as shots_store

        with mock.patch.object(
            shots_store.scrapers,
            "find",
            return_value=(urls, "", "always", "data18", True),
        ) as find, mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ):
            first = self.run_op(
                "shots.fetch",
                {
                    "endpoint": ENDPOINT,
                    "scene_id": "s1",
                },
            )
            second = self.run_op(
                "shots.fetch",
                {
                    "endpoint": ENDPOINT,
                    "scene_id": "s1",
                },
            )
        self.assertEqual(find.call_count, 1)
        self.assertEqual(first["status"], "ok")
        self.assertEqual(len(first["urls"]), 2)
        self.assertTrue(
            all(url.startswith("/plugin/") for url in first["urls"])
        )
        self.assertFalse(first["cached"])
        self.assertTrue(second["cached"])
        self.assertEqual(second["urls"], first["urls"])
        # The page needs the policy to know whether to probe at all.
        self.assertEqual(first["cache"], "always")
        self.assertEqual(second["cache"], "always")
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertEqual(card["shots_status"], "ok")

    def test_the_shots_fetch_carries_the_dmm_preview(self):
        from unittest import mock


        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://r18.dev/videos/vod/movies/detail/-"
                            "/id=ipx00123/"
                        )
                    }
                ],
            )
        )
        shots = [
            "https://pics.dmm.co.jp/digital/video/ipx00123/ipx00123jp-1.jpg"
        ]
        sample = (
            "https://cc3001.dmm.co.jp/litevideo/freepv/i/ipx/ipx00123/"
            "ipx00123_dmb_w.mp4"
        )
        from backend.store import shots as shots_store

        with mock.patch.object(
            shots_store.scrapers,
            "find",
            return_value=(shots, sample, "auto", "r18", True),
        ) as media:
            first = self.run_op(
                "shots.fetch", {"endpoint": ENDPOINT, "scene_id": "s1"}
            )
            second = self.run_op(
                "shots.fetch", {"endpoint": ENDPOINT, "scene_id": "s1"}
            )

        self.assertEqual(first["status"], "ok")
        self.assertEqual(first["trailer"], sample)
        self.assertEqual(second["trailer"], sample)
        self.assertTrue(second["cached"])
        self.assertEqual(first["cache"], "auto")
        # The URL is stored on the row, so the cached read does not ask again.
        self.assertEqual(media.call_count, 1)

    def test_a_dmm_only_scene_gets_a_trailer_and_no_shots(self):
        from unittest import mock


        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://www.dmm.co.jp/digital/videoa/-/detail/"
                            "=/cid=ipx00123/"
                        )
                    }
                ],
            )
        )
        sample = (
            "https://cc3001.dmm.co.jp/litevideo/freepv/i/ipx/ipx00123/"
            "ipx00123_dmb_w.mp4"
        )
        from backend.store import shots as shots_store

        with mock.patch.object(
            shots_store.scrapers,
            "find",
            return_value=([], sample, "", "dmm", False),
        ) as media:
            first = self.run_op(
                "shots.fetch", {"endpoint": ENDPOINT, "scene_id": "s1"}
            )
            second = self.run_op(
                "shots.fetch", {"endpoint": ENDPOINT, "scene_id": "s1"}
            )

        self.assertEqual(first["status"], "nosource")
        self.assertEqual(first["urls"], [])
        self.assertEqual(first["trailer"], sample)
        self.assertEqual(second["trailer"], sample)
        self.assertEqual(media.call_count, 1)

    def test_the_trailer_op_answers_ready_before_the_task_runs(self):
        from unittest import mock

        from backend.store.cache import trailers

        self.upsert(
            scene(
                "s1",
                urls=[{"url": "https://www.data18.com/scenes/3137737"}],
            )
        )
        trailer_url = "https://cvs.dt18.com/scenes/3/6/2546/137737.mp4"
        with mock.patch.object(
            trailers, "_download", return_value=b"fake-mp4"
        ) as download:
            first = self.run_op(
                "trailer.ensure",
                {
                    "endpoint": ENDPOINT,
                    "scene_id": "s1",
                    "url": trailer_url,
                },
            )
            second = self.run_op(
                "trailer.ensure",
                {
                    "endpoint": ENDPOINT,
                    "scene_id": "s1",
                    "url": trailer_url,
                },
            )

        # The lookup must not download: the carousel queues the `Trailer`
        # task and polls until the row turns `ok`.
        download.assert_not_called()
        self.assertEqual(first["status"], "ready")
        self.assertEqual(first["source"], trailer_url)
        self.assertEqual(second["status"], "ready")
        self.assertEqual(first["url"], "")

    def test_the_trailer_task_fills_the_cache_and_the_lookup_answers(self):
        from unittest import mock

        from backend.store.cache import trailers

        self.upsert(
            scene(
                "s1",
                urls=[{"url": "https://www.data18.com/scenes/3137737"}],
            )
        )
        trailer_url = "https://cvs.dt18.com/scenes/3/6/2546/137737.mp4"
        conn = self.connect()

        def fake(_url, part, _headers=None, _max=0, _progress=None):
            os.makedirs(os.path.dirname(part), exist_ok=True)
            with open(part, "wb") as handle:
                handle.write(b"fake-mp4")
            return 8, 8

        try:
            with mock.patch.object(
                trailers, "_download", side_effect=fake
            ):
                done = trailers.download(
                    conn,
                    {
                        "endpoint": ENDPOINT,
                        "scene_id": "s1",
                        "url": trailer_url,
                    },
                    self.dir,
                )
        finally:
            conn.close()

        self.assertEqual(done["status"], "ok")
        self.assertTrue(
            done["url"].startswith(
                "/plugin/stashDiscoverLite/assets/cache/trailers/"
            )
        )
        result = self.run_op(
            "trailer.ensure",
            {"endpoint": ENDPOINT, "scene_id": "s1", "url": trailer_url},
        )
        self.assertEqual(result["status"], "ok")
        self.assertTrue(result.get("cached"))
        self.assertEqual(result["url"], done["url"])
        rel_path = done["url"].split("/assets/", 1)[1]
        self.assertTrue(
            os.path.exists(os.path.join(self.dir, "assets", rel_path))
        )

    def test_the_trailer_op_needs_a_link(self):
        self.upsert(scene("s1", urls=[]))
        result = self.run_op(
            "trailer.ensure", {"endpoint": ENDPOINT, "scene_id": "s1"}
        )
        self.assertEqual(result["status"], "nosource")

    def test_the_trailer_download_uses_the_rules_policy(self):
        from unittest import mock

        from backend.store.cache import trailers

        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://r18.dev/videos/vod/movies/detail/-"
                            "/id=ipx00123/"
                        )
                    }
                ],
            )
        )
        sample = (
            "https://cc3001.dmm.co.jp/litevideo/freepv/i/ipx/ipx00123/"
            "ipx00123_dmb_w.mp4"
        )
        conn = self.connect()

        def fake(_url, part, _headers=None, _max=0, _progress=None):
            os.makedirs(os.path.dirname(part), exist_ok=True)
            with open(part, "wb") as handle:
                handle.write(b"fake-mp4")
            return 8, 8

        try:
            with mock.patch.object(
                trailers, "_download", side_effect=fake
            ) as download:
                result = trailers.download(
                    conn,
                    {"endpoint": ENDPOINT, "scene_id": "s1", "url": sample},
                    self.dir,
                )
        finally:
            conn.close()

        self.assertEqual(result["status"], "ok")
        self.assertTrue(result["url"].startswith("/plugin/"))
        called = download.call_args[0]
        self.assertEqual(called[0], sample)
        self.assertEqual(called[2], {"Referer": "https://www.dmm.co.jp/"})
        self.assertEqual(called[3], trailers.MAX_TRAILER_BYTES)
        self.assertTrue(callable(called[4]))

    def test_the_trailer_op_finds_the_preview_when_the_caller_has_none(self):
        from unittest import mock

        from backend.store.cache import trailers

        self.upsert(
            scene(
                "s1",
                urls=[
                    {
                        "url": (
                            "https://r18.dev/videos/vod/movies/detail/-"
                            "/id=ipx00123/"
                        )
                    }
                ],
            )
        )
        sample = (
            "https://cc3001.dmm.co.jp/litevideo/freepv/i/ipx/ipx00123/"
            "ipx00123_dmb_w.mp4"
        )
        with mock.patch.object(
            trailers.scrapers, "trailer_only", return_value=sample
        ):
            result = self.run_op(
                "trailer.ensure",
                {"endpoint": ENDPOINT, "scene_id": "s1"},
            )

        self.assertEqual(result["status"], "ready")
        self.assertEqual(result["source"], sample)

    def test_the_download_passes_the_rules_headers(self):
        import urllib.request
        from unittest import mock

        from backend.store.cache import trailers

        class Response:
            headers = {"Content-Type": "video/mp4"}

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self, _size=-1):
                body, self.body = getattr(self, "body", b"x"), b""
                return body

        dmm = (
            "https://cc3001.dmm.co.jp/litevideo/freepv/i/ipx/ipx00123/"
            "ipx00123_dmb_w.mp4"
        )
        data18 = "https://cvs.dt18.com/scenes/3/6/2546/137737.mp4"
        with mock.patch.object(
            urllib.request, "urlopen", side_effect=lambda *_a, **_k: Response()
        ) as opened:
            trailers._download(
                dmm,
                os.path.join(self.dir, "dmm.part"),
                {"Referer": "https://www.dmm.co.jp/"},
            )
            trailers._download(
                data18,
                os.path.join(self.dir, "data18.part"),
                {"Referer": "https://www.data18.com/"},
            )

        requests = [call[0][0] for call in opened.call_args_list]
        self.assertEqual(
            requests[0].headers.get("Referer"), "https://www.dmm.co.jp/"
        )
        self.assertEqual(
            requests[1].headers.get("Referer"), "https://www.data18.com/"
        )

    def test_every_data18_shot_gets_a_local_file(self):
        from unittest import mock

        self.upsert(
            scene(
                "s1",
                urls=[{"url": "https://www.data18.com/scenes/3137737"}],
            )
        )
        shot_urls = [
            "https://cvs.dt18.com/img/3/6/137737/{:02d}.jpg".format(index)
            for index in range(1, 26)
        ]
        calls = []

        def fake_localize(_conn, _payload, _plugin_dir, urls):
            calls.append(urls)
            return {
                "files": {
                    url: "cache/{}.jpg".format(index)
                    for index, url in enumerate(urls)
                }
            }

        from backend.store import shots as shots_store

        with mock.patch.object(
            shots_store.scrapers,
            "find",
            return_value=(shot_urls, "", "always", "data18", True),
        ):
            with mock.patch.object(
                shots_store.shot_cache, "localize", side_effect=fake_localize
            ):
                result = self.run_op(
                    "shots.fetch",
                    {
                        "endpoint": ENDPOINT,
                        "scene_id": "s1",
                    },
                )

        # The gallery reaches the pool as one resolved list; the pool batches
        # the fetches itself.
        self.assertEqual([len(urls) for urls in calls], [25])
        self.assertEqual(len(result["urls"]), 25)
        self.assertTrue(
            all(url.startswith("/plugin/") for url in result["urls"])
        )

    def test_the_detail_read_keeps_the_full_synopsis(self):
        long_details = "x" * 1200
        self.upsert(scene("s1", details=long_details))
        card = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"][0]
        self.assertLess(len(card["details"]), 500)
        detail = self.run_op(
            "catalog.scene", {"endpoint": ENDPOINT, "scene_id": "s1"}
        )["scene"]
        self.assertEqual(len(detail["details"]), 1200)
        self.assertEqual(detail["urls"], [])

    def test_filters_by_performer_and_studio(self):
        self.upsert(scene("s1"))
        self.upsert(
            scene(
                "s2",
                studio={"id": "studio-2", "name": "Two"},
                performers=[{"id": "p2", "name": "Two", "image": ""}],
            )
        )
        by_performer = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "performer": "p1"}
        )
        self.assertEqual([row["id"] for row in by_performer["scenes"]], ["s1"])
        by_studio = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "studio": "studio-2"}
        )
        self.assertEqual([row["id"] for row in by_studio["scenes"]], ["s2"])

    def test_filters_by_tag(self):
        self.upsert(
            scene("s1", tags=[{"id": "t1", "name": "VR"}]),
            scene("s2", tags=[{"id": "t2", "name": "Solowork"}]),
        )
        by_tag = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "tag": "t1"}
        )
        self.assertEqual([row["id"] for row in by_tag["scenes"]], ["s1"])
        # The subscription scope takes tag ids beside performers and studios.
        scope = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "tag_ids": ["t2"]}
        )
        self.assertEqual([row["id"] for row in scope["scenes"]], ["s2"])

    def test_a_reupsert_rebuilds_the_tag_links(self):
        self.upsert(
            scene(
                "s1",
                tags=[
                    {"id": "t1", "name": "VR"},
                    {"id": "t2", "name": "Solowork"},
                ],
            )
        )
        # The source drops t2 the next time the scene is read.
        self.upsert(scene("s1", tags=[{"id": "t1", "name": "VR"}]))

        dropped = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "tag": "t2"}
        )
        self.assertEqual(dropped["count"], 0)
        kept = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "tag": "t1"}
        )
        self.assertEqual([row["id"] for row in kept["scenes"]], ["s1"])

    def test_scene_tags_write_their_names_for_the_picker(self):
        self.upsert(
            scene(
                "s1",
                tags=[
                    {"id": "T1", "name": "Tag One"},
                    {"id": "t2", "name": "Tag Two"},
                ],
            )
        )
        conn = self.connect()
        try:
            conn.execute(
                "UPDATE box_tags SET profile_json='{\"aliases\":[\"A\"]}',"
                " profile_at=123 WHERE box_tag_id='t2'"
            )
            conn.commit()
        finally:
            conn.close()
        self.upsert(
            scene(
                "s1",
                tags=[
                    {"id": "t1", "name": "Tag Renamed"},
                    {"id": "t2", "name": ""},
                ],
            )
        )

        conn = self.connect()
        try:
            rows = [
                tuple(row)
                for row in conn.execute(
                    "SELECT box_tag_id, name, profile_json, profile_at"
                    " FROM box_tags ORDER BY box_tag_id"
                )
            ]
        finally:
            conn.close()
        self.assertEqual(
            rows,
            [
                ("t1", "Tag Renamed", "", 0),
                ("t2", "Tag Two", '{"aliases":["A"]}', 123),
            ],
        )

    def test_a_reupsert_rebuilds_the_performer_links(self):
        self.upsert(
            scene(
                "s1",
                performers=[
                    {"id": "p1", "name": "One"},
                    {"id": "p2", "name": "Two"},
                ],
            )
        )
        self.upsert(scene("s1", performers=[{"id": "p1", "name": "One"}]))
        gone = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "performer_ids": ["p2"]}
        )
        self.assertEqual(gone["count"], 0)
        kept = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "performer_ids": ["p1"]}
        )
        self.assertEqual([row["id"] for row in kept["scenes"]], ["s1"])

    def test_an_unchanged_page_does_not_rewrite_the_links(self):
        conn = self.connect()
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        install_write_counter(
            conn,
            (
                ("scene_tags", ("INSERT", "DELETE")),
                ("scene_performers", ("INSERT", "DELETE")),
            ),
        )
        rows = [
            scene(
                "s1",
                tags=[{"id": "t1", "name": "A"}],
                performers=[{"id": "p1", "name": "P"}],
            )
        ]
        catalog.upsert(conn, {"endpoint": ENDPOINT, "scenes": rows})
        self.assertGreater(
            conn.execute("SELECT COUNT(*) FROM write_log").fetchone()[0], 0
        )
        conn.execute("DELETE FROM write_log")

        catalog.upsert(conn, {"endpoint": ENDPOINT, "scenes": rows})
        self.assertEqual(
            conn.execute("SELECT COUNT(*) FROM write_log").fetchone()[0], 0
        )

        # A changed cast writes only the difference: one tag out, one in.
        changed = [
            scene(
                "s1",
                tags=[{"id": "t2", "name": "B"}],
                performers=[{"id": "p1", "name": "P"}],
            )
        ]
        catalog.upsert(conn, {"endpoint": ENDPOINT, "scenes": changed})
        writes = sorted(
            row[0] for row in conn.execute("SELECT entry FROM write_log")
        )
        self.assertEqual(
            writes, ["scene_tags:DELETE", "scene_tags:INSERT"]
        )

    def test_an_unchanged_page_writes_nothing(self):
        conn = self.connect()
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        install_write_counter(
            conn,
            (
                ("scenes", ("INSERT", "UPDATE")),
                ("box_performers", ("INSERT", "UPDATE")),
                ("box_studios", ("INSERT", "UPDATE")),
                ("scene_tags", ("INSERT", "DELETE")),
                ("scene_performers", ("INSERT", "DELETE")),
            ),
        )
        rows = [
            scene(
                "s1",
                title="Same",
                performers=[
                    {
                        "id": "p1",
                        "name": "Performer",
                        "image": "",
                        "gender": "FEMALE",
                        "profile_seen": True,
                    }
                ],
            )
        ]
        catalog.upsert(conn, {"endpoint": ENDPOINT, "scenes": rows})
        self.assertGreater(
            conn.execute("SELECT COUNT(*) FROM write_log").fetchone()[0], 0
        )
        conn.execute("DELETE FROM write_log")

        catalog.upsert(conn, {"endpoint": ENDPOINT, "scenes": rows})
        self.assertEqual(
            [
                row[0]
                for row in conn.execute("SELECT entry FROM write_log")
            ],
            [],
        )

    def test_an_unchanged_never_profiled_performer_keeps_its_clock(self):
        from unittest import mock

        conn = self.connect()
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        # The helper's performer carries no profile, so `profile_at` stays 0
        # and the row is a backfill candidate.
        rows = [scene("s1")]
        catalog.upsert(conn, {"endpoint": ENDPOINT, "scenes": rows})
        first = conn.execute(
            "SELECT updated_at FROM box_performers"
            " WHERE box_performer_id='p1'"
        ).fetchone()[0]
        with mock.patch.object(
            catalog.write.db, "now_ms", return_value=first + 1000
        ):
            catalog.upsert(conn, {"endpoint": ENDPOINT, "scenes": rows})
        second = conn.execute(
            "SELECT updated_at FROM box_performers"
            " WHERE box_performer_id='p1'"
        ).fetchone()[0]
        self.assertEqual(second, first + 1000)

    def test_a_since_window_and_paging(self):
        self.upsert(scene("s1"), scene("s2"), scene("s3"))
        page = self.run_op(
            "catalog.scenes",
            {"endpoint": ENDPOINT, "since": "2026-01-02", "limit": 1},
        )
        self.assertEqual(page["count"], 2)
        self.assertEqual(len(page["scenes"]), 1)

    def test_released_only_drops_undated_and_future_rows(self):
        self.upsert(
            scene("s1", release_date="2020-01-01"),
            scene("s2", release_date="2999-01-01"),
            scene("s3", release_date=""),
        )
        released = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "released": {
                        "value": ["released"],
                        "modifier": "INCLUDES",
                    }
                },
                "today": "2026-11-08",
            },
        )
        self.assertEqual([row["id"] for row in released["scenes"]], ["s1"])

    def test_subscribed_only_reads_the_followed_entities(self):
        self.upsert(
            scene("s1"),
            scene(
                "s2",
                studio={"id": "st1", "name": "Followed Studio"},
                performers=[],
            ),
            scene(
                "s3",
                studio=None,
                performers=[{"id": "p9", "name": "Other", "image": ""}],
            ),
        )
        stash = SubscribedStash(
            performers=[
                {
                    "id": "1",
                    "name": "A",
                    "stash_ids": [{"endpoint": ENDPOINT, "stash_id": "p1"}],
                }
            ],
            studios=[
                {
                    "id": "2",
                    "name": "S",
                    "stash_ids": [{"endpoint": ENDPOINT, "stash_id": "st1"}],
                }
            ],
        )
        result = self.run_op(
            "catalog.scenes",
            {"endpoint": ENDPOINT, "subscribed_only": True},
            stash=stash,
        )
        # s1 has the followed performer; s2 is from the followed studio; s3 is
        # neither and stays out.
        self.assertEqual(
            sorted(row["id"] for row in result["scenes"]), ["s1", "s2"]
        )

    def test_subscription_counts_group_by_source(self):
        other = "https://other.example/graphql"
        stash = SubscribedStash(
            performers=[
                {
                    "id": "1",
                    "name": "A",
                    "stash_ids": [
                        {"endpoint": ENDPOINT, "stash_id": "p1"},
                        {"endpoint": other, "stash_id": "p2"},
                    ],
                },
                {
                    "id": "2",
                    "name": "B",
                    "stash_ids": [{"endpoint": ENDPOINT, "stash_id": "p3"}],
                },
            ],
            studios=[
                {
                    "id": "3",
                    "name": "S",
                    "stash_ids": [{"endpoint": ENDPOINT, "stash_id": "st1"}],
                }
            ],
            tags=[
                {
                    "id": "4",
                    "name": "T",
                    "stash_ids": [{"endpoint": ENDPOINT, "stash_id": "t1"}],
                }
            ],
        )

        result = self.run_op("subscriptions.counts", {}, stash=stash)

        # One count per (entity, source) link, the same rows the sync walks;
        # an entity linked on two sources counts on both.
        self.assertEqual(
            result["counts"],
            [
                {
                    "endpoint": other,
                    "performers": 1,
                    "studios": 0,
                    "tags": 0,
                },
                {
                    "endpoint": ENDPOINT,
                    "performers": 2,
                    "studios": 1,
                    "tags": 1,
                },
            ],
        )

    def test_subscription_counts_without_stash_are_empty(self):
        result = self.run_op("subscriptions.counts")
        self.assertEqual(result["counts"], [])

    def test_subscribed_only_with_nothing_followed_is_empty(self):
        self.upsert(scene("s1"))
        result = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "subscribed_only": True}
        )
        self.assertEqual(result["count"], 0)

    def test_exclude_wanted_leaves_the_normal_rows(self):
        self.upsert(scene("s1"), scene("s2"), scene("s3"))
        self.run_op(
            "decisions.set",
            {"kind": "wanted", "endpoint": ENDPOINT, "scene_id": "s1"},
        )
        self.run_op(
            "decisions.set",
            {"kind": "hidden", "endpoint": ENDPOINT, "scene_id": "s2"},
        )
        result = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "scene_state": {
                        "value": ["normal"],
                        "modifier": "INCLUDES",
                    }
                },
            },
        )
        self.assertEqual([row["id"] for row in result["scenes"]], ["s3"])

    def test_excluded_by_state_counts_the_decision_rows(self):
        self.upsert(scene("s1"), scene("s2"), scene("s3"))
        self.run_op(
            "decisions.set",
            {"kind": "hidden", "endpoint": ENDPOINT, "scene_id": "s2"},
        )

        # A read that names no state shows every state, hidden included:
        # that is what a list the reader cleared sends.
        normal = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})
        self.assertEqual(normal["count"], 3)
        self.assertEqual(normal["excluded_by_state"], 0)

        # A named partial set is the only case the hidden count describes.
        partial_states = {
            "scene_state": {
                "value": ["normal", "wanted"],
                "modifier": "INCLUDES",
            }
        }
        partial = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": partial_states,
            },
        )
        self.assertEqual(partial["count"], 2)
        self.assertEqual(partial["excluded_by_state"], 1)
        shuffled = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "sort": "random",
                "seed": 7,
                "criteria": partial_states,
            },
        )
        self.assertEqual(shuffled["count"], 2)
        self.assertEqual(
            sorted(row["id"] for row in shuffled["scenes"]), ["s1", "s3"]
        )

        everything = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "scene_state": {
                        "value": ["normal", "wanted", "hidden"],
                        "modifier": "INCLUDES",
                    }
                },
            },
        )
        self.assertEqual(everything["count"], 3)
        self.assertEqual(everything["excluded_by_state"], 0)

        # The "hidden only" view turns the default exclusion off; the two
        # flags travel together, as the list payloads send them.
        hidden = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "scene_state": {
                        "value": ["hidden"],
                        "modifier": "INCLUDES",
                    }
                },
            },
        )
        self.assertEqual(hidden["count"], 1)
        self.assertEqual(hidden["excluded_by_state"], 0)

    def test_excluded_by_state_with_a_bound_filter(self):
        # The one-scan count moves the state clause into a CASE; the other
        # clauses keep their placeholders and parameters where they were.
        self.upsert(
            scene("s1", release_date="2026-01-01"),
            scene("s2", release_date="2025-01-01"),
        )
        self.run_op(
            "decisions.set",
            {"kind": "hidden", "endpoint": ENDPOINT, "scene_id": "s1"},
        )
        result = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "since": "2025-06-01",
                # The state has to name a partial set; an absent one now
                # means "every state" and has no hidden rows.
                "criteria": {
                    "scene_state": {
                        "value": ["normal", "wanted"],
                        "modifier": "INCLUDES",
                    }
                },
            },
        )
        self.assertEqual(result["count"], 0)
        self.assertEqual(result["excluded_by_state"], 1)

    def test_owned_keys_hide_rows(self):
        self.upsert(scene("s1"), scene("s2"))
        self.replace_owned(["{}:s1".format(ENDPOINT)])
        missing = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "missing_only": True}
        )
        self.assertEqual([row["id"] for row in missing["scenes"]], ["s2"])
        states = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})["scenes"]
        by_id = {row["id"]: row["state"] for row in states}
        self.assertEqual(by_id, {"s1": "owned", "s2": "none"})

    def test_an_owned_criterion_wins_over_missing_only(self):
        # A request can carry the older `missing_only` flag beside a library
        # criterion (a tab's frozen switch used to). The criterion names the
        # half the list is about; ANDing the two matched nothing.
        self.upsert(scene("s1"), scene("s2"))
        self.replace_owned(["{}:s1".format(ENDPOINT)])
        result = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "missing_only": True,
                "criteria": {
                    "library": {
                        "value": ["owned"],
                        "modifier": "INCLUDES",
                    }
                },
            },
        )
        self.assertEqual([row["id"] for row in result["scenes"]], ["s1"])

    def test_refresh_owned_reads_stash_links(self):
        self.upsert(scene("s1"), scene("s2"))
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(
            path,
            [(ENDPOINT, "s1"), ("https://other.example/graphql", "x1")],
        )
        result = self.run_refresh_owned(
            {"boxes": [{"endpoint": ENDPOINT}]}, FakeStash(path)
        )
        self.assertTrue(result["refreshed"])
        self.assertTrue(result["changed"])
        self.assertEqual(result["count"], 1)
        missing = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "missing_only": True,
                "boxes": [{"endpoint": ENDPOINT}],
            },
            stash=FakeStash(path),
        )
        self.assertEqual([row["id"] for row in missing["scenes"]], ["s2"])

    def test_a_local_id_change_counts_as_a_changed_mirror(self):
        self.upsert(scene("s1"))
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1")])
        first = self.run_refresh_owned(
            {"boxes": [{"endpoint": ENDPOINT}]}, FakeStash(path)
        )
        self.assertTrue(first["changed"])
        # The same key now points at a different local scene: no key was added
        # or removed, but the mirror moved (and so can its cover).
        fixture = sqlite3.connect(path)
        try:
            fixture.execute("UPDATE scene_stash_ids SET scene_id=7")
            fixture.commit()
        finally:
            fixture.close()
        second = self.run_refresh_owned(
            {"boxes": [{"endpoint": ENDPOINT}]}, FakeStash(path)
        )
        self.assertTrue(second["changed"])
        self.assertEqual(second["count"], 1)

    def test_an_unchanged_database_skips_the_owned_scan(self):
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1")])
        stash = FakeStash(path)
        payload = {"boxes": [{"endpoint": ENDPOINT}]}
        with mock.patch.object(
            owned_ops, "_read_links", wraps=owned_ops._read_links
        ) as scan:
            first = self.run_refresh_owned(payload, stash)
            second = self.run_refresh_owned(payload, stash)
        self.assertEqual(scan.call_count, 1)
        self.assertTrue(first["refreshed"])
        self.assertTrue(first["changed"])
        self.assertTrue(second["refreshed"])
        self.assertFalse(second["changed"])
        self.assertEqual(second["count"], 1)

    def test_changing_the_configured_sources_refreshes_the_mirror(self):
        other = "https://other.example/graphql"
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1"), (other, "s2")])
        stash = FakeStash(path)
        one = self.run_refresh_owned(
            {"boxes": [{"endpoint": ENDPOINT}]}, stash
        )
        self.assertEqual(one["count"], 1)
        both = self.run_refresh_owned(
            {
                "boxes": [
                    {"endpoint": ENDPOINT},
                    {"endpoint": other},
                ]
            },
            stash,
        )
        self.assertEqual(both["count"], 2)
        self.assertTrue(both["changed"])

    def test_a_stale_mirror_record_is_scanned_again(self):
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1")])
        stash = FakeStash(path)
        payload = {"boxes": [{"endpoint": ENDPOINT}]}
        self.run_refresh_owned(payload, stash)
        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            conn.execute(
                "UPDATE sync_state SET at = at - ? WHERE key = ?",
                (mirror_ops.MAX_AGE_MS, sync_state.MIRROR_OWNED),
            )
            conn.commit()
        finally:
            conn.close()
        with mock.patch.object(
            owned_ops, "_read_links", wraps=owned_ops._read_links
        ) as scan:
            result = self.run_refresh_owned(payload, stash)
        self.assertEqual(scan.call_count, 1)
        self.assertTrue(result["refreshed"])

    def test_a_failed_read_is_not_remembered(self):
        path = os.path.join(self.dir, "stash-go.sqlite")
        stash = FakeStash(path)
        payload = {"boxes": [{"endpoint": ENDPOINT}]}
        first = self.run_refresh_owned(payload, stash)
        self.assertFalse(first["refreshed"])
        write_stash_db(path, [(ENDPOINT, "s1")])
        second = self.run_refresh_owned(payload, stash)
        self.assertTrue(second["refreshed"])
        self.assertEqual(second["count"], 1)

    def test_a_duplicated_link_takes_the_lowest_scene_id(self):
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1"), (ENDPOINT, "s1")])
        fixture = sqlite3.connect(path)
        try:
            # Reverse the ids so insertion order is no longer ascending; the
            # chosen cover must not depend on it.
            fixture.execute("UPDATE scene_stash_ids SET scene_id = 5 - scene_id")
            fixture.commit()
        finally:
            fixture.close()
        conn = db.connect(db.db_path(self.dir))
        try:
            links = owned_ops._read_links(conn, path, [ENDPOINT])
        finally:
            conn.close()
        self.assertEqual(links["{}:s1".format(ENDPOINT)], "4")

    def test_an_unlinked_row_is_not_a_link(self):
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1"), (ENDPOINT, "s2")])
        fixture = sqlite3.connect(path)
        try:
            fixture.execute(
                "UPDATE scene_stash_ids SET scene_id=NULL WHERE stash_id='s2'"
            )
            fixture.commit()
        finally:
            fixture.close()
        conn = db.connect(db.db_path(self.dir))
        try:
            links = owned_ops._read_links(conn, path, [ENDPOINT])
        finally:
            conn.close()
        self.assertEqual(sorted(links), ["{}:s1".format(ENDPOINT)])

    def test_a_quick_scenes_read_skips_the_mirrors(self):
        # The page's first paint answers from the mirror it already has:
        # Stash's database is not read at all.
        self.upsert(scene("s1"), scene("s2"))
        self.replace_owned(["{}:s1".format(ENDPOINT)])
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1"), (ENDPOINT, "s2")])
        stash = FakeStash(path)
        result = self.run_op(
            "catalog.scenes",
            {"endpoint": ENDPOINT, "missing_only": True, "quick": True},
            stash=stash,
        )
        self.assertEqual(stash.calls, 0)
        self.assertEqual([row["id"] for row in result["scenes"]], ["s2"])

    def test_refresh_owned_normalises_links(self):
        self.upsert(scene("s1"))
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(
            path,
            [(ENDPOINT.upper(), "S1"), (ENDPOINT, "")],
        )
        result = self.run_refresh_owned(
            {"boxes": [{"endpoint": ENDPOINT}]}, FakeStash(path)
        )
        # Upper case is folded to the mirror's own spelling; the empty link
        # (which no key can represent) is skipped.
        self.assertEqual(result["count"], 1)
        missing = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "missing_only": True}
        )
        self.assertEqual(missing["count"], 0)

    def test_refresh_owned_leaves_the_mirror_when_the_database_is_missing(self):
        self.upsert(scene("s1"))
        self.replace_owned(["{}:s1".format(ENDPOINT)])
        result = self.run_refresh_owned({"boxes": [{"endpoint": ENDPOINT}]},
            stash=FakeStash(os.path.join(self.dir, "missing.sqlite")),
        )
        self.assertFalse(result["refreshed"])
        # The previous mirror still answers the read.
        missing = self.run_op(
            "catalog.scenes", {"endpoint": ENDPOINT, "missing_only": True}
        )
        self.assertEqual(missing["count"], 0)

    def test_owned_count_answers_for_one_entity(self):
        self.upsert(scene("s1"), scene("s2"))
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1"), (ENDPOINT, "s2")])
        fixture = sqlite3.connect(path)
        try:
            # One performer on both owned scenes; one studio and one tag on the
            # first only, so the join has something to exclude. The links are
            # rows in the entity link tables, the way Stash stores them.
            fixture.execute("INSERT INTO performers VALUES (1)")
            fixture.execute("INSERT INTO studios VALUES (1)")
            fixture.execute("INSERT INTO tags VALUES (1)")
            fixture.execute("INSERT INTO scenes VALUES (0, 1)")
            fixture.execute("INSERT INTO scenes VALUES (1, NULL)")
            fixture.execute("INSERT INTO performers_scenes VALUES (1, 0)")
            fixture.execute("INSERT INTO performers_scenes VALUES (1, 1)")
            fixture.execute("INSERT INTO scenes_tags VALUES (1, 0)")
            fixture.execute(
                "INSERT INTO performer_stash_ids VALUES (1, ?, 'p1')",
                (ENDPOINT,),
            )
            fixture.execute(
                "INSERT INTO studio_stash_ids VALUES (1, ?, 'st1')",
                (ENDPOINT,),
            )
            fixture.execute(
                "INSERT INTO tag_stash_ids VALUES (1, ?, 't1')", (ENDPOINT,)
            )
            fixture.commit()
        finally:
            fixture.close()

        boxes = {"boxes": [{"endpoint": ENDPOINT}]}
        for kind, box_id, expected in (
            ("performer", "P1", 2),
            ("studio", "st1", 1),
            ("tag", "t1", 1),
            ("performer", "someone-else", 0),
        ):
            # The count rides on the mirror refresh: one read of Stash's
            # database answers both the "missing" filter and this number.
            result = self.run_refresh_owned(
                {**boxes, "owned_entity": {"kind": kind, "box_id": box_id}},
                FakeStash(path),
            )
            self.assertTrue(result["refreshed"])
            self.assertEqual(result["owned_count"], expected, (kind, box_id))

    def test_the_entity_count_only_matches_its_own_source(self):
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1"), (ENDPOINT, "s2")])
        fixture = sqlite3.connect(path)
        try:
            # One performer holds the id on the configured source, another
            # holds the same id on a source this plugin does not read. Only
            # the first's scene counts; the id alone must not be enough.
            fixture.execute("INSERT INTO performers VALUES (1)")
            fixture.execute("INSERT INTO performers VALUES (2)")
            fixture.execute("INSERT INTO performers_scenes VALUES (1, 0)")
            fixture.execute("INSERT INTO performers_scenes VALUES (2, 1)")
            fixture.execute(
                "INSERT INTO performer_stash_ids VALUES (1, ?, 'p1')",
                (ENDPOINT,),
            )
            fixture.execute(
                "INSERT INTO performer_stash_ids VALUES (2, ?, 'p1')",
                ("https://other.example/graphql",),
            )
            fixture.commit()
        finally:
            fixture.close()

        result = self.run_refresh_owned({
                "boxes": [{"endpoint": ENDPOINT}],
                "owned_entity": {"kind": "performer", "box_id": "p1"},
            }, FakeStash(path))
        self.assertTrue(result["refreshed"])
        self.assertEqual(result["owned_count"], 1)

    def test_a_failed_count_still_refreshes_the_mirror(self):
        self.upsert(scene("s1"))
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1")])
        fixture = sqlite3.connect(path)
        try:
            # A Stash upgrade that renames a table breaks the count, not the
            # link read: the mirror every "missing" list filters through must
            # still be brought up to date.
            fixture.execute("DROP TABLE tag_stash_ids")
            fixture.commit()
        finally:
            fixture.close()

        result = self.run_refresh_owned({
                "boxes": [{"endpoint": ENDPOINT}],
                "owned_entity": {"kind": "tag", "box_id": "t1"},
            }, FakeStash(path))
        self.assertFalse(result["refreshed"])
        self.assertTrue(result["detail"])
        self.assertEqual(result["count"], 1)
        missing = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "missing_only": True,
                "boxes": [{"endpoint": ENDPOINT}],
            },
            stash=FakeStash(path),
        )
        self.assertEqual(missing["count"], 0)

    def test_a_read_reports_whether_the_mirror_could_be_read(self):
        self.upsert(scene("s1"))
        path = os.path.join(self.dir, "stash-go.sqlite")
        write_stash_db(path, [(ENDPOINT, "s1")])
        read = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "missing_only": True,
                "boxes": [{"endpoint": ENDPOINT}],
            },
            stash=FakeStash(path),
        )
        self.assertTrue(read["owned"]["refreshed"])
        self.assertEqual(read["owned"]["detail"], "")

        failed = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "missing_only": True,
                "boxes": [{"endpoint": ENDPOINT}],
                "owned_entity": {"kind": "performer", "box_id": "p1"},
            },
            stash=FakeStash(os.path.join(self.dir, "missing.sqlite")),
        )
        self.assertFalse(failed["owned"]["refreshed"])
        self.assertEqual(failed["owned"]["owned_count"], 0)
        self.assertTrue(failed["owned"]["detail"])

    def test_sync_status_reads_the_last_pass(self):
        from backend.store import sync_state, sync_summary

        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, "recent:{}:performer".format(ENDPOINT), now=1000)
            # A stale group must not drag the reading down to its own date.
            sync_state.mark(conn, "last", now=5000)
            sync_summary.record(conn, 2, 3, 4, now=5000)
        finally:
            conn.close()

        result = self.run_op("sync.status", {})
        self.assertEqual(result["at"], 5000)
        self.assertEqual(
            result["summary"],
            {
                "at": 5000,
                "groups": 2,
                "attempted": 2,
                "failed": 0,
                "partial": 0,
                "pages": 3,
                "rows": 4,
            },
        )

    def test_a_group_that_only_ever_failed_is_still_due(self):
        from backend.store import sync_state

        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            interval = 24 * 60 * 60 * 1000
            now = db.now_ms()
            failed_key = "failed:{}:performer".format(ENDPOINT)
            # Its first walk failed, so it never got a `recent:` clock; the
            # pass stamped itself moments ago.
            sync_state.mark(conn, "last", now=now)
            sync_state.mark_failed(
                conn, failed_key, now=now - sync_state.FAILURE_BACKOFF_MS - 1
            )
            self.assertTrue(sync_state.any_due(conn, interval, now=now))

            # During the backoff it waits.
            sync_state.mark_failed(conn, failed_key, now=now)
            self.assertFalse(sync_state.any_due(conn, interval, now=now))
        finally:
            conn.close()

    def test_a_failed_only_group_is_due_beside_a_fresh_one(self):
        from backend.store import sync_state

        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            interval = 24 * 60 * 60 * 1000
            now = db.now_ms()
            # The only group with a `recent:` clock is fresh; the failed-only
            # group must still make the pass due, not wait for this one.
            sync_state.mark(
                conn, "recent:{}:studio".format(ENDPOINT), now=now
            )
            sync_state.mark_failed(
                conn,
                "failed:{}:performer".format(ENDPOINT),
                now=now - sync_state.FAILURE_BACKOFF_MS - 1,
            )
            self.assertTrue(sync_state.any_due(conn, interval, now=now))
        finally:
            conn.close()

    def test_sync_status_falls_back_to_the_oldest_group(self):
        from backend.store import sync_state

        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, "recent:{}:performer".format(ENDPOINT), now=1000)
            sync_state.mark(conn, "recent:{}:studio".format(ENDPOINT), now=2000)
        finally:
            conn.close()

        result = self.run_op("sync.status", {})
        self.assertEqual(result["at"], 1000)

    def test_sync_status_with_no_groups_uses_the_last_pass(self):
        from backend.store import sync_state

        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, "last", now=db.now_ms())
        finally:
            conn.close()
        fresh = self.run_op("sync.status", {})
        self.assertFalse(fresh["due"])
        self.assertEqual(fresh["keys"], [])

        # An old (or absent) pass is due once; the pass that follows stamps
        # itself and starts the interval.
        conn = db.connect(db.db_path(self.dir))
        try:
            sync_state.mark(conn, "last", now=1)
        finally:
            conn.close()
        self.assertTrue(self.run_op("sync.status", {})["due"])

    def test_sync_status_accepts_the_stash_argument(self):
        # It is in WITH_STASH, so the dispatcher always passes one; the call
        # used to raise TypeError and silently stopped the page-open Sync.
        result = self.run_op("sync.status", stash=object())
        self.assertTrue(result["due"])

    def test_sync_status_uses_the_configured_interval(self):
        from backend.store import sync_state

        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            sync_state.mark(
                conn, "last", now=db.now_ms() - 2 * 60 * 60 * 1000
            )
        finally:
            conn.close()

        class ConfigStash:
            def __init__(self, config):
                self._config = config

            def config(self):
                return self._config

        # Two hours old is past a one-hour interval, not the 24-hour default.
        self.assertTrue(
            self.run_op(
                "sync.status",
                {},
                stash=ConfigStash({"recentRefreshHours": "1"}),
            )["due"]
        )
        self.assertFalse(
            self.run_op("sync.status", {}, stash=ConfigStash({}))["due"]
        )

    def test_sync_status_skips_a_group_backing_off(self):
        from backend.store import sync_state

        interval = 60 * 60 * 1000
        key = "recent:{}:performer".format(ENDPOINT)
        failure_key = "failed:{}:performer".format(ENDPOINT)
        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, key, now=db.now_ms() - interval - 1)
            sync_state.mark_failed(conn, failure_key, now=db.now_ms())
        finally:
            conn.close()

        # Due by its clock, but the failure backoff keeps the page from
        # dispatching a pass that would only skip it.
        self.assertFalse(
            self.run_op("sync.status", {"interval_ms": interval})["due"]
        )

        conn = db.connect(db.db_path(self.dir))
        try:
            sync_state.mark_failed(
                conn,
                failure_key,
                now=db.now_ms() - sync_state.FAILURE_BACKOFF_MS - 1,
            )
        finally:
            conn.close()
        self.assertTrue(
            self.run_op("sync.status", {"interval_ms": interval})["due"]
        )

    def test_decisions_hide_and_filter(self):
        self.upsert(scene("s1"), scene("s2"), scene("s3"))
        key1 = "{}:s1".format(ENDPOINT)
        key2 = "{}:s2".format(ENDPOINT)
        self.run_op(
            "decisions.set",
            {"kind": "hidden", "endpoint": ENDPOINT, "scene_id": "s1"},
        )
        self.run_op(
            "decisions.set",
            {"kind": "wanted", "endpoint": ENDPOINT, "scene_id": "s2"},
        )
        # A read that names no state shows every state (a cleared list).
        everything = self.run_op("catalog.scenes", {"endpoint": ENDPOINT})
        self.assertEqual(len(everything["scenes"]), 3)
        # Naming normal plus wanted is the list that leaves out the hidden row.
        visible = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "scene_state": {
                        "value": ["normal", "wanted"],
                        "modifier": "INCLUDES",
                    }
                },
            },
        )
        self.assertEqual([row["id"] for row in visible["scenes"]], ["s3", "s2"])
        with_hidden = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "scene_state": {
                        "value": ["normal", "wanted", "hidden"],
                        "modifier": "INCLUDES",
                    }
                },
            },
        )
        self.assertEqual(len(with_hidden["scenes"]), 3)
        wanted = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "scene_state": {
                        "value": ["wanted"],
                        "modifier": "INCLUDES",
                    }
                },
            },
        )
        self.assertEqual([row["id"] for row in wanted["scenes"]], ["s2"])
        states = {
            row["id"]: row["state"]
            for row in with_hidden["scenes"]
        }
        self.assertEqual(states["s1"], "hidden")
        self.assertEqual(states["s2"], "wanted")
        listing = self.run_op("decisions.list", {})["decisions"]
        self.assertEqual({row["key"] for row in listing}, {key1, key2})

    def test_the_other_decision_wins(self):
        self.upsert(scene("s1"))
        self.run_op(
            "decisions.set",
            {"kind": "hidden", "endpoint": ENDPOINT, "scene_id": "s1"},
        )
        self.run_op(
            "decisions.set",
            {"kind": "wanted", "endpoint": ENDPOINT, "scene_id": "s1"},
        )
        decisions = self.run_op("decisions.list", {})["decisions"]
        self.assertEqual([row["kind"] for row in decisions], ["wanted"])
        cleared = self.run_op(
            "decisions.clear",
            {"kind": "wanted", "endpoint": ENDPOINT, "scene_id": "s1"},
        )
        self.assertEqual(cleared["removed"], 1)

    def test_performer_profile_roundtrip(self):
        self.upsert(
            scene(
                "s1",
                performers=[
                    {
                        "id": "p1",
                        "name": "Performer",
                        "image": "",
                        "gender": "FEMALE",
                        "birth_date": "1990-02-03",
                        "country": "JP",
                        "aliases": ["Alias"],
                    }
                ],
            )
        )
        performer = self.read_performer(
            {"endpoint": ENDPOINT, "performer_id": "p1"}
        )["performer"]
        self.assertEqual(performer["birth_date"], "1990-02-03")
        self.assertEqual(performer["aliases"], ["Alias"])

    def test_images_are_recorded_and_trimmed_to_the_budget(self):
        from backend.services import images as image_service

        def fake_fetch(url, headers=None):
            return (b"x" * 1024, "image/jpeg", "jpg")

        self.upsert(scene("s1"))
        with mock.patch.object(image_service, "image_fetch", fake_fetch):
            result = self.run_op(
                "image.ensure",
                {
                    "items": [
                        {"kind": "cover", "endpoint": ENDPOINT, "id": "s1"}
                    ],
                    "cache_mb": 16,
                },
            )
        self.assertIn("https://img.example/s1.jpg", result["files"])
        path = os.path.join(self.dir, "assets", "cache")
        self.assertTrue(os.path.isdir(path))

    def test_refresh_owned_is_idempotent(self):
        first = self.replace_owned(
            ["{}:s1".format(ENDPOINT), "{}:s1".format(ENDPOINT)]
        )
        self.assertEqual(first["count"], 1)
        second = self.replace_owned([])
        self.assertEqual(second["count"], 0)


class MirrorStampTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def test_a_same_size_commit_is_noticed_when_the_mtime_is_restored(self):
        path = os.path.join(self.dir, "stash-go.sqlite")
        fixture = sqlite3.connect(path)
        try:
            fixture.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
            fixture.execute("INSERT INTO t VALUES (1, 'aaaa')")
            fixture.commit()
            before = stash_db.stamp_of(path)
            fixture.execute("UPDATE t SET v='bbbb' WHERE id=1")
            fixture.commit()
        finally:
            fixture.close()
        # A filesystem with coarse timestamps could hand back the old mtime;
        # the header's change counter still moved.
        os.utime(path, ns=(before[0][0], before[0][0]))
        after = stash_db.stamp_of(path)
        self.assertNotEqual(before, after)


class SnapshotStash:
    """Stash's backup-directory answer for the backup ops."""

    def __init__(self, backup_dir="", database="", working=""):
        self.backup_dir = backup_dir
        self.database = database
        self.working = working

    def graphql(self, _query, _variables=None):
        return {
            "configuration": {
                "general": {
                    "backupDirectoryPath": self.backup_dir,
                    "databasePath": self.database,
                }
            },
            "systemStatus": {"workingDir": self.working},
        }


class BackupSnapshotTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def _stale_snapshot(self):
        from backend.store import backups

        path = backups.path_for(self.dir, backups.new_token())
        with open(path, "wb") as handle:
            handle.write(b"old")
        os.utime(path, (1, 1))
        return path

    def test_the_snapshot_is_a_usable_database_without_the_cache_ledgers(self):
        from backend.ops import backup

        self.conn.execute("INSERT INTO image_files(source_url, rel_path, bytes,"
                          " status, fetched_at, accessed_at, content_type)"
                          " VALUES('https://box.test/a.jpg', 'cache/a.jpg', 3,"
                          " 'ok', 1, 1, 'image/jpeg')")
        self.conn.commit()

        result = backup.create(self.conn, {}, self.dir)
        path = os.path.join(self.dir, "assets", result["file"])
        self.assertTrue(os.path.exists(path))
        self.assertGreater(result["bytes"], 0)
        self.assertTrue(result["url"].startswith("/plugin/stashDiscoverLite/assets/"))

        copy = sqlite3.connect(path)
        try:
            # Same schema, and the file ledger a restore could not honour is gone.
            self.assertEqual(
                copy.execute("PRAGMA user_version").fetchone()[0],
                schema.SCHEMA_VERSION,
            )
            self.assertEqual(
                copy.execute("SELECT COUNT(*) FROM image_files").fetchone()[0], 0
            )
        finally:
            copy.close()

    def test_cleanup_removes_one_snapshot_and_ignores_other_tokens(self):
        from backend.ops import backup

        result = backup.create(self.conn, {}, self.dir)
        path = os.path.join(self.dir, "assets", result["file"])
        # A token that is not ours leaves the file alone.
        backup.cleanup(self.conn, {"token": "0" * 32}, self.dir)
        self.assertTrue(os.path.exists(path))
        self.assertEqual(
            backup.cleanup(self.conn, {"token": result["token"]}, self.dir),
            {"removed": True},
        )
        self.assertFalse(os.path.exists(path))

    def test_create_sweeps_a_stale_snapshot_before_writing(self):
        from backend.ops import backup

        old = self._stale_snapshot()

        result = backup.create(self.conn, {}, self.dir)

        self.assertFalse(os.path.exists(old))
        self.assertTrue(
            os.path.exists(os.path.join(self.dir, "assets", result["file"]))
        )

    def test_cleanup_sweeps_stale_snapshots_for_an_unknown_token(self):
        from backend.ops import backup

        old = self._stale_snapshot()

        self.assertEqual(
            backup.cleanup(self.conn, {"token": "0" * 32}, self.dir),
            {"removed": False},
        )
        self.assertFalse(os.path.exists(old))

    def test_target_sweeps_stale_snapshots_even_without_a_connection(self):
        from backend.ops import backup

        old = self._stale_snapshot()

        result = backup.target(None, {}, self.dir, None)

        self.assertFalse(result["ok"])
        self.assertFalse(os.path.exists(old))

    def test_export_sweeps_a_stale_snapshot_too(self):
        from backend.ops import backup

        old = self._stale_snapshot()

        backup.export(
            self.conn,
            {},
            self.dir,
            SnapshotStash(os.path.join(self.dir, "backups")),
        )

        self.assertFalse(os.path.exists(old))

    def test_export_writes_into_stash_s_backup_directory(self):
        from backend.ops import backup

        target_dir = os.path.join(self.dir, "backups")
        result = backup.export(
            self.conn, {}, self.dir, SnapshotStash(backup_dir=target_dir)
        )
        self.assertTrue(result["path"].startswith(target_dir))
        self.assertTrue(result["file"].startswith("stashDiscoverLite-"))
        self.assertTrue(os.path.exists(result["path"]))
        self.assertGreater(result["bytes"], 0)

    def test_an_unset_backup_directory_falls_back_to_the_database_side(self):
        from backend.ops import backup

        database = os.path.join(self.dir, "data", "stash-go.sqlite")
        self.assertEqual(
            backup.target(None, {}, self.dir, SnapshotStash(database=database))[
                "dir"
            ],
            os.path.dirname(database),
        )

    def test_a_relative_backup_directory_is_resolved_against_the_working_dir(self):
        from backend.ops import backup

        self.assertEqual(
            backup.target(
                None,
                {},
                self.dir,
                SnapshotStash(
                    backup_dir="backups",
                    database="/srv/stash/stash-go.sqlite",
                    working="/srv/stash",
                ),
            )["dir"],
            os.path.join("/srv/stash", "backups"),
        )

    def test_no_directory_at_all_reads_as_a_reason(self):
        from backend.ops import backup

        result = backup.target(None, {}, self.dir, SnapshotStash())
        self.assertFalse(result["ok"])
        self.assertEqual(result["code"], "backup.noDirectory")

    def test_the_sweep_takes_old_snapshots_only(self):
        from backend.store import backups

        old = self._stale_snapshot()
        fresh = backups.path_for(self.dir, backups.new_token())
        with open(fresh, "wb") as handle:
            handle.write(b"x")

        removed = backups.sweep(self.dir, max_age_ms=1000, now_ms=10_000_000_000)
        self.assertEqual(removed, 1)
        self.assertFalse(os.path.exists(old))
        self.assertTrue(os.path.exists(fresh))
        self.assertTrue(os.path.isdir(os.path.dirname(old)))

    def test_the_sweep_does_not_create_a_missing_assets_directory(self):
        from backend.store import backups

        missing = os.path.join(self.dir, "gone")

        self.assertEqual(backups.sweep(missing), 0)
        self.assertFalse(os.path.exists(missing))
