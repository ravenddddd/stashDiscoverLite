"""The crawl: what a job asks the box for, and what it stores."""

import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import sync_run  # noqa: E402
from backend.services import box as box_service  # noqa: E402
from backend.store import db, jobs, schema  # noqa: E402

ENDPOINT = "https://box.test/graphql"
BOXES = [{"endpoint": ENDPOINT, "api_key": "k"}]


def scene(scene_id, **overrides):
    base = {
        "id": scene_id,
        "code": "ABC-001",
        "title": "T" + scene_id,
        "release_date": "2026-01-01",
        "duration": 3600,
        "studio": {"id": "s1", "name": "Studio"},
        "images": [{"url": "https://img.test/a.jpg"}],
        "urls": [{"url": "https://page.test/1", "site": {"name": "Site"}}],
        "tags": [],
        "performers": [],
    }
    base.update(overrides)
    return base


class FakeStash:
    def __init__(self, config=None, subscribed=None):
        self._config = config or {}
        self._subscribed = subscribed or []

    def config(self):
        return self._config

    def stash_boxes(self):
        return BOXES

    def subscribed(self):
        return self._subscribed

    def graphql(self, query, variables=None):
        # The subscription service reads through the same client; rebuild the
        # box entities from the flat rows the tests set up.
        if "findPerformers" in query:
            return {"findPerformers": {"performers": self._entities("performer")}}
        if "findStudios" in query:
            return {"findStudios": {"studios": self._entities("studio")}}
        return {}

    def _entities(self, kind):
        out = {}
        for row in self._subscribed:
            if row["entity_type"] != kind:
                continue
            item = out.setdefault(
                row["local_id"],
                {"id": row["local_id"], "name": "", "stash_ids": []},
            )
            item["stash_ids"].append(
                {"endpoint": row["endpoint"], "stash_id": row["stash_id"]}
            )
        return list(out.values())

    def library_keys(self):
        return []


