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
from backend.store import (  # noqa: E402
    db,
    schema,  # noqa: E402
    streams,
    sync_state,
)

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
                 ctx=None, upcoming=None, fail_released=False):
        pages = pages if pages is not None else []
        upcoming = upcoming if upcoming is not None else []

        def fake_page(_box, query, timeout=None):
            self.calls.append(dict(query))
            # Sync makes two walks: the released window asks for dates below
            # tomorrow, the upcoming one for dates above today. A page list
            # without a date filter (a `Scan`) reads `pages`.
            modifier = (query.get("date") or {}).get("modifier")
            if fail_released and modifier == "LESS_THAN":
                raise RuntimeError("source down")
            bucket = upcoming if modifier == "GREATER_THAN" else pages
            index = int(query.get("page") or 1) - 1
            if index < len(bucket):
                result = bucket[index]
            else:
                result = {"count": 0, "scenes": []}
            return result

        def fake_count(_box, query, timeout=None):
            return sum(len(part.get("scenes") or []) for part in pages)

        conn = self.connect()
        schema.ensure_schema(conn)
        stash = self.stash
        if config is not None:
            # The task reads its numbers from Stash's plugin configuration.
            stash = FakeStash(config=config)
        try:
            with mock.patch.object(
                tasks.subscriptions_service,
                "subscribed",
                return_value=subscriptions or [],
            ), mock.patch.object(
                tasks.box_service, "scene_page", fake_page
            ), mock.patch.object(
                tasks.box_service, "scene_count", fake_count
            ):
                return handler(
                    conn,
                    ctx or FakeContext(stash, {"scope": self.scope}),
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

    def test_sync_without_subscriptions_prunes_the_leftover_clocks(self):
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, "recent:{}:performer".format(ENDPOINT), now=1)
            sync_state.mark(conn, "last", now=1)
        finally:
            conn.close()

        result = self.run_task(tasks.sync)

        self.assertEqual(result["pages"], 0)
        conn = self.connect()
        try:
            keys = [
                row[0]
                for row in conn.execute(
                    "SELECT key FROM sync_state WHERE key LIKE 'recent:%'"
                )
            ]
            self.assertEqual(keys, [])
            # The empty pass stamped itself, so the next check is an interval
            # away instead of immediate.
            self.assertGreater(sync_state.get(conn, tasks.LAST_PASS_KEY), 1)
        finally:
            conn.close()

    def test_sync_prunes_a_link_whose_source_is_gone(self):
        # The box was removed (or its URL edited) after the entity was
        # subscribed; Stash keeps the old stash_id on the local record.
        gone = "https://gone.test/graphql"
        subscriptions = [
            {
                "entity_type": "performer",
                "endpoint": gone,
                "stash_id": "p1",
            }
        ]
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, "recent:{}:performer".format(gone), now=1)
            sync_state.mark(conn, "last", now=1)
        finally:
            conn.close()

        result = self.run_task(tasks.sync, subscriptions=subscriptions)

        self.assertEqual(result["groups"], 0)
        self.assertEqual(self.calls, [])
        conn = self.connect()
        try:
            keys = [
                row[0]
                for row in conn.execute(
                    "SELECT key FROM sync_state WHERE key LIKE 'recent:%'"
                )
            ]
            self.assertEqual(keys, [])
            self.assertGreater(sync_state.get(conn, tasks.LAST_PASS_KEY), 1)
        finally:
            conn.close()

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
        # Two walks: the released page, then the upcoming walk's empty page.
        self.assertEqual(result["pages"], 2)
        self.assertEqual(self.scene_ids(), ["s1", "s2"])
        conn = self.connect()
        try:
            self.assertGreater(
                sync_state.get(conn, "recent:{}:performer".format(ENDPOINT)), 0
            )
        finally:
            conn.close()

    def test_the_sync_write_carries_the_plugin_dir(self):
        ctx = FakeContext(self.stash, {"scope": self.scope})
        ctx.plugin_dir = self.dir
        with mock.patch.object(
            tasks.catalog, "upsert", wraps=tasks.catalog.upsert
        ) as upsert:
            self.run_task(
                tasks.sync,
                subscriptions=[
                    {
                        "entity_type": "performer",
                        "endpoint": ENDPOINT,
                        "stash_id": "p1",
                    }
                ],
                pages=[page("s1")],
                ctx=ctx,
            )
        self.assertEqual(upsert.call_args[0][2], self.dir)

    def test_the_scan_write_carries_the_plugin_dir(self):
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        ctx = FakeContext(self.stash, {"scope": self.scope})
        ctx.plugin_dir = self.dir
        with mock.patch.object(
            tasks.catalog, "upsert", wraps=tasks.catalog.upsert
        ) as upsert:
            self.run_task(
                tasks.scan,
                pages=[page("s1"), {"count": 0, "scenes": []}],
                ctx=ctx,
            )
        self.assertEqual(upsert.call_args[0][2], self.dir)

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

    def test_sync_walks_released_and_upcoming_in_one_pass(self):
        today = datetime.date.today()
        tomorrow = (today + datetime.timedelta(days=1)).isoformat()
        future = (today + datetime.timedelta(days=30)).isoformat()
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[page("s1")],
            upcoming=[page("u1", date=future)],
        )
        self.assertEqual(self.scene_ids(), ["s1", "u1"])
        released = [
            call
            for call in self.calls
            if (call.get("date") or {}).get("modifier") == "LESS_THAN"
        ]
        upcoming = [
            call
            for call in self.calls
            if (call.get("date") or {}).get("modifier") == "GREATER_THAN"
        ]
        # Released ends at tomorrow (today still counts); upcoming starts
        # after today, so a scene dated today is never read twice.
        self.assertEqual(len(released), 1)
        self.assertEqual(released[0]["date"]["value"], tomorrow)
        self.assertEqual(len(upcoming), 1)
        self.assertEqual(upcoming[0]["date"]["value"], today.isoformat())
        self.assertEqual(result["pages"], 2)

    def test_a_failed_released_walk_leaves_the_clock_and_still_reads_upcoming(
        self,
    ):
        future = (datetime.date.today() + datetime.timedelta(days=30)).isoformat()
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[page("s1")],
            upcoming=[page("u1", date=future)],
            fail_released=True,
        )
        # The upcoming window still landed its rows…
        self.assertEqual(self.scene_ids(), ["u1"])
        # …but the group stays due: the next pass retries the released window.
        self.assertEqual(result["groups"], 0)
        conn = self.connect()
        try:
            self.assertEqual(
                sync_state.get(
                    conn, "recent:{}:performer".format(ENDPOINT)
                ),
                0,
            )
        finally:
            conn.close()

    def test_sync_marks_the_pass_it_ran(self):
        from backend.store import sync_summary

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
            summary = sync_summary.read(conn)
        finally:
            conn.close()
        # The settings page's second line: what that pass actually refreshed.
        self.assertEqual(summary["groups"], 1)
        self.assertGreater(summary["pages"], 0)
        self.assertGreater(summary["rows"], 0)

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
            self.assertEqual(sync_summary.read(conn), summary)
        finally:
            conn.close()

    def test_sync_marks_a_group_cut_by_the_request_limit(self):
        # A full page with nothing older than the window: the budget is what
        # stopped the walk, so the group is reported as truncated.
        from backend.store import sync_summary

        full = page(*["s{}".format(i) for i in range(100)])
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[full],
            config={"syncRequestLimit": "1"},
        )
        self.assertEqual(result["truncated"], 1)
        conn = self.connect()
        try:
            summary = sync_summary.read(conn)
        finally:
            conn.close()
        self.assertEqual(summary["truncated"], 1)

    def test_sync_does_not_mark_a_group_stopped_by_the_recent_range(self):
        old = (datetime.date.today() - datetime.timedelta(days=90)).isoformat()
        full = page(*["s{}".format(i) for i in range(99)])
        full["scenes"].append({
            "id": "old",
            "code": "old",
            "title": "old",
            "release_date": old,
            "urls": [],
            "images": [],
            "tags": [],
            "performers": [],
        })
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[full],
            config={"syncRequestLimit": "5"},
        )
        self.assertEqual(result["truncated"], 0)

    def test_sync_treats_a_zero_range_as_the_default(self):
        # There is no unlimited range: a zero (or junk) stored value takes the
        # default 30 days — a page of rows 40 days old ends the walk, while a
        # 60-day setting reads on to the next page.
        day = (datetime.date.today() - datetime.timedelta(days=40)).isoformat()
        pages = [page(*["s{}".format(i) for i in range(100)], date=day)]
        subscription = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]
        defaulted = self.run_task(
            tasks.sync,
            subscriptions=subscription,
            pages=pages,
            config={"recentDays": "0"},
            ctx=FakeContext(
                FakeStash(config={"recentDays": "0"}),
                {"scope": self.scope},
                {"force": "true"},
            ),
        )
        # The released page 1 stops at the default cutoff, plus the upcoming
        # walk's own empty first page.
        self.assertEqual(defaulted["pages"], 2)

        self.calls = []
        wider = self.run_task(
            tasks.sync,
            subscriptions=subscription,
            pages=pages,
            config={"recentDays": "60"},
            ctx=FakeContext(
                FakeStash(config={"recentDays": "60"}),
                {"scope": self.scope},
                {"force": "true"},
            ),
        )
        # Page 1, the empty page 2, and the upcoming walk's empty first page.
        self.assertEqual(wider["pages"], 3)

    def test_sync_uses_a_daily_default_interval(self):
        # The interval is in hours now; 13 hours after a pass is still fresh.
        now = db.now_ms()
        conn = self.connect()
        schema.ensure_schema(conn)
        sync_state.mark(
            conn,
            "recent:{}:performer".format(ENDPOINT),
            now=now - 13 * 60 * 60 * 1000,
        )
        conn.close()
        subscription = {
            "entity_type": "performer",
            "endpoint": ENDPOINT,
            "stash_id": "p1",
        }
        fresh = self.run_task(
            tasks.sync, subscriptions=[subscription], pages=[page("s1")]
        )
        self.assertEqual(fresh["groups"], 0)

        # A six-hour setting makes the same clock due.
        due = self.run_task(
            tasks.sync,
            subscriptions=[subscription],
            pages=[page("s1")],
            config={"recentRefreshHours": "6"},
        )
        self.assertEqual(due["groups"], 1)

    def test_a_forced_sync_ignores_the_group_clock(self):
        # The page's "sync now" asks for a pass regardless of the interval;
        # everything else about the pass is unchanged.
        now = db.now_ms()
        conn = self.connect()
        schema.ensure_schema(conn)
        sync_state.mark(conn, "recent:{}:performer".format(ENDPOINT), now=now)
        conn.close()
        subscription = {
            "entity_type": "performer",
            "endpoint": ENDPOINT,
            "stash_id": "p1",
        }
        fresh = self.run_task(
            tasks.sync, subscriptions=[subscription], pages=[page("s1")]
        )
        self.assertEqual(fresh["groups"], 0)
        forced = self.run_task(
            tasks.sync,
            subscriptions=[subscription],
            pages=[page("s1")],
            ctx=FakeContext(
                self.stash, {"scope": self.scope}, {"force": "true"}
            ),
        )
        self.assertEqual(forced["groups"], 1)

    def test_sync_reads_subscribed_tags_in_one_query(self):
        subscriptions = [
            {"entity_type": "tag", "endpoint": ENDPOINT, "stash_id": "t1"},
            {"entity_type": "tag", "endpoint": ENDPOINT, "stash_id": "t2"},
        ]
        result = self.run_task(
            tasks.sync, subscriptions=subscriptions, pages=[page("s1")]
        )
        self.assertEqual(result["pages"], 2)
        # Both tags are one group on the endpoint: one source query, OR'd.
        # (Sync asks twice per group — released and upcoming — so the released
        # walk is the one carrying the entity filter here.)
        released = [
            call
            for call in self.calls
            if (call.get("date") or {}).get("modifier") != "GREATER_THAN"
        ]
        self.assertEqual(len(released), 1)
        self.assertEqual(
            released[0].get("tags"),
            {"value": ["t1", "t2"], "modifier": "INCLUDES"},
        )
        self.assertNotIn("performers", released[0])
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
        released = [
            call
            for call in self.calls
            if (call.get("date") or {}).get("modifier") == "LESS_THAN"
        ]
        # Three released pages (the third reaches past the window), plus the
        # upcoming walk's own empty first page.
        self.assertEqual(len(released), 3)
        self.assertEqual(len(self.calls), 4)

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


