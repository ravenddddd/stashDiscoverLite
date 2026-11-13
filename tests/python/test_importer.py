"""Importing a completed download: the match, and the pass around it.

The import runs in the heartbeat, never as a Stash task: the job queue is
serial, so a task that waited for its own scan would deadlock.
"""

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import importer  # noqa: E402
from backend.store import db, downloads, schema  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"
BOX_ID = "box-1"
KEY = ENDPOINT + ":" + BOX_ID
FOLDER = "/downloads/sdl-ABC-002"


def file(path, duration):
    return {"path": path, "duration": duration}


class FakeStash:
    def __init__(
        self,
        scenes=None,
        stash_ids=None,
        scan_status="FINISHED",
        stashes=None,
    ):
        self.scenes = scenes or []
        self.stash_ids = stash_ids or []
        self.scan_status = scan_status
        self.stashes = ["/downloads"] if stashes is None else stashes
        self.calls = []
        self.updated = None

    def graphql(self, query, variables=None):
        self.calls.append((query, variables))
        if "stashes" in query:
            return {
                "configuration": {
                    "general": {
                        "stashes": [{"path": path} for path in self.stashes]
                    }
                }
            }
        if "metadataScan" in query:
            return {"metadataScan": "job-1"}
        if "findJob" in query:
            return {
                "findJob": {
                    "status": self.scan_status,
                    "error": "" if self.scan_status == "FINISHED" else "boom",
                }
            }
        if "findScenes" in query:
            return {"findScenes": {"scenes": self.scenes}}
        if "findScene(" in query:
            return {
                "findScene": {"id": "scene-9", "stash_ids": self.stash_ids}
            }
        if "sceneUpdate" in query:
            self.updated = (variables or {}).get("input")
            return {"sceneUpdate": {"id": "scene-9"}}
        return {}


class ChooseTest(unittest.TestCase):
    def test_a_single_file_with_the_right_duration(self):
        picked = importer.choose(
            [{"id": "s", "files": [file("/x/ABC-002.mp4", 1800)]}],
            "ABC-002",
            1800,
        )
        self.assertEqual(picked["scene"]["id"], "s")

    def test_an_ad_with_a_different_duration_is_left_alone(self):
        picked = importer.choose(
            [
                {
                    "id": "s",
                    "files": [
                        file("/x/ABC-002.mp4", 1800),
                        file("/x/ad.mp4", 30),
                    ],
                }
            ],
            "ABC-002",
            1800,
        )
        self.assertEqual(picked["path"], "/x/ABC-002.mp4")

    def test_the_code_singles_out_the_main_file(self):
        picked = importer.choose(
            [
                {
                    "id": "s",
                    "files": [
                        file("/x/ABC-002.mp4", 1800),
                        file("/x/trailer.mp4", 1795),
                    ],
                }
            ],
            "ABC-002",
            0,
        )
        self.assertEqual(picked["path"], "/x/ABC-002.mp4")

    def test_a_clear_disagreement_is_no_match(self):
        self.assertIsNone(
            importer.choose(
                [{"id": "s", "files": [file("/x/other.mp4", 60)]}],
                "ABC-002",
                1800,
            )
        )

    def test_two_equally_good_files_are_no_match(self):
        self.assertIsNone(
            importer.choose(
                [
                    {
                        "id": "s",
                        "files": [
                            file("/x/ABC-002 a.mp4", 1800),
                            file("/x/ABC-002 b.mp4", 1800),
                        ],
                    }
                ],
                "ABC-002",
                1800,
            )
        )

    def test_no_duration_recorded_accepts_the_only_file(self):
        picked = importer.choose(
            [{"id": "s", "files": [file("/x/anything.mp4", 0)]}],
            "",
            0,
        )
        self.assertEqual(picked["path"], "/x/anything.mp4")


class ImportRunTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, code, duration)"
                " VALUES(?, ?, ?, ?)",
                (ENDPOINT, BOX_ID, "ABC-002", 1800),
            )
        self.seed()

    def seed(self, status="done", save_path=FOLDER):
        downloads.record(
            self.conn,
            KEY,
            "qbittorrent",
            "magnet:?xt=x",
            "ABC-002 The Scene",
            save_path,
            "hash1",
            "",
            status,
        )

    def run_import(self, stash):
        return importer.run_one(self.conn, stash, KEY, self.dir)

    def test_a_completed_download_is_scanned_and_linked(self):
        stash = FakeStash(
            scenes=[
                {
                    "id": "scene-9",
                    "title": "ABC-002",
                    "files": [file(FOLDER + "/ABC-002.mp4", 1800)],
                }
            ],
            stash_ids=[
                {
                    "endpoint": "https://other.test/graphql",
                    "stash_id": "other",
                    "updated_at": "2026-01-01T00:00:00Z",
                }
            ],
        )
        result = self.run_import(stash)

        self.assertEqual(result["status"], "imported")
        scans = [call for call in stash.calls if "metadataScan" in call[0]]
        self.assertEqual(scans[0][1]["input"]["paths"], [FOLDER])
        self.assertIsNotNone(stash.updated)
        endpoints = [item["endpoint"] for item in stash.updated["stash_ids"]]
        self.assertEqual(
            sorted(endpoints),
            ["https://other.test/graphql", ENDPOINT],
        )
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "imported")
        self.assertEqual(row["local_id"], "scene-9")
        self.assertEqual(row["content_path"], FOLDER + "/ABC-002.mp4")
        self.assertTrue(row["imported_at"] > 0)

    def test_an_existing_link_is_not_rewritten(self):
        stash = FakeStash(
            scenes=[
                {
                    "id": "scene-9",
                    "title": "ABC-002",
                    "files": [file(FOLDER + "/x.mp4", 1800)],
                }
            ],
            stash_ids=[
                {
                    "endpoint": ENDPOINT,
                    "stash_id": BOX_ID,
                    "updated_at": "2026-01-01T00:00:00Z",
                }
            ],
        )
        self.run_import(stash)
        self.assertIsNone(stash.updated)

    def test_a_failed_match_keeps_the_row_and_says_why(self):
        stash = FakeStash(
            scenes=[{"id": "scene-9", "files": [file(FOLDER + "/ad.mp4", 20)]}]
        )
        result = self.run_import(stash)
        self.assertEqual(result["status"], "error")
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "done")
        self.assertIn("no match", row["error"])

    def test_a_failed_scan_keeps_the_row(self):
        stash = FakeStash(scan_status="FAILED")
        result = self.run_import(stash)
        self.assertEqual(result["status"], "error")
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "done")
        self.assertIn("scan", row["error"].lower())

    def test_the_folder_is_translated_before_scanning(self):
        self.seed(save_path="/downloads/sdl-ABC-002")
        stash = FakeStash(
            scenes=[
                {
                    "id": "scene-9",
                    "title": "ABC-002",
                    "files": [file("/download/sdl-ABC-002/ABC-002.mp4", 1800)],
                }
            ],
            stashes=["/download"],
        )
        importer.run_one(
            self.conn, stash, KEY, self.dir, ("/downloads", "/download")
        )
        scans = [call for call in stash.calls if "metadataScan" in call[0]]
        self.assertEqual(
            scans[0][1]["input"]["paths"], ["/download/sdl-ABC-002"]
        )

    def test_a_folder_outside_the_library_is_refused(self):
        stash = FakeStash(stashes=["/elsewhere"])
        result = self.run_import(stash)
        self.assertEqual(result["status"], "error")
        self.assertEqual(
            downloads.get(self.conn, KEY)["error"], "not in library"
        )
        self.assertEqual(
            [call for call in stash.calls if "metadataScan" in call[0]], []
        )

    def test_an_empty_scan_names_the_likely_cause(self):
        stash = FakeStash(scenes=[])
        result = self.run_import(stash)
        self.assertEqual(result["status"], "error")
        self.assertEqual(downloads.get(self.conn, KEY)["error"], "no files")

    def test_a_download_that_is_not_done_is_not_imported(self):
        self.seed(status="downloading")
        stash = FakeStash()
        result = self.run_import(stash)
        self.assertEqual(result["status"], "not done")
        self.assertEqual(stash.calls, [])


class LibraryPathTest(unittest.TestCase):
    def test_the_configured_name_is_what_the_scan_takes(self):
        self.assertEqual(
            importer.library_path("data/sdl-A", ["data"]),
            "data/sdl-A",
        )

    def test_an_absolute_library_is_matched_too(self):
        self.assertEqual(
            importer.library_path("/download/sdl-A", ["/download"]),
            "/download/sdl-A",
        )

    def test_an_absolute_form_of_a_relative_library_is_refused(self):
        # Stash rejects it; the scan would silently do nothing.
        self.assertEqual(
            importer.library_path("/data/sdl-A", ["data"]), ""
        )

    def test_a_path_outside_every_library_is_empty(self):
        self.assertEqual(
            importer.library_path("data/sdl-A", ["/download"]), ""
        )


class MapPathTest(unittest.TestCase):
    def test_a_prefix_is_translated_on_a_path_boundary(self):
        mapping = ("/downloads", "/download")
        self.assertEqual(
            importer.map_path("/downloads/sdl-A", mapping),
            "/download/sdl-A",
        )
        self.assertEqual(importer.map_path("/downloads", mapping), "/download")

    def test_a_lookalike_prefix_is_left_alone(self):
        self.assertEqual(
            importer.map_path("/downloads-old/sdl-A", ("/downloads", "/d")),
            "/downloads-old/sdl-A",
        )

    def test_no_mapping_means_no_change(self):
        self.assertEqual(
            importer.map_path("/downloads/sdl-A", ("", "")),
            "/downloads/sdl-A",
        )
        self.assertEqual(
            importer.map_path("/downloads/sdl-A", None),
            "/downloads/sdl-A",
        )
