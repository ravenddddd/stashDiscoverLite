"""The performers page's backend list (`performers.list`).

`mode=local` aggregates the subscription feed's performers from the stored
scenes: the reader's followed performers that have new works in the recent
window, with the scene filters the scenes list uses, ordered and paged here.
"""

import datetime
import json
import pathlib
import sqlite3
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.ops import performers as performer_ops  # noqa: E402
from backend.services import subscriptions  # noqa: E402
from backend.store import catalog, db, schema, trend  # noqa: E402
from backend.store.mirrors import owned as owned_store  # noqa: E402

from .store_call import call as store_call  # noqa: E402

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


def scene(scene_id, date, performers, images=None):
    images = images or {}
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
            {
                "id": box_id,
                "name": box_id,
                "image": images.get(box_id, ""),
                "gender": "FEMALE",
            }
            for box_id in performers
        ],
    }


def write_stash_performers(path, links):
    """A Stash-shaped database: performers and their stash-box links.

    `links` is `(local_id, favorite, endpoint, stash_id)` per row; the same
    local performer may carry several source links.
    """
    conn = sqlite3.connect(path)
    conn.execute(
        "CREATE TABLE performers (id INTEGER PRIMARY KEY,"
        " favorite BOOLEAN NOT NULL DEFAULT 0)"
    )
    conn.execute(
        "CREATE TABLE performer_stash_ids (performer_id INTEGER,"
        " endpoint TEXT, stash_id TEXT)"
    )
    conn.executemany(
        "INSERT INTO performers VALUES (?, ?)",
        sorted(
            {
                (local_id, 1 if favorite else 0)
                for local_id, favorite, _, _ in links
            }
        ),
    )
    conn.executemany(
        "INSERT INTO performer_stash_ids VALUES (?, ?, ?)",
        [(local_id, endpoint, stash_id) for local_id, _, endpoint, stash_id in links],
    )
    conn.commit()
    conn.close()


class FakeStash:
    """The subscription query, the box list and the unreachable Stash DB."""

    def __init__(self, performers=(), config=None, db_path=""):
        self.performers = list(performers)
        self._config = config or {}
        self._db_path = db_path

    def config(self):
        return self._config

    def stash_boxes(self):
        return BOXES

    def database_path(self):
        return self._db_path

    def graphql(self, query, variables=None):
        if "findPerformers" in query:
            return {"findPerformers": {"performers": self.performers}}
        if "findStudios" in query:
            return {"findStudios": {"studios": []}}
        return {"findTags": {"tags": []}}


