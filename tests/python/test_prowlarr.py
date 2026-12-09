"""Prowlarr's v1 API and its probe, against a fake transport."""

import json
import unittest
from unittest import mock

from backend.core.errors import PluginError
from backend.ops import diagnostics
from backend.services.indexer import prowlarr

CFG = {
    "indexerType": "prowlarr",
    "prowlarrUrl": "http://p:9696",
    "prowlarrApiKey": "k",
}


class ProwlarrSearchTest(unittest.TestCase):
    def test_maps_a_release_onto_the_panel_row(self):
        body = json.dumps(
            [
                {
                    "title": "ABC-123",
                    "magnetUrl": "magnet:?xt=urn:btih:ABCDEF",
                    "downloadUrl": (
                        "http://p:9696/api/v1/search/download?link=x"
                    ),
                    "size": 1024,
                    "seeders": 3,
                    "leechers": 1,
                    "publishDate": "2026-01-01T00:00:00Z",
                    "indexer": "Site",
                    "indexerId": 4,
                    "infoHash": "ABCDEF",
                    "indexerFlags": ["G_Freeleech"],
                }
            ]
        )
        with mock.patch.object(
            prowlarr.net, "request", return_value=(200, body, {})
        ) as request:
            result = prowlarr.search(CFG, "ABC-123")

        row = result["results"][0]
        self.assertEqual(row["title"], "ABC-123")
        self.assertEqual(row["infohash"], "abcdef")
        self.assertEqual(row["seeders"], 3)
        self.assertEqual(row["indexer"], "Site")
        self.assertEqual(row["indexer_id"], "4")
        # The discount lives in `indexerFlags`; a freeleech flag is 0.
        self.assertEqual(row["download_volume"], 0)
        # Prowlarr's own download host takes the key; the magnet is untouched.
        self.assertIn("apikey=k", row["link"])
        self.assertEqual(row["magnet"], "magnet:?xt=urn:btih:ABCDEF")
        url = request.call_args[0][0]
        self.assertIn("/api/v1/search?", url)
        self.assertIn("query=ABC-123", url)
        self.assertEqual(request.call_args[1]["headers"]["X-Api-Key"], "k")

    def test_a_keyless_prowlarr_works(self):
        body = json.dumps([])
        keyless = {**CFG, "prowlarrApiKey": ""}
        with mock.patch.object(
            prowlarr.net, "request", return_value=(200, body, {})
        ) as request:
            prowlarr.search(keyless, "ABC-123")
        headers = request.call_args[1].get("headers") or {}
        self.assertNotIn("X-Api-Key", headers)

    def test_discounts_come_from_the_flags(self):
        self.assertEqual(prowlarr._download_volume(["G_Halfleech"]), 0.5)
        self.assertEqual(prowlarr._download_volume(["Freeleech75"]), 0.25)
        self.assertEqual(prowlarr._download_volume(["Freeleech25"]), 0.75)
        self.assertEqual(prowlarr._download_volume([]), -1)
        self.assertEqual(prowlarr._download_volume(["G_Internal"]), -1)

    def test_a_failed_search_is_an_indexer_error(self):
        with mock.patch.object(
            prowlarr.net, "request", return_value=(401, "no", {})
        ):
            with self.assertRaises(PluginError) as caught:
                prowlarr.search(CFG, "ABC-123")
        self.assertEqual(caught.exception.code, "indexer.requestFailed")

    def test_indexers_drop_the_disabled_ones(self):
        body = json.dumps(
            [
                {"id": 1, "name": "One", "enable": True},
                {"id": 2, "name": "Two", "enable": False},
                {"id": 3, "name": "Three"},
            ]
        )
        with mock.patch.object(
            prowlarr.net, "request", return_value=(200, body, {})
        ):
            indexers = prowlarr.fetch_indexers(CFG)
        self.assertEqual(
            indexers, [{"id": "1", "name": "One"}, {"id": "3", "name": "Three"}]
        )

    def test_caps_walk_the_subcategories(self):
        body = json.dumps(
            [
                {
                    "id": 7,
                    "enable": True,
                    "capabilities": {
                        "categories": [
                            {
                                "id": 2000,
                                "name": "Movies",
                                "subCategories": [
                                    {"id": 2040, "name": "Movies/Foreign"}
                                ],
                            }
                        ]
                    },
                }
            ]
        )
        with mock.patch.object(
            prowlarr.net, "request", return_value=(200, body, {})
        ):
            caps = prowlarr.fetch_caps(CFG, ["7"])
        self.assertEqual(
            caps["7"],
            [
                {"id": "2000", "name": "Movies"},
                {"id": "2040", "name": "Movies/Foreign"},
            ],
        )

    def test_the_search_keeps_only_enabled_indexer_ids(self):
        listing = json.dumps(
            [
                {"id": 1, "name": "One", "enable": True},
                {"id": 2, "name": "Two", "enable": False},
            ]
        )
        seen = []

        def request(url, headers=None, timeout=None):
            seen.append(url)
            if url.endswith("/api/v1/indexer"):
                return 200, listing, {}
            return 200, "[]", {}

        with mock.patch.object(prowlarr.net, "request", side_effect=request):
            prowlarr.search(CFG, "ABC-123", indexers=["1", "2"])

        search = next(url for url in seen if "/api/v1/search" in url)
        self.assertIn("indexerIds=1", search)
        self.assertNotIn("indexerIds=2", search)

    def test_an_unreadable_list_leaves_the_selection_alone(self):
        seen = []

        def request(url, headers=None, timeout=None):
            seen.append(url)
            if url.endswith("/api/v1/indexer"):
                return 500, "no", {}
            return 200, "[]", {}

        with mock.patch.object(prowlarr.net, "request", side_effect=request):
            prowlarr.search(CFG, "ABC-123", indexers=["1"])

        search = next(url for url in seen if "/api/v1/search" in url)
        self.assertIn("indexerIds=1", search)

    def test_an_all_pruned_selection_searches_every_indexer(self):
        listing = json.dumps([{"id": 3, "name": "Three", "enable": True}])
        seen = []

        def request(url, headers=None, timeout=None):
            seen.append(url)
            if url.endswith("/api/v1/indexer"):
                return 200, listing, {}
            return 200, "[]", {}

        with mock.patch.object(prowlarr.net, "request", side_effect=request):
            prowlarr.search(CFG, "ABC-123", indexers=["2"])

        search = next(url for url in seen if "/api/v1/search" in url)
        self.assertNotIn("indexerIds=", search)


