"""Tests for URL identity keys.

The rules are the whole design: two rows are the same film when their key sets
intersect, so a wrong key silently merges unrelated films and a missed one
splits a film in two. Everything here is a rule written down in
`backend/services/urls.py`.
"""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import urls  # noqa: E402


class NormalizeTest(unittest.TestCase):
    def test_drops_the_scheme_www_and_trailing_slash(self):
        self.assertEqual(
            urls.normalize("https://www.StashDB.org/scenes/01a1/"),
            "stashdb.org/scenes/01a1",
        )
        self.assertEqual(
            urls.normalize("http://stashdb.org/scenes/01a1"),
            "stashdb.org/scenes/01a1",
        )

    def test_drops_query_and_fragment(self):
        self.assertEqual(
            urls.normalize(
                "https://www.dmm.co.jp/digital/videoa/-/detail/=/cid=abc123/"
                "?i3_ref=list&i3_ord=3#top"
            ),
            "dmm.co.jp/digital/videoa/-/detail/=/cid=abc123",
        )

    def test_lower_cases_the_path(self):
        self.assertEqual(
            urls.normalize("https://attackers.net/Works/ABC"),
            "attackers.net/works/abc",
        )

    def test_keeps_a_non_default_port_and_drops_a_default_one(self):
        self.assertEqual(
            urls.normalize("https://box.local:8443/scenes/1"),
            "box.local:8443/scenes/1",
        )
        self.assertEqual(urls.normalize("https://box.local:443/scenes/1"),
                         "box.local/scenes/1")

    def test_rejects_what_cannot_be_a_page(self):
        for value in ("", "   ", None, 42, "magnet:?xt=urn:x",
                      "ftp://box/scenes/1", "not a url"):
            self.assertEqual(urls.normalize(value), "", repr(value))

    def test_a_host_only_url_is_its_own_key(self):
        self.assertEqual(urls.normalize("https://www.dmm.co.jp/"), "dmm.co.jp")


class KeyListTest(unittest.TestCase):
    def test_accepts_store_objects_and_plain_strings(self):
        self.assertEqual(
            urls.key_list([
                {"url": "https://a.test/1", "site": "A"},
                "https://b.test/2/",
                {"url": "https://a.test/1"},
                {"nope": 1},
            ]),
            ["a.test/1", "b.test/2"],
        )

    def test_ignores_unusable_entries(self):
        self.assertEqual(urls.key_list(None), [])
        self.assertEqual(urls.key_list([None, {}, "", {"url": ""}]), [])


class SceneKeysTest(unittest.TestCase):
    def test_adds_the_rows_own_source_page(self):
        self.assertEqual(
            urls.scene_keys(
                "https://javstash.org/graphql", "AbC", ["https://dmm.co.jp/x"]
            ),
            ["dmm.co.jp/x", "javstash.org/scenes/abc"],
        )

    def test_the_source_page_is_not_duplicated_when_listed(self):
        self.assertEqual(
            urls.scene_keys(
                "https://javstash.org/graphql",
                "abc",
                ["https://javstash.org/scenes/abc/"],
            ),
            ["javstash.org/scenes/abc"],
        )

    def test_a_bare_endpoint_still_yields_a_page_key(self):
        self.assertEqual(
            urls.scene_keys("https://box.local", "1", []),
            ["box.local/scenes/1"],
        )

    def test_the_web_base_drops_the_graphql_suffix(self):
        for endpoint in (
            "https://box.local/graphql",
            "https://box.local/graphql/",
            "https://box.local/api/graphql",
        ):
            self.assertEqual(
                urls.source_page_key(endpoint, "1"), "box.local/scenes/1"
            )