class LinkedPerformersTest(unittest.TestCase):
    def stash(self):
        return FakeStash([
            {
                "id": 1,
                "name": "A",
                "image_path": "/a.jpg",
                "favorite": True,
                "scene_count": 3,
                "gender": "FEMALE",
                "birthdate": "1990-01-01",
                "country": "JP",
                "custom_fields": {subscriptions.STATE_FIELD: "subscribed"},
                "stash_ids": [
                    {"endpoint": ENDPOINT.upper(), "stash_id": "P1"},
                    {"endpoint": "https://other/graphql", "stash_id": "o1"},
                ],
            },
            {
                "id": 2,
                "name": "B",
                # The mirror lowercases the field's value; a case variant is
                # still the state.
                "custom_fields": {subscriptions.STATE_FIELD: "Subscribed"},
                "stash_ids": [
                    {"endpoint": "https://other/graphql", "stash_id": "o2"}
                ],
            },
            {
                "id": 3,
                "name": "C",
                # A value Stash's editor let through is not a state.
                "custom_fields": {subscriptions.STATE_FIELD: "maybe"},
                "stash_ids": [
                    {"endpoint": "https://other/graphql", "stash_id": "o3"}
                ],
            },
            {"id": 4, "name": "D", "stash_ids": []},
        ])

    def test_every_link_carries_the_record_state_and_fields(self):
        rows = subscriptions.linked_performers(self.stash())

        self.assertEqual(
            [row["stash_id"] for row in rows], ["p1", "o1", "o2", "o3"]
        )
        first = rows[0]
        self.assertEqual(first["state"], "subscribed")
        self.assertTrue(first["favorite"])
        self.assertEqual(first["image"], "/a.jpg")
        self.assertEqual(first["scene_count"], 3)
        self.assertEqual(first["gender"], "FEMALE")
        self.assertEqual(first["birth_date"], "1990-01-01")
        self.assertEqual(first["country"], "JP")
        self.assertEqual(rows[2]["state"], "subscribed")
        self.assertIsNone(rows[3]["state"])

    def test_an_endpoint_list_narrows_the_links(self):
        rows = subscriptions.linked_performers(
            self.stash(), [ENDPOINT.upper()]
        )
        self.assertEqual([row["endpoint"] for row in rows], [ENDPOINT])

    def test_the_op_answers_the_same_rows(self):
        result = performer_ops.linked(None, {}, None, stash=self.stash())
        self.assertEqual(
            [row["stash_id"] for row in result["performers"]],
            ["p1", "o1", "o2", "o3"],
        )

    def test_the_op_requires_a_stash_connection(self):
        with self.assertRaises(ValueError):
            performer_ops.linked(None, {}, None, stash=None)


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

    def run_scenes(self, payload, stash):
        conn = db.connect(db.db_path(self.dir))
        try:
            return performer_ops.performer_scenes(
                conn, dict(payload, endpoint=ENDPOINT), self.dir, stash=stash
            )
        finally:
            conn.close()

    def test_an_unchanged_database_is_not_rescanned_for_links(self):
        from unittest import mock

        from backend.ops import links as link_ops

        path = pathlib.Path(self.dir) / "stash-go.sqlite"
        write_stash_performers(path, [("2", True, ENDPOINT, "p2")])
        stash = FakeStash(db_path=str(path))
        with mock.patch.object(
            link_ops, "_rows", wraps=link_ops._rows
        ) as scan:
            first = store_call(
                self.dir, link_ops.refresh, None, self.dir, stash=stash
            )
            second = store_call(
                self.dir, link_ops.refresh, None, self.dir, stash=stash
            )
        self.assertEqual(scan.call_count, 1)
        self.assertTrue(first["refreshed"])
        self.assertTrue(first["changed"])
        self.assertTrue(second["refreshed"])
        self.assertFalse(second["changed"])
        self.assertEqual(second["count"], 1)

    def upsert(self, *scenes):
        return store_call(
            self.dir,
            catalog.upsert,
            {"endpoint": ENDPOINT, "scenes": list(scenes)},
            self.dir,
        )

    def set_profile(self, box_id, **fields):
        """Write one performer's stored profile, as a crawl would."""
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "UPDATE box_performers SET profile_json=?"
                " WHERE endpoint=? AND box_performer_id=?",
                (json.dumps(fields), ENDPOINT, box_id),
            )
            conn.commit()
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

    def test_the_local_list_does_not_reask_for_its_own_portraits(self):
        # `mode=local` reads the subscription feed's rows, whose `image` is
        # already the library portrait. A second lookup would return the same
        # path, so the page pays no extra round trip.
        self.upsert(scene("s1", days_ago(1), ["p1"]))
        stash = FakeStash([entity("1", "p1", "Alice")])
        result = self.run_op({"mode": "local"}, stash)
        row = result["performers"][0]
        self.assertEqual(row["image"], "/performers/1/image")
        self.assertNotIn("local_image", row)

    def test_the_library_portrait_rides_on_a_source_row(self):
        stash = FakeStash([entity("1", "p1", "Alice")])
        rows = [{"local_id": "1", "image": "https://box.test/alice.jpg"}]
        performer_ops._attach_local_images(stash, rows)
        self.assertEqual(rows[0]["local_image"], "/performers/1/image")

    def test_the_default_silhouette_does_not_replace_a_source_portrait(self):
        # Stash answers an image-less performer with `default=true`, which is
        # its generic silhouette; the source portrait is the better picture.
        stash = FakeStash([
            entity(
                "1",
                "p1",
                "Alice",
                image_path="/performer/1/image?t=5&default=true",
            )
        ])
        rows = [{"local_id": "1", "image": "https://box.test/alice.jpg"}]
        performer_ops._attach_local_images(stash, rows)
        self.assertNotIn("local_image", rows[0])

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
        released = {
            "released": {"value": ["released"], "modifier": "INCLUDES"}
        }
        result = self.run_op(
            {"mode": "local", "criteria": released}, stash
        )
        self.assertEqual(result["performers"][0]["scene_count"], 1)
        # Upcoming scenes count when the criterion asks for them; the window
        # still bounds the list.
        both = {
            "released": {
                "value": ["released", "upcoming"],
                "modifier": "INCLUDES",
            }
        }
        result = self.run_op({"mode": "local", "criteria": both}, stash)
        self.assertEqual(result["performers"][0]["scene_count"], 2)

    def test_owned_scenes_are_missing_only(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p1"]),
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            owned_store.refresh_owned(
                conn, {"{}:s2".format(ENDPOINT): ""}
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

    def test_co_stars_of_subscribed_performers(self):
        self.upsert(
            scene("s1", days_ago(10), ["p1", "p2"]),
            scene("s2", days_ago(9), ["p1", "p2", "p3"]),
            scene("s3", days_ago(8), ["p3", "p4"]),
            scene("s4", days_ago(7), ["p1"]),
        )
        path = pathlib.Path(self.dir) / "stash-go.sqlite"
        write_stash_performers(path, [("1", False, ENDPOINT, "p2")])
        stash = FakeStash(
            [entity("1", "p1", "Alice")],
            db_path=str(path),
        )
        remote = {
            "library": {"value": ["remote"], "modifier": "INCLUDES"}
        }
        result = self.run_op({"mode": "co", "criteria": remote}, stash)
        # p2 is in the library, so a remote-only set excludes it; p3 co-stars
        # with p1 once; p4 never shares a scene with a subscribed performer.
        self.assertEqual([row["id"] for row in result["performers"]], ["p3"])
        row = result["performers"][0]
        self.assertEqual(row["scene_count"], 1)
        self.assertEqual(
            row["co_with"],
            [
                {
                    "id": "p1",
                    "name": "Alice",
                    "count": 1,
                    "image": "/performers/1/image",
                    "local_id": "1",
                }
            ],
        )
        self.assertFalse(row["in_library"])

    def test_a_scene_shared_with_two_followed_performers_counts_once(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1", "p2", "p3"]),
            scene("s2", days_ago(2), ["p1", "p2"]),
        )
        stash = FakeStash(
            [entity("1", "p1", "Alice"), entity("3", "p3", "Carol")]
        )
        result = self.run_op({"mode": "co"}, stash)
        row = {entry["id"]: entry for entry in result["performers"]}["p2"]
        # Two scenes shared with anyone, even though the pair detail sees
        # three (Alice twice, Carol once).
        self.assertEqual(row["scene_count"], 2)
        self.assertEqual(
            row["co_with"],
            [
                {
                    "id": "p1",
                    "name": "Alice",
                    "count": 2,
                    "image": "/performers/1/image",
                    "local_id": "1",
                },
                {
                    "id": "p3",
                    "name": "Carol",
                    "count": 1,
                    "image": "/performers/3/image",
                    "local_id": "3",
                },
            ],
        )

    def test_library_co_stars_appear_when_asked(self):
        self.upsert(
            scene("s1", days_ago(10), ["p1", "p2"]),
            scene("s2", days_ago(9), ["p1", "p2"]),
        )
        path = pathlib.Path(self.dir) / "stash-go.sqlite"
        write_stash_performers(path, [("2", True, ENDPOINT, "p2")])
        stash = FakeStash([entity("1", "p1", "Alice")], db_path=str(path))
        result = self.run_op({"mode": "co"}, stash)
        row = result["performers"][0]
        self.assertEqual(row["id"], "p2")
        self.assertEqual(row["scene_count"], 2)
        self.assertTrue(row["in_library"])
        self.assertTrue(row["favorite"])
        self.assertEqual(row["local_id"], "2")

    def test_co_stars_follow_the_released_filter(self):
        self.upsert(
            scene("s1", days_ago(10), ["p1", "p2"]),
            scene("s2", days_ahead(10), ["p1", "p3"]),
        )
        stash = FakeStash([entity("1", "p1", "Alice")])
        released = {
            "released": {"value": ["released"], "modifier": "INCLUDES"}
        }
        result = self.run_op({"mode": "co", "criteria": released}, stash)
        self.assertEqual([row["id"] for row in result["performers"]], ["p2"])
        both = {
            "released": {
                "value": ["released", "upcoming"],
                "modifier": "INCLUDES",
            }
        }
        upcoming = self.run_op(
            {"mode": "co", "criteria": both}, stash
        )
        self.assertEqual(
            sorted(row["id"] for row in upcoming["performers"]),
            ["p2", "p3"],
        )

    def test_co_stars_order_and_page(self):
        self.upsert(
            scene("s1", days_ago(10), ["p1", "p2"]),
            scene("s2", days_ago(9), ["p1", "p2"]),
            scene("s3", days_ago(8), ["p1", "p3"]),
        )
        stash = FakeStash([entity("1", "p1", "Alice")])
        result = self.run_op({"mode": "co", "limit": 1}, stash)
        self.assertEqual(result["total"], 2)
        self.assertEqual(result["performers"][0]["id"], "p2")
        page = self.run_op({"mode": "co", "limit": 1, "offset": 1}, stash)
        self.assertEqual(page["performers"][0]["id"], "p3")
        named = self.run_op(
            {"mode": "co", "sort": "name", "direction": "asc"}, stash
        )
        # p2/p3 are the source names the box performer rows carry.
        self.assertEqual(
            [row["name"] for row in named["performers"]], ["p2", "p3"]
        )

    def test_a_relative_source_image_gets_the_source_host(self):
        self.upsert(
            scene(
                "s1",
                days_ago(10),
                ["p1", "p2"],
                {"p2": "/images/two.jpg"},
            )
        )
        stash = FakeStash([entity("1", "p1", "Alice")])
        result = self.run_op({"mode": "co"}, stash)
        self.assertEqual(
            result["performers"][0]["image"],
            "https://javstash.org/images/two.jpg",
        )

    def test_co_starred_scenes_are_shared_and_missing(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1", "p2"]),
            scene("s2", days_ago(2), ["p1"]),
            scene("s3", days_ago(3), ["p1", "p3"]),
            scene("s4", days_ago(4), ["p1", "p2"]),
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            owned_store.refresh_owned(conn, {"{}:s4".format(ENDPOINT): ""})
        finally:
            conn.close()
        # p2 is followed; p3 is not. s4 is shared but the library owns it.
        stash = FakeStash([entity("2", "p2", "Bob")])
        result = self.run_scenes({"performer_id": "p1"}, stash)
        self.assertEqual(result["count"], 1)
        self.assertEqual([row["id"] for row in result["scenes"]], ["s1"])

    def test_co_starred_scenes_read_the_scene_criteria(self):
        # The tab sends the same released/scene-state criteria the lists do.
        self.upsert(
            scene("s1", days_ago(1), ["p1", "p2"]),
            scene("s2", days_ahead(3), ["p1", "p2"]),
            scene("s3", days_ago(2), ["p1", "p2"]),
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "INSERT INTO decisions(kind, key, created_at)"
                " VALUES('wanted', ?, 0)",
                ("{}:s3".format(ENDPOINT),),
            )
            conn.commit()
        finally:
            conn.close()
        stash = FakeStash([entity("2", "p2", "Bob")])
        released = self.run_scenes(
            {
                "performer_id": "p1",
                "criteria": {
                    "released": {
                        "value": ["released"],
                        "modifier": "INCLUDES",
                    },
                    "scene_state": {
                        "value": ["normal"],
                        "modifier": "INCLUDES",
                    },
                },
            },
            stash,
        )
        self.assertEqual([row["id"] for row in released["scenes"]], ["s1"])
        wanted = self.run_scenes(
            {
                "performer_id": "p1",
                "criteria": {
                    "released": {
                        "value": ["released", "upcoming"],
                        "modifier": "INCLUDES",
                    },
                    "scene_state": {
                        "value": ["wanted"],
                        "modifier": "INCLUDES",
                    },
                },
            },
            stash,
        )
        self.assertEqual([row["id"] for row in wanted["scenes"]], ["s3"])

    def test_a_performer_without_a_followed_partner_has_no_co_starred_scenes(
        self,
    ):
        self.upsert(scene("s1", days_ago(1), ["p1", "p2"]))
        result = self.run_scenes({"performer_id": "p1"}, FakeStash())
        self.assertEqual(result["count"], 0)
        self.assertEqual(result["scenes"], [])

    def test_hot_ranks_the_ranking_by_coverage(self):
        self.upsert(
            scene("s1", days_ago(10), ["p1"]),
            scene("s2", days_ago(9), ["p1", "p2"]),
            scene("s3", days_ago(8), ["p2", "p3"]),
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            trend.replace(
                conn,
                ENDPOINT,
                [("s1", 1), ("s2", 2), ("s3", 3)],
            )
            conn.execute(
                "UPDATE box_performers SET image=?"
                " WHERE endpoint=? AND box_performer_id='p1'",
                ("https://img.example/p1.jpg", ENDPOINT),
            )
            conn.execute(
                "INSERT INTO image_files(source_url, rel_path, status)"
                " VALUES(?, ?, 'ok')",
                ("https://img.example/p1.jpg", "cache/p1.jpg"),
            )
            conn.commit()
        finally:
            conn.close()
        stash = FakeStash()
        result = self.run_op({"mode": "hot"}, stash)
        rows = result["performers"]
        self.assertEqual([row["id"] for row in rows], ["p1", "p2", "p3"])
        self.assertEqual([row["rank"] for row in rows], [1, 2, 3])
        self.assertEqual([row["scene_count"] for row in rows], [2, 2, 1])
        # The cached file travels with the ranking, so the card can use it
        # instead of asking the source CDN again.
        self.assertEqual(rows[0]["image"], "https://img.example/p1.jpg")
        self.assertEqual(rows[0]["image_local"], "cache/p1.jpg")
        # The rank is the ranking's place, not the sorted position.
        names = self.run_op(
            {"mode": "hot", "sort": "name", "direction": "asc"}, stash
        )
        by_id = {row["id"]: row["rank"] for row in names["performers"]}
        self.assertEqual(by_id, {"p1": 1, "p2": 2, "p3": 3})
        page = self.run_op({"mode": "hot", "limit": 1, "offset": 1}, stash)
        self.assertEqual(page["performers"][0]["id"], "p2")
        self.assertEqual(page["total"], 3)

    def test_hot_excludes_library_performers_unless_asked(self):
        self.upsert(
            scene("s1", days_ago(10), ["p1", "p2"]),
            scene("s2", days_ago(9), ["p2"]),
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            trend.replace(conn, ENDPOINT, [("s1", 1), ("s2", 2)])
        finally:
            conn.close()
        path = pathlib.Path(self.dir) / "stash-go.sqlite"
        write_stash_performers(path, [("2", True, ENDPOINT, "p2")])
        stash = FakeStash(db_path=str(path))
        remote = {
            "library": {"value": ["remote"], "modifier": "INCLUDES"}
        }
        result = self.run_op({"mode": "hot", "criteria": remote}, stash)
        self.assertEqual([row["id"] for row in result["performers"]], ["p1"])
        both = {
            "library": {
                "value": ["local", "remote"],
                "modifier": "INCLUDES",
            }
        }
        all_rows = self.run_op({"mode": "hot", "criteria": both}, stash)
        by_id = {row["id"]: row for row in all_rows["performers"]}
        self.assertEqual(set(by_id), {"p1", "p2"})
        self.assertTrue(by_id["p2"]["in_library"])
        self.assertTrue(by_id["p2"]["favorite"])
        # The excluded row does not take a rank with it.
        self.assertEqual(by_id["p2"]["rank"], 1)

    def test_cached_performers_by_stored_scene_count(self):
        self.upsert(
            scene("s1", days_ago(10), ["p1", "p2"]),
            scene("s2", days_ago(9), ["p2"]),
            scene("s3", days_ago(8), ["p1"]),
        )
        result = self.run_op({"mode": "cached"}, FakeStash())
        rows = result["performers"]
        self.assertEqual([row["id"] for row in rows], ["p1", "p2"])
        self.assertEqual([row["scene_count"] for row in rows], [2, 2])
        self.assertEqual(rows[0]["newest"], days_ago(8))
        # The search narrows the name, and paging slices the ordered list.
        self.assertEqual(
            self.run_op({"mode": "cached", "q": "p2"}, FakeStash())[
                "performers"
            ][0]["id"],
            "p2",
        )
        page = self.run_op({"mode": "cached", "limit": 1}, FakeStash())
        self.assertEqual(page["total"], 2)

    def test_the_cached_list_carries_aliases_for_the_alias_criterion(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "UPDATE box_performers SET aliases_json='[\"Ali\"]'"
                " WHERE endpoint=? AND box_performer_id='p1'",
                (ENDPOINT,),
            )
            conn.commit()
        finally:
            conn.close()

        rows = self.run_op({"mode": "cached"}, FakeStash())["performers"]
        by_id = {row["id"]: row for row in rows}
        self.assertEqual(by_id["p1"]["aliases"], ["Ali"])
        # The free-text search reads the same aliases the criterion does.
        searched = self.run_op(
            {"mode": "cached", "q": "ali"}, FakeStash()
        )["performers"]
        self.assertEqual([row["id"] for row in searched], ["p1"])

        # The criterion reads the same field the row now carries.
        result = self.run_op(
            {
                "mode": "cached",
                "criteria": {
                    "aliases": {"value": "ali", "modifier": "INCLUDES"}
                },
            },
            FakeStash(),
        )
        self.assertEqual([row["id"] for row in result["performers"]], ["p1"])

    def test_cached_rows_resolve_a_relative_source_image(self):
        self.upsert(scene("s1", days_ago(1), ["p1"]))
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "UPDATE box_performers SET image='/images/p1.jpg'"
                " WHERE endpoint=? AND box_performer_id='p1'",
                (ENDPOINT,),
            )
            conn.commit()
        finally:
            conn.close()
        result = self.run_op({"mode": "cached"}, FakeStash())
        self.assertEqual(
            result["performers"][0]["image"],
            "https://javstash.org/images/p1.jpg",
        )

    def test_one_performer_by_id(self):
        self.upsert(scene("s1", days_ago(1), ["p1"]))
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "UPDATE box_performers SET image='/images/p1.jpg',"
                " gender='FEMALE', birth_date='1990-01-01', country='JP'"
                " WHERE endpoint=? AND box_performer_id='p1'",
                (ENDPOINT,),
            )
            conn.commit()
        finally:
            conn.close()
        path = pathlib.Path(self.dir) / "stash-go.sqlite"
        write_stash_performers(path, [("7", True, ENDPOINT, "p1")])
        result = self.run_op(
            {"mode": "row", "id": "p1"}, FakeStash(db_path=str(path))
        )
        self.assertEqual(result["total"], 1)
        row = result["performers"][0]
        self.assertEqual(row["id"], "p1")
        self.assertEqual(row["local_id"], "7")
        self.assertTrue(row["in_library"])
        self.assertTrue(row["favorite"])
        self.assertEqual(row["image"], "https://javstash.org/images/p1.jpg")
        self.assertEqual(row["gender"], "FEMALE")

    def test_a_row_the_store_has_never_seen_is_empty(self):
        result = self.run_op({"mode": "row", "id": "nope"}, FakeStash())
        self.assertEqual(result["performers"], [])
        self.assertEqual(result["total"], 0)

    def test_the_gender_filter_narrows_before_paging(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
            scene("s3", days_ago(3), ["p3"]),
        )
        stash = FakeStash(
            [
                entity("1", "p1", "Alice", gender="FEMALE"),
                entity("2", "p2", "Bob", gender="MALE"),
                entity("3", "p3", "Cat", gender="NON_BINARY"),
            ]
        )
        result = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "gender": {"value": ["FEMALE"], "modifier": "INCLUDES"}
                },
            },
            stash,
        )
        self.assertEqual([row["id"] for row in result["performers"]], ["p1"])
        # The total is the filtered list's, so page 2 is genuinely empty.
        self.assertEqual(result["total"], 1)
        page = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "gender": {"value": ["FEMALE"], "modifier": "INCLUDES"}
                },
                "limit": 1,
                "offset": 1,
            },
            stash,
        )
        self.assertEqual(page["performers"], [])

    def test_a_gender_criterion_can_ask_for_the_empty_value(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        stash = FakeStash(
            [
                entity("1", "p1", "Alice", gender=""),
                entity("2", "p2", "Bob", gender="MALE"),
            ]
        )
        narrowed = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "gender": {"value": ["MALE"], "modifier": "INCLUDES"}
                },
            },
            stash,
        )
        self.assertEqual([row["id"] for row in narrowed["performers"]], ["p2"])
        unknown = self.run_op(
            {
                "mode": "local",
                "criteria": {"gender": {"modifier": "IS_NULL"}},
            },
            stash,
        )
        self.assertEqual([row["id"] for row in unknown["performers"]], ["p1"])

    def test_the_hot_ranks_stay_with_the_rows_when_filtered(self):
        self.upsert(
            scene("s1", days_ago(10), ["p1"]),
            scene("s2", days_ago(9), ["p2"]),
            scene("s3", days_ago(8), ["p3"]),
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            trend.replace(conn, ENDPOINT, [("s1", 1), ("s2", 2), ("s3", 3)])
            conn.execute(
                "UPDATE box_performers SET gender='MALE'"
                " WHERE endpoint=? AND box_performer_id='p2'",
                (ENDPOINT,),
            )
            conn.commit()
        finally:
            conn.close()
        result = self.run_op(
            {
                "mode": "hot",
                "criteria": {
                    "gender": {"value": ["FEMALE"], "modifier": "INCLUDES"}
                },
            },
            FakeStash(),
        )
        self.assertEqual([row["id"] for row in result["performers"]], ["p1", "p3"])
        # The rank is the ranking's place, not the filtered list's position.
        self.assertEqual([row["rank"] for row in result["performers"]], [1, 3])

    def test_the_filter_dialog_narrows_by_name_and_country(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        stash = FakeStash(
            [
                entity("1", "p1", "Alice", country="JP"),
                entity("2", "p2", "Bob", country="US"),
            ]
        )
        by_name = self.run_op(
            {
                "mode": "local",
                "criteria": {"name": {"value": "ali", "modifier": "INCLUDES"}},
            },
            stash,
        )
        self.assertEqual([row["id"] for row in by_name["performers"]], ["p1"])
        by_country = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "country": {"value": "US", "modifier": "EQUALS"}
                },
            },
            stash,
        )
        self.assertEqual(
            [row["id"] for row in by_country["performers"]], ["p2"]
        )

    def test_the_work_count_criterion_reads_the_catalog_total(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1", "p2"]),
            scene("s2", days_ago(2), ["p1"]),
            # Outside the recent window: it still counts as a work.
            scene("s3", days_ago(60), ["p1"]),
        )
        stash = FakeStash(
            [entity("1", "p1", "Alice"), entity("2", "p2", "Bob")]
        )
        result = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "scene_count": {"value": 2, "modifier": "GREATER_THAN"}
                },
            },
            stash,
        )
        self.assertEqual([row["id"] for row in result["performers"]], ["p1"])

    def test_the_birthdate_criterion(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        stash = FakeStash(
            [
                entity("1", "p1", "Alice", birthdate="1990-01-01"),
                entity("2", "p2", "Bob", birthdate="2000-01-01"),
            ]
        )
        result = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "birthdate": {
                        "value": "1995-01-01",
                        "value2": "2005-01-01",
                        "modifier": "BETWEEN",
                    }
                },
            },
            stash,
        )
        self.assertEqual([row["id"] for row in result["performers"]], ["p2"])

    def test_the_alias_criterion(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        stash = FakeStash(
            [
                entity("1", "p1", "Alice", alias_list=["Ali", "Ally"]),
                entity("2", "p2", "Bob"),
            ]
        )
        result = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "aliases": {"value": "ali", "modifier": "INCLUDES"}
                },
            },
            stash,
        )
        self.assertEqual([row["id"] for row in result["performers"]], ["p1"])

    def test_the_birth_year_and_age_criteria(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        stash = FakeStash(
            [
                entity("1", "p1", "Alice", birthdate="1990-06-01"),
                entity("2", "p2", "Bob", birthdate="2000-06-01"),
            ]
        )
        by_year = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "birth_year": {"value": 1990, "modifier": "EQUALS"}
                },
            },
            stash,
        )
        self.assertEqual([row["id"] for row in by_year["performers"]], ["p1"])
        older = self.run_op(
            {
                "mode": "local",
                "criteria": {"age": {"value": 30, "modifier": "GREATER_THAN"}},
            },
            stash,
        )
        self.assertEqual([row["id"] for row in older["performers"]], ["p1"])

    def test_birth_year_and_age_treat_missing_dates_as_null(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        stash = FakeStash(
            [
                entity("1", "p1", "Alice", birthdate="1990-06-01"),
                entity("2", "p2", "Bob", birthdate=""),
            ]
        )
        for name in ("birth_year", "age"):
            with self.subTest(name=name):
                missing = self.run_op(
                    {
                        "mode": "local",
                        "criteria": {name: {"modifier": "IS_NULL"}},
                    },
                    stash,
                )
                self.assertEqual(
                    [row["id"] for row in missing["performers"]], ["p2"]
                )
                present = self.run_op(
                    {
                        "mode": "local",
                        "criteria": {name: {"modifier": "NOT_NULL"}},
                    },
                    stash,
                )
                self.assertEqual(
                    [row["id"] for row in present["performers"]], ["p1"]
                )

    def test_the_favorite_criterion(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        path = pathlib.Path(self.dir) / "stash-go.sqlite"
        write_stash_performers(path, [("1", True, ENDPOINT, "p1")])
        result = self.run_op(
            {
                "mode": "cached",
                "criteria": {
                    "filter_favorites": {"value": "true", "modifier": "EQUALS"}
                },
            },
            FakeStash(db_path=str(path)),
        )
        self.assertEqual([row["id"] for row in result["performers"]], ["p1"])

    def test_the_stash_id_criterion(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        stash = FakeStash(
            [entity("1", "p1", "Alice"), entity("2", "p2", "Bob")]
        )
        result = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "stash_id": {"value": "p2", "modifier": "EQUALS"}
                },
            },
            stash,
        )
        self.assertEqual([row["id"] for row in result["performers"]], ["p2"])

    def test_the_status_criterion_reads_the_local_state(self):
        self.upsert(scene("s1", days_ago(1), ["p1"]))
        stash = FakeStash([entity("1", "p1", "Alice")])
        subscribed = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "status": {"value": ["subscribed"], "modifier": "EQUALS"}
                },
            },
            stash,
        )
        self.assertEqual(
            [row["id"] for row in subscribed["performers"]], ["p1"]
        )
        ignored = self.run_op(
            {
                "mode": "local",
                "criteria": {
                    "status": {"value": ["ignored"], "modifier": "EQUALS"}
                },
            },
            stash,
        )
        self.assertEqual(ignored["performers"], [])

    def test_the_other_lists_carry_the_subscribed_state(self):
        # The follow lists know a performer is subscribed by construction; the
        # catalog reads the same mirror, so its cards can show the mark too.
        self.upsert(scene("s1", days_ago(1), ["p1"]))
        path = pathlib.Path(self.dir) / "stash-go.sqlite"
        conn = sqlite3.connect(path)
        conn.executescript(
            "CREATE TABLE performers (id INTEGER PRIMARY KEY, name TEXT,"
            " favorite BOOLEAN NOT NULL DEFAULT 0);"
            "CREATE TABLE performer_custom_fields"
            " (performer_id INTEGER, field TEXT, value TEXT);"
            "CREATE TABLE performer_stash_ids"
            " (performer_id INTEGER, endpoint TEXT, stash_id TEXT);"
            # The state read covers all three kinds in one pass; the other two
            # exist, empty, as they do in a real Stash database.
            "CREATE TABLE studios (id INTEGER PRIMARY KEY, name TEXT);"
            "CREATE TABLE studio_custom_fields"
            " (studio_id INTEGER, field TEXT, value TEXT);"
            "CREATE TABLE studio_stash_ids"
            " (studio_id INTEGER, endpoint TEXT, stash_id TEXT);"
            "CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT);"
            "CREATE TABLE tag_custom_fields"
            " (tag_id INTEGER, field TEXT, value TEXT);"
            "CREATE TABLE tag_stash_ids"
            " (tag_id INTEGER, endpoint TEXT, stash_id TEXT);"
        )
        conn.execute("INSERT INTO performers VALUES (1, 'Alice', 0)")
        conn.execute(
            "INSERT INTO performer_custom_fields VALUES (?, ?, ?)",
            (1, "plugin.stashDiscoverLite.state", "subscribed"),
        )
        conn.execute(
            "INSERT INTO performer_stash_ids VALUES (?, ?, ?)",
            (1, ENDPOINT, "p1"),
        )
        conn.commit()
        conn.close()
        result = self.run_op({"mode": "cached"}, FakeStash(db_path=str(path)))
        self.assertEqual(result["performers"][0]["state"], "subscribed")

    def test_the_source_profile_criteria(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
        )
        self.set_profile(
            "p1",
            ethnicity="ASIAN",
            hair_color="BLACK",
            eye_color="BROWN",
            height=156,
            band_size=86,
            cup_size="D",
            waist_size=58,
            hip_size=85,
            breast_type="NATURAL",
            career_start_year=2010,
            career_end_year=2015,
            disambiguation="the one",
            tattoos=[{"location": "arm", "description": "x"}],
            piercings=[],
        )
        self.set_profile("p2", death_date="2020-05-01")

        def ids(criteria):
            result = self.run_op(
                {
                    "mode": "cached",
                    "criteria": criteria,
                },
                FakeStash(),
            )
            return [row["id"] for row in result["performers"]]

        # The enum spelling is stored title-cased, as native Stash stores it.
        self.assertEqual(
            ids({"ethnicity": {"value": "Asian", "modifier": "EQUALS"}}),
            ["p1"],
        )
        self.assertEqual(
            ids({"height_cm": {"value": 150, "modifier": "GREATER_THAN"}}),
            ["p1"],
        )
        # The composition is native's: band+cup-waist-hip, and body mods
        # joined as "location, description".
        self.assertEqual(
            ids({"measurements": {"value": "86D-58-85", "modifier": "EQUALS"}}),
            ["p1"],
        )
        self.assertEqual(
            ids({"tattoos": {"value": "arm", "modifier": "INCLUDES"}}),
            ["p1"],
        )
        self.assertEqual(
            ids({"fake_tits": {"value": "Natural", "modifier": "EQUALS"}}),
            ["p1"],
        )
        self.assertEqual(
            ids({
                "career_start": {
                    "value": "2005-01-01",
                    "value2": "2012-12-31",
                    "modifier": "BETWEEN",
                }
            }),
            ["p1"],
        )
        self.assertEqual(
            ids({"disambiguation": {"value": "one", "modifier": "INCLUDES"}}),
            ["p1"],
        )
        self.assertEqual(
            ids({"death_date": {"modifier": "NOT_NULL"}}),
            ["p2"],
        )
        self.assertEqual(
            ids({"death_year": {"value": 2020, "modifier": "EQUALS"}}),
            ["p2"],
        )
        self.assertEqual(
            ids({"piercings": {"modifier": "IS_NULL"}}),
            ["p1", "p2"],
        )
        # The filter's own fields do not leak into the card answer.
        result = self.run_op(
            {
                "mode": "cached",
                "criteria": {"height_cm": {"value": 1, "modifier": "GREATER_THAN"}},
            },
            FakeStash(),
        )
        self.assertNotIn("ethnicity", result["performers"][0])

    def test_the_released_criterion_chooses_the_window(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ahead(5), ["p2"]),
            scene("s3", "", ["p3"]),
        )

        def ids(values):
            result = self.run_op(
                {
                    "mode": "cached",
                    "criteria": {
                        "released": {
                            "value": values,
                            "modifier": "INCLUDES",
                        }
                    },
                },
                FakeStash(),
            )
            return [row["id"] for row in result["performers"]]

        self.assertEqual(ids(["released"]), ["p1"])
        # A row with no date is not released yet, so it is upcoming too.
        self.assertEqual(sorted(ids(["upcoming"])), ["p2", "p3"])
        self.assertEqual(sorted(ids(["released", "upcoming"])), ["p1", "p2", "p3"])

    def test_the_scene_state_criterion_chooses_a_union(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
            scene("s3", days_ago(3), ["p3"]),
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.executemany(
                "INSERT INTO decisions(kind, key, created_at) VALUES(?, ?, ?)",
                [
                    ("wanted", "{}:s1".format(ENDPOINT), 1),
                    ("hidden", "{}:s2".format(ENDPOINT), 1),
                ],
            )
            conn.commit()
        finally:
            conn.close()

        def ids(values):
            result = self.run_op(
                {
                    "mode": "cached",
                    "criteria": {
                        "scene_state": {
                            "value": values,
                            "modifier": "INCLUDES",
                        }
                    },
                },
                FakeStash(),
            )
            return sorted(row["id"] for row in result["performers"])

        self.assertEqual(ids(["normal"]), ["p3"])
        self.assertEqual(ids(["wanted"]), ["p1"])
        self.assertEqual(ids(["hidden"]), ["p2"])
        self.assertEqual(ids(["normal", "wanted"]), ["p1", "p3"])
        self.assertEqual(ids(["normal", "hidden"]), ["p2", "p3"])
        self.assertEqual(ids(["wanted", "hidden"]), ["p1", "p2"])
        self.assertEqual(ids(["normal", "wanted", "hidden"]), ["p1", "p2", "p3"])

    def test_the_source_profile_sorts(self):
        self.upsert(
            scene("s1", days_ago(1), ["p1"]),
            scene("s2", days_ago(2), ["p2"]),
            scene("s3", days_ago(3), ["p3"]),
        )
        self.set_profile(
            "p1",
            height=150,
            band_size=80,
            cup_size="B",
            waist_size=60,
            hip_size=85,
            career_start_year=2000,
            career_end_year=2010,
        )
        self.set_profile(
            "p2",
            height=170,
            band_size=90,
            cup_size="D",
            waist_size=65,
            hip_size=90,
            career_start_year=2012,
            career_end_year=2020,
        )
        conn = db.connect(db.db_path(self.dir))
        try:
            conn.execute(
                "UPDATE box_performers SET birth_date=?"
                " WHERE endpoint=? AND box_performer_id=?",
                ("1980-01-01", ENDPOINT, "p3"),
            )
            conn.commit()
        finally:
            conn.close()

        def ids(sort, direction="desc", seed=None):
            payload = {
                "mode": "cached",
                "sort": sort,
                "direction": direction,
            }
            if seed is not None:
                payload["seed"] = seed
            return [
                row["id"]
                for row in self.run_op(payload, FakeStash())["performers"]
            ]

        self.assertEqual(ids("height"), ["p2", "p1", "p3"])
        self.assertEqual(ids("height", "asc"), ["p1", "p2", "p3"])
        self.assertEqual(ids("measurements"), ["p2", "p1", "p3"])
        self.assertEqual(ids("career_start", "asc"), ["p1", "p2", "p3"])
        self.assertEqual(ids("career_end"), ["p2", "p1", "p3"])
        self.assertEqual(ids("birthdate"), ["p3", "p1", "p2"])
        random_first = ids("random", seed=7)
        self.assertEqual(ids("random", seed=7), random_first)
        # The profile fields are the sort's own; the cards keep their shape.
        result = self.run_op(
            {
                "mode": "cached",
                "sort": "height",
            },
            FakeStash(),
        )
        self.assertNotIn("height_cm", result["performers"][0])

    def test_unknown_mode_is_an_error(self):
        with self.assertRaises(ValueError):
            self.run_op({"mode": "nope"}, FakeStash())

    def test_no_subscriptions_answers_empty(self):
        self.upsert(scene("s1", days_ago(1), ["p1"]))
        result = self.run_op({"mode": "local"}, FakeStash())
        self.assertEqual(result["performers"], [])
        self.assertEqual(result["total"], 0)


if __name__ == "__main__":
    unittest.main()
