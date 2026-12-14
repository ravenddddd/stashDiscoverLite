"""Tests for the server-side backend.

Covers the pieces that need no Stash process: URL completion, Torznab and caps
parsing, the qBittorrent push rules, and the process boundary (exactly one JSON
line on stdout, whatever happened).
"""

import contextlib
import io
import json
import pathlib
import sys
import tempfile
import unittest
from email.message import Message
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import backend  # noqa: E402
from backend.adapters import net
from backend.core import db_lock  # noqa: E402
from backend.core.errors import PluginError  # noqa: E402
from backend.entry import main as backend_main  # noqa: E402
from backend.ops import push as push_ops  # noqa: E402
from backend.services.downloader import qbittorrent  # noqa: E402
from backend.services.indexer import torznab  # noqa: E402

TORZNAB_XML = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
    <item>
      <title>ABC-123 1080p</title>
      <guid>https://example.invalid/abc123</guid>
      <link>magnet:?xt=urn:btih:deadbeef&amp;dn=ABC-123</link>
      <pubDate>Mon, 02 Nov 2026 00:00:00 +0000</pubDate>
      <size>1610612736</size>
      <torznab:attr name="seeders" value="42"/>
      <torznab:attr name="peers" value="7"/>
      <torznab:attr name="downloadvolumefactor" value="0"/>
      <jackettindexer id="torrentdownload">TorrentDownload</jackettindexer>
    </item>
    <item>
      <title>ABC-123 1080p duplicate on another indexer</title>
      <guid>https://example.invalid/abc123-other</guid>
      <link>magnet:?xt=urn:btih:deadbeef&amp;dn=ABC-123</link>
      <size>1610612736</size>
      <torznab:attr name="seeders" value="11"/>
      <jackettindexer id="other">Other</jackettindexer>
    </item>
    <item>
      <title>ABC-123 720p</title>
      <guid>https://example.invalid/abc123-720</guid>
      <link>https://example.invalid/proxy/abc123-720</link>
      <size>not-a-number</size>
      <torznab:attr name="seeders" value="3"/>
    </item>
  </channel>