class Base(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        self.images = mock.patch.object(
            sync_run.images_store, "ensure", return_value={"files": {}}
        )
        self.images.start()
        self.addCleanup(self.images.stop)
        self.subs = []

    def subscribe(self, entity_type="performer", stash_id="p1", endpoint=ENDPOINT):
        self.subs.append(
            {
                "entity_type": entity_type,
                "local_id": stash_id,
                "endpoint": endpoint,
                "stash_id": stash_id,
            }
        )

    def queue_targets(self):
        boxes = sync_run._boxes({"boxes": BOXES}, None)
        sync_run.queue.targets(
            self.conn,
            {"targets": sync_run.build_targets(boxes, self.subs)},
        )

    def run_job(self, job, pages):
        return self.run_job_side_effect(job, pages)

    def run_job_side_effect(self, job, effect):
        with mock.patch.object(
            box_service, "scene_page", side_effect=effect
        ) as scene_page:
            summary = sync_run.execute_job(
                self.conn, job, sync_run._boxes({"boxes": BOXES}, None),
                100, "2025-01-01", 20, self.subs,
            )
        return summary, [call[0][1] for call in scene_page.call_args_list]


class BuildTargetsTest(unittest.TestCase):
    def test_recent_is_queued_per_group_only_when_subscribed(self):
        targets = sync_run.build_targets(
            {ENDPOINT: True},
            [
                {"entity_type": "performer", "endpoint": ENDPOINT, "stash_id": "p1"},
            ],
        )
        kinds = [(item["kind"], item["target_id"]) for item in targets]
        self.assertIn(("performer", "p1"), kinds)
        self.assertIn(("recent", "performer"), kinds)
        self.assertNotIn(("recent", "studio"), kinds)
        self.assertIn(("trending", ""), kinds)

    def test_no_subscriptions_means_no_recent_at_all(self):
        targets = sync_run.build_targets({ENDPOINT: True}, [])
        self.assertEqual([item["kind"] for item in targets], ["trending"])

    def test_a_subscription_on_another_source_does_not_queue(self):
        targets = sync_run.build_targets(
            {ENDPOINT: True},
            [
                {
                    "entity_type": "performer",
                    "endpoint": "https://other/graphql",
                    "stash_id": "p1",
                }
            ],
        )
        self.assertEqual([item["kind"] for item in targets], ["trending"])


class SceneInputTest(unittest.TestCase):
    def test_a_recent_group_carries_its_ids_and_field(self):
        performers = sync_run.scene_input(
            "recent", "performer", 1, 100, "2025-01-01", ["p1", "p2"]
        )
        self.assertEqual(
            performers["performers"],
            {"value": ["p1", "p2"], "modifier": "INCLUDES"},
        )
        self.assertIn("date", performers)
        studios = sync_run.scene_input(
            "recent", "studio", 1, 100, None, ["s1"]
        )
        self.assertEqual(studios["studios"]["value"], ["s1"])
        self.assertNotIn("date", studios)

    def test_trending_sorts_by_heat(self):
        self.assertEqual(
            sync_run.scene_input("trending", "", 1, 100, None)["sort"],
            "TRENDING",
        )


class RecentJobTest(Base):
    def test_streams_walk_the_recent_groups_and_trending(self):
        self.subscribe("performer", "p1")
        self.subscribe("studio", "s1")
        self.queue_targets()

        def short(_box, _input):
            return {"count": 1, "scenes": [scene("a")], "hasMore": False}

        summary, sent = self.run_job_side_effect(
            {"kind": "recent", "scenes_limit": 0}, short
        )
        # One request per recent group.
        self.assertEqual(len(sent), 2)
        performers = [item for item in sent if "performers" in item]
        studios = [item for item in sent if "studios" in item]
        self.assertEqual(performers[0]["performers"]["value"], ["p1"])
        self.assertEqual(studios[0]["studios"]["value"], ["s1"])
        self.assertEqual(summary["pages"], 2)

    def test_a_recent_walk_stops_at_the_window(self):
        self.subscribe("performer", "p1")
        self.queue_targets()
        old = scene("old", release_date="2020-01-01")
        summary, sent = self.run_job(
            {"kind": "recent", "scenes_limit": 0},
            [
                {"count": 1, "scenes": [old], "hasMore": True},
                {"count": 1, "scenes": [scene("t")], "hasMore": False},
            ],
        )
        # The walk stopped at the window: one page, one group.
        self.assertEqual(len(sent), 1)
        self.assertEqual(summary["pages"], 1)
        row = self.conn.execute(
            "SELECT status FROM sync_targets WHERE kind='recent'"
        ).fetchone()
        self.assertEqual(row[0], "done")


class EntityJobTest(Base):
    def test_an_entity_walk_caps_at_the_scene_limit(self):
        self.queue_targets()
        page = {"count": 100, "scenes": [scene("s%d" % i) for i in range(100)], "hasMore": True}
        summary, sent = self.run_job(
            {"kind": "entity", "scope": "{}|performer|p1".format(ENDPOINT),
             "scenes_limit": 100},
            [page],
        )
        # One page is the cap; no second request.
        self.assertEqual(len(sent), 1)
        self.assertEqual(summary["pages"], 1)
        row = self.conn.execute(
            "SELECT status FROM sync_targets WHERE kind='performer'"
        ).fetchone()
        self.assertEqual(row[0], "done")

    def test_an_entity_with_no_limit_walks_to_the_end(self):
        self.queue_targets()
        pages = [
            {"count": 100, "scenes": [scene("a%d" % i) for i in range(100)], "hasMore": True},
            {"count": 1, "scenes": [scene("b")], "hasMore": False},
        ]
        summary, sent = self.run_job(
            {"kind": "entity", "scope": "{}|performer|p1".format(ENDPOINT),
             "scenes_limit": 0},
            pages,
        )
        self.assertEqual(len(sent), 2)
        self.assertEqual(summary["pages"], 2)

    def test_an_unsubscribed_entity_can_be_walked(self):
        summary, sent = self.run_job(
            {"kind": "entity", "scope": "{}|performer|stranger".format(ENDPOINT),
             "scenes_limit": 100},
            [{"count": 1, "scenes": [scene("x")], "hasMore": False}],
        )
        self.assertEqual(summary["pages"], 1)
        self.assertEqual(sent[0]["performers"]["value"], ["stranger"])

    def test_an_entity_from_another_source_reports_an_error(self):
        summary, sent = self.run_job(
            {"kind": "entity", "scope": "https://other/graphql|performer|p1",
             "scenes_limit": 100},
            [],
        )
        self.assertEqual(sent, [])
        self.assertTrue(summary["errors"])


class TickTest(Base):
    def tick(self, config, payload=None):
        return sync_run.tick(
            self.conn,
            {"boxes": BOXES, **(payload or {})},
            self.dir,
            FakeStash(config, subscribed=self.subs),
        )

    def test_the_heartbeat_is_updated(self):
        result = self.tick({})
        self.assertEqual(result["status"], "idle")
        self.assertGreater(sync_run.jobs.heartbeat_state(self.conn)["at"], 0)

    def test_nothing_is_enqueued_while_sync_is_off(self):
        self.subscribe("performer", "p1")
        self.tick({})
        queued = self.conn.execute(
            "SELECT COUNT(*) FROM sync_jobs"
        ).fetchone()[0]
        self.assertEqual(queued, 0)

    def test_an_enabled_sync_runs_one_due_entity(self):
        self.subscribe("performer", "p1")
        with mock.patch.object(
            box_service,
            "scene_page",
            return_value={"count": 1, "scenes": [scene("a")], "hasMore": False},
        ):
            result = self.tick({"syncEnabled": True, "entityLimit": 100})
        self.assertEqual(result["status"], "done")
        self.assertEqual(result["job"]["kind"], "entity")
        self.assertEqual(result["summary"]["pages"], 1)
        # The entity is now fresh: the next tick queues nothing.
        again = self.tick({"syncEnabled": True, "freshnessMinutes": 1440})
        self.assertEqual(again["status"], "idle")
        self.assertEqual(again["enqueued"], [])

    def test_asking_for_a_stream_twice_queues_it_once(self):
        self.queue_targets()
        stash = FakeStash(subscribed=self.subs, config={})
        with mock.patch.object(
            box_service, "scene_page", return_value={"scenes": []}
        ):
            first = sync_run.refresh(
                self.conn, {"what": "recent", "force": True}, stash=stash
            )
        # The first call ran the job it queued; ask again with a job already
        # waiting and it must answer with that one, not add a second.
        jobs.enqueue(self.conn, {"kind": "recent", "scope": ""})
        second = sync_run.refresh(
            self.conn, {"what": "recent", "force": True}, stash=stash
        )
        self.assertEqual(second["reason"], "queued")
        pending = self.conn.execute(
            "SELECT COUNT(*) FROM sync_jobs WHERE status='queued' AND kind='recent'"
        ).fetchone()[0]
        self.assertEqual(pending, 1)
        self.assertIn("refreshed", first)

    def test_refreshing_runs_its_own_job_not_the_oldest(self):
        self.queue_targets()
        old = jobs.enqueue(self.conn, {"kind": "recent", "scope": ""})
        stash = FakeStash(subscribed=self.subs, config={})
        with mock.patch.object(
            box_service, "scene_page", return_value={"scenes": []}
        ):
            result = sync_run.refresh(
                self.conn, {"what": "trending", "force": True}, stash=stash
            )
        self.assertTrue(result["refreshed"])
        self.assertEqual(result["job"]["kind"], "trending")
        # The job that was already queued keeps its place.
        status = self.conn.execute(
            "SELECT status FROM sync_jobs WHERE id=?", (old["id"],)
        ).fetchone()[0]
        self.assertEqual(status, "queued")

    def test_clearing_the_queue_does_not_create_failures(self):
        jobs.enqueue(self.conn, {"kind": "recent"})
        jobs.enqueue(self.conn, {"kind": "trending", "scope": ENDPOINT})
        self.assertEqual(jobs.clear_queued(self.conn)["cleared"], 2)
        self.assertEqual(
            self.conn.execute(
                "SELECT COUNT(*) FROM sync_jobs WHERE status='error'"
            ).fetchone()[0],
            0,
        )

    def test_a_running_job_makes_the_tick_busy(self):
        jobs.enqueue(self.conn, {"kind": "recent"})
        jobs.claim_next(self.conn)
        result = self.tick({})
        self.assertEqual(result["status"], "busy")


if __name__ == "__main__":
    unittest.main()
