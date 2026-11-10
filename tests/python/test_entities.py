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
                    ("Aoi", "subscribed", [(ENDPOINT, "p1"), ("https://b/graphql", "p9")]),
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
