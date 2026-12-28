"""The source-wide search op: one request, the cards it found.

The op is the only read that asks the source directly from the Discover page,
so what matters here is the query it builds, the order it keeps, and that the
rows land in the catalog like any other source page.
"""

import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.errors import PluginError  # noqa: E402
from backend.ops import entities, owned, source_search  # noqa: E402
from backend.services.source import client as box_service  # noqa: E402
from backend.store import (  # noqa: E402
    catalog,
    db,
    fields,
    schema,
    search_windows,
    source_caps,
)
from backend.store.mirrors import entity_states  # noqa: E402
from backend.store.mirrors import owned as owned_store  # noqa: E402

ENDPOINT = "https://box.test/graphql"
BOXES = [{"endpoint": ENDPOINT, "api_key": "k"}]


def scene(scene_id, code, title):
    return {
        "id": scene_id,
        "code": code,
        "title": title,
        "release_date": "2026-01-02",
        "production_date": "2026-01-01",
        "director": "",
        "duration": 3600,
        "studio": {"id": "st1", "name": "Studio"},
        "details": "",
        "images": [{"url": "https://img.test/{}.jpg".format(scene_id)}],
        "urls": [],
        "tags": [],
        "performers": [],
    }


PAGE = {
    "count": 250,
    "scenes": [
        scene("sc1", "SSIS-123", "The one"),
        scene("sc2", "ABC-002", "The other"),
    ],
}


class SearchOpTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        source_caps.put(self.conn, ENDPOINT, "ok", "v1", "OFFICIAL")

    def run_op(self, payload=None):
        return source_search.run(
            self.conn,
            payload or {"endpoint": ENDPOINT, "q": "SSIS", "boxes": BOXES},
        )

    def test_one_query_returns_the_count_and_the_cards_in_order(self):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ) as search:
            result = self.run_op()

        search.assert_called_once()
        args, _kwargs = search.call_args
        self.assertEqual(
            args[1],
            {
                "sort": "DATE",
                "direction": "DESC",
                "page": 1,
                "per_page": 100,
                "code": {"value": "SSIS", "modifier": "INCLUDES"},
            },
        )
        # The source's count, the window it answered, and the rows the
        # filters leave are three different numbers.
        self.assertEqual(result["total"], 250)
        self.assertEqual(result["fetched"], 2)
        self.assertEqual(result["count"], 2)
        self.assertEqual(
            [row["id"] for row in result["scenes"]], ["sc1", "sc2"]
        )
        # The rows are cards: what the grid draws, not the raw box answer.
        first = result["scenes"][0]
        self.assertEqual(first["title"], "The one")
        self.assertEqual(first["images"], ["https://img.test/sc1.jpg"])

    def test_a_filter_reads_the_window_without_asking_again(self):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ):
            self.run_op()
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ) as search:
            result = self.run_op(
                {"endpoint": ENDPOINT, "q": "SSIS", "boxes": BOXES,
                 "criteria": {"title": {"value": "one", "modifier": "INCLUDES"}}}
            )
        search.assert_not_called()
        self.assertEqual([row["id"] for row in result["scenes"]], ["sc1"])

    def test_a_page_and_an_order_read_the_window(self):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ):
            self.run_op()
        with mock.patch.object(box_service, "scene_page") as search:
            result = self.run_op(
                {"endpoint": ENDPOINT, "q": "SSIS", "boxes": BOXES,
                 "sort": "title", "direction": "asc",
                 "offset": 1, "limit": 1}
            )
        search.assert_not_called()
        # "The one" sorts before "The other"; the second page row is sc2.
        self.assertEqual([row["id"] for row in result["scenes"]], ["sc2"])

    def test_a_missing_window_falls_back_to_the_source(self):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ):
            self.run_op()
        conn = self.conn
        conn.execute("DELETE FROM search_window_rows")
        conn.execute("DELETE FROM search_windows")
        conn.commit()
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ) as search:
            self.run_op()
        search.assert_called_once()

    def test_an_endpoint_keeps_its_five_latest_terms(self):
        for index in range(6):
            page = {
                "count": 1,
                "scenes": [scene("t{}".format(index), "C", "T")],
            }
            with mock.patch.object(
                box_service, "scene_page", return_value=page
            ):
                self.run_op(
                    {"endpoint": ENDPOINT, "q": "term{}".format(index),
                     "boxes": BOXES}
                )
        self.assertIsNone(
            search_windows.get(self.conn, ENDPOINT, "code:term0")
        )
        self.assertIsNotNone(
            search_windows.get(self.conn, ENDPOINT, "code:term5")
        )

    def test_the_title_field_uses_the_title_criterion(self):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ) as page:
            self.run_op(
                {
                    "endpoint": ENDPOINT,
                    "q": "The one",
                    "by": "title",
                    "boxes": BOXES,
                    "sort": "date",
                    "direction": "desc",
                }
            )
        args, _kwargs = page.call_args
        scene_input = args[1]
        self.assertEqual(scene_input.get("title"), "The one")
        self.assertNotIn("code", scene_input)
        self.assertEqual(scene_input.get("sort"), "DATE")

    def test_like_wildcards_are_escaped_in_the_query(self):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ) as page:
            self.run_op(
                {"endpoint": ENDPOINT, "q": "100%_x", "by": "title", "boxes": BOXES}
            )
        args, _kwargs = page.call_args
        self.assertEqual(args[1].get("title"), "100\\%\\_x")
        self.assertEqual(page.call_args.kwargs.get("op"), "queryScenes.search")

    def test_a_long_term_is_clamped_for_the_window_key(self):
        term = "x" * 350
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ):
            self.run_op(
                {"endpoint": ENDPOINT, "q": term, "by": "title", "boxes": BOXES}
            )
        self.assertIsNotNone(
            search_windows.get(self.conn, ENDPOINT, "title:" + "x" * 300)
        )

    def test_the_code_and_title_windows_are_separate(self):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ) as page:
            self.run_op(
                {"endpoint": ENDPOINT, "q": "SSIS", "by": "code", "boxes": BOXES}
            )
            self.run_op(
                {"endpoint": ENDPOINT, "q": "SSIS", "by": "title", "boxes": BOXES}
            )
        self.assertEqual(page.call_count, 2)
        self.assertIsNotNone(
            search_windows.get(self.conn, ENDPOINT, "code:SSIS")
        )
        self.assertIsNotNone(
            search_windows.get(self.conn, ENDPOINT, "title:SSIS")
        )

    def test_a_blocked_source_is_not_asked(self):
        source_caps.put(
            self.conn,
            ENDPOINT,
            "error",
            detail="network: down",
            retry_at=db.now_ms() + 60 * 60 * 1000,
        )
        with mock.patch.object(box_service, "scene_page") as search:
            with self.assertRaises(PluginError) as caught:
                self.run_op()
        self.assertEqual(caught.exception.code, "source.unavailable")
        search.assert_not_called()

    def test_the_rows_are_stored_like_any_other_source_page(self):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ):
            self.run_op()
        self.assertIsNotNone(catalog.card(self.conn, ENDPOINT, "sc1"))
        self.assertIsNotNone(catalog.card(self.conn, ENDPOINT, "sc2"))

    def test_the_picker_offers_only_the_window_entities(self):
        # A section of the search pane's filter lists the entities of the
        # rows the term found: a scene outside the window must not add one.
        window = {
            "count": 2,
            "scenes": [
                dict(
                    scene("w1", "AAA-1", "A"),
                    performers=[{"performer": {"id": "p1", "name": "Ada"}}],
                ),
                dict(
                    scene("w2", "AAA-2", "B"),
                    performers=[{"performer": {"id": "p2", "name": "Bea"}}],
                ),
            ],
        }
        outside = {
            "count": 1,
            "scenes": [
                dict(
                    scene("o1", "BBB-1", "C"),
                    performers=[{"performer": {"id": "p3", "name": "Cy"}}],
                )
            ],
        }
        with mock.patch.object(
            box_service, "scene_page", return_value=window
        ):
            self.run_op({"endpoint": ENDPOINT, "q": "AAA", "boxes": BOXES})
        with mock.patch.object(
            box_service, "scene_page", return_value=outside
        ):
            self.run_op({"endpoint": ENDPOINT, "q": "BBB", "boxes": BOXES})

        rows = catalog.entities(
            self.conn,
            {
                "endpoint": ENDPOINT,
                "kind": "performers",
                "search_term": "AAA",
                "search_by": "code",
            },
        )
        self.assertEqual([row["id"] for row in rows], ["p1", "p2"])

    def test_a_blocked_source_still_answers_its_stored_window(self):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ):
            self.run_op()
        source_caps.put(
            self.conn,
            ENDPOINT,
            "error",
            detail="network: down",
            retry_at=db.now_ms() + 60 * 60 * 1000,
        )
        # A filter is a local read of the window: the source's state cannot
        # take rows the store already holds away.
        result = self.run_op(
            {"endpoint": ENDPOINT, "q": "SSIS", "boxes": BOXES,
             "criteria": {"title": {"value": "one", "modifier": "INCLUDES"}}}
        )
        self.assertEqual([row["id"] for row in result["scenes"]], ["sc1"])

    def refresh_calls(self, criteria):
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ):
            self.run_op()
        with mock.patch.object(owned, "refresh") as owned_refresh, mock.patch.object(
            entities, "refresh"
        ) as entities_refresh:
            self.run_op(
                {"endpoint": ENDPOINT, "q": "SSIS", "boxes": BOXES,
                 "criteria": criteria}
            )
        return owned_refresh, entities_refresh

    def test_a_library_read_refreshes_the_mirrors_first(self):
        owned_refresh, entities_refresh = self.refresh_calls(
            {"library": {"modifier": "INCLUDES", "value": ["missing"]}}
        )
        owned_refresh.assert_called_once()
        entities_refresh.assert_called_once()

    def test_an_unfiltered_search_still_refreshes_the_ignored_entities(self):
        owned_refresh, entities_refresh = self.refresh_calls({})
        owned_refresh.assert_not_called()
        entities_refresh.assert_called_once()

    def test_an_ignored_entity_is_hidden_from_the_search_window(self):
        page = {
            "count": 2,
            "scenes": [
                dict(
                    scene("s1", "ABC-1", "Ignored"),
                    performers=[{"performer": {"id": "p1", "name": "P"}}],
                ),
                scene("s2", "ABC-2", "Kept"),
            ],
        }
        entity_states.replace(
            self.conn,
            [(ENDPOINT, "performer", "p1", "ignored", "P", "1")],
        )
        with mock.patch.object(box_service, "scene_page", return_value=page):
            result = self.run_op(
                {"endpoint": ENDPOINT, "q": "ABC", "boxes": BOXES,
                 "criteria": {}}
            )
        self.assertEqual([row["id"] for row in result["scenes"]], ["s2"])

    def test_the_library_badge_is_attached(self):
        owned_store.refresh_owned(
            self.conn, {fields.stash_key(ENDPOINT, "sc1"): "12"}
        )
        with mock.patch.object(
            box_service, "scene_page", return_value=PAGE
        ):
            result = self.run_op()
        states = {row["id"]: row["state"] for row in result["scenes"]}
        self.assertEqual(states["sc1"], "owned")
        self.assertEqual(states["sc2"], "none")

    def test_an_empty_term_asks_the_source_nothing(self):
        with mock.patch.object(box_service, "scene_page") as search:
            result = self.run_op(
                {"endpoint": ENDPOINT, "q": "  ", "boxes": BOXES}
            )
        search.assert_not_called()
        self.assertEqual(result["count"], 0)
        self.assertEqual(result["scenes"], [])

    def test_an_unknown_source_is_an_error(self):
        with self.assertRaises(PluginError) as caught:
            self.run_op(
                {"endpoint": "https://other.test/graphql", "q": "x",
                 "boxes": BOXES}
            )
        self.assertEqual(caught.exception.code, "source.notConfigured")


class SearchQueryTest(unittest.TestCase):
    def test_scene_page_queries_query_scenes_with_count_and_scenes(self):
        with mock.patch.object(
            box_service, "query", return_value={"queryScenes": PAGE}
        ) as query:
            input_value = {
                "sort": "DATE",
                "direction": "DESC",
                "page": 1,
                "per_page": 100,
                "title": "SSIS 123",
            }
            page = box_service.scene_page(
                {"endpoint": ENDPOINT, "api_key": "k"}, input_value
            )

        self.assertEqual(page["count"], 250)
        args, kwargs = query.call_args
        document = args[1]
        self.assertIn("queryScenes", document)
        self.assertIn("count", document)
        self.assertEqual(args[2], {"input": input_value})
        self.assertEqual(kwargs.get("op"), "queryScenes")
