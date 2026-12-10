"""The provider facades: one implementation each, chosen by the settings."""

import unittest
from unittest import mock

from backend.core.errors import PluginError
from backend.services import downloader, indexer
from backend.services.downloader import qbittorrent, transmission
from backend.services.indexer import jackett

CFG = {
    "downloaderType": "qbittorrent",
    "jackettUrl": "http://j",
    "jackettApiKey": "k",
    "qbittorrentUrl": "http://qb:8080/",
    "qbittorrentUsername": "u",
    "qbittorrentPassword": "p",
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
            indexer.provider({"indexerType": "nzbget"})
        self.assertEqual(caught.exception.code, "indexer.unsupported")

    def test_the_generic_torznab_provider_is_selectable(self):
        from backend.services.indexer import generic as generic_torznab

        self.assertIs(
            indexer.provider({"indexerType": "torznab"}), generic_torznab
        )


class DownloaderProviderTest(unittest.TestCase):
    def test_every_exported_name_exists(self):
        # `__all__` is a second copy of the facade's names, so a rename has to
        # reach both; `import *` would only fail at its use otherwise.
        missing = [
            name for name in downloader.__all__ if not hasattr(downloader, name)
        ]
        self.assertEqual(missing, [])

    def test_the_configured_provider_is_qbittorrent(self):
        with mock.patch.object(qbittorrent, "push") as push:
            downloader.push(CFG, "magnet:?xt=abc", "/save")
        push.assert_called_once_with(
            "http://qb:8080", "u", "p", "magnet:?xt=abc", "/save", None
        )

    def test_transmission_uses_its_own_values(self):
        cfg = {
            **CFG,
            "downloaderType": "transmission",
            "transmissionUrl": "http://t:9091/",
            "transmissionUsername": "tu",
            "transmissionPassword": "tp",
        }
        with mock.patch.object(transmission, "push") as push:
            downloader.push(cfg, "magnet:?xt=abc", "/save")
        push.assert_called_once_with(
            "http://t:9091", "tu", "tp", "magnet:?xt=abc", "/save", None
        )

    def test_an_unknown_provider_is_refused(self):
        with self.assertRaises(PluginError) as caught:
            downloader.provider({"downloaderType": "deluge"})
        self.assertEqual(caught.exception.code, "downloader.unsupported")
