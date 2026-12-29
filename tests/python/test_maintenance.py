"""Tests for `db.stats` / `db.maintenance` / `db.clear`.

The rules worth pinning: the numbers are the file's own (size, pages, and the
free pages VACUUM would return), a catalog clear is scoped to one source and
never takes the reader's decisions, and the full reset refuses to run without
its confirmation word.
"""

import os
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.errors import PluginError  # noqa: E402
from backend.ops import maintenance  # noqa: E402
from backend.store import (
    db,  # noqa: E402
    schema,  # noqa: E402
    search_windows,  # noqa: E402
)

A = "https://a.test/graphql"
B = "https://b.test/graphql"


class MaintenanceTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def scene(self, endpoint, scene_id):
        self.conn.execute(
            "INSERT INTO scenes(endpoint, box_scene_id) VALUES(?, ?)",
            (endpoint, scene_id),
        )

    def decision(self, key):
        self.conn.execute(
            "INSERT INTO decisions(kind, key, created_at) VALUES('wanted', ?, 1)",
            (key,),
        )

    def request(self, at):
        self.conn.execute(
            "INSERT INTO box_requests(at, endpoint, op) VALUES(?, ?, 'scene_page')",
            (at, A),
        )

    def state(self):
        return maintenance.stats(self.conn, {}, self.dir)

    def count(self, table):
        return self.conn.execute(
            "SELECT COUNT(*) FROM {}".format(table)
        ).fetchone()[0]

    def test_stats_reports_the_file_and_the_tables(self):
        self.scene(A, "s1")
        self.scene(B, "s2")
        self.decision("{}:s1".format(A))
        self.request(db.now_ms())
        self.conn.commit()

        result = self.state()
        self.assertGreater(result["file_bytes"], 0)
        self.assertEqual(self.count("scenes"), 2)
        self.assertEqual(self.count("decisions"), 1)
        self.assertEqual(self.count("box_requests"), 1)
        self.assertTrue(result["healthy"])
        self.assertEqual(result["quick_check"], ["ok"])
        self.assertEqual(result["schema_version"], schema.SCHEMA_VERSION)
        self.assertEqual(result["schema_expected"], schema.SCHEMA_VERSION)
        self.assertTrue(result["schema_ok"])
        self.assertGreater(result["page_count"], 0)

    def test_stats_caches_the_quick_check_until_forced(self):
        with mock.patch.object(
            maintenance,
            "_run_quick_check",
            wraps=maintenance._run_quick_check,
        ) as check:
            first = self.state()
            second = self.state()
            self.assertEqual(first["quick_check"], ["ok"])
            self.assertEqual(second["quick_check"], ["ok"])
            self.assertEqual(check.call_count, 1)
            forced = maintenance.stats(
                self.conn, {"force": True}, self.dir
            )
            self.assertEqual(forced["quick_check"], ["ok"])
            self.assertEqual(check.call_count, 2)

    def test_stats_reads_the_version_the_file_carries(self):
        # The tile is diagnostic: a database whose migration stopped short
        # must not be reported as the version the code expects.
        self.conn.execute(
            "PRAGMA user_version = {}".format(schema.SCHEMA_VERSION - 1)
        )
        result = self.state()
        self.assertEqual(result["schema_version"], schema.SCHEMA_VERSION - 1)
        self.assertFalse(result["schema_ok"])

    def test_stats_reports_a_missing_table_as_incomplete(self):
        # The version is current; the table is not. The tile follows the file,
        # not the constant.
        self.conn.execute("DROP TABLE trend")
        self.conn.commit()
        result = self.state()
        self.assertEqual(result["schema_version"], schema.SCHEMA_VERSION)
        self.assertFalse(result["schema_ok"])

    def test_a_catalog_clear_is_one_source_and_keeps_the_decisions(self):
        self.scene(A, "s1")
        self.scene(B, "s2")
        self.conn.execute(
            "INSERT INTO trend(endpoint, scene_id, rank, fetched_at)"
            " VALUES(?, 's1', 1, 1)",
            (A,),
        )
        self.decision("{}:s1".format(A))
        for endpoint, scene_id in ((A, "s1"), (B, "s2")):
            search_windows.save(
                self.conn, endpoint, "alpha", 1, [scene_id], now=1
            )
        for key in (
            "recent:{}:performer".format(A),
            "recent:{}:performer".format(B),
            "last",
            "heartbeat:sync",
        ):
            self.conn.execute(
                "INSERT INTO sync_state(key, at) VALUES(?, 1)", (key,)
            )
        self.conn.commit()

        result = maintenance.clear(
            self.conn, {"what": "catalog", "endpoint": A}, self.dir
        )
        self.assertGreater(result["removed"], 0)
        self.assertEqual(self.count("scenes"), 1)  # B's row survives
        self.assertEqual(self.count("trend"), 0)
        self.assertEqual(self.count("decisions"), 1)  # the reader's work stays
        # The source's stored search windows go with its rows.
        windows = {
            row[0]
            for row in self.conn.execute("SELECT endpoint FROM search_windows")
        }
        self.assertEqual(windows, {B})
        self.assertEqual(self.count("search_window_rows"), 1)
        clocks = {
            row[0] for row in self.conn.execute("SELECT key FROM sync_state")
        }
        # A's recent clock goes so the next Sync re-crawls it; B's clock and
        # the global pass/heartbeat stay.
        self.assertNotIn("recent:{}:performer".format(A), clocks)
        self.assertIn("recent:{}:performer".format(B), clocks)
        self.assertIn("last", clocks)
        self.assertIn("heartbeat:sync", clocks)

    def test_the_full_reset_needs_its_word(self):
        self.scene(A, "s1")
        self.conn.commit()
        cache = os.path.join(self.dir, "assets", "cache")
        files = []
        for sub, name in (
            ("", "one.jpg"),
            ("shots", "two.jpg"),
            ("trailers", "three.mp4"),
        ):
            folder = os.path.join(cache, sub) if sub else cache
            os.makedirs(folder, exist_ok=True)
            path = os.path.join(folder, name)
            with open(path, "wb") as handle:
                handle.write(b"x")
            files.append(path)
        self.request(db.now_ms())
        self.conn.commit()

        with self.assertRaises(ValueError):
            maintenance.clear(self.conn, {"what": "all"}, self.dir)
        with self.assertRaises(ValueError):
            maintenance.clear(
                self.conn, {"what": "all", "confirm": "reset"}, self.dir
            )

        maintenance.clear(
            self.conn, {"what": "all", "confirm": "RESET"}, self.dir
        )
        self.assertEqual(self.count("scenes"), 0)
        self.assertEqual(self.count("decisions"), 0)
        # The request log and its hand-off rows are business tables too.
        self.assertEqual(self.count("box_requests"), 0)
        self.assertEqual(self.count("request_results"), 0)
        for path in files:
            self.assertFalse(os.path.exists(path))

    def test_a_database_operation_refuses_while_one_runs(self):
        from backend.core import db_lock

        self.assertTrue(db_lock.acquire(self.dir))
        self.addCleanup(db_lock.release, self.dir)
        for call in (
            lambda: maintenance.maintenance(
                self.conn, {"action": "vacuum"}, self.dir
            ),
            lambda: maintenance.clear(self.conn, {"what": "images"}, self.dir),
            lambda: maintenance.clear(
                self.conn, {"what": "all", "confirm": "RESET"}, self.dir
            ),
        ):
            with self.assertRaises(PluginError) as caught:
                call()
            self.assertEqual(caught.exception.code, "common.databaseBusy")

    def test_a_running_crawl_blocks_a_clear(self):
        class BusyStash:
            def job_queue(self):
                return [
                    {
                        "status": "RUNNING",
                        "description": "Running plugin task: Sync",
                    }
                ]

        with self.assertRaises(PluginError) as caught:
            maintenance.clear(
                self.conn, {"what": "images"}, self.dir, stash=BusyStash()
            )
        self.assertEqual(caught.exception.code, "common.taskRunning")

    def test_clearing_the_images_removes_the_files_too(self):
        cache = os.path.join(self.dir, "assets", "cache")
        os.makedirs(cache)
        path = os.path.join(cache, "one.jpg")
        with open(path, "wb") as handle:
            handle.write(b"x")
        self.conn.execute(
            "INSERT INTO image_files(source_url, rel_path, bytes)"
            " VALUES('u', 'cache/one.jpg', 1)"
        )
        self.conn.commit()

        maintenance.clear(self.conn, {"what": "images"}, self.dir)
        self.assertFalse(os.path.exists(path))
        self.assertEqual(self.count("image_files"), 0)

    def test_maintenance_compacts_and_reports_sizes(self):
        self.scene(A, "s1")
        self.conn.commit()
        result = maintenance.maintenance(
            self.conn, {"action": "vacuum"}, self.dir
        )
        self.assertEqual(result["action"], "vacuum")
        self.assertIn("before_bytes", result)
        self.assertIn("after_bytes", result)
        for action in ("optimize", "checkpoint", "nope"):
            with self.assertRaises(ValueError):
                maintenance.maintenance(self.conn, {"action": action}, self.dir)


if __name__ == "__main__":
    unittest.main()
