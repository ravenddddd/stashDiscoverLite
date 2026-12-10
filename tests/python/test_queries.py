"""The source query builder: entity kinds become their own filter."""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services.source import queries  # noqa: E402


class SceneInputTest(unittest.TestCase):
    def test_each_entity_kind_uses_its_own_filter(self):
        for kind, field in (
            ("entity:performer", "performers"),
            ("entity:studio", "studios"),
            ("entity:tag", "tags"),
        ):
            query = queries.scene_input(kind, 1, 40, ids=["one"])
            self.assertEqual(
                query[field], {"value": ["one"], "modifier": "INCLUDES"}
            )
            self.assertNotIn("date", query)

    def test_an_unknown_entity_kind_is_rejected(self):
        with self.assertRaises(ValueError):
            queries.scene_input("entity:nope", 1, 40, ids=["one"])

    def test_an_entity_query_needs_an_id(self):
        with self.assertRaises(ValueError):
            queries.scene_input("entity:tag", 1, 40, ids=[])

    def test_the_view_lists_carry_no_entity_filter(self):
        self.assertNotIn("performers", queries.scene_input("latest", 1, 40))
        self.assertEqual(queries.scene_input("trend", 1, 40)["sort"], "TRENDING")


if __name__ == "__main__":
    unittest.main()
