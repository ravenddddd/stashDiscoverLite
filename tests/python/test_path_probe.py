"""The marker-file probe between Stash's namespace and the downloader's.

The downloader and Stash are separate containers, so a matching path string
proves nothing. The probe writes a uniquely named file where Stash can see it
and asks the client to list its own save folder; a match identifies the pair.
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

from backend.core.settings import import_path_mapping  # noqa: E402
from backend.ops import path_probe  # noqa: E402
from backend.services import qbittorrent, transmission  # noqa: E402

QB = {
    "downloaderType": "qbittorrent",
    "qbittorrentUrl": "http://qb:8080",
    "qbittorrentUsername": "u",
    "qbittorrentPassword": "p",
}
TR = {
    "downloaderType": "transmission",
    "transmissionUrl": "http://t:9091",
}


class FakeStash:
    def __init__(self, stashes):
        self.stashes = stashes

    def graphql(self, _query, _variables=None):
        return {
            "configuration": {
                "general": {
                    "stashes": [{"path": path} for path in self.stashes]
                }
            }
        }


class ProbeCtx:
    def __init__(self, config, args, stashes=None):
        self._config = config
        self._args = args
        self.stash = FakeStash(stashes if stashes is not None else [])

    @property
    def config(self):
        return self._config

    def arg(self, key, default=""):
        return self._args.get(key, default)


class ProbeTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def run_probe(self, stash_path=None, cfg=None, stashes=None):
        return path_probe.run(
            ProbeCtx(
                cfg or QB,
                {"stash_path": self.dir if stash_path is None else stash_path},
                stashes if stashes is not None else [self.dir],
            )
        )

    def test_the_marker_comes_back_from_the_other_side(self):
        def listing(_url, _user, _password, path):
            # The downloader sees the same folder, under its own name.
            return [os.path.join(path, name) for name in os.listdir(self.dir)]

        with mock.patch.object(
            qbittorrent, "default_save_path", return_value="/downloads"
        ), mock.patch.object(
            qbittorrent, "list_directory", side_effect=listing
        ):
            result = self.run_probe()

        self.assertTrue(result["ok"])
        self.assertEqual(result["warning"], "")
        self.assertEqual(result["downloader_path"], "/downloads")
        self.assertEqual(result["stash_path"], self.dir)
        # The probe leaves nothing behind.
        self.assertEqual(
            [name for name in os.listdir(self.dir) if name.startswith("sdl-probe-")],
            [],
        )

    def test_visibility_without_library_membership_is_a_warning(self):
        def listing(_url, _user, _password, path):
            return [os.path.join(path, name) for name in os.listdir(self.dir)]

        with mock.patch.object(
            qbittorrent, "default_save_path", return_value="/downloads"
        ), mock.patch.object(
            qbittorrent, "list_directory", side_effect=listing
        ):
            result = self.run_probe(stashes=["data"])
        self.assertTrue(result["ok"])
        self.assertEqual(result["warning"], "not_in_library")
        self.assertEqual(result["stashes"], ["data"])

    def test_a_folder_the_client_cannot_see_is_reported(self):
        with mock.patch.object(
            qbittorrent, "default_save_path", return_value="/downloads"
        ), mock.patch.object(qbittorrent, "list_directory", return_value=[]):
            result = self.run_probe()
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"], "not_visible")

    def test_a_path_stash_cannot_see_is_reported(self):
        missing = os.path.join(self.dir, "nope")
        with mock.patch.object(
            qbittorrent, "default_save_path", return_value="/downloads"
        ):
            result = self.run_probe(stash_path=missing)
        self.assertEqual(result["error"], "missing")

    def test_a_file_is_not_a_folder(self):
        target = os.path.join(self.dir, "file.txt")
        with open(target, "w", encoding="utf-8") as handle:
            handle.write("x")
        with mock.patch.object(
            qbittorrent, "default_save_path", return_value="/downloads"
        ):
            result = self.run_probe(stash_path=target)
        self.assertEqual(result["error"], "not_dir")

    def test_a_read_only_folder_is_reported(self):
        with mock.patch.object(
            qbittorrent, "default_save_path", return_value="/downloads"
        ), mock.patch(
            "builtins.open", side_effect=OSError("permission denied")
        ):
            result = self.run_probe()
        self.assertEqual(result["error"], "no_write")

    def test_skip_test_saves_the_pair_without_writing(self):
        with mock.patch.object(
            qbittorrent, "default_save_path", return_value="/downloads"
        ), mock.patch("builtins.open") as opener, mock.patch.object(
            qbittorrent, "list_directory"
        ) as listing:
            result = path_probe.run(
                ProbeCtx(
                    QB,
                    {"stash_path": self.dir, "skip_test": "true"},
                    [self.dir],
                )
            )
        self.assertTrue(result["ok"])
        self.assertFalse(result["tested"])
        self.assertEqual(result["downloader_path"], "/downloads")
        self.assertEqual(result["stash_path"], self.dir)
        # No write, no listing: a read-only Stash still gets a pair.
        opener.assert_not_called()
        listing.assert_not_called()

    def test_skip_test_does_not_need_a_listing_provider(self):
        with mock.patch.object(
            transmission, "default_save_path", return_value="/downloads"
        ):
            result = path_probe.run(
                ProbeCtx(
                    TR, {"stash_path": self.dir, "skip_test": "1"}, [self.dir]
                )
            )
        self.assertTrue(result["ok"])
        self.assertFalse(result["tested"])

    def test_a_client_without_a_listing_is_unsupported(self):
        with mock.patch.object(
            transmission, "default_save_path", return_value="/downloads"
        ):
            result = self.run_probe(cfg=TR)
        self.assertEqual(result["error"], "unsupported")
        self.assertEqual(result["provider"], "transmission")

    def test_an_unconfigured_downloader_is_reported(self):
        result = self.run_probe(cfg={"downloaderType": "qbittorrent"})
        self.assertEqual(result["error"], "not_configured")

    def test_a_failed_listing_is_reported(self):
        with mock.patch.object(
            qbittorrent, "default_save_path", return_value="/downloads"
        ), mock.patch.object(
            qbittorrent,
            "list_directory",
            side_effect=RuntimeError("connection refused"),
        ), mock.patch.object(path_probe.time, "sleep", lambda _s: None):
            result = self.run_probe()
        self.assertEqual(result["error"], "unreachable")


class QbittorrentListingTest(unittest.TestCase):
    def test_the_listing_call_asks_for_full_entries(self):
        with mock.patch.object(
            qbittorrent, "_login", return_value="SID=1"
        ), mock.patch.object(
            qbittorrent.net,
            "request",
            return_value=(200, '["/downloads/a.mp4", "/downloads/b"]', {}),
        ) as request:
            entries = qbittorrent.list_directory(
                "http://qb:8080", "u", "p", "/downloads"
            )
        self.assertEqual(entries, ["/downloads/a.mp4", "/downloads/b"])
        url = request.call_args[0][0]
        self.assertIn("getDirectoryContent", url)
        self.assertIn("mode=all", url)


class MappingSettingsTest(unittest.TestCase):
    def test_each_provider_keeps_its_own_pair(self):
        cfg = {
            "qbittorrentImportFrom": "/downloads",
            "qbittorrentImportTo": "/download",
            "transmissionImportFrom": "/trans/downloads",
        }
        self.assertEqual(
            import_path_mapping(cfg, "qbittorrent"),
            ("/downloads", "/download"),
        )
        self.assertEqual(
            import_path_mapping(cfg, "transmission"),
            ("/trans/downloads", ""),
        )
        self.assertEqual(import_path_mapping(cfg, "other"), ("", ""))
