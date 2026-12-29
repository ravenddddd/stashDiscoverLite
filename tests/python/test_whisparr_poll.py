"""The Whisparr poller and its row actions: queue, import handoff, cancel/retry."""

import datetime
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.errors import PluginError  # noqa: E402
from backend.ops import whisparr as whisparr_ops  # noqa: E402
from backend.services.whisparr import client as whisparr_service  # noqa: E402
from backend.services.whisparr import poll as whisparr_poll  # noqa: E402
from backend.store import db, downloads, schema  # noqa: E402

ENDPOINT = "http://whisparr.test:6969"


class FakeCtx:
    def __init__(self, config=None, args=None, plugin_dir=""):
        self.config = config or {}
        self.args = args or {}
        self.plugin_dir = plugin_dir

    def raw_arg(self, key, default=None):
        return self.args.get(key, default)

    def arg(self, key, default=""):
        value = self.args.get(key, default)
        return default if value is None else value
BOX_ENDPOINT = "https://stashdb.org/graphql"
KEY = BOX_ENDPOINT + ":01a2"


def day(offset):
    return (datetime.date.today() + datetime.timedelta(days=offset)).isoformat()


class Stash:
    def __init__(self, auto_scan=False):
        self.auto_scan = auto_scan

    def config(self):
        return {
            "whisparrUrl": ENDPOINT,
            "whisparrApiKey": "k",
            "whisparrEnabled": True,
            "autoScan": self.auto_scan,
        }


