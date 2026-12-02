"""The performers page's backend list (`performers.list`).

`mode=local` aggregates the subscription feed's performers from the stored
scenes: the reader's followed performers that have new works in the recent
window, with the scene filters the films list uses, ordered and paged here.
"""

import datetime
import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import performers as performer_ops  # noqa: E402
from backend.store import catalog, db, schema  # noqa: E402

ENDPOINT = "https://javstash.org/graphql"
BOXES = [{"name": "JavStash", "endpoint": ENDPOINT, "api_key": "k"}]


def days_ago(days):
    return (datetime.date.today() - datetime.timedelta(days=days)).isoformat()


def days_ahead(days):
    return (datetime.date.today() + datetime.timedelta(days=days)).isoformat()


def entity(local_id, box_id, name, **overrides):
    row = {
        "id": local_id,
        "name": name,
        "image_path": "/performers/{}/image".format(local_id),
        "favorite": False,
        "scene_count": 10,
        "image_count": 3,
        "gender": "FEMALE",
        "birthdate": "1990-01-01",
        "country": "JP",
        "stash_ids": [{"endpoint": ENDPOINT, "stash_id": box_id}],
    }
    row.update(overrides)
    return row


def scene(scene_id, date, performers):
    return {
        "id": scene_id,
        "code": "ABC-" + scene_id,
        "title": "Scene " + scene_id,
        "release_date": date,
        "duration": 3600,
        "studio": None,
        "details": "",
        "images": [],
        "urls": [],
        "tags": [],
        "performers": [
            {"id": box_id, "name": box_id, "image": "", "gender": "FEMALE"}
            for box_id in performers
        ],
    }


class FakeStash:
    """The subscription query, the box list and the unreachable Stash DB."""

    def __init__(self, performers=(), config=None):
        self.performers = list(performers)
        self._config = config or {}

    def config(self):
        return self._config

    def stash_boxes(self):
        return BOXES

    def database_path(self):
        # The ownership/entity mirrors cannot be read; a seeded mirror stands.
        return ""

    def graphql(self, query, variables=None):
        if "findPerformers" in query:
            return {"findPerformers": {"performers": self.performers}}
        if "findStudios" in query:
            return {"findStudios": {"studios": []}}
        return {"findTags": {"tags": []}}


class PerformerListTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        conn = db.connect(db.db_path(self.dir))
        schema.ensure_schema(conn)
        conn.close()

    def run_op(self, payload, stash):
        conn = db.connect(db.db_path(self.dir))
        try:
            return performer_ops.list_performers(
                conn, dict(payload, endpoint=ENDPOINT), self.dir, stash=stash
            )
        finally:
            conn.close()

    def upsert(self, *scenes):
        conn = db.connect(db.db_path(self.dir))
        try:
            catalog.upsert(conn, {"endpoint": ENDPOINT, "scenes": list(scenes)})
        finally:
            conn.close()

    def test_subscribed_performers_with_new_works(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1", "p2"]),
            scene("s2", days_ago(3), ["p1"]),
            scene("s3", days_ago(2), ["p9"]),
        )
        stash = FakeStash(
            [entity("1", "p1", "Alice"), entity("2", "p2", "Bob")]
        )
        result = self.run_op({"mode": "local"}, stash)
        rows = {row["id"]: row for row in result["performers"]}
        # Both subscribed performers appear; the unsubscribed p9 does not.
        self.assertEqual(sorted(rows), ["p1", "p2"])
        self.assertEqual(rows["p1"]["scene_count"], 2)
        self.assertEqual(rows["p1"]["name"], "Alice")
        self.assertEqual(rows["p1"]["local_id"], "1")
        self.assertEqual(rows["p1"]["state"], "subscribed")
        self.assertTrue(rows["p1"]["in_library"])
        self.assertEqual(rows["p2"]["scene_count"], 1)
        self.assertEqual(result["total"], 2)

    def test_a_performer_without_new_works_is_left_out(self):
        self.upsert(scene("s1", days_ago(1), ["p1"]))
        stash = FakeStash(
            [entity("1", "p1", "Alice"), entity("2", "p2", "Bob")]
        )
        result = self.run_op({"mode": "local"}, stash)
        self.assertEqual([row["id"] for row in result["performers"]], ["p1"])

    def test_the_scene_filters_apply(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ahead(10), ["p1"]),
            scene("s3", days_ago(60), ["p1"]),
        )
        stash = FakeStash([entity("1", "p1", "Alice")])
        # Released only and inside the recent window: s2 (future) and s3
        # (before the cutoff) do not count.
        result = self.run_op({"mode": "local"}, stash)
        self.assertEqual(result["performers"][0]["scene_count"], 1)
        # Upcoming scenes count when the toolbar asks for them; the window
        # still bounds the list.
        result = self.run_op(
            {"mode": "local", "include_upcoming": True}, stash
        )
        self.assertEqual(result["performers"][0]["scene_count"], 2)

    def test_owned_scenes_are_missing_only(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p1"]),
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            catalog.replace_owned(
                conn, {"keys": ["{}:s2".format(ENDPOINT)]}
            )
        finally:
            conn.close()
        stash = FakeStash([entity("1", "p1", "Alice")])
        result = self.run_op({"mode": "local"}, stash)
        self.assertEqual(result["performers"][0]["scene_count"], 1)

    def test_search_narrows_the_library_name(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(1), ["p2"]),
        )
        stash = FakeStash(
            [entity("1", "p1", "Alice"), entity("2", "p2", "Bob")]
        )
        result = self.run_op({"mode": "local", "q": "ali"}, stash)
        self.assertEqual([row["id"] for row in result["performers"]], ["p1"])

    def test_orders_and_pages(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
            scene("s3", days_ago(3), ["p2"]),
            scene("s4", days_ago(4), ["p3"]),
            scene("s5", days_ago(5), ["p3"]),
            scene("s6", days_ago(6), ["p3"]),
        )
        stash = FakeStash(
            [
                entity("1", "p1", "Alice"),
                entity("2", "p2", "Bob"),
                entity("3", "p3", "Cara"),
            ]
        )
        # The default order is the most new works first.
        result = self.run_op({"mode": "local"}, stash)
        self.assertEqual(
            [row["id"] for row in result["performers"]], ["p3", "p2", "p1"]
        )
        self.assertEqual(result["total"], 3)
        page = self.run_op({"mode": "local", "limit": 2, "offset": 2}, stash)
        self.assertEqual([row["id"] for row in page["performers"]], ["p1"])
        self.assertEqual(page["total"], 3)
        names = self.run_op(
            {"mode": "local", "sort": "name", "direction": "asc"}, stash
        )
        self.assertEqual(
            [row["name"] for row in names["performers"]],
            ["Alice", "Bob", "Cara"],
        )

    def test_the_library_image_is_a_path_the_browser_can_load(self):
        self.upsert(scene("s1", days_ago(1), ["p1"]))
        stash = FakeStash(
            [
                entity(
                    "1",
                    "p1",
                    "Alice",
                    image_path="http://127.0.0.1:9997/performer/1/image?t=1",
                )
            ]
        )
        result = self.run_op({"mode": "local"}, stash)
        self.assertEqual(
            result["performers"][0]["image"], "/performer/1/image?t=1"
        )

    def test_unknown_mode_is_an_error(self):
        with self.assertRaises(ValueError):
            self.run_op({"mode": "co"}, FakeStash())

    def test_no_subscriptions_answers_empty(self):
        self.upsert(scene("s1", days_ago(1), ["p1"]))
        result = self.run_op({"mode": "local"}, FakeStash())
        self.assertEqual(result["performers"], [])
        self.assertEqual(result["total"], 0)


if __name__ == "__main__":
    unittest.main()