class GraphStash(FakeStash):
    """A fake Stash for the clear task: discovery answers and write calls."""

    def __init__(self, found=None, fail=()):
        super().__init__()
        self.found = found or {}
        self.fail = set(fail)
        self.calls = []

    def graphql(self, query, variables=None):
        self.calls.append((query, variables or {}))
        for kind, root, collection in (
            ("performer", "findPerformers", "performers"),
            ("studio", "findStudios", "studios"),
            ("tag", "findTags", "tags"),
        ):
            if root in query:
                ids = self.found.get(kind, [])
                return {
                    root: {
                        "count": len(ids),
                        collection: [{"id": value} for value in ids],
                    }
                }
        for kind, mutation in (
            ("performer", "bulkPerformerUpdate"),
            ("studio", "studioUpdate"),
            ("tag", "tagUpdate"),
        ):
            if mutation in query and kind in self.fail:
                raise RuntimeError("{} refused".format(kind))
        return {}


class ClearFieldsTaskTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        conn = db.connect(db.db_path(self.dir))
        schema.ensure_schema(conn)
        self.addCleanup(conn.close)
        self.conn = conn

    def run_task(self, stash, dry_run, fields="all"):
        ctx = FakeContext(
            stash,
            args={
                "task": "ClearFields",
                "dryRun": "true" if dry_run else "false",
                "fields": fields,
            },
        )
        return tasks.clear_fields(self.conn, ctx)

    def test_the_dry_run_counts_and_writes_nothing(self):
        stash = GraphStash({"performer": ["p1"], "studio": ["s1", "s2"]})
        result = self.run_task(stash, dry_run=True)

        self.assertTrue(result["dry_run"])
        self.assertEqual(result["counts"], {"performer": 1, "studio": 2, "tag": 0})
        # Discovery asks the same NOT_NULL question the dialog counts with.
        finds = [call for call in stash.calls if "find" in call[0]]
        self.assertEqual(len(finds), 3)
        for _query, variables in finds:
            self.assertEqual(
                variables["f"], [{"field": tasks.CLEAR_FIELDS[0],
                                  "modifier": "NOT_NULL"}]
            )
        self.assertEqual(
            [call for call in stash.calls if "mutation" in call[0]], []
        )

    def test_a_real_run_batches_performers_and_updates_studios_one_by_one(self):
        stash = GraphStash(
            {"performer": ["p1", "p2"], "studio": ["s1"], "tag": ["t1"]}
        )
        result = self.run_task(stash, dry_run=False)

        self.assertFalse(result["dry_run"])
        self.assertEqual(result["cleared"], 4)
        self.assertEqual(result["failed"], 0)
        writes = [call for call in stash.calls if "mutation" in call[0]]
        # One bulk call for the two performers, then one update per studio/tag.
        self.assertEqual(len(writes), 3)
        bulk = writes[0][1]["input"]
        self.assertEqual(bulk["ids"], ["p1", "p2"])
        self.assertEqual(
            bulk["custom_fields"], {"remove": [tasks.CLEAR_FIELDS[0]]}
        )
        self.assertEqual(writes[1][1]["input"]["id"], "s1")
        self.assertEqual(writes[2][1]["input"]["id"], "t1")

    def test_a_failed_write_ends_the_run_as_an_error(self):
        stash = GraphStash({"studio": ["s1"]}, fail=("studio",))
        with self.assertRaises(RuntimeError) as raised:
            self.run_task(stash, dry_run=False)
        self.assertIn("failed", str(raised.exception))