class TestBase(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.conn = db.connect(db.db_path(self.folder.name))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        self.requests = []

    def scene(self, release=None):
        self.conn.execute(
            "INSERT INTO scenes(endpoint, box_scene_id, stash_key, release_date)"
            " VALUES(?, ?, ?, ?)",
            (BOX_ENDPOINT, "01a2", KEY, release or ""),
        )
        self.conn.commit()

    def row(self, status="requested", **extra):
        values = {
            "status": status,
            "policy": {},
            "external_id": "42",
            "track_upgrades": True,
        }
        values.update(extra)
        queue_id = values.pop("queue_id", "")
        downloads.record(
            self.conn,
            KEY,
            "whisparr",
            ENDPOINT,
            "A scene",
            "/stash/archived",
            **values,
        )
        if queue_id:
            downloads.update(
                self.conn, KEY, {"queue_id": str(queue_id)}
            )
        return downloads.get(self.conn, KEY)

    def router(self, queue=None, movies=None):
        movies = (
            movies
            if movies is not None
            else [{"id": 42, "hasFile": False}]
        )

        def request(url, method="GET", data=None, headers=None, timeout=30):
            self.requests.append((method, url, data))
            path = url.split("/api/v3", 1)[1]
            if path.startswith("/queue"):
                # Whisparr answers the queue as a paged resource.
                return 200, json.dumps({"page": 1, "records": queue or []}), {}
            if path.startswith("/movie?stashId=") and method == "GET":
                return 200, json.dumps(movies), {}
            if path == "/movie" and method == "GET":
                return 200, json.dumps(movies), {}
            if path.startswith("/movie/") and method == "GET":
                return 200, json.dumps(movies[0] if movies else {}), {}
            if path.startswith("/movie/") and method == "PUT":
                return 200, data or "{}", {}
            if path.startswith("/movie/") and method == "DELETE":
                return 200, "", {}
            if path == "/command" and method == "POST":
                return 201, json.dumps({"id": 7}), {}
            if path.startswith("/queue/") and method == "DELETE":
                return 200, "", {}
            return 404, "", {}

        return request

    def age(self, days):
        stamp = int(
            (datetime.datetime.now().timestamp() - days * 86400) * 1000
        )
        self.conn.execute(
            "UPDATE downloads SET added_at=? WHERE scene_key=?",
            (stamp, KEY),
        )
        self.conn.commit()

    def run_poll(self, queue=None, movies=None, stash=None):
        with mock.patch.object(
            whisparr_service.net,
            "request",
            side_effect=self.router(queue, movies),
        ):
            return whisparr_poll.refresh(self.conn, stash or Stash())



class PollTest(TestBase):
    def test_nothing_to_watch_makes_no_request(self):
        self.assertFalse(self.run_poll())
        self.assertEqual(self.requests, [])

    def test_a_queue_entry_is_copied_onto_the_row(self):
        self.scene()
        self.row()
        queue = [
            {
                "id": 5,
                "movieId": 42,
                "trackedDownloadState": "downloading",
                "size": 1000,
                "sizeleft": 400,
                "timeleft": "00:10:30",
                "quality": {"quality": {"name": "HDTV-1080p"}},
                "indexer": "Prowlarr",
            }
        ]
        self.assertTrue(self.run_poll(queue=queue))
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "downloading")
        self.assertEqual(row["state"], "downloading")
        self.assertAlmostEqual(row["progress"], 0.6)
        self.assertEqual(row["eta"], 630)
        self.assertEqual(row["queue_id"], "5")
        self.assertEqual(row["quality"], "HDTV-1080p")
        self.assertEqual(row["indexer"], "Prowlarr")

    def test_an_upgrading_row_settles_when_the_queue_clears(self):
        self.scene()
        self.row(status="upgrading")
        downloads.update(
            self.conn,
            KEY,
            {"external_path": "/stash/archived/A scene.mkv"},
        )
        movies = [
            {
                "id": 42,
                "hasFile": True,
                "movieFile": {"path": "/stash/archived/A scene.mkv"},
            }
        ]
        self.run_poll(movies=movies)
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "imported")

    def test_a_queue_entry_marks_an_imported_row_upgrading(self):
        # An upgrade download is its own state: the scene is still imported,
        # and the import warnings stay untouched.
        self.scene()
        self.row(status="imported")
        warnings = '[{"title": "Group missing"}]'
        downloads.update(self.conn, KEY, {"warnings": warnings})
        queue = [
            {
                "id": 5,
                "movieId": 42,
                "trackedDownloadState": "downloading",
                "size": 1000,
                "sizeleft": 400,
                "statusMessages": [
                    {"title": "Import failed", "messages": ["No video files"]}
                ],
            }
        ]
        self.assertTrue(self.run_poll(queue=queue))
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "upgrading")
        self.assertEqual(row["state"], "downloading")
        self.assertEqual(row["queue_id"], "5")
        self.assertAlmostEqual(row["progress"], 0.6)
        self.assertEqual(row["warnings"], warnings)

    def test_a_blocked_import_carries_the_reason(self):
        self.scene()
        self.row()
        queue = [
            {
                "id": 5,
                "movieId": 42,
                "trackedDownloadState": "importBlocked",
                "statusMessages": [
                    {"title": "Import failed", "messages": ["No video files"]}
                ],
            }
        ]
        self.run_poll(queue=queue)
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "blocked")
        self.assertIn("No video files", row["error"])

    def test_a_failed_download_is_an_error(self):
        self.scene()
        self.row()
        queue = [{"id": 5, "movieId": 42, "trackedDownloadState": "failed"}]
        self.run_poll(queue=queue)
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "error")

    def test_an_imported_file_waits_for_our_import(self):
        self.scene()
        self.row()
        movies = [
            {
                "id": 42,
                "hasFile": True,
                "movieFile": {"path": "/stash/archived/A scene.mkv"},
            }
        ]
        self.run_poll(movies=movies)
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "done")
        self.assertEqual(row["content_path"], "/stash/archived/A scene.mkv")

    def test_auto_scan_queues_the_import(self):
        self.scene()
        self.row()
        movies = [
            {
                "id": 42,
                "hasFile": True,
                "movieFile": {"path": "/stash/archived/A scene.mkv"},
            }
        ]
        self.run_poll(movies=movies, stash=Stash(auto_scan=True))
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "importing")

    def test_a_download_only_row_is_not_queued_for_import(self):
        self.scene()
        self.row(policy={"importEnabled": False})
        movies = [
            {
                "id": 42,
                "hasFile": True,
                "movieFile": {"path": "/stash/archived/A scene.mkv"},
            }
        ]
        self.run_poll(movies=movies, stash=Stash(auto_scan=True))
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "done")
        self.assertEqual(row["import_enabled"], 0)

    def test_an_unreleased_scene_waits(self):
        self.scene(release=day(5))
        self.row()
        self.run_poll()
        self.assertEqual(
            downloads.get(self.conn, KEY)["status"], "waiting_release"
        )

    def test_a_released_scene_past_the_grace_has_no_release(self):
        self.scene(release=day(-2))
        self.row()
        self.age(2)
        self.run_poll()
        self.assertEqual(
            downloads.get(self.conn, KEY)["status"], "no_release"
        )

    def test_a_just_added_scene_is_still_searching(self):
        self.scene(release=day(-1))
        self.row()
        self.run_poll()
        self.assertEqual(
            downloads.get(self.conn, KEY)["status"], "searching"
        )

    def test_an_unreachable_service_leaves_the_rows_alone(self):
        self.scene()
        self.row()
        with mock.patch.object(
            whisparr_service.net,
            "request",
            return_value=(0, "refused", {}),
        ):
            self.assertTrue(whisparr_poll.refresh(self.conn, Stash()))
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "requested")

    def test_a_deleted_movie_becomes_an_error(self):
        self.scene()
        self.row()
        self.run_poll(movies=[])
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["state"], "movie-gone")
        self.assertEqual(row["status"], "error")
        self.assertEqual(row["error"], "movie gone")

    def test_a_deleted_movie_on_an_imported_row_only_stops_upgrades(self):
        self.scene()
        self.row(status="imported", track_upgrades=True)
        downloads.update(self.conn, KEY, {"local_id": "12"})
        self.run_poll(movies=[])
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "imported")
        self.assertEqual(row["track_upgrades"], 0)
        self.assertEqual(row["state"], "movie-gone")


