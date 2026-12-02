"""Redacting a downloader source before it is stored or logged.

The URL is the one a search index answers with; its key query parameter is
only needed for the request that fetches the release. A ledger row, a backup
and a Stash log keep the rest of the URL so the release is still identifiable.
"""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.urls import redact_source  # noqa: E402


class RedactSourceTest(unittest.TestCase):
    def test_an_indexer_key_is_removed_and_the_release_kept(self):
        url = (
            "http://prowlarr:9696/1/download"
            "?apikey=SECRET&file=ABC-002.torrent"
        )
        self.assertEqual(
            redact_source(url),
            "http://prowlarr:9696/1/download?file=ABC-002.torrent",
        )

    def test_every_known_key_spelling_is_removed_case_insensitively(self):
        url = (
            "https://indexer/download?APIKey=a&jackett_apikey=b"
            "&api_key=c&guid=123"
        )
        self.assertEqual(
            redact_source(url), "https://indexer/download?guid=123"
        )

    def test_a_url_with_no_key_is_returned_unchanged(self):
        url = "https://indexer/download?guid=123&file=x.torrent"
        self.assertEqual(redact_source(url), url)

    def test_a_magnet_link_is_left_alone(self):
        magnet = "magnet:?xt=urn:btih:abc&dn=x&tr=udp%3A%2F%2Ftracker"
        self.assertEqual(redact_source(magnet), magnet)

    def test_a_non_url_is_returned_as_text(self):
        self.assertEqual(redact_source("  local-file.torrent  "), "local-file.torrent")

    def test_a_url_that_loses_its_whole_query_still_parses(self):
        self.assertEqual(
            redact_source("https://indexer/download?apikey=SECRET"),
            "https://indexer/download",
        )


if __name__ == "__main__":
    unittest.main()
