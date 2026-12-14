"""Tests for the two plugin tasks, `Sync` and `Scan`.

A fake Stash answers the subscription and library queries; a fake source
answers the pages. The assertions are the task's contract: what is written,
which clock is stamped, and what a cancelled or scopeless run does.
"""

import datetime
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import tasks  # noqa: E402
from backend.services.source import client as box_service  # noqa: E402
from backend.store import (  # noqa: E402
    catalog,
    db,
    schema,  # noqa: E402
    streams,
    sync_state,
    task_results,
)

ENDPOINT = "https://stashdb.org/graphql"
BOXES = [{"endpoint": ENDPOINT, "api_key": "k"}]
OTHER = "https://javstash.org/graphql"


def probe_ok(_box, timeout=None):
    return {
        "status": "ok",
        "version": "v0.10.3",
        "build_type": "OFFICIAL",
        "detail": "",
    }


def probe_unsupported(_box, timeout=None):
    # What ThePornDB answers to `{version{...}}`.
    return {
        "status": "unsupported",
        "version": "",
        "build_type": "",
        "detail": 'graphql: Cannot query field "version" on type "Query".',
    }


def probe_failed(_box, timeout=None):
    # A real source with a bad key, or a transient outage: not a verdict.
    return {
        "status": "error",
        "version": "",
        "build_type": "",
        "detail": "auth: Auth failed - check this source's API key",
    }


class FakeStash:
    def __init__(self, subscriptions=None, config=None, keys=None,
                 boxes=None):
        self.subscriptions = subscriptions or []
        self._config = config or {}
        self.keys = keys or []
        self.boxes = boxes or BOXES
        self.tasks = []

    def config(self):
        return self._config

    def stash_boxes(self):
        return self.boxes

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


