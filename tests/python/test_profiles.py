"""The named download policies: parsing, resolution and the row snapshot."""

import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import profiles  # noqa: E402

CFG = {
    "downloaderType": "qbittorrent",
    "qbittorrentImportFrom": "/downloads",
    "qbittorrentImportTo": "data",
}
SOURCE = "https://javstash.org/graphql"


def cfg_with(*profiles_in):
    return {**CFG, "downloadProfiles": json.dumps(list(profiles_in))}


class ProfilesTest(unittest.TestCase):
    def test_the_default_policy_carries_the_old_mapping(self):
        only = profiles.all_profiles(CFG)
        self.assertEqual(len(only), 1)
        self.assertEqual(only[0]["id"], profiles.BUILTIN_ID)
        self.assertEqual(only[0]["pathFrom"], "/downloads")
        self.assertEqual(only[0]["pathTo"], "data")

    def test_a_policy_owns_a_source_and_the_default_catches_the_rest(self):
        cfg = cfg_with(
            {
                "id": "hentai",
                "name": "Hentai",
                "sources": [SOURCE],
                "pathFrom": "/dl/h",
                "pathTo": "/media/h",
            }
        )
        chosen, why = profiles.resolve(cfg, SOURCE)
        self.assertEqual((chosen["id"], why), ("hentai", "source"))
        # Matching is on the endpoint, whatever its case.
        chosen, why = profiles.resolve(cfg, SOURCE.upper())
        self.assertEqual((chosen["id"], why), ("hentai", "source"))
        chosen, why = profiles.resolve(cfg, "https://stashdb.org/graphql")
        self.assertEqual((chosen["id"], why), (profiles.BUILTIN_ID, "default"))

    def test_a_manual_pick_wins_over_the_source_owner(self):
        cfg = cfg_with(
            {
                "id": "hentai",
                "name": "Hentai",
                "sources": [SOURCE],
            },
            {"id": "four-k", "name": "4K"},
        )
        chosen, why = profiles.resolve(cfg, SOURCE, "four-k")
        self.assertEqual((chosen["id"], why), ("four-k", "manual"))
        # Picking the default is a real choice, not "resolve again".
        chosen, why = profiles.resolve(cfg, SOURCE, profiles.BUILTIN_ID)
        self.assertEqual((chosen["id"], why), (profiles.BUILTIN_ID, "manual"))

    def test_a_stored_default_keeps_its_edits(self):
        # The default is editable like any policy: once saved, its mapping and
        # actions win over the old import-path pair.
        cfg = cfg_with(
            {
                "id": "default",
                "name": "Default",
                "category": "hentai",
                "pathFrom": "/srv/dl",
                "pathTo": "/media",
            }
        )
        chosen, why = profiles.resolve(cfg, "https://stashdb.org/graphql")
        self.assertEqual(why, "default")
        self.assertEqual(chosen["pathFrom"], "/srv/dl")
        self.assertTrue(chosen["builtin"])
        self.assertEqual(profiles.mapping(chosen), ("/srv/dl", "/media"))

    def test_unreadable_stored_json_leaves_only_the_default(self):
        cfg = {**CFG, "downloadProfiles": "{not json"}
        only = profiles.all_profiles(cfg)
        self.assertEqual([item["id"] for item in only], [profiles.BUILTIN_ID])

    def test_the_qb_tags_carry_the_claim_tag_once(self):
        profile = {"tags": "sdl, hentai"}
        self.assertEqual(
            profiles.qb_tags(profile, "sdl-abc123"),
            ["sdl", "hentai", "sdl-abc123"],
        )
        self.assertEqual(profiles.qb_tags({"tags": "sdl-abc123"}, "sdl-abc123"),
                         ["sdl-abc123"])

    def test_the_two_downloaders_policies_do_not_mix(self):
        cfg = {
            "downloaderType": "transmission",
            "transmissionImportFrom": "/t-dl",
            "transmissionImportTo": "t-data",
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
        self.assertEqual(only[0]["pathFrom"], "/t-dl")
        chosen, why = profiles.resolve(cfg, SOURCE, provider="transmission")
        self.assertEqual((chosen["id"], why), ("tr", "source"))
        chosen, _ = profiles.resolve(cfg, SOURCE, provider="qbittorrent")
        self.assertEqual(chosen["id"], "qb")

    def test_a_transmission_directory_is_kept(self):
        cfg = cfg_with({"name": "TV", "downloadDir": "/dl/tv"})
        profile = profiles.find(cfg, "TV")
        self.assertEqual(profile["downloadDir"], "/dl/tv")

    def test_the_row_snapshot_keeps_the_import_actions(self):
        snapshot = profiles.row_policy(
            {
                "name": "Hentai",
                "pathFrom": "/dl/h",
                "pathTo": "/media/h",
                "groupId": "g1",
                "groupName": "Winter",
                "tagIds": ["t1", "t2"],
            },
            "sdl-abc123",
        )
        self.assertEqual(snapshot["profile"], "Hentai")
        self.assertEqual(snapshot["pathFrom"], "/dl/h")
        self.assertEqual(snapshot["groupId"], "g1")
        self.assertEqual(json.loads(snapshot["tagIds"]), ["t1", "t2"])
        self.assertEqual(snapshot["claimTag"], "sdl-abc123")

    def test_defaults_fill_in_for_a_minimal_policy(self):
        cfg = cfg_with({"name": "Minimal"})
        profile = profiles.find(cfg, "Minimal")
        self.assertEqual(profile["startNow"], True)
        self.assertEqual(profile["sequential"], False)
        self.assertEqual(profile["tagIds"], [])
        self.assertEqual(profile["sources"], [])
        self.assertEqual(profile["downloadDir"], "")


if __name__ == "__main__":
    unittest.main()
