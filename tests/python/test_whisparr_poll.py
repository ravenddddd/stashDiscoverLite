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
from backend.services import whisparr as whisparr_service  # noqa: E402
from backend.services import whisparr_poll  # noqa: E402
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
            if path == "/movie" and method == "GET":
                return 200, json.dumps(movies), {}
            if path.startswith("/movie/") and method == "GET":
                return 200, json.dumps(movies[0] if movies else {}), {}
            if path.startswith("/movie/") and method == "PUT":
                return 200, data or "{}", {}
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

    def test_a_deleted_movie_is_marked(self):
        self.scene()
        self.row()
        self.run_poll(movies=[])
        self.assertEqual(downloads.get(self.conn, KEY)["state"], "movie-gone")


class ActionTest(TestBase):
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