class IndexerCheckTest(unittest.TestCase):
    class Ctx:
        config = {}

        def __init__(self, args):
            self._args = args

        def raw_arg(self, key, default=None):
            return self._args.get(key, default)

    def test_a_prowlarr_check_reads_the_status(self):
        with mock.patch.object(
            diagnostics.net,
            "request",
            return_value=(200, '{"version": "1.2.3"}', {}),
        ) as request:
            result = diagnostics.indexer_check(
                self.Ctx(
                    {
                        "type": "prowlarr",
                        "url": "http://p:9696",
                        "key": "k",
                    }
                )
            )
        self.assertEqual(result["mode"], "test_indexer")
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["detail"]["code"], "common.ready")
        self.assertEqual(result["detail"]["params"]["product"], "Prowlarr")
        self.assertEqual(result["detail"]["params"]["version"], "1.2.3")
        self.assertIn("/api/v1/system/status", request.call_args[0][0])

    def test_a_keyless_check_reads_the_status(self):
        with mock.patch.object(
            diagnostics.net,
            "request",
            return_value=(200, '{"version": "1.2.3"}', {}),
        ) as request:
            result = diagnostics.indexer_check(
                self.Ctx(
                    {
                        "type": "prowlarr",
                        "url": "http://p:9696",
                        "key": "",
                    }
                )
            )
        self.assertEqual(result["state"], "ok")
        self.assertNotIn("X-Api-Key", request.call_args[1].get("headers") or {})

    def test_an_unknown_provider_is_a_failure(self):
        result = diagnostics.indexer_check(self.Ctx({"type": "nzbget"}))
        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"]["code"], "indexer.unsupported")

    def test_a_generic_torznab_endpoint_is_supported(self):
        with mock.patch.object(
            diagnostics.net,
            "request",
            return_value=(200, "<caps><server title='NZBHydra'/></caps>", {}),
        ) as request:
            result = diagnostics.indexer_check(
                self.Ctx(
                    {
                        "type": "torznab",
                        "url": "http://nzb:5076/torznab",
                        "key": "",
                    }
                )
            )
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["detail"]["code"], "common.titled")
        self.assertEqual(result["detail"]["params"]["title"], "NZBHydra")
        self.assertIn("t=caps", request.call_args[0][0])