class ActionTest(TestBase):
    def ctx(self, action="cancel", files=False):
        return FakeCtx(
            config=Stash().config(),
            args={"scene_key": KEY, "action": action, "files": files},
            plugin_dir=self.folder.name,
        )

    def run_action(self, action="cancel", queue=None, movies=None, files=False):
        with mock.patch.object(
            whisparr_service.net,
            "request",
            side_effect=self.router(queue, movies),
        ):
            return whisparr_ops.action(self.ctx(action, files))

    def test_cancel_removes_the_queue_entry_and_unmonitors(self):
        self.scene()
        self.row(status="downloading", queue_id="5")
        movies = [{"id": 42, "monitored": True}]
        result = self.run_action("cancel", movies=movies)
        self.assertEqual(result["state"], "cancelled")
        self.assertTrue(
            any(
                method == "DELETE" and "/api/v3/queue/5" in url
                for method, url, _data in self.requests
            )
        )
        put = next(
            data
            for method, url, data in self.requests
            if method == "PUT" and "/api/v3/movie/42" in url
        )
        self.assertFalse(json.loads(put)["monitored"])
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "cancelled")
        delete = next(
            url
            for method, url, _data in self.requests
            if method == "DELETE" and "/queue/5" in url
        )
        self.assertNotIn("blocklist", delete)

    def test_remove_deletes_the_movie_and_clears_the_row(self):
        self.scene()
        self.row(status="imported")
        self.run_action("remove", movies=[{"id": 42}])
        delete = next(
            url
            for method, url, _data in self.requests
            if method == "DELETE"
        )
        self.assertIn("/api/v3/movie/42", delete)
        self.assertIn("deleteFiles=false", delete)
        self.assertIn("addImportExclusion=false", delete)
        self.assertIsNone(downloads.get(self.conn, KEY))

    def test_remove_can_delete_the_files_too(self):
        self.scene()
        self.row(status="downloading")
        self.run_action("remove", movies=[{"id": 42}], files=True)
        delete = next(
            url
            for method, url, _data in self.requests
            if method == "DELETE"
        )
        self.assertIn("deleteFiles=true", delete)
        self.assertIsNone(downloads.get(self.conn, KEY))

    def test_remove_clears_a_row_whose_movie_is_already_gone(self):
        self.scene()
        self.row(status="error")
        self.run_action("remove", movies=[])
        self.assertFalse(
            any(method == "DELETE" for method, _url, _data in self.requests)
        )
        self.assertIsNone(downloads.get(self.conn, KEY))

    def test_remove_stops_every_download_still_running(self):
        self.scene()
        self.row(status="downloading", queue_id="5")
        queue = [
            {"id": 5, "movieId": 42, "status": "downloading", "sizeleft": 100},
            {"id": 9, "movieId": 42, "status": "queued", "sizeleft": 50},
        ]
        result = self.run_action("remove", queue=queue, movies=[{"id": 42}])
        deletes = [
            url.split("/queue/", 1)[1].split("?", 1)[0]
            for method, url, _data in self.requests
            if method == "DELETE" and "/queue/" in url
        ]
        self.assertEqual(sorted(deletes), ["5", "9"])
        self.assertFalse(result["queue_failed"])
        self.assertIsNone(downloads.get(self.conn, KEY))

    def test_remove_leaves_a_finished_download_in_the_queue(self):
        # A completed entry is waiting for import, not still running. Its data
        # must survive the movie's removal.
        self.scene()
        self.row(status="downloading", queue_id="5")
        queue = [
            {"id": 5, "movieId": 42, "status": "completed", "sizeleft": 0},
            {"id": 9, "movieId": 42, "status": "importPending", "sizeleft": 0},
        ]
        result = self.run_action("remove", queue=queue, movies=[{"id": 42}])
        self.assertFalse(
            any(
                method == "DELETE" and "/queue/" in url
                for method, url, _data in self.requests
            )
        )
        self.assertFalse(result["queue_failed"])
        self.assertTrue(
            any(
                method == "DELETE" and "/movie/42" in url
                for method, url, _data in self.requests
            )
        )

    def test_remove_does_not_stop_a_finished_row_from_its_saved_id(self):
        self.scene()
        self.row(status="done", queue_id="5")
        self.run_action("remove", queue=[], movies=[{"id": 42}])
        self.assertFalse(
            any(
                method == "DELETE" and "/queue/" in url
                for method, url, _data in self.requests
            )
        )

    def test_remove_falls_back_to_the_rows_id_when_the_queue_is_down(self):
        self.scene()
        self.row(status="downloading", queue_id="5")
        with mock.patch.object(
            whisparr_service, "queue", side_effect=RuntimeError("down")
        ):
            result = self.run_action("remove", movies=[{"id": 42}])
        self.assertTrue(
            any(
                method == "DELETE" and "/queue/5" in url
                for method, url, _data in self.requests
            )
        )
        self.assertFalse(result["queue_failed"])

    def test_retry_relinks_a_movie_that_came_back(self):
        self.scene()
        self.row(status="error", external_id="")
        downloads.update(self.conn, KEY, {"error": "movie gone"})
        result = self.run_action("retry", movies=[{"id": 43}])
        self.assertEqual(result["state"], "requested")
        self.assertEqual(downloads.get(self.conn, KEY)["external_id"], "43")
        self.assertTrue(
            any(
                method == "POST" and url.endswith("/command")
                for method, url, _data in self.requests
            )
        )

    def test_retry_keeps_an_error_when_the_movie_is_still_gone(self):
        self.scene()
        self.row(status="error", external_id="")
        downloads.update(self.conn, KEY, {"error": "movie gone"})
        with self.assertRaises(PluginError) as raised:
            self.run_action("retry", movies=[])
        self.assertIn("relinkMissing", str(raised.exception))
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "error")

    def test_cancelling_an_upgrade_keeps_the_scene_imported(self):
        self.scene()
        self.row(status="upgrading", queue_id="5")
        result = self.run_action("cancel", movies=[{"id": 42}])
        self.assertEqual(result["state"], "imported")
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "imported")

    def test_cancel_finds_the_queue_entry_when_the_row_has_none(self):
        self.scene()
        self.row(status="requested")
        queue = [{"id": 5, "movieId": 42}]
        self.run_action("cancel", queue=queue, movies=[{"id": 42}])
        self.assertTrue(
            any(
                method == "DELETE" and "/api/v3/queue/5" in url
                for method, url, _data in self.requests
            )
        )

    def test_retry_remonitors_and_searches_again(self):
        self.scene()
        self.row(status="cancelled")
        result = self.run_action("retry", movies=[{"id": 42}])
        self.assertEqual(result["state"], "requested")
        put = next(
            data
            for method, url, data in self.requests
            if method == "PUT" and "/api/v3/movie/42" in url
        )
        self.assertTrue(json.loads(put)["monitored"])
        command = next(
            data
            for method, url, data in self.requests
            if method == "POST" and url.endswith("/api/v3/command")
        )
        self.assertEqual(json.loads(command)["movieIds"], [42])
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "requested")

    def test_a_row_from_another_provider_is_refused(self):
        self.scene()
        downloads.record(
            self.conn,
            KEY,
            "qbittorrent",
            "http://qb",
            "A scene",
            "/downloads",
            status="downloading",
        )
        with self.assertRaises(PluginError) as caught:
            whisparr_ops.action(self.ctx("cancel"))
        self.assertEqual(caught.exception.code, "whisparr.rowMissing")

    def test_an_unknown_action_is_refused(self):
        self.scene()
        self.row()
        with self.assertRaises(PluginError) as caught:
            whisparr_ops.action(self.ctx("explode"))
        self.assertEqual(caught.exception.code, "whisparr.actionUnknown")


