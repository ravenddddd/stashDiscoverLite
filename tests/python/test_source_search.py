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

from backend.ops import source_search  # noqa: E402
from backend.services import box as box_service  # noqa: E402
from backend.store import catalog, db, fields, schema, source_caps  # noqa: E402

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
            box_service, "search_scenes", return_value=PAGE
        ) as search:
            result = self.run_op()

        search.assert_called_once()
        args, kwargs = search.call_args
        self.assertEqual(args[1], "SSIS")
        self.assertEqual(kwargs.get("per_page"), 100)
        self.assertEqual(result["count"], 250)
        self.assertEqual(
            [row["id"] for row in result["scenes"]], ["sc1", "sc2"]
        )
        # The rows are cards: what the grid draws, not the raw box answer.
        first = result["scenes"][0]
        self.assertEqual(first["title"], "The one")
        self.assertEqual(first["images"], ["https://img.test/sc1.jpg"])

    def test_a_blocked_source_is_not_asked(self):
        source_caps.put(
            self.conn,
            ENDPOINT,
            "error",
            detail="network: down",
            retry_at=db.now_ms() + 60 * 60 * 1000,
        )
        with mock.patch.object(box_service, "search_scenes") as search:
            with self.assertRaises(ValueError):
                self.run_op()
        search.assert_not_called()

    def test_the_rows_are_stored_like_any_other_source_page(self):
        with mock.patch.object(
            box_service, "search_scenes", return_value=PAGE
        ):
            self.run_op()
        self.assertIsNotNone(catalog.card(self.conn, ENDPOINT, "sc1"))
        self.assertIsNotNone(catalog.card(self.conn, ENDPOINT, "sc2"))

    def test_the_library_badge_is_attached(self):
        catalog.refresh_owned(
            self.conn, [fields.stash_key(ENDPOINT, "sc1")]
        )
        with mock.patch.object(
            box_service, "search_scenes", return_value=PAGE
        ):
            result = self.run_op()
        states = {row["id"]: row["state"] for row in result["scenes"]}
        self.assertEqual(states["sc1"], "owned")
        self.assertEqual(states["sc2"], "none")

    def test_an_empty_term_asks_the_source_nothing(self):
        with mock.patch.object(box_service, "search_scenes") as search:
            result = self.run_op(
                {"endpoint": ENDPOINT, "q": "  ", "boxes": BOXES}
            )
        search.assert_not_called()
        self.assertEqual(result["count"], 0)
        self.assertEqual(result["scenes"], [])

    def test_an_unknown_source_is_an_error(self):
        with self.assertRaises(ValueError):
            self.run_op(
                {"endpoint": "https://other.test/graphql", "q": "x",
                 "boxes": BOXES}
            )


class SearchQueryTest(unittest.TestCase):
    def test_the_document_asks_for_the_count_beside_the_page(self):
        with mock.patch.object(
            box_service, "query", return_value={"searchScenes": PAGE}
        ) as query:
            page = box_service.search_scenes(
                {"endpoint": ENDPOINT, "api_key": "k"}, "SSIS 123"
            )

        self.assertEqual(page["count"], 250)
        args, kwargs = query.call_args
        document = args[1]
        self.assertIn("searchScenes", document)
        self.assertIn("count", document)
        self.assertEqual(
            args[2], {"term": "SSIS 123", "page": 1, "perPage": 100}
        )
        self.assertEqual(kwargs.get("op"), "searchScenes")
