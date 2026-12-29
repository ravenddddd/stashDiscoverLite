"""Importing a completed download: the file choice and the pass around it.

The import runs in the heartbeat, never as a Stash task: the job queue is
serial, so a task that waited for its own scan would deadlock.
"""

import json
import os
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.errors import PluginError  # noqa: E402
from backend.services.importer import (  # noqa: E402
    entities,
    files,
    metadata,
    pick,
    run,
    scan,
)
from backend.services.source import client as box_service  # noqa: E402
from backend.store import catalog, db, downloads, schema  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"
BOX_ID = "box-1"
KEY = ENDPOINT + ":" + BOX_ID


def entry(name, duration, size=100):
    return {"path": name, "duration": duration, "size": size}


class FakeStash:
    def __init__(
        self,
        stashes=None,
        scan_defaults=None,
        generate_defaults=None,
        ui_scan=None,
        ui_generate=None,
        scenes=None,
        entities=None,
        identify=None,
        create_errors=None,
        config=None,
    ):
        self._config = config or {}
        self.stashes = stashes if stashes is not None else []
        self.scan_defaults = scan_defaults
        self.generate_defaults = generate_defaults
        self.ui_scan = ui_scan
        self.ui_generate = ui_generate
        self.scenes = scenes or []
        self.entities = entities or {}
        self.identify = identify
        self.create_errors = create_errors or {}
        self.calls = []
        self.updated = None
        self.generated = None
        self.scanned = None
        self.created = []

    def config(self):
        return self._config

    def stash_boxes(self):
        return [{"endpoint": ENDPOINT, "api_key": "k", "name": "Box"}]

    def matching(self, key, variables):
        """Rows that satisfy the one filter this query carried."""
        rows = self.entities.get(key, [])
        criteria = (variables or {}).get("f") or {}
        links = criteria.get("stash_ids_endpoint")
        if isinstance(links, dict):
            wanted = {str(item) for item in links.get("stash_ids") or []}
            return [
                row
                for row in rows
                if any(
                    str(link.get("stash_id")) in wanted
                    for link in row.get("stash_ids") or []
                )
            ]
        name = criteria.get("name")
        if isinstance(name, dict):
            return [
                row for row in rows if row.get("name") == name.get("value")
            ]
        alias = criteria.get("aliases")
        if isinstance(alias, dict):
            return [
                row
                for row in rows
                if alias.get("value") in (row.get("aliases") or [])
            ]
        return rows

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
        if "videoExtensions" in query:
            return {"configuration": {"general": {"videoExtensions": ["mp4"]}}}
        if "ffprobePath" in query:
            return {"configuration": {"general": {"ffprobePath": ""}}}
        if "identify" in query:
            return {
                "configuration": {"defaults": {"identify": self.identify}}
            }
        if "defaults" in query and "scan" in query:
            return {
                "configuration": {
                    "ui": {"taskDefaults": {"scan": self.ui_scan}},
                    "defaults": {"scan": self.scan_defaults},
                }
            }
        if "defaults" in query and "generate" in query:
            return {
                "configuration": {
                    "ui": {"taskDefaults": {"generate": self.ui_generate}},
                    "defaults": {"generate": self.generate_defaults},
                }
            }
        if "metadataScan" in query:
            self.scanned = dict((variables or {}).get("input") or {})
            return {"metadataScan": "job-1"}
        if "findJob" in query:
            return {"findJob": {"status": "FINISHED", "error": ""}}
        if "findScenes" in query:
            return {"findScenes": {"scenes": self.scenes}}
        if "findPerformers" in query:
            return {
                "findPerformers": {
                    "performers": self.matching("performers", variables)
                }
            }
        if "findStudios" in query:
            return {
                "findStudios": {
                    "studios": self.matching("studios", variables)
                }
            }
        if "findTags" in query:
            return {
                "findTags": {"tags": self.matching("tags", variables)}
            }
        if "sceneUpdate" in query:
            self.updated = dict((variables or {}).get("input") or {})
            return {"sceneUpdate": {"id": "scene-9"}}
        if "metadataGenerate" in query:
            self.generated = dict((variables or {}).get("input") or {})
            return {"metadataGenerate": "job-2"}
        for mutation in ("performerCreate", "studioCreate", "tagCreate"):
            if mutation in query:
                message = self.create_errors.get(mutation)
                if message:
                    raise RuntimeError(
                        "GQL error: [{'message': %r}]" % message
                    )
                payload = (variables or {}).get("input") or {}
                self.created.append((mutation, payload))
                return {mutation: {"id": "new-" + mutation[:3]}}
        return {}


