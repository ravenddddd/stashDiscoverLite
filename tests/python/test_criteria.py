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
from backend.store import catalog, sql  # noqa: E402
from backend.store.criteria import forces_cache  # noqa: E402
from backend.store.mirrors import owned as owned_store  # noqa: E402

from .store_call import call as store_call  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"


class FakeLibrary:
    """The one query the picker's library read makes: every entity, with names."""

    def __init__(self, rows):
        self.rows = rows

    def graphql(self, query, _variables=None):
        if "findTags" in query:
            return {"findTags": {"tags": self.rows}}
        if "findPerformers" in query:
            return {"findPerformers": {"performers": self.rows}}
        return {"findStudios": {"studios": self.rows}}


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
        return store_call(
            self.dir,
            catalog.upsert,
            {"endpoint": ENDPOINT, "scenes": list(rows)},
            self.dir,
        )

    def replace_owned(self, keys):
        return store_call(
            self.dir, owned_store.refresh_owned, {key: "" for key in keys}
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

    def test_numeric_null_modifiers_use_zero_for_the_missing_value(self):
        self.upsert(
            row("a1", duration=0, tags=[]),
            row("a2", duration=1800, tags=[{"id": "t1", "name": "A"}]),
        )
        for name in ("duration", "tag_count"):
            with self.subTest(name=name):
                self.assertEqual(
                    self.ids({name: {"modifier": "IS_NULL", "value": 0}}),
                    ["a1"],
                )
                self.assertEqual(
                    self.ids({name: {"modifier": "NOT_NULL", "value": 0}}),
                    ["a2"],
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
        self.replace_owned([ENDPOINT.lower() + ":a1"])
        self.assertEqual(
            self.ids({"library": {"modifier": "EQUALS", "value": "missing"}}),
            ["a2"],
        )
        self.assertEqual(
            self.ids({"library": {"modifier": "EQUALS", "value": "owned"}}),
            ["a1"],
        )
        # The multi-value form the sidebar/dialog writes: one half only, or
        # both (no filter).
        self.assertEqual(
            self.ids(
                {"library": {"modifier": "INCLUDES", "value": ["missing"]}}
            ),
            ["a2"],
        )
        self.assertEqual(
            self.ids({"library": {"modifier": "INCLUDES", "value": ["owned"]}}),
            ["a1"],
        )
        self.assertEqual(
            self.ids(
                {
                    "library": {
                        "modifier": "INCLUDES",
                        "value": ["missing", "owned"],
                    }
                }
            ),
            ["a1", "a2"],
        )
        self.assertEqual(
            self.ids({"library": {"modifier": "INCLUDES", "value": []}}),
            ["a1", "a2"],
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

    def test_a_long_scene_id_list_stays_under_the_variable_limit(self):
        self.upsert(row("a1"), row("a2"))
        scene_ids = [
            "missing-%04d" % index
            for index in range(sql.INLINE_LIMIT + 1)
        ]
        scene_ids.insert(250, "a2")
        result = self.run_op(
            "catalog.scenes",
            {"endpoint": ENDPOINT, "scene_ids": scene_ids, "limit": 100},
        )
        self.assertEqual(
            [scene["id"] for scene in result["scenes"]], ["a2"]
        )

    def test_long_subscription_lists_stay_under_the_variable_limit(self):
        self.upsert(row("a1"), row("a2"))
        performers = [
            "x-%03d" % index for index in range(sql.INLINE_LIMIT + 1)
        ] + ["p1"]
        subscribed = self.run_op(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "performer_ids": performers,
                "studio_ids": [],
                "tag_ids": [],
            },
        )
        self.assertEqual(
            sorted(scene["id"] for scene in subscribed["scenes"]),
            ["a1", "a2"],
        )

    def test_a_long_criteria_list_matches(self):
        self.upsert(
            row("a1"),
            row("a2", tags=[{"id": "t2", "name": "B"}]),
        )
        tags = [
            "x-%03d" % index for index in range(sql.INLINE_LIMIT + 1)
        ] + ["t2"]
        self.assertEqual(
            self.ids({"tags": {"modifier": "INCLUDES", "value": tags}}),
            ["a2"],
        )
        self.assertEqual(
            self.ids({"tags": {"modifier": "EXCLUDES", "value": tags}}),
            ["a1"],
        )
        studios = [
            "x-%03d" % index for index in range(sql.INLINE_LIMIT + 1)
        ] + ["studio-1"]
        self.assertEqual(
            self.ids(
                {"studios": {"modifier": "INCLUDES", "value": studios}}
            ),
            ["a1", "a2"],
        )

    def test_the_picker_handles_a_long_library_id_list(self):
        self.upsert(
            row("a1", performers=[{"id": "p1", "name": "Ada"}]),
            row("a2", tags=[{"id": "t1", "name": "Tag"}]),
        )
        filler = [
            "x-%03d" % index for index in range(sql.INLINE_LIMIT + 1)
        ]
        performers = self.run_op(
            "catalog.entities",
            {
                "endpoint": ENDPOINT,
                "kind": "performers",
                "q": "Ada",
                "local_ids": filler + ["p1"],
            },
        )
        self.assertEqual([entry["id"] for entry in performers], ["p1"])
        tags = self.run_op(
            "catalog.entities",
            {
                "endpoint": ENDPOINT,
                "kind": "tags",
                "q": "Tag",
                "local_ids": filler + ["t1"],
            },
        )
        self.assertEqual([entry["id"] for entry in tags], ["t1"])

    def test_the_counters_handle_long_id_lists(self):
        self.upsert(row("a1"))
        long_ids = [
            "x-%03d" % index for index in range(sql.INLINE_LIMIT + 1)
        ]
        result = store_call(
            self.dir,
            lambda conn: (
                catalog.count_entity(
                    conn, ENDPOINT, "performer", long_ids + ["p1"]
                ),
                catalog.count_existing(
                    conn, ENDPOINT, long_ids + ["a1"]
                ),
            ),
        )
        self.assertEqual(result, (1, 1))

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

    def test_the_tag_picker_respects_the_scene_filters(self):
        self.upsert(
            row(
                "a1",
                title="First",
                tags=[
                    {"id": "t1", "name": "Tag One"},
                    {"id": "t2", "name": "Tag Two"},
                ],
            ),
            row("a2", title="Second", tags=[{"id": "t1", "name": "Tag One"}]),
        )
        result = self.run_op(
            "catalog.entities",
            {
                "endpoint": ENDPOINT,
                "kind": "tags",
                "criteria": {
                    "title": {"modifier": "EQUALS", "value": "Second"}
                },
            },
        )
        self.assertEqual(
            [(entry["id"], entry["count"]) for entry in result], [("t1", 1)]
        )

    def test_the_grouped_tag_picker_respects_the_scene_filters(self):
        self.upsert(
            row(
                "a1",
                title="First",
                tags=[
                    {"id": "t1", "name": "Tag One"},
                    {"id": "t2", "name": "Tag Two"},
                ],
            ),
            row("a2", title="Second", tags=[{"id": "t1", "name": "Tag One"}]),
        )
        stash = FakeLibrary(
            [
                {
                    "id": "1",
                    "name": "Local One",
                    "stash_ids": [{"endpoint": ENDPOINT, "stash_id": "t1"}],
                },
                {
                    "id": "2",
                    "name": "Local Two",
                    "stash_ids": [{"endpoint": ENDPOINT, "stash_id": "t2"}],
                },
            ]
        )
        result = self.run_op(
            "catalog.entities",
            {
                "endpoint": ENDPOINT,
                "kind": "tags",
                "criteria": {
                    "title": {"modifier": "EQUALS", "value": "Second"}
                },
            },
            stash=stash,
        )
        self.assertEqual(
            [
                (entry["id"], entry["name"], entry["count"])
                for entry in result
            ],
            [("t1", "Tag One", 1)],
        )

    def test_the_picker_labels_a_linked_tag_with_the_library_name(self):
        # The cards and the modal show the local tag; the picker has to
        # offer the same name, and a cloud-only tag keeps the source's.
        self.upsert(
            row(
                "a1",
                tags=[
                    {"id": "t1", "name": "Source Tag"},
                    {"id": "t2", "name": "Cloud Tag"},
                ],
            )
        )
        stash = FakeLibrary(
            [
                {
                    "id": "42",
                    "name": "Library Tag",
                    "stash_ids": [{"endpoint": ENDPOINT, "stash_id": "t1"}],
                }
            ]
        )
        result = self.run_op(
            "catalog.entities",
            {"endpoint": ENDPOINT, "kind": "tags"},
            stash=stash,
        )
        by_id = {entry["id"]: entry for entry in result}
        self.assertEqual(by_id["t1"]["name"], "Source Tag")
        self.assertEqual(by_id["t1"]["local_name"], "Library Tag")
        self.assertTrue(by_id["t1"]["in_library"])
        self.assertEqual(by_id["t2"]["name"], "Cloud Tag")
        self.assertNotIn("local_name", by_id["t2"])
        self.assertFalse(by_id["t2"]["in_library"])

    def test_the_picker_groups_a_merged_tag_into_one_row(self):
        # One local tag linked to two source tags: one row, the union count,
        # and an id naming both source tags for the criterion.
        self.upsert(
            row("a1", tags=[{"id": "t1", "name": "Source A"}]),
            row("a2", tags=[{"id": "t2", "name": "Source B"}]),
            row(
                "a3",
                tags=[
                    {"id": "t1", "name": "Source A"},
                    {"id": "t2", "name": "Source B"},
                ],
            ),
        )
        stash = FakeLibrary(
            [
                {
                    "id": "42",
                    "name": "Merged Tag",
                    "stash_ids": [
                        {"endpoint": ENDPOINT, "stash_id": "t1"},
                        {"endpoint": ENDPOINT, "stash_id": "t2"},
                    ],
                }
            ]
        )
        result = self.run_op(
            "catalog.entities",
            {"endpoint": ENDPOINT, "kind": "tags"},
            stash=stash,
        )
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["id"], "t1,t2")
        self.assertEqual(result[0]["local_name"], "Merged Tag")
        self.assertEqual(result[0]["count"], 3)
        self.assertTrue(result[0]["in_library"])
        searched = self.run_op(
            "catalog.entities",
            {"endpoint": ENDPOINT, "kind": "tags", "q": "Source A"},
            stash=stash,
        )
        self.assertEqual(
            [(entry["id"], entry["count"]) for entry in searched],
            [("t1,t2", 2)],
        )

    def test_the_picker_reads_every_source_without_an_endpoint(self):
        self.upsert(
            row("a1", tags=[{"id": "t1", "name": "Tag A"}]),
            row("a2", tags=[{"id": "t1", "name": "Tag A"}]),
            row("a3", tags=[{"id": "t2", "name": "Tag B"}]),
        )
        stash = FakeLibrary(
            [
                {
                    "id": "42",
                    "name": "Local A",
                    "stash_ids": [
                        {"endpoint": ENDPOINT, "stash_id": "t1"},
                    ],
                },
                {
                    "id": "43",
                    "name": "Local B",
                    "stash_ids": [
                        {"endpoint": ENDPOINT, "stash_id": "t2"},
                    ],
                },
            ]
        )
        result = self.run_op(
            "catalog.entities",
            {"endpoint": "", "kind": "tags"},
            stash=stash,
        )
        self.assertEqual(
            [(entry["id"], entry["count"]) for entry in result],
            [("t1", 2), ("t2", 1)],
        )

    def test_the_picker_groups_a_merged_studio_into_one_row(self):
        self.upsert(
            row("a1", studio={"id": "s1", "name": "Source S"}),
            row("a2", studio={"id": "s2", "name": "Source S2"}),
        )
        stash = FakeLibrary(
            [
                {
                    "id": "7",
                    "name": "Merged Studio",
                    "stash_ids": [
                        {"endpoint": ENDPOINT, "stash_id": "s1"},
                        {"endpoint": ENDPOINT, "stash_id": "s2"},
                    ],
                }
            ]
        )
        result = self.run_op(
            "catalog.entities",
            {"endpoint": ENDPOINT, "kind": "studios"},
            stash=stash,
        )
        self.assertEqual(
            [(entry["id"], entry["count"], entry["local_name"]) for entry in result],
            [("s1,s2", 2, "Merged Studio")],
        )

    def test_a_merged_tag_criterion_matches_any_of_its_ids(self):
        self.upsert(
            row("a1", tags=[{"id": "t1", "name": "A"}]),
            row("a2", tags=[{"id": "t2", "name": "B"}]),
            row(
                "a3",
                tags=[{"id": "t1", "name": "A"}, {"id": "t2", "name": "B"}],
            ),
            row("a4", tags=[{"id": "t3", "name": "C"}]),
        )
        # One item naming both box ids is one merged local tag: any of them
        # matches, whatever the modifier says.
        for modifier in ("INCLUDES_ALL", "INCLUDES", "EQUALS"):
            self.assertEqual(
                self.ids({"tags": {"modifier": modifier, "value": ["t1,t2"]}}),
                ["a1", "a2", "a3"],
            )
        self.assertEqual(
            self.ids({"tags": {"modifier": "EXCLUDES", "value": ["t1,t2"]}}),
            ["a4"],
        )
        # Two items are still two tags: ALL needs both, ANY needs either.
        self.assertEqual(
            self.ids(
                {"tags": {"modifier": "INCLUDES_ALL", "value": ["t1", "t2"]}}
            ),
            ["a3"],
        )
        self.assertEqual(
            self.ids(
                {"tags": {"modifier": "INCLUDES", "value": ["t1", "t2"]}}
            ),
            ["a1", "a2", "a3"],
        )

    def test_the_picker_finds_an_entity_by_its_library_name(self):
        self.upsert(
            row("a1", tags=[{"id": "t1", "name": "Source Tag"}]),
            row(
                "a2",
                tags=[],
                performers=[{"id": "p1", "name": "Box Person"}],
            ),
        )
        tags = self.run_op(
            "catalog.entities",
            {"endpoint": ENDPOINT, "kind": "tags", "q": "Library"},
            stash=FakeLibrary(
                [
                    {
                        "id": "42",
                        "name": "Library Name",
                        "stash_ids": [
                            {"endpoint": ENDPOINT, "stash_id": "t1"},
                        ],
                    }
                ]
            ),
        )
        self.assertEqual([entry["id"] for entry in tags], ["t1"])
        performers = self.run_op(
            "catalog.entities",
            {"endpoint": ENDPOINT, "kind": "performers", "q": "Library"},
            stash=FakeLibrary(
                [
                    {
                        "id": "43",
                        "name": "Library Name",
                        "stash_ids": [
                            {"endpoint": ENDPOINT, "stash_id": "p1"},
                        ],
                    }
                ]
            ),
        )
        self.assertEqual([entry["id"] for entry in performers], ["p1"])
        self.assertEqual(performers[0]["local_name"], "Library Name")


class ForcesCacheTest(unittest.TestCase):
    """Which criteria turn a stream read into a stored-rows one."""

    def entry(self, kind, *values):
        return {"type": kind, "modifier": "INCLUDES", "value": list(values)}

    def test_no_criteria_never_forces(self):
        self.assertFalse(forces_cache({}))
        self.assertFalse(forces_cache(None))

    def test_the_list_own_criteria_do_not_force(self):
        self.assertFalse(
            forces_cache(
                {
                    "released": self.entry("released", "released"),
                    "scene_state": self.entry("scene_state", "normal"),
                    "cache": self.entry("cache", "cached"),
                }
            )
        )

    def test_the_missing_library_half_is_answered_from_the_source(self):
        # Every list hides owned rows by default; the server fills that scope
        # while it reads a source page. Treating it as a local filter made a
        # deep-linked tab answer the few stored rows and say "never refreshed".
        self.assertFalse(
            forces_cache({"library": self.entry("library", "missing")})
        )

    def test_asking_for_owned_rows_reads_the_store(self):
        self.assertTrue(
            forces_cache({"library": self.entry("library", "owned")})
        )
        self.assertTrue(
            forces_cache(
                {"library": self.entry("library", "missing", "owned")}
            )
        )

    def test_any_other_criterion_forces(self):
        self.assertTrue(
            forces_cache({"studios": self.entry("studios", "s1")})
        )


class PerformerNumberCriterionTest(unittest.TestCase):
    def test_a_value_that_is_not_a_number_does_not_raise(self):
        # A source can hand back a formatted height ("170 cm"); the criterion
        # must treat the row as unanswerable, not break the whole list.
        from backend.store import performer_criteria

        row = {"id": "p1", "height_cm": "170 cm"}
        rows = performer_criteria.filter_rows(
            [row], {"height_cm": {"modifier": "GREATER_THAN", "value": 160}}
        )
        self.assertEqual(rows, [row])


if __name__ == "__main__":
    unittest.main()
