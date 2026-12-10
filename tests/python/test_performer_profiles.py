"""Tests for warming performer profiles during the crawl.

The batch query is what makes a performer page a local read even the first
time it opens; these tests hold the crawl-side rules: only missing profiles,
deduplicated, batched, bounded per pass, and never fatal to the scene write.
"""

import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import performer_profiles  # noqa: E402
from backend.services.source import client as box_service  # noqa: E402
from backend.store import db, profiles, schema  # noqa: E402

ENDPOINT = "https://javstash.org/graphql"
BOX = {"endpoint": ENDPOINT, "api_key": "k"}


def stored(conn, performer_id, profile_at=0):
    conn.execute(
        "INSERT INTO box_performers(endpoint, box_performer_id, name,"
        " updated_at, profile_at) VALUES(?, ?, ?, ?, ?)",
        (ENDPOINT, performer_id, performer_id, 1, profile_at),
    )
    conn.commit()


class WarmTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        schema.ensure_schema(self.conn)
        performer_profiles.reset()

    def tearDown(self):
        self.conn.close()
        performer_profiles.reset()

    def saves(self, calls, records=None):
        """A fake `performers_by_ids` that records the ids of each request."""

        def fake(_box, ids, timeout=None):
            calls.append(list(ids))
            if records is not None:
                return records
            return [
                {"id": performer_id, "name": performer_id}
                for performer_id in ids
            ]

        return fake

    def test_the_batch_query_names_the_root_field_and_the_ids(self):
        calls = []

        def fake(_box, text, variables=None, timeout=None, **kwargs):
            calls.append((text, variables, kwargs))
            return {"findPerformers": [{"id": "p1"}]}

        with mock.patch.object(box_service, "query", fake):
            records = box_service.performers_by_ids(
                BOX, [" p1 ", "p2", ""]
            )

        self.assertEqual(records, [{"id": "p1"}])
        text, variables, kwargs = calls[0]
        self.assertIn("query($ids:[ID!]!)", text)
        self.assertIn("findPerformers(ids:$ids)", text)
        self.assertEqual(variables, {"ids": ["p1", "p2"]})
        self.assertEqual(kwargs["op"], "findPerformers")

    def test_an_empty_id_list_makes_no_request(self):
        with mock.patch.object(box_service, "query") as query:
            self.assertEqual(box_service.performers_by_ids(BOX, []), [])
        query.assert_not_called()

    def test_only_missing_profiles_are_fetched(self):
        stored(self.conn, "p1")
        stored(self.conn, "p2", profile_at=123)
        calls = []

        with mock.patch.object(
            box_service, "performers_by_ids", self.saves(calls)
        ):
            result = performer_profiles.sync(
                self.conn, BOX, ENDPOINT, ["p1", "p2", "p1"]
            )

        self.assertEqual(calls, [["p1"]])
        self.assertEqual(result["saved"], 1)
        self.assertGreater(profiles.load(self.conn, ENDPOINT, "p1")["at"], 0)
        # A performer that already has a profile is left exactly as it was.
        self.assertEqual(profiles.load(self.conn, ENDPOINT, "p2")["at"], 123)

    def test_a_second_page_does_not_ask_for_the_same_performer(self):
        stored(self.conn, "p1")
        calls = []

        with mock.patch.object(
            box_service, "performers_by_ids", self.saves(calls)
        ):
            performer_profiles.sync(self.conn, BOX, ENDPOINT, ["p1"])
            performer_profiles.sync(self.conn, BOX, ENDPOINT, ["p1"])

        self.assertEqual(calls, [["p1"]])

    def test_warm_reads_the_page_rows(self):
        stored(self.conn, "p1")
        stored(self.conn, "p2")
        calls = []
        rows = [
            {"performers": [{"id": "p1"}, {"id": "p2"}]},
            {"performers": [{"id": "p1"}]},
        ]

        with mock.patch.object(
            box_service, "performers_by_ids", self.saves(calls)
        ):
            result = performer_profiles.warm(
                self.conn, BOX, ENDPOINT, rows
            )

        self.assertEqual(calls, [["p1", "p2"]])
        self.assertEqual(result["saved"], 2)

    def test_a_long_list_is_sent_in_batches(self):
        for index in range(120):
            stored(self.conn, "p{:03d}".format(index))
        calls = []

        with mock.patch.object(
            box_service, "performers_by_ids", self.saves(calls)
        ):
            performer_profiles.sync(
                self.conn,
                BOX,
                ENDPOINT,
                ["p{:03d}".format(index) for index in range(120)],
            )

        self.assertEqual([len(batch) for batch in calls], [50, 50, 20])

    def test_a_graphql_refusal_is_remembered_for_the_process(self):
        stored(self.conn, "p1")
        calls = []

        def refused(_box, ids, timeout=None):
            calls.append(list(ids))
            raise box_service.BoxError(
                "graphql", 'Cannot query field "findPerformers" on type "Query".'
            )

        with mock.patch.object(box_service, "performers_by_ids", refused):
            first = performer_profiles.sync(self.conn, BOX, ENDPOINT, ["p1"])
            second = performer_profiles.sync(self.conn, BOX, ENDPOINT, ["p1"])

        self.assertEqual(len(calls), 1)
        self.assertEqual(first["saved"], 0)
        self.assertTrue(second["skipped"])

    def test_a_network_failure_does_not_fail_the_caller(self):
        stored(self.conn, "p1")
        calls = []

        def broken(_box, ids, timeout=None):
            calls.append(list(ids))
            raise box_service.BoxError("network", "unreachable")

        with mock.patch.object(box_service, "performers_by_ids", broken):
            result = performer_profiles.sync(self.conn, BOX, ENDPOINT, ["p1"])
            # A transient failure is not a capability verdict: retried later.
            performer_profiles.sync(self.conn, BOX, ENDPOINT, ["p1"])

        self.assertEqual(result["saved"], 0)
        self.assertEqual(len(calls), 2)

    def test_the_pass_budget_caps_the_backfill(self):
        for index in range(5):
            stored(self.conn, "p{}".format(index))
        calls = []

        with mock.patch.object(
            box_service, "performers_by_ids", self.saves(calls)
        ):
            result = performer_profiles.backfill(
                self.conn, BOX, ENDPOINT, limit=2
            )

        self.assertEqual(result["saved"], 2)
        self.assertEqual([len(batch) for batch in calls], [2])
        # The rest stay missing for the next pass.
        self.assertEqual(
            len(performer_profiles.missing_ids(self.conn, ENDPOINT,
                                               ["p{}".format(i) for i in range(5)])),
            3,
        )

    def test_an_existing_profile_is_replaced_by_the_source_answer(self):
        stored(self.conn, "p1")
        with mock.patch.object(
            box_service,
            "performers_by_ids",
            self.saves(
                [],
                records=[{
                    "id": "p1",
                    "name": "A",
                    "ethnicity": "Asian",
                    "height": 156,
                    "images": [{"url": "https://img/1.jpg"}],
                }],
            ),
        ):
            performer_profiles.sync(self.conn, BOX, ENDPOINT, ["p1"])

        saved = profiles.load(self.conn, ENDPOINT, "p1")
        self.assertEqual(saved["performer"]["ethnicity"], "Asian")
        self.assertEqual(saved["performer"]["height"], 156)
        self.assertEqual(saved["performer"]["image"], "https://img/1.jpg")
