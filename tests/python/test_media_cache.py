"""The shot and trailer pools: migration, budget, failure record and clear."""

import hashlib
import json
import os
import tempfile
import unittest
import urllib.request
from unittest import mock

from backend.services import images as image_service
from backend.services import scrapers
from backend.store import db, schema
from backend.store.cache import images as image_store
from backend.store.cache import pool, shot_cache, trailers


class MediaCacheTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        from .scraper_rules import install_rules

        install_rules(self.dir)
        scrapers.set_config({})

    def asset(self, rel_path):
        return os.path.join(self.dir, "assets", rel_path)

    def write(self, rel_path, data=b"x"):
        path = self.asset(rel_path)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as handle:
            handle.write(data)
        return path

    def escaping_row(self, size=1):
        """An `image_files` row whose path leaves assets/, and the file it names."""
        outside = self.write("../outside.txt", b"keep")
        with self.conn:
            self.conn.execute(
                "INSERT INTO image_files(source_url, rel_path, content_type,"
                " bytes, status) VALUES('https://img.test/x.jpg',"
                " '../outside.txt', 'image/jpeg', ?, 'ok')",
                (size,),
            )
        return outside

    @staticmethod
    def fake_download(data):
        """A `_download` stand-in that writes `data` to the part and answers."""

        def fake(_url, part, _headers=None, _max_bytes=0, _on_progress=None):
            os.makedirs(os.path.dirname(part), exist_ok=True)
            with open(part, "wb") as handle:
                handle.write(data)
            return len(data), len(data)

        return fake

    def test_the_shot_pool_downloads_once_then_serves_the_ledger(self):
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ) as fetch:
            first = shot_cache.localize(
                self.conn,
                {"cache_mb": 16},
                self.dir,
                ["https://pics.test/a.jpg"],
            )
        self.assertEqual(fetch.call_count, 1)
        rel_path = first["files"]["https://pics.test/a.jpg"]
        self.assertTrue(os.path.exists(self.asset(rel_path)))
        self.assertTrue(rel_path.startswith("cache/shots/"))

        with mock.patch.object(
            image_service,
            "image_fetch",
            side_effect=AssertionError("must not fetch"),
        ):
            second = shot_cache.localize(
                self.conn,
                {"cache_mb": 16},
                self.dir,
                ["https://pics.test/a.jpg"],
            )
        self.assertEqual(second["files"], first["files"])

    def test_a_repeated_url_in_the_batch_is_fetched_once(self):
        url = "https://pics.test/a.jpg"
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ) as fetch:
            result = shot_cache.localize(
                self.conn,
                {"cache_mb": 16},
                self.dir,
                [url, url],
            )
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(list(result["files"]), [url])

    def test_the_shot_pool_trims_to_its_own_budget(self):
        self.write("cache/shots/big.jpg")
        with self.conn:
            self.conn.execute(
                "INSERT INTO shot_files(source_url, rel_path, bytes, status)"
                " VALUES('https://pics.test/big.jpg',"
                " 'cache/shots/big.jpg', ?, 'ok')",
                (20 * 1024 * 1024,),
            )
        shot_cache.localize(self.conn, {"cache_mb": 16}, self.dir, [])
        self.assertEqual(
            self.conn.execute("SELECT COUNT(*) FROM shot_files").fetchone()[0],
            0,
        )
        self.assertFalse(os.path.exists(self.asset("cache/shots/big.jpg")))

    def test_the_shot_pool_stats_and_clear(self):
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ):
            shot_cache.localize(
                self.conn,
                {"cache_mb": 64},
                self.dir,
                ["https://pics.test/a.jpg"],
            )
        stats = shot_cache.stats(self.conn, 64)
        self.assertEqual(stats["files"], 1)
        self.assertEqual(stats["budget_bytes"], 64 * 1024 * 1024)
        removed = shot_cache.clear(self.conn, self.dir)
        self.assertEqual(removed, 1)
        self.assertEqual(shot_cache.stats(self.conn, 64)["files"], 0)

    def test_an_asset_path_must_stay_under_assets(self):
        root = image_service.asset_root(self.dir)
        self.assertTrue(pool.asset_path(self.dir, "cache/images/a.jpg"))
        self.assertEqual(pool.asset_path(self.dir, "../outside.txt"), "")
        self.assertEqual(pool.asset_path(self.dir, "/etc/passwd"), "")
        self.assertEqual(pool.asset_path_in(root, ""), "")
        self.assertEqual(pool.asset_path_in(root, "."), "")
        if os.name == "nt":
            self.assertEqual(
                pool.asset_path(self.dir, "C:\\Windows\\win.ini"), ""
            )

    def test_present_paths_checks_the_cache_folder(self):
        root = os.path.join(self.dir, "assets")
        for index in range(70):
            self.write("cache/{}.jpg".format(index))
        rel_paths = ["cache/{}.jpg".format(index) for index in range(70)]
        # A single path takes the stat branch.
        self.assertEqual(
            pool.present_paths(root, ["cache/1.jpg", "cache/missing.jpg"]),
            {"cache/1.jpg"},
        )
        # A page-sized batch takes the directory scan.
        self.assertEqual(
            pool.present_paths(root, rel_paths + ["cache/missing.jpg"]),
            set(rel_paths),
        )

    def test_the_clear_does_not_unlink_outside_the_cache(self):
        # A restored ledger can carry any string in `rel_path`; cleanup must
        # never follow it out of `assets/`.
        outside = self.escaping_row()
        self.assertEqual(image_store.clear(self.conn, self.dir), 1)
        self.assertTrue(os.path.exists(outside))
        self.assertEqual(
            self.conn.execute(
                "SELECT COUNT(*) FROM image_files"
            ).fetchone()[0],
            0,
        )

    def test_the_trim_does_not_evict_outside_the_cache(self):
        outside = self.escaping_row(20 * 1024 * 1024)
        image_store.POOL.trim(self.conn, self.dir, 16 * 1024 * 1024)
        self.assertTrue(os.path.exists(outside))
        self.assertEqual(
            self.conn.execute(
                "SELECT COUNT(*) FROM image_files"
            ).fetchone()[0],
            0,
        )

    def test_a_read_drops_a_path_outside_the_cache(self):
        self.escaping_row()
        root = image_service.asset_root(self.dir)
        live = pool.present_paths(root, ["../outside.txt"])
        self.assertEqual(live, set())
        # A read hides the row, it does not delete it; reconcile owns that.
        self.assertEqual(
            self.conn.execute(
                "SELECT COUNT(*) FROM image_files"
            ).fetchone()[0],
            1,
        )

    def test_an_item_is_resolved_from_the_store(self):
        # The op accepts rows, not URLs: the image fetched is the one the
        # store holds for that id.
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, cover_url)"
                " VALUES('e', 's1', 'https://img.test/cover.jpg')"
            )
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ) as fetch:
            result = image_store.ensure(
                self.conn,
                {"items": [{"kind": "cover", "endpoint": "e", "id": "s1"}]},
                self.dir,
            )
        self.assertEqual(list(result["files"]), ["https://img.test/cover.jpg"])
        self.assertEqual(fetch.call_args[0][0], "https://img.test/cover.jpg")

    def test_an_item_for_an_unknown_row_fetches_nothing(self):
        with mock.patch.object(
            image_service,
            "image_fetch",
            side_effect=AssertionError("must not fetch"),
        ):
            result = image_store.ensure(
                self.conn,
                {
                    "items": [
                        {"kind": "cover", "endpoint": "e", "id": "missing"},
                        {
                            "kind": "performer",
                            "endpoint": "e",
                            "id": "missing",
                        },
                        "junk",
                    ]
                },
                self.dir,
            )
        self.assertEqual(result["files"], {})

    def test_an_icon_must_belong_to_the_scene(self):
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', ?)",
                (
                    '[{"url": "https://site.test/a",'
                    ' "icon": "https://icon.test/a.ico"}]',
                ),
            )
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/png", "png"),
        ) as fetch:
            stored = image_store.ensure(
                self.conn,
                {
                    "items": [
                        {
                            "kind": "icon",
                            "endpoint": "e",
                            "id": "s1",
                            "url": "https://icon.test/a.ico",
                        }
                    ]
                },
                self.dir,
            )
            other = image_store.ensure(
                self.conn,
                {
                    "items": [
                        {
                            "kind": "icon",
                            "endpoint": "e",
                            "id": "s1",
                            "url": "http://169.254.169.254/latest",
                        }
                    ]
                },
                self.dir,
            )
        self.assertEqual(list(stored["files"]), ["https://icon.test/a.ico"])
        self.assertEqual(other["files"], {})
        self.assertEqual(fetch.call_count, 1)

    def test_the_shot_op_resolves_the_stored_gallery(self):
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, shots_json)"
                " VALUES('e', 's1', ?)",
                ('["https://pics.test/1.jpg", "https://pics.test/2.jpg"]',),
            )
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ) as fetch:
            result = shot_cache.ensure(
                self.conn,
                {"endpoint": "e", "scene_id": "s1", "cache_mb": 16},
                self.dir,
            )
        self.assertEqual(
            sorted(result["files"]),
            ["https://pics.test/1.jpg", "https://pics.test/2.jpg"],
        )
        self.assertEqual(fetch.call_count, 2)

    def test_the_shot_op_walks_a_long_gallery_in_batches(self):
        urls = ["https://pics.test/{}.jpg".format(index) for index in range(25)]
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, shots_json)"
                " VALUES('e', 's1', ?)",
                (json.dumps(urls),),
            )
        chunks = []

        def fake(_conn, _plugin_dir, chunk, *_args, **_kwargs):
            chunks.append(len(chunk))
            return {}, {}, 0

        with mock.patch.object(shot_cache.POOL, "localize", side_effect=fake):
            shot_cache.ensure(
                self.conn,
                {"endpoint": "e", "scene_id": "s1", "cache_mb": 16},
                self.dir,
            )
        self.assertEqual(chunks, [20, 5])

    def test_a_performer_and_studio_portrait_resolve(self):
        endpoint = "https://box.test/graphql"
        with self.conn:
            self.conn.execute(
                "INSERT INTO box_performers"
                "(endpoint, box_performer_id, image)"
                " VALUES(?, 'p1', '/images/p.jpg')",
                (endpoint,),
            )
            self.conn.execute(
                "INSERT INTO box_studios(endpoint, box_studio_id, image)"
                " VALUES(?, 'st1', 'https://img.test/st.jpg')",
                (endpoint,),
            )
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ):
            result = image_store.ensure(
                self.conn,
                {
                    "items": [
                        {
                            "kind": "performer",
                            "endpoint": endpoint,
                            "id": "p1",
                        },
                        {"kind": "studio", "endpoint": endpoint, "id": "st1"},
                    ]
                },
                self.dir,
            )
        # A relative stored portrait is fetched from the source's own host.
        self.assertEqual(
            sorted(result["files"]),
            ["https://box.test/images/p.jpg", "https://img.test/st.jpg"],
        )

    def test_a_scene_image_must_be_stored_on_the_scene(self):
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, images_json)"
                " VALUES('e', 's1', ?)",
                ('["https://img.test/1.jpg", "https://img.test/2.jpg"]',),
            )
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(b"x", "image/jpeg", "jpg"),
        ) as fetch:
            stored = image_store.ensure(
                self.conn,
                {
                    "items": [
                        {
                            "kind": "image",
                            "endpoint": "e",
                            "id": "s1",
                            "url": "https://img.test/2.jpg",
                        }
                    ]
                },
                self.dir,
            )
            other = image_store.ensure(
                self.conn,
                {
                    "items": [
                        {
                            "kind": "image",
                            "endpoint": "e",
                            "id": "s1",
                            "url": "http://169.254.169.254/latest",
                        }
                    ]
                },
                self.dir,
            )
        self.assertEqual(list(stored["files"]), ["https://img.test/2.jpg"])
        self.assertEqual(other["files"], {})
        self.assertEqual(fetch.call_count, 1)

    def test_the_trailer_lookup_drops_an_escaping_path(self):
        outside = self.write("../outside.txt", b"keep")
        with self.conn:
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " status) VALUES('https://cc.test/p.mp4', '../outside.txt',"
                " 1, 'ok')"
            )
        self.assertEqual(
            trailers.lookup(self.conn, self.dir, "https://cc.test/p.mp4"), ""
        )
        self.assertTrue(os.path.exists(outside))
        self.assertEqual(
            self.conn.execute(
                "SELECT COUNT(*) FROM trailer_files"
            ).fetchone()[0],
            0,
        )

    def test_the_trailer_failure_is_kept_for_an_hour(self):
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', '[]')"
            )
        url = "https://cc3001.dmm.co.jp/litevideo/p.mp4"
        payload = {"endpoint": "e", "scene_id": "s1", "url": url}
        with mock.patch.object(
            trailers, "_download", side_effect=ValueError("gone")
        ) as download:
            first = trailers.download(self.conn, payload, self.dir)
            second = trailers.download(self.conn, payload, self.dir)
        self.assertEqual(first["status"], "error")
        self.assertEqual(second["status"], "error")
        self.assertEqual(download.call_count, 1)
        stats = trailers.stats(self.conn, 16)
        self.assertEqual(stats["failed"], 1)
        # The lookup reads the same record without downloading.
        self.assertEqual(
            trailers.ensure(self.conn, payload, self.dir)["status"], "error"
        )

    def test_the_trailer_download_uses_the_default_cap(self):
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', ?)",
                ('[{"url": "https://www.kink.com/shoot/106505"}]',),
            )
        url = (
            "https://cdnp.kink.com/imagedb/106505/trailer/"
            "106505_trailer_high.mp4"
        )
        payload = {"endpoint": "e", "scene_id": "s1", "url": url}

        def fake(url_arg, part, extra_headers, max_bytes, on_progress):
            os.makedirs(os.path.dirname(part), exist_ok=True)
            with open(part, "wb") as handle:
                handle.write(b"fake-mp4")
            return 8, 8

        with mock.patch.object(
            trailers, "_download", side_effect=fake
        ) as download:
            result = trailers.download(self.conn, payload, self.dir)

        self.assertEqual(result["status"], "ok")
        called = download.call_args[0]
        self.assertEqual(called[0], url)
        self.assertEqual(called[2], {"Referer": "https://www.kink.com/"})
        self.assertEqual(called[3], trailers.MAX_TRAILER_BYTES)

    def test_a_short_body_is_an_error_not_a_file(self):
        url = "https://cdn.test/short.mp4"
        payload = {"endpoint": "e", "scene_id": "s1", "url": url}
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', '[]')"
            )

        class Response:
            headers = {
                "Content-Type": "video/mp4",
                "Content-Length": "6",
            }

            def __enter__(self):
                self.body = b"abc"
                return self

            def __exit__(self, *_args):
                return False

            def read(self, _size=-1):
                body, self.body = self.body, b""
                return body

        with mock.patch.object(
            trailers, "_resolve", return_value=(url, {"headers": {}})
        ), mock.patch.object(
            urllib.request, "urlopen", return_value=Response()
        ):
            result = trailers.download(self.conn, payload, self.dir)

        self.assertEqual(result["status"], "error")
        self.assertIn("incomplete", result["error"])
        self.assertEqual(trailers.lookup(self.conn, self.dir, url), "")
        part = hashlib.sha1(url.encode("utf-8")).hexdigest() + ".mp4.part"
        self.assertTrue(os.path.exists(self.asset("cache/trailers/" + part)))

    def test_a_retry_resumes_from_the_partial_file(self):
        url = "https://cdn.test/resume.mp4"
        payload = {"endpoint": "e", "scene_id": "s1", "url": url}
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', '[]')"
            )

        def response(body, headers, status=200):
            class Fake:
                def __init__(self):
                    self.body = body
                    self.headers = headers
                    self.status = status

                def __enter__(self):
                    return self

                def __exit__(self, *_args):
                    return False

                def read(self, _size=-1):
                    chunk, self.body = self.body, b""
                    return chunk

            return Fake()

        short = response(b"abc", {"Content-Type": "video/mp4", "Content-Length": "6"})
        with mock.patch.object(
            trailers, "_resolve", return_value=(url, {"headers": {}})
        ), mock.patch.object(urllib.request, "urlopen", return_value=short):
            first = trailers.download(self.conn, payload, self.dir)
        self.assertEqual(first["status"], "error")

        # A forced lookup ignores the error backoff the failure just wrote.
        with mock.patch.object(
            trailers, "_resolve", return_value=(url, {"headers": {}})
        ):
            forced = trailers.ensure(
                self.conn,
                {**payload, "force": True},
                self.dir,
            )
        self.assertEqual(forced["status"], "ready")

        sent = []

        def answer(request, timeout=None):
            sent.append(request)
            return response(
                b"def",
                {
                    "Content-Type": "video/mp4",
                    "Content-Range": "bytes 3-5/6",
                },
                status=206,
            )

        with mock.patch.object(
            trailers, "_resolve", return_value=(url, {"headers": {}})
        ), mock.patch.object(urllib.request, "urlopen", side_effect=answer):
            second = trailers.download(
                self.conn, {**payload, "force": True}, self.dir
            )

        self.assertEqual(second["status"], "ok")
        self.assertEqual(sent[0].get_header("Range"), "bytes=3-")
        name = hashlib.sha1(url.encode("utf-8")).hexdigest() + ".mp4"
        with open(self.asset("cache/trailers/" + name), "rb") as handle:
            self.assertEqual(handle.read(), b"abcdef")

    def test_the_lookup_reports_a_download_in_flight(self):
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', '[]')"
            )
        url = "https://cc3001.dmm.co.jp/litevideo/p.mp4"
        now = db.now_ms()
        with self.conn:
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " total_bytes, status, fetched_at, accessed_at)"
                " VALUES(?, '', ?, ?, 'downloading', ?, ?)",
                (url, 5 * 1024 * 1024, 20 * 1024 * 1024, now, now),
            )
        result = trailers.ensure(
            self.conn,
            {"endpoint": "e", "scene_id": "s1", "url": url},
            self.dir,
        )
        self.assertEqual(result["status"], "downloading")
        self.assertEqual(result["bytes"], 5 * 1024 * 1024)
        self.assertEqual(result["total"], 20 * 1024 * 1024)
        # A second download refuses to start while the row is fresh.
        refused = trailers.download(
            self.conn,
            {"endpoint": "e", "scene_id": "s1", "url": url},
            self.dir,
        )
        self.assertEqual(refused["status"], "downloading")

    class _Stash:
        """A job queue with the answers these tests need."""

        def __init__(self, jobs=None, fail=False):
            self.jobs = jobs or []
            self.fail = fail
            self.reads = 0

        def job_queue(self):
            self.reads += 1
            if self.fail:
                raise RuntimeError("stash is busy")
            return self.jobs

    def _stale_row(self, url, age_ms=10000):
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', '[]')"
            )
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " total_bytes, status, fetched_at, accessed_at)"
                " VALUES(?, '', 5, 20, 'downloading', ?, ?)",
                (url, db.now_ms() - age_ms, db.now_ms() - age_ms),
            )

    def test_a_stopped_download_returns_to_ready(self):
        url = "https://cc3001.dmm.co.jp/litevideo/p.mp4"
        self._stale_row(url)
        stash = self._Stash([])

        result = trailers.ensure(
            self.conn,
            {"endpoint": "e", "scene_id": "s1", "url": url},
            self.dir,
            stash,
        )

        self.assertEqual(result["status"], "ready")
        # The dead row is gone, so the next play starts a fresh task.
        self.assertEqual(
            self.conn.execute(
                "SELECT COUNT(*) FROM trailer_files WHERE source_url=?",
                (url,),
            ).fetchone()[0],
            0,
        )

    def test_a_stale_row_with_a_running_task_stays_downloading(self):
        url = "https://cc3001.dmm.co.jp/litevideo/p.mp4"
        self._stale_row(url)
        stash = self._Stash(
            [{"description": "Running plugin task: Trailer"}]
        )

        result = trailers.ensure(
            self.conn,
            {"endpoint": "e", "scene_id": "s1", "url": url},
            self.dir,
            stash,
        )

        self.assertEqual(result["status"], "downloading")
        self.assertEqual(stash.reads, 1)

    def test_an_unreadable_queue_keeps_the_progress(self):
        url = "https://cc3001.dmm.co.jp/litevideo/p.mp4"
        self._stale_row(url)
        stash = self._Stash(fail=True)

        result = trailers.ensure(
            self.conn,
            {"endpoint": "e", "scene_id": "s1", "url": url},
            self.dir,
            stash,
        )

        self.assertEqual(result["status"], "downloading")

    def test_a_fresh_row_does_not_read_the_queue(self):
        url = "https://cc3001.dmm.co.jp/litevideo/p.mp4"
        self._stale_row(url, age_ms=0)
        stash = self._Stash([])

        result = trailers.ensure(
            self.conn,
            {"endpoint": "e", "scene_id": "s1", "url": url},
            self.dir,
            stash,
        )

        self.assertEqual(result["status"], "downloading")
        self.assertEqual(stash.reads, 0)

    def test_the_download_reports_bytes_and_the_declared_total(self):
        class Response:
            headers = {
                "Content-Type": "video/mp4",
                "Content-Length": "3",
            }

            def __enter__(self):
                self.body = b"abc"
                return self

            def __exit__(self, *_args):
                return False

            def read(self, _size=-1):
                body, self.body = self.body, b""
                return body

        part = os.path.join(self.dir, "part.mp4")
        seen = []
        with mock.patch.object(
            urllib.request, "urlopen", return_value=Response()
        ):
            size, total = trailers._download(
                "https://cc3001.dmm.co.jp/litevideo/p.mp4",
                part,
                on_progress=lambda done, declared: seen.append(
                    (done, declared)
                ),
            )
        self.assertEqual((size, total), (3, 3))
        self.assertEqual(seen, [(3, 3)])
        with open(part, "rb") as handle:
            self.assertEqual(handle.read(), b"abc")

    def test_the_trailer_pool_budget_and_clear(self):
        self.write("cache/trailers/p.mp4")
        with self.conn:
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " status) VALUES('https://cc3001.dmm.co.jp/p.mp4',"
                " 'cache/trailers/p.mp4', ?, 'ok')",
                (20 * 1024 * 1024,),
            )
        trailers.POOL.trim(self.conn, self.dir, 16 * 1024 * 1024)
        self.assertEqual(trailers.stats(self.conn, 16)["files"], 0)
        self.assertFalse(os.path.exists(self.asset("cache/trailers/p.mp4")))

        self.write("cache/trailers/q.mp4")
        with self.conn:
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " status) VALUES('https://cc3001.dmm.co.jp/q.mp4',"
                " 'cache/trailers/q.mp4', 1, 'ok')"
            )
        self.assertEqual(trailers.clear(self.conn, self.dir), 1)
        self.assertEqual(trailers.stats(self.conn, 16)["files"], 0)

    def test_a_downloading_row_survives_a_trim(self):
        # The trim may only evict ok rows: a download in flight has no file
        # and keeps its progress in `bytes`, and an error row carries the
        # one-hour backoff. Both used to be deleted when they were the oldest.
        self.write("cache/trailers/ok.mp4")
        with self.conn:
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " status, accessed_at) VALUES('https://qb.test/ok.mp4',"
                " 'cache/trailers/ok.mp4', ?, 'ok', ?)",
                (20 * 1024 * 1024, db.now_ms()),
            )
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " status, accessed_at) VALUES('https://qb.test/live.mp4',"
                " '', ?, 'downloading', ?)",
                (5 * 1024 * 1024, 1),
            )
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " status, accessed_at) VALUES('https://qb.test/bad.mp4',"
                " '', 0, 'error', ?)",
                (1,),
            )

        trailers.POOL.trim(self.conn, self.dir, 16 * 1024 * 1024)

        rows = {
            row[0]: row[1]
            for row in self.conn.execute(
                "SELECT source_url, status FROM trailer_files"
            )
        }
        self.assertNotIn("https://qb.test/ok.mp4", rows)
        self.assertEqual(rows.get("https://qb.test/live.mp4"), "downloading")
        self.assertEqual(rows.get("https://qb.test/bad.mp4"), "error")
        self.assertFalse(os.path.exists(self.asset("cache/trailers/ok.mp4")))

    def test_a_trailer_larger_than_the_budget_is_kept(self):
        # One preview can outgrow the whole pool (Kink's legacy high file).
        # Evicting it seconds after writing it would answer ok with a dead
        # path and make the next open download it again.
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', '[]')"
            )
        url = "https://cc3001.dmm.co.jp/litevideo/big.mp4"
        payload = {
            "endpoint": "e",
            "scene_id": "s1",
            "url": url,
            "cache_mb": 16,
        }
        big = b"x" * (20 * 1024 * 1024)
        with mock.patch.object(
            trailers, "_download", side_effect=self.fake_download(big)
        ):
            result = trailers.download(self.conn, payload, self.dir)

        self.assertEqual(result["status"], "ok")
        self.assertTrue(result["url"].startswith("/plugin/"))
        rel_path = result["url"].split("/assets/", 1)[1]
        self.assertTrue(os.path.exists(self.asset(rel_path)))
        self.assertEqual(trailers.stats(self.conn, 16)["files"], 1)
        # The next lookup serves it rather than starting another transfer.
        self.assertEqual(
            trailers.ensure(self.conn, payload, self.dir)["status"], "ok"
        )

    def test_a_new_download_evicts_the_older_rows_but_not_itself(self):
        self.write("cache/trailers/old.mp4")
        with self.conn:
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " status, accessed_at) VALUES"
                " ('https://cc3001.dmm.co.jp/old.mp4',"
                " 'cache/trailers/old.mp4', ?, 'ok', 1)",
                (20 * 1024 * 1024,),
            )
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', '[]')"
            )
        url = "https://cc3001.dmm.co.jp/new.mp4"
        with mock.patch.object(
            trailers,
            "_download",
            side_effect=self.fake_download(b"y" * (20 * 1024 * 1024)),
        ):
            result = trailers.download(
                self.conn,
                {
                    "endpoint": "e",
                    "scene_id": "s1",
                    "url": url,
                    "cache_mb": 16,
                },
                self.dir,
            )

        self.assertEqual(result["status"], "ok")
        rows = {
            row[0]: row[1]
            for row in self.conn.execute(
                "SELECT source_url, status FROM trailer_files"
            )
        }
        self.assertNotIn("https://cc3001.dmm.co.jp/old.mp4", rows)
        self.assertEqual(rows.get(url), "ok")

    def test_the_trim_is_committed_with_the_new_row(self):
        # The trailer task closes its connection straight after `download`;
        # a trim left in the open transaction was rolled back on close, so
        # the evicted row survived as 'ok' while its file was already gone.
        self.write("cache/trailers/old.mp4")
        with self.conn:
            self.conn.execute(
                "INSERT INTO trailer_files(source_url, rel_path, bytes,"
                " status, accessed_at) VALUES"
                " ('https://cc3001.dmm.co.jp/old.mp4',"
                " 'cache/trailers/old.mp4', ?, 'ok', 1)",
                (20 * 1024 * 1024,),
            )
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', '[]')"
            )
        url = "https://cc3001.dmm.co.jp/new.mp4"
        with mock.patch.object(
            trailers,
            "_download",
            side_effect=self.fake_download(b"y" * (20 * 1024 * 1024)),
        ):
            trailers.download(
                self.conn,
                {
                    "endpoint": "e",
                    "scene_id": "s1",
                    "url": url,
                    "cache_mb": 16,
                },
                self.dir,
            )

        # What the task does next: close without another commit.
        self.conn.close()
        reopened = db.connect(db.db_path(self.dir))
        try:
            rows = {
                row[0]: row[1]
                for row in reopened.execute(
                    "SELECT source_url, status FROM trailer_files"
                )
            }
        finally:
            reopened.close()
        self.assertNotIn("https://cc3001.dmm.co.jp/old.mp4", rows)
        self.assertEqual(rows.get(url), "ok")

    def test_a_shot_larger_than_the_budget_is_kept(self):
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, urls_json)"
                " VALUES('e', 's1', '[]')"
            )
        url = "https://cdnp.kink.com/imagedb/1/galleryImage/1_full.png"
        big = b"p" * (20 * 1024 * 1024)
        with mock.patch.object(
            image_service,
            "image_fetch",
            return_value=(big, "image/png", "png"),
        ):
            result = shot_cache.localize(
                self.conn,
                {"cache_mb": 16},
                self.dir,
                [url],
            )

        self.assertEqual(list(result["files"]), [url])
        self.assertEqual(
            self.conn.execute(
                "SELECT COUNT(*) FROM shot_files WHERE status='ok'"
            ).fetchone()[0],
            1,
        )

    def test_the_image_fetch_runs_without_an_open_transaction(self):
        # One cached row (the prefetch updates its accessed_at) and one
        # missing URL (the fetch runs in a worker). The download must not run
        # under the write lock the update would otherwise hold.
        self.write("cache/cached.jpg")
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, cover_url)"
                " VALUES('e', 's1', 'https://img.test/cached.jpg')"
            )
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, cover_url)"
                " VALUES('e', 's2', 'https://img.test/new.jpg')"
            )
            self.conn.execute(
                "INSERT INTO image_files(source_url, rel_path, content_type,"
                " bytes, status) VALUES('https://img.test/cached.jpg',"
                " 'cache/cached.jpg', 'image/jpeg', 1, 'ok')"
            )
        seen = []
        conn = self.conn

        def fake_fetch(url, headers=None, max_bytes=None):
            seen.append(conn.in_transaction)
            return (b"x", "image/jpeg", "jpg")

        with mock.patch.object(image_service, "image_fetch", fake_fetch):
            image_store.ensure(
                self.conn,
                {
                    "items": [
                        {"kind": "cover", "endpoint": "e", "id": "s1"},
                        {"kind": "cover", "endpoint": "e", "id": "s2"},
                    ],
                    "cache_mb": 64,
                },
                self.dir,
            )

        self.assertEqual(seen, [False])

    def test_the_shot_fetch_runs_without_an_open_transaction(self):
        self.write("cache/shots/cached.png")
        with self.conn:
            self.conn.execute(
                "INSERT INTO shot_files(source_url, rel_path, content_type,"
                " bytes, status) VALUES('https://pics.dmm.co.jp/cached.jpg',"
                " 'cache/shots/cached.png', 'image/png', 1, 'ok')"
            )
        seen = []
        conn = self.conn

        def fake_fetch(url, headers=None, max_bytes=None):
            seen.append(conn.in_transaction)
            return (b"x", "image/png", "png")

        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, shots_json)"
                " VALUES('e', 's1', ?)",
                (
                    '["https://pics.dmm.co.jp/cached.jpg",'
                    ' "https://pics.dmm.co.jp/new.jpg"]',
                ),
            )

        with mock.patch.object(image_service, "image_fetch", fake_fetch):
            shot_cache.ensure(
                self.conn,
                {"endpoint": "e", "scene_id": "s1", "cache_mb": 64},
                self.dir,
            )

        self.assertEqual(seen, [False])

    def test_reconcile_drops_dead_rows_and_orphan_files(self):
        live = self.write("cache/live.jpg")
        self.write("cache/orphan.jpg")
        with self.conn:
            self.conn.execute(
                "INSERT INTO image_files(source_url, rel_path, content_type,"
                " bytes, status) VALUES('https://img.test/live.jpg',"
                " 'cache/live.jpg', 'image/jpeg', 10, 'ok')"
            )
            self.conn.execute(
                "INSERT INTO image_files(source_url, rel_path, content_type,"
                " bytes, status) VALUES('https://img.test/dead.jpg',"
                " 'cache/missing.jpg', 'image/jpeg', 10, 'ok')"
            )

        result = image_store.reconcile(self.conn, {}, self.dir)

        self.assertEqual(result["rows"], 1)
        self.assertEqual(result["files"], 1)
        self.assertTrue(os.path.exists(live))
        self.assertFalse(os.path.exists(self.asset("cache/orphan.jpg")))
        rows = {
            row[0]
            for row in self.conn.execute("SELECT source_url FROM image_files")
        }
        self.assertEqual(rows, {"https://img.test/live.jpg"})

    def test_the_media_stats_op_uses_each_budget(self):
        from backend.ops import stats as stats_ops

        result = stats_ops.media_stats(
            self.conn,
            {"shots_budget_mb": 64, "trailers_budget_mb": 128},
        )
        self.assertEqual(result["shots"]["budget_bytes"], 64 * 1024 * 1024)
        self.assertEqual(
            result["trailers"]["budget_bytes"], 128 * 1024 * 1024
        )


class ImageFetchLimitTest(unittest.TestCase):
    """One cover, performer portrait or studio logo at a time."""

    class Response:
        def __init__(self, data):
            self.data = data
            self.headers = {"Content-Type": "image/jpeg"}

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self, size):
            return self.data[:size]

    def test_the_cap_is_sixteen_mib(self):
        self.assertEqual(image_service.IMAGE_MAX_BYTES, 16 * 1024 * 1024)

    def test_the_default_accepts_five_mib(self):
        data = b"x" * (5 * 1024 * 1024)
        with mock.patch.object(
            urllib.request, "urlopen", return_value=self.Response(data)
        ):
            got, content_type, ext = image_service.image_fetch(
                "https://img.test/a.jpg"
            )
        self.assertEqual(len(got), len(data))
        self.assertEqual(content_type, "image/jpeg")
        self.assertEqual(ext, "jpg")

    def test_a_file_over_the_cap_is_refused(self):
        data = b"x" * (16 * 1024 * 1024 + 1)
        with mock.patch.object(
            urllib.request, "urlopen", return_value=self.Response(data)
        ):
            with self.assertRaises(ValueError):
                image_service.image_fetch("https://img.test/big.jpg")