def identify_config(fields=None, **switches):
    """A saved Identify default: per-field strategies and the two switches."""
    field_options = []
    for name, values in (fields or {}).items():
        entry = {"field": name, "strategy": values.get("strategy", "MERGE")}
        if values.get("create_missing"):
            entry["createMissing"] = True
        field_options.append(entry)
    options = {}
    if field_options:
        options["fieldOptions"] = field_options
    options.update(switches)
    return {"options": options, "sources": []}


class OptionCtx:
    def __init__(self, stash, args):
        self.stash = stash
        self._args = args

    def arg(self, key, default=""):
        return self._args.get(key, default)


class PickMainTest(unittest.TestCase):
    def test_one_file_with_the_box_duration_is_the_scene(self):
        picked, reason = files.pick_main(
            [entry("main.mp4", 1800), entry("ad.mp4", 30)], 1800
        )
        self.assertEqual(picked["path"], "main.mp4")
        self.assertEqual(reason, "")

    def test_an_ad_alone_is_no_match(self):
        picked, reason = files.pick_main([entry("ad.mp4", 30)], 1800)
        self.assertIsNone(picked)
        self.assertEqual(reason, "no match")

    def test_two_equally_good_files_stop(self):
        picked, reason = files.pick_main(
            [entry("a.mp4", 1800), entry("b.mp4", 1805)], 1800
        )
        self.assertIsNone(picked)
        self.assertEqual(reason, "no match (2 candidates)")

    def test_no_box_duration_is_an_error(self):
        picked, reason = files.pick_main([entry("main.mp4", 1800)], 0)
        self.assertIsNone(picked)
        self.assertEqual(reason, "no duration")


class SelectFilesTest(unittest.TestCase):
    def test_a_split_release_is_not_imported_automatically(self):
        chosen, reason = files.select_files(
            [entry("cd1.mp4", 900), entry("cd2.mp4", 900)], 1800
        )
        self.assertEqual(chosen, [])
        self.assertEqual(reason, "no match")

    def test_a_split_release_with_an_ad_still_stops(self):
        chosen, reason = files.select_files(
            [entry("cd1.mp4", 900), entry("cd2.mp4", 900), entry("ad.mp4", 5)],
            1800,
        )
        self.assertEqual(chosen, [])
        self.assertEqual(reason, "no match")

    def test_parts_that_do_not_add_up_stop(self):
        chosen, reason = files.select_files(
            [entry("cd1.mp4", 900), entry("ad.mp4", 30)], 1800
        )
        self.assertEqual(chosen, [])
        self.assertEqual(reason, "no match")


class FilesystemPathTest(unittest.TestCase):
    def test_a_relative_library_path_resolves_against_stash(self):
        self.assertEqual(
            files.filesystem_path("data/sdl-A", "/"),
            os.path.join("/", "data/sdl-A"),
        )

    def test_an_absolute_path_is_left_alone(self):
        self.assertEqual(
            files.filesystem_path("/download/sdl-A", "/"), "/download/sdl-A"
        )


class ScenePatchTest(unittest.TestCase):
    def test_missing_fields_are_filled_and_existing_ones_kept(self):
        local = {
            "title": "Local",
            "code": "",
            "details": "",
            "date": "",
            "production_date": "",
            "director": "",
            "urls": [],
            "studio": None,
            "performers": [],
            "tags": [],
            "stash_ids": [],
        }
        box = {
            "title": "Box",
            "code": "ABC-002",
            "details": "D",
            "release_date": "2026-01-02",
            "production_date": "2026-01-01",
            "director": "Director",
            "urls": [{"url": "https://box/page"}],
            "_id": BOX_ID,
        }
        patch = metadata.scene_patch(
            local, box, {"studio": None, "performers": [], "tags": []}, "", None
        )
        self.assertNotIn("title", patch)
        self.assertEqual(patch["code"], "ABC-002")
        self.assertEqual(patch["date"], "2026-01-02")
        self.assertEqual(patch["production_date"], "2026-01-01")
        self.assertEqual(patch["director"], "Director")
        self.assertEqual(patch["urls"], ["https://box/page"])

    def test_ids_are_unioned_not_replaced(self):
        local = {
            "performers": [{"id": "p9"}],
            "tags": [{"id": "t9"}],
            "studio": {"id": "st9"},
            "urls": [{"url": "https://local/a"}],
        }
        patch = metadata.scene_patch(
            local,
            {"urls": [{"url": "https://box/b"}]},
            {"studio": "st-new", "performers": ["p1"], "tags": ["t1"]},
            "",
            None,
        )
        self.assertEqual(patch["performer_ids"], ["p9", "p1"])
        self.assertEqual(patch["tag_ids"], ["t9", "t1"])
        self.assertNotIn("studio_id", patch)
        self.assertEqual(
            patch["urls"], ["https://local/a", "https://box/b"]
        )