</rss>
"""


class FakeCtx:
    """The part of Ctx a handler reads, without a Stash connection."""

    def __init__(self, config=None, args=None):
        self._config = config or {}
        self._args = args or {}

    @property
    def config(self):
        return self._config

    def arg(self, key, default=""):
        return self._args.get(key, default)

    def raw_arg(self, key, default=None):
        return self._args.get(key, default)


class PushDownloadTest(unittest.TestCase):
    """qBittorrent accepts a magnet or a .torrent URL in the same field."""

    def ctx(self, **args):
        return FakeCtx(
            {
                "downloaderType": "qbittorrent",
                "qbittorrentUrl": "http://qb:8080",
                "qbittorrentUsername": "u",
                "qbittorrentPassword": "p",
            },
            args,
        )

    def run_push(self, **args):
        with mock.patch.object(qbittorrent, "push") as push:
            push_ops.run(self.ctx(**args))
        return push

    def test_a_torrent_url_is_accepted(self):
        push = self.run_push(link="http://jackett/dl/x.torrent")
        push.assert_called_once()
        self.assertEqual(push.call_args[0][3], "http://jackett/dl/x.torrent")

    def test_the_magnet_wins_when_both_are_present(self):
        push = self.run_push(
            magnet="magnet:?xt=abc", link="http://jackett/dl/x.torrent"
        )
        self.assertEqual(push.call_args[0][3], "magnet:?xt=abc")

    def test_the_result_names_the_downloader(self):
        with mock.patch.object(qbittorrent, "push"):
            result = push_ops.run(self.ctx(magnet="magnet:?xt=abc"))
        self.assertEqual(result["downloader"], "qBittorrent")

    def test_a_missing_source_reports_an_error(self):
        with mock.patch.object(qbittorrent, "push") as push:
            with self.assertRaises(PluginError) as caught:
                push_ops.run(self.ctx())
        push.assert_not_called()
        self.assertEqual(caught.exception.code, "push.noSource")

    def test_an_unsupported_scheme_is_rejected(self):
        with mock.patch.object(qbittorrent, "push") as push:
            with self.assertRaises(PluginError) as caught:
                push_ops.run(self.ctx(link="ftp://example/x"))
        push.assert_not_called()
        self.assertEqual(caught.exception.code, "push.unsupportedURL")

    def test_an_unsupported_downloader_is_rejected(self):
        ctx = FakeCtx(
            {"downloaderType": "deluge", "qbittorrentUrl": "http://t"},
            {"magnet": "magnet:?xt=abc"},
        )
        with self.assertRaises(PluginError) as caught:
            push_ops.run(ctx)
        self.assertEqual(caught.exception.code, "downloader.unsupported")

    def test_a_switched_off_downloader_is_rejected(self):
        ctx = FakeCtx(
            {
                "downloaderType": "qbittorrent",
                "qbittorrentUrl": "http://qb:8080",
                "downloaderEnabled": False,
            },
            {"magnet": "magnet:?xt=abc"},
        )
        with mock.patch.object(qbittorrent, "push") as push:
            with self.assertRaises(PluginError) as caught:
                push_ops.run(ctx)
        push.assert_not_called()
        self.assertEqual(caught.exception.code, "downloader.disabled")

    def test_a_named_downloader_counts_as_the_switch(self):
        ctx = FakeCtx(
            {
                "downloaderType": "qbittorrent",
                "qbittorrentUrl": "http://qb:8080",
                "downloaderEnabled": False,
            },
            {"magnet": "magnet:?xt=abc", "downloader": "qbittorrent"},
        )
        with mock.patch.object(qbittorrent, "push") as push:
            result = push_ops.run(ctx)
        push.assert_called_once()
        self.assertTrue(result["ok"])


class ProviderSwitchTest(unittest.TestCase):
    """The two settings switches, and what "unset" means for each."""

    def test_unset_means_on_when_configured(self):
        from backend.services import downloader
        from backend.services.indexer import specs as indexers

        self.assertTrue(
            indexers.enabled(
                {"jackettUrl": "http://j", "jackettApiKey": "k"}
            )
        )
        self.assertFalse(indexers.enabled({"jackettUrl": "http://j"}))
        # Prowlarr may run keyless behind a local-only auth switch.
        self.assertTrue(
            indexers.enabled(
                {"indexerType": "prowlarr", "prowlarrUrl": "http://p"}
            )
        )
        # A generic Torznab endpoint may be keyless too.
        self.assertTrue(
            indexers.enabled(
                {"indexerType": "torznab", "torznabUrl": "http://t"}
            )
        )
        self.assertTrue(
            downloader.enabled(
                {"downloaderType": "qbittorrent", "qbittorrentUrl": "http://qb"}
            )
        )
        self.assertFalse(downloader.enabled({}))
        self.assertFalse(
            downloader.enabled({"qbittorrentUrl": "http://qb"})
        )

    def test_an_explicit_switch_wins(self):
        from backend.services.indexer import specs as indexers

        self.assertFalse(
            indexers.enabled(
                {
                    "jackettUrl": "http://j",
                    "jackettApiKey": "k",
                    "indexerEnabled": False,
                }
            )
        )
        self.assertTrue(
            indexers.enabled(
                {"indexerType": "torznab", "torznabUrl": "http://t"}
            )
        )
        from backend.services import downloader

        self.assertTrue(
            downloader.enabled(
                {
                    "downloaderType": "qbittorrent",
                    "downloaderEnabled": "true",
                }
            )
        )

    def test_search_refuses_a_switched_off_jackett(self):
        from backend.ops import search as search_ops

        ctx = FakeCtx(
            {
                "jackettUrl": "http://j",
                "jackettApiKey": "k",
                "indexerEnabled": False,
            },
            {"query": "ABC-001"},
        )
        with self.assertRaises(PluginError) as caught:
            search_ops.run(ctx)
        self.assertEqual(caught.exception.code, "indexer.disabled")

    def test_a_search_can_name_its_provider(self):
        # The panel's "this search uses" line overrides the settings for one
        # request; the settings themselves stay as the default.
        from unittest import mock

        from backend.ops import search as search_ops
        from backend.services import indexer

        ctx = FakeCtx(
            {
                "jackettUrl": "http://j",
                "jackettApiKey": "k",
                "torznabUrl": "http://t",
            },
            {"query": "ABC-001", "type": "torznab"},
        )
        with mock.patch.object(
            indexer, "search", return_value={"ok": True}
        ) as search:
            # The answer echoes the provider that answered, for a pushed row's
            # provenance.
            self.assertEqual(
                search_ops.run(ctx), {"ok": True, "provider": "torznab"}
            )
        self.assertEqual(search.call_args.args[0]["indexerType"], "torznab")
        self.assertNotIn("indexerType", ctx.config)

    def test_the_site_list_can_name_its_provider(self):
        from unittest import mock

        from backend.ops import jackett_ops
        from backend.services import indexer

        ctx = FakeCtx(
            {
                "jackettUrl": "http://j",
                "jackettApiKey": "k",
                "torznabUrl": "http://t",
            },
            {"provider": "torznab"},
        )
        with mock.patch.object(
            indexer, "fetch_indexers", return_value=[]
        ) as fetch:
            self.assertEqual(
                jackett_ops.indexers(ctx), {"mode": "indexers", "indexers": []}
            )
        self.assertEqual(fetch.call_args.args[0]["indexerType"], "torznab")

    def test_the_auto_jackett_check_uses_the_typed_values(self):
        # The row checks what it holds, not only what was saved: a URL that
        # was just saved is what the reader is looking at.
        from backend.ops import diagnostics

        class Ctx:
            config = {"jackettUrl": "http://saved:9117", "jackettApiKey": "s"}

            def __init__(self, args):
                self._args = args

            def raw_arg(self, key, default=None):
                return self._args.get(key, default)

        with mock.patch.object(
            diagnostics.net,
            "request",
            return_value=(200, "<caps><server title='Jackett'/></caps>", {}),
        ) as request:
            result = diagnostics.indexer_check(
                Ctx(
                    {
                        "type": "jackett",
                        "url": "http://typed:9117/graphql",
                        "key": "typed",
                        "timeout": 3,
                    }
                )
            )

        self.assertEqual(result["mode"], "test_indexer")
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["detail"]["code"], "common.titled")
        self.assertIn("typed", request.call_args[0][0])
        self.assertEqual(request.call_args[1]["timeout"], 3)

    def test_the_auto_jackett_check_reports_failures(self):
        from backend.ops import diagnostics

        class Ctx:
            config = {"jackettUrl": "http://j:9117/graphql", "jackettApiKey": "k"}

            def raw_arg(self, key, default=None):
                return default

        cases = (
            (401, "common.keyRejected"),
            (0, "common.unreachable"),
            (500, "common.httpStatus"),
        )
        for status, code in cases:
            with mock.patch.object(
                diagnostics.net, "request", return_value=(status, "", {})
            ):
                result = diagnostics.indexer_check(Ctx())
            self.assertEqual(result["state"], "fail")
            self.assertEqual(result["detail"]["code"], code)

    def test_a_bad_key_answered_with_200_is_a_failure(self):
        # Jackett answers a wrong API key with HTTP 200 and an <error>
        # document; the status alone used to read as success.
        from backend.ops import diagnostics

        body = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<error code="100" description="Invalid API Key" />'
        )
        with mock.patch.object(
            diagnostics.net, "request", return_value=(200, body, {})
        ):
            ok, detail, hint = diagnostics.jackett_probe(
                "http://192.0.2.10:9117", "wrong"
            )
        self.assertFalse(ok)
        self.assertEqual(detail["code"], "common.errorResponse")
        self.assertEqual(detail["params"]["product"], "Jackett")
        self.assertEqual(detail["params"]["description"], "Invalid API Key")
        self.assertIsNone(hint)

    def test_a_200_that_is_not_torznab_is_a_failure(self):
        from backend.ops import diagnostics

        with mock.patch.object(
            diagnostics.net,
            "request",
            return_value=(200, "<html><body>hello</body></html>", {}),
        ):
            ok, detail, _hint = diagnostics.jackett_probe(
                "http://192.0.2.10", "k"
            )
        self.assertFalse(ok)
        self.assertEqual(detail["code"], "jackett.notTorznab")

        with mock.patch.object(
            diagnostics.net, "request", return_value=(200, "not xml", {})
        ):
            ok, detail, _hint = diagnostics.jackett_probe(
                "http://192.0.2.10", "k"
            )
        self.assertFalse(ok)
        self.assertEqual(detail["code"], "jackett.notTorznab")

    def test_a_caps_without_a_title_is_still_ok(self):
        from backend.ops import diagnostics

        with mock.patch.object(
            diagnostics.net,
            "request",
            return_value=(200, "<caps><server title='Jackett'/></caps>", {}),
        ):
            ok, detail, hint = diagnostics.jackett_probe(
                "http://j:9117", "k"
            )
        self.assertTrue(ok)
        self.assertEqual(detail["code"], "common.titled")
        self.assertEqual(detail["params"]["title"], "Jackett")
        self.assertIsNone(hint)

    def test_the_auto_jackett_check_needs_values(self):
        from backend.ops import diagnostics

        class Ctx:
            config = {}

            def raw_arg(self, key, default=None):
                return {"url": "", "key": ""}.get(key, default)

        with mock.patch.object(diagnostics.net, "request") as request:
            result = diagnostics.indexer_check(Ctx())

        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"]["code"], "common.missingConfig")
        self.assertEqual(result["detail"]["params"]["product"], "Jackett")
        request.assert_not_called()


class JackettVersionTest(unittest.TestCase):
    def test_the_base_is_derived_from_either_address(self):
        from backend.ops import diagnostics

        self.assertEqual(
            diagnostics._jackett_base("http://j:9117"), "http://j:9117"
        )
        self.assertEqual(
            diagnostics._jackett_base(
                "http://j:9117/api/v2.0/indexers/all/results/torznab/api"
            ),
            "http://j:9117",
        )

    def test_the_config_endpoint_names_app_version(self):
        from backend.ops import diagnostics

        with mock.patch.object(
            diagnostics.net,
            "request",
            return_value=(200, '{"app_version": "0.22.0.1"}', {}),
        ) as request:
            found = diagnostics._jackett_version("http://j:9117", "key")
        self.assertEqual(found, "0.22.0.1")
        self.assertIn(
            "/api/v2.0/server/config?apikey=key",
            request.call_args[0][0],
        )


class QbittorrentCheckTest(unittest.TestCase):
    """The automatic connection check behind the downloader switch."""

    class Ctx:
        config = {
            "qbittorrentUrl": "http://qb:8080",
            "qbittorrentUsername": "u",
            "qbittorrentPassword": "p",
            "downloaderType": "qbittorrent",
        }

        def __init__(self, args=None):
            self._args = args or {}

        def raw_arg(self, key, default=None):
            return self._args.get(key, default)

    def cookie(self):
        headers = Message()
        headers["Set-Cookie"] = "QBT_SID_8080=abc; HttpOnly"
        return headers

    def test_the_login_and_version_are_enough(self):
        from backend.ops import diagnostics

        responses = [(204, "", self.cookie()), (200, "v5.0.3", {})]
        with mock.patch.object(
            diagnostics.net, "request", side_effect=responses
        ) as request:
            result = diagnostics.downloader_check(self.Ctx())

        self.assertEqual(result["mode"], "test_downloader")
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["detail"]["code"], "common.ready")
        self.assertEqual(result["detail"]["params"]["product"], "qBittorrent")
        self.assertEqual(result["detail"]["params"]["version"], "v5.0.3")
        self.assertIn("/api/v2/auth/login", request.call_args_list[0][0][0])
        self.assertIn("/api/v2/app/version", request.call_args_list[1][0][0])

    def test_an_api_key_skips_the_login_and_carries_the_version(self):
        from backend.ops import diagnostics

        responses = [(200, "v5.2.0", {}), (200, "v5.2.0", {})]
        ctx = self.Ctx({"auth_mode": "token", "token": "qbt_abc123"})
        with mock.patch.object(
            diagnostics.net, "request", side_effect=responses
        ) as request:
            result = diagnostics.downloader_check(ctx)
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["version"], "v5.2.0")
        first = request.call_args_list[0]
        self.assertNotIn("/api/v2/auth/login", first[0][0])
        self.assertEqual(
            first.kwargs["headers"]["Authorization"], "Bearer qbt_abc123"
        )

    def test_a_refused_login_is_a_failure(self):
        from backend.ops import diagnostics

        with mock.patch.object(
            diagnostics.net, "request", return_value=(403, "banned", {})
        ):
            result = diagnostics.downloader_check(self.Ctx())
        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"]["code"], "qbittorrent.loginRefused")

    def test_bad_credentials_are_a_failure(self):
        from backend.ops import diagnostics

        with mock.patch.object(
            diagnostics.net, "request", return_value=(200, "Fails.", {})
        ):
            result = diagnostics.downloader_check(self.Ctx())
        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"]["code"], "qbittorrent.loginFailed")

    def test_an_unreachable_host_is_a_failure(self):
        from backend.ops import diagnostics

        with mock.patch.object(
            diagnostics.net, "request", return_value=(0, "refused", {})
        ):
            result = diagnostics.downloader_check(self.Ctx())
        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"]["code"], "common.unreachable")

    def test_a_login_without_a_cookie_is_a_failure(self):
        from backend.ops import diagnostics

        with mock.patch.object(
            diagnostics.net, "request", return_value=(200, "Ok.", {})
        ):
            result = diagnostics.downloader_check(self.Ctx())
        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"]["code"], "qbittorrent.noCookie")

    def test_a_rejected_session_is_a_failure(self):
        from backend.ops import diagnostics

        responses = [(200, "Ok.", self.cookie()), (403, "", {})]
        with mock.patch.object(
            diagnostics.net, "request", side_effect=responses
        ):
            result = diagnostics.downloader_check(self.Ctx())
        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"]["code"], "qbittorrent.sessionRejected")

    def test_another_downloader_is_a_failure(self):
        from backend.ops import diagnostics

        ctx = self.Ctx({"type": "deluge"})
        with mock.patch.object(diagnostics.net, "request") as request:
            result = diagnostics.downloader_check(ctx)
        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"]["code"], "downloader.unsupported")
        request.assert_not_called()

    def test_an_empty_url_fails_without_a_request(self):
        from backend.ops import diagnostics

        ctx = self.Ctx({"url": ""})
        with mock.patch.object(diagnostics.net, "request") as request:
            result = diagnostics.downloader_check(ctx)
        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"]["code"], "common.missingConfig")
        self.assertEqual(result["detail"]["params"]["product"], "qBittorrent")
        request.assert_not_called()

    def test_the_payload_wins_over_the_saved_values(self):
        from backend.ops import diagnostics

        ctx = self.Ctx({"url": "http://typed:8080", "password": "typed"})
        responses = [(204, "", self.cookie()), (200, "v4.6.7", {})]
        with mock.patch.object(
            diagnostics.net, "request", side_effect=responses
        ) as request:
            diagnostics.downloader_check(ctx)
        self.assertIn("http://typed:8080", request.call_args_list[0][0][0])
        data = request.call_args_list[0][1]["data"]
        self.assertEqual(data["password"], "typed")


class QbittorrentAddTest(unittest.TestCase):
    def write(self, status, body):
        login_headers = Message()
        login_headers["Set-Cookie"] = "QBT_SID_8080=abc; HttpOnly"
        responses = [
            (200, "Ok.", login_headers),
            (status, body, {}),
        ]
        with mock.patch.object(net, "request", side_effect=responses):
            return qbittorrent.push(
                "http://qb:8080", "u", "p", "magnet:?xt=abc", ""
            )

    def test_a_queued_202_is_a_success(self):
        # qBittorrent 5.3 answers with 202 before the torrent appears.
        result = self.write(
            202,
            '{"added_torrent_ids":[],"failure_count":0,'
            '"pending_count":1,"success_count":0}',
        )
        # Nothing to identify yet: the caller falls back to the magnet.
        self.assertEqual(result, {"hash": ""})

    def test_a_202_with_an_id_names_the_torrent(self):
        result = self.write(
            202,
            '{"added_torrent_ids":["abc123"],"failure_count":0,'
            '"pending_count":0,"success_count":1}',
        )
        self.assertEqual(result, {"hash": "abc123"})

    def test_a_202_where_every_item_failed_is_an_error(self):
        with self.assertRaises(PluginError) as caught:
            self.write(
                202,
                '{"added_torrent_ids":[],"failure_count":1,'
                '"pending_count":0,"success_count":0}',
            )
        self.assertEqual(caught.exception.code, "qbittorrent.addFailed")

    def test_a_200_fails_is_an_error(self):
        # qBittorrent ≤5.2 rejects with 200 + "Fails." rather than an error
        # status; the login path already treats that body the same way.
        with self.assertRaises(PluginError) as caught:
            self.write(200, "Fails.")
        self.assertEqual(caught.exception.code, "qbittorrent.addFailed")

    def test_a_200_ok_is_a_success(self):
        self.write(200, "Ok.")

    def test_a_200_with_no_body_stays_a_success(self):
        # Some versions answer 200 with nothing; only an explicit failure
        # string is a rejection.
        self.write(200, "")

    def test_a_204_is_a_success(self):
        self.write(204, "")

    def test_a_500_is_an_error(self):
        with self.assertRaises(PluginError) as caught:
            self.write(500, "boom")
        self.assertEqual(caught.exception.code, "qbittorrent.addFailed")

    def test_a_204_login_with_the_cookie_is_accepted(self):
        # qBittorrent 5.3 answers the login with 204 and no body.
        login_headers = Message()
        login_headers["Set-Cookie"] = "QBT_SID_8080=abc; HttpOnly"
        responses = [(204, "", login_headers), (200, "Ok.", {})]
        with mock.patch.object(net, "request", side_effect=responses):
            qbittorrent.push("http://qb:8080", "u", "p", "magnet:?xt=abc", "")


class TorznabUrlTest(unittest.TestCase):
    def test_root_url_is_completed(self):
        # The README documents the endpoint with a trailing `/api`.
        self.assertEqual(
            torznab.normalize_torznab_url("http://host:9117"),
            "http://host:9117/api/v2.0/indexers/all/results/torznab/api",
        )

    def test_the_documented_url_is_kept(self):
        url = "http://host:9117/api/v2.0/indexers/all/results/torznab/api"
        self.assertEqual(torznab.normalize_torznab_url(url), url)
        # …and a base without the tail gets it, not a second `/torznab`.
        self.assertEqual(
            torznab.normalize_torznab_url(
                "http://host:9117/api/v2.0/indexers/all/results/torznab"
            ),
            url,
        )

    def test_a_single_indexer_url_is_completed(self):
        self.assertEqual(
            torznab.normalize_torznab_url(
                "http://host:9117/api/v2.0/indexers/1337x/results/torznab"
            ),
            "http://host:9117/api/v2.0/indexers/1337x/results/torznab/api",
        )

    def test_partial_api_path_is_completed(self):
        self.assertEqual(
            torznab.normalize_torznab_url("http://host:9117/api/v2.0"),
            "http://host:9117/api/v2.0/torznab/api",
        )

    def test_trailing_slash_is_ignored(self):
        self.assertEqual(
            torznab.normalize_torznab_url("http://host:9117/"),
            "http://host:9117/api/v2.0/indexers/all/results/torznab/api",
        )

    def test_a_full_query_url_is_left_alone(self):
        url = "http://host:9117/api/v2.0/indexers/all/results/torznab/api?apikey=k"
        self.assertEqual(torznab.normalize_torznab_url(url), url)


class HumanSizeTest(unittest.TestCase):
    def test_unknown_size(self):
        self.assertEqual(torznab.human_size(0), "?")

    def test_units(self):
        self.assertEqual(torznab.human_size(1536), "1.5 KB")
        self.assertEqual(torznab.human_size(1610612736), "1.5 GB")


class TorznabParseTest(unittest.TestCase):
    def setUp(self):
        self.results = torznab.parse_torznab(TORZNAB_XML)

    def test_duplicate_infohashes_are_collapsed(self):
        hashes = [r["infohash"] for r in self.results]
        self.assertEqual(hashes.count("deadbeef"), 1)

    def test_infohash_is_read_from_the_magnet(self):
        self.assertEqual(self.results[0]["infohash"], "deadbeef")

    def test_freeleech_factor_is_read(self):
        self.assertEqual(self.results[0]["download_volume"], 0.0)

    def test_magnet_results_come_first(self):
        self.assertEqual(self.results[0]["seeders"], 42)
        self.assertEqual(self.results[1]["seeders"], 3)

    def test_indexer_is_read_from_the_item_element(self):
        self.assertEqual(self.results[0]["indexer"], "TorrentDownload")
        self.assertEqual(self.results[0]["indexer_id"], "torrentdownload")

    def test_bad_size_does_not_fail_the_item(self):
        self.assertEqual(self.results[1]["size"], 0)
        self.assertEqual(self.results[1]["size_human"], "?")

    def test_unparseable_xml_returns_an_empty_list(self):
        self.assertEqual(torznab.parse_torznab("<not-xml"), [])


class SearchUrlTest(unittest.TestCase):
    def test_the_limit_is_sent_to_jackett(self):
        url = torznab.search_url("https://j/api", "key", "ABC 001")
        self.assertIn("limit=100", url)

    def test_the_separator_depends_on_the_existing_query(self):
        self.assertIn("?apikey=", torznab.search_url("https://j/api", "k", "q"))
        self.assertIn(
            "&apikey=", torznab.search_url("https://j/api?x=1", "k", "q")
        )

    def test_the_category_and_limit_are_appended(self):
        url = torznab.search_url("https://j/api", "k", "q", "2000,5000", 40)
        self.assertIn("cat=2000,5000", url)
        self.assertIn("limit=40", url)

    def test_indexers_are_only_sanitized_ids(self):
        self.assertEqual(
            torznab.sanitize_indexers(["nyaasi", "bad id", "", "sukebei"]),
            ["nyaasi", "sukebei"],
        )
        self.assertEqual(torznab.sanitize_indexers("nyaasi"), [])

    def test_categories_must_be_a_number_list(self):
        self.assertEqual(torznab.sanitize_cat("2000,5000"), "2000,5000")
        self.assertEqual(torznab.sanitize_cat("2000;5000"), "")
        self.assertEqual(torznab.sanitize_cat(""), "")
        # A site may map categories outside the Newznab space.
        self.assertEqual(torznab.sanitize_cat("5070,100401"), "5070,100401")

    def test_the_indexer_url_replaces_the_aggregate_segment(self):
        base = (
            "http://j:9117/api/v2.0/indexers/all/results/torznab"
        )
        self.assertEqual(
            torznab.indexer_url(base, "nyaasi"),
            "http://j:9117/api/v2.0/indexers/nyaasi/results/torznab",
        )
        self.assertIsNone(torznab.indexer_url("https://j/torznab", "nyaasi"))


class IndexersFeedTest(unittest.TestCase):
    def test_only_configured_indexers_are_kept(self):
        xml = """<indexers>
          <indexer id="a" configured="true"><title>Site A</title></indexer>
          <indexer id="b" configured="false"><title>Site B</title></indexer>
          <indexer id="c"><title></title></indexer>
        </indexers>"""
        self.assertEqual(
            torznab.parse_indexers(xml),
            [{"id": "a", "name": "Site A"}, {"id": "c", "name": "c"}],
        )

    def test_a_broken_feed_is_empty(self):
        self.assertEqual(torznab.parse_indexers("<not-xml"), [])


class CapsParseTest(unittest.TestCase):
    def test_categories_and_subcategories_are_flattened(self):
        xml = """<caps>
          <categories>
            <category id="5000" name="TV">
              <subcat id="5070" name="Anime"/>
            </category>
            <category id="100401" name="Site Specific"/>
          </categories>
        </caps>"""
        self.assertEqual(
            torznab.parse_caps(xml),
            [
                {"id": "5000", "name": "TV"},
                {"id": "5070", "name": "Anime"},
                {"id": "100401", "name": "Site Specific"},
            ],
        )

    def test_a_missing_name_falls_back_to_the_id(self):
        xml = '<categories><category id="42"/></categories>'
        self.assertEqual(torznab.parse_caps(xml), [{"id": "42", "name": "42"}])

    def test_a_broken_feed_is_empty(self):
        self.assertEqual(torznab.parse_caps("<not-xml"), [])


class ProtocolTest(unittest.TestCase):
    """The process boundary: one stdout line, whatever happened."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def run_main(self, fragment):
        out = io.StringIO()
        argv = ["stashDiscoverLite.py", json.dumps(fragment)]
        with contextlib.redirect_stdout(out):
            backend_main.main(self.dir, argv)
        return out.getvalue()

    def lines(self, output):
        return [line for line in output.splitlines() if line.strip()]

    def test_a_store_op_answers_with_one_output_line(self):
        output = self.run_main(
            {"args": {"mode": "store", "op": "decisions.list", "payload": {}}}
        )
        lines = self.lines(output)
        self.assertEqual(len(lines), 1)
        payload = json.loads(lines[0])
        self.assertEqual(payload["output"], {"decisions": []})

    def test_an_unknown_mode_answers_with_one_error_line(self):
        output = self.run_main({"args": {"mode": "nope"}})
        lines = self.lines(output)
        self.assertEqual(len(lines), 1)
        payload = json.loads(lines[0])
        self.assertEqual(
            json.loads(payload["error"]),
            {"code": "main.unknownMode", "params": {"mode": "nope"}},
        )

    def test_a_store_call_is_refused_while_a_restore_runs(self):
        self.assertTrue(db_lock.acquire(self.dir))
        self.addCleanup(db_lock.release, self.dir)
        with mock.patch.object(
            backend_main, "_store", side_effect=AssertionError("must not run")
        ):
            output = self.run_main(
                {"args": {"mode": "store", "op": "decisions.list", "payload": {}}}
            )
        payload = json.loads(self.lines(output)[0])
        self.assertEqual(
            json.loads(payload["error"]), {"code": "common.databaseBusy"}
        )

    def test_a_second_database_operation_is_refused_at_the_gate(self):
        self.assertTrue(db_lock.acquire(self.dir))
        self.addCleanup(db_lock.release, self.dir)
        with mock.patch.object(
            backend_main, "_store", side_effect=AssertionError("must not run")
        ):
            output = self.run_main(
                {
                    "args": {
                        "mode": "store",
                        "op": "backup.restore",
                        "payload": {"name": "missing.sqlite"},
                    }
                }
            )
        payload = json.loads(self.lines(output)[0])
        self.assertEqual(
            json.loads(payload["error"]), {"code": "common.databaseBusy"}
        )

    def test_the_backend_sends_codes_the_catalog_knows(self):
        """Every message code has an English catalog entry, and vice versa."""
        from backend.core.messages import PARAMS

        catalog = json.loads(
            "\n".join(
                line
                for line in (
                    pathlib.Path(__file__).resolve().parents[2]
                    / "src"
                    / "messages"
                    / "en-GB.jsonc"
                )
                .read_text(encoding="utf-8")
                .splitlines()
                # The catalogs are JSONC: comments are full-line `//` notes.
                if not line.lstrip().startswith("//")
            )
        )
        keys = {
            key[len("server."):]
            for key in catalog
            if key.startswith("server.")
        }
        self.assertEqual(sorted(keys), sorted(PARAMS))

    def test_an_unknown_store_op_is_reported_and_exits(self):
        out = io.StringIO()
        argv = [
            "stashDiscoverLite.py",
            json.dumps({"args": {"mode": "store", "op": "nope"}}),
        ]
        with contextlib.redirect_stdout(out):
            with self.assertRaises(SystemExit) as caught:
                backend_main.main(self.dir, argv)
        self.assertEqual(caught.exception.code, 1)
        lines = self.lines(out.getvalue())
        self.assertEqual(len(lines), 1)
        self.assertIn("unknown store op: nope", json.loads(lines[0])["error"])


class IdentityTest(unittest.TestCase):
    def test_plugin_id_is_the_plugin_id(self):
        self.assertEqual(backend.PLUGIN_ID, "stashDiscoverLite")
