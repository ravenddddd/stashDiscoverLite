"""Transmission's RPC handshake, push and probe, against a fake transport."""

import base64
import email.message
import json
import unittest
import urllib.error
from unittest import mock

from backend.core import version as package_version
from backend.core.errors import PluginError
from backend.ops import diagnostics
from backend.services.downloader import transmission

SESSION_HEADERS = {"X-Transmission-Session-Id": "abc123"}


class FakeResponse:
    """A urlopen answer over fixed bytes."""

    def __init__(self, data):
        self.data = data

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, _size):
        return self.data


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


class FetchTorrentTest(unittest.TestCase):
    def test_a_redirect_to_a_magnet_is_read_from_the_error(self):
        # Python refuses a non-http(s) redirect before any redirect hook runs;
        # the Location is what the answer has to carry, not an error.
        headers = email.message.Message()
        headers["Location"] = "magnet:?xt=urn:btih:abc&dn=x"
        error = urllib.error.HTTPError(
            "http://indexer/x", 302, "Found", headers, None
        )
        with mock.patch.object(
            transmission.urllib.request, "urlopen", side_effect=error
        ):
            self.assertEqual(
                transmission._fetch_torrent("http://indexer/x"),
                ("magnet", "magnet:?xt=urn:btih:abc&dn=x"),
            )

    def test_the_fetch_identifies_the_plugin_and_its_version(self):
        seen = []

        def answer(request, timeout=None):
            seen.append(request)
            return FakeResponse(b"d4:infoe")

        with mock.patch.object(
            transmission.urllib.request, "urlopen", side_effect=answer
        ):
            transmission._fetch_torrent("http://indexer/x.torrent")

        self.assertEqual(
            seen[0].get_header("User-agent"),
            package_version.user_agent(),
        )

    def test_a_plain_response_returns_the_torrent_bytes(self):
        with mock.patch.object(
            transmission.urllib.request,
            "urlopen",
            return_value=FakeResponse(b"d4:infoe"),
        ):
            self.assertEqual(
                transmission._fetch_torrent("http://indexer/x.torrent"),
                ("torrent", b"d4:infoe"),
            )

    def test_an_empty_answer_is_refused(self):
        with mock.patch.object(
            transmission.urllib.request,
            "urlopen",
            return_value=FakeResponse(b""),
        ):
            with self.assertRaises(PluginError) as caught:
                transmission._fetch_torrent("http://indexer/x.torrent")
        self.assertEqual(caught.exception.code, "transmission.torrentEmpty")

    def test_an_oversized_answer_is_refused(self):
        with mock.patch.object(
            transmission.urllib.request,
            "urlopen",
            return_value=FakeResponse(b"d" + b"x" * 10),
        ), mock.patch.object(transmission, "TORRENT_MAX_BYTES", 4):
            with self.assertRaises(PluginError) as caught:
                transmission._fetch_torrent("http://indexer/x.torrent")
        self.assertEqual(caught.exception.code, "transmission.torrentTooLarge")

    def test_a_body_that_is_not_a_torrent_is_refused(self):
        with mock.patch.object(
            transmission.urllib.request,
            "urlopen",
            return_value=FakeResponse(b"<html>login</html>"),
        ):
            with self.assertRaises(PluginError) as caught:
                transmission._fetch_torrent("http://indexer/x.torrent")
        self.assertEqual(caught.exception.code, "transmission.torrentInvalid")

    def test_an_http_error_without_a_magnet_is_raised(self):
        headers = email.message.Message()
        error = urllib.error.HTTPError(
            "http://indexer/x", 404, "Not Found", headers, None
        )
        with mock.patch.object(
            transmission.urllib.request, "urlopen", side_effect=error
        ):
            with self.assertRaises(urllib.error.HTTPError):
                transmission._fetch_torrent("http://indexer/x")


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

    def test_the_policy_flags_and_labels_reach_the_add_call(self):
        with mock.patch.object(
            transmission.net,
            "request",
            return_value=(200, '{"result": "success"}', {}),
        ) as request:
            transmission.push(
                "http://t:9091",
                "",
                "",
                "magnet:?xt=abc",
                "/dl",
                {"startNow": False, "sequential": True, "labels": ["sdl"]},
            )
        args = json.loads(request.call_args.kwargs["data"])["arguments"]
        self.assertEqual(args["download-dir"], "/dl")
        self.assertTrue(args["paused"])
        self.assertTrue(args["sequentialDownload"])
        self.assertEqual(args["labels"], ["sdl"])

    def test_a_torrent_url_is_fetched_and_handed_over_as_bytes(self):
        # Transmission's own fetch cannot follow every indexer; the plugin
        # downloads the .torrent and passes metainfo instead of a URL.
        with mock.patch.object(
            transmission,
            "_fetch_torrent",
            return_value=("torrent", b"d4:infod4:name1:xe"),
        ), mock.patch.object(
            transmission.net,
            "request",
            return_value=(200, '{"result": "success"}', {}),
        ) as request:
            transmission.push(
                "http://t:9091",
                "",
                "",
                "http://indexer/file.torrent",
                "/downloads",
            )
        args = json.loads(request.call_args.kwargs["data"])["arguments"]
        self.assertEqual(
            args["metainfo"],
            base64.b64encode(b"d4:infod4:name1:xe").decode("ascii"),
        )
        self.assertNotIn("filename", args)
        self.assertEqual(args["download-dir"], "/downloads")

    def test_a_redirect_to_a_magnet_is_sent_as_the_magnet(self):
        magnet = "magnet:?xt=urn:btih:abc"
        with mock.patch.object(
            transmission, "_fetch_torrent", return_value=("magnet", magnet)
        ), mock.patch.object(
            transmission.net,
            "request",
            return_value=(200, '{"result": "success"}', {}),
        ) as request:
            transmission.push(
                "http://t:9091", "", "", "http://indexer/redirect", ""
            )
        args = json.loads(request.call_args.kwargs["data"])["arguments"]
        self.assertEqual(args["filename"], magnet)
        self.assertNotIn("metainfo", args)

    def test_a_failed_fetch_is_reported_with_its_reason(self):
        with mock.patch.object(
            transmission,
            "_fetch_torrent",
            side_effect=ValueError("not a torrent"),
        ):
            with self.assertRaises(PluginError) as caught:
                transmission.push(
                    "http://t:9091", "", "", "http://indexer/x.torrent", ""
                )
        self.assertEqual(caught.exception.code, "transmission.fetchFailed")
        self.assertIn("not a torrent", caught.exception.params["detail"])

    def test_a_refused_body_keeps_its_own_code(self):
        # The body checks read as the reason they are, not as a fetch failure.
        with mock.patch.object(
            transmission,
            "_fetch_torrent",
            side_effect=PluginError("transmission.torrentInvalid"),
        ):
            with self.assertRaises(PluginError) as caught:
                transmission.push(
                    "http://t:9091", "", "", "http://indexer/x.torrent", ""
                )
        self.assertEqual(caught.exception.code, "transmission.torrentInvalid")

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
        self.assertEqual(detail["code"], "common.ready")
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
        self.assertEqual(result["detail"]["code"], "common.ready")
