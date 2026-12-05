"""The qBittorrent add call: what a resolved policy puts on the wire."""

import json
import pathlib
import sys
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import downloader  # noqa: E402
from backend.services.downloader import qbittorrent  # noqa: E402


class PushFormTest(unittest.TestCase):
    def push(self, options):
        with mock.patch.object(
            qbittorrent, "_login", return_value="cookie"
        ), mock.patch.object(
            qbittorrent.net, "request", return_value=(200, "Ok.", {})
        ) as request:
            qbittorrent.push(
                "http://qb:8080", "u", "p", "magnet:?xt=abc", "", options
            )
        return request.call_args.kwargs["data"]

    def test_the_path_is_managed_and_nothing_is_sent_to_override_it(self):
        form = self.push({"category": "hentai"})
        self.assertEqual(form["autoTMM"], "true")
        self.assertNotIn("savepath", form)
        self.assertEqual(form["category"], "hentai")

    def test_the_three_flags_and_the_tags_reach_the_form(self):
        form = self.push(
            {
                "category": "",
                "tags": ["sdl", "sdl-abc123"],
                "startNow": False,
                "sequential": True,
                "firstLast": True,
            }
        )
        self.assertNotIn("category", form)
        self.assertEqual(form["tags"], "sdl,sdl-abc123")
        # 4.x reads paused, 5.x reads stopped; both are sent.
        self.assertEqual(form["paused"], "true")
        self.assertEqual(form["stopped"], "true")
        self.assertEqual(form["sequentialDownload"], "true")
        self.assertEqual(form["firstLastPiecePrio"], "true")

    def test_a_plain_push_leaves_the_flags_off(self):
        form = self.push({})
        self.assertNotIn("paused", form)
        self.assertNotIn("stopped", form)
        self.assertNotIn("sequentialDownload", form)
        self.assertNotIn("firstLastPiecePrio", form)
        self.assertNotIn("tags", form)

    def test_the_push_log_does_not_carry_the_indexer_key(self):
        # A Prowlarr/Jackett link names the indexer key in its query; a log
        # line is a copy the reader may paste into a bug report.
        url = "http://prowlarr:9696/1/download?apikey=SECRET&file=x.torrent"
        with mock.patch.object(
            qbittorrent, "_login", return_value="cookie"
        ), mock.patch.object(
            qbittorrent.net, "request", return_value=(200, "Ok.", {})
        ), mock.patch.object(qbittorrent.log, "info") as info:
            qbittorrent.push("http://qb:8080", "u", "p", url, "", {})
        message = info.call_args[0][0]
        self.assertNotIn("SECRET", message)
        self.assertIn("prowlarr:9696", message)


class CategoriesTest(unittest.TestCase):
    def test_categories_come_back_with_paths_and_the_default(self):
        def answer(url, **_kwargs):
            if url.endswith("/torrents/categories"):
                return (
                    200,
                    '{"hentai": {"savePath": "/downloads/hentai"}}',
                    {},
                )
            return 200, '{"save_path": "/downloads"}', {}

        with mock.patch.object(
            qbittorrent, "_login", return_value="cookie"
        ), mock.patch.object(qbittorrent.net, "request", side_effect=answer):
            result = qbittorrent.categories("http://qb:8080", "u", "p")
        self.assertEqual(
            result["categories"],
            [{"name": "hentai", "savePath": "/downloads/hentai"}],
        )
        self.assertEqual(result["defaultPath"], "/downloads")


class TokenAuthTest(unittest.TestCase):
    def test_a_token_is_a_bearer_header_without_login(self):
        with mock.patch.object(qbittorrent, "_login") as login, mock.patch.object(
            qbittorrent.net, "request", return_value=(200, "[]", {})
        ) as request:
            qbittorrent.statuses(
                "http://qb:8080", "u", "p", token="qbt_abc123"
            )
        login.assert_not_called()
        self.assertEqual(
            request.call_args.kwargs["headers"]["Authorization"],
            "Bearer qbt_abc123",
        )
        self.assertNotIn("Cookie", request.call_args.kwargs["headers"])

    def test_credentials_still_use_the_session_cookie(self):
        with mock.patch.object(
            qbittorrent, "_login", return_value="SID=1"
        ) as login, mock.patch.object(
            qbittorrent.net, "request", return_value=(200, "[]", {})
        ) as request:
            qbittorrent.statuses("http://qb:8080", "u", "p")
        login.assert_called_once_with("http://qb:8080", "u", "p")
        self.assertEqual(request.call_args.kwargs["headers"], {"Cookie": "SID=1"})


