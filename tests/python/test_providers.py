"""The provider facades: one implementation each, chosen by the settings."""

import unittest
from unittest import mock

from backend.errors import PluginError
from backend.services import downloader, indexer, jackett, qbittorrent

CFG = {
    "jackettUrl": "http://j",
    "jackettApiKey": "k",
    "downloaderUrl": "http://qb:8080/",
    "downloaderUsername": "u",
    "downloaderPassword": "p",
}


class IndexerProviderTest(unittest.TestCase):
    def test_the_default_provider_is_jackett(self):
        with mock.patch.object(
            jackett, "search", return_value={"hits": []}
        ) as search:
            result = indexer.search(CFG, "q")
        self.assertEqual(result, {"hits": []})
        search.assert_called_once_with(CFG, "q", "", None)

    def test_the_switch_reaches_the_provider(self):
        with mock.patch.object(jackett, "require_enabled") as require:
            indexer.require_enabled(CFG)
        require.assert_called_once_with(CFG)

    def test_an_unknown_provider_is_refused(self):
        with self.assertRaises(PluginError) as caught:
            indexer.provider({"indexerType": "prowlarr"})
        self.assertEqual(caught.exception.code, "indexer.unsupported")


class DownloaderProviderTest(unittest.TestCase):
    def test_the_default_provider_is_qbittorrent(self):
        with mock.patch.object(qbittorrent, "push") as push:
            downloader.push(CFG, "magnet:?xt=abc", "/save")
        push.assert_called_once_with(
            "http://qb:8080", "u", "p", "magnet:?xt=abc", "/save"
        )

    def test_an_unknown_provider_is_refused(self):
        with self.assertRaises(PluginError) as caught:
            downloader.provider({"downloaderType": "transmission"})
        self.assertEqual(caught.exception.code, "downloader.unsupported")
