"""Tests for the on-demand stream reads (`catalog.stream`).

The source is replaced by a fake, because what these assert is the paging
policy: which pages are fetched, what `stream_state` remembers, and how the
"released only" toggle continues past a page of pre-orders.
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

from backend.core.errors import PluginError  # noqa: E402
from backend.ops import streams as stream_ops  # noqa: E402
from backend.store import (
    catalog,  # noqa: E402
    db,  # noqa: E402
    schema,  # noqa: E402
    source_caps,  # noqa: E402
)

from .store_call import call as store_call  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"
BOXES = [{"endpoint": ENDPOINT, "api_key": "k"}]


def make_scene(index, date=None):
    # Newest first, like the source's own DATE sort: the catalog read orders by
    # release date, so a fixture whose dates do not fall with the index would
    # make "page 1" and "the newest rows" two different sets. `updated` falls
    # the same way, so an UPDATED_AT walk sees the same order.
    return {
        "id": "s{:04d}".format(index),
        "code": "C{}".format(index),
        "title": "Scene",
        "updated": (
            datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
            + datetime.timedelta(seconds=10000 - index)
        ).isoformat(),
        "release_date": (
            date
            if date is not None
            else (
                datetime.date(2025, 12, 31)
                - datetime.timedelta(days=index)
            ).isoformat()
        ),
        "duration": 100,
        "urls": [],
        "images": [],
        "tags": [],
        "performers": [],
    }


class ConfigStash:
    """The one settings read a stream's clock needs."""

    def __init__(self, config):
        self._config = config

    def config(self):
        return self._config


class FakeSource:
    """Pages of a fixed list, newest first, with a date per page."""

    def __init__(self, total=250, dates=None, performers=None, reported=None):
        self.total = total
        # A source whose count field is larger than the rows it serves.
        self.reported = reported
        self.dates = dates or {}
        # `performers(index)` -> box performer ids for that scene.
        self.performers = performers or (lambda index: [])
        self.calls = []
        self.count_calls = 0
        # Scenes released since the last pass, newest first.
        self.head = []

    def page(self, box, query, timeout=None):
        page = int(query.get("page") or 1)
        self.calls.append((query.get("sort"), page, dict(query)))
        # Releases that appeared after the last pass sit in front of the
        # numbered ones, the way a source ordered by date would return them.
        scenes = list(self.head)
        for index in range(self.total):
            scene = make_scene(index, self.dates.get(index))
            scene["performers"] = [
                {"performer": {"id": pid, "name": pid}}
                for pid in self.performers(index)
            ]
            scenes.append(scene)
        start = (page - 1) * 100
        return {"count": self.count_now(), "scenes": scenes[start:start + 100]}

    def count_now(self):
        if self.reported is not None:
            return self.reported
        return self.total + len(self.head)

    def count(self, box, query, timeout=None):
        self.count_calls += 1
        released = (query.get("date") or {}).get("modifier") == "LESS_THAN"
        if released:
            return self.count_now() - 10
        return self.count_now()


class TagSource:
    """A short union list: two scenes on t1, three on t2."""

    def __init__(self):
        self.calls = []

    def page(self, box, query, timeout=None):
        self.calls.append(dict(query))
        scenes = []
        for index in range(5):
            scene = make_scene(index)
            scene["tags"] = [
                {"id": "t1" if index < 2 else "t2", "name": "Tag"}
            ]
            scenes.append(scene)
        return {"count": 5, "scenes": scenes}

    def count(self, box, query, timeout=None):
        ids = (query.get("tags") or {}).get("value") or []
        return 5 if len(ids) > 1 else 2


class CountingStash:
    """Counts the reads the ownership and entity mirrors make."""

    def __init__(self):
        self.calls = 0

    def database_path(self):
        self.calls += 1
        return ""

    def config(self):
        return {}


class StreamTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        conn = db.connect(db.db_path(self.dir))
        schema.ensure_schema(conn)
        source_caps.put(conn, ENDPOINT, "ok", "v1", "OFFICIAL")
        conn.close()

    def run_op(self, payload, source, stash=None):
        conn = db.connect(db.db_path(self.dir))
        try:
            with mock.patch.object(
                stream_ops.box_service, "scene_page", source.page
            ), mock.patch.object(
                stream_ops.box_service, "scene_count", source.count
            ), mock.patch.object(
                # The pause is the production rate limit, not this test's
                # subject; waiting it out only makes the suite slow.
                stream_ops.time,
                "sleep",
            ):
                return stream_ops.stream(
                    conn, dict(payload, boxes=BOXES), stash=stash
                )
        finally:
            conn.close()

    def seed(self, scenes):
        return store_call(
            self.dir,
            catalog.upsert,
            {"endpoint": ENDPOINT, "scenes": scenes},
            self.dir,
        )

    def age(self, key, hours):
        """Move one stream's clock back, so the next read sees it stale."""
        from backend.store import streams

        conn = db.connect(db.db_path(self.dir))
        try:
            state = streams.get(conn, ENDPOINT, key)
            streams.save(
                conn,
                ENDPOINT,
                key,
                fetched_at=state["fetched_at"] - int(hours * 3600 * 1000),
            )
        finally:
            conn.close()

    def block_source(self):
        conn = db.connect(db.db_path(self.dir))
        try:
            source_caps.put(
                conn,
                ENDPOINT,
                "error",
                detail="network: down",
                retry_at=db.now_ms() + 60 * 60 * 1000,
            )
        finally:
            conn.close()

    def state(self, name):
        from backend.store import streams

        conn = db.connect(db.db_path(self.dir))
        try:
            return streams.get(conn, ENDPOINT, name)
        finally:
            conn.close()

    def test_an_entity_stream_unions_all_its_ids(self):
        source = TagSource()
        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": "entity:tag:t2,t1", "limit": 40},
            source,
        )
        self.assertEqual(result["stream"], "entity:tag:t1,t2")
        self.assertEqual(result["window"]["matched"], 5)
        self.assertEqual(
            source.calls[0].get("tags"),
            {"value": ["t1", "t2"], "modifier": "INCLUDES"},
        )
        state = self.state("entity:tag:t1,t2")
        self.assertEqual(state["pages"], 1)
        # One id is its own stream and its own set of rows.
        single = self.run_op(
            {"endpoint": ENDPOINT, "stream": "entity:tag:t1", "limit": 40},
            source,
        )
        self.assertEqual(single["stream"], "entity:tag:t1")
        self.assertEqual(single["window"]["matched"], 2)

    def test_a_lock_creates_the_row_a_scan_has_not_saved(self):
        # A never-read stream has no state row; Scan locks page 1 before its
        # first save, and the lock has to exist for the read that follows.
        from backend.store import streams

        conn = db.connect(db.db_path(self.dir))
        try:
            self.assertIsNone(
                streams.get(conn, ENDPOINT, "entity:performer:p1")
            )
            streams.lock(conn, ENDPOINT, "entity:performer:p1")
            state = streams.get(conn, ENDPOINT, "entity:performer:p1")
        finally:
            conn.close()

        self.assertIsNotNone(state)
        self.assertTrue(streams.locked(state))
        self.assertEqual(state["pages"], 0)
        self.assertEqual(state["total"], 0)

    def test_the_first_page_fetches_page_one(self):
        source = FakeSource()
        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source
        )
        self.assertEqual(len(result["scenes"]), 40)
        self.assertEqual([call[1] for call in source.calls], [1])

    def test_the_read_carries_the_pager_window(self):
        source = FakeSource()
        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source
        )
        window = result["window"]
        # One stored page: the pager can jump within its 100 rows and reach
        # the two pages this stream will ever store.
        self.assertEqual(window["matched"], 100)
        self.assertEqual(window["reach"], 200)
        self.assertFalse(window["whole"])
        self.assertFalse(window["ended"])

    def test_a_blocked_source_answers_the_stored_rows(self):
        source = FakeSource(total=10)
        first = self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source
        )
        self.assertTrue(source.calls)
        self.block_source()
        source.calls = []

        second = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 40,
                "reset": True,
            },
            source,
        )
        self.assertEqual(source.calls, [])
        self.assertEqual(
            [scene["id"] for scene in second["scenes"]],
            [scene["id"] for scene in first["scenes"]],
        )

    def test_a_blocked_source_refuses_the_head_refresh(self):
        self.block_source()
        conn = db.connect(db.db_path(self.dir))
        try:
            with self.assertRaises(PluginError) as caught:
                stream_ops.latest(
                    conn,
                    {
                        "endpoint": ENDPOINT,
                        "stream": "entity:performer:p1",
                        "boxes": BOXES,
                    },
                )
        finally:
            conn.close()
        self.assertEqual(caught.exception.code, "source.unavailable")

    def test_a_view_list_follows_the_shared_refresh_interval(self):
        # The newest list's clock is `recentRefreshHours`, the same one the
        # subscription sync uses: two hours old is fresh at the 24-hour
        # default, and stale at one hour.
        source = FakeSource()
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source
        )
        self.assertTrue(source.calls)
        self.age("latest", 2)

        source.calls = []
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40},
            source,
            stash=ConfigStash({}),
        )
        self.assertEqual(source.calls, [])

        self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40},
            source,
            stash=ConfigStash({"recentRefreshHours": "1"}),
        )
        self.assertTrue(source.calls)

    def test_an_entity_list_follows_its_own_refresh_interval(self):
        # An entity's list has `entityRefreshHours`, not the feed's clock: the
        # same two-hour-old list is fresh at the 24-hour default and stale at
        # one hour.
        key = "entity:performer:p1"
        source = FakeSource(total=100, performers=lambda index: ["p1"])
        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "limit": 40}, source
        )
        self.assertTrue(source.calls)
        self.age(key, 2)

        source.calls = []
        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "limit": 40},
            source,
            stash=ConfigStash({}),
        )
        self.assertEqual(source.calls, [])

        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "limit": 40},
            source,
            stash=ConfigStash({"entityRefreshHours": "1"}),
        )
        self.assertTrue(source.calls)

    def test_a_page_write_carries_the_plugin_dir(self):
        # The row's shot status depends on the rule files under the plugin
        # directory; a write without it records every scene as `nosource`.
        source = FakeSource()
        conn = db.connect(db.db_path(self.dir))
        try:
            with mock.patch.object(
                stream_ops.box_service, "scene_page", source.page
            ), mock.patch.object(
                stream_ops.box_service, "scene_count", source.count
            ), mock.patch.object(
                stream_ops.catalog.write,
                "upsert",
                wraps=stream_ops.catalog.write.upsert,
            ) as upsert, mock.patch.object(stream_ops.time, "sleep"):
                stream_ops.stream(
                    conn,
                    {
                        "endpoint": ENDPOINT,
                        "stream": "latest",
                        "limit": 40,
                        "boxes": BOXES,
                    },
                    self.dir,
                )
        finally:
            conn.close()
        self.assertEqual(upsert.call_args_list[0][0][2], self.dir)

    def test_a_deeper_page_fetches_only_the_missing_page(self):
        source = FakeSource()
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        source.calls = []
        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "offset": 150, "limit": 40},
            source,
        )
        self.assertEqual([call[1] for call in source.calls], [2])
        self.assertEqual(len(result["scenes"]), 40)

    def test_a_second_read_inside_the_ttl_is_local(self):
        source = FakeSource()
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        source.calls = []
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        self.assertEqual(source.calls, [])

    def test_an_expired_stream_refreshes_page_one(self):
        source = FakeSource()
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        conn = db.connect(db.db_path(self.dir))
        conn.execute(
            "UPDATE stream_state SET fetched_at=0 WHERE endpoint=? AND stream='latest'",
            (ENDPOINT,),
        )
        conn.commit()
        conn.close()
        source.calls = []
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        self.assertEqual([call[1] for call in source.calls], [1])

    def test_released_only_continues_past_preorders(self):
        # Page 1 is entirely in the future; page 2 is real releases.
        dates = {index: "2999-01-01" for index in range(100)}
        dates.update({index: "2020-01-01" for index in range(100, 250)})
        source = FakeSource(dates=dates)
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 10,
                "criteria": {
                    "released": {
                        "value": ["released"],
                        "modifier": "INCLUDES",
                    }
                },
            },
            source,
        )
        self.assertEqual([call[1] for call in source.calls], [1, 2])
        self.assertEqual(len(result["scenes"]), 10)
        self.assertTrue(
            all(
                row["release_date"] == "2020-01-01"
                for row in result["scenes"]
            )
        )

    def test_the_default_row_cap_stops_before_released_rows(self):
        # Two pages of preorders, then real releases: the default 200-row
        # ceiling cannot reach them, so the release-only list is empty.
        dates = {index: "2999-01-01" for index in range(200)}
        dates.update({index: "2020-01-01" for index in range(200, 400)})
        source = FakeSource(dates=dates)
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 10,
                "criteria": {
                    "released": {
                        "value": ["released"],
                        "modifier": "INCLUDES",
                    }
                },
            },
            source,
        )
        self.assertEqual([call[1] for call in source.calls], [1, 2])
        self.assertEqual(len(result["scenes"]), 0)

    def test_a_raised_row_setting_walks_to_the_released_rows(self):
        dates = {index: "2999-01-01" for index in range(200)}
        dates.update({index: "2020-01-01" for index in range(200, 400)})
        source = FakeSource(dates=dates)
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 10,
                "criteria": {
                    "released": {
                        "value": ["released"],
                        "modifier": "INCLUDES",
                    }
                },
            },
            source,
            stash=ConfigStash({"latestRows": 300}),
        )
        self.assertEqual([call[1] for call in source.calls], [1, 2, 3])
        self.assertEqual(len(result["scenes"]), 10)
        self.assertTrue(
            all(
                row["release_date"] == "2020-01-01"
                for row in result["scenes"]
            )
        )

    def test_a_lowered_row_setting_shrinks_a_stored_list(self):
        # Three stored pages, then a one-page ceiling: the list must shrink,
        # and its clock goes with it so the head is re-read now.
        source = FakeSource(total=250)
        raised = ConfigStash({"latestRows": 300})
        payload = {"endpoint": ENDPOINT, "stream": "latest", "limit": 100}
        self.run_op(dict(payload), source, stash=raised)
        self.run_op(dict(payload, offset=200), source, stash=raised)
        from backend.store import streams

        conn = db.connect(db.db_path(self.dir))
        before = streams.get(conn, ENDPOINT, "latest")
        conn.close()
        self.assertEqual(int(before["pages"]), 3)

        result = self.run_op(
            dict(payload), source, stash=ConfigStash({"latestRows": 100})
        )
        self.assertEqual(result["window"]["reach"], 100)
        self.assertEqual(len(result["scenes"]), 100)
        self.assertTrue(result["refreshed"])
        conn = db.connect(db.db_path(self.dir))
        after = streams.get(conn, ENDPOINT, "latest")
        conn.close()
        self.assertEqual(int(after["pages"]), 1)

    def test_a_quick_read_leaves_a_raised_stored_list_alone(self):
        # A quick paint uses the registry's default ceiling for its numbers;
        # it must not read that as "the setting was lowered" and reset the
        # list it is only supposed to paint.
        source = FakeSource(total=950)
        raised = ConfigStash({"latestRows": 500})
        payload = {"endpoint": ENDPOINT, "stream": "latest", "limit": 100}
        self.run_op(dict(payload), source, stash=raised)
        self.run_op(dict(payload, offset=400), source, stash=raised)
        from backend.store import streams

        conn = db.connect(db.db_path(self.dir))
        before = streams.get(conn, ENDPOINT, "latest")
        conn.close()
        self.assertEqual(int(before["pages"]), 5)

        result = self.run_op(dict(payload, quick=True), source, stash=raised)

        self.assertEqual(len(result["scenes"]), 100)
        # The provisional window already reports the default ceiling, not the
        # five pages it paints.
        self.assertEqual(result["window"]["reach"], 200)
        conn = db.connect(db.db_path(self.dir))
        after = streams.get(conn, ENDPOINT, "latest")
        conn.close()
        self.assertEqual(int(after["pages"]), 5)
        self.assertEqual(int(after["fetched_at"]), int(before["fetched_at"]))

    def test_a_cache_only_read_after_lowering_serves_the_ceiling(self):
        # A cache-only read cannot re-walk the source, so it must shrink the
        # answer without resetting the stream: the next source read does that.
        source = FakeSource(total=950)
        raised = ConfigStash({"latestRows": 300})
        payload = {"endpoint": ENDPOINT, "stream": "latest", "limit": 100}
        self.run_op(dict(payload), source, stash=raised)
        self.run_op(dict(payload, offset=200), source, stash=raised)
        from backend.store import streams

        result = self.run_op(
            dict(
                payload,
                criteria={
                    "cache": {"value": ["cached"], "modifier": "INCLUDES"}
                },
            ),
            source,
            stash=ConfigStash({"latestRows": 100}),
        )

        self.assertEqual(len(result["scenes"]), 100)
        self.assertEqual(result["window"]["reach"], 100)
        conn = db.connect(db.db_path(self.dir))
        after = streams.get(conn, ENDPOINT, "latest")
        conn.close()
        self.assertEqual(int(after["pages"]), 3)

    def test_a_lowered_trend_setting_clamps_a_cached_ranking(self):
        source = FakeSource(total=300)
        raised = ConfigStash({"trendRows": 300})
        payload = {"endpoint": ENDPOINT, "stream": "trend", "limit": 100}
        self.run_op(dict(payload), source, stash=raised)
        self.run_op(dict(payload, offset=200), source, stash=raised)

        cached = dict(
            payload,
            criteria={"cache": {"value": ["cached"], "modifier": "INCLUDES"}},
        )
        lowered = ConfigStash({"trendRows": 100})
        result = self.run_op(dict(cached), source, stash=lowered)

        self.assertEqual(result["window"]["reach"], 100)
        self.assertEqual(len(result["scenes"]), 100)
        deep = self.run_op(dict(cached, offset=300), source, stash=lowered)
        self.assertEqual(deep["scenes"], [])

    def test_a_closed_gate_does_not_trim_a_stored_list(self):
        source = FakeSource(total=300)
        raised = ConfigStash({"latestRows": 300})
        payload = {"endpoint": ENDPOINT, "stream": "latest", "limit": 100}
        self.run_op(dict(payload), source, stash=raised)
        self.run_op(dict(payload, offset=200), source, stash=raised)
        from backend.store import streams

        self.block_source()
        result = self.run_op(
            dict(payload), source, stash=ConfigStash({"latestRows": 100})
        )

        self.assertEqual(len(result["scenes"]), 100)
        conn = db.connect(db.db_path(self.dir))
        after = streams.get(conn, ENDPOINT, "latest")
        conn.close()
        self.assertEqual(int(after["pages"]), 3)

    def test_a_failed_reset_puts_the_stored_list_back(self):
        class Down:
            def page(self, *_args, **_kwargs):
                raise RuntimeError("source down")

            def count(self, *_args, **_kwargs):
                return 0

        source = FakeSource(total=300)
        payload = {"endpoint": ENDPOINT, "stream": "latest", "limit": 100}
        self.run_op(dict(payload), source)
        from backend.store import streams

        conn = db.connect(db.db_path(self.dir))
        before = streams.get(conn, ENDPOINT, "latest")
        conn.close()

        with self.assertRaises(RuntimeError):
            self.run_op(dict(payload, reset=True), Down())

        conn = db.connect(db.db_path(self.dir))
        after = streams.get(conn, ENDPOINT, "latest")
        conn.close()
        self.assertEqual(int(after["pages"]), int(before["pages"]))
        self.assertEqual(int(after["fetched_at"]), int(before["fetched_at"]))

    def test_include_upcoming_returns_the_future_rows(self):
        dates = {index: "2999-01-01" for index in range(250)}
        source = FakeSource(dates=dates)
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 10,
                "criteria": {
                    "released": {
                        "value": ["released", "upcoming"],
                        "modifier": "INCLUDES",
                    }
                },
            },
            source,
        )
        self.assertEqual(len(result["scenes"]), 10)
        self.assertEqual([call[1] for call in source.calls], [1])

    def test_trending_drops_unreleased_rows(self):
        # A ranking can carry a pre-order. The default view hides it, by the
        # same rule the catalog read applies.
        source = FakeSource(total=20, dates={0: "2999-01-01"})
        shown = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "trend",
                "limit": 10,
                "criteria": {
                    "released": {
                        "value": ["released"],
                        "modifier": "INCLUDES",
                    }
                },
            },
            source,
        )
        self.assertNotIn("s0000", [row["id"] for row in shown["scenes"]])
        self.assertEqual(len(shown["scenes"]), 10)

        kept = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "trend",
                "limit": 10,
                "criteria": {
                    "released": {
                        "value": ["released", "upcoming"],
                        "modifier": "INCLUDES",
                    }
                },
            },
            source,
        )
        self.assertIn("s0000", [row["id"] for row in kept["scenes"]])

    def test_trending_writes_absolute_ranks(self):
        source = FakeSource(total=150)
        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": "trend", "limit": 40}, source
        )
        self.assertEqual([row["rank"] for row in result["scenes"]], list(range(1, 41)))
        deeper = self.run_op(
            {"endpoint": ENDPOINT, "stream": "trend", "offset": 90, "limit": 40},
            source,
        )
        self.assertEqual(
            [row["rank"] for row in deeper["scenes"]], list(range(91, 131))
        )

    def test_a_ranking_tab_narrows_the_ranking_to_one_entity(self):
        # An entity page's ranked tab is the stored ranking narrowed to the
        # entity's credits: same ranks, same order, its own total.
        source = FakeSource(
            total=6,
            performers=lambda index: ["p1"] if index % 2 == 0 else ["p2"],
        )
        payload = {"endpoint": ENDPOINT, "stream": "trend", "limit": 40}
        self.run_op(dict(payload), source)

        scoped = self.run_op(
            dict(
                payload,
                owned_entity={"kind": "performer", "box_ids": ["p1"]},
            ),
            source,
        )
        self.assertEqual(
            [row["id"] for row in scoped["scenes"]],
            ["s0000", "s0002", "s0004"],
        )
        self.assertEqual(
            [row["rank"] for row in scoped["scenes"]], [1, 3, 5]
        )
        self.assertEqual(scoped["window"]["matched"], 3)

    def test_a_trend_refresh_leaves_one_stored_page(self):
        # The refresh clears the ranking and rewrites page 1, so `stored` has
        # to drop with it: a stale page count would offer pages the ranking
        # can no longer answer, and `ensure` would never refill them.
        source = FakeSource(total=350)
        self.run_op({"endpoint": ENDPOINT, "stream": "trend", "limit": 40}, source)
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "trend", "offset": 150, "limit": 40},
            source,
        )
        self.assertEqual(self.state("trend")["pages"], 2)
        conn = db.connect(db.db_path(self.dir))
        conn.execute(
            "UPDATE stream_state SET fetched_at=0 WHERE endpoint=? AND stream='trend'",
            (ENDPOINT,),
        )
        conn.commit()
        conn.close()

        source.calls = []
        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": "trend", "limit": 40}, source
        )
        self.assertEqual([call[1] for call in source.calls], [1])
        # And the page the refresh refilled still answers.
        self.assertEqual([row["rank"] for row in result["scenes"]], list(range(1, 41)))

    def test_an_expired_latest_read_answers_the_head(self):
        source = FakeSource(total=350)
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "offset": 150, "limit": 40},
            source,
        )
        self.assertEqual(self.state("latest")["pages"], 2)
        conn = db.connect(db.db_path(self.dir))
        conn.execute(
            "UPDATE stream_state SET fetched_at=0 WHERE endpoint=? AND stream='latest'",
            (ENDPOINT,),
        )
        conn.commit()
        conn.close()

        source.calls = []
        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "offset": 150, "limit": 40},
            source,
        )
        # The head is re-read and is what the answer holds, whatever page was
        # asked for, and the extent restarts with it: a deeper page has not
        # been re-confirmed in this cycle.
        self.assertTrue(result["refreshed"])
        self.assertEqual([call[1] for call in source.calls], [1])
        self.assertTrue(
            all(int(row["id"][1:]) < 100 for row in result["scenes"]),
            "the answer must be page 1's rows",
        )

    def test_a_warm_read_is_not_reported_as_refreshed(self):
        source = FakeSource(total=350)
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        again = self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source
        )
        self.assertFalse(again["refreshed"])

    def test_trending_missing_only_leaves_owned_rows_out(self):
        source = FakeSource(total=150)
        conn = db.connect(db.db_path(self.dir))
        # `owned_keys` is the mirror the ownership read fills; keys carry the
        # catalog's format (`<endpoint>:<scene id>`, lowercased).
        conn.execute(
            "INSERT INTO owned_keys(key) VALUES(?)",
            ("{}:s0001".format(ENDPOINT).lower(),),
        )
        conn.commit()
        conn.close()

        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "trend",
                "limit": 40,
                "missing_only": True,
            },
            source,
        )

        ids = [row["id"] for row in result["scenes"]]
        self.assertNotIn("s0001", ids)
        self.assertEqual(ids[0], "s0000")
        # The ranking keeps its order and its ranks. The owned row's slot is
        # filled by the next stored rank, so the page is still `limit` long.
        self.assertEqual(
            [row["rank"] for row in result["scenes"]],
            [rank for rank in range(1, 42) if rank != 2],
        )

    def test_a_filtered_trending_page_walks_the_rest_of_the_ranking(self):
        # The first stored page can leave fewer ranks than the window needs
        # after ownership filtering; the next source page holds the rows the
        # page asks for, so the read has to walk it before answering empty.
        source = FakeSource(total=150)
        conn = db.connect(db.db_path(self.dir))
        conn.executemany(
            "INSERT INTO owned_keys(key) VALUES(?)",
            [
                ("{}:s{:04d}".format(ENDPOINT, index).lower(),)
                for index in range(70)
            ],
        )
        conn.commit()
        conn.close()

        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "trend",
                "offset": 40,
                "limit": 40,
                "missing_only": True,
            },
            source,
        )

        self.assertEqual([call[1] for call in source.calls], [1, 2])
        self.assertEqual(result["window"]["matched"], 80)
        self.assertEqual(len(result["scenes"]), 40)

    def test_trending_honours_the_scene_filter(self):
        source = FakeSource(total=150)
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "trend", "limit": 40}, source
        )
        conn = db.connect(db.db_path(self.dir))
        conn.executemany(
            "INSERT INTO decisions(kind, key, created_at) VALUES(?, ?, ?)",
            [
                ("wanted", "{}:s0000".format(ENDPOINT).lower(), 1),
                ("ignored", "{}:s0001".format(ENDPOINT).lower(), 1),
            ],
        )
        conn.commit()
        conn.close()

        def read(**extra):
            return self.run_op(
                {
                    "endpoint": ENDPOINT,
                    "stream": "trend",
                    "limit": 40,
                    **extra,
                },
                source,
            )

        def criteria(state):
            return {
                "released": {"value": ["released"], "modifier": "INCLUDES"},
                "scene_state": {"value": [state], "modifier": "INCLUDES"},
            }

        self.assertEqual(
            [row["id"] for row in read(criteria=criteria("wanted"))["scenes"]],
            ["s0000"],
        )
        self.assertEqual(
            [row["id"] for row in read(criteria=criteria("ignored"))["scenes"]],
            ["s0001"],
        )
        normal = [
            row["id"] for row in read(criteria=criteria("normal"))["scenes"]
        ]
        self.assertNotIn("s0000", normal)
        self.assertNotIn("s0001", normal)
        self.assertEqual(len(normal), 40)

    def test_a_trend_read_reports_the_size_the_filters_leave(self):
        # A trend page's `count` is its own length, so the pager cannot read a
        # list's size off it: "wanted" over a 100-row ranking holds one row,
        # and the index has to say one, not a page.
        source = FakeSource(total=150)
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "trend", "limit": 40}, source
        )
        conn = db.connect(db.db_path(self.dir))
        conn.executemany(
            "INSERT INTO decisions(kind, key, created_at) VALUES(?, ?, ?)",
            [
                ("wanted", "{}:s0000".format(ENDPOINT).lower(), 1),
                ("ignored", "{}:s0001".format(ENDPOINT).lower(), 1),
            ],
        )
        conn.commit()
        conn.close()

        def read(**extra):
            return self.run_op(
                {
                    "endpoint": ENDPOINT,
                    "stream": "trend",
                    "limit": 40,
                    **extra,
                },
                source,
            )

        def criteria(**states):
            return {
                "released": {
                    "value": ["released"],
                    "modifier": "INCLUDES",
                },
                "scene_state": {
                    "value": [states["state"]],
                    "modifier": "INCLUDES",
                },
            }

        self.assertEqual(
            read(criteria=criteria(state="wanted"))["window"]["matched"], 1
        )
        self.assertEqual(
            read(criteria=criteria(state="ignored"))["window"]["matched"], 1
        )
        # `normal` drops both decided rows, out of the 100 the page stored.
        self.assertEqual(
            read(criteria=criteria(state="normal"))["window"]["matched"], 98
        )
        # The newest read answers its own window.
        latest = self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source
        )
        self.assertIn("window", latest)

    def test_a_decision_view_does_not_walk_the_source(self):
        # "Wanted" is a view over the rows already stored. Walking the source
        # to fill its slice would hunt the whole filmography for the few
        # marked scenes — on a large list that is the request storm that made
        # the tab look stuck.
        source = FakeSource(total=60000)
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source
        )
        source.calls = []
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 40,
                "criteria": {
                    "released": {
                        "value": ["released"],
                        "modifier": "INCLUDES",
                    },
                    "scene_state": {
                        "value": ["wanted"],
                        "modifier": "INCLUDES",
                    },
                },
            },
            source,
        )
        self.assertEqual(source.calls, [])
        self.assertEqual(result["count"], 0)

    def test_a_cache_only_read_never_walks_the_source(self):
        # The list answers from the stored rows; a page past them is empty,
        # and neither a missing page nor an expired clock causes a request.
        source = FakeSource()
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source
        )
        source.calls = []
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "offset": 150,
                "limit": 40,
                "criteria": {
                    "cache": {"value": ["cached"], "modifier": "INCLUDES"}
                },
            },
            source,
        )
        self.assertEqual(source.calls, [])
        self.assertEqual(result["scenes"], [])
        self.assertFalse(result["refreshed"])

        cold = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "offset": 0,
                "limit": 40,
                "criteria": {
                    "cache": {"value": ["cached"], "modifier": "INCLUDES"}
                },
            },
            source,
        )
        self.assertEqual(source.calls, [])
        # The stored page still answers the head; the point is that it was
        # the store, not the source.
        self.assertEqual(len(cold["scenes"]), 40)

    def test_a_quick_read_skips_the_mirrors_and_the_source(self):
        # The page's first paint: one read of what is stored, with no
        # ownership refresh, no entity refresh and no source walk — even
        # though the stream's clock has run out.
        source = FakeSource()
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        self.age("latest", 48)
        source.calls = []
        stash = CountingStash()
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 40,
                "missing_only": True,
                "quick": True,
            },
            source,
            stash=stash,
        )
        self.assertEqual(source.calls, [])
        self.assertEqual(stash.calls, 0)
        self.assertFalse(result["refreshed"])
        self.assertEqual(len(result["scenes"]), 40)

    def test_a_missing_read_still_refreshes_both_mirrors(self):
        # The control for the quick read: without the flag, the same read
        # reads Stash's database for the ownership and entity mirrors.
        source = FakeSource()
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        source.calls = []
        stash = CountingStash()
        self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 40,
                "missing_only": True,
            },
            source,
            stash=stash,
        )
        self.assertEqual(stash.calls, 2)

    def test_a_cache_only_latest_read_keeps_to_the_stored_window(self):
        # The latest stream stored page 1 (100 rows). Another read left one
        # more row in the catalog beyond it; cache-only "latest" must answer
        # only the stored pages, which are the rows known to be the source's
        # newest, not the whole catalog.
        source = FakeSource(total=300)
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        self.seed([make_scene(900, date="2000-01-01")])
        source.calls = []
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 500,
                "criteria": {
                    "cache": {"value": ["cached"], "modifier": "INCLUDES"}
                },
            },
            source,
        )
        self.assertEqual(source.calls, [])
        self.assertEqual(result["count"], 100)
        self.assertNotIn("s0900", [scene["id"] for scene in result["scenes"]])

    def test_a_cache_only_latest_window_precedes_a_non_date_sort(self):
        # The Newest list is the stored newest window, whatever order the
        # reader asks for; an old row another read stored must not enter it.
        source = FakeSource(total=300)
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        self.seed([make_scene(900, date="2000-01-01")])
        source.calls = []

        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "latest",
                "limit": 100,
                "criteria": {
                    "cache": {"value": ["cached"], "modifier": "INCLUDES"}
                },
                "sort": "date",
                "direction": "asc",
            },
            source,
        )

        ids = [scene["id"] for scene in result["scenes"]]
        self.assertEqual(source.calls, [])
        self.assertEqual(len(ids), 100)
        self.assertEqual(ids[0], "s0099")
        self.assertNotIn("s0900", ids)

    def test_a_cache_only_trend_read_serves_the_stored_ranking(self):
        source = FakeSource()
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "trend", "limit": 40}, source
        )
        source.calls = []
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "trend",
                "offset": 0,
                "limit": 40,
                "criteria": {
                    "cache": {"value": ["cached"], "modifier": "INCLUDES"}
                },
            },
            source,
        )
        self.assertEqual(source.calls, [])
        self.assertGreater(len(result["scenes"]), 0)

    def test_a_reset_starts_the_stream_over(self):
        source = FakeSource()
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        source.calls = []
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "limit": 40, "reset": True},
            source,
        )
        self.assertEqual([call[1] for call in source.calls], [1])

    def test_an_entity_stream_carries_the_missing_filter(self):
        source = FakeSource(total=30)
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "entity:performer:p1",
                "limit": 40,
                "missing_only": True,
            },
            source,
        )
        self.assertEqual(result["stream"], "entity:performer:p1")
        query = source.calls[0][2]
        self.assertEqual(query["performers"]["value"], ["p1"])

    def test_the_default_missing_filter_still_walks_the_source(self):
        # The tab and the feed carry `library: missing` by default (the
        # setting hides owned rows). It is a scope the server fills, not a
        # stored-rows criterion; treating it as one made a deep-linked tab
        # answer only the few stored rows and say it had never refreshed.
        source = FakeSource(total=6, performers=lambda index: ["p1"])
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "entity:performer:p1",
                "limit": 40,
                "missing_only": True,
                "criteria": {
                    "library": {
                        "type": "library",
                        "modifier": "INCLUDES",
                        "value": ["missing"],
                    }
                },
            },
            source,
        )
        self.assertTrue(source.calls)
        self.assertTrue(result["refreshed"])
        self.assertEqual(result["count"], 6)

    def test_an_entity_stream_reads_only_that_performer(self):
        source = FakeSource(
            total=6,
            performers=lambda index: ["p1"] if index % 2 == 0 else ["p2"],
        )
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "entity:performer:p1",
                "limit": 40,
            },
            source,
        )
        # Three rows belong to p1; the local read must not return p2's.
        self.assertEqual(result["count"], 3)
        self.assertEqual(len(result["scenes"]), 3)
        for scene in result["scenes"]:
            self.assertEqual(
                [performer["id"] for performer in scene["performers"]], ["p1"]
            )

    def store_pages(self, source, key, pages=3):
        """Read page 1, then jump deep enough to store `pages` source pages."""
        self.run_op({"endpoint": ENDPOINT, "stream": key, "limit": 40}, source)
        self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": key,
                "offset": (pages - 1) * 100,
                "limit": 40,
            },
            source,
        )
        return self.state(key)["pages"]

    def expire(self, key):
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "UPDATE stream_state SET fetched_at=0 WHERE endpoint=? AND stream=?",
                (ENDPOINT, key),
            )
            conn.commit()
        finally:
            conn.close()

    def new_releases(self, count, performer="p1"):
        """Scenes that appeared at the head since the last pass."""
        base = datetime.datetime(2026, 2, 1, tzinfo=datetime.timezone.utc)
        return [
            {
                **make_scene(900 + index),
                "updated": (
                    base + datetime.timedelta(seconds=count - index)
                ).isoformat(),
                "release_date": "2999-01-01",
                "performers": [{"performer": {"id": performer, "name": performer}}],
            }
            for index in range(count)
        ]

    def expired_entity_stream(self, head=0):
        """A stored performer stream whose refresh is due."""
        key = "entity:performer:p1"
        source = FakeSource(total=300, performers=lambda index: ["p1"])
        self.store_pages(source, key)
        if head:
            source.head = self.new_releases(head)
        self.expire(key)
        return key, source, self.state(key)

    def test_a_refresh_reads_down_until_it_meets_stored_rows(self):
        # The head grew by 150: page one is all new, page two is the boundary
        # (new rows, then known ones), page three proves the rest is older.
        key = "entity:performer:p1"
        source = FakeSource(total=300, performers=lambda index: ["p1"])
        self.assertEqual(self.store_pages(source, key), 3)

        source.head = self.new_releases(150)
        self.expire(key)
        source.calls = []

        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40}, source
        )

        self.assertEqual([call[1] for call in source.calls], [1, 2, 3])
        # 300 stored + 150 new: the burst landed whole, and the store holds
        # the filmography as the source now reports it.
        self.assertEqual(result["window"]["matched"], 450)
        self.assertTrue(result["window"]["whole"])
        # The watermark is the newest change this round saw.
        self.assertEqual(self.state(key)["watermark"], source.head[0]["updated"])

    def test_a_foreign_stream_does_not_stop_the_change_walk(self):
        # Page one was already written by the latest view. The change walk is
        # bounded by the watermark, not by what another stream stored, so it
        # still reads to the page where the changes end.
        key = "entity:performer:p1"
        source = FakeSource(total=300, performers=lambda index: ["p1"])
        self.store_pages(source, key)
        source.head = self.new_releases(150)
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        self.expire(key)
        source.calls = []

        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40}, source
        )

        self.assertEqual([call[1] for call in source.calls], [1, 2, 3])
        self.assertEqual(result["window"]["matched"], 450)
        self.assertTrue(result["window"]["whole"])

    def test_a_missing_head_marker_walks_to_the_end_and_is_replaced(self):
        key = "entity:performer:p1"
        source = FakeSource(total=250, performers=lambda index: ["p1"])
        self.store_pages(source, key, pages=1)
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "UPDATE stream_state SET head_id='gone' WHERE endpoint=? AND stream=?",
                (ENDPOINT, key),
            )
            conn.commit()
        finally:
            conn.close()
        self.expire(key)
        source.calls = []

        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40}, source
        )

        self.assertEqual([call[1] for call in source.calls], [1, 2, 3])
        self.assertEqual(self.state(key)["head_id"], "s0000")

    def test_an_empty_head_clears_the_marker(self):
        key = "entity:performer:p1"
        source = FakeSource(total=300, performers=lambda index: ["p1"])
        self.store_pages(source, key, pages=1)
        source.total = 0
        self.expire(key)

        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40}, source
        )

        self.assertEqual(self.state(key)["head_id"], "")

    def test_without_a_marker_a_partly_known_page_does_not_stop_the_walk(self):
        key = "entity:performer:p1"
        source = FakeSource(total=300, performers=lambda index: ["p1"])
        self.store_pages(source, key, pages=1)
        source.head = self.new_releases(150)
        conn = db.connect(db.db_path(self.dir))
        try:
            catalog.upsert(
                conn, {"endpoint": ENDPOINT, "scenes": [source.head[0]]}, ""
            )
            conn.execute(
                "UPDATE stream_state SET head_id='' WHERE endpoint=? AND stream=?",
                (ENDPOINT, key),
            )
            conn.commit()
        finally:
            conn.close()
        self.expire(key)
        source.calls = []

        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40}, source
        )

        self.assertEqual(
            [call[1] for call in source.calls], [1, 2, 3, 4, 5]
        )
        self.assertEqual(result["window"]["matched"], 450)
        self.assertEqual(self.state(key)["head_id"], "s0900")

    def test_a_deeper_read_keeps_the_head_marker(self):
        key = "entity:performer:p1"
        source = FakeSource(total=600, performers=lambda index: ["p1"])
        self.store_pages(source, key)
        before = self.state(key)["head_id"]

        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 400, "limit": 40}, source
        )

        self.assertEqual(self.state(key)["head_id"], before)

    def test_a_quiet_refresh_stops_at_the_first_page(self):
        key = "entity:performer:p1"
        source = FakeSource(total=300, performers=lambda index: ["p1"])
        self.store_pages(source, key)
        self.expire(key)
        source.calls = []

        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40}, source
        )

        self.assertEqual([call[1] for call in source.calls], [1])
        self.assertEqual(result["window"]["matched"], 300)
        self.assertTrue(result["window"]["whole"])
        self.assertEqual(self.state(key)["head_id"], "s0000")
        # A quiet refresh is the change walk: it asks for the source's own
        # update order, so a middle edit is on page one too.
        self.assertTrue(
            all(call[0] == "UPDATED_AT" for call in source.calls)
        )

    def test_a_change_walk_stops_at_the_watermark(self):
        # Five scenes appeared at the head; the walk writes the page that
        # holds them and stops when the next page has nothing newer.
        key, source, _before = self.expired_entity_stream(head=5)
        source.calls = []

        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40}, source
        )

        self.assertEqual([call[1] for call in source.calls], [1, 2])
        self.assertTrue(
            all(call[0] == "UPDATED_AT" for call in source.calls)
        )
        self.assertEqual(result["window"]["matched"], 305)
        self.assertEqual(self.state(key)["watermark"], source.head[0]["updated"])

    def test_a_failed_change_walk_keeps_the_watermark(self):
        # A source failure is not evidence that nothing changed: the clock and
        # the watermark stay where the last good round left them.
        key, _source, before = self.expired_entity_stream()

        def down(*_args, **_kwargs):
            raise stream_ops.box_service.BoxError("network", "down")

        conn = db.connect(db.db_path(self.dir))
        try:
            with mock.patch.object(stream_ops.box_service, "scene_page", down):
                with self.assertRaises(stream_ops.box_service.BoxError):
                    stream_ops.ensure(
                        conn,
                        BOXES[0],
                        ENDPOINT,
                        key,
                        "entity:performer",
                        ["p1"],
                        1,
                        ttl_ms=0,
                    )
        finally:
            conn.close()

        after = self.state(key)
        self.assertEqual(after["watermark"], before["watermark"])
        # The failed read did not refresh the clock either.
        self.assertEqual(after["fetched_at"], 0)

    def test_a_change_walk_that_stored_nothing_keeps_the_watermark(self):
        # A page the store could not take is not a page that was read:
        # advancing the watermark would skip those rows on every later delta.
        key, source, before = self.expired_entity_stream(head=3)

        conn = db.connect(db.db_path(self.dir))
        try:
            with mock.patch.object(
                stream_ops.box_service, "scene_page", source.page
            ), mock.patch.object(
                stream_ops.catalog.write,
                "upsert",
                return_value={"upserted": 0, "errors": ["scene s1: bad"]},
            ):
                with self.assertRaises(PluginError) as caught:
                    stream_ops.ensure(
                        conn,
                        BOXES[0],
                        ENDPOINT,
                        key,
                        "entity:performer",
                        ["p1"],
                        1,
                        ttl_ms=0,
                    )
        finally:
            conn.close()

        self.assertEqual(
            caught.exception.code, "catalog.pageNotStored"
        )
        self.assertEqual(self.state(key)["watermark"], before["watermark"])

    def test_a_change_walk_counts_only_the_rows_it_stored(self):
        source = FakeSource(total=5)
        conn = db.connect(db.db_path(self.dir))
        try:
            with mock.patch.object(
                stream_ops.box_service, "scene_page", source.page
            ), mock.patch.object(
                stream_ops.catalog.write,
                "upsert",
                return_value={"upserted": 1, "errors": ["scene s1: bad"]},
            ), mock.patch.object(stream_ops.time, "sleep"):
                _pages, watermark, written, top, _total = (
                    stream_ops.delta_pages(
                        conn,
                        BOXES[0],
                        ENDPOINT,
                        "entity:performer",
                        ["p1"],
                        "",
                    )
                )
        finally:
            conn.close()
        # Five rows were served; one row was stored, and the count says so.
        self.assertEqual(written, 1)
        self.assertEqual(watermark, top)

    def test_a_complete_stream_without_a_watermark_bootstraps_one_page(self):
        # A stream completed before the watermark existed reads one page of
        # the change list and adopts its top as the clock.
        key = "entity:performer:p1"
        source = FakeSource(total=300, performers=lambda index: ["p1"])
        self.store_pages(source, key)
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "UPDATE stream_state SET baseline_at='', watermark=''"
                " WHERE endpoint=? AND stream=?",
                (ENDPOINT, key),
            )
            conn.commit()
        finally:
            conn.close()
        self.expire(key)
        source.calls = []

        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40}, source
        )

        self.assertEqual([call[1] for call in source.calls], [1])
        self.assertEqual(source.calls[0][0], "UPDATED_AT")
        state = self.state(key)
        self.assertEqual(state["watermark"], make_scene(0)["updated"])
        self.assertEqual(state["baseline_at"], make_scene(0)["updated"])

    def test_the_source_update_time_lands_on_the_row(self):
        source = FakeSource(
            total=6,
            performers=lambda index: ["p1"] if index % 2 == 0 else ["p2"],
        )
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "entity:performer:p1", "limit": 40},
            source,
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            stored = conn.execute(
                "SELECT updated_at FROM scenes"
                " WHERE endpoint=? AND box_scene_id='s0000'",
                (ENDPOINT,),
            ).fetchone()
        finally:
            conn.close()
        self.assertEqual(stored[0], make_scene(0)["updated"])

    def seed_entity_rows(self, key, count, total=500, pages=1):
        from backend.store import streams

        conn = db.connect(db.db_path(self.dir))
        try:
            catalog.upsert(
                conn,
                {
                    "endpoint": ENDPOINT,
                    "scenes": [
                        {
                            **make_scene(index),
                            "performers": [{"id": "p1", "name": "p1"}],
                        }
                        for index in range(count)
                    ],
                },
                "",
            )
            streams.save(
                conn,
                ENDPOINT,
                key,
                pages=pages,
                total=total,
                fetched_at=db.now_ms(),
            )
        finally:
            conn.close()

    def test_an_entity_page_covered_by_the_store_skips_the_source(self):
        # Sync and other entity streams share the catalog; the tab can have
        # hundreds of local rows while its own stream_state says one page.
        key = "entity:performer:p1"
        source = FakeSource(total=500, performers=lambda index: ["p1"])
        self.seed_entity_rows(key, 300)
        source.calls = []

        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 80, "limit": 40},
            source,
        )

        self.assertEqual(source.calls, [])
        self.assertEqual(len(result["scenes"]), 40)
        self.assertEqual(self.state(key)["pages"], 1)

    def test_an_entity_page_beyond_the_stored_rows_still_walks(self):
        key = "entity:performer:p1"
        source = FakeSource(total=500, performers=lambda index: ["p1"])
        self.seed_entity_rows(key, 300)
        source.calls = []

        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 280, "limit": 40},
            source,
        )

        self.assertNotEqual(source.calls, [])
        self.assertEqual(len(result["scenes"]), 40)

    def test_a_count_larger_than_the_pages_does_not_survive_the_walk(self):
        key = "entity:performer:p1"
        source = FakeSource(
            total=323, reported=598, performers=lambda index: ["p1"]
        )
        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40},
            source,
        )
        # Page one only knows what the source's count field says.
        self.assertEqual(self.state(key)["total"], 598)

        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 320, "limit": 40},
            source,
        )
        # The walk's short page is the list's real extent. Keeping the larger
        # count is what made a deep page read collapse the pager's reach.
        self.assertEqual(self.state(key)["total"], 323)
        self.assertEqual(self.state(key)["pages"], 4)

    def test_an_entity_read_reports_what_the_store_can_serve(self):
        key = "entity:performer:p1"
        source = FakeSource(total=3000, performers=lambda index: ["p1"])

        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 0, "limit": 40},
            source,
        )

        # One source page stored: the pager may serve those rows; the walk's
        # remaining page budget is not a promise to the reader.
        self.assertEqual(result["window"]["reach"], 100)
        self.assertFalse(result["ended"])

    def test_the_page_budget_is_not_the_source_saying_the_list_ends(self):
        key = "entity:performer:p1"
        source = FakeSource(total=3000, performers=lambda index: ["p1"])

        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 2000, "limit": 40},
            source,
        )

        self.assertEqual(result["scenes"], [])
        self.assertFalse(result["ended"])
        self.assertLess(self.state(key)["pages"], 20)

    def test_a_decision_view_never_walks_the_source(self):
        key = "entity:performer:p1"
        source = FakeSource(total=500, performers=lambda index: ["p1"])
        self.seed_entity_rows(key, 100)
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.executemany(
                "INSERT INTO decisions(kind, key, created_at) VALUES(?, ?, ?)",
                [
                    (
                        "wanted",
                        "{}:s{:04d}".format(ENDPOINT, index).lower(),
                        1,
                    )
                    for index in range(40)
                ],
            )
            conn.commit()
        finally:
            conn.close()
        source.calls = []

        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": key,
                "offset": 0,
                "limit": 40,
                "criteria": {
                    "scene_state": {
                        "value": ["wanted"],
                        "modifier": "INCLUDES",
                    }
                },
            },
            source,
        )

        self.assertEqual(source.calls, [])
        self.assertEqual(len(result["scenes"]), 40)

    def test_a_stale_entity_page_still_refreshes_its_head(self):
        key = "entity:performer:p1"
        source = FakeSource(total=500, performers=lambda index: ["p1"])
        self.seed_entity_rows(key, 300)
        self.expire(key)
        source.calls = []

        self.run_op(
            {"endpoint": ENDPOINT, "stream": key, "offset": 80, "limit": 40},
            source,
        )

        self.assertIn(1, [call[1] for call in source.calls])

    def run_latest(self, payload, source):
        conn = db.connect(db.db_path(self.dir))
        try:
            with mock.patch.object(
                stream_ops.box_service, "scene_page", source.page
            ), mock.patch.object(
                stream_ops.box_service, "scene_count", source.count
            ):
                return stream_ops.latest(conn, dict(payload, boxes=BOXES))
        finally:
            conn.close()

    def test_latest_clears_the_clock_and_reads_to_the_known_page(self):
        # The button behind `catalog.latest`: no TTL wait, the head walk the
        # expiry would have done, and the answer says what moved.
        key = "entity:performer:p1"
        source = FakeSource(total=300, performers=lambda index: ["p1"])
        self.store_pages(source, key)
        source.head = self.new_releases(150)
        source.calls = []

        result = self.run_latest(
            {"endpoint": ENDPOINT, "stream": key}, source
        )

        self.assertTrue(result["ok"])
        self.assertEqual([call[1] for call in source.calls], [1, 2, 3])
        # One request per page read: three requests, two of them carrying new
        # rows (the last only proved the walk met the stored list).
        self.assertEqual(result["pages"], 3)
        self.assertEqual(result["added"], 150)
        self.assertEqual(result["rows"], 450)
        self.assertEqual(result["total"], 450)
        # The refresh wrote a fresh clock: the next read is local again.
        state = self.state(key)
        self.assertGreater(state["fetched_at"], 0)
        from backend.store import streams as stream_store

        self.assertFalse(stream_store.stale(state))

    def test_latest_without_a_stored_list_reads_one_page(self):
        source = FakeSource(
            total=6, performers=lambda index: ["p1"] if index % 2 == 0 else ["p2"]
        )
        result = self.run_latest(
            {"endpoint": ENDPOINT, "stream": "entity:performer:p1"}, source
        )
        self.assertEqual([call[1] for call in source.calls], [1])
        self.assertEqual(result["added"], 3)
        self.assertEqual(result["rows"], 3)

    def test_latest_answers_locked_while_a_scan_holds_the_stream(self):
        key = "entity:performer:p1"
        source = FakeSource(total=30, performers=lambda index: ["p1"])
        conn = db.connect(db.db_path(self.dir))
        try:
            from backend.store import streams as stream_store

            stream_store.lock(conn, ENDPOINT, key)
        finally:
            conn.close()
        source.calls = []

        result = self.run_latest({"endpoint": ENDPOINT, "stream": key}, source)

        self.assertFalse(result["ok"])
        self.assertTrue(result["locked"])
        self.assertEqual(source.calls, [])

    def test_latest_refuses_anything_but_an_entity_stream(self):
        with self.assertRaises(ValueError):
            self.run_latest({"endpoint": ENDPOINT, "stream": "latest"},
                            FakeSource())

    def test_a_first_read_takes_one_page_only(self):
        # Nothing stored to compare against: a brand-new entity must not walk
        # the whole filmography on its first look.
        source = FakeSource(total=300, performers=lambda index: ["p1"])
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "entity:performer:p1", "limit": 40},
            source,
        )
        self.assertEqual([call[1] for call in source.calls], [1])

    def test_a_view_list_stops_at_two_source_pages(self):
        # The newest list and the ranking keep two source pages. A third page
        # is answered from what is stored, without another request.
        source = FakeSource(total=500)
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 40}, source)
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "offset": 100, "limit": 40},
            source,
        )
        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "offset": 200, "limit": 40},
            source,
        )
        self.assertEqual([call[1] for call in source.calls], [1, 2])
        self.assertEqual(self.state("latest")["pages"], 2)
        self.assertEqual(len(result["scenes"]), 0)

    def test_an_entity_stream_may_walk_deeper(self):
        # A filmography keeps its deeper ceiling: the same three page turns
        # reach page 3.
        source = FakeSource(total=500, performers=lambda index: ["p1"])
        for offset in (0, 100, 200):
            self.run_op(
                {
                    "endpoint": ENDPOINT,
                    "stream": "entity:performer:p1",
                    "offset": offset,
                    "limit": 40,
                },
                source,
            )
        self.assertEqual([call[1] for call in source.calls], [1, 2, 3])
        self.assertEqual(self.state("entity:performer:p1")["pages"], 3)

    def test_complete_is_judged_by_rows_not_pages(self):
        # A shortcut filmography: three pages read, 250 rows stored, and the
        # source agrees — whole.
        source = FakeSource(total=250, performers=lambda index: ["p1"])
        self.store_pages(source, "entity:performer:p1")
        whole = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "entity:performer:p1",
                "offset": 0,
                "limit": 40,
            },
            source,
        )
        self.assertEqual(whole["window"]["matched"], 250)
        self.assertTrue(whole["window"]["whole"])

        # A different performer, one page read of three: not whole, and the
        # page arithmetic would have said the opposite had the source been
        # smaller than the walk (see the entity stream's page-based complete).
        other = FakeSource(total=300, performers=lambda index: ["p2"])
        self.run_op(
            {"endpoint": ENDPOINT, "stream": "entity:performer:p2", "limit": 40},
            other,
        )
        partial = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "entity:performer:p2",
                "offset": 0,
                "limit": 40,
            },
            other,
        )
        self.assertEqual(partial["window"]["matched"], 100)
        self.assertFalse(partial["window"]["whole"])

    def test_an_ended_stream_is_complete_despite_a_higher_source_count(self):
        class ShortCount(FakeSource):
            def count_now(self):
                return 150

        source = ShortCount(total=100, performers=lambda index: ["p1"])
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "entity:performer:p1",
                "offset": 100,
                "limit": 40,
            },
            source,
        )
        self.assertTrue(result["ended"])
        self.assertTrue(result["window"]["whole"])
        self.assertEqual(result["window"]["matched"], 100)

    def test_a_page_emptied_by_the_local_filters_walks_on(self):
        # Page one's rows all carry an ignored performer, so the local read
        # drops every one of them; page two belongs to the entity alone and
        # must be walked for instead of recorded as the list's end.
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "INSERT INTO entity_states"
                " (endpoint, kind, box_id, state, updated_at)"
                " VALUES (?,?,?,?,?)",
                (ENDPOINT, "performer", "p2", "ignored", 1),
            )
            conn.commit()
        finally:
            conn.close()
        source = FakeSource(
            total=250,
            performers=(
                lambda index: ["p1", "p2"] if index < 100 else ["p1"]
            ),
        )
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "entity:performer:p1",
                "offset": 40,
                "limit": 40,
                "criteria": {
                    "released": {
                        "value": ["released", "upcoming"],
                        "modifier": "INCLUDES",
                    }
                },
            },
            source,
        )
        self.assertEqual(len(result["scenes"]), 40)
        self.assertFalse(result["ended"])
        self.assertIn(2, [call[1] for call in source.calls])

    def test_the_end_is_the_source_saying_so(self):
        source = FakeSource(total=100, performers=lambda index: ["p1"])
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "entity:performer:p1",
                "offset": 140,
                "limit": 40,
                "criteria": {
                    "released": {
                        "value": ["released", "upcoming"],
                        "modifier": "INCLUDES",
                    }
                },
            },
            source,
        )
        self.assertEqual(result["scenes"], [])
        self.assertTrue(result["ended"])
        # The empty page is not stored as one the pager may jump to.
        self.assertEqual(self.state("entity:performer:p1")["pages"], 1)

    def test_a_short_entity_stream_is_not_walked_to_the_ceiling(self):
        # Four rows on one source page, fewer than `limit`: the released-only
        # top-up must stop at page 1 instead of fetching pages until the
        # stream's ceiling.
        source = FakeSource(total=4, performers=lambda index: ["p1"])
        result = self.run_op(
            {
                "endpoint": ENDPOINT,
                "stream": "entity:performer:p1",
                "limit": 40,
            },
            source,
        )
        self.assertEqual(len(result["scenes"]), 4)
        self.assertEqual([call[1] for call in source.calls], [1])

    def test_a_locked_stream_reads_the_store(self):
        from backend.store import streams

        source = FakeSource()
        self.run_op({"endpoint": ENDPOINT, "stream": "latest", "limit": 10}, source)
        conn = db.connect(db.db_path(self.dir))
        streams.save(conn, ENDPOINT, "latest", lock_at=db.now_ms())
        conn.close()
        source.calls = []
        result = self.run_op(
            {"endpoint": ENDPOINT, "stream": "latest", "offset": 100, "limit": 10},
            source,
        )
        self.assertEqual(source.calls, [])
        self.assertEqual(result["count"], 100)


