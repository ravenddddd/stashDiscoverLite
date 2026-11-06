"""Tests for the server-side entry point.

The plugin's Python half is still the upstream file, renamed. These tests pin
the pieces that are pure functions and therefore testable without a Stash
process: URL completion, size formatting, Torznab parsing and the plugin ID the
configuration lookup depends on.

Once backend/ exists this file moves with the code; the assertions stay.
"""

import contextlib
import importlib.util
import io
import json
import pathlib
import unittest
from email.message import Message
from unittest import mock

ENTRY = (
    pathlib.Path(__file__).resolve().parents[2]
    / "legacy"
    / "stashDiscoverRavend.py"
)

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


def load_entry():
    spec = importlib.util.spec_from_file_location(
        "stashdiscover_ravend_entry", ENTRY
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PushDownloadTest(unittest.TestCase):
    """qBittorrent accepts a magnet or a .torrent URL in the same field."""

    def setUp(self):
        self.mod = load_entry()

    def stash(self):
        class Stash:
            def get_plugin_config(self):
                return {
                    "downloaderType": "qbittorrent",
                    "downloaderUrl": "http://qb:8080",
                    "downloaderUsername": "u",
                    "downloaderPassword": "p",
                }

        return Stash()

    def run_push(self, magnet="", link=""):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            with mock.patch.object(self.mod, "_push_qbittorrent") as push:
                self.mod.do_push_download(self.stash(), magnet, link, "", False)
        return push, out.getvalue()

    def test_a_torrent_url_is_accepted(self):
        push, out = self.run_push(link="http://jackett/dl/x.torrent")
        push.assert_called_once()
        self.assertEqual(push.call_args[0][3], "http://jackett/dl/x.torrent")
        self.assertEqual(out, "")

    def test_the_magnet_wins_when_both_are_present(self):
        push, _ = self.run_push("magnet:?xt=abc", "http://jackett/dl/x.torrent")
        self.assertEqual(push.call_args[0][3], "magnet:?xt=abc")

    def test_a_missing_source_reports_an_error(self):
        push, out = self.run_push()
        push.assert_not_called()
        self.assertIn("error", json.loads(out))

    def test_an_unsupported_scheme_is_rejected(self):
        push, out = self.run_push(link="ftp://example/x")
        push.assert_not_called()
        self.assertIn("error", json.loads(out))


class QbittorrentAddTest(unittest.TestCase):
    def setUp(self):
        self.mod = load_entry()

    def run_add(self, status, body):
        login_headers = Message()
        login_headers["Set-Cookie"] = "QBT_SID_8080=abc; HttpOnly"
        responses = [
            (200, "Ok.", login_headers),
            (status, body, {}),
        ]
        out = io.StringIO()
        with mock.patch.object(self.mod, "http_request", side_effect=responses):
            with contextlib.redirect_stdout(out):
                self.mod._push_qbittorrent(
                    "http://qb:8080", "u", "p", "magnet:?xt=abc", "", False
                )
        return json.loads(out.getvalue())

    def test_a_queued_202_is_a_success(self):
        # qBittorrent 5.3 answers with 202 before the torrent appears.
        payload = self.run_add(
            202,
            '{"added_torrent_ids":[],"failure_count":0,'
            '"pending_count":1,"success_count":0}',
        )
        self.assertTrue(payload["output"]["ok"])

    def test_a_202_where_every_item_failed_is_an_error(self):
        payload = self.run_add(
            202,
            '{"added_torrent_ids":[],"failure_count":1,'
            '"pending_count":0,"success_count":0}',
        )
        self.assertIn("error", payload)

    def test_a_204_is_a_success(self):
        payload = self.run_add(204, "")
        self.assertTrue(payload["output"]["ok"])

    def test_a_500_is_an_error(self):
        payload = self.run_add(500, "boom")
        self.assertIn("error", payload)


class TorznabUrlTest(unittest.TestCase):
    def setUp(self):
        self.mod = load_entry()

    def test_root_url_is_completed(self):
        self.assertEqual(
            self.mod._normalize_torznab_url("http://host:9117"),
            "http://host:9117/api/v2.0/indexers/all/results/torznab",
        )

    def test_torznab_suffix_is_kept(self):
        url = "http://host:9117/api/v2.0/indexers/all/results/torznab"
        self.assertEqual(self.mod._normalize_torznab_url(url), url)

    def test_partial_api_path_is_completed(self):
        self.assertEqual(
            self.mod._normalize_torznab_url("http://host:9117/api/v2.0"),
            "http://host:9117/api/v2.0/torznab",
        )

    def test_trailing_slash_is_ignored(self):
        self.assertEqual(
            self.mod._normalize_torznab_url("http://host:9117/"),
            "http://host:9117/api/v2.0/indexers/all/results/torznab",
        )


class HumanSizeTest(unittest.TestCase):
    def setUp(self):
        self.mod = load_entry()

    def test_unknown_size(self):
        self.assertEqual(self.mod._human_size(0), "?")

    def test_units(self):
        self.assertEqual(self.mod._human_size(1536), "1.5 KB")
        self.assertEqual(self.mod._human_size(1610612736), "1.5 GB")


class TorznabParseTest(unittest.TestCase):
    def setUp(self):
        self.mod = load_entry()
        self.results = self.mod._parse_torznab(TORZNAB_XML)

    def test_duplicate_infohashes_are_collapsed(self):
        # Three items, two of them the same torrent from different indexers.
        self.assertEqual(len(self.results), 2)
        self.assertEqual(self.results[0]["indexer"], "TorrentDownload")

    def test_infohash_is_read_from_the_magnet(self):
        self.assertEqual(self.results[0]["infohash"], "deadbeef")

    def test_freeleech_factor_is_read(self):
        self.assertEqual(self.results[0]["download_volume"], 0)
        second = next(r for r in self.results if r["title"].endswith("720p"))
        self.assertEqual(second["download_volume"], -1)

    def test_magnet_results_come_first(self):
        self.assertTrue(self.results[0]["magnet"].startswith("magnet:"))
        self.assertEqual(self.results[0]["seeders"], 42)

    def test_indexer_is_read_from_the_item_element(self):
        self.assertEqual(self.results[0]["indexer"], "TorrentDownload")

    def test_bad_size_does_not_fail_the_item(self):
        second = next(r for r in self.results if r["title"].endswith("720p"))
        self.assertEqual(second["size"], 0)
        self.assertEqual(second["size_human"], "?")

    def test_unparseable_xml_returns_an_empty_list(self):
        self.assertEqual(self.mod._parse_torznab("<not-xml"), [])


class SearchUrlTest(unittest.TestCase):
    def setUp(self):
        self.mod = load_entry()

    def test_the_limit_is_sent_to_jackett(self):
        url = self.mod._search_url("https://j/api", "key", "ABC 001")
        self.assertIn("limit=100", url)
        self.assertIn("q=ABC%20001", url)
        self.assertIn("apikey=key", url)

    def test_the_separator_depends_on_the_existing_query(self):
        self.assertIn("?apikey=", self.mod._search_url("https://j/api", "k", "q"))
        self.assertIn("&apikey=", self.mod._search_url("https://j/api?x=1", "k", "q"))

    def test_the_category_and_limit_are_appended(self):
        url = self.mod._search_url("https://j/api", "k", "q", "2000,5000", 40)
        self.assertIn("cat=2000,5000", url)
        self.assertIn("limit=40", url)

    def test_indexers_are_only_sanitized_ids(self):
        self.assertEqual(
            self.mod._sanitize_indexers(["nyaasi", "bad id", "", "sukebei"]),
            ["nyaasi", "sukebei"],
        )
        self.assertEqual(self.mod._sanitize_indexers("nyaasi"), [])

    def test_categories_must_be_a_number_list(self):
        self.assertEqual(self.mod._sanitize_cat("2000,5000"), "2000,5000")
        self.assertEqual(self.mod._sanitize_cat("2000;5000"), "")
        self.assertEqual(self.mod._sanitize_cat(""), "")
        # Indexers can define ids beyond Newznab's four digits (M-Team's
        # 100401), and those have to survive the check.
        self.assertEqual(self.mod._sanitize_cat("5070,100401"), "5070,100401")

    def test_the_indexer_url_replaces_the_aggregate_segment(self):
        base = "https://j/api/v2.0/indexers/all/results/torznab"
        self.assertEqual(
            self.mod._indexer_url(base, "nyaasi"),
            "https://j/api/v2.0/indexers/nyaasi/results/torznab",
        )
        self.assertIsNone(self.mod._indexer_url("https://j/torznab", "nyaasi"))


class IndexersFeedTest(unittest.TestCase):
    def setUp(self):
        self.mod = load_entry()

    def test_only_configured_indexers_are_kept(self):
        xml = (
            '<indexers>'
            '<indexer id="a" configured="true"><title>A</title></indexer>'
            '<indexer id="b" configured="false"><title>B</title></indexer>'
            '<indexer id="c"><title>C</title></indexer>'
            "</indexers>"
        )
        self.assertEqual(
            self.mod._parse_indexers(xml),
            [{"id": "a", "name": "A"}, {"id": "c", "name": "C"}],
        )

    def test_a_broken_feed_is_empty(self):
        self.assertEqual(self.mod._parse_indexers("<not-xml"), [])


class CapsParseTest(unittest.TestCase):
    def setUp(self):
        self.mod = load_entry()

    def test_categories_and_subcategories_are_flattened(self):
        xml = (
            "<caps><categories>"
            '<category id="5070" name="TV/Anime">'
            '<subcat id="100401" name="Movie/SD"/>'
            "</category>"
            "</categories></caps>"
        )
        self.assertEqual(
            self.mod._parse_caps(xml),
            [
                {"id": "5070", "name": "TV/Anime"},
                {"id": "100401", "name": "Movie/SD"},
            ],
        )

    def test_an_id_is_listed_once(self):
        xml = (
            "<caps><categories>"
            '<category id="2000" name="Movies">'
            '<subcat id="2000" name="Movies"/>'
            "</category>"
            '<category id="2000" name="Movies again"/>'
            "</categories></caps>"
        )
        self.assertEqual(
            self.mod._parse_caps(xml),
            [{"id": "2000", "name": "Movies"}],
        )

    def test_a_missing_name_falls_back_to_the_id(self):
        xml = '<caps><categories><category id="2000"/></categories></caps>'
        self.assertEqual(
            self.mod._parse_caps(xml),
            [{"id": "2000", "name": "2000"}],
        )

    def test_a_broken_feed_is_empty(self):
        self.assertEqual(self.mod._parse_caps("<not-xml"), [])


class IdentityTest(unittest.TestCase):
    def test_plugin_id_is_the_plugin_id(self):
        # The configuration lookup (configuration.plugins[PLUGIN_ID]) silently
        # returns nothing if this drifts from the manifest's file name.
        self.assertEqual(load_entry().PLUGIN_ID, "stashDiscover-ravend")


if __name__ == "__main__":
    unittest.main()
