"""The named download policies: parsing, resolution and the row snapshot."""

import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import download_profiles as profiles  # noqa: E402

CFG = {"downloaderType": "qbittorrent"}
SOURCE = "https://javstash.org/graphql"


def cfg_with(*profiles_in):
    return {**CFG, "downloadProfiles": json.dumps(list(profiles_in))}


class ProfilesTest(unittest.TestCase):
    def test_the_default_policy_starts_empty_and_pushes_only(self):
        only = profiles.all_profiles(CFG, "qbittorrent")
        self.assertEqual(len(only), 1)
        self.assertEqual(only[0]["id"], profiles.BUILTIN_ID)
        self.assertEqual(only[0]["pathFrom"], "")
        self.assertEqual(only[0]["pathTo"], "")
        # No mapping means nothing can be imported until it is configured.
        self.assertTrue(only[0]["downloadOnly"])

    def test_a_policy_owns_a_source_and_the_default_catches_the_rest(self):
        cfg = cfg_with(
            {
                "id": "hentai",
                "name": "Hentai",
                "provider": "qbittorrent",
                "sources": [SOURCE],
                "pathFrom": "/dl/h",
                "pathTo": "/media/h",
            }
        )
        chosen, why = profiles.resolve(cfg, SOURCE, provider="qbittorrent")
        self.assertEqual((chosen["id"], why), ("hentai", "source"))
        # Matching is on the endpoint, whatever its case.
        chosen, why = profiles.resolve(
            cfg, SOURCE.upper(), provider="qbittorrent"
        )
        self.assertEqual((chosen["id"], why), ("hentai", "source"))
        chosen, why = profiles.resolve(
            cfg, "https://stashdb.org/graphql", provider="qbittorrent"
        )
        self.assertEqual((chosen["id"], why), (profiles.BUILTIN_ID, "default"))

    def test_a_manual_pick_wins_over_the_source_owner(self):
        cfg = cfg_with(
            {
                "id": "hentai",
                "name": "Hentai",
                "provider": "qbittorrent",
                "sources": [SOURCE],
            },
            {"id": "four-k", "name": "4K", "provider": "qbittorrent"},
        )
        chosen, why = profiles.resolve(
            cfg, SOURCE, "four-k", provider="qbittorrent"
        )
        self.assertEqual((chosen["id"], why), ("four-k", "manual"))
        # Picking the default is a real choice, not "resolve again".
        chosen, why = profiles.resolve(
            cfg, SOURCE, profiles.BUILTIN_ID, provider="qbittorrent"
        )
        self.assertEqual((chosen["id"], why), (profiles.BUILTIN_ID, "manual"))

    def test_a_stored_default_keeps_its_edits(self):
        # The default is editable like any policy: once saved, its mapping and
        # actions win over the old import-path pair.
        cfg = cfg_with(
            {
                "id": "default",
                "name": "Default",
                "provider": "qbittorrent",
                "category": "hentai",
                "pathFrom": "/srv/dl",
                "pathTo": "/media",
            }
        )
        chosen, why = profiles.resolve(
            cfg, "https://stashdb.org/graphql", provider="qbittorrent"
        )
        self.assertEqual(why, "default")
        self.assertEqual(chosen["pathFrom"], "/srv/dl")
        self.assertTrue(chosen["builtin"])
        self.assertEqual(profiles.mapping(chosen), ("/srv/dl", "/media"))

    def test_unreadable_stored_json_leaves_only_the_default(self):
        cfg = {**CFG, "downloadProfiles": "{not json"}
        only = profiles.all_profiles(cfg, "qbittorrent")
        self.assertEqual([item["id"] for item in only], [profiles.BUILTIN_ID])

    def test_the_labels_carry_the_claim_tag_once(self):
        profile = {"tags": "sdl, hentai"}
        self.assertEqual(
            profiles.label_values(profile, "sdl-abc123"),
            ["sdl", "hentai", "sdl-abc123"],
        )
        self.assertEqual(profiles.label_values({"tags": "sdl-abc123"}, "sdl-abc123"),
                         ["sdl-abc123"])

    def test_the_two_downloaders_policies_do_not_mix(self):
        cfg = {
            "downloaderType": "transmission",
            "downloadProfiles": json.dumps(
                [
                    {
                        "id": "qb",
                        "name": "QB",
                        "provider": "qbittorrent",
                        "sources": [SOURCE],
                    },
                    {
                        "id": "tr",
                        "name": "TR",
                        "provider": "transmission",
                        "sources": [SOURCE],
                    },
                ]
            ),
        }
        only = profiles.all_profiles(cfg, "transmission")
        self.assertEqual([item["id"] for item in only], [profiles.BUILTIN_ID, "tr"])
        self.assertEqual(only[0]["pathFrom"], "")
        chosen, why = profiles.resolve(cfg, SOURCE, provider="transmission")
        self.assertEqual((chosen["id"], why), ("tr", "source"))
        chosen, _ = profiles.resolve(cfg, SOURCE, provider="qbittorrent")
        self.assertEqual(chosen["id"], "qb")

    def test_a_transmission_directory_is_kept(self):
        cfg = cfg_with(
            {"name": "TV", "provider": "transmission", "downloadDir": "/dl/tv"}
        )
        profile = profiles.find(cfg, "TV", "transmission")
        self.assertEqual(profile["downloadDir"], "/dl/tv")

    def test_the_row_snapshot_keeps_the_import_actions(self):
        snapshot = profiles.row_policy(
            {
                "name": "Hentai",
                "pathFrom": "/dl/h",
                "pathTo": "/media/h",
                "groupIds": ["g1", "g2"],
                "tagIds": ["t1", "t2"],
                "downloadOnly": False,
            },
            "sdl-abc123",
        )
        self.assertEqual(snapshot["profile"], "Hentai")
        self.assertEqual(snapshot["pathFrom"], "/dl/h")
        self.assertEqual(json.loads(snapshot["groupIds"]), ["g1", "g2"])
        self.assertEqual(json.loads(snapshot["tagIds"]), ["t1", "t2"])
        self.assertEqual(snapshot["claimTag"], "sdl-abc123")
        self.assertTrue(snapshot["importEnabled"])

    def test_a_download_only_snapshot_carries_no_import_half(self):
        snapshot = profiles.row_policy(
            {
                "name": "Push",
                "downloadOnly": True,
                "pathFrom": "/dl/h",
                "pathTo": "/media/h",
                "groupIds": ["g1"],
                "tagIds": ["t1"],
            }
        )
        self.assertFalse(snapshot["importEnabled"])
        self.assertEqual(snapshot["pathFrom"], "")
        self.assertEqual(snapshot["pathTo"], "")
        self.assertEqual(json.loads(snapshot["groupIds"]), [])
        self.assertEqual(json.loads(snapshot["tagIds"]), [])

    def test_an_old_record_without_the_switch_reads_its_mapping(self):
        cfg = cfg_with(
            {
                "name": "Mapped",
                "provider": "qbittorrent",
                "pathFrom": "/dl",
                "pathTo": "/media",
            },
            {"name": "Bare", "provider": "qbittorrent"},
            {
                "name": "Half",
                "provider": "qbittorrent",
                "pathFrom": "/dl",
            },
        )
        mapped = profiles.find(cfg, "Mapped", "qbittorrent")
        bare = profiles.find(cfg, "Bare", "qbittorrent")
        half = profiles.find(cfg, "Half", "qbittorrent")
        self.assertFalse(mapped["downloadOnly"])
        self.assertTrue(bare["downloadOnly"])
        self.assertTrue(half["downloadOnly"])

    def test_an_old_record_keeps_its_single_group(self):
        cfg = cfg_with(
            {"name": "Old", "provider": "qbittorrent", "groupId": "g1"}
        )
        profile = profiles.find(cfg, "Old", "qbittorrent")
        self.assertEqual(profile["groupIds"], ["g1"])

    def test_defaults_fill_in_for_a_minimal_policy(self):
        cfg = cfg_with({"name": "Minimal", "provider": "qbittorrent"})
        profile = profiles.find(cfg, "Minimal", "qbittorrent")
        self.assertEqual(profile["startNow"], True)
        self.assertEqual(profile["sequential"], False)
        self.assertEqual(profile["tagIds"], [])
        self.assertEqual(profile["sources"], [])
        self.assertEqual(profile["downloadDir"], "")
        self.assertEqual(profile["probe"], True)
        skipped = profiles.find(
            cfg_with(
                {
                    "name": "Skipped",
                    "provider": "qbittorrent",
                    "probe": False,
                }
            ),
            "Skipped",
            "qbittorrent",
        )
        self.assertEqual(skipped["probe"], False)


if __name__ == "__main__":
    unittest.main()
