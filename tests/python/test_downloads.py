"""The download ledger, and the push that writes it."""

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
from backend.ops import downloads as downloads_ops  # noqa: E402
from backend.ops import push as push_ops  # noqa: E402
from backend.services import downloader  # noqa: E402
from backend.store import catalog, db, downloads, schema  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"
SCENE = "6f2c8f5e-0000-4000-8000-000000000001"
CFG = {
    "downloaderType": "qbittorrent",
    "qbittorrentUrl": "http://qb:8080",
    "qbittorrentUsername": "u",
    "qbittorrentPassword": "p",
}
MAGNET = (
    "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567"
    "&dn=ABC-002"
)


class PushCtx:
    """The part of Ctx the push handler reads, with a plugin directory."""

    def __init__(self, plugin_dir, config, args):
        self.plugin_dir = plugin_dir
        self._config = config
        self._args = args

    @property
    def config(self):
        return self._config

    def arg(self, key, default=""):
        return self._args.get(key, default)


class DownloadsStoreTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.conn = db.connect(db.db_path(self._tmp.name))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def record(self, status="downloading", **extra):
        return downloads.record(
            self.conn,
            "e:s",
            "qbittorrent",
            "magnet:?xt=abc",
            "ABC-002",
            "/downloads/sdl-ABC-002",
            extra.get("torrent_hash", "abc"),
            extra.get("torrent_id", ""),
            status,
            indexer=extra.get("indexer", ""),
            indexer_type=extra.get("indexer_type", ""),
        )

    def test_the_schema_has_the_ledger(self):
        columns = {
            row[1]
            for row in self.conn.execute("PRAGMA table_info(downloads)")
        }
        self.assertIn("scene_key", columns)
        self.assertIn("torrent_hash", columns)
        self.assertIn("imported_at", columns)

    def test_a_row_round_trips(self):
        row = self.record()
        self.assertEqual(row["scene_key"], "e:s")
        self.assertEqual(row["provider"], "qbittorrent")
        self.assertEqual(row["status"], "downloading")

    def test_the_migration_scrubs_an_indexer_key_from_an_old_source(self):
        # Rows written before the push redacted its ledger entry may still
        # carry a Prowlarr/Jackett key; the upgrade cleans them once.
        downloads.record(
            self.conn,
            "e:s",
            "qbittorrent",
            "http://prowlarr/1/download?apikey=SECRET&file=x.torrent",
            "ABC-002",
            "",
            status="untracked",
        )
        schema._migrate_v46(self.conn)
        self.conn.commit()
        row = downloads.get(self.conn, "e:s")
        self.assertEqual(
            row["source"], "http://prowlarr/1/download?file=x.torrent"
        )

    def test_a_live_row_locks_the_scene(self):
        self.record()
        self.assertIsNotNone(downloads.active(self.conn, "e:s"))

    def test_an_untracked_row_still_locks(self):
        # A push whose identity could not be read is still a download.
        self.record(status="untracked", torrent_hash="")
        self.assertIsNotNone(downloads.active(self.conn, "e:s"))

    def test_a_failed_row_does_not_lock(self):
        self.record(status="error")
        self.assertIsNone(downloads.active(self.conn, "e:s"))

    def test_a_retry_resets_the_previous_attempt(self):
        self.record()
        downloads.update(
            self.conn,
            "e:s",
            {"status": "done", "progress": 1.0, "error": "old"},
        )
        row = self.record(status="downloading")
        self.assertEqual(row["status"], "downloading")
        self.assertEqual(row["progress"], 0)
        self.assertEqual(row["error"], "")

    def test_a_push_records_its_indexer(self):
        row = self.record(indexer="TorrentLeech")
        self.assertEqual(row["indexer"], "TorrentLeech")

    def test_a_push_records_the_indexer_manager(self):
        row = self.record(indexer="TorrentLeech", indexer_type="Prowlarr")
        self.assertEqual(row["indexer_type"], "prowlarr")

    def test_a_retry_clears_the_previous_indexer(self):
        self.record(indexer="TorrentLeech")
        row = self.record(status="downloading")
        self.assertEqual(row["indexer"], "")

    def test_clear_removes_the_row_and_lifts_the_lock(self):
        self.record()
        self.assertEqual(downloads.clear(self.conn, "e:s"), 1)
        self.assertIsNone(downloads.active(self.conn, "e:s"))

    def test_listing_an_empty_scene_key_list_matches_nothing(self):
        self.record()
        self.assertEqual(len(downloads.listing(self.conn)), 1)
        self.assertEqual(downloads.listing(self.conn, []), [])

    def test_listing_narrows_to_the_requested_scenes(self):
        self.record()
        downloads.record(
            self.conn, "e:other", "qbittorrent", "", "", "", "h", "", "done"
        )
        rows = downloads.listing(self.conn, ["e:s"])
        self.assertEqual([row["scene_key"] for row in rows], ["e:s"])

    def test_the_retry_keeps_the_reason_the_importer_relaxes(self):
        self.record(status="done")
        downloads.update(self.conn, "e:s", {"error": "group missing"})

        downloads_ops.import_now(
            self.conn, {"scene_key": "e:s"}, self._tmp.name
        )

        row = downloads.get(self.conn, "e:s")
        self.assertEqual(row["status"], "importing")
        # The importer reads this marker to skip the deleted group instead of
        # failing the same way again.
        self.assertEqual(row["error"], "group missing")

    def test_a_download_only_row_cannot_be_imported_by_hand(self):
        downloads.record(
            self.conn,
            "e:s",
            "qbittorrent",
            "magnet:?xt=abc",
            "ABC-002",
            "/downloads/sdl-ABC-002",
            "abc",
            "",
            "done",
            {"importEnabled": False},
        )
        self.assertEqual(downloads.get(self.conn, "e:s")["import_enabled"], 0)
        with self.assertRaises(PluginError) as caught:
            downloads_ops.import_now(
                self.conn, {"scene_key": "e:s"}, self._tmp.name
            )
        self.assertEqual(caught.exception.code, "downloads.importDisabled")
        self.assertEqual(downloads.get(self.conn, "e:s")["status"], "done")


class PushLedgerTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def run_push(self, args, pushed=None, default_path="/downloads", cfg=None):
        ctx = PushCtx(self.dir, cfg if cfg is not None else CFG, args)
        with mock.patch.object(
            downloader, "default_save_path", return_value=default_path
        ), mock.patch.object(
            downloader,
            "push",
            return_value=pushed if pushed is not None else {"hash": ""},
        ) as push:
            result = push_ops.run(ctx)
        return push, result

    def row(self, scene_key="%s:%s" % (ENDPOINT, SCENE)):
        conn = db.connect(db.db_path(self.dir))
        try:
            return downloads.get(conn, scene_key.lower())
        finally:
            conn.close()

    def scene_args(self, **extra):
        return {
            "endpoint": ENDPOINT,
            "scene_id": SCENE,
            "title": "ABC-002 · Messy Massage",
            "code": "ABC-002",
            "magnet": MAGNET,
            "indexer": "TorrentLeech",
            "indexer_type": "prowlarr",
            **extra,
        }

    def test_a_push_records_the_scene_and_its_identity(self):
        push, result = self.run_push(self.scene_args())
        self.assertTrue(result["tracked"])
        self.assertEqual(result["status"], "downloading")
        row = self.row()
        self.assertEqual(row["provider"], "qbittorrent")
        self.assertEqual(row["status"], "downloading")
        self.assertEqual(
            row["torrent_hash"],
            "0123456789abcdef0123456789abcdef01234567",
        )
        self.assertEqual(row["title"], "ABC-002 · Messy Massage")
        # The result's indexer is the row's provenance, chip included.
        self.assertEqual(row["indexer"], "TorrentLeech")
        self.assertEqual(row["indexer_type"], "prowlarr")

    def test_the_ledger_keeps_the_source_without_the_indexer_key(self):
        link = (
            "http://prowlarr:9696/1/download"
            "?apikey=SECRET&file=ABC-002.torrent"
        )
        push, _result = self.run_push(
            {**self.scene_args(), "magnet": "", "link": link}
        )
        # The downloader needs the key for its own request...
        self.assertEqual(push.call_args[0][1], link)
        # ...but the stored copy cannot leak it.
        row = self.row()
        self.assertNotIn("SECRET", row["source"])
        self.assertIn("file=ABC-002.torrent", row["source"])
        # A .torrent link carries the same indexer as a magnet.
        self.assertEqual(row["indexer"], "TorrentLeech")

    def test_a_policy_is_resolved_written_onto_the_row_and_sent(self):
        import json

        cfg = {
            **CFG,
            "downloadProfiles": json.dumps(
                [
                    {
                        "id": "hentai",
                        "name": "Hentai",
                        "provider": "qbittorrent",
                        "category": "hentai",
                        "tags": "sdl",
                        "sources": [ENDPOINT],
                        "pathFrom": "/dl/hentai",
                        "pathTo": "/media/hentai",
                        "groupIds": ["g1", "g2"],
                        "tagIds": ["t1", "t2"],
                        "sequential": True,
                    }
                ]
            ),
        }
        push, _result = self.run_push(self.scene_args(), cfg=cfg)
        options = push.call_args[0][3]
        self.assertEqual(options["category"], "hentai")
        self.assertIn("sdl", options["tags"])
        self.assertTrue(options["sequential"])
        row = self.row()
        self.assertEqual(row["profile"], "Hentai")
        self.assertEqual(row["path_from"], "/dl/hentai")
        self.assertEqual(json.loads(row["group_id"]), ["g1", "g2"])
        self.assertEqual(json.loads(row["tag_ids"]), ["t1", "t2"])

    def test_a_download_only_policy_records_no_import_half(self):
        import json

        cfg = {
            **CFG,
            "downloadProfiles": json.dumps(
                [
                    {
                        "id": "push",
                        "name": "Push",
                        "provider": "qbittorrent",
                        "sources": [ENDPOINT],
                        "downloadOnly": True,
                        # Even a stale mapping and actions are dropped: the
                        # row's switch is what the poller reads.
                        "pathFrom": "/dl",
                        "pathTo": "/media",
                        "groupIds": ["g1"],
                        "tagIds": ["t1"],
                    }
                ]
            ),
        }
        self.run_push(self.scene_args(), cfg=cfg)
        row = self.row()
        self.assertEqual(row["profile"], "Push")
        self.assertEqual(row["import_enabled"], 0)
        self.assertEqual(row["path_from"], "")
        self.assertEqual(row["path_to"], "")
        self.assertEqual(json.loads(row["group_id"]), [])
        self.assertEqual(json.loads(row["tag_ids"]), [])

    def test_a_transmission_profile_names_its_download_directory(self):
        import json

        cfg = {
            **CFG,
            "downloaderType": "transmission",
            "transmissionUrl": "http://t:9091",
            "downloadProfiles": json.dumps(
                [
                    {
                        "id": "tv",
                        "name": "TV",
                        "provider": "transmission",
                        "sources": [ENDPOINT],
                        "downloadDir": "/dl/tv",
                        "tags": "tv",
                        "startNow": False,
                    }
                ]
            ),
        }
        push, _result = self.run_push(self.scene_args(), cfg=cfg)
        folder = push.call_args[0][2]
        self.assertEqual(folder, os.path.join("/dl/tv", "sdl-ABC-002"))
        options = push.call_args[0][3]
        self.assertEqual(options["labels"], ["tv"])
        self.assertIs(options["startNow"], False)

    def test_a_link_push_carries_a_claim_tag(self):
        # No hash is known yet, so the row is claimed by a short-lived tag.
        push, result = self.run_push(
            {**self.scene_args(), "magnet": "", "link": "http://j/x.torrent"}
        )
        self.assertFalse(result["tracked"])
        options = push.call_args[0][3]
        claim = [tag for tag in options["tags"] if tag.startswith("sdl-")]
        self.assertEqual(len(claim), 1)
        self.assertEqual(self.row()["claim_tag"], claim[0])

    def test_qbittorrent_gets_no_save_path_its_category_decides(self):
        # autoTMM is always on: the category (or qB's default) chooses the
        # path, so the push names no folder and the row records none until the
        # poll reads the torrent's content path.
        push, _result = self.run_push(self.scene_args())
        self.assertEqual(push.call_args[0][2], "")
        self.assertEqual(self.row()["save_path"], "")

    def test_transmission_keeps_the_per_scene_folder(self):
        ctx = PushCtx(
            self.dir,
            {
                **CFG,
                "downloaderType": "transmission",
                "transmissionUrl": "http://t:9091/",
            },
            self.scene_args(),
        )
        with mock.patch.object(
            downloader, "default_save_path", return_value="/downloads"
        ), mock.patch.object(
            downloader, "push", return_value={"hash": "abc"}
        ) as push:
            push_ops.run(ctx)
        folder = push.call_args[0][2]
        self.assertEqual(folder, os.path.join("/downloads", "sdl-ABC-002"))
        self.assertEqual(self.row()["save_path"], folder)

    def test_a_second_push_for_the_same_scene_is_refused(self):
        self.run_push(self.scene_args())
        with self.assertRaises(PluginError) as caught:
            self.run_push(self.scene_args())
        self.assertEqual(caught.exception.code, "push.alreadyDownloading")

    def test_a_failed_download_may_be_retried_and_overwrites_the_row(self):
        self.run_push(self.scene_args())
        conn = db.connect(db.db_path(self.dir))
        try:
            key = ("%s:%s" % (ENDPOINT, SCENE)).lower()
            downloads.update(conn, key, {"status": "error"})
        finally:
            conn.close()
        _push, result = self.run_push(self.scene_args())
        self.assertEqual(result["status"], "downloading")

    def test_a_link_without_a_hash_is_untracked(self):
        _push, result = self.run_push(
            self.scene_args(magnet="", link="http://jackett/dl/x.torrent"),
            pushed={},
        )
        self.assertFalse(result["tracked"])
        self.assertEqual(result["status"], "untracked")
        self.assertEqual(self.row()["status"], "untracked")

    def test_a_push_without_a_scene_writes_no_row(self):
        _push, result = self.run_push(
            {"magnet": MAGNET, "title": "nothing"}
        )
        self.assertEqual(result["status"], "downloading")
        conn = db.connect(db.db_path(self.dir))
        try:
            schema.ensure_schema(conn)
            self.assertEqual(downloads.listing(conn), [])
        finally:
            conn.close()

    def test_no_default_path_still_pushes_without_a_folder(self):
        push, _result = self.run_push(self.scene_args(), default_path="")
        self.assertEqual(push.call_args[0][2], "")

    def test_the_client_s_own_hash_wins(self):
        _push, result = self.run_push(
            self.scene_args(), pushed={"hash": "providerhash"}
        )
        self.assertEqual(result["torrent_hash"], "providerhash")


