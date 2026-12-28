"""The `sources.list` op: the merged box list the page draws.

The page no longer reads Stash's stashBoxes itself: this op returns names,
the saved order and the reader's switches, plus the capability verdict — and
never an API key.
"""

import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import source_list  # noqa: E402
from backend.store import db, schema, source_caps  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"
OTHER = "https://javstash.org/graphql"
TPDB = "https://theporndb.net/graphql"

BOXES = [
    {"name": "StashDB", "endpoint": ENDPOINT, "api_key": "secret-1"},
    {"name": "JavStash", "endpoint": OTHER, "api_key": "secret-2"},
    {"name": "TPDB", "endpoint": TPDB, "api_key": "secret-3"},
]


class FakeStash:
    def __init__(self, boxes=None, config=None):
        self._boxes = boxes or BOXES
        self._config = config or {}

    def stash_boxes(self):
        return self._boxes

    def config(self):
        return self._config


def sources(*entries):
    return {"sources": json.dumps(list(entries))}


class SourceListTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.conn = db.connect(db.db_path(self._tmp.name))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def list(self, config=None, payload=None, stash=None):
        return source_list.list_sources(
            self.conn,
            payload or {},
            stash=stash or FakeStash(config=config),
        )

    def test_returns_the_saved_order_with_names_and_switches(self):
        result = self.list(sources(
            {"endpoint": OTHER, "enabled": True},
            {"endpoint": ENDPOINT, "enabled": False},
        ))
        rows = result["boxes"]
        self.assertEqual(
            [row["endpoint"] for row in rows], [OTHER, ENDPOINT, TPDB]
        )
        self.assertEqual(rows[0]["name"], "JavStash")
        self.assertTrue(rows[0]["enabled"])
        self.assertTrue(rows[0]["listed"])
        self.assertFalse(rows[1]["enabled"])
        self.assertTrue(rows[1]["listed"])
        # The unmentioned box is appended off.
        self.assertFalse(rows[2]["enabled"])
        self.assertFalse(rows[2]["listed"])

    def test_never_returns_a_key(self):
        rows = self.list(sources({"endpoint": ENDPOINT, "enabled": True}))[
            "boxes"
        ]
        for row in rows:
            self.assertNotIn("api_key", row)
            self.assertNotIn("secret", json.dumps(row))

    def test_reports_the_stash_rate_limit_for_the_fallback(self):
        boxes = [
            {
                "name": "StashDB",
                "endpoint": ENDPOINT,
                "api_key": "secret-1",
                "max_requests_per_minute": 60,
            },
            {"name": "JavStash", "endpoint": OTHER, "api_key": "secret-2"},
        ]
        rows = self.list(stash=FakeStash(boxes=boxes))["boxes"]
        by_endpoint = {row["endpoint"]: row for row in rows}
        self.assertEqual(by_endpoint[ENDPOINT]["stash_rate_limit"], 60)
        self.assertEqual(by_endpoint[OTHER]["stash_rate_limit"], 240)

    def test_a_never_saved_list_leaves_every_box_on(self):
        rows = self.list({})["boxes"]
        self.assertTrue(all(row["enabled"] for row in rows))

    def test_an_unsupported_box_is_off_and_says_so(self):
        source_caps.put(
            self.conn, TPDB, "unsupported", detail="no version"
        )
        rows = self.list(sources({"endpoint": TPDB, "enabled": True}))["boxes"]
        tpdb = next(row for row in rows if row["endpoint"] == TPDB)
        self.assertEqual(tpdb["status"], "unsupported")
        self.assertFalse(tpdb["enabled"])
        self.assertEqual(tpdb["detail"], "no version")

    def test_probe_refreshes_stale_verdicts_only_when_asked(self):
        with mock.patch.object(source_list.capabilities, "ensure") as ensure:
            self.list(sources({"endpoint": ENDPOINT, "enabled": True}))
            ensure.assert_not_called()
            self.list(
                sources({"endpoint": ENDPOINT, "enabled": True}),
                payload={"probe": "true"},
            )
            self.assertEqual(ensure.call_count, 3)

    def test_a_forced_probe_checks_every_source_or_just_one(self):
        with mock.patch.object(source_list.capabilities, "ensure") as ensure:
            self.list(
                sources({"endpoint": ENDPOINT, "enabled": True}),
                payload={"probe": "true", "force": "true"},
            )
            self.assertEqual(ensure.call_count, 3)
            for call in ensure.call_args_list:
                self.assertTrue(call.kwargs.get("force"))

            ensure.reset_mock()
            self.list(
                sources({"endpoint": ENDPOINT, "enabled": True}),
                payload={
                    "probe": "true",
                    "force": "true",
                    "endpoint": OTHER,
                },
            )
            ensure.assert_called_once()
            self.assertEqual(ensure.call_args.args[1], OTHER)
            self.assertTrue(ensure.call_args.kwargs.get("force"))

    def test_a_cached_verdict_is_reported(self):
        source_caps.put(
            self.conn, ENDPOINT, "ok", "v0.10.3", "OFFICIAL"
        )
        rows = self.list(sources({"endpoint": ENDPOINT, "enabled": True}))[
            "boxes"
        ]
        row = next(row for row in rows if row["endpoint"] == ENDPOINT)
        self.assertEqual(row["status"], "ok")
        self.assertEqual(row["version"], "v0.10.3")
        self.assertEqual(row["build_type"], "OFFICIAL")


if __name__ == "__main__":
    unittest.main()
