"""The downloads page's quick buttons: pause, resume, remove.

The op reads the row's provider and uses that provider's own keys, so a row
pushed to one downloader still works after the default switches to another.
Each provider's RPC shape is checked here too, because the two name the same
actions differently.
"""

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
from backend.ops import downloads_action  # noqa: E402
from backend.services.downloader import qbittorrent, transmission  # noqa: E402
from backend.store import db, downloads, schema  # noqa: E402

KEY = "https://box.test/graphql:scene-1"
CFG = {
    "downloaderType": "transmission",
    "qbittorrentUrl": "http://qb:8080",
    "qbittorrentUsername": "u",
    "qbittorrentPassword": "p",
    "transmissionUrl": "http://t:9091",
    "transmissionUsername": "",
    "transmissionPassword": "",
}


class ActionCtx:
    """The part of Ctx the action handler reads."""

    def __init__(self, plugin_dir, config, args):
        self.plugin_dir = plugin_dir
        self._config = config
        self._args = args

    @property
    def config(self):
        return self._config

    def arg(self, key, default=""):
        return self._args.get(key, default)

    def raw_arg(self, key, default=None):
        return self._args.get(key, default)


class FakeModule:
    def __init__(self):
        self.calls = []

    def pause(self, *args):
        self.calls.append(("pause",) + args)

    def resume(self, *args):
        self.calls.append(("resume",) + args)

    def remove(self, *args, **kwargs):
        self.calls.append(("remove",) + args + (kwargs,))


class ActionOpTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        self.module = FakeModule()
        patcher = mock.patch.object(
            downloads_action.downloader, "provider_module",
            lambda _name: self.module,
        )
        patcher.start()
        self.addCleanup(patcher.stop)

    def seed(self, **extra):
        return downloads.record(
            self.conn,
            KEY,
            extra.get("provider", "transmission"),
            "magnet:?xt=abc",
            "ABC-002",
            "/downloads/sdl-ABC-002",
            extra.get("torrent_hash", "hash1"),
            extra.get("torrent_id", ""),
            extra.get("status", "downloading"),
        )

    def run_op(self, action, **args):
        return downloads_action.run(
            ActionCtx(self.dir, CFG, {"scene_key": KEY, "action": action, **args})
        )

    def test_pause_reaches_the_row_s_provider(self):
        self.seed()
        result = self.run_op("pause")
        self.assertEqual(
            self.module.calls[0],
            ("pause", "http://t:9091", "", "", ["hash1"]),
        )
        self.assertEqual(result["row"]["state"], "0")

    def test_resume_clears_the_paused_hint(self):
        self.seed()
        self.run_op("pause")
        self.run_op("resume")
        self.assertEqual(
            self.module.calls[1],
            ("resume", "http://t:9091", "", "", ["hash1"]),
        )
        self.assertEqual(downloads.get(self.conn, KEY)["state"], "")

    def test_remove_drops_the_row_after_the_client_accepts(self):
        self.seed()
        result = self.run_op("remove", delete_files=True)
        self.assertTrue(result["removed"])
        call = self.module.calls[0]
        self.assertEqual(call[:5], ("remove", "http://t:9091", "", "", ["hash1"]))
        self.assertEqual(call[5], {"delete_files": True})
        self.assertIsNone(downloads.get(self.conn, KEY))

    def test_a_row_that_is_gone_is_an_error(self):
        with self.assertRaises(PluginError) as caught:
            self.run_op("pause")
        self.assertEqual(caught.exception.code, "downloads.actionMissing")

    def test_an_unconfigured_provider_says_which_one(self):
        self.seed(provider="qbittorrent")
        cfg = {key: value for key, value in CFG.items() if "qbittorrent" not in key}
        with self.assertRaises(PluginError) as caught:
            downloads_action.run(
                ActionCtx(
                    self.dir,
                    cfg,
                    {"scene_key": KEY, "action": "pause"},
                )
            )
        self.assertEqual(
            caught.exception.code, "downloads.actionUnconfigured"
        )
        self.assertEqual(caught.exception.params["provider"], "qbittorrent")

    def test_an_untracked_row_cannot_be_controlled(self):
        self.seed(torrent_hash="", torrent_id="")
        with self.assertRaises(PluginError) as caught:
            self.run_op("resume")
        self.assertEqual(caught.exception.code, "downloads.actionUntracked")
        self.assertEqual(self.module.calls, [])


class TransmissionControlTest(unittest.TestCase):
    def call_with(self, answer, fn):
        with mock.patch.object(
            transmission.net, "request", return_value=answer
        ) as request:
            fn()
        return request

    def test_pause_and_resume_use_the_torrent_start_stop_methods(self):
        for fn, method in (
            (lambda: transmission.pause("http://t:9091", "", "", ["h1"]),
             "torrent-stop"),
            (lambda: transmission.resume("http://t:9091", "", "", ["h1"]),
             "torrent-start"),
        ):
            request = self.call_with(
                (200, '{"result": "success"}', {}), fn
            )
            payload = json.loads(request.call_args[1]["data"])
            self.assertEqual(payload["method"], method)
            self.assertEqual(payload["arguments"]["ids"], ["h1"])

    def test_remove_carries_the_files_choice(self):
        request = self.call_with(
            (200, '{"result": "success"}', {}),
            lambda: transmission.remove(
                "http://t:9091", "", "", ["h1"], delete_files=True
            ),
        )
        payload = json.loads(request.call_args[1]["data"])
        self.assertEqual(payload["method"], "torrent-remove")
        self.assertTrue(payload["arguments"]["delete-local-data"])

    def test_a_refused_action_is_an_error(self):
        with mock.patch.object(
            transmission.net,
            "request",
            return_value=(200, '{"result": "invalid argument"}', {}),
        ):
            with self.assertRaises(PluginError) as caught:
                transmission.pause("http://t:9091", "", "", ["h1"])
        self.assertEqual(caught.exception.code, "common.errorResponse")


class QbittorrentControlTest(unittest.TestCase):
    def run_control(self, fn, answers):
        with mock.patch.object(
            qbittorrent, "_login", return_value="SID=1"
        ), mock.patch.object(
            qbittorrent.net, "request", side_effect=answers
        ) as request:
            fn()
        return request

    def test_pause_falls_back_to_the_old_endpoint(self):
        request = self.run_control(
            lambda: qbittorrent.pause("http://qb:8080", "u", "p", ["h1"]),
            [(404, "", {}), (200, "", {})],
        )
        paths = [call[0][0].rsplit("/", 1)[-1] for call in request.call_args_list]
        self.assertEqual(paths, ["stop", "pause"])
        self.assertEqual(request.call_args[1]["data"], {"hashes": "h1"})

    def test_remove_names_the_files_choice(self):
        request = self.run_control(
            lambda: qbittorrent.remove(
                "http://qb:8080", "u", "p", ["h1"], delete_files=True
            ),
            [(200, "", {})],
        )
        self.assertTrue(request.call_args[0][0].endswith("/torrents/delete"))
        self.assertEqual(
            request.call_args[1]["data"],
            {"hashes": "h1", "deleteFiles": "true"},
        )

    def test_a_refused_action_is_an_error(self):
        with mock.patch.object(
            qbittorrent, "_login", return_value="SID=1"
        ), mock.patch.object(
            qbittorrent.net, "request", return_value=(403, "Forbidden", {})
        ):
            with self.assertRaises(PluginError) as caught:
                qbittorrent.resume("http://qb:8080", "u", "p", ["h1"])
        self.assertEqual(caught.exception.code, "qbittorrent.actionFailed")
