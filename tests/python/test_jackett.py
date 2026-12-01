"""Jackett's site list, its pruning and the unknown-site error."""

import json
import unittest
from unittest import mock

from backend.core.errors import PluginError
from backend.services.indexer import jackett

CFG = {
    "indexerType": "jackett",
    "jackettUrl": "http://j:9117/api/v2.0/indexers/all/results/torznab",
    "jackettApiKey": "k",
    "indexerEnabled": True,
}

CONFIGURED = (
    '<indexers><indexer id="nyaasi" configured="true">'
    "<title>Nyaa</title></indexer></indexers>"
)
EMPTY_FEED = '<rss version="2.0"><channel></channel></rss>'


def transport(routes):
    """A `net.request` stand-in: the first matching URL answers."""

    def request(url, timeout=None):
        for marker, answer in routes:
            if marker in url:
                return answer
        return 200, EMPTY_FEED, {}

    return request


class JackettPruneTest(unittest.TestCase):
    def test_a_provider_switch_drops_the_other_ids(self):
        with mock.patch.object(
            jackett.net,
            "request",
            side_effect=transport([("t=indexers", (200, CONFIGURED, {}))]),
        ):
            self.assertEqual(jackett._prune(CFG, ["2", "nyaasi", "3"]), ["nyaasi"])

    def test_an_unreadable_list_leaves_the_selection_alone(self):
        with mock.patch.object(
            jackett.net,
            "request",
            side_effect=transport([("t=indexers", (500, "no", {}))]),
        ):
            self.assertEqual(jackett._prune(CFG, ["2"]), ["2"])

    def test_an_empty_selection_asks_nothing(self):
        with mock.patch.object(jackett.net, "request") as request:
            self.assertEqual(jackett._prune(CFG, []), [])
        request.assert_not_called()


class JackettSearchTest(unittest.TestCase):
    def test_an_all_pruned_selection_falls_back_to_the_aggregate(self):
        seen = []

        def request(url, timeout=None):
            seen.append(url)
            if "t=indexers" in url:
                return 200, CONFIGURED, {}
            return 200, EMPTY_FEED, {}

        with mock.patch.object(jackett.net, "request", side_effect=request):
            jackett.search(CFG, "ABC-123", indexers=["2"])

        search_urls = [url for url in seen if "q=ABC-123" in url]
        self.assertTrue(search_urls)
        # The numeric id belonged to Prowlarr; it never reaches Jackett.
        self.assertFalse(any("/indexers/2/" in url for url in search_urls))

    def test_an_unknown_site_is_named_not_echoed(self):
        body = json.dumps(
            {"result": "error", "error": "Unknown indexer: 2", "stacktrace": " at X"}
        )
        with mock.patch.object(
            jackett.net,
            "request",
            side_effect=transport(
                [("t=indexers", (500, "no", {})), ("/indexers/2/", (500, body, {}))]
            ),
        ):
            with self.assertRaises(PluginError) as caught:
                jackett.search(CFG, "ABC-123", indexers=["2"])

        self.assertEqual(caught.exception.code, "indexer.unknownSite")
        self.assertEqual(caught.exception.params.get("site"), "2")

    def test_caps_skip_a_site_this_jackett_does_not_have(self):
        seen = []

        def request(url, timeout=None):
            seen.append(url)
            if "t=indexers" in url:
                return 200, CONFIGURED, {}
            return 200, "<caps><categories></categories></caps>", {}

        with mock.patch.object(jackett.net, "request", side_effect=request):
            jackett.fetch_caps(CFG, ["2"])

        self.assertFalse(any("t=caps" in url for url in seen))
