"""The filter dialog's criteria, as the catalog read applies them.

The dialog is a port of Stash's list filter, and its request is Stash's own
shape (`{type: {modifier, value}}`). These tests pin what each modifier means
on this store: the comparison rules (a NULL row is not "not equal"), the
entity lists (all/any/only/excluded), the two counters, and the ownership
criterion.
"""

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import store as store_ops  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"


def row(scene_id, **overrides):
    value = {
        "id": scene_id,
        "code": "ABC-" + scene_id,
        "title": "Scene " + scene_id,
        "release_date": "2026-01-0" + scene_id[-1],
        "duration": 3600,
        "studio": {"id": "studio-1", "name": "Studio One"},
        "details": "A scene.",
        "images": [],
        "urls": [],
        "tags": [{"id": "t1", "name": "Tag"}],
        "performers": [
            {"id": "p1", "name": "Performer", "image": "", "gender": "FEMALE"}
        ],
    }
    value.update(overrides)
    return value


class CriteriaTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        from .scraper_rules import install_rules

        install_rules(self.dir)
        from backend.services import scrapers

        scrapers.set_config({})

    def run_op(self, op, payload=None, stash=None):
        return store_ops.run(op, payload or {}, self.dir, stash=stash)

    def upsert(self, *rows):
        return self.run_op(
            "catalog.upsert", {"endpoint": ENDPOINT, "scenes": list(rows)}
        )

    def ids(self, criteria):
        result = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "limit": 100,
                "offset": 0,
                "criteria": criteria,
            },
        )
        return sorted(scene["id"] for scene in result["scenes"])

    def test_a_string_criterion_matches_by_modifier(self):
        self.upsert(
            row("a1", title="Alpha"),
            row("a2", title="Beta"),
            row("a3", title=""),
        )
        self.assertEqual(
            self.ids({"title": {"modifier": "EQUALS", "value": "Beta"}}),
            ["a2"],
        )
        self.assertEqual(
            self.ids({"title": {"modifier": "INCLUDES", "value": "lph"}}), ["a1"]
        )
        # "Does not contain" is true of an empty title too; IS_NULL is the
        # modifier that asks for one.
        self.assertEqual(
            self.ids({"title": {"modifier": "EXCLUDES", "value": "lph"}}),
            ["a2", "a3"],
        )
        self.assertEqual(
            self.ids({"title": {"modifier": "IS_NULL", "value": ""}}), ["a3"]
        )
        self.assertEqual(
            sorted(self.ids({"title": {"modifier": "NOT_NULL", "value": ""}})),
            ["a1", "a2"],
        )

    def test_a_regex_criterion_runs_on_the_connection(self):
        self.upsert(row("a1", code="ABC-123"), row("a2", code="XYZ-9"))
        self.assertEqual(
            self.ids({"code": {"modifier": "MATCHES_REGEX", "value": "^ABC-"}}),
            ["a1"],
        )
        self.assertEqual(
            self.ids(
                {"code": {"modifier": "NOT_MATCHES_REGEX", "value": "^ABC-"}}
            ),
            ["a2"],
        )

    def test_a_date_range_is_inclusive(self):
        self.upsert(
            row("a1", release_date="2026-01-01"),
            row("a2", release_date="2026-01-05"),
            row("a3", release_date="2026-01-09"),
        )
        self.assertEqual(
            self.ids(
                {
                    "date": {
                        "modifier": "BETWEEN",
                        "value": "2026-01-02",
                        "value2": "2026-01-06",
                    }
                }
            ),
            ["a2"],
        )
        self.assertEqual(
            self.ids({"date": {"modifier": "GREATER_THAN", "value": "2026-01-05"}}),
            ["a3"],
        )

    def test_duration_is_compared_in_seconds(self):
        self.upsert(
            row("a1", duration=600), row("a2", duration=1800), row("a3", duration=7200)
        )
        self.assertEqual(
            self.ids({"duration": {"modifier": "GREATER_THAN", "value": 1000}}),
            ["a2", "a3"],
        )
        self.assertEqual(
            self.ids(
                {
                    "duration": {
                        "modifier": "BETWEEN",
                        "value": 600,
                        "value2": 1800,
                    }
                }
            ),
            ["a1", "a2"],
        )

    def test_performer_lists_honour_all_any_only_and_excluded(self):
        self.upsert(
            row("a1", performers=[{"id": "p1", "name": "One"}]),
            row(
                "a2",
                performers=[
                    {"id": "p1", "name": "One"},
                    {"id": "p2", "name": "Two"},
                ],
            ),
            row("a3", performers=[{"id": "p2", "name": "Two"}]),
            row("a4", performers=[]),
        )
        self.assertEqual(
            self.ids(
                {"performers": {"modifier": "INCLUDES", "value": ["p1"]}}
            ),
            ["a1", "a2"],
        )
        self.assertEqual(
            self.ids(
                {"performers": {"modifier": "INCLUDES_ALL", "value": ["p1", "p2"]}}
            ),
            ["a2"],
        )
        self.assertEqual(
            self.ids(
                {"performers": {"modifier": "EQUALS", "value": ["p1", "p2"]}}
            ),
            ["a2"],
        )
        self.assertEqual(
            self.ids(
                {"performers": {"modifier": "EXCLUDES", "value": ["p1"]}}
            ),
            ["a3", "a4"],
        )
        self.assertEqual(
            self.ids({"performers": {"modifier": "IS_NULL", "value": []}}),
            ["a4"],
        )
        self.assertEqual(
            sorted(
                self.ids({"performers": {"modifier": "NOT_NULL", "value": []}})
            ),
            ["a1", "a2", "a3"],
        )
        # An excluded id rides with an included one.
        self.assertEqual(
            self.ids(
                {
                    "performers": {
                        "modifier": "INCLUDES",
                        "value": ["p1"],
                        "excludes": ["p2"],
                    }
                }
            ),
            ["a1"],
        )

    def test_a_studio_list_includes_and_excludes(self):
        self.upsert(
            row("a1", studio={"id": "s1", "name": "One"}),
            row("a2", studio={"id": "s2", "name": "Two"}),
            row("a3", studio=None),
        )
        self.assertEqual(
            self.ids({"studios": {"modifier": "INCLUDES", "value": ["s1"]}}),
            ["a1"],
        )
        # "Not this studio" keeps a scene that names no studio at all.
        self.assertEqual(
            self.ids({"studios": {"modifier": "EXCLUDES", "value": ["s1"]}}),
            ["a2", "a3"],
        )

    def test_the_tag_count_is_a_query(self):
        self.upsert(
            row("a1", tags=[{"id": "t1", "name": "A"}]),
            row(
                "a2",
                tags=[
                    {"id": "t1", "name": "A"},
                    {"id": "t2", "name": "B"},
                ],
            ),
        )
        self.assertEqual(
            self.ids({"tag_count": {"modifier": "EQUALS", "value": 2}}), ["a2"]
        )
        self.assertEqual(
            self.ids({"tag_count": {"modifier": "GREATER_THAN", "value": 0}}),
            ["a1", "a2"],
        )

    def test_the_library_criterion_reads_the_ownership_mirror(self):
        self.upsert(row("a1"), row("a2"))
        self.run_op(
            "catalog.replace_owned", {"keys": [ENDPOINT.lower() + ":a1"]}
        )
        self.assertEqual(
            self.ids({"library": {"modifier": "EQUALS", "value": "missing"}}),
            ["a2"],
        )
        self.assertEqual(
            self.ids({"library": {"modifier": "EQUALS", "value": "owned"}}),
            ["a1"],
        )

    def test_criteria_combine_as_an_and(self):
        self.upsert(
            row("a1", title="Alpha", duration=600),
            row("a2", title="Alpha", duration=7200),
        )
        self.assertEqual(
            self.ids(
                {
                    "title": {"modifier": "EQUALS", "value": "Alpha"},
                    "duration": {"modifier": "GREATER_THAN", "value": 1000},
                }
            ),
            ["a2"],
        )

    def test_the_entity_picker_lists_the_stored_entities(self):
        self.upsert(
            row("a1", performers=[{"id": "p1", "name": "Ada"}]),
            row("a2", performers=[{"id": "p1", "name": "Ada"}]),
            row("a3", performers=[{"id": "p2", "name": "Bea"}]),
        )
        result = self.run_op(
            "catalog.entities",
            {"endpoint": ENDPOINT, "kind": "performers", "q": "ad"},
        )
        self.assertEqual([(e["id"], e["count"]) for e in result], [("p1", 2)])

    def test_the_entity_picker_orders_by_coverage(self):
        self.upsert(
            row("a1", performers=[{"id": "p1", "name": "Ada"}]),
            row("a2", performers=[{"id": "p2", "name": "Bea"}]),
            row("a3", performers=[{"id": "p2", "name": "Bea"}]),
        )
        result = self.run_op(
            "catalog.entities", {"endpoint": ENDPOINT, "kind": "performers"}
        )
        self.assertEqual([e["id"] for e in result], ["p2", "p1"])


if __name__ == "__main__":
    unittest.main()
