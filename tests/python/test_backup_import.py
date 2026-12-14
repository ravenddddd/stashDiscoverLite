"""Importing a database snapshot from Stash's backup directory.

The list reads each file's header only; the restore validates for real, stops
the resident workers and Stash's writing tasks, copies through SQLite's online
backup API, and sweeps cache files the restored ledgers do not name.
"""

import os
import pathlib
import sqlite3
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core import restore_lock  # noqa: E402
from backend.core.errors import PluginError  # noqa: E402
from backend.ops import backup as backup_ops  # noqa: E402
from backend.store import db, schema  # noqa: E402

NAME = "stashDiscoverLite-20200101-000000.sqlite"


class FakeStash:
    def __init__(self, backup_dir):
        self.backup_dir = backup_dir
        self.jobs = []
        self.queue_error = None

    def graphql(self, _query, _variables=None):
        return {
            "configuration": {
                "general": {
                    "backupDirectoryPath": self.backup_dir,
                    "databasePath": "",
                }
            },
            "systemStatus": {"workingDir": ""},
        }

    def job_queue(self):
        if self.queue_error:
            raise self.queue_error
        return self.jobs


class BackupImportTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.plugin_dir = self._tmp.name
        self.backup_dir = os.path.join(self.plugin_dir, "backups")
        os.makedirs(self.backup_dir)
        self.conn = db.connect(db.db_path(self.plugin_dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        self.stash = FakeStash(self.backup_dir)
        for name, value in (
            ("stop", {"running": False}),
            ("action", {}),
            ("media_action", {}),
        ):
            patcher = mock.patch.object(
                backup_ops.daemons, name, return_value=value
            )
            patcher.start()
            self.addCleanup(patcher.stop)

    def export(self):
        return backup_ops.export(self.conn, {}, self.plugin_dir, self.stash)

    def decision(self, key, at=1):
        self.conn.execute(
            "INSERT INTO decisions(kind, key, created_at) VALUES('wanted', ?, ?)",
            (key, at),
        )
        self.conn.commit()

    def listing(self):
        return backup_ops.list_snapshots(
            self.conn, {}, self.plugin_dir, self.stash
        )

    def listed(self, name):
        for row in self.listing()["files"]:
            if row["name"] == name:
                return row
        raise AssertionError("missing from the list: " + name)

    def restore(self, name, **payload):
        return backup_ops.restore(
            self.conn, {"name": name, **payload}, self.plugin_dir, self.stash
        )

    def write_db(self, name, *statements):
        path = os.path.join(self.backup_dir, name)
        copy = sqlite3.connect(path)
        try:
            for statement in statements:
                copy.execute(statement)
            copy.commit()
        finally:
            copy.close()
        return name

    def test_the_list_shows_an_export_and_its_version(self):
        self.export()
        listing = self.listing()
        self.assertTrue(listing["ok"])
        self.assertEqual(len(listing["files"]), 1)
        row = listing["files"][0]
        self.assertTrue(row["importable"])
        self.assertEqual(row["schema"], schema.SCHEMA_VERSION)
        self.assertGreater(row["bytes"], 0)

    def test_the_list_marks_a_newer_database_as_not_importable(self):
        name = self.write_db(
            NAME,
            "CREATE TABLE scenes(id TEXT)",
            "PRAGMA user_version = {}".format(schema.SCHEMA_VERSION + 1),
        )
        row = self.listed(name)
        self.assertFalse(row["importable"])
        self.assertEqual(row["schema"], schema.SCHEMA_VERSION + 1)

    def test_the_list_marks_a_non_database_and_a_foreign_database(self):
        broken = os.path.join(self.backup_dir, NAME)
        with open(broken, "w", encoding="utf-8") as handle:
            handle.write("not a database")
        foreign = self.write_db(
            "stashDiscoverLite-20200101-000001.sqlite",
            "CREATE TABLE other(id TEXT)",
        )
        self.assertFalse(self.listed(NAME)["importable"])
        self.assertFalse(self.listed(foreign)["importable"])

    def test_a_snapshot_with_a_path_outside_the_plugin_is_refused(self):
        # A restored `rel_path` drives cache cleanup; one that escapes the
        # plugin directory must fail the probe before the ledger is imported.
        name = self.export()["file"]
        self.write_db(
            name,
            "INSERT INTO image_files(source_url, rel_path, status)"
            " VALUES('https://img.test/x.jpg', '../../outside.txt', 'ok')",
        )
        self.assertFalse(self.listed(name)["importable"])
        with self.assertRaises(PluginError) as caught:
            self.restore(name)
        self.assertEqual(caught.exception.code, "backup.notOurDatabase")

    def test_a_restore_replaces_the_contents_and_keeps_a_copy_first(self):
        self.decision("e:a", at=1)
        self.export()
        self.decision("e:b", at=2)
        name = self.listing()["files"][0]["name"]
        result = self.restore(name)
        self.assertEqual(result["file"], name)
        keys = [row[0] for row in self.conn.execute("SELECT key FROM decisions")]
        self.assertEqual(keys, ["e:a"])
        self.assertEqual(
            self.conn.execute("PRAGMA user_version").fetchone()[0],
            schema.SCHEMA_VERSION,
        )
        names = [row["name"] for row in self.listing()["files"]]
        self.assertTrue(any("-preimport-" in item for item in names))

    def test_a_second_restore_is_refused_while_one_runs(self):
        name = self.export()["file"]
        self.assertTrue(restore_lock.acquire(self.plugin_dir))
        self.addCleanup(restore_lock.release, self.plugin_dir)
        with self.assertRaises(PluginError) as caught:
            self.restore(name)
        self.assertEqual(caught.exception.code, "backup.restoring")

    def test_the_queue_is_read_after_the_workers_stop(self):
        self.export()
        events = []

        def stop(*_args, **_kwargs):
            events.append("stop")
            return {"running": False}

        def queue():
            events.append("queue")
            return []

        self.stash.job_queue = queue
        name = self.listing()["files"][0]["name"]
        with mock.patch.object(
            backup_ops.daemons, "stop", side_effect=stop
        ):
            self.restore(name)
        self.assertEqual(events[:3], ["stop", "stop", "queue"])

    def test_a_restore_releases_its_marker(self):
        name = self.export()["file"]
        self.restore(name)
        self.assertFalse(restore_lock.active(self.plugin_dir))

    def test_a_restore_can_skip_the_preimport_snapshot(self):
        self.export()
        name = self.listing()["files"][0]["name"]
        self.restore(name, backup_first=False)
        names = [row["name"] for row in self.listing()["files"]]
        self.assertFalse(any("-preimport-" in item for item in names))

    def test_a_running_task_blocks_the_restore(self):
        self.export()
        self.decision("e:b", at=2)
        self.stash.jobs = [
            {"status": "RUNNING", "description": "Running plugin task: Sync"}
        ]
        with self.assertRaises(PluginError) as caught:
            self.restore(self.listing()["files"][0]["name"])
        self.assertEqual(caught.exception.code, "backup.taskRunning")
        # The row written after the export is still there: nothing was copied.
        self.assertEqual(
            self.conn.execute("SELECT COUNT(*) FROM decisions").fetchone()[0], 1
        )

    def test_a_worker_that_will_not_stop_blocks_the_restore(self):
        self.export()
        self.decision("e:b", at=2)
        with mock.patch.object(
            backup_ops.daemons, "stop", return_value={"running": True}
        ):
            with self.assertRaises(PluginError) as caught:
                self.restore(self.listing()["files"][0]["name"])
        self.assertEqual(caught.exception.code, "backup.workerRunning")
        self.assertEqual(
            self.conn.execute("SELECT COUNT(*) FROM decisions").fetchone()[0], 1
        )

    def test_a_newer_snapshot_is_refused(self):
        name = self.write_db(
            NAME,
            "CREATE TABLE scenes(id TEXT)",
            "PRAGMA user_version = {}".format(schema.SCHEMA_VERSION + 1),
        )
        with self.assertRaises(PluginError) as caught:
            self.restore(name)
        self.assertEqual(caught.exception.code, "backup.schemaTooNew")

    def test_an_unreadable_job_queue_blocks_the_restore(self):
        name = self.export()["file"]
        self.stash.queue_error = RuntimeError("timeout")
        with self.assertRaises(PluginError) as caught:
            self.restore(name)
        self.assertEqual(caught.exception.code, "backup.queueUnreadable")

    def test_a_worker_that_will_not_stop_restarts_the_one_already_stopped(self):
        name = self.export()["file"]
        with mock.patch.object(
            backup_ops.daemons,
            "stop",
            side_effect=[{"running": False}, {"running": True}],
        ):
            with self.assertRaises(PluginError) as caught:
                self.restore(name)
        self.assertEqual(caught.exception.code, "backup.workerRunning")
        backup_ops.daemons.action.assert_called_once()

    def test_a_name_outside_the_directory_is_refused(self):
        with self.assertRaises(PluginError) as caught:
            self.restore("../data/sdl.sqlite3")
        self.assertEqual(caught.exception.code, "backup.fileInvalid")

    def test_the_restore_sweeps_cache_files_the_ledger_does_not_name(self):
        self.export()
        cache = os.path.join(self.plugin_dir, "assets", "cache")
        shots = os.path.join(cache, "shots")
        trailers = os.path.join(cache, "trailers")
        os.makedirs(shots, exist_ok=True)
        os.makedirs(trailers, exist_ok=True)
        paths = [
            os.path.join(cache, "cover.jpg"),
            os.path.join(shots, "still.jpg"),
            os.path.join(trailers, "trailer.mp4"),
            os.path.join(trailers, "trailer.mp4.part"),
        ]
        for path in paths:
            with open(path, "w", encoding="utf-8") as handle:
                handle.write("x")
        self.restore(self.listing()["files"][0]["name"])
        self.assertEqual([path for path in paths if os.path.exists(path)], [])


if __name__ == "__main__":
    unittest.main()
