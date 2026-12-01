"""The indexer descriptor table and the generic Torznab provider."""

import pathlib
import sys
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.errors import PluginError  # noqa: E402
from backend.services import indexer  # noqa: E402
from backend.services.indexer import generic as generic_torznab  # noqa: E402
from backend.services.indexer import specs as indexers  # noqa: E402

CFG = {
    "indexerType": "torznab",
    "torznabUrl": "http://nzb:5076/torznab",
    "torznabApiKey": "",
}

RESULT = """<?xml version="1.0"?>
<rss xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
    <item>
      <title>ABC-123 1080p</title>
      <guid>https://nzb/1</guid>
      <link>https://nzb/1.torrent</link>
      <size>1000</size>
      <torznab:attr name="seeders" value="4"/>
      <torznab:attr name="infohash" value="ABC"/>
    </item>
  </channel>
</rss>"""

CAPS = """<?xml version="1.0"?>
<caps><server title="NZBHydra"/><categories>
  <category id="2000" name="Movies"/>
</categories></caps>"""


class SpecTest(unittest.TestCase):
    def test_an_unset_type_is_jackett(self):
        self.assertEqual(indexers.chosen({}), "jackett")
        self.assertEqual(indexers.chosen({"indexerType": " "}), "jackett")
        self.assertEqual(indexers.spec_for({})["name"], "Jackett")

    def test_an_unknown_type_is_an_error(self):
        with self.assertRaises(PluginError) as caught:
            indexers.spec("nzbget")
        self.assertEqual(caught.exception.code, "indexer.unsupported")
        with self.assertRaises(PluginError):
            indexer.provider({"indexerType": "nzbget"})

    def test_each_spec_reads_its_own_pair(self):
        self.assertEqual(indexers.url(CFG), "http://nzb:5076/torznab")
        self.assertEqual(indexers.key(CFG), "")
        self.assertTrue(indexers.enabled(CFG))
        self.assertTrue(
            indexers.enabled(
                {"indexerType": "torznab", "torznabUrl": "http://t"}
            )
        )
        self.assertFalse(indexers.enabled({}))

    def test_the_facade_returns_the_torznab_provider(self):
        self.assertIs(
            indexer.provider(CFG), generic_torznab
        )


class GenericTorznabTest(unittest.TestCase):
    def test_a_search_is_one_keyless_query(self):
        with mock.patch.object(
            generic_torznab.net, "request", return_value=(200, RESULT, {})
        ) as request:
            result = generic_torznab.search(CFG, "ABC-123", cat="2000")
        url = request.call_args[0][0]
        self.assertIn("q=ABC-123", url)
        self.assertIn("cat=2000", url)
        self.assertNotIn("apikey=", url)
        self.assertEqual(result["count"], 1)
        self.assertEqual(result["results"][0]["title"], "ABC-123 1080p")

    def test_caps_are_keyed_by_the_implicit_site(self):
        with mock.patch.object(
            generic_torznab.net, "request", return_value=(200, CAPS, {})
        ):
            caps = generic_torznab.fetch_caps(CFG, [])
        self.assertEqual(
            caps[generic_torznab.CAPS_ID][0],
            {"id": "2000", "name": "Movies"},
        )

    def test_no_site_list(self):
        self.assertEqual(generic_torznab.fetch_indexers(CFG), [])

    def test_a_disabled_provider_sends_nothing(self):
        cfg = dict(CFG, indexerEnabled=False)
        with mock.patch.object(generic_torznab.net, "request") as request:
            with self.assertRaises(PluginError) as caught:
                generic_torznab.require_enabled(cfg)
        self.assertEqual(caught.exception.code, "indexer.disabled")
        request.assert_not_called()


if __name__ == "__main__":
    unittest.main()
