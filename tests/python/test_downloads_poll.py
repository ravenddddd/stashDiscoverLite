"""The heartbeat's refresh of the download ledger."""

import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core import settings as settings_service  # noqa: E402
from backend.services import downloader, downloads_poll  # noqa: E402
from backend.store import db, downloads, schema  # noqa: E402

SCENE = "scene-1"
KEY = "https://box.test/graphql:scene-1"


class FakeProvider:
    def __init__(self, items):
        self.items = list(items)
        self.calls = []
        self.tag_calls = []
        self.deleted_tags = []

    def remove_tags(self, _url, _user, _password, hashes, tags):
        self.tag_calls.append((list(hashes), list(tags)))
        return True

    def delete_tags(self, _url, _user, _password, tags):
        self.deleted_tags.append(list(tags))
        return True

    def statuses(self, _url, _user, _password, hashes=None):
        self.calls.append(list(hashes or []))
        if not hashes:
            return list(self.items)
        wanted = {str(item).lower() for item in hashes}
        return [
            item
            for item in self.items
            if str(item.get("hash") or item.get("hashString") or "").lower()
            in wanted
        ]


class BrokenProvider:
    def statuses(self, *_args, **_kwargs):
        raise RuntimeError("connection refused")


class PollTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        # The polled provider's own keys, not the selected type's: the
        # fixture keeps qB configured and leaves Transmission empty.
        self.cfg = {"qbittorrentUrl": "http://qb:8080"}

    def seed(self, status="downloading", provider="qbittorrent", **extra):
        downloads.record(
            self.conn,
            KEY,
            provider,
            "magnet:?xt=abc",
            extra.get("title", "ABC-002"),
            extra.get("save_path", "/downloads/sdl-ABC-002"),
            extra.get("hash", "hash1"),
            "",
            status,
            extra.get("policy"),
        )
        return downloads.get(self.conn, KEY)

    def age(self, seconds):
        self.conn.execute(
            "UPDATE downloads SET added_at=? WHERE scene_key=?",
            (db.now_ms() - seconds * 1000, KEY),
        )
        self.conn.commit()

    def poll(self, provider, stash=None, cfg=None):
        with mock.patch.object(
            downloader,
            "provider_endpoint",
            lambda _cfg, name: (f"http://{name}:1", "", ""),
        ), mock.patch.object(
            downloader, "provider_module", lambda _name: provider
        ):
            return downloads_poll.refresh(
                self.conn, cfg if cfg is not None else self.cfg, stash
            )

    def test_a_downloading_row_takes_the_client_state(self):
        self.seed()
        active = self.poll(
            FakeProvider(
                [
                    {
                        "hash": "HASH1",
                        "name": "ABC-002",
                        "state": "downloading",
                        "progress": 0.42,
                        "dlspeed": 2048,
                        "eta": 90,
                        "content_path": "/downloads/sdl-ABC-002/file.mkv",
                        "save_path": "/downloads/sdl-ABC-002",
                    }
                ]
            )
        )
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "downloading")
        self.assertAlmostEqual(row["progress"], 0.42)
        self.assertEqual(row["dlspeed"], 2048)
        self.assertEqual(row["eta"], 90)
        self.assertTrue(row["checked_at"] > 0)
        self.assertTrue(active)

    def test_qbittorrent_unknown_eta_is_not_a_duration(self):
        self.seed()
        self.poll(
            FakeProvider(
                [
                    {
                        "hash": "HASH1",
                        "name": "ABC-002",
                        "state": "stalledDL",
                        "progress": 0.42,
                        "dlspeed": 0,
                        "eta": 8640000,
                        "content_path": "/downloads/sdl-ABC-002/file.mkv",
                        "save_path": "/downloads/sdl-ABC-002",
                    }
                ]
            )
        )
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["eta"], 0)

    def test_completion_stamps_the_time_and_stops_watching(self):
        self.seed()
        active = self.poll(
            FakeProvider([{"hash": "HASH1", "state": "uploading", "progress": 1}])
        )
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "done")
        self.assertTrue(row["completed_at"] > 0)
        self.assertFalse(active)

    def test_a_torrent_the_client_lost_is_an_error(self):
        self.seed()
        self.poll(FakeProvider([]))
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "error")
        self.assertEqual(row["error"], "missing")

    def test_an_untracked_row_is_claimed_by_its_claim_tag(self):
        # A push without a hash carries a short-lived tag; the poll claims it
        # by that tag and drops the tag once the hash is recorded.
        self.seed(
            status="untracked",
            hash="",
            policy={"claimTag": "sdl-abc123"},
        )
        provider = FakeProvider(
            [
                {
                    "hash": "HASH9",
                    "name": "nothing like the title",
                    "state": "downloading",
                    "progress": 0.2,
                    "tags": "other, sdl-abc123",
                    "save_path": "/downloads/elsewhere",
                }
            ]
        )
        self.poll(provider)
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["torrent_hash"], "hash9")
        self.assertEqual(row["claim_tag"], "")
        self.assertEqual(provider.tag_calls, [(["hash9"], ["sdl-abc123"])])
        # qB keeps the tag definition after it leaves the torrent.
        self.assertEqual(provider.deleted_tags, [["sdl-abc123"]])

    def test_a_young_untracked_row_keeps_the_fast_beat(self):
        self.seed(status="untracked", hash="")
        self.age(seconds=60)
        active = self.poll(FakeProvider([]))
        self.assertTrue(active)
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "untracked")

    def test_a_mid_untracked_row_drops_to_the_idle_beat(self):
        self.seed(status="untracked", hash="")
        self.age(seconds=6 * 60)
        active = self.poll(FakeProvider([]))
        self.assertFalse(active)
        self.assertEqual(downloads.get(self.conn, KEY)["status"], "untracked")

    def test_an_old_untracked_row_times_out(self):
        self.seed(status="untracked", hash="")
        self.age(seconds=11 * 60)
        active = self.poll(FakeProvider([]))
        row = downloads.get(self.conn, KEY)
        self.assertFalse(active)
        self.assertEqual(row["status"], "error")
        self.assertEqual(row["error"], "claim_timeout")

    def test_an_old_untracked_row_survives_a_provider_outage(self):
        self.seed(status="untracked", hash="")
        self.age(seconds=11 * 60)
        self.poll(BrokenProvider())
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "untracked")
        self.assertEqual(row["error"], "")

    def test_a_recovered_poll_times_the_row_out(self):
        self.seed(status="untracked", hash="")
        self.age(seconds=11 * 60)
        self.poll(BrokenProvider())
        self.assertEqual(
            downloads.get(self.conn, KEY)["status"], "untracked"
        )
        self.poll(FakeProvider([]))
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "error")
        self.assertEqual(row["error"], "claim_timeout")

    def test_an_untracked_row_is_claimed_by_its_save_folder(self):
        self.seed(status="untracked", hash="")
        self.poll(
            FakeProvider(
                [
                    {
                        "hash": "HASH9",
                        "name": "something else",
                        "state": "downloading",
                        "progress": 0.2,
                        "save_path": "/downloads/sdl-ABC-002",
                    }
                ]
            )
        )
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["torrent_hash"], "hash9")
        self.assertEqual(row["status"], "downloading")
        self.assertAlmostEqual(row["progress"], 0.2)

    def test_an_untracked_row_falls_back_to_the_release_name(self):
        self.seed(status="untracked", hash="", title="ABC-002 The Scene")
        self.poll(
            FakeProvider(
                [
                    {
                        "hash": "HASH7",
                        "name": "ABC-002 The Scene",
                        "state": "downloading",
                        "save_path": "/elsewhere",
                    }
                ]
            )
        )
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["torrent_hash"], "hash7")

    def test_transmission_values_are_mapped(self):
        self.seed(provider="transmission", hash="tr1")
        self.poll(
            FakeProvider(
                [
                    {
                        "hashString": "TR1",
                        "name": "ABC-002",
                        "percentDone": 0.5,
                        "rateDownload": 10,
                        "eta": 20,
                        "status": 4,
                        "downloadDir": "/downloads/sdl-ABC-002",
                    }
                ]
            )
        )
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "downloading")
        self.assertAlmostEqual(row["progress"], 0.5)
        self.assertEqual(row["dlspeed"], 10)

    def test_a_provider_without_settings_unlocks_the_row(self):
        self.seed(provider="transmission")
        # No transmission URL in the config: the row goes unknown, retryable,
        # and no request is made for it.
        provider = FakeProvider([])
        with mock.patch.object(
            downloader, "provider_module", lambda _name: provider
        ):
            downloads_poll.refresh(self.conn, self.cfg)
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "unknown")
        self.assertEqual(row["error"], "not configured")
        self.assertEqual(provider.calls, [])

    def test_a_provider_that_cannot_be_reached_keeps_its_rows(self):
        self.seed()
        active = self.poll(BrokenProvider())
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "downloading")
        self.assertEqual(row["error"], "")
        self.assertTrue(active)

    def test_nothing_watched_means_no_query(self):
        self.seed(status="done")
        provider = FakeProvider([])
        self.assertFalse(self.poll(provider))
        self.assertEqual(provider.calls, [])