class VersionTest(unittest.TestCase):
    def test_the_application_version_is_read_and_trimmed(self):
        with mock.patch.object(
            qbittorrent, "_login", return_value="cookie"
        ), mock.patch.object(
            qbittorrent.net, "request", return_value=(200, "v4.6.2\n", {})
        ) as request:
            found = qbittorrent.version("http://qb:8080", "u", "p")
        self.assertEqual(found, "v4.6.2")
        self.assertTrue(
            request.call_args[0][0].endswith("/api/v2/app/version")
        )

    def test_an_unreadable_version_is_empty(self):
        with mock.patch.object(
            qbittorrent, "_login", return_value="cookie"
        ), mock.patch.object(
            qbittorrent.net, "request", return_value=(404, "", {})
        ):
            found = qbittorrent.version("http://qb:8080", "u", "p")
        self.assertEqual(found, "")

    def test_the_version_rides_with_the_categories(self):
        cfg = {
            "downloaderType": "qbittorrent",
            "qbittorrentUrl": "http://qb:8080",
            "qbittorrentUsername": "u",
            "qbittorrentPassword": "p",
        }
        with mock.patch.object(
            qbittorrent,
            "categories",
            return_value={"categories": [], "defaultPath": "/d"},
        ), mock.patch.object(
            qbittorrent, "version", return_value="v4.6.2"
        ):
            result = downloader.categories(cfg)
        self.assertEqual(result["version"], "v4.6.2")


if __name__ == "__main__":
    unittest.main()

class ClaimTagCleanupTest(unittest.TestCase):
    def test_delete_tags_posts_the_names(self):
        with mock.patch.object(
            qbittorrent, "_auth_headers", return_value={}
        ), mock.patch.object(
            qbittorrent.net, "request", return_value=(200, "", {})
        ) as request:
            self.assertTrue(
                qbittorrent.delete_tags(
                    "http://qb:8080", "u", "p", ["sdl-abc12345"]
                )
            )
        self.assertTrue(
            request.call_args.args[0].endswith("/torrents/deleteTags")
        )
        self.assertEqual(
            request.call_args.kwargs["data"], {"tags": "sdl-abc12345"}
        )

    def test_cleanup_deletes_only_unused_claim_tags(self):
        answers = [
            (200, json.dumps(["sdl-aaaaaaaa", "sdl-bbbbbbbb", "keep"]), {}),
            (200, json.dumps([{"tags": "sdl-bbbbbbbb"}, {"tags": ""}]), {}),
            (200, "", {}),
        ]
        with mock.patch.object(
            qbittorrent, "_auth_headers", return_value={}
        ), mock.patch.object(
            qbittorrent.net,
            "request",
            side_effect=lambda *_args, **_kwargs: answers.pop(0),
        ) as request:
            cleaned = qbittorrent.cleanup_claim_tags("http://qb:8080", "u", "p")
        # sdl-bbbbbbbb is still worn by a torrent; keep is not ours.
        self.assertEqual(cleaned, ["sdl-aaaaaaaa"])
        self.assertTrue(
            request.call_args.args[0].endswith("/torrents/deleteTags")
        )
        self.assertEqual(
            request.call_args.kwargs["data"], {"tags": "sdl-aaaaaaaa"}
        )

    def test_cleanup_is_quiet_on_an_older_qbittorrent(self):
        # No global tag list: the call answers 404 and nothing is owed.
        with mock.patch.object(
            qbittorrent, "_auth_headers", return_value={}
        ), mock.patch.object(
            qbittorrent.net, "request", return_value=(404, "", {})
        ):
            self.assertEqual(
                qbittorrent.cleanup_claim_tags("http://qb:8080", "u", "p"), []
            )
