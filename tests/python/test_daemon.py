"""The resident worker and the ops that start and inspect it."""

import json
import os
import pathlib
import sys
import tempfile
import threading
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.entry import daemon  # noqa: E402
from backend.ops import daemons  # noqa: E402
from backend.store import db, schema, sync_state  # noqa: E402

MANIFEST = "version: 1.2.3\nname: test\n"


class StoppedContextTest(unittest.TestCase):
    """`daemons.stopped`: which workers come back after the block."""

    def test_only_the_roles_that_were_running_are_started_again(self):
        def status(_conn, _plugin_dir, _payload, role):
            return {"running": role == daemons.ROLE_SYNC}

        with mock.patch.object(
            daemons, "status", side_effect=status
        ), mock.patch.object(
            daemons, "stop", return_value={"running": False}
        ), mock.patch.object(
            daemons, "action"
        ) as action, mock.patch.object(
            daemons, "media_action"
        ) as media_action:
            with daemons.stopped(None, "dir"):
                pass

        action.assert_called_once()
        media_action.assert_not_called()

    def test_ensure_starts_both_roles(self):
        with mock.patch.object(
            daemons, "status", return_value={"running": False}
        ), mock.patch.object(
            daemons, "stop", return_value={"running": False}
        ), mock.patch.object(
            daemons, "action"
        ) as action, mock.patch.object(
            daemons, "media_action"
        ) as media_action:
            with daemons.stopped(None, "dir", ensure=True):
                pass

        action.assert_called_once()
        media_action.assert_called_once()

    def test_a_worker_that_is_still_starting_blocks_the_operation(self):
        from backend.core.errors import PluginError

        with mock.patch.object(
            daemons, "status", return_value={"running": False}
        ), mock.patch.object(
            daemons,
            "stop",
            return_value={"running": False, "message": "starting"},
        ):
            with self.assertRaises(PluginError) as caught:
                with daemons.stopped(None, "dir"):
                    pass
        self.assertEqual(caught.exception.code, "common.workerRunning")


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
            "role": "sync",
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

    def test_a_negative_interval_still_sleeps(self):
        # A runtime file with a nonsense interval must not make the loop spin.
        path = self.runtime(role="media", interval_seconds=-5)
        slept = []

        def fake_sleep(seconds):
            slept.append(seconds)
            open(os.path.join(self.dir, "stop.flag"), "w").close()

        daemon.run(path, sleep=fake_sleep)

        self.assertEqual(slept[0], 1)

    def worker_files(self, keys=("pid", "runtime", "control")):
        """The data/ files a running sync worker would leave behind."""
        data = os.path.join(self.dir, "data")
        os.makedirs(data, exist_ok=True)
        paths = [
            os.path.join(data, daemon.NAMES["sync"][key]) for key in keys
        ]
        for path in paths:
            open(path, "w").close()
        return paths

    def test_an_unknown_role_removes_no_files(self):
        paths = self.worker_files(keys=tuple(daemon.NAMES["sync"]))

        daemon._remove_worker_files(self.dir, "bogus")

        for path in paths:
            self.assertTrue(os.path.exists(path))

    def test_exits_when_the_plugin_version_changed(self):
        path = self.runtime(version="0.0.1")
        paths = self.worker_files()
        with mock.patch.object(daemon, "tick_once") as tick:
            daemon.run(path, sleep=lambda _s: None)
        tick.assert_not_called()
        # The runtime file may hold the API key: this exit must drop it.
        self.assertFalse(os.path.exists(path))
        for item in paths:
            self.assertFalse(os.path.exists(item))

    def test_a_control_stop_removes_the_worker_files(self):
        path = self.runtime()
        paths = self.worker_files()
        open(os.path.join(self.dir, "stop.flag"), "w").close()
        with mock.patch.object(daemon, "tick_once") as tick:
            daemon.run(path, sleep=lambda _s: None)
        tick.assert_not_called()
        self.assertFalse(os.path.exists(path))
        for item in paths:
            self.assertFalse(os.path.exists(item))

    def test_exits_when_the_plugin_is_disabled(self):
        path = self.runtime(connection={"host": "test", "port": 1})

        class FakeStash:
            def graphql(self, _query):
                return {
                    "plugins": [{"id": daemon.PLUGIN_ID, "enabled": False}]
                }

        class FakeCtx:
            def __init__(self, _fragment, _plugin_dir):
                self.stash = FakeStash()

        with mock.patch("backend.entry.context.Ctx", FakeCtx), mock.patch.object(
            daemon, "tick_once"
        ) as tick:
            daemon.run(path, sleep=lambda _s: None)
        tick.assert_not_called()

    def test_exits_when_the_plugin_is_missing_from_the_list(self):
        path = self.runtime(connection={"host": "test", "port": 1})

        class FakeStash:
            def graphql(self, _query):
                return {"plugins": [{"id": "another", "enabled": True}]}

        class FakeCtx:
            def __init__(self, _fragment, _plugin_dir):
                self.stash = FakeStash()

        with mock.patch("backend.entry.context.Ctx", FakeCtx), mock.patch.object(
            daemon, "tick_once"
        ) as tick:
            daemon.run(path, sleep=lambda _s: None)
        tick.assert_not_called()

    def test_keeps_running_when_the_plugin_list_cannot_be_read(self):
        # Stash restarting is not a verdict: the worker keeps its loop.
        path = self.runtime(connection={"host": "test", "port": 1})
        ticks = []

        class FakeStash:
            def graphql(self, _query):
                raise RuntimeError("connection refused")

        class FakeCtx:
            def __init__(self, _fragment, _plugin_dir):
                self.stash = FakeStash()

        def fake_tick(_runtime):
            ticks.append(1)
            open(os.path.join(self.dir, "stop.flag"), "w").close()
            return {}

        with mock.patch("backend.entry.context.Ctx", FakeCtx), mock.patch.object(
            daemon, "tick_once", side_effect=fake_tick
        ):
            daemon.run(path, sleep=lambda _s: None)
        self.assertEqual(len(ticks), 1)

    def test_exits_when_the_plugin_directory_is_gone(self):
        # Uninstalled: the manifest and the data directory are gone, so the
        # version check alone would never fire.
        path = self.runtime(plugin_dir=os.path.join(self.dir, "gone"))
        with mock.patch.object(daemon, "tick_once") as tick:
            daemon.run(path, sleep=lambda _s: None)
        tick.assert_not_called()

    def test_the_probe_answers_ok_without_a_connection(self):
        self.assertEqual(
            daemon._still_wanted({"connection": {}}, self.dir), "ok"
        )

    def test_a_stuck_import_is_handed_back_without_a_watched_row(self):
        from backend.store import downloads

        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            downloads.record(
                conn,
                "https://box.test/graphql:s1",
                "qbittorrent",
                "magnet:?xt=abc",
                "ABC-002",
                "/downloads/sdl-ABC-002",
                "h1",
                "",
                "importing",
            )
            downloads.update(
                conn,
                "https://box.test/graphql:s1",
                {"checked_at": db.now_ms() - 60 * 60 * 1000},
            )
        finally:
            conn.close()

        class FakeStash:
            def config(self):
                return {}

            def run_plugin_task(self, *_args, **_kwargs):
                raise AssertionError("nothing to watch: no task expected")

        class FakeCtx:
            def __init__(self, _fragment, _plugin_dir):
                self.stash = FakeStash()

        with mock.patch("backend.entry.context.Ctx", FakeCtx):
            moving = daemon.poll_downloads(
                {"plugin_dir": self.dir, "connection": {}}
            )
        self.assertFalse(moving)
        conn = db.connect(db.db_path(self.dir))
        try:
            row = downloads.get(conn, "https://box.test/graphql:s1")
        finally:
            conn.close()
        self.assertEqual(row["status"], "done")
        self.assertEqual(row["error"], "import stopped")

    def test_a_queued_import_is_started(self):
        from backend.store import downloads

        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            downloads.record(
                conn,
                "https://box.test/graphql:s1",
                "qbittorrent",
                "magnet:?xt=abc",
                "ABC-002",
                "/downloads/sdl-ABC-002",
                "h1",
                "",
                "importing",
            )
        finally:
            conn.close()

        class FakeCtx:
            def __init__(self, _fragment, _plugin_dir):
                self.stash = mock.Mock()

        with mock.patch("backend.entry.context.Ctx", FakeCtx), mock.patch.object(
            daemon, "start_imports"
        ) as start:
            moving = daemon.poll_downloads(
                {"plugin_dir": self.dir, "connection": {}}
            )
        self.assertFalse(moving)
        start.assert_called_once()
        self.assertEqual(
            start.call_args[0][1], ["https://box.test/graphql:s1"]
        )

    def test_import_one_wires_the_settings_and_the_importer(self):
        # The wiring test: a queued row goes through `_import_one` for real,
        # with only Stash and the importer faked. A settings module imported
        # from the wrong path raises before `run_one` is reached, which is how
        # automatic imports silently died.
        from backend.store import downloads

        scene_key = "https://box.test/graphql:s1"
        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            downloads.record(
                conn,
                scene_key,
                "qbittorrent",
                "magnet:?xt=abc",
                "ABC-002",
                "/downloads/sdl-ABC-002",
                "h1",
                "",
                "importing",
            )
        finally:
            conn.close()

        class FakeStash:
            def config(self):
                return {"importMetadata": True, "importGenerate": False}

        class FakeCtx:
            def __init__(self, _fragment, _plugin_dir):
                self.stash = FakeStash()

        calls = []

        def fake_run_one(conn, stash, key, plugin_dir, path_map, options):
            calls.append((key, plugin_dir, path_map, options))

        with mock.patch("backend.entry.context.Ctx", FakeCtx), mock.patch(
            "backend.services.importer.run_one", side_effect=fake_run_one
        ):
            daemon._import_one(
                {"plugin_dir": self.dir, "connection": {}}, scene_key
            )

        self.assertEqual(len(calls), 1)
        key, plugin_dir, path_map, options = calls[0]
        self.assertEqual(key, scene_key)
        self.assertEqual(plugin_dir, self.dir)
        # The options come from the settings service; the path map is the
        # row's own (none here), with no per-provider settings pair any more.
        self.assertEqual(options, {"metadata": True, "generate": False})
        self.assertIsNone(path_map)

    def test_each_role_has_its_own_files_and_heartbeat(self):
        # The two process files must never be read as one another: the media
        # pid recorded here is what the media status sees, and the sync status
        # keeps saying it is not running.
        media_pid = daemons.FILES[daemons.ROLE_MEDIA]["pid"]
        self.assertNotEqual(media_pid, daemons.PID_FILE)
        path = os.path.join(self.dir, "data")
        os.makedirs(path, exist_ok=True)
        with open(os.path.join(path, media_pid), "w", encoding="utf-8") as h:
            json.dump({"pid": os.getpid(), "version": "1.2.3"}, h)

        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            sync_state.set_value(
                conn, sync_state.HEARTBEAT_MEDIA, str(os.getpid())
            )
            media = daemons.status(conn, self.dir, None, daemons.ROLE_MEDIA)
            sync = daemons.status(conn, self.dir)
        finally:
            conn.close()
        self.assertTrue(media["running"])
        self.assertFalse(sync["running"])

    def test_the_media_role_starts_without_any_setting(self):
        class FakeStash:
            def config(self):
                # The sync switch is off; the media worker does not read it.
                return {"syncEnabled": False}

        with mock.patch.object(daemons, "start") as start:
            start.return_value = {"running": True}
            conn = db.connect(db.db_path(self.dir))
            try:
                schema.ensure_schema(conn)
                daemons.media_action(
                    conn, {"action": "ensure"}, self.dir, FakeStash()
                )
            finally:
                conn.close()
        start.assert_called_once()
        self.assertEqual(start.call_args.kwargs["role"], daemons.ROLE_MEDIA)

    def test_a_sync_tick_answers_whether_the_setting_still_wants_it(self):

        class FakeStash:
            def config(self):
                return {"syncEnabled": False}

        class FakeCtx:
            def __init__(self, _fragment, _plugin_dir):
                self.stash = FakeStash()

        with mock.patch("backend.entry.context.Ctx", FakeCtx):
            result = daemon.tick_once({"plugin_dir": self.dir, "connection": {}})

        self.assertIs(result["enabled"], False)
        self.assertEqual(result["dispatched"], False)

    def test_a_backing_off_group_does_not_wake_the_sync_daemon(self):
        from backend.store import sync_state

        interval = 24 * 60 * 60 * 1000
        key = "recent:https://box.test/graphql:performer"
        failure_key = "failed:https://box.test/graphql:performer"
        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, key, now=db.now_ms() - interval - 1)
            sync_state.mark_failed(conn, failure_key, now=db.now_ms())
            self.assertFalse(
                sync_state.any_due(
                    conn, interval, stamp_key=sync_state.DISPATCH_KEY
                )
            )

            sync_state.mark_failed(
                conn,
                failure_key,
                now=db.now_ms() - sync_state.FAILURE_BACKOFF_MS - 1,
            )
            self.assertTrue(
                sync_state.any_due(
                    conn, interval, stamp_key=sync_state.DISPATCH_KEY
                )
            )
        finally:
            conn.close()

    def test_the_worker_writes_a_pid_heartbeat(self):
        daemon._beat(self.dir, daemons.ROLE_SYNC)
        conn = db.connect(db.db_path(self.dir))
        try:
            beat, owner = sync_state.get_value(
                conn, sync_state.HEARTBEAT_SYNC
            )
        finally:
            conn.close()
        self.assertGreater(beat, 0)
        self.assertEqual(owner, str(os.getpid()))

    def test_the_loop_sweeps_a_stale_snapshot_without_a_connection(self):
        from backend.store import backups

        old = backups.path_for(self.dir, backups.new_token())
        with open(old, "wb") as handle:
            handle.write(b"old")
        os.utime(old, (1, 1))
        path = self.runtime(role="media", connection={})

        def stop(_seconds):
            open(os.path.join(self.dir, "stop.flag"), "w").close()

        daemon.run(path, sleep=stop)

        self.assertFalse(os.path.exists(old))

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
            os.path.join(self.dir, daemons.MANIFEST),
            "w",
            encoding="utf-8",
        ) as handle:
            handle.write(MANIFEST)
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def test_status_reports_not_running(self):
        state = daemons.status(self.conn, self.dir)
        self.assertEqual(state["running"], False)
        self.assertIsNone(state["pid"])
        self.assertEqual(state["plugin_version"], "1.2.3")

    def test_a_dead_pid_reads_as_not_running(self):
        path = os.path.join(self.dir, "data")
        os.makedirs(path, exist_ok=True)
        with open(
            os.path.join(path, daemons.PID_FILE),
            "w",
            encoding="utf-8",
        ) as handle:
            json.dump({"pid": 999999, "version": "1.2.3"}, handle)
        state = daemons.status(self.conn, self.dir)
        self.assertEqual(state["running"], False)

    def test_a_new_worker_is_running_while_it_starts(self):
        data = os.path.join(self.dir, "data")
        os.makedirs(data, exist_ok=True)
        with open(
            os.path.join(data, daemons.PID_FILE), "w", encoding="utf-8"
        ) as handle:
            json.dump(
                {
                    "pid": os.getpid(),
                    "version": "1.2.3",
                    "started_at": db.now_ms(),
                },
                handle,
            )
        sync_state.set_value(
            self.conn, sync_state.HEARTBEAT_SYNC, "old-worker-pid"
        )
        self.assertTrue(daemons.status(self.conn, self.dir)["running"])

    def test_a_live_pid_with_a_stale_heartbeat_is_not_running(self):
        data = os.path.join(self.dir, "data")
        os.makedirs(data, exist_ok=True)
        pid_path = os.path.join(data, daemons.PID_FILE)
        runtime_path = os.path.join(
            data, daemons._files("sync")["runtime"]
        )
        control_path = os.path.join(
            data, daemons._files("sync")["control"]
        )
        with open(pid_path, "w", encoding="utf-8") as handle:
            json.dump(
                {
                    "pid": os.getpid(),
                    "version": "1.2.3",
                    "started_at": 1,
                },
                handle,
            )
        for path in (runtime_path, control_path):
            open(path, "w").close()
        sync_state.set_value(
            self.conn, sync_state.HEARTBEAT_SYNC, "stale", now=1
        )
        state = daemons.status(self.conn, self.dir)
        self.assertFalse(state["running"])
        for path in (pid_path, runtime_path, control_path):
            self.assertFalse(os.path.exists(path))

    def test_a_heartbeat_from_another_process_does_not_count(self):
        data = os.path.join(self.dir, "data")
        os.makedirs(data, exist_ok=True)
        with open(
            os.path.join(data, daemons.PID_FILE), "w", encoding="utf-8"
        ) as handle:
            json.dump({"pid": os.getpid(), "version": "1.2.3"}, handle)
        sync_state.set_value(
            self.conn, sync_state.HEARTBEAT_SYNC, "other"
        )
        self.assertFalse(daemons.status(self.conn, self.dir)["running"])

    def test_stop_cleans_a_reused_pid_without_waiting(self):
        data = os.path.join(self.dir, "data")
        os.makedirs(data, exist_ok=True)
        runtime_path = os.path.join(
            data, daemons._files("sync")["runtime"]
        )
        with open(
            os.path.join(data, daemons.PID_FILE), "w", encoding="utf-8"
        ) as handle:
            json.dump(
                {"pid": os.getpid(), "version": "1.2.3", "started_at": 1},
                handle,
            )
        with open(runtime_path, "w", encoding="utf-8") as handle:
            json.dump({"connection": {"ApiKey": "secret"}}, handle)
        sync_state.set_value(
            self.conn, sync_state.HEARTBEAT_SYNC, "stale", now=1
        )
        result = daemons.stop(self.conn, {}, self.dir)
        self.assertEqual(result["message"], "not running")
        self.assertFalse(os.path.exists(runtime_path))

    def test_stopping_what_is_not_running_is_harmless(self):
        # A SIGKILLed worker leaves its key-bearing runtime file behind; the
        # stop that notices the dead pid sweeps it.
        data = os.path.join(self.dir, "data")
        os.makedirs(data, exist_ok=True)
        stale = os.path.join(data, daemons._files("sync")["runtime"])
        open(stale, "w").close()
        result = daemons.stop(self.conn, {}, self.dir)
        self.assertEqual(result["message"], "not running")
        self.assertEqual(result["running"], False)
        self.assertFalse(os.path.exists(stale))

    def test_two_starters_launch_one_worker(self):
        # Two plugin processes (two tabs) both call ensure: the store's write
        # lock must serialize the check and the launch.
        entered = threading.Event()
        release = threading.Event()
        second_done = threading.Event()
        calls = []
        messages = []

        def fake_launch(*_args):
            calls.append(1)
            entered.set()
            release.wait(5)
            return os.getpid()

        real_status = daemons.status

        def fake_status(conn, plugin_dir, payload=None, role="sync"):
            state = real_status(conn, plugin_dir, payload, role)
            if state["running"]:
                # Pretend the fake worker already sent its first beat.
                state = {**state, "heartbeat_age_ms": 0}
            return state

        def starter(done=None):
            conn = db.connect(db.db_path(self.dir))
            try:
                result = daemons.start(conn, {}, self.dir, None)
                messages.append(result["message"])
            finally:
                conn.close()
                if done is not None:
                    done.set()

        with mock.patch.object(
            daemons, "_launch", side_effect=fake_launch
        ), mock.patch.object(
            daemons, "status", side_effect=fake_status
        ):
            first = threading.Thread(target=starter)
            first.start()
            self.assertTrue(entered.wait(5))
            second = threading.Thread(target=starter, args=(second_done,))
            second.start()
            # The second starter cannot take the lock; it answers right away.
            self.assertTrue(second_done.wait(5))
            release.set()
            first.join(10)
            second.join(10)

        self.assertEqual(len(calls), 1)
        self.assertEqual(sorted(messages), ["started", "starting"])
        lock = daemons._files("sync")["lock"]
        self.assertFalse(
            os.path.exists(os.path.join(self.dir, "data", lock))
        )

    def test_a_stale_start_lock_is_replaced(self):
        data = os.path.join(self.dir, "data")
        os.makedirs(data, exist_ok=True)
        lock = os.path.join(data, daemons._files("sync")["lock"])
        with open(lock, "w", encoding="ascii") as handle:
            handle.write("999999")

        real_status = daemons.status

        def fake_status(conn, plugin_dir, payload=None, role="sync"):
            state = real_status(conn, plugin_dir, payload, role)
            if state["running"]:
                state = {**state, "heartbeat_age_ms": 0}
            return state

        with mock.patch.object(
            daemons, "_launch", return_value=os.getpid()
        ), mock.patch.object(daemons, "status", side_effect=fake_status):
            result = daemons.start(self.conn, {}, self.dir, None)

        self.assertEqual(result["message"], "started")
        self.assertFalse(os.path.exists(lock))

    def test_the_api_key_is_read_when_the_instance_has_one(self):
        class FakeStash:
            def graphql(self, _query):
                return {"configuration": {"general": {"apiKey": " abc "}}}

        self.assertEqual(daemons._api_key(FakeStash()), "abc")

    def test_no_api_key_is_a_valid_answer(self):
        class NoKey:
            def graphql(self, _query):
                raise RuntimeError("unauthorized")

        self.assertEqual(daemons._api_key(NoKey()), "")
        self.assertEqual(daemons._api_key(None), "")

    def test_ensure_is_governed_by_the_one_setting(self):
        # One setting now decides both the process and its work. Absent means
        # the reader never touched it, and the default is on.
        class FakeStash:
            def __init__(self, cfg):
                self.cfg = cfg

            def config(self):
                return self.cfg

        with mock.patch.object(daemons, "start") as start:
            start.return_value = {"running": True}
            daemons.action(self.conn, {"action": "ensure"}, self.dir, FakeStash({}))
            start.assert_called_once()
            start.reset_mock()
            daemons.action(
                self.conn,
                {"action": "ensure"},
                self.dir,
                FakeStash({"syncEnabled": False}),
            )
            start.assert_not_called()


if __name__ == "__main__":
    unittest.main()
