"""Tests for the subscribed/ignored state mirror.

The state is a custom field in Stash's database; these tests build a
Stash-shaped file with the two tables the read touches (the entity table and
its custom fields, plus the stash-id links) and assert that the mirror is a
faithful copy of it.
"""

import os
import pathlib
import sqlite3
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import store as store_ops  # noqa: E402
from backend.store import db  # noqa: E402

FIELD = "plugin.stashDiscoverLite.state"
ENDPOINT = "https://stashdb.org/graphql"


class FakeStash:
    """The one thing the mirror reads: where Stash's database is."""

    def __init__(self, path):
        self.path = path

    def database_path(self):
        return self.path


def write_stash_db(path, performers=(), studios=(), tags=()):
    """A Stash-shaped database with the three entity tables and their fields.

    Each entry is `(local id, name, state or None, [(endpoint, stash id)])`.
    """
    conn = sqlite3.connect(path)
    try:
        for kind, rows in (
            ("performer", performers),
            ("studio", studios),
            ("tag", tags),
        ):
            table = kind + "s"
            for name in (
                table,
                "{}_custom_fields".format(kind),
                "{}_stash_ids".format(kind),
            ):
                conn.execute("DROP TABLE IF EXISTS {}".format(name))
            conn.execute(
                "CREATE TABLE {}(id INTEGER PRIMARY KEY, name TEXT)".format(
                    table
                )
            )
            conn.execute(
                "CREATE TABLE {}_custom_fields"
                "({}_id INTEGER, field TEXT, value TEXT)".format(kind, kind)
            )
            conn.execute(
                "CREATE TABLE {}_stash_ids"
                "({}_id INTEGER, endpoint TEXT, stash_id TEXT)".format(
                    kind, kind
                )
            )
            for index, (name, state, links) in enumerate(rows, start=1):
                conn.execute(
                    "INSERT INTO {} VALUES(?, ?)".format(table), (index, name)
                )
                if state is not None:
                    conn.execute(
                        "INSERT INTO {}_custom_fields VALUES(?, ?, ?)".format(
                            kind
                        ),
                        (index, FIELD, state),
                    )
                for endpoint, stash_id in links:
                    conn.execute(
                        "INSERT INTO {}_stash_ids VALUES(?, ?, ?)".format(
                            kind
                        ),
                        (index, endpoint, stash_id),
                    )
        conn.commit()
    finally:
        conn.close()


class EntityStatesTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.stash_path = os.path.join(self.dir, "stash-go.sqlite")

    def run_op(self, op, payload=None, stash=None):
        return store_ops.run(op, payload or {}, self.dir, stash=stash)

    def refresh(self, factories):
        write_stash_db(self.stash_path, **factories)
        return self.run_op(
            "entities.refresh", {}, stash=FakeStash(self.stash_path)
        )

    def test_copies_each_state_onto_every_source_link(self):
        result = self.refresh(
            {
                "performers": [
                    (
                        "Aoi",
                        "subscribed",
                        [(ENDPOINT, "p1"), ("https://b/graphql", "p9")],
                    ),
                    ("B", "ignored", [(ENDPOINT, "p2")]),
                    ("C", None, [(ENDPOINT, "p3")]),
                ],
                "studios": [("Milky", "ignored", [(ENDPOINT, "st1")])],
                "tags": [("NTR", "subscribed", [(ENDPOINT, "t1")])],
            }
        )
        self.assertTrue(result["refreshed"])
        self.assertEqual(result["count"], 5)

        rows = self.run_op("entities.list")["entities"]
        by_key = {(row["kind"], row["box_id"]): row for row in rows}
        # The endpoint is normalised, the box id follows the source's link.
        self.assertEqual(
            by_key[("performer", "p1")],
            {
                "endpoint": ENDPOINT,
                "kind": "performer",
                "box_id": "p1",
                "state": "subscribed",
                "name": "Aoi",
                # The settings list restores by writing the field on this id.
                "local_id": "1",
            },
        )
        self.assertEqual(by_key[("performer", "p9")]["state"], "subscribed")
        self.assertEqual(by_key[("performer", "p2")]["state"], "ignored")
        self.assertEqual(by_key[("studio", "st1")]["state"], "ignored")
        self.assertEqual(by_key[("tag", "t1")]["state"], "subscribed")
        # No state, no row: the mirror answers "is this ignored", not "does
        # this exist".
        self.assertNotIn(("performer", "p3"), by_key)

    def test_ignores_a_value_the_field_does_not_define(self):
        result = self.refresh(
            {
                "performers": [
                    ("A", "Subscribed ", [(ENDPOINT, "p1")]),
                    ("B", "maybe", [(ENDPOINT, "p2")]),
                    ("C", "", [(ENDPOINT, "p3")]),
                ]
            }
        )
        self.assertEqual(result["count"], 1)
        rows = self.run_op("entities.list")["entities"]
        self.assertEqual([row["box_id"] for row in rows], ["p1"])
        self.assertEqual(rows[0]["state"], "subscribed")

    def test_drops_rows_whose_state_or_link_is_gone(self):
        self.refresh(
            {"performers": [("A", "ignored", [(ENDPOINT, "p1"), (ENDPOINT, "p2")])]}
        )
        self.assertEqual(len(self.run_op("entities.list")["entities"]), 2)

        # Re-subscribing to the entity on one source and unlinking the other
        # leaves one row; the state edit in Stash is what a manual change to
        # the field looks like.
        self.refresh(
            {"performers": [("A", "subscribed", [(ENDPOINT, "p1")])]}
        )
        rows = self.run_op("entities.list")["entities"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["state"], "subscribed")

    def test_a_missing_database_leaves_the_mirror_alone(self):
        self.refresh({"performers": [("A", "ignored", [(ENDPOINT, "p1")])]})
        result = self.run_op(
            "entities.refresh",
            {},
            stash=FakeStash(os.path.join(self.dir, "nope.sqlite")),
        )
        self.assertFalse(result["refreshed"])
        self.assertEqual(len(self.run_op("entities.list")["entities"]), 1)

    def test_a_second_read_reuses_the_fresh_mirror(self):
        # The first read marks the mirror with the library state it saw, so a
        # second read of the same state copies nothing. A state edit in Stash
        # moves that state, and the next read picks the change up.
        self.refresh({"performers": [("A", "subscribed", [(ENDPOINT, "p1")])]})
        conn = db.connect(db.db_path(self.dir))
        try:
            # A row the rebuild would drop, planted between reads. It survives
            # the second read only because that read skipped the copy.
            conn.execute(
                "INSERT INTO entity_states"
                "(endpoint, kind, box_id, state, name, local_id, updated_at)"
                " VALUES(?, 'performer', 'rogue', 'ignored', 'X', '9', 0)",
                (ENDPOINT,),
            )
            conn.commit()
        finally:
            conn.close()

        result = self.run_op(
            "entities.refresh", {}, stash=FakeStash(self.stash_path)
        )
        self.assertTrue(result["refreshed"])
        self.assertFalse(result["changed"])
        self.assertIn(
            "rogue",
            [row["box_id"] for row in self.run_op("entities.list")["entities"]],
        )

        self.refresh({"performers": [("A", "ignored", [(ENDPOINT, "p1")])]})
        rows = self.run_op("entities.list")["entities"]
        self.assertNotIn("rogue", [row["box_id"] for row in rows])
        self.assertEqual(rows[0]["state"], "ignored")

    def test_list_filters_by_kind(self):
        self.refresh(
            {
                "performers": [("A", "ignored", [(ENDPOINT, "p1")])],
                "studios": [("S", "ignored", [(ENDPOINT, "st1")])],
            }
        )
        rows = self.run_op("entities.list", {"kind": "studio"})["entities"]
        self.assertEqual([row["kind"] for row in rows], ["studio"])


if __name__ == "__main__":
    unittest.main()

