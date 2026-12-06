"""The policy's import actions: group and tags after the metadata patch."""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import importer  # noqa: E402

SCENE = {"id": "s1"}


class FakeStash:
    """Just enough GraphQL for the action helper."""

    def __init__(self, groups=None, tags=None, scene=None):
        self.groups = groups or []
        self.tags = tags or []
        self.scene = scene or {"groups": [], "tags": []}
        self.updated = None

    def graphql(self, query, variables=None):
        variables = variables or {}
        if "findGroups" in query:
            wanted = {str(item) for item in variables.get("ids") or []}
            return {
                "findGroups": {
                    "groups": [
                        {"id": item["id"]}
                        for item in self.groups
                        if item["id"] in wanted
                    ]
                }
            }
        if "findTags" in query:
            wanted = {str(item) for item in variables.get("ids") or []}
            return {
                "findTags": {
                    "tags": [
                        {"id": item["id"]}
                        for item in self.tags
                        if item["id"] in wanted
                    ]
                }
            }
        if "findScene" in query:
            return {"findScene": self.scene}
        if "sceneUpdate" in query:
            self.updated = variables.get("input")
            return {"sceneUpdate": {"id": variables["input"]["id"]}}
        return {}


def row(group_ids=None, tag_ids=None, error=""):
    import json

    return {
        "group_id": json.dumps(group_ids or []),
        "tag_ids": json.dumps(tag_ids or []),
        "error": error,
    }


class PolicyActionsTest(unittest.TestCase):
    def test_a_group_and_tags_are_added_after_the_metadata_patch(self):
        stash = FakeStash(
            groups=[{"id": "g1"}],
            tags=[{"id": "t1"}, {"id": "t2"}],
            scene={
                "groups": [{"group": {"id": "g0"}, "scene_index": 2}],
                "tags": [{"id": "t9"}],
            },
        )
        ok, reason = importer._apply_policy_actions(
            stash, SCENE, row(["g1"], ["t1", "t2"])
        )
        self.assertTrue(ok, reason)
        # The existing membership keeps its index: the update sends the whole
        # list, and a missing index would be written as NULL.
        self.assertEqual(
            stash.updated["groups"],
            [{"group_id": "g0", "scene_index": 2}, {"group_id": "g1"}],
        )
        # The scene's own tag stays; the policy's are merged in.
        self.assertEqual(stash.updated["tag_ids"], ["t9", "t1", "t2"])

    def test_a_deleted_group_fails_the_first_time(self):
        stash = FakeStash(groups=[])
        ok, reason = importer._apply_policy_actions(stash, SCENE, row(["gone"]))
        self.assertFalse(ok)
        self.assertEqual(reason, "group missing")
        self.assertIsNone(stash.updated)

    def test_a_retry_skips_the_missing_group(self):
        stash = FakeStash(groups=[])
        ok, reason = importer._apply_policy_actions(
            stash, SCENE, row(["gone"], error="group missing")
        )
        self.assertTrue(ok, reason)

    def test_several_groups_are_added_once_each(self):
        stash = FakeStash(
            groups=[{"id": "g1"}, {"id": "g2"}],
            scene={
                "groups": [{"group": {"id": "g1"}, "scene_index": 0}],
                "tags": [],
            },
        )
        ok, reason = importer._apply_policy_actions(
            stash, SCENE, row(["g1", "g2", "g1"])
        )
        self.assertTrue(ok, reason)
        self.assertEqual(
            stash.updated["groups"],
            [{"group_id": "g1", "scene_index": 0}, {"group_id": "g2"}],
        )

    def test_a_plain_group_id_from_an_old_row_still_applies(self):
        stash = FakeStash(groups=[{"id": "g1"}])
        ok, reason = importer._apply_policy_actions(
            stash, SCENE, {"group_id": "g1", "tag_ids": "[]", "error": ""}
        )
        self.assertTrue(ok, reason)
        self.assertEqual(stash.updated["groups"], [{"group_id": "g1"}])

    def test_a_deleted_tag_fails_the_first_time_and_is_skipped_later(self):
        stash = FakeStash(tags=[{"id": "t1"}], scene={"groups": [], "tags": []})
        ok, reason = importer._apply_policy_actions(
            stash, SCENE, row([], ["t1", "gone"])
        )
        self.assertFalse(ok)
        self.assertEqual(reason, "tag missing")

        stash.updated = None
        ok, reason = importer._apply_policy_actions(
            stash, SCENE, row([], ["t1", "gone"], error="tag missing")
        )
        self.assertTrue(ok, reason)
        self.assertEqual(stash.updated["tag_ids"], ["t1"])

    def test_nothing_to_do_makes_no_call(self):
        stash = FakeStash()
        ok, reason = importer._apply_policy_actions(stash, SCENE, row())
        self.assertTrue(ok, reason)
        self.assertIsNone(stash.updated)


if __name__ == "__main__":
    unittest.main()