class UpgradeStash:
    """The Stash half of an upgrade: one old scene, one new file to scan."""

    def __init__(self, folder, old_scene=True):
        self.folder = folder
        self.old_scene = old_scene
        self.calls = []

    def config(self):
        return {
            "whisparrUrl": ENDPOINT,
            "whisparrApiKey": "k",
            "whisparrEnabled": True,
            "autoScan": False,
        }

    def graphql(self, query, variables=None):
        self.calls.append((query, variables))
        if "findScene" in query:
            scene = None
            if self.old_scene:
                scene = {
                    "id": "10",
                    "files": [{"id": "11", "path": "/stash/archived/old.mkv"}],
                }
            return {"findScene": scene}
        if "stashes" in query:
            return {
                "configuration": {"general": {"stashes": [{"path": self.folder}]}}
            }
        if "systemStatus" in query:
            return {"systemStatus": {"workingDir": "/"}}
        return {}


class UpgradeTest(TestBase):
    def setUp(self):
        super().setUp()
        self.root = self.folder.name.replace("\\", "/")
        self.stash = UpgradeStash(self.root)
        self.target = self.root + "/new.mkv"
        self.old_target = self.root + "/old.mkv"

    def imported_row(self, **extra):
        self.scene()
        self.row(status="imported", **extra)
        downloads.update(
            self.conn,
            KEY,
            {
                "local_id": "10",
                "external_path": "/stash/archived/old.mkv",
                "external_size": 100,
                "content_path": self.old_target,
                "path_from": "/stash/archived",
                "path_to": self.root,
            },
        )
        return downloads.get(self.conn, KEY)

    def upgrade_router(self):
        movie = {
            "id": 42,
            "hasFile": True,
            "movieFile": {"path": "/stash/archived/new.mkv", "size": 200},
        }

        def request(url, method="GET", data=None, headers=None, timeout=30):
            path = url.split("/api/v3", 1)[1]
            if path.startswith("/queue"):
                return 200, json.dumps({"page": 1, "records": []}), {}
            if path == "/movie":
                return 200, json.dumps([movie]), {}
            return 404, "", {}

        return request

    def new_file(self, path=None, content=b"x"):
        path = path or self.target
        with open(path, "wb") as handle:
            handle.write(content)

    def run_upgrade(self, scan=None, movie_exists=True):
        scan = scan or {
            "id": 20,
            "files": [{"id": "22", "path": self.target}],
        }
        with mock.patch.object(
            whisparr_service.net,
            "request",
            side_effect=self.upgrade_router(),
        ), mock.patch.object(
            whisparr_poll.importer, "scan_path", return_value=scan
        ) as scan_call:
            whisparr_poll.refresh(self.conn, self.stash)
        return scan_call

    def called(self, name):
        return [
            (query, variables)
            for query, variables in self.stash.calls
            if name in query
        ]

    def test_an_upgrade_is_moved_into_the_imported_scene(self):
        self.imported_row()
        self.new_file()
        scan = self.run_upgrade()
        scan.assert_called_once()
        assign = self.called("sceneAssignFile")
        self.assertEqual(
            assign[0][1], {"input": {"scene_id": "10", "file_id": "22"}}
        )
        primary = self.called("sceneUpdate")
        self.assertEqual(
            primary[0][1], {"input": {"id": "10", "primary_file_id": "22"}}
        )
        destroy_scene = self.called("sceneDestroy")
        self.assertEqual(destroy_scene[0][1]["input"]["id"], "20")
        destroy_files = self.called("destroyFiles")
        self.assertEqual(destroy_files[0][1], {"ids": ["11"]})
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["local_id"], "10")
        self.assertEqual(row["external_path"], "/stash/archived/new.mkv")
        self.assertEqual(row["external_size"], 200)
        self.assertTrue(row["upgraded_at"] > 0)
        self.assertEqual(row["warnings"], "[]")

    def test_an_upgrading_row_still_swaps_the_file(self):
        self.imported_row()
        downloads.update(self.conn, KEY, {"status": "upgrading"})
        self.new_file()
        self.run_upgrade()
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "imported")
        self.assertEqual(row["external_path"], "/stash/archived/new.mkv")

    def test_an_old_file_still_on_disk_is_kept(self):
        self.imported_row()
        self.new_file()
        self.new_file(self.old_target)
        self.run_upgrade()
        self.assertEqual(self.called("destroyFiles"), [])
        row = downloads.get(self.conn, KEY)
        self.assertIn("old file still exists", row["warnings"])

    def test_a_missing_scene_falls_back_to_a_normal_import(self):
        self.imported_row()
        self.new_file()
        self.stash.old_scene = False
        scan = self.run_upgrade()
        scan.assert_not_called()
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "done")
        self.assertEqual(row["content_path"], "/stash/archived/new.mkv")
        self.assertEqual(row["external_path"], "/stash/archived/new.mkv")

    def test_a_row_that_stopped_tracking_is_not_upgraded(self):
        self.imported_row(track_upgrades=False)
        self.new_file()
        scan = self.run_upgrade()
        scan.assert_not_called()
        self.assertEqual(self.called("sceneAssignFile"), [])

    def test_an_upgrade_uses_the_current_root_mapping(self):
        self.imported_row()
        self.new_file()
        downloads.update(
            self.conn, KEY, {"path_from": "/old", "path_to": "/wrong"}
        )
        original = self.stash.config

        def config():
            cfg = original()
            cfg["whisparrRoots"] = json.dumps(
                [{"root": "/stash/archived", "stashPath": self.root}]
            )
            return cfg

        self.stash.config = config
        scan = self.run_upgrade()
        scan.assert_called_once()
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "imported")
        self.assertEqual(row["external_path"], "/stash/archived/new.mkv")
        self.assertEqual(row["warnings"], "[]")

    def test_a_file_outside_the_library_is_a_warning(self):
        self.imported_row()
        self.new_file()
        with mock.patch.object(
            whisparr_poll.importer, "library_path", return_value=""
        ):
            self.run_upgrade()
        row = downloads.get(self.conn, KEY)
        self.assertIn("not inside a Stash library", row["warnings"])
        self.assertEqual(self.called("sceneAssignFile"), [])


class TrackingActionTest(TestBase):
    def ctx(self, action="cancel"):
        return FakeCtx(
            config=Stash().config(),
            args={"scene_key": KEY, "action": action},
            plugin_dir=self.folder.name,
        )

    def run_action(self, action="cancel", queue=None, movies=None):
        with mock.patch.object(
            whisparr_service.net,
            "request",
            side_effect=self.router(queue, movies),
        ):
            return whisparr_ops.action(self.ctx(action))

