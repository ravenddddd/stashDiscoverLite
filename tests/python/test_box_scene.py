"""The modal's refresh op: one scene re-read from its source on the server.

The browser used to call the source and map the row itself. The op now does
both, so the only thing the modal receives is the refreshed card row.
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
from backend.ops import box_scene  # noqa: E402
from backend.services.source import client as box_service  # noqa: E402
from backend.store import db, schema, source_caps  # noqa: E402

ENDPOINT = "https://box.test/graphql"


class FakeStash:
    def stash_boxes(self):
        return [{"endpoint": ENDPOINT, "api_key": "k"}]

DETAIL = {
    "id": "sc1",
    "code": "ABC-001",
    "title": "A scene",
    "release_date": "2026-01-02",
    "production_date": "2026-01-01",
    "director": "Director",
    "duration": 3600,
    "studio": {"id": "st1", "name": "Studio"},
    "details": "Details",
    "images": [{"url": "https://img.test/a.jpg"}],
    "urls": [
        {
            "url": "https://page.test/1",
            "site": {
                "name": "Site",
                "icon": "https://img.test/icon.png",
                "category": {"name": "Streaming", "sort_order": 1},
            },
        }
    ],
    "tags": [{"id": "t1", "name": "Drama"}],
    "performers": [
        {
            "as": "",
            "performer": {
                "id": "p1",
                "name": "A",
                "gender": "FEMALE",
                "birth_date": "1990-01-02",
                "country": "JP",
                "images": [{"url": "https://img.test/p.jpg"}],
            },
        }
    ],
}


class RefreshSceneTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        source_caps.put(
            self.conn, ENDPOINT.lower(), "ok", "v1", "OFFICIAL"
        )

    def run_op(self, payload=None):
        return box_scene.refresh_scene(
            self.conn,
            payload or {"endpoint": ENDPOINT, "scene_id": "sc1"},
            stash=FakeStash(),
        )

    def test_it_stores_the_scene_and_returns_the_card_row(self):
        with mock.patch.object(
            box_service, "scene_detail", return_value=DETAIL
        ) as detail:
            result = self.run_op()

        box, scene_id = detail.call_args.args
        self.assertEqual(scene_id, "sc1")
        self.assertEqual(box["endpoint"], ENDPOINT.lower())
        self.assertEqual(box["url"], ENDPOINT)
        self.assertEqual(box["api_key"], "k")
        scene = result["scene"]
        self.assertEqual(scene["id"], "sc1")
        self.assertEqual(scene["title"], "A scene")
        self.assertEqual(scene["images"], ["https://img.test/a.jpg"])
        # The card projection leaves the modal-only fields out.
        self.assertNotIn("urls", scene)
        self.assertEqual(
            [performer["name"] for performer in scene["performers"]], ["A"]
        )

        # The full row, with the detail fields, is what the modal reads next.
        row = self.conn.execute(
            "SELECT title, director, urls_json FROM scenes"
            " WHERE endpoint=? AND box_scene_id=?",
            (ENDPOINT, "sc1"),
        ).fetchone()
        self.assertEqual(row[0], "A scene")
        self.assertEqual(row[1], "Director")
        self.assertIn("page.test", row[2])

    def test_its_write_carries_the_plugin_dir(self):
        # The stored row's shots status is decided from the scraper rules in
        # the plugin directory; dropping it marks the scene `nosource`.
        with mock.patch.object(
            box_service, "scene_detail", return_value=DETAIL
        ), mock.patch.object(
            box_scene.catalog.write,
            "upsert",
            wraps=box_scene.catalog.write.upsert,
        ) as upsert:
            box_scene.refresh_scene(
                self.conn,
                {"endpoint": ENDPOINT, "api_key": "k", "scene_id": "sc1"},
                self.dir,
            )
        self.assertEqual(upsert.call_args[0][2], self.dir)

    def test_an_empty_key_is_resolved_from_the_configured_sources(self):
        # The page no longer receives API keys; the endpoint is enough.
        class FakeStash:
            def stash_boxes(self):
                return [{"endpoint": ENDPOINT, "api_key": "server-key"}]

        with mock.patch.object(
            box_service, "scene_detail", return_value=DETAIL
        ) as detail:
            box_scene.refresh_scene(
                self.conn,
                {"endpoint": ENDPOINT, "scene_id": "sc1"},
                stash=FakeStash(),
            )
        box, scene_id = detail.call_args.args
        self.assertEqual(scene_id, "sc1")
        self.assertEqual(box["url"], ENDPOINT)
        self.assertEqual(box["api_key"], "server-key")

    def test_a_missing_scene_is_an_error(self):
        with mock.patch.object(box_service, "scene_detail", return_value=None):
            with self.assertRaises(PluginError) as caught:
                self.run_op()
        self.assertEqual(caught.exception.code, "box.sceneNotFound")

    def test_a_blocked_source_is_not_asked(self):
        source_caps.put(
            self.conn,
            ENDPOINT.lower(),
            "error",
            detail="network: down",
            retry_at=db.now_ms() + 60 * 60 * 1000,
        )
        with mock.patch.object(box_service, "scene_detail") as detail:
            with self.assertRaises(PluginError) as caught:
                self.run_op()
        self.assertEqual(caught.exception.code, "source.unavailable")
        detail.assert_not_called()

    def test_a_source_failure_propagates(self):
        with mock.patch.object(
            box_service,
            "scene_detail",
            side_effect=box_service.BoxError("auth", "Auth failed"),
        ):
            with self.assertRaises(box_service.BoxError):
                self.run_op()

    def test_it_requires_an_endpoint_and_a_scene(self):
        with self.assertRaises(ValueError):
            self.run_op({"endpoint": "", "scene_id": "sc1"})
        with self.assertRaises(ValueError):
            self.run_op({"endpoint": ENDPOINT, "scene_id": ""})


if __name__ == "__main__":
    unittest.main()
