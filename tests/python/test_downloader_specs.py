"""The downloader descriptor table and a provider added only for the test."""

import pathlib
import sys
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.errors import PluginError  # noqa: E402
from backend.services import downloader  # noqa: E402
from backend.services.downloader import specs  # noqa: E402

FAKE = {
    "name": "Fake",
    "probe": "fake",
    "url_key": "qbittorrentUrl",
    "user_key": "qbittorrentUsername",
    "password_key": "qbittorrentPassword",
    "import_from_key": "qbittorrentImportFrom",
    "import_to_key": "qbittorrentImportTo",
    "location": "directory",
    "label_field": "labels",
    "caps": {
        "sequential": False,
        "firstLast": False,
        "categories": False,
        "listDirectory": False,
        "removeTags": False,
    },
    "claims_by_tag": False,
    "paused_state": "off",
    "stopped": lambda state: str(state or "").strip() == "off",
}


class SpecTest(unittest.TestCase):
    def test_an_unset_provider_is_not_configured(self):
        self.assertEqual(specs.chosen({}), "")
        with self.assertRaises(PluginError) as caught:
            specs.spec("")
        self.assertEqual(caught.exception.code, "downloader.notConfigured")

    def test_an_unknown_provider_is_unsupported(self):
        with self.assertRaises(PluginError) as caught:
            specs.spec("deluge")
        self.assertEqual(caught.exception.code, "downloader.unsupported")

    def test_a_new_provider_is_one_spec_and_one_module(self):
        module = mock.Mock()
        cfg = {"downloaderType": "fake", "qbittorrentUrl": "http://fake:1"}
        with mock.patch.dict(specs.SPECS, {"fake": FAKE}), mock.patch.dict(
            downloader.PROVIDERS, {"fake": module}
        ):
            self.assertTrue(downloader.enabled(cfg))
            self.assertEqual(
                downloader.endpoint(cfg), ("http://fake:1", "", "")
            )
            self.assertTrue(downloader.stopped("fake", "off"))
            self.assertFalse(downloader.stopped("fake", "running"))
            downloader.push(cfg, "magnet:?xt=abc")
        module.push.assert_called_once_with(
            "http://fake:1", "", "", "magnet:?xt=abc", "", None
        )

    def test_the_known_providers_differ_where_the_clients_do(self):
        self.assertEqual(specs.SPECS["qbittorrent"]["location"], "category")
        self.assertEqual(specs.SPECS["transmission"]["location"], "directory")
        self.assertTrue(
            specs.SPECS["qbittorrent"]["caps"]["listDirectory"]
        )
        self.assertFalse(
            specs.SPECS["transmission"]["caps"]["listDirectory"]
        )
        self.assertTrue(specs.SPECS["qbittorrent"]["claims_by_tag"])
        self.assertFalse(specs.SPECS["transmission"]["claims_by_tag"])


if __name__ == "__main__":
    unittest.main()
