"""The scraper-reading ops apply the reader's scraper chain.

`image.ensure` and `shots.cache` look up a media URL's rule through the
scraper service, and `catalog.search` writes rows whose `shots_status` reads
it; its chain and media scope live in module state. These tests replace the
handlers with one that records what the service sees, so a missing `SCRAPERS`
need fails here rather than silently using the default order.
"""

import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import source_search  # noqa: E402
from backend.ops import store as store_ops  # noqa: E402
from backend.services import scrapers  # noqa: E402
from backend.store.cache import images, shot_cache  # noqa: E402

CHAIN = '{"order": ["kink", "r18"], "disabled": ["data18"]}'


class FakeStash:
    def config(self):
        return {
            "scraperChain": CHAIN,
            "mediaScope": "shots",
            "shotsRoute": "cache",
        }


class MediaScraperConfigTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.addCleanup(scrapers.set_config, {})
        self.seen = {}

        def record(_conn, _payload, _plugin_dir, stash=None):
            self.seen = {
                "chain": scrapers.current_chain(),
                "shots": scrapers.shots_enabled(),
                "trailers": scrapers.trailers_enabled(),
                "route": scrapers.shots_route(),
            }
            return {"ok": True}

        self.record = record

    def assert_config_applied(self):
        self.assertEqual(self.seen["chain"]["order"], ["kink", "r18"])
        self.assertEqual(self.seen["chain"]["disabled"], {"data18"})
        self.assertTrue(self.seen["shots"])
        self.assertFalse(self.seen["trailers"])
        self.assertEqual(self.seen["route"], "cache")

    def test_image_ensure_reads_the_chain(self):
        with mock.patch.object(images, "ensure", self.record):
            result = store_ops.run(
                "image.ensure", {}, self._tmp.name, FakeStash()
            )
        self.assertEqual(result, {"ok": True})
        self.assert_config_applied()

    def test_shots_cache_reads_the_chain(self):
        with mock.patch.object(shot_cache, "ensure", self.record):
            result = store_ops.run(
                "shots.cache", {}, self._tmp.name, FakeStash()
            )
        self.assertEqual(result, {"ok": True})
        self.assert_config_applied()

    def test_catalog_search_reads_the_chain(self):
        with mock.patch.object(source_search, "run", self.record):
            result = store_ops.run(
                "catalog.search", {}, self._tmp.name, FakeStash()
            )
        self.assertEqual(result, {"ok": True})
        self.assert_config_applied()


if __name__ == "__main__":
    unittest.main()