class StreamBudgetTest(unittest.TestCase):
    """The page budget a view list derives from its row setting."""

    def test_each_view_list_reads_its_own_setting(self):
        from backend.ops import streams as stream_ops

        self.assertEqual(stream_ops._view_pages("trend", {"trendRows": 300}), 3)
        self.assertEqual(
            stream_ops._view_pages("latest", {"trendRows": 300}), 2
        )
        self.assertEqual(
            stream_ops._view_pages("latest", {"latestRows": 500}), 5
        )
        self.assertIsNone(stream_ops._view_pages("entity:tag:a", {}))

    def test_rows_to_pages_rounds_up_and_keeps_one_page(self):
        from backend.store import streams

        self.assertEqual(streams.rows_to_pages(0), 1)
        self.assertEqual(streams.rows_to_pages(100), 1)
        self.assertEqual(streams.rows_to_pages(200), 2)
        self.assertEqual(streams.rows_to_pages(201), 3)
        self.assertEqual(streams.rows_to_pages(1000), 10)

    def test_the_default_budget_keeps_two_view_pages_and_twenty_entity(self):
        from backend.store import streams

        self.assertEqual(streams.max_pages("latest"), streams.VIEW_MAX_PAGES)
        self.assertEqual(streams.max_pages("trend"), streams.VIEW_MAX_PAGES)
        self.assertEqual(
            streams.max_pages("entity:tag:a,b"),
            streams.ENTITY_MAX_PAGES,
        )


class StreamStateSaveTest(unittest.TestCase):
    """`streams.save` writes only the fields it was given."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def test_a_save_does_not_write_back_a_stale_snapshot(self):
        from backend.store import streams

        streams.save(self.conn, ENDPOINT, "trend", pages=3, lock_at=1000)
        stale = {
            "pages": 0,
            "total": 0,
            "fetched_at": 0,
            "lock_at": 0,
            "head_id": "",
            "baseline_at": "",
            "watermark": "",
        }
        with mock.patch.object(streams, "get", return_value=stale):
            streams.save(self.conn, ENDPOINT, "trend", fetched_at=50)
        state = streams.get(self.conn, ENDPOINT, "trend")
        self.assertEqual(state["pages"], 3)
        self.assertEqual(state["lock_at"], 1000)
        self.assertEqual(state["fetched_at"], 50)

    def test_a_new_row_takes_defaults_for_other_fields(self):
        from backend.store import streams

        streams.save(self.conn, ENDPOINT, "trend", pages=2)
        state = streams.get(self.conn, ENDPOINT, "trend")
        self.assertEqual(state["pages"], 2)
        self.assertEqual(state["total"], 0)
        self.assertEqual(state["lock_at"], 0)
        self.assertEqual(state["head_id"], "")
