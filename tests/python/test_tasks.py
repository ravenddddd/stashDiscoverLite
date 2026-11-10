"""Tests for the two plugin tasks, `Sync` and `Scan`.

A fake Stash answers the subscription and library queries; a fake source
answers the pages. The assertions are the task's contract: what is written,
which clock is stamped, and what a cancelled or scopeless run does.
"""

import datetime
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import tasks  # noqa: E402
from backend.store import db, streams, sync_state  # noqa: E402
from backend.store import schema  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"
BOXES = [{"endpoint": ENDPOINT, "api_key": "k"}]


class FakeStash:
    def __init__(self, subscriptions=None, config=None, keys=None):
        self.subscriptions = subscriptions or []
        self._config = config or {}
        self.keys = keys or []
        self.tasks = []

    def config(self):
        return self._config

    def stash_boxes(self):
        return BOXES

    def database_path(self):
        # These tests exercise the crawl, not the ownership mirror; an empty
        # path is the "unreachable" case and leaves the mirror as it is.
        return ""

    def run_plugin_task(self, task, args=None):
        self.tasks.append((task, args))
        return 1

    def job_queue(self):
        return []


class FakeContext:
    def __init__(self, stash, payload=None, args=None):
        self.stash = stash
        self.plugin_dir = ""
        self._payload = payload or {}
        self._args = args or {}

    def arg(self, key, default=""):
        return {"task": "Sync", **self._args}.get(key, default)

    def raw_arg(self, key, default=None):
        return self._payload if key == "payload" else default


def page(*ids, date=None):
    if date is None:
        date = datetime.date.today().isoformat()
    return {
        "count": len(ids),
        "scenes": [
            {
                "id": scene_id,
                "code": scene_id,
                "title": scene_id,
                "release_date": date,
                "urls": [],
                "images": [],
                "tags": [],
                "performers": [],
            }
            for scene_id in ids
        ],
    }


class TaskTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.stash = FakeStash()
        self.calls = []

    def connect(self):
        return db.connect(db.db_path(self.dir))

    def run_task(self, handler, subscriptions=None, pages=None, config=None,
                 ctx=None):
        pages = pages if pages is not None else []

        def fake_page(_box, query, timeout=None):
            self.calls.append(dict(query))
            index = int(query.get("page") or 1) - 1
            if index < len(pages):
                result = pages[index]
            else:
                result = {"count": 0, "scenes": []}
            return result

        def fake_count(_box, query, timeout=None):
            return sum(len(part.get("scenes") or []) for part in pages)

        conn = self.connect()
        schema.ensure_schema(conn)
        try:
            with mock.patch.object(
                tasks.subscriptions_service, "subscribed", return_value=subscriptions or []
            ), mock.patch.object(
                tasks.box_service, "scene_page", fake_page
            ), mock.patch.object(
                tasks.box_service, "scene_count", fake_count
            ):
                return handler(
                    conn,
                    ctx or FakeContext(self.stash, {"scope": self.scope}),
                )
        finally:
            conn.close()

    scope = ""

    def scene_ids(self):
        conn = self.connect()
        try:
            return [
                row[0]
                for row in conn.execute(
                    "SELECT box_scene_id FROM scenes ORDER BY box_scene_id"
                )
            ]
        finally:
            conn.close()

    def test_sync_without_subscriptions_does_nothing(self):
        result = self.run_task(tasks.sync)
        self.assertEqual(result["pages"], 0)
        self.assertEqual(self.calls, [])

    def test_sync_writes_the_window_rows(self):
        subscriptions = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]
        result = self.run_task(
            tasks.sync, subscriptions=subscriptions, pages=[page("s1", "s2")]
        )
        self.assertEqual(result["pages"], 1)
        self.assertEqual(self.scene_ids(), ["s1", "s2"])
        conn = self.connect()
        try:
            self.assertGreater(
                sync_state.get(conn, "recent:{}:performer".format(ENDPOINT)), 0
            )
        finally:
            conn.close()

    def test_sync_drops_the_clock_of_a_group_that_is_gone(self):
        # A tag was unsubscribed between passes; its clock would otherwise
        # hold "last sync" at the day it stopped and make every pass due.
        conn = self.connect()
        schema.ensure_schema(conn)
        sync_state.mark(conn, "recent:{}:tag".format(ENDPOINT))
        conn.close()

        self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[page("s1")],
        )

        conn = self.connect()
        try:
            self.assertEqual(sync_state.get(conn, "recent:{}:tag".format(ENDPOINT)), 0)
            self.assertGreater(
                sync_state.get(conn, "recent:{}:performer".format(ENDPOINT)), 0
            )
        finally:
            conn.close()

    def test_sync_marks_the_pass_it_ran(self):
        self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[page("s1")],
        )
        conn = self.connect()
        try:
            ran = sync_state.get(conn, "last")
            self.assertGreater(ran, 0)
        finally:
            conn.close()

        # Everything is fresh now: a pass with nothing to do does not move it.
        self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[page("s1")],
        )
        conn = self.connect()
        try:
            self.assertEqual(sync_state.get(conn, "last"), ran)
        finally:
            conn.close()

    def test_sync_reads_subscribed_tags_in_one_query(self):
        subscriptions = [
            {"entity_type": "tag", "endpoint": ENDPOINT, "stash_id": "t1"},
            {"entity_type": "tag", "endpoint": ENDPOINT, "stash_id": "t2"},
        ]
        result = self.run_task(
            tasks.sync, subscriptions=subscriptions, pages=[page("s1")]
        )
        self.assertEqual(result["pages"], 1)
        # Both tags are one group on the endpoint: one source query, OR'd.
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(
            self.calls[0].get("tags"),
            {"value": ["t1", "t2"], "modifier": "INCLUDES"},
        )
        self.assertNotIn("performers", self.calls[0])
        self.assertEqual(self.scene_ids(), ["s1"])

    def test_scan_accepts_a_tag_scope(self):
        self.scope = "entity:{}|tag|t1".format(ENDPOINT)
        self.run_task(tasks.scan, pages=[page("s1"), {"count": 0, "scenes": []}])
        self.assertEqual(self.scene_ids(), ["s1"])
        self.assertEqual(
            self.calls[0].get("tags"),
            {"value": ["t1"], "modifier": "INCLUDES"},
        )

    def test_sync_skips_a_group_that_is_not_due(self):
        subscriptions = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]
        self.run_task(
            tasks.sync, subscriptions=subscriptions, pages=[page("s1")]
        )
        self.calls = []
        result = self.run_task(
            tasks.sync, subscriptions=subscriptions, pages=[page("s9")]
        )
        self.assertEqual(result["pages"], 0)
        self.assertEqual(self.calls, [])

    def test_sync_stops_when_the_window_is_passed(self):
        subscriptions = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]

        def full_page(prefix, date=None):
            ids = ["{}{}".format(prefix, index) for index in range(100)]
            return page(*ids, date=date)

        pages = [full_page("a"), full_page("b"), full_page("c", date="1990-01-01")]
        self.run_task(tasks.sync, subscriptions=subscriptions, pages=pages)
        self.assertEqual(len(self.calls), 3)

    def test_scan_reads_a_top_level_scope(self):
        # The page's Scan buttons send `scope` beside the manifest's
        # `mode`/`task` defaults, not inside a payload (the live bug: the task
        # used to ignore that shape and report "needs a scope").
        scope = "entity:{}|performer|p7".format(ENDPOINT)
        ctx = FakeContext(self.stash, args={"task": "Scan", "scope": scope})
        result = self.run_task(
            tasks.scan, pages=[page("s7")], ctx=ctx
        )
        self.assertEqual(result["targets"], 1)
        self.assertEqual(self.scene_ids(), ["s7"])

    def test_scan_without_a_scope_does_nothing(self):
        result = self.run_task(tasks.scan)
        self.assertEqual(result["targets"], 0)
        self.assertEqual(self.calls, [])

    def test_scan_walks_every_page_and_records_the_state(self):
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        pages = [page("s1"), {"count": 0, "scenes": []}]
        result = self.run_task(tasks.scan, pages=pages)
        self.assertEqual(result["pages"], 1)
        conn = self.connect()
        try:
            state = streams.get(conn, ENDPOINT, "entity:performer:p1")
        finally:
            conn.close()
        self.assertIsNotNone(state)
        self.assertGreaterEqual(state["pages"], 1)

    def test_scan_starts_at_the_head_and_confirms_it(self):
        # A backdated addition lands in the middle of the list; a walk that
        # resumed after the stored pages would step over it. The scan reads
        # the filmography from page one, so the 12-hour clock is confirmed by
        # the same pass.
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            streams.save(conn, ENDPOINT, "entity:performer:p1", pages=2, total=250)
        finally:
            conn.close()

        self.run_task(
            tasks.scan, pages=[page("s1"), {"count": 0, "scenes": []}]
        )

        self.assertEqual(self.calls[0].get("page"), 1)
        conn = self.connect()
        try:
            state = streams.get(conn, ENDPOINT, "entity:performer:p1")
        finally:
            conn.close()
        self.assertGreater(state["fetched_at"], 0)

    def test_scan_writes_the_entity_rows(self):
        # v22 has no feed mark: a scan is just rows; the subscription scope is
        # a read-time filter.
        self.scope = "entity:{}|performer|p9".format(ENDPOINT)
        self.run_task(tasks.scan, pages=[page("s9")])
        self.assertEqual(self.scene_ids(), ["s9"])