class IgnoredScenesTest(unittest.TestCase):
    """The lists leave out what the reader ignored (backlog #10)."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def run_op(self, op, payload=None, stash=None):
        return store_ops.run(op, payload or {}, self.dir, stash=stash)

    def upsert(self, *scenes):
        self.run_op(
            "catalog.upsert", {"endpoint": ENDPOINT, "scenes": list(scenes)}
        )

    def mark(self, kind, box_id, state, name="x"):
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "INSERT INTO entity_states"
                "(endpoint, kind, box_id, state, name, updated_at)"
                " VALUES(?, ?, ?, ?, ?, ?)"
                " ON CONFLICT(endpoint, kind, box_id) DO UPDATE SET"
                " state=excluded.state",
                (ENDPOINT, kind, box_id, state, name, db.now_ms()),
            )
            conn.commit()
        finally:
            conn.close()

    def scenes(self, **payload):
        return self.run_op("catalog.scenes", dict({"endpoint": ENDPOINT}, **payload))

    def scene(self, scene_id, performer, studio, tag):
        return {
            "id": scene_id,
            "code": "ABC-" + scene_id,
            "title": "Scene " + scene_id,
            "release_date": "2026-01-01",
            "duration": 60,
            "studio": {"id": studio, "name": studio},
            "details": "",
            "images": [],
            "urls": [],
            "tags": [{"id": tag, "name": tag}],
            "performers": [{"id": performer, "name": performer}],
        }

    def setUpScenes(self):
        self.upsert(
            self.scene("s1", "p1", "st1", "t1"),
            self.scene("s2", "p2", "st2", "t2"),
        )

    def test_an_ignored_performer_hides_their_scenes(self):
        self.setUpScenes()
        self.assertEqual(self.scenes()["count"], 2)

        self.mark("performer", "p1", "ignored")
        result = self.scenes()
        self.assertEqual(result["count"], 1)
        self.assertEqual([row["id"] for row in result["scenes"]], ["s2"])
        # Their own page is filtered too: the tab and the entity page read the
        # same clauses.
        self.assertEqual(self.scenes(performer="p1")["count"], 0)

    def test_an_ignored_studio_hides_its_scenes(self):
        self.setUpScenes()
        self.mark("studio", "st1", "ignored")
        self.assertEqual(
            [row["id"] for row in self.scenes()["scenes"]], ["s2"]
        )

    def test_an_ignored_tag_hides_scenes_carrying_it(self):
        self.setUpScenes()
        self.mark("tag", "t1", "ignored")
        self.assertEqual(
            [row["id"] for row in self.scenes()["scenes"]], ["s2"]
        )

    def test_a_subscribed_entity_hides_nothing(self):
        self.setUpScenes()
        self.mark("performer", "p1", "subscribed")
        self.assertEqual(self.scenes()["count"], 2)

    def test_an_ignored_entity_wins_over_a_wanted_scene(self):
        self.setUpScenes()
        self.mark("tag", "t1", "ignored")
        self.run_op(
            "decisions.set",
            {"kind": "wanted", "endpoint": ENDPOINT, "scene_id": "s1"},
        )
        wanted = self.scenes(
            criteria={
                "scene_state": {
                    "value": ["wanted"],
                    "modifier": "INCLUDES",
                }
            }
        )
        self.assertEqual(wanted["count"], 0)

    def test_the_ranking_leaves_out_ignored_entities(self):
        from backend.store import trend as trend_store

        self.setUpScenes()
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.executemany(
                "INSERT INTO trend(endpoint, scene_id, rank, fetched_at)"
                " VALUES(?, ?, ?, ?)",
                [
                    (ENDPOINT, "s1", 1, 1),
                    (ENDPOINT, "s2", 2, 1),
                ],
            )
            conn.commit()
        finally:
            conn.close()

        conn = db.connect(db.db_path(self.dir))
        try:
            before = trend_store.page(conn, ENDPOINT, 10, 0)
            self.mark("performer", "p1", "ignored")
            after = trend_store.page(conn, ENDPOINT, 10, 0)
            performers = trend_store.performers(conn, ENDPOINT, 10)
        finally:
            conn.close()
        self.assertEqual([scene for scene, _rank in before], ["s1", "s2"])
        self.assertEqual([scene for scene, _rank in after], ["s2"])
        # The ranking's performer cards follow the same rule: the ignored
        # performer is gone, the other stays.
        self.assertEqual([row["id"] for row in performers], ["p2"])


if __name__ == "__main__":
    unittest.main()
