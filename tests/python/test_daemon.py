"""The resident worker and the ops that start and inspect it."""

import json
import os
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend import daemon  # noqa: E402
from backend.ops import sync_daemon  # noqa: E402
from backend.store import db, schema  # noqa: E402

MANIFEST = "version: 1.2.3\nname: test\n"


class DaemonRunTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        with open(
            os.path.join(self.dir, daemon.MANIFEST), "w", encoding="utf-8"
        ) as handle:
            handle.write(MANIFEST)

    def runtime(self, **overrides):
        runtime = {
            "plugin_dir": self.dir,
            "version": "1.2.3",
            "interval_seconds": 1,
            "control": os.path.join(self.dir, "stop.flag"),
            "connection": {},
        }
        runtime.update(overrides)
        path = os.path.join(self.dir, "runtime.json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(runtime, handle)
        return path

    def test_reads_the_manifest_version(self):
        self.assertEqual(daemon.read_version(self.dir), "1.2.3")

    def test_ticks_until_the_control_file_exists(self):
        path = self.runtime()
        ticks = []

        def fake_tick(_runtime):
            ticks.append(1)
            open(os.path.join(self.dir, "stop.flag"), "w").close()
            return {}

        with mock.patch.object(daemon, "tick_once", side_effect=fake_tick):
            daemon.run(path, sleep=lambda _s: None)
        self.assertEqual(len(ticks), 1)

    def test_exits_when_the_plugin_version_changed(self):
        path = self.runtime(version="0.0.1")
        with mock.patch.object(daemon, "tick_once") as tick:
            daemon.run(path, sleep=lambda _s: None)
        tick.assert_not_called()

    def test_a_failing_tick_does_not_kill_the_worker(self):
        path = self.runtime()
        calls = []

        def fake_tick(_runtime):
            calls.append(1)
            if len(calls) == 1:
                raise RuntimeError("boom")
            open(os.path.join(self.dir, "stop.flag"), "w").close()
            return {}

        with mock.patch.object(daemon, "tick_once", side_effect=fake_tick):
            daemon.run(path, sleep=lambda _s: None)
        self.assertEqual(len(calls), 2)


class DaemonOpsTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        with open(
            os.path.join(self.dir, sync_daemon.MANIFEST),
            "w",
            encoding="utf-8",
        ) as handle:
            handle.write(MANIFEST)
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def test_status_reports_not_running(self):
        state = sync_daemon.status(self.conn, self.dir)
        self.assertEqual(state["running"], False)
        self.assertIsNone(state["pid"])
        self.assertEqual(state["plugin_version"], "1.2.3")

    def test_a_dead_pid_reads_as_not_running(self):
        path = os.path.join(self.dir, "data")
        os.makedirs(path, exist_ok=True)
        with open(
            os.path.join(path, sync_daemon.PID_FILE),
            "w",
            encoding="utf-8",
        ) as handle:
            json.dump({"pid": 999999, "version": "1.2.3"}, handle)
        state = sync_daemon.status(self.conn, self.dir)
        self.assertEqual(state["running"], False)

    def test_stopping_what_is_not_running_is_harmless(self):
        result = sync_daemon.stop(self.conn, {}, self.dir)
        self.assertEqual(result["message"], "not running")
        self.assertEqual(result["running"], False)

    def test_the_api_key_is_read_when_the_instance_has_one(self):
        class FakeStash:
            def graphql(self, _query):
                return {"configuration": {"general": {"apiKey": " abc "}}}

        self.assertEqual(sync_daemon._api_key(FakeStash()), "abc")

    def test_no_api_key_is_a_valid_answer(self):
        class NoKey:
            def graphql(self, _query):
                raise RuntimeError("unauthorized")

        self.assertEqual(sync_daemon._api_key(NoKey()), "")
        self.assertEqual(sync_daemon._api_key(None), "")

    def test_ensure_is_governed_by_the_one_setting(self):
        # One setting now decides both the process and its work. Absent means
        # the reader never touched it, and the default is on.
        class FakeStash:
            def __init__(self, cfg):
                self.cfg = cfg

            def config(self):
                return self.cfg

        with mock.patch.object(sync_daemon, "start") as start:
            start.return_value = {"running": True}
            sync_daemon.action(self.conn, {"action": "ensure"}, self.dir, FakeStash({}))
            start.assert_called_once()
            start.reset_mock()
            sync_daemon.action(
                self.conn,
                {"action": "ensure"},
                self.dir,
                FakeStash({"syncEnabled": False}),
            )
            start.assert_not_called()


if __name__ == "__main__":
    unittest.main()