class BoxAccessDetailTest(unittest.TestCase):
    def test_a_source_failure_is_not_swallowed(self):
        access = entities.BoxAccess(FakeStash())
        with mock.patch(
            "backend.services.source.client.performer_detail",
            side_effect=box_service.BoxError("network", "down"),
        ):
            with self.assertRaises(box_service.BoxError):
                access.detail(ENDPOINT, "performer", "p1")

    def test_an_unconfigured_box_fails_the_row(self):
        # The source was removed or respelled after the push; creating a
        # name-only entity would not be repaired by a later retry.
        access = entities.BoxAccess(FakeStash())
        with self.assertRaises(RuntimeError):
            access.detail("https://other/graphql", "performer", "p1")

    def test_an_unreadable_source_list_fails_the_row(self):
        with mock.patch(
            "backend.services.source.sources.boxes_from",
            side_effect=RuntimeError("no connection"),
        ):
            access = entities.BoxAccess(FakeStash())
        with self.assertRaises(RuntimeError) as caught:
            access.detail(ENDPOINT, "performer", "p1")
        self.assertIn("no connection", str(caught.exception))


class AliasesTest(unittest.TestCase):
    def test_the_name_and_case_insensitive_repeats_are_dropped(self):
        self.assertEqual(
            entities._aliases(
                ["Alias", "alias", "ALIAS", "Name", " Other "], "Name"
            ),
            ["Alias", "Other"],
        )


class MergeLinksTest(unittest.TestCase):
    def test_an_absent_link_is_appended(self):
        merged = entities.merge_links(
            [{"endpoint": "https://other", "stash_id": "o1"}],
            ENDPOINT,
            BOX_ID,
        )
        self.assertEqual([item["endpoint"] for item in merged],
                         ["https://other", ENDPOINT])

    def test_an_existing_link_is_left_alone(self):
        self.assertIsNone(
            entities.merge_links(
                [{"endpoint": ENDPOINT, "stash_id": BOX_ID}], ENDPOINT, BOX_ID
            )
        )


class EntityQueryTest(unittest.TestCase):
    def test_every_entity_query_closes_its_selections(self):
        for kind in entities.ENTITY_SPEC:
            query, _root, _items = entities._entity_query(kind)
            # A missing brace is only a GraphQL parse error at the server, so
            # the shape is pinned here rather than by a mocked call.
            self.assertEqual(query.count("{"), query.count("}"), kind)


class CollisionTest(unittest.TestCase):
    def test_a_duplicate_alias_keeps_its_name(self):
        self.assertEqual(
            entities._collision(
                "performer contains duplicate alias 'Drama'"
            ),
            ("duplicate_alias", "Drama"),
        )

    def test_an_alias_owner_is_kept(self):
        self.assertEqual(
            entities._collision("name 'X' is used as alias for 'Y'"),
            ("alias_collision", "Y"),
        )


class ScenesUnderTest(unittest.TestCase):
    """The scene lookup asks for the whole path, not its words."""

    def test_the_exact_path_is_asked_first(self):
        calls = []

        class Stash:
            def graphql(self, query, variables=None):
                calls.append((query, variables))
                return {"findScenes": {"scenes": [{"id": "1", "files": []}]}}

        scenes = scan.scenes_under(Stash(), "/data/a file.mp4")
        self.assertEqual(len(calls), 1)
        self.assertIn("modifier:EQUALS", calls[0][0])
        self.assertEqual(calls[0][1]["p"], "/data/a file.mp4")
        self.assertEqual(scenes, [{"id": "1", "files": []}])

    def test_a_missing_exact_path_falls_back_to_the_quoted_search(self):
        calls = []

        class Stash:
            def graphql(self, query, variables=None):
                calls.append((query, variables))
                if "modifier:EQUALS" in query:
                    return {"findScenes": {"scenes": []}}
                return {"findScenes": {"scenes": [{"id": "2", "files": []}]}}

        scenes = scan.scenes_under(Stash(), "/data/a file.mp4")
        self.assertEqual(len(calls), 2)
        self.assertIn("modifier:INCLUDES", calls[1][0])
        self.assertEqual(calls[1][1]["p"], '"/data/a file.mp4"')
        self.assertEqual(scenes, [{"id": "2", "files": []}])


class ImportRunTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        self.folder = self.dir
        self.main = pathlib.Path(self.dir, "main.mp4")
        self.ad = pathlib.Path(self.dir, "ad.mp4")
        for path, size in ((self.main, 10), (self.ad, 2)):
            path.write_bytes(b"x" * size)
        catalog.upsert(
            self.conn,
            {
                "endpoint": ENDPOINT,
                "scenes": [
                    {
                        "id": BOX_ID,
                        "title": "Box title",
                        "code": "ABC-002",
                        "details": "Box details",
                        "release_date": "2026-01-02",
                        "production_date": "2026-01-01",
                        "director": "Director",
                        "duration": 1800,
                        "studio": {"id": "st1", "name": "Studio"},
                        "images": ["https://img.test/a.jpg"],
                        "urls": [
                            {
                                "url": "https://box/page",
                                "site": {"name": "Site", "icon": ""},
                            }
                        ],
                        "tags": [{"id": "t1", "name": "Drama"}],
                        "performers": [
                            {
                                "id": "p1",
                                "name": "A",
                                "gender": "FEMALE",
                                "image": "",
                            }
                        ],
                    }
                ],
            },
            self.dir,
        )
        downloads.record(
            self.conn,
            KEY,
            "qbittorrent",
            "magnet:?xt=abc",
            "Box title",
            self.folder,
            "hash1",
            "",
            "done",
        )
        self.scene = {
            "id": "scene-9",
            "title": "",
            "code": "",
            "details": "",
            "date": "",
            "urls": [],
            "studio": None,
            "performers": [],
            "tags": [],
            "stash_ids": [],
            "files": [{"path": str(self.main), "duration": 1800, "size": 10}],
        }

    def durations(self, _probe, path):
        return 1800.0 if str(path).endswith("main.mp4") else 30.0

    def run_import(self, stash, options=None):
        with mock.patch.object(
            files, "probe_duration", side_effect=self.durations
        ):
            return run.run_one(
                self.conn,
                stash,
                KEY,
                self.dir,
                None,
                options or {"metadata": True, "generate": False},
            )

    def stash(self, **kwargs):
        return FakeStash(stashes=[self.dir], scenes=[self.scene], **kwargs)

    def test_the_main_file_is_scanned_and_the_scene_filled(self):
        stash = self.stash()
        result = self.run_import(stash)
        self.assertEqual(result["status"], "imported")
        self.assertEqual(
            files._norm_path(stash.scanned["paths"][0]),
            files._norm_path(str(self.main)),
        )
        self.assertEqual(stash.updated["id"], "scene-9")
        self.assertEqual(stash.updated["title"], "Box title")
        self.assertEqual(stash.updated["code"], "ABC-002")
        self.assertEqual(stash.updated["date"], "2026-01-02")
        self.assertEqual(stash.updated["production_date"], "2026-01-01")
        self.assertEqual(stash.updated["director"], "Director")
        self.assertEqual(stash.updated["urls"], ["https://box/page"])
        self.assertEqual(
            stash.updated["stash_ids"][0]["stash_id"], BOX_ID
        )
        self.assertEqual(
            stash.updated["cover_image"], "https://img.test/a.jpg"
        )
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "imported")
        self.assertEqual(row["local_id"], "scene-9")

    def test_a_manual_choice_imports_a_box_scene_without_a_duration(self):
        self.conn.execute("UPDATE scenes SET duration=0")
        self.conn.commit()
        stash = self.stash()
        with mock.patch.object(
            files,
            "probe_duration",
            side_effect=AssertionError("a manual pick must not probe"),
        ):
            result = run.run_one(
                self.conn,
                stash,
                KEY,
                self.dir,
                None,
                {"metadata": True, "generate": False},
                file="main.mp4",
            )
        self.assertEqual(result["status"], "imported")
        self.assertEqual(
            files._norm_path(stash.scanned["paths"][0]),
            files._norm_path(str(self.main)),
        )

    def test_a_split_release_is_not_scanned(self):
        self.main.unlink()
        self.ad.unlink()
        for name in ("cd1.mp4", "cd2.mp4"):
            pathlib.Path(self.dir, name).write_bytes(b"x")
        stash = self.stash()
        with mock.patch.object(
            files, "probe_duration", return_value=900.0
        ):
            result = run.run_one(
                self.conn,
                stash,
                KEY,
                self.dir,
                None,
                {"metadata": True, "generate": False},
            )
        self.assertEqual(result["status"], "error")
        self.assertIn("no match", result["error"])
        self.assertIsNone(stash.scanned)
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "done")
        self.assertIn("no match", row["error"])

    def test_unreadable_durations_fail_without_a_folder_scan(self):
        stash = self.stash()
        with mock.patch.object(files, "probe_duration", return_value=None):
            result = run.run_one(
                self.conn,
                stash,
                KEY,
                self.dir,
                None,
                {"metadata": True, "generate": False},
            )
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["error"], "durations unreadable")
        self.assertIsNone(stash.scanned)

    def test_without_the_metadata_switch_only_the_scan_happens(self):
        stash = self.stash()
        self.run_import(stash, {"metadata": False, "generate": False})
        self.assertIsNone(stash.updated)
        self.assertEqual(stash.created, [])
        self.assertIsNotNone(stash.scanned)

    def test_the_scan_uses_the_saved_scan_settings(self):
        stash = self.stash(
            scan_defaults={
                "rescan": False,
                "scanGenerateCovers": False,
                "scanGeneratePreviews": True,
            }
        )
        self.run_import(stash)
        self.assertFalse(stash.scanned["scanGenerateCovers"])
        self.assertTrue(stash.scanned["scanGeneratePreviews"])
        self.assertFalse(stash.scanned["rescan"])

    def test_without_scan_defaults_only_covers_are_generated(self):
        stash = self.stash(scan_defaults=None)
        self.run_import(stash)
        self.assertTrue(stash.scanned["scanGenerateCovers"])
        self.assertFalse(stash.scanned["scanGeneratePreviews"])

    def test_the_ui_scan_defaults_win_over_the_older_layer(self):
        stash = self.stash(
            ui_scan={"scanGenerateCovers": False, "scanGeneratePhashes": True},
            scan_defaults={"scanGenerateCovers": True},
        )
        self.run_import(stash)
        self.assertFalse(stash.scanned["scanGenerateCovers"])
        self.assertTrue(stash.scanned["scanGeneratePhashes"])

    def test_the_ui_generate_defaults_are_what_the_generate_step_sends(self):
        stash = self.stash(
            ui_generate={
                "covers": True,
                "previews": True,
                "sprites": False,
                "imagePhashes": True,
            }
        )
        self.run_import(stash, {"metadata": True, "generate": True})
        self.assertTrue(stash.generated["covers"])
        self.assertTrue(stash.generated["previews"])
        self.assertTrue(stash.generated["imagePhashes"])
        # Stash's dialog shows this one off; the import must not add it back.
        self.assertNotIn("sprites", stash.generated)

    def test_without_saved_generate_options_stash_s_defaults_are_used(self):
        stash = self.stash()
        self.run_import(stash, {"metadata": True, "generate": True})
        self.assertEqual(
            sorted(stash.generated),
            ["covers", "markers", "phashes", "previews", "sceneIDs", "sprites"],
        )

    def test_unknown_entities_are_skipped_unless_creation_is_allowed(self):
        stash = self.stash()
        self.run_import(stash)
        self.assertNotIn("performer_ids", stash.updated)
        self.assertNotIn("tag_ids", stash.updated)
        self.assertNotIn("studio_id", stash.updated)
        self.assertEqual(stash.created, [])

    def test_creation_fills_the_entities_from_the_source(self):
        stash = self.stash(
            identify=identify_config(
                {
                    "studio": {"create_missing": True},
                    "performers": {"create_missing": True},
                    "tags": {"create_missing": True},
                }
            )
        )
        details = {
            "performer": {
                "name": "A",
                "aliases": ["Alias"],
                "gender": "FEMALE",
                "birth_date": "1990-01-02",
                "country": "JP",
                "images": [{"url": "https://img.test/p.jpg"}],
            },
            "studio": {"name": "Studio", "aliases": [], "images": []},
            "tag": {"name": "Drama", "aliases": []},
        }
        with mock.patch.object(
            entities.BoxAccess,
            "detail",
            lambda _self, _endpoint, kind, _box_id: details[kind],
        ):
            self.run_import(stash, {"metadata": True, "generate": False})
        self.assertEqual(
            stash.updated.get("performer_ids"), ["new-per"]
        )
        self.assertEqual(stash.updated.get("tag_ids"), ["new-tag"])
        self.assertEqual(stash.updated.get("studio_id"), "new-stu")
        created = {mutation: payload for mutation, payload in stash.created}
        self.assertEqual(
            created["performerCreate"]["stash_ids"][0]["stash_id"], "p1"
        )
        self.assertEqual(
            created["performerCreate"]["birthdate"], "1990-01-02"
        )
        self.assertEqual(
            created["performerCreate"]["image"], "https://img.test/p.jpg"
        )

    def warnings(self):
        return json.loads(downloads.get(self.conn, KEY)["warnings"])

    def test_an_alias_match_is_used_without_creating(self):
        stash = self.stash(
            entities={
                "tags": [
                    {
                        "id": "t2",
                        "name": "HD Available",
                        "aliases": ["Drama"],
                    }
                ]
            },
            identify=identify_config({"tags": {"create_missing": True}}),
        )
        self.run_import(stash)
        self.assertEqual(stash.updated.get("tag_ids"), ["t2"])
        self.assertEqual(stash.created, [])
        self.assertEqual(self.warnings(), [])

    def test_an_alias_is_matched_with_creation_off(self):
        stash = self.stash(
            entities={
                "tags": [
                    {
                        "id": "t2",
                        "name": "HD Available",
                        "aliases": ["Drama"],
                    }
                ]
            }
        )
        self.run_import(stash)
        self.assertEqual(stash.updated.get("tag_ids"), ["t2"])

    def test_a_performer_alias_matches_too(self):
        stash = self.stash(
            entities={
                "performers": [
                    {"id": "p2", "name": "Real Name", "aliases": ["A"]}
                ]
            }
        )
        self.run_import(stash)
        self.assertEqual(stash.updated.get("performer_ids"), ["p2"])

    def test_a_studio_alias_matches_too(self):
        stash = self.stash(
            entities={
                "studios": [
                    {
                        "id": "st2",
                        "name": "Real Studio",
                        "aliases": ["Studio"],
                    }
                ]
            }
        )
        self.run_import(stash)
        self.assertEqual(stash.updated.get("studio_id"), "st2")

    def test_an_ambiguous_alias_is_skipped_with_a_warning(self):
        stash = self.stash(
            entities={
                "tags": [
                    {"id": "t2", "name": "One", "aliases": ["Drama"]},
                    {"id": "t3", "name": "Two", "aliases": ["Drama"]},
                ]
            },
            identify=identify_config({"tags": {"create_missing": True}}),
        )
        self.run_import(stash)
        self.assertNotIn("tag_ids", stash.updated)
        self.assertEqual(stash.created, [])
        self.assertEqual(
            self.warnings(),
            [
                {
                    "kind": "tag",
                    "name": "Drama",
                    "reason": "ambiguous_alias",
                    "other": "2",
                }
            ],
        )

    def test_an_ambiguous_name_is_skipped_with_a_warning(self):
        stash = self.stash(
            entities={
                "performers": [
                    {"id": "p1", "name": "A", "aliases": []},
                    {"id": "p2", "name": "A", "aliases": []},
                ]
            },
            identify=identify_config({"performers": {"create_missing": True}}),
        )
        self.run_import(stash)
        self.assertNotIn("performer_ids", stash.updated)
        self.assertEqual(self.warnings()[0]["reason"], "ambiguous_name")
        self.assertEqual(self.warnings()[0]["other"], "2")

    def test_a_creation_collision_skips_only_that_entity(self):
        stash = self.stash(
            identify=identify_config(
                {
                    "performers": {"create_missing": True},
                    "tags": {"create_missing": True},
                }
            ),
            create_errors={
                "tagCreate": (
                    "name 'Drama' is used as alias for 'HD Available'"
                )
            },
        )
        details = {
            "performer": {
                "name": "A",
                "aliases": [],
                "gender": "FEMALE",
                "images": [],
            },
            "tag": {"name": "Drama", "aliases": []},
        }
        with mock.patch.object(
            entities.BoxAccess,
            "detail",
            lambda _self, _endpoint, kind, _box_id: details[kind],
        ):
            self.run_import(stash)
        self.assertEqual(stash.updated.get("performer_ids"), ["new-per"])
        self.assertNotIn("tag_ids", stash.updated)
        self.assertEqual(
            self.warnings(),
            [
                {
                    "kind": "tag",
                    "name": "Drama",
                    "reason": "alias_collision",
                    "other": "HD Available",
                }
            ],
        )

    def test_a_name_that_appeared_meanwhile_is_skipped(self):
        stash = self.stash(
            identify=identify_config({"tags": {"create_missing": True}}),
            create_errors={
                "tagCreate": "tag with name 'Drama' already exists"
            },
        )
        details = {"tag": {"name": "Drama", "aliases": []}}
        with mock.patch.object(
            entities.BoxAccess,
            "detail",
            lambda _self, _endpoint, _kind, _box_id: details["tag"],
        ):
            self.run_import(stash)
        self.assertNotIn("tag_ids", stash.updated)
        self.assertEqual(self.warnings()[0]["reason"], "name_exists")

    def test_a_source_detail_failure_fails_the_row(self):
        stash = self.stash(
            identify=identify_config({"tags": {"create_missing": True}})
        )
        with mock.patch.object(
            entities.BoxAccess,
            "detail",
            side_effect=box_service.BoxError("network", "down"),
        ):
            result = self.run_import(stash)
        self.assertEqual(result["status"], "error")
        self.assertIn("down", result["error"])
        row = downloads.get(self.conn, KEY)
        self.assertEqual(row["status"], "done")
        self.assertIn("down", row["error"])

    def test_other_creation_errors_still_fail_the_row(self):
        stash = self.stash(
            identify=identify_config({"tags": {"create_missing": True}}),
            create_errors={"tagCreate": "database is locked"},
        )
        details = {"tag": {"name": "Drama", "aliases": []}}
        with mock.patch.object(
            entities.BoxAccess,
            "detail",
            lambda _self, _endpoint, _kind, _box_id: details["tag"],
        ):
            result = self.run_import(stash)
        self.assertEqual(result["status"], "error")
        self.assertIn("database is locked", result["error"])

    def test_a_created_studio_creates_its_parent_first(self):
        stash = self.stash(
            identify=identify_config({"studio": {"create_missing": True}})
        )
        studio = {
            "name": "Child Studio",
            "aliases": [],
            "images": [],
            "parent": {"id": "parent-1", "name": "Parent Studio"},
        }
        parent = {"name": "Parent Studio", "aliases": [], "images": []}

        def detail(_self, _endpoint, kind, box_id):
            if kind != "studio":
                return {"name": "x", "aliases": [], "images": []}
            return parent if box_id == "parent-1" else studio

        with mock.patch.object(entities.BoxAccess, "detail", detail):
            self.run_import(stash, {"metadata": True, "generate": False})
        studios = [
            payload
            for mutation, payload in stash.created
            if mutation == "studioCreate"
        ]
        # The parent is created first so the studio can point at it.
        self.assertEqual(
            [payload["name"] for payload in studios],
            ["Parent Studio", "Child Studio"],
        )
        self.assertEqual(studios[0]["stash_ids"][0]["stash_id"], "parent-1")
        self.assertNotIn("parent_id", studios[0])
        self.assertEqual(studios[1]["parent_id"], "new-stu")

    def test_director_and_production_date_follow_the_identify_options(self):
        stash = self.stash(
            identify=identify_config({"director": {"strategy": "IGNORE"}})
        )
        self.run_import(stash)
        self.assertNotIn("director", stash.updated)
        self.assertEqual(stash.updated["production_date"], "2026-01-01")

    def test_merge_keeps_an_existing_value(self):
        self.scene["title"] = "Old"
        self.scene["director"] = "Old director"
        self.scene["production_date"] = "2025-12-31"
        stash = self.stash()
        self.run_import(stash)
        self.assertNotIn("title", stash.updated)
        self.assertNotIn("director", stash.updated)
        self.assertNotIn("production_date", stash.updated)

    def test_overwrite_replaces_an_existing_value(self):
        self.scene["title"] = "Old"
        stash = self.stash(
            identify=identify_config({"title": {"strategy": "OVERWRITE"}})
        )
        self.run_import(stash)
        self.assertEqual(stash.updated.get("title"), "Box title")

    def test_ignore_leaves_the_field_alone(self):
        self.scene["title"] = "Old"
        stash = self.stash(
            identify=identify_config({"title": {"strategy": "IGNORE"}})
        )
        self.run_import(stash)
        self.assertNotIn("title", stash.updated)

    def test_an_unknown_strategy_is_treated_as_merge(self):
        self.scene["title"] = "Old"
        stash = self.stash(
            identify=identify_config({"title": {"strategy": "NOT_A_STRATEGY"}})
        )
        self.run_import(stash)
        self.assertNotIn("title", stash.updated)

    def test_the_cover_and_organized_switches_are_followed(self):
        stash = self.stash(
            identify={
                "options": {"setCoverImage": False, "setOrganized": True},
                "sources": [],
            }
        )
        self.run_import(stash)
        self.assertNotIn("cover_image", stash.updated)
        self.assertTrue(stash.updated.get("organized"))

    def test_generate_runs_with_the_saved_settings(self):
        stash = self.stash(generate_defaults={"covers": True})
        self.run_import(
            stash,
            {"metadata": True, "create_missing": False, "generate": True},
        )
        self.assertTrue(stash.generated["covers"])
        self.assertEqual(stash.generated["sceneIDs"], ["scene-9"])

    def test_generate_is_off_by_default(self):
        stash = self.stash(generate_defaults={"covers": True})
        self.run_import(stash)
        self.assertIsNone(stash.generated)

    def test_no_box_duration_is_an_error(self):
        with self.conn:
            self.conn.execute(
                "UPDATE scenes SET duration=0 WHERE endpoint=? AND"
                " box_scene_id=?",
                (ENDPOINT, BOX_ID),
            )
        stash = self.stash()
        result = self.run_import(stash)
        self.assertEqual(result["status"], "error")
        self.assertEqual(downloads.get(self.conn, KEY)["error"], "no duration")
        self.assertEqual(stash.scanned, None)

    def test_a_folder_outside_the_library_is_refused(self):
        stash = FakeStash(stashes=["/elsewhere"], scenes=[self.scene])
        result = self.run_import(stash)
        self.assertEqual(result["status"], "error")
        self.assertEqual(
            downloads.get(self.conn, KEY)["error"], "not in library"
        )
        self.assertIsNone(stash.scanned)

    def test_a_download_that_is_not_done_is_not_imported(self):
        with self.conn:
            self.conn.execute(
                "UPDATE downloads SET status='downloading' WHERE scene_key=?",
                (KEY,),
            )
        stash = self.stash()
        result = self.run_import(stash)
        self.assertEqual(result["status"], "not done")
        self.assertEqual(stash.calls, [])

    def test_the_folder_is_translated_before_listing(self):
        # The ledger keeps the downloader path; the mapping names Stash's.
        downloads.update(
            self.conn, KEY, {"save_path": "/downloads/sdl-ABC-002"}
        )
        stash = self.stash()
        with mock.patch.object(
            files, "map_path", lambda _path, _mapping: self.folder
        ):
            result = self.run_import(stash)
        self.assertEqual(result["status"], "imported")

    def test_a_whisparr_row_uses_the_current_root_mapping(self):
        with self.conn:
            self.conn.execute(
                "UPDATE downloads SET provider='whisparr', content_path=?,"
                " path_from='/old', path_to='/wrong' WHERE scene_key=?",
                ("/whisparr/root", KEY),
            )
        stash = FakeStash(
            stashes=[self.dir],
            scenes=[self.scene],
            config={
                "whisparrRoots": json.dumps(
                    [{"root": "/whisparr/root", "stashPath": self.dir}]
                )
            },
        )
        result = self.run_import(stash)
        self.assertEqual(result["status"], "imported")


