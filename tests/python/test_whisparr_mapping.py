"""Resolving Whisparr root mappings at import and upgrade time."""

import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services.whisparr import mapping  # noqa: E402


def cfg_with(roots):
    return {"whisparrRoots": json.dumps(roots)}


def row(provider="whisparr", path_from="/old", path_to="/wrong"):
    return {"provider": provider, "path_from": path_from, "path_to": path_to}


class ParseRootsTest(unittest.TestCase):
    def test_reads_both_spellings_and_defaults_the_probe_on(self):
        roots = mapping.parse_roots(
            [
                {"root": " /data/a ", "stashPath": " /stash/a "},
                {"root": "/data/b", "stash_path": "/stash/b", "probe": False},
                "junk",
            ]
        )
        self.assertEqual(
            roots,
            [
                {"root": "/data/a", "stash_path": "/stash/a", "probe": True},
                {"root": "/data/b", "stash_path": "/stash/b", "probe": False},
            ],
        )

    def test_bad_json_or_shape_is_empty(self):
        self.assertEqual(mapping.parse_roots("{not json"), [])
        self.assertEqual(mapping.parse_roots({"root": "/data"}), [])


class MappingTest(unittest.TestCase):
    def test_picks_the_matching_root_and_prefers_the_longest(self):
        roots = [
            {"root": "/data", "stash_path": "/stash/root"},
            {"root": "/data/archive", "stash_path": "/stash/archive"},
        ]
        self.assertEqual(
            mapping.mapping_for("/data/archive/a.mkv", roots, ("", "")),
            ("/data/archive", "/stash/archive"),
        )
        self.assertEqual(
            mapping.mapping_for("/data/other/a.mkv", roots, ("", "")),
            ("/data", "/stash/root"),
        )

    def test_root_boundaries_and_case(self):
        roots = [
            {"root": "/Media/Downloads", "stash_path": "/stash/downloads"},
            {"root": "/data/ab", "stash_path": "/stash/ab"},
        ]
        self.assertEqual(
            mapping.mapping_for("/media/downloads/a.mkv", roots, ("", "")),
            ("/Media/Downloads", "/stash/downloads"),
        )
        self.assertEqual(
            mapping.mapping_for("/data/a/file.mkv", roots, ("", "")),
            ("", ""),
        )

    def test_skips_roots_without_a_stash_side_and_falls_back(self):
        roots = [{"root": "/data", "stash_path": ""}]
        self.assertEqual(
            mapping.mapping_for("/data/a.mkv", roots, ("/old", "/wrong")),
            ("/old", "/wrong"),
        )

    def test_a_whisparr_row_uses_the_current_settings_first(self):
        cfg = cfg_with([{"root": "/data", "stashPath": "/stash"}])
        self.assertEqual(
            mapping.row_mapping(cfg, row(), "/data/a.mkv"),
            ("/data", "/stash"),
        )

    def test_a_whisparr_row_falls_back_to_its_stored_pair(self):
        cfg = cfg_with([{"root": "/data", "stashPath": "/stash"}])
        self.assertEqual(
            mapping.row_mapping(cfg, row(), "/elsewhere/a.mkv"),
            ("/old", "/wrong"),
        )

    def test_other_downloaders_keep_their_stored_pair(self):
        cfg = cfg_with([{"root": "/data", "stashPath": "/stash"}])
        self.assertEqual(
            mapping.row_mapping(
                cfg, row(provider="qbittorrent"), "/data/a.mkv"
            ),
            ("/old", "/wrong"),
        )


if __name__ == "__main__":
    unittest.main()