class CancelledScanTest(unittest.TestCase):
    def test_a_cancelled_scan_is_handed_back(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        conn = db.connect(db.db_path(folder.name))
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        downloads.record(
            conn,
            KEY,
            "qbittorrent",
            "magnet:?xt=abc",
            "ABC-002",
            "/downloads/sdl-ABC-002",
            "hash1",
            "",
            "importing",
        )
        downloads.update(conn, KEY, {"scan_job_id": "job-9"})

        class Stash:
            def graphql(self, _query, _variables=None):
                return {"findJob": {"status": "CANCELLED"}}

        downloads_poll.refresh(conn, {}, Stash())
        row = downloads.get(conn, KEY)
        self.assertEqual(row["status"], "done")
        self.assertEqual(row["error"], "import stopped")
        self.assertEqual(row["scan_job_id"], "")


class StaleImportTest(unittest.TestCase):
    def test_a_fresh_import_is_left_alone(self):
        with tempfile.TemporaryDirectory() as folder:
            conn = db.connect(db.db_path(folder))
            try:
                schema.ensure_schema(conn)
                downloads.record(
                    conn,
                    KEY,
                    "qbittorrent",
                    "magnet:?xt=x",
                    "ABC-002",
                    "/downloads/sdl-ABC-002",
                    "hash1",
                    "",
                    "importing",
                )
                self.assertEqual(downloads_poll.unstick_imports(conn), 0)
                self.assertEqual(
                    downloads.get(conn, KEY)["status"], "importing"
                )
            finally:
                conn.close()

    def test_a_crashed_import_is_handed_back_to_the_reader(self):
        with tempfile.TemporaryDirectory() as folder:
            conn = db.connect(db.db_path(folder))
            try:
                schema.ensure_schema(conn)
                downloads.record(
                    conn,
                    KEY,
                    "qbittorrent",
                    "magnet:?xt=x",
                    "ABC-002",
                    "/downloads/sdl-ABC-002",
                    "hash1",
                    "",
                    "importing",
                )
                downloads.update(
                    conn, KEY, {"checked_at": db.now_ms() - 60 * 60 * 1000}
                )
                downloads_poll.refresh(conn, {})
                row = downloads.get(conn, KEY)
                self.assertEqual(row["status"], "done")
                self.assertEqual(row["error"], "import stopped")
            finally:
                conn.close()


    def test_an_import_this_process_is_running_is_left_alone(self):
        with tempfile.TemporaryDirectory() as folder:
            conn = db.connect(db.db_path(folder))
            try:
                schema.ensure_schema(conn)
                downloads.record(
                    conn,
                    KEY,
                    "qbittorrent",
                    "magnet:?xt=x",
                    "ABC-002",
                    "/downloads/sdl-ABC-002",
                    "hash1",
                    "",
                    "importing",
                )
                downloads.update(
                    conn, KEY, {"checked_at": db.now_ms() - 60 * 60 * 1000}
                )
                # Slow doesn't mean dead: this process owns the import.
                downloads_poll.refresh(conn, {}, running={KEY})
                self.assertEqual(
                    downloads.get(conn, KEY)["status"], "importing"
                )
            finally:
                conn.close()


class AutoImportTest(unittest.TestCase):
    def test_completion_queues_the_import_when_the_switch_is_on(self):
        with tempfile.TemporaryDirectory() as folder:
            conn = db.connect(db.db_path(folder))
            try:
                schema.ensure_schema(conn)
                downloads.record(
                    conn,
                    KEY,
                    "qbittorrent",
                    "magnet:?xt=x",
                    "ABC-002",
                    "/downloads/sdl-ABC-002",
                    "hash1",
                    "",
                    "downloading",
                )
                stash = mock.Mock()
                provider = FakeProvider(
                    [{"hash": "HASH1", "state": "uploading", "progress": 1}]
                )
                with mock.patch.object(
                    downloader,
                    "provider_endpoint",
                    lambda _cfg, name: (f"http://{name}:1", "", ""),
                ), mock.patch.object(
                    downloader, "provider_module", lambda _name: provider
                ):
                    downloads_poll.refresh(
                        conn,
                        {"qbittorrentUrl": "http://qb:8080", "autoScan": True},
                        stash,
                    )
                row = downloads.get(conn, KEY)
                self.assertEqual(row["status"], "importing")
                self.assertTrue(row["completed_at"] > 0)
            finally:
                conn.close()

    def test_a_download_only_row_is_never_queued(self):
        with tempfile.TemporaryDirectory() as folder:
            conn = db.connect(db.db_path(folder))
            try:
                schema.ensure_schema(conn)
                downloads.record(
                    conn,
                    KEY,
                    "qbittorrent",
                    "magnet:?xt=x",
                    "ABC-002",
                    "/downloads/sdl-ABC-002",
                    "hash1",
                    "",
                    "downloading",
                    {"importEnabled": False},
                )
                stash = mock.Mock()
                provider = FakeProvider(
                    [{"hash": "HASH1", "state": "uploading", "progress": 1}]
                )
                with mock.patch.object(
                    downloader,
                    "provider_endpoint",
                    lambda _cfg, name: (f"http://{name}:1", "", ""),
                ), mock.patch.object(
                    downloader, "provider_module", lambda _name: provider
                ):
                    downloads_poll.refresh(
                        conn,
                        {"qbittorrentUrl": "http://qb:8080", "autoScan": True},
                        stash,
                    )
                row = downloads.get(conn, KEY)
                self.assertEqual(row["status"], "done")
                self.assertEqual(row["import_enabled"], 0)
            finally:
                conn.close()

    def test_the_switch_off_leaves_the_row_to_the_reader(self):
        with tempfile.TemporaryDirectory() as folder:
            conn = db.connect(db.db_path(folder))
            try:
                schema.ensure_schema(conn)
                downloads.record(
                    conn,
                    KEY,
                    "qbittorrent",
                    "magnet:?xt=x",
                    "ABC-002",
                    "/downloads/sdl-ABC-002",
                    "hash1",
                    "",
                    "downloading",
                )
                stash = mock.Mock()
                provider = FakeProvider(
                    [{"hash": "HASH1", "state": "uploading", "progress": 1}]
                )
                with mock.patch.object(
                    downloader,
                    "provider_endpoint",
                    lambda _cfg, name: (f"http://{name}:1", "", ""),
                ), mock.patch.object(
                    downloader, "provider_module", lambda _name: provider
                ):
                    downloads_poll.refresh(
                        conn, {"qbittorrentUrl": "http://qb:8080"}, stash
                    )
                self.assertEqual(
                    downloads.get(conn, KEY)["status"], "done"
                )
            finally:
                conn.close()


class AutoScanKeyTest(unittest.TestCase):
    """The switch is off unless the reader turns it on."""

    def test_nothing_stored_is_off(self):
        self.assertFalse(settings_service.auto_scan({}))

    def test_the_key_turns_it_on(self):
        self.assertTrue(settings_service.auto_scan({"autoScan": True}))


class ImportMetadataDefaultTest(unittest.TestCase):
    """The metadata write, link included, is opt-in like the automatic scan."""

    def test_nothing_stored_is_off(self):
        self.assertFalse(settings_service.import_metadata({}))

    def test_the_key_turns_it_on(self):
        self.assertTrue(
            settings_service.import_metadata({"importMetadata": True})
        )


class WakeTest(unittest.TestCase):
    def test_the_push_wakes_the_heartbeat_once(self):
        with tempfile.TemporaryDirectory() as folder:
            downloads_poll.wake(folder)
            self.assertTrue(downloads_poll.take_wake(folder))
            self.assertFalse(downloads_poll.take_wake(folder))


class QbStateTest(unittest.TestCase):
    """qBittorrent's mixed-case states, read the way the client spells them."""

    def test_the_up_states_are_done(self):
        for state in (
            "uploading",
            "stalledUP",
            "queuedUP",
            "pausedUP",
            "forcedUP",
            "checkingUP",
            "moving",
        ):
            values = downloads_poll._qb_values(
                {"state": state, "progress": 0.4}
            )
            self.assertEqual(values["status"], "done", state)

    def test_missing_files_is_an_error_not_a_download(self):
        values = downloads_poll._qb_values(
            {"state": "missingFiles", "progress": 0.3}
        )
        self.assertEqual(values["status"], "error")

    def test_a_tracker_warning_is_not_a_failure(self):
        # Transmission's error 1 is a warning: the torrent is still moving and
        # must keep its watched row (refreshes and auto-import keep working).
        values = downloads_poll._tr_values(
            {"error": 1, "status": 4, "percentDone": 0.4}
        )
        self.assertEqual(values["status"], "downloading")
        values = downloads_poll._tr_values(
            {"error": 1, "status": 6, "percentDone": 1.0}
        )
        self.assertEqual(values["status"], "done")

    def test_a_tracker_error_is_a_failure(self):
        values = downloads_poll._tr_values(
            {"error": 2, "status": 4, "percentDone": 0.4}
        )
        self.assertEqual(values["status"], "error")
        values = downloads_poll._tr_values(
            {"error": 3, "status": 4, "percentDone": 0.4}
        )
        self.assertEqual(values["status"], "error")

    def test_a_progressing_torrent_is_still_downloading(self):
        values = downloads_poll._qb_values(
            {"state": "downloading", "progress": 0.3}
        )
        self.assertEqual(values["status"], "downloading")
        values = downloads_poll._qb_values(
            {"state": "downloading", "progress": 1.0}
        )
        self.assertEqual(values["status"], "done")

class ClaimCleanupTest(unittest.TestCase):
    def setUp(self):
        downloads_poll._last_sweep = 0

    def tearDown(self):
        downloads_poll._last_sweep = 0

    def test_the_sweep_runs_once_an_hour(self):
        cfg = {"downloaderType": "qbittorrent", "qbittorrentUrl": "http://qb"}
        with mock.patch.object(
            downloader,
            "cleanup_claim_tags",
            return_value=["sdl-aaaaaaaa", "sdl-bbbbbbbb"],
        ) as clean:
            self.assertTrue(downloads_poll.claim_cleanup_due(now=1000))
            self.assertEqual(
                downloads_poll.sweep_claim_tags(cfg, now=1000), 2
            )
            self.assertFalse(
                downloads_poll.claim_cleanup_due(
                    now=1000 + downloads_poll.CLEANUP_INTERVAL_MS - 1
                )
            )
            self.assertTrue(
                downloads_poll.claim_cleanup_due(
                    now=1000 + downloads_poll.CLEANUP_INTERVAL_MS
                )
            )
        clean.assert_called_once()

    def test_an_unconfigured_downloader_is_not_asked(self):
        with mock.patch.object(downloader, "cleanup_claim_tags") as clean:
            self.assertEqual(
                downloads_poll.sweep_claim_tags({}, now=2000), 0
            )
        clean.assert_not_called()

    def test_a_deleted_tag_leaves_the_ledger_row_without_a_claim(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        conn = db.connect(db.db_path(tmp.name))
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        downloads.record(
            conn,
            KEY,
            "qbittorrent",
            "magnet:?xt=abc",
            "ABC-002",
            "/downloads/sdl-ABC-002",
            "",
            "",
            "untracked",
            {"claimTag": "sdl-aaaaaaaa"},
        )
        cfg = {
            "downloaderType": "qbittorrent",
            "qbittorrentUrl": "http://qb",
        }
        with mock.patch.object(
            downloader,
            "cleanup_claim_tags",
            return_value=["sdl-aaaaaaaa"],
        ):
            self.assertEqual(
                downloads_poll.sweep_claim_tags(cfg, conn, now=3000), 1
            )
        row = downloads.get(conn, KEY)
        self.assertEqual(row["claim_tag"], "")