def page(
    *ids,
    date=None,
    updated="2026-01-01T00:00:00+00:00",
    count=None,
    performers=(),
    studio=None,
):
    if date is None:
        date = datetime.date.today().isoformat()
    return {
        "count": len(ids) if count is None else count,
        "scenes": [
            {
                "id": scene_id,
                "code": scene_id,
                "title": scene_id,
                "updated": updated,
                "release_date": date,
                "urls": [],
                "images": [],
                "tags": [],
                "performers": [
                    {"performer": {"id": performer, "name": performer}}
                    for performer in performers
                ],
                **({"studio": studio} if studio is not None else {}),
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
                 ctx=None, boxes=None, probe=None, fail=False, fail_at=None,
                 on_page=None):
        pages = pages if pages is not None else []

        def fake_page(_box, query, timeout=None):
            self.calls.append(dict(query))
            if fail or (fail_at is not None and len(self.calls) == fail_at):
                raise RuntimeError("source down")
            if on_page is not None:
                on_page(_box, query)
            index = int(query.get("page") or 1) - 1
            if index < len(pages):
                return pages[index]
            return {"count": 0, "scenes": []}

        def fake_count(_box, query, timeout=None):
            return sum(len(part.get("scenes") or []) for part in pages)

        conn = self.connect()
        schema.ensure_schema(conn)
        stash = self.stash
        if config is not None:
            # The task reads its numbers from Stash's plugin configuration.
            stash = FakeStash(config=config, boxes=boxes or self.stash.boxes)
        try:
            with mock.patch.object(
                tasks.subscriptions_service,
                "subscribed",
                return_value=subscriptions or [],
            ), mock.patch.object(
                tasks.box_service, "scene_page", fake_page
            ), mock.patch.object(
                tasks.box_service, "scene_count", fake_count
            ), mock.patch.object(
                tasks.capabilities, "probe", probe or probe_ok
            ), mock.patch.object(tasks.time, "sleep"):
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

    def link_scene(self, scene_id, *, performer="p1", studio=None):
        """A stored scene performer p1 (or another) already links."""
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            row = {
                "id": scene_id,
                "code": scene_id,
                "title": scene_id,
                "release_date": "2020-01-01",
                "urls": [],
                "images": [],
                "tags": [],
                "performers": (
                    [{"id": performer, "name": performer}]
                    if performer
                    else []
                ),
            }
            if studio is not None:
                row["studio"] = studio
            catalog.upsert(
                conn,
                {"endpoint": ENDPOINT, "scenes": [row]},
                "",
            )
        finally:
            conn.close()

    def links(self):
        conn = self.connect()
        try:
            return {
                row[0]
                for row in conn.execute(
                    "SELECT box_scene_id FROM scene_performers"
                    " WHERE endpoint=? AND box_performer_id='p1'",
                    (ENDPOINT,),
                )
            }
        finally:
            conn.close()

    def test_the_busy_task_names_cover_the_writers(self):
        # The database-wide operations read this list from `busy`; a task
        # added to the registry and left out here fails silently.
        from backend.ops import busy

        self.assertEqual(
            set(tasks.TASKS) - {"request", "clearfields"},
            {name.lower() for name in busy.BLOCKING_TASKS},
        )

    def test_sync_without_subscriptions_does_nothing(self):
        result = self.run_task(tasks.sync)
        self.assertEqual(result["pages"], 0)
        self.assertEqual(self.calls, [])

    def test_sync_without_subscriptions_prunes_the_leftover_clocks(self):
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, "recent:{}:performer".format(ENDPOINT), now=1)
            sync_state.mark_failed(
                conn, "failed:{}:performer".format(ENDPOINT), now=1
            )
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
                    "SELECT key FROM sync_state"
                    " WHERE key LIKE 'recent:%' OR key LIKE 'failed:%'"
                )
            ]
            self.assertEqual(keys, [])
            # The empty pass stamped itself, so the next check is an interval
            # away instead of immediate.
            self.assertGreater(sync_state.get(conn, sync_state.LAST_PASS_KEY), 1)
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
            self.assertGreater(sync_state.get(conn, sync_state.LAST_PASS_KEY), 1)
        finally:
            conn.close()

    def test_sync_skips_a_source_the_reader_switched_off(self):
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, "recent:{}:performer".format(ENDPOINT), now=1)
        finally:
            conn.close()

        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            config={
                "sources": json.dumps(
                    [{"endpoint": ENDPOINT, "enabled": False}]
                )
            },
        )

        self.assertEqual(result["groups"], 0)
        self.assertEqual(self.calls, [])
        conn = self.connect()
        try:
            self.assertEqual(
                sync_state.get(conn, "recent:{}:performer".format(ENDPOINT)), 0
            )
        finally:
            conn.close()

    def test_sync_skips_a_box_the_saved_list_does_not_mention(self):
        # Once a list is saved it is authoritative: a box added to Stash later
        # stays off until the reader enables it on the settings page.
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            boxes=[
                {"endpoint": ENDPOINT, "api_key": "k"},
                {"endpoint": OTHER, "api_key": "k"},
            ],
            config={
                "sources": json.dumps(
                    [{"endpoint": OTHER, "enabled": True}]
                )
            },
        )

        self.assertEqual(result["groups"], 0)
        self.assertEqual(self.calls, [])

    def test_a_source_refresh_walks_only_that_source(self):
        subs = [
            {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"},
            {"entity_type": "performer", "endpoint": OTHER, "stash_id": "p2"},
        ]
        boxes = [
            {"endpoint": ENDPOINT, "api_key": "k"},
            {"endpoint": OTHER, "api_key": "k"},
        ]
        result = self.run_task(
            tasks.sync,
            subscriptions=subs,
            pages=[page("s1")],
            ctx=FakeContext(
                FakeStash(boxes=boxes),
                {"scope": ""},
                {"endpoint": ENDPOINT},
            ),
            boxes=boxes,
        )

        self.assertEqual(result["groups"], 1)
        conn = self.connect()
        try:
            from backend.store import sync_summary

            summary = sync_summary.read(conn)
            last = sync_state.get(conn, "last")
            walked = {
                row[0]
                for row in conn.execute("SELECT DISTINCT endpoint FROM scenes")
            }
        finally:
            conn.close()
        self.assertEqual(walked, {ENDPOINT})
        # The age and the counts describe the same pass, even a one-source one.
        self.assertGreater(last, 0)
        self.assertEqual(summary["groups"], 1)
        self.assertEqual(summary["attempted"], 1)
        self.assertGreater(summary["pages"], 0)
        self.assertGreater(summary["rows"], 0)

    def test_a_source_refresh_keeps_the_other_sources_clocks(self):
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            sync_state.mark(
                conn, "recent:{}:performer".format(OTHER), now=1
            )
        finally:
            conn.close()
        subs = [
            {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"},
            {"entity_type": "performer", "endpoint": OTHER, "stash_id": "p2"},
        ]
        boxes = [
            {"endpoint": ENDPOINT, "api_key": "k"},
            {"endpoint": OTHER, "api_key": "k"},
        ]
        self.run_task(
            tasks.sync,
            subscriptions=subs,
            pages=[page("s1")],
            ctx=FakeContext(
                FakeStash(boxes=boxes),
                {"scope": ""},
                {"endpoint": ENDPOINT},
            ),
            boxes=boxes,
        )

        conn = self.connect()
        try:
            self.assertEqual(
                sync_state.get(conn, "recent:{}:performer".format(OTHER)), 1
            )
        finally:
            conn.close()

    def test_a_transient_failure_keeps_the_sources_clock(self):
        # The source is still enabled and still subscribed; a bad key or an
        # outage is a retry, not a reason to forget it for a day.
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            sync_state.mark(conn, "recent:{}:performer".format(OTHER), now=1)
        finally:
            conn.close()
        boxes = [
            {"endpoint": ENDPOINT, "api_key": "k"},
            {"endpoint": OTHER, "api_key": "k"},
        ]

        def probe(box, timeout=None):
            if box["endpoint"] == OTHER:
                return probe_failed(box, timeout=timeout)
            return probe_ok(box, timeout=timeout)

        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": OTHER, "stash_id": "p2"}
            ],
            pages=[page("s1")],
            probe=probe,
            config={},
            boxes=boxes,
        )

        self.assertEqual(result["groups"], 0)
        conn = self.connect()
        try:
            self.assertEqual(
                sync_state.get(conn, "recent:{}:performer".format(OTHER)), 1
            )
            # Still due: the pass clock did not settle it.
            self.assertEqual(sync_state.get(conn, "last"), 0)
        finally:
            conn.close()

    def test_a_source_refresh_with_no_reachable_group_keeps_every_clock(self):
        conn = self.connect()
        try:
            schema.ensure_schema(conn)
            sync_state.mark(
                conn, "recent:{}:performer".format(ENDPOINT), now=1
            )
            sync_state.mark(conn, "recent:{}:performer".format(OTHER), now=1)
        finally:
            conn.close()
        # The requested source is not configured any more: nothing to walk,
        # but the other sources' clocks and the pass clock are not this
        # call's to clear.
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": OTHER, "stash_id": "p2"}
            ],
            pages=[],
            ctx=FakeContext(
                FakeStash(boxes=[{"endpoint": ENDPOINT, "api_key": "k"}]),
                {"scope": ""},
                {"endpoint": OTHER},
            ),
            boxes=[{"endpoint": ENDPOINT, "api_key": "k"}],
        )

        self.assertEqual(result["groups"], 0)
        conn = self.connect()
        try:
            self.assertEqual(
                sync_state.get(conn, "recent:{}:performer".format(ENDPOINT)), 1
            )
            self.assertEqual(
                sync_state.get(conn, "recent:{}:performer".format(OTHER)), 1
            )
            self.assertEqual(sync_state.get(conn, "last"), 0)
        finally:
            conn.close()

    def test_a_failed_group_is_counted_in_the_result(self):
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[],
            fail=True,
        )

        self.assertEqual(result["groups"], 0)
        self.assertEqual(result["failed"], 1)

    def test_sync_keeps_every_box_when_no_list_was_saved(self):
        # With no saved list every configured box is on, so nothing is
        # filtered out before the settings page is ever opened.
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[page("s1")],
            config={},
        )

        self.assertEqual(result["groups"], 1)
        self.assertEqual(self.scene_ids(), ["s1"])

    def test_sync_skips_a_source_that_is_not_a_stash_box(self):
        # The identity probe's verdict replaces the old brand list.
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[page("s1")],
            probe=probe_unsupported,
        )

        self.assertEqual(result["groups"], 0)
        self.assertEqual(self.calls, [])

    def test_a_failed_probe_closes_the_gate(self):
        # A bad key or an outage is not "not a stash-box", but it is not a
        # permission either: no scene request is sent until a probe succeeds.
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[page("s1")],
            probe=probe_failed,
        )

        self.assertEqual(result["groups"], 0)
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
        # One walk; the short page ends it.
        self.assertEqual(result["pages"], 1)
        self.assertEqual(self.scene_ids(), ["s1", "s2"])
        conn = self.connect()
        try:
            self.assertGreater(
                sync_state.get(conn, "recent:{}:performer".format(ENDPOINT)), 0
            )
        finally:
            conn.close()

    def test_a_window_page_the_store_could_not_take_is_not_recorded(self):
        # With nothing stored, recording the baseline would switch the group
        # to deltas and never walk this window again.
        subscriptions = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]
        with mock.patch.object(
            tasks.catalog.write,
            "upsert",
            return_value={"upserted": 0, "errors": ["scene s1: bad"]},
        ):
            result = self.run_task(
                tasks.sync,
                subscriptions=subscriptions,
                pages=[page("s1")],
            )
        self.assertEqual(result["groups"], 0)
        self.assertEqual(result["failed"], 1)
        conn = self.connect()
        try:
            self.assertEqual(
                sync_state.value(
                    conn, "recent:{}:performer".format(ENDPOINT)
                ),
                "",
            )
        finally:
            conn.close()

    def test_a_scan_page_the_store_could_not_take_stops_that_target(self):
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        with mock.patch.object(
            tasks.catalog.write,
            "upsert",
            return_value={"upserted": 0, "errors": ["scene s1: bad"]},
        ):
            result = self.run_task(tasks.scan, pages=[page("s1")])
        self.assertEqual(result["failed"], 1)
        # The target kept its cursor where it was instead of recording the
        # page it could not store.
        conn = self.connect()
        try:
            self.assertEqual(
                conn.execute(
                    "SELECT pages FROM stream_state WHERE endpoint=?",
                    (ENDPOINT,),
                ).fetchone()[0],
                0,
            )
        finally:
            conn.close()

    def test_the_sync_write_carries_the_plugin_dir(self):
        ctx = FakeContext(self.stash, {"scope": self.scope})
        ctx.plugin_dir = self.dir
        with mock.patch.object(
            tasks.catalog.write,
            "upsert",
            wraps=tasks.catalog.write.upsert,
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
            tasks.catalog.write,
            "upsert",
            wraps=tasks.catalog.write.upsert,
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

    def test_sync_walks_one_recent_window(self):
        today = datetime.date.today()
        cutoff = (today - datetime.timedelta(days=30)).isoformat()
        future = (today + datetime.timedelta(days=30)).isoformat()
        full = page(*["s{}".format(i) for i in range(100)])
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[full, page("u1", date=future)],
        )
        # One date filter per group, and it keeps the future-dated pre-order:
        # `date > cutoff` covers the released days and the upcoming ones.
        self.assertEqual(len(self.calls), 2)
        for call in self.calls:
            self.assertEqual(call["date"]["modifier"], "GREATER_THAN")
            self.assertEqual(call["date"]["value"], cutoff)
        self.assertIn("u1", self.scene_ids())
        self.assertEqual(result["pages"], 2)

    def test_sync_reports_one_bar_for_the_whole_pass(self):
        # Two groups used to restart the bar at 0 each time it reached them.
        # The pass now reports a fraction of the collected group list.
        full = page(*["s{}".format(i) for i in range(100)])
        seen = []
        with mock.patch.object(
            tasks.progress, "progress", side_effect=seen.append
        ):
            self.run_task(
                tasks.sync,
                subscriptions=[
                    {
                        "entity_type": "performer",
                        "endpoint": ENDPOINT,
                        "stash_id": "p1",
                    },
                    {
                        "entity_type": "studio",
                        "endpoint": ENDPOINT,
                        "stash_id": "s1",
                    },
                ],
                pages=[full],
            )
        self.assertGreater(len(seen), 2)
        self.assertEqual(seen, sorted(seen))
        self.assertTrue(all(0 <= value <= 1 for value in seen))
        self.assertEqual(seen[-1], 1.0)

    def test_a_failed_walk_leaves_the_clock_and_writes_nothing(self):
        result = self.run_task(
            tasks.sync,
            subscriptions=[
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
            ],
            pages=[page("s1")],
            fail=True,
        )
        self.assertEqual(self.scene_ids(), [])
        # The group stays due: the next pass retries the same walk.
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

    def test_a_failed_group_backs_off_before_retrying(self):
        subscriptions = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]
        self.run_task(
            tasks.sync,
            subscriptions=subscriptions,
            pages=[page("s1")],
            fail=True,
        )
        self.calls = []
        failure_key = "failed:{}:performer".format(ENDPOINT)

        # The page opens again inside the backoff: the group stays put instead
        # of asking the source that just failed.
        result = self.run_task(
            tasks.sync, subscriptions=subscriptions, pages=[page("s1")]
        )
        self.assertEqual(self.calls, [])
        self.assertEqual(result["groups"], 0)

        # Past the backoff the same due clock retries it.
        conn = self.connect()
        try:
            sync_state.mark_failed(
                conn,
                failure_key,
                now=db.now_ms() - sync_state.FAILURE_BACKOFF_MS - 1,
            )
        finally:
            conn.close()
        self.run_task(
            tasks.sync, subscriptions=subscriptions, pages=[page("s9")]
        )
        self.assertGreater(len(self.calls), 0)
        self.assertIn("s9", self.scene_ids())

    def test_a_forced_sync_retries_a_backing_off_group(self):
        subscriptions = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]
        self.run_task(
            tasks.sync,
            subscriptions=subscriptions,
            pages=[page("s1")],
            fail=True,
        )
        self.calls = []

        self.run_task(
            tasks.sync,
            subscriptions=subscriptions,
            pages=[page("s9")],
            ctx=FakeContext(
                self.stash, {"scope": self.scope}, {"force": "true"}
            ),
        )

        self.assertGreater(len(self.calls), 0)
        self.assertIn("s9", self.scene_ids())

    def test_a_successful_group_clears_its_failure(self):
        subscriptions = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]
        failure_key = "failed:{}:performer".format(ENDPOINT)
        self.run_task(
            tasks.sync,
            subscriptions=subscriptions,
            pages=[page("s1")],
            fail=True,
        )
        conn = self.connect()
        try:
            sync_state.mark_failed(
                conn,
                failure_key,
                now=db.now_ms() - sync_state.FAILURE_BACKOFF_MS - 1,
            )
        finally:
            conn.close()

        self.run_task(
            tasks.sync, subscriptions=subscriptions, pages=[page("s9")]
        )

        conn = self.connect()
        try:
            self.assertEqual(sync_state.get(conn, failure_key), 0)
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

    def test_a_failed_group_still_counts_its_written_pages(self):
        from backend.store import sync_summary

        full = page(*["s{:03d}".format(index) for index in range(100)])
        short = page("tail")
        subscriptions = [
            {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"},
            {"entity_type": "studio", "endpoint": ENDPOINT, "stash_id": "st1"},
        ]
        # The performer group writes page one, then fails on page two; the
        # studio group succeeds. The pass counts both, and marks the failure.
        self.run_task(
            tasks.sync,
            subscriptions=subscriptions,
            pages=[full, short],
            fail_at=2,
        )
        conn = self.connect()
        try:
            summary = sync_summary.read(conn)
        finally:
            conn.close()
        self.assertEqual(summary["attempted"], 2)
        self.assertEqual(summary["groups"], 1)
        self.assertEqual(summary["failed"], 1)
        self.assertEqual(summary["partial"], 1)
        self.assertEqual(summary["pages"], 4)
        self.assertEqual(summary["rows"], 201)

    def test_an_all_failed_pass_keeps_the_previous_summary(self):
        from backend.store import sync_summary

        subscriptions = [
            {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
        ]
        self.run_task(
            tasks.sync, subscriptions=subscriptions, pages=[page("s1")]
        )
        conn = self.connect()
        try:
            before = sync_summary.read(conn)
            last = sync_state.get(conn, "last")
        finally:
            conn.close()

        self.run_task(
            tasks.sync,
            subscriptions=subscriptions,
            pages=[],
            fail=True,
            ctx=FakeContext(
                self.stash, {"scope": self.scope}, {"force": True}
            ),
        )
        conn = self.connect()
        try:
            self.assertEqual(sync_summary.read(conn), before)
            self.assertEqual(sync_state.get(conn, "last"), last)
        finally:
            conn.close()

    def test_sync_treats_a_zero_range_as_the_default(self):
        # There is no unlimited range: a zero (or junk) stored value takes the
        # default 30 days. The cutoff is the query's date floor (a wider
        # setting asks for a wider floor).
        subscription = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]
        today = datetime.date.today()
        self.run_task(
            tasks.sync,
            subscriptions=subscription,
            pages=[page("s1")],
            config={"recentDays": "0"},
            ctx=FakeContext(
                FakeStash(config={"recentDays": "0"}),
                {"scope": self.scope},
                {"force": "true"},
            ),
        )
        self.assertEqual(
            self.calls[0]["date"]["value"],
            (today - datetime.timedelta(days=30)).isoformat(),
        )

        self.calls = []
        self.run_task(
            tasks.sync,
            subscriptions=subscription,
            pages=[page("s1")],
            config={"recentDays": "60"},
            ctx=FakeContext(
                FakeStash(config={"recentDays": "60"}),
                {"scope": self.scope},
                {"force": "true"},
            ),
        )
        self.assertEqual(
            self.calls[0]["date"]["value"],
            (today - datetime.timedelta(days=60)).isoformat(),
        )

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

    def test_scan_skips_a_source_the_reader_switched_off(self):
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        result = self.run_task(
            tasks.scan,
            config={
                "sources": json.dumps(
                    [{"endpoint": ENDPOINT, "enabled": False}]
                )
            },
        )
        self.assertEqual(result["targets"], 0)
        self.assertEqual(result["pages"], 0)
        self.assertEqual(self.calls, [])

    def test_scan_skips_a_source_that_is_not_a_stash_box(self):
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        result = self.run_task(tasks.scan, probe=probe_unsupported)
        self.assertEqual(result["targets"], 0)
        self.assertEqual(self.calls, [])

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

    def test_sync_stops_at_a_short_page(self):
        subscriptions = [
            {
                "entity_type": "performer",
                "endpoint": ENDPOINT,
                "stash_id": "p1",
            }
        ]

        def full_page(prefix):
            ids = ["{}{}".format(prefix, index) for index in range(100)]
            return page(*ids)

        self.run_task(
            tasks.sync,
            subscriptions=subscriptions,
            pages=[full_page("a"), page("b1")],
        )
        self.assertEqual(len(self.calls), 2)

    def test_scan_targets_every_id_of_an_entity(self):
        self.scope = "entity:{}|tag|t2,t1".format(ENDPOINT)
        result = self.run_task(
            tasks.scan, pages=[page("s1"), {"count": 0, "scenes": []}]
        )
        self.assertEqual(result["targets"], 1)
        self.assertEqual(
            self.calls[0].get("tags"),
            {"value": ["t1", "t2"], "modifier": "INCLUDES"},
        )
        conn = self.connect()
        try:
            state = streams.get(conn, ENDPOINT, "entity:tag:t1,t2")
        finally:
            conn.close()
        self.assertIsNotNone(state)
        self.assertEqual(state["pages"], 1)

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
        # A full scan reads page one, so it also establishes the head marker.
        self.assertEqual(state["head_id"], "s1")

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

    def test_scan_records_the_baseline_and_watermark(self):
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        pages = [
            page("s1", updated="2026-01-01T00:00:00+00:00"),
            {"count": 0, "scenes": []},
        ]
        self.run_task(tasks.scan, pages=pages)
        conn = self.connect()
        try:
            state = streams.get(conn, ENDPOINT, "entity:performer:p1")
        finally:
            conn.close()
        # The first request is the change list: the newest source time
        # before the walk started, used as both the baseline and the clock.
        self.assertEqual(self.calls[0].get("sort"), "UPDATED_AT")
        self.assertEqual(state["baseline_at"], "2026-01-01T00:00:00+00:00")
        self.assertEqual(state["watermark"], "2026-01-01T00:00:00+00:00")

    def test_a_quiet_pass_counts_its_one_request(self):
        # Nothing changed since the last pass: the delta check still asked the
        # source once, and the summary says so instead of "0 requests".
        from backend.store import sync_summary

        subs = [
            {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
        ]
        self.run_task(tasks.sync, subscriptions=subs, pages=[page("s1")])
        self.calls = []

        result = self.run_task(
            tasks.sync,
            subscriptions=subs,
            pages=[page("s1")],
            ctx=FakeContext(FakeStash(), {"scope": ""}, {"force": True}),
        )

        self.assertEqual(len(self.calls), 1)
        self.assertEqual(result["groups"], 1)
        self.assertEqual(result["pages"], 1)
        self.assertEqual(result["upserted"], 0)
        conn = self.connect()
        try:
            summary = sync_summary.read(conn)
        finally:
            conn.close()
        self.assertEqual(summary["pages"], 1)
        self.assertEqual(summary["rows"], 0)

    def test_sync_then_follows_changes_by_update_time(self):
        subscriptions = [
            {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"}
        ]
        first = page("u1", updated="2026-01-01T00:00:00+00:00")
        self.run_task(tasks.sync, subscriptions=subscriptions, pages=[first])
        self.assertEqual([call.get("sort") for call in self.calls], ["DATE"])

        self.calls = []
        newer = page("u2", updated="2026-01-02T00:00:00+00:00")
        self.run_task(
            tasks.sync,
            subscriptions=subscriptions,
            pages=[newer],
            ctx=FakeContext(
                self.stash, {"scope": self.scope}, {"force": "true"}
            ),
        )

        self.assertEqual(
            [call.get("sort") for call in self.calls], ["UPDATED_AT"]
        )
        self.assertEqual([call.get("page") for call in self.calls], [1])
        self.assertIn("u2", self.scene_ids())
        conn = self.connect()
        try:
            hold = json.loads(
                sync_state.value(
                    conn, "recent:{}:performer".format(ENDPOINT)
                )
            )
        finally:
            conn.close()
        self.assertTrue(hold["baseline"])
        self.assertEqual(hold["wm"], "2026-01-02T00:00:00+00:00")

    def test_scan_prunes_a_link_the_source_no_longer_returns(self):
        # A full pass is the only read that sees the whole list; a link the
        # source does not return is a deleted scene or a removed association.
        # A short page followed by an empty one is a proven end.
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        self.link_scene("gone")

        self.run_task(
            tasks.scan, pages=[page("s1"), {"count": 0, "scenes": []}]
        )

        # The scene row is shared: only the link that made it appear on this
        # performer's page is removed.
        self.assertEqual(self.links(), set())
        conn = self.connect()
        try:
            rows = conn.execute(
                "SELECT COUNT(*) FROM scenes WHERE box_scene_id='gone'"
            ).fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(rows, 1)

    def test_scan_clears_a_stale_studio_attribution(self):
        self.scope = "entity:{}|studio|st1".format(ENDPOINT)
        studio = {"id": "st1", "name": "Studio"}
        self.link_scene("gone", performer="", studio=studio)

        self.run_task(
            tasks.scan,
            pages=[page("s1", studio=studio), {"count": 0, "scenes": []}],
        )

        conn = self.connect()
        try:
            rows = {
                row[0]: (row[1], row[2])
                for row in conn.execute(
                    "SELECT box_scene_id, studio_id, studio_name FROM scenes"
                )
            }
            count = catalog.count_entity(conn, ENDPOINT, "studio", ["st1"])
        finally:
            conn.close()
        self.assertEqual(rows["s1"], ("st1", "Studio"))
        self.assertEqual(rows["gone"], ("", ""))
        self.assertEqual(count, 1)

    def test_scan_keeps_a_link_added_during_the_walk(self):
        # A link another process writes while the pages are being read is
        # newer than the walk's baseline; this pass leaves it alone.
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        self.link_scene("gone")
        added = False

        def add_link(_box, query):
            nonlocal added
            if query.get("sort") == "UPDATED_AT" or added:
                return
            added = True
            self.link_scene("new")

        self.run_task(
            tasks.scan,
            pages=[page("s1"), {"count": 0, "scenes": []}],
            on_page=add_link,
        )

        self.assertEqual(self.links(), {"new"})

    def test_a_scan_follows_a_count_that_lies_low(self):
        # The probe says 150; the source serves 250. Reading to the empty page
        # keeps the links of the scenes past the reported count.
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        self.link_scene("s201")
        self.link_scene("gone")
        first = ["s{:03d}".format(index) for index in range(1, 101)]
        second = ["s{:03d}".format(index) for index in range(101, 201)]
        third = ["s{:03d}".format(index) for index in range(201, 251)]
        result = self.run_task(
            tasks.scan,
            pages=[
                page(*first, count=150, performers=("p1",)),
                page(*second, performers=("p1",)),
                page(*third, performers=("p1",)),
                {"count": 0, "scenes": []},
            ],
        )

        self.assertEqual(result["pages"], 3)
        links = self.links()
        self.assertIn("s201", links)
        self.assertIn("s250", links)
        self.assertNotIn("gone", links)
        # The stored total is what was observed, not the count that lied.
        conn = self.connect()
        try:
            state = streams.get(conn, ENDPOINT, "entity:performer:p1")
        finally:
            conn.close()
        self.assertEqual(state["total"], 250)

    def test_a_scan_reads_on_through_a_short_page(self):
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        pages = [
            page(
                *["a{:02d}".format(index) for index in range(1, 51)],
                count=70,
            ),
            page(*["b{:02d}".format(index) for index in range(1, 21)]),
            {"count": 0, "scenes": []},
        ]
        self.run_task(tasks.scan, pages=pages)

        scene_ids = self.scene_ids()
        self.assertIn("a01", scene_ids)
        self.assertIn("b01", scene_ids)

    def test_a_scan_that_cannot_reach_the_end_keeps_the_links(self):
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        self.link_scene("gone")
        first = page(
            *["s{:03d}".format(index) for index in range(1, 101)], count=100
        )
        with mock.patch.object(tasks, "SCAN_MAX_PAGES", 1):
            result = self.run_task(tasks.scan, pages=[first])

        # The walk neither proved its end nor refreshed the stream.
        self.assertEqual(result["failed"], 1)
        self.assertIn("gone", self.links())
        conn = self.connect()
        try:
            self.assertEqual(
                streams.get(conn, ENDPOINT, "entity:performer:p1")[
                    "fetched_at"
                ],
                0,
            )
        finally:
            conn.close()

    def test_a_scan_that_ends_short_of_the_count_keeps_the_links(self):
        # The source reports more rows than it serves; an empty page is not
        # proof that everything past it is stale.
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        self.link_scene("gone")
        pages = [
            page(
                *["s{:03d}".format(index) for index in range(1, 51)],
                count=100,
            ),
            {"count": 0, "scenes": []},
        ]
        result = self.run_task(tasks.scan, pages=pages)

        self.assertEqual(result["failed"], 0)
        self.assertIn("gone", self.links())

    def test_a_scan_that_reads_no_rows_keeps_the_links(self):
        self.scope = "entity:{}|performer|p1".format(ENDPOINT)
        self.link_scene("gone")
        self.run_task(tasks.scan, pages=[{"count": 0, "scenes": []}])

        self.assertIn("gone", self.links())

    def test_scan_writes_the_entity_rows(self):
        # No feed mark: a scan is just rows; the subscription scope is
        # a read-time filter.
        self.scope = "entity:{}|performer|p9".format(ENDPOINT)
        self.run_task(tasks.scan, pages=[page("s9")])
        self.assertEqual(self.scene_ids(), ["s9"])

    def request_ctx(self, **args):
        ctx = FakeContext(
            self.stash,
            args={
                "request_id": "r1",
                "endpoint": ENDPOINT,
                "query": "query{x}",
                "variables": '{"a":1}',
                "caller": "load",
                "op": "test",
                **args,
            },
        )
        ctx.plugin_dir = self.dir
        return ctx

    def test_a_request_task_writes_its_answer(self):
        conn = self.connect()
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        ctx = self.request_ctx()

        with mock.patch.object(
            tasks.box_service, "query", return_value={"x": 1}
        ) as query, mock.patch("backend.store.requests.configure"):
            result = tasks.request(conn, ctx)

        self.assertEqual(result, {"status": "ok"})
        answer = task_results.get(conn, "r1")
        self.assertEqual(answer["data"], {"x": 1})
        self.assertIsNone(answer["error"])
        self.assertEqual(query.call_args[0][1], "query{x}")

    def test_a_request_task_writes_the_source_error(self):
        conn = self.connect()
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        ctx = self.request_ctx()

        with mock.patch.object(
            tasks.box_service,
            "query",
            side_effect=box_service.BoxError("network", "down"),
        ), mock.patch("backend.store.requests.configure"):
            result = tasks.request(conn, ctx)

        self.assertEqual(result, {"status": "error"})
        answer = task_results.get(conn, "r1")
        self.assertEqual(
            answer["error"], {"kind": "network", "message": "down"}
        )

    def test_a_request_task_without_an_id_is_a_no_op(self):
        conn = self.connect()
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        ctx = self.request_ctx(request_id="")

        result = tasks.request(conn, ctx)

        self.assertEqual(result, {"status": "noop"})
        self.assertIsNone(task_results.get(conn, "r1"))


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


class BareTaskTest(unittest.TestCase):
    """A click on Stash's Tasks page sends only the manifest defaults."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.conn = db.connect(db.db_path(self._tmp.name))
        schema.ensure_schema(self.conn)
        self.ctx = FakeContext(FakeStash())

    def tearDown(self):
        self.conn.close()

    def test_a_bare_scan_returns_before_reading_subscriptions(self):
        with mock.patch.object(
            tasks.subscriptions_service, "subscribed"
        ) as subscribed:
            result = tasks.scan(self.conn, self.ctx)

        self.assertEqual(result, {"pages": 0, "targets": 0, "failed": 0})
        subscribed.assert_not_called()

    def test_a_bare_trailer_returns_before_the_cache(self):
        with mock.patch(
            "backend.store.cache.trailers.download"
        ) as download:
            result = tasks.trailer(self.conn, self.ctx)

        self.assertEqual(result["status"], "noop")
        download.assert_not_called()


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
