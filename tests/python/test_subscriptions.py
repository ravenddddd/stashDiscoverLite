"""Tests for the subscription flag: a Stash custom field, not a table."""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import subscriptions  # noqa: E402


class FakeStash:
    """Records the GraphQL calls and answers the filter queries."""

    def __init__(self, performers=None, studios=None, tags=None):
        self.calls = []
        self.performers = performers or []
        self.studios = studios or []
        self.tags = tags or []

    def graphql(self, query, variables=None):
        self.calls.append((query, variables))
        if "findPerformers" in query:
            return {"findPerformers": {"performers": self.performers}}
        if "findStudios" in query:
            return {"findStudios": {"studios": self.studios}}
        if "findTags" in query:
            return {"findTags": {"tags": self.tags}}
        return {}


def entity(local_id, name, links):
    return {
        "id": local_id,
        "name": name,
        "stash_ids": [
            {"endpoint": endpoint, "stash_id": stash_id}
            for endpoint, stash_id in links
        ],
    }


class SubscribedTest(unittest.TestCase):
    def test_reads_every_kind_and_flattens_their_links(self):
        stash = FakeStash(
            performers=[entity("1", "A", [("https://A/graphql", "P1")])],
            studios=[entity("2", "B", [("https://b/graphql", "S1")])],
            tags=[entity("3", "C", [("https://c/graphql", "T1")])],
        )
        rows = subscriptions.subscribed(stash)
        self.assertEqual(
            [
                (row["entity_type"], row["local_id"], row["endpoint"], row["stash_id"])
                for row in rows
            ],
            [
                ("performer", "1", "https://a/graphql", "p1"),
                ("studio", "2", "https://b/graphql", "s1"),
                ("tag", "3", "https://c/graphql", "t1"),
            ],
        )

    def test_the_tag_query_reads_the_same_flag(self):
        stash = FakeStash()
        subscriptions.subscribed(stash)
        tag_query, tag_variables = next(
            call for call in stash.calls if "findTags" in call[0]
        )
        self.assertIn("tag_filter", tag_query)
        criterion = tag_variables["f"]["custom_fields"][0]
        self.assertEqual(criterion["field"], subscriptions.SUBSCRIBED_FIELD)
        self.assertEqual(criterion["modifier"], "MATCHES_REGEX")

    def test_the_query_asks_for_presence_not_a_value(self):
        stash = FakeStash()
        subscriptions.subscribed(stash)
        _query, variables = stash.calls[0]
        criterion = variables["f"]["custom_fields"][0]
        self.assertEqual(criterion["field"], subscriptions.SUBSCRIBED_FIELD)
        self.assertEqual(criterion["modifier"], "MATCHES_REGEX")

    def test_an_entity_without_links_contributes_nothing(self):
        stash = FakeStash(performers=[entity("1", "A", [])])
        self.assertEqual(subscriptions.subscribed(stash), [])


class SetSubscribedTest(unittest.TestCase):
    def test_marking_writes_only_the_one_key(self):
        stash = FakeStash()
        subscriptions.set_subscribed(stash, "performer", "7", True)
        query, variables = stash.calls[0]
        self.assertIn("performerUpdate", query)
        self.assertEqual(
            variables["input"],
            {
                "id": "7",
                "custom_fields": {
                    "partial": {subscriptions.SUBSCRIBED_FIELD: "true"}
                },
            },
        )

    def test_clearing_removes_the_key(self):
        stash = FakeStash()
        subscriptions.set_subscribed(stash, "studio", "3", False)
        query, variables = stash.calls[0]
        self.assertIn("studioUpdate", query)
        self.assertEqual(
            variables["input"]["custom_fields"],
            {"remove": [subscriptions.SUBSCRIBED_FIELD]},
        )

    def test_a_tag_is_marked_through_tag_update(self):
        stash = FakeStash()
        subscriptions.set_subscribed(stash, "tag", "9", True)
        query, variables = stash.calls[0]
        self.assertIn("tagUpdate", query)
        self.assertEqual(
            variables["input"]["custom_fields"],
            {"partial": {subscriptions.SUBSCRIBED_FIELD: "true"}},
        )

    def test_an_unknown_kind_is_rejected(self):
        with self.assertRaises(ValueError):
            subscriptions.set_subscribed(FakeStash(), "scene", "1", True)

    def test_a_missing_id_is_rejected(self):
        with self.assertRaises(ValueError):
            subscriptions.set_subscribed(FakeStash(), "performer", "", True)


if __name__ == "__main__":
    unittest.main()
