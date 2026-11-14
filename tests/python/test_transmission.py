"""Transmission's RPC handshake, push and probe, against a fake transport."""

import json
import unittest
from unittest import mock

from backend.core.errors import PluginError
from backend.ops import diagnostics
from backend.services import transmission

SESSION_HEADERS = {"X-Transmission-Session-Id": "abc123"}


class TransmissionCallTest(unittest.TestCase):
    def test_the_409_handshake_is_retried_with_the_session(self):
        responses = [
            (409, "", SESSION_HEADERS),
            (200, '{"result": "success"}', {}),
        ]
        with mock.patch.object(
            transmission.net, "request", side_effect=responses
        ) as request:
            status, body = transmission.call(
                "http://t:9091", "u", "p", {"method": "session-get"}
            )

        self.assertEqual(status, 200)
        first, second = request.call_args_list
        self.assertNotIn("X-Transmission-Session-Id", first[1]["headers"])
        self.assertEqual(
            second[1]["headers"]["X-Transmission-Session-Id"], "abc123"
        )
        # Basic auth travels on both attempts.
        self.assertIn("Authorization", first[1]["headers"])
        self.assertIn("Authorization", second[1]["headers"])

    def test_the_rpc_url_accepts_a_full_path_or_a_base(self):
        self.assertEqual(
            transmission.rpc_url("http://t:9091"), "http://t:9091/transmission/rpc"
        )
        self.assertEqual(
            transmission.rpc_url("http://t:9091/transmission/rpc"),
            "http://t:9091/transmission/rpc",
        )
        self.assertEqual(
            transmission.rpc_url("http://proxy/rpc"), "http://proxy/rpc"
        )


class TransmissionPushTest(unittest.TestCase):
    def test_a_magnet_and_save_path_are_sent(self):
        with mock.patch.object(
            transmission.net,
            "request",
            return_value=(200, '{"result": "success"}', {}),
        ) as request:
            transmission.push(
                "http://t:9091", "", "", "magnet:?xt=abc", "/downloads"
            )

        payload = json.loads(request.call_args[1]["data"])
        self.assertEqual(payload["method"], "torrent-add")
        self.assertEqual(
            payload["arguments"],
            {"filename": "magnet:?xt=abc", "download-dir": "/downloads"},
        )

    def test_the_answer_names_the_torrent(self):
        body = (
            '{"result": "success", "arguments": {"torrent-added":'
            ' {"hashString": "abc123", "id": 7, "name": "x"}}}'
        )
        with mock.patch.object(
            transmission.net, "request", return_value=(200, body, {})
        ):
            result = transmission.push("http://t:9091", "", "", "magnet:?x")
        self.assertEqual(result, {"hash": "abc123", "id": 7})

    def test_a_duplicate_still_names_the_torrent(self):
        body = (
            '{"result": "success", "arguments": {"torrent-duplicate":'
            ' {"hashString": "dup", "id": 8}}}'
        )
        with mock.patch.object(
            transmission.net, "request", return_value=(200, body, {})
        ):
            result = transmission.push("http://t:9091", "", "", "magnet:?x")
        self.assertEqual(result, {"hash": "dup", "id": 8})

    def test_a_rejected_add_is_an_error(self):
        with mock.patch.object(
            transmission.net,
            "request",
            return_value=(200, '{"result": "invalid argument"}', {}),
        ):
            with self.assertRaises(PluginError) as caught:
                transmission.push("http://t:9091", "", "", "magnet:?xt=abc")
        self.assertEqual(caught.exception.code, "transmission.addFailed")


class TransmissionProbeTest(unittest.TestCase):
    def test_a_successful_session_is_ready(self):
        body = json.dumps(
            {"result": "success", "arguments": {"version": "4.0.6"}}
        )
        with mock.patch.object(
            transmission.net, "request", return_value=(200, body, {})
        ):
            ok, detail, hint = diagnostics.transmission_probe(
                "http://t:9091", "", ""
            )
        self.assertTrue(ok)
        self.assertEqual(detail["code"], "transmission.ready")
        self.assertIsNone(hint)

    def test_a_rejected_login_asks_for_credentials(self):
        with mock.patch.object(
            transmission.net, "request", return_value=(401, "", {})
        ):
            ok, detail, hint = diagnostics.transmission_probe(
                "http://t:9091", "u", "wrong"
            )
        self.assertFalse(ok)
        self.assertEqual(detail["code"], "transmission.authFailed")
        self.assertEqual(hint["code"], "transmission.authFailedHint")

    def test_an_unreachable_host_is_a_failure(self):
        with mock.patch.object(
            transmission.net, "request", return_value=(0, "refused", {})
        ):
            ok, detail, _hint = diagnostics.transmission_probe(
                "http://t:9091", "", ""
            )
        self.assertFalse(ok)
        self.assertEqual(detail["code"], "common.unreachable")

    def test_the_downloader_check_dispatches_by_type(self):
        class Ctx:
            config = {
                "downloaderType": "transmission",
                "transmissionUrl": "http://t:9091",
            }

            def raw_arg(self, key, default=None):
                return default

        body = json.dumps(
            {"result": "success", "arguments": {"version": "4.0.6"}}
        )
        with mock.patch.object(
            transmission.net, "request", return_value=(200, body, {})
        ):
            result = diagnostics.downloader_check(Ctx())
        self.assertEqual(result["mode"], "test_downloader")
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["detail"]["code"], "transmission.ready")