class LedgerListingTest(unittest.TestCase):
    """The page's read joins each row to its scene's cover."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def test_a_row_carries_the_scene_s_cover(self):
        catalog.upsert(
            self.conn,
            {
                "endpoint": ENDPOINT,
                "scenes": [
                    {
                        "id": SCENE,
                        "title": "A scene",
                        "images": ["https://img.test/a.jpg"],
                    }
                ],
            },
            self.dir,
        )
        downloads.record(
            self.conn,
            ENDPOINT + ":" + SCENE,
            "qbittorrent",
            "magnet:?xt=abc",
            "A scene",
            "/downloads/sdl-A",
            "h1",
            "",
            "downloading",
        )
        rows = downloads_ops.list_rows(self.conn, {}, self.dir)["downloads"]
        self.assertEqual(rows[0]["cover"], "https://img.test/a.jpg")
        self.assertIn("cover_local", rows[0])

    def test_a_scene_the_catalog_lost_has_no_cover(self):
        downloads.record(
            self.conn,
            "https://box.test/graphql:gone",
            "qbittorrent",
            "magnet:?xt=abc",
            "Gone",
            "/downloads/sdl-Gone",
            "h1",
            "",
            "downloading",
        )
        rows = downloads_ops.list_rows(self.conn, {}, self.dir)["downloads"]
        self.assertEqual(rows[0]["cover"], "")


    def seed(
        self,
        scene_id,
        *,
        status="downloading",
        error="",
        title="",
        code="",
        endpoint=ENDPOINT,
        added_at=1000,
        import_enabled=1,
        warnings="",
        provider="qbittorrent",
    ):
        catalog.upsert(
            self.conn,
            {
                "endpoint": endpoint,
                "scenes": [
                    {
                        "id": scene_id,
                        "title": title,
                        "code": code,
                        "images": [],
                    }
                ],
            },
            self.dir,
        )
        key = endpoint + ":" + scene_id
        downloads.record(
            self.conn,
            key,
            provider,
            "magnet:?xt=abc",
            title,
            "/downloads/sdl-x",
            "h" + scene_id,
            "",
            status,
        )
        downloads.update(
            self.conn,
            key,
            {
                "error": error,
                "warnings": warnings,
                "import_enabled": import_enabled,
            },
        )
        self.conn.execute(
            "UPDATE downloads SET added_at=? WHERE scene_key=?", (added_at, key)
        )
        self.conn.commit()
        return key

    def test_each_row_carries_its_group(self):
        self.seed("a", status="downloading", title="A")
        self.seed("b", status="imported", title="B")
        self.seed("c", status="done", error="no match", title="C")
        self.seed("d", status="upgrading", title="D")
        result = downloads_ops.list_rows(self.conn, {}, self.dir)
        self.assertEqual(
            [row["group"] for row in result["downloads"]],
            ["active", "completed", "attention", "active"],
        )
        self.assertEqual(result["total"], 4)

    def test_status_filter_keeps_only_matching_rows(self):
        self.seed("a", status="downloading", title="A")
        self.seed("b", status="done", error="no match", title="B")
        result = downloads_ops.list_rows(
            self.conn, {"status": ["attention"]}, self.dir
        )
        self.assertEqual([row["title"] for row in result["downloads"]], ["B"])
        self.assertEqual(result["total"], 1)

    def test_search_matches_title_scene_title_and_code(self):
        self.seed("a", title="Release A", code="ABC-123")
        self.seed("b", title="Release B", code="XYZ-999", status="imported")
        self.assertEqual(
            [
                row["title"]
                for row in downloads_ops.list_rows(
                    self.conn, {"q": "abc"}, self.dir
                )["downloads"]
            ],
            ["Release A"],
        )
        self.assertEqual(
            len(
                downloads_ops.list_rows(self.conn, {"q": "release"}, self.dir)[
                    "downloads"
                ]
            ),
            2,
        )
        self.assertEqual(
            downloads_ops.list_rows(self.conn, {"q": "zzz"}, self.dir)["total"],
            0,
        )

    def test_search_matches_the_scene_id(self):
        self.seed("scene-uuid-a", title="Release A")
        self.seed("scene-uuid-b", title="Release B")
        result = downloads_ops.list_rows(
            self.conn, {"q": "SCENE-UUID-A"}, self.dir
        )
        self.assertEqual([row["title"] for row in result["downloads"]], ["Release A"])
        self.assertEqual(result["total"], 1)

    def test_source_filter_uses_the_row_s_endpoint(self):
        self.seed("a", title="A", endpoint=ENDPOINT)
        self.seed(
            "b", title="B", endpoint="https://other.test/graphql"
        )
        result = downloads_ops.list_rows(
            self.conn, {"source": ENDPOINT.lower()}, self.dir
        )
        self.assertEqual([row["title"] for row in result["downloads"]], ["A"])

    def test_downloader_filter_and_its_options(self):
        self.seed("a", title="A")
        self.seed("b", title="B", provider="whisparr")
        result = downloads_ops.list_rows(
            self.conn, {"downloader": "whisparr"}, self.dir
        )
        self.assertEqual([row["title"] for row in result["downloads"]], ["B"])
        self.assertEqual(result["total"], 1)
        self.assertEqual(result["downloaders"], ["qbittorrent", "whisparr"])

    def test_paging_and_sort(self):
        self.seed("a", title="Old", added_at=1000)
        self.seed("b", title="Middle", added_at=2000)
        self.seed("c", title="New", added_at=3000)
        page1 = downloads_ops.list_rows(
            self.conn, {"sort": "date", "dir": "desc", "page": 1, "per": 1}, self.dir
        )
        self.assertEqual([row["title"] for row in page1["downloads"]], ["New"])
        self.assertEqual(page1["total"], 3)
        page2 = downloads_ops.list_rows(
            self.conn, {"sort": "date", "dir": "desc", "page": 2, "per": 1}, self.dir
        )
        self.assertEqual([row["title"] for row in page2["downloads"]], ["Middle"])
        by_title = downloads_ops.list_rows(
            self.conn, {"sort": "title", "dir": "asc", "page": 1, "per": 3}, self.dir
        )
        self.assertEqual(
            [row["title"] for row in by_title["downloads"]],
            ["Middle", "New", "Old"],
        )

    def test_an_empty_scene_key_read_returns_no_rows(self):
        self.seed("a", title="A")
        result = downloads_ops.list_rows(
            self.conn, {"scene_keys": []}, self.dir
        )
        self.assertEqual(result["downloads"], [])

    def test_the_scene_key_read_returns_the_whole_row(self):
        key = self.seed("a", title="A")
        result = downloads_ops.list_rows(
            self.conn, {"scene_keys": [key]}, self.dir
        )
        self.assertEqual(len(result["downloads"]), 1)
        self.assertEqual(result["downloads"][0]["title"], "A")
        self.assertEqual(result["downloads"][0]["group"], "active")


class HashParseTest(unittest.TestCase):
    def test_hex(self):
        self.assertEqual(
            downloader.torrent_hash_from_source(MAGNET),
            "0123456789abcdef0123456789abcdef01234567",
        )

    def test_base32(self):
        # "abcdefghijklmnopqrstuvwxyz234567" decodes to the same 20 bytes.
        source = "magnet:?xt=urn:btih:ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        self.assertEqual(
            downloader.torrent_hash_from_source(source),
            "00443214c74254b635cf84653a56d7c675be77df",
        )

    def test_a_torrent_url_names_no_hash(self):
        self.assertEqual(
            downloader.torrent_hash_from_source("http://x/y.torrent"), ""
        )