class ManualPickTest(unittest.TestCase):
    """The picker lists the row's videos and guards the chosen path."""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.conn = db.connect(db.db_path(self.folder.name))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        self.root = os.path.join(self.folder.name, "lib")
        self.scene = os.path.join(self.root, "sdl-ABC")
        os.makedirs(self.scene)
        for name, size in (("a.mp4", 20), ("b.mp4", 10), ("notes.txt", 1)):
            with open(os.path.join(self.scene, name), "wb") as handle:
                handle.write(b"x" * size)
        self.outside = os.path.join(self.folder.name, "outside.mp4")
        with open(self.outside, "wb") as handle:
            handle.write(b"x")
        downloads.record(
            self.conn,
            KEY,
            "qbittorrent",
            "magnet:?xt=1",
            "T",
            "/downloads/sdl-ABC",
            "h1",
            status="done",
        )
        downloads.update(self.conn, KEY, {"content_path": self.scene})
        self.stash = FakeStash(stashes=[self.root])

    def test_lists_a_whisparr_row_through_the_current_root_mapping(self):
        with self.conn:
            self.conn.execute(
                "UPDATE downloads SET provider='whisparr', content_path=?,"
                " path_from='/old', path_to='/wrong' WHERE scene_key=?",
                ("/whisparr/root/sdl-ABC", KEY),
            )
        stash = FakeStash(
            stashes=[self.root],
            config={
                "whisparrRoots": json.dumps(
                    [{"root": "/whisparr/root", "stashPath": self.root}]
                )
            },
        )
        with mock.patch.object(files, "probe_duration", return_value=None):
            result = pick.candidates(self.conn, stash, KEY)
        self.assertEqual(
            [item["path"] for item in result["files"]], ["a.mp4", "b.mp4"]
        )

    def test_lists_videos_largest_first(self):
        with mock.patch.object(files, "probe_duration", return_value=None):
            result = pick.candidates(self.conn, self.stash, KEY)
        self.assertEqual(
            [item["path"] for item in result["files"]], ["a.mp4", "b.mp4"]
        )
        self.assertEqual(result["files"][0]["size"], 20)

    def test_records_the_chosen_file(self):
        row = pick.choose_file(self.conn, self.stash, KEY, "b.mp4")
        self.assertEqual(row["import_file"], "b.mp4")
        self.assertEqual(row["status"], "importing")

    def test_refuses_a_path_outside_the_folder(self):
        with self.assertRaises(PluginError) as caught:
            pick.choose_file(
                self.conn, self.stash, KEY, "../outside.mp4"
            )
        self.assertEqual(caught.exception.code, "downloads.fileOutside")

    def test_refuses_a_file_that_is_not_a_video(self):
        with self.assertRaises(PluginError) as caught:
            pick.choose_file(self.conn, self.stash, KEY, "notes.txt")
        self.assertEqual(caught.exception.code, "downloads.fileNotVideo")

    def test_refuses_a_missing_file(self):
        with self.assertRaises(PluginError) as caught:
            pick.choose_file(self.conn, self.stash, KEY, "gone.mp4")
        self.assertEqual(caught.exception.code, "downloads.fileMissing")

    def test_refuses_an_empty_choice(self):
        with self.assertRaises(PluginError) as caught:
            pick.choose_file(self.conn, self.stash, KEY, "  ")
        self.assertEqual(caught.exception.code, "downloads.fileRequired")

    def test_refresh_needs_an_imported_row(self):
        with self.assertRaises(PluginError) as caught:
            pick.refresh(self.conn, self.stash, KEY, metadata=True)
        self.assertEqual(caught.exception.code, "downloads.notImported")
