"""The Whisparr provider's settings side: the client and the connection check.

The check is also the settings card's options source, so these cases cover
both what it accepts (version, root folder, mapping) and what it passes back
(profiles and root folders).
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
from backend.ops import whisparr as whisparr_ops  # noqa: E402
from backend.services import importer, path_marker  # noqa: E402
from backend.services.whisparr import client as whisparr_service  # noqa: E402
from backend.store import db, downloads, fields, schema  # noqa: E402
from backend.store.mirrors import owned as owned_store  # noqa: E402

ENDPOINT = "http://whisparr.test:6969"


def routes(extra=None):
    """The minimal Whisparr a passing check needs, plus per-test overrides."""
    base = {
        "/system/status": (200, {"version": "3.6.6"}),
        "/qualityprofile": (
            200,
            [{"id": 1, "name": "HD"}, {"id": 2, "name": "4K"}],
        ),
        "/rootfolder": (200, [{"path": "/data/whisparr", "freeSpace": 123}]),
        "/tag": (200, [{"id": 3, "label": "stashdiscover"}]),
    }
    base.update(extra or {})
    return base


def respond(table, listing=None):
    def request(url, method="GET", data=None, headers=None, timeout=30):
        path = url.split("/api/v3", 1)[1].split("?", 1)[0]
        if path in table:
            status, body = table[path]
        elif path == "/filesystem" and listing is not None:
            status, body = 200, [
                {"name": name, "path": os.path.join("/data/whisparr", name)}
                for name in listing()
            ]
        else:
            status, body = 404, ""
        if isinstance(body, (dict, list)):
            body = json.dumps(body)
        return status, body, {}

    return request


class FakeCtx:
    def __init__(self, config=None, args=None, stash=None, plugin_dir=""):
        self.config = config or {}
        self.args = args or {}
        self.stash = stash
        self.plugin_dir = plugin_dir

    def raw_arg(self, key, default=None):
        return self.args.get(key, default)

    def arg(self, key, default=""):
        value = self.args.get(key, default)
        return default if value is None else value


def roots_for(folder, **overrides):
    entry = {"root": "/data/whisparr", "stashPath": folder}
    entry.update(overrides)
    return json.dumps([entry])


def ctx_for(folder, **overrides):
    args = {
        "url": ENDPOINT,
        "api_key": "k",
        "quality_profile_id": "1",
        "roots": roots_for(folder),
    }
    args.update(overrides)
    return FakeCtx(args=args)


class TransportTest(unittest.TestCase):
    def test_the_api_key_is_sent_and_json_is_parsed(self):
        cfg = {"whisparrUrl": ENDPOINT + "/", "whisparrApiKey": "secret"}
        with mock.patch.object(
            whisparr_service.net,
            "request",
            return_value=(200, '{"version": "3.6.6"}', {}),
        ) as request:
            result = whisparr_service.status(cfg)
        self.assertEqual(result["version"], "3.6.6")
        self.assertEqual(
            request.call_args[0][0], ENDPOINT + "/api/v3/system/status"
        )
        self.assertEqual(request.call_args[1]["headers"]["X-Api-Key"], "secret")

    def test_a_pasted_api_suffix_is_not_doubled(self):
        cfg = {
            "whisparrUrl": ENDPOINT + "/api/v3/",
            "whisparrApiKey": "k",
        }
        with mock.patch.object(
            whisparr_service.net,
            "request",
            return_value=(200, "{}", {}),
        ) as request:
            whisparr_service.status(cfg)
        self.assertEqual(
            request.call_args[0][0], ENDPOINT + "/api/v3/system/status"
        )

    def test_a_rejected_key_is_a_catalog_error(self):
        with mock.patch.object(
            whisparr_service.net, "request", return_value=(401, "", {})
        ):
            with self.assertRaises(PluginError) as caught:
                whisparr_service.status({"whisparrUrl": ENDPOINT})
        self.assertEqual(caught.exception.code, "common.keyRejected")

    def test_an_unreachable_service_names_the_host(self):
        with mock.patch.object(
            whisparr_service.net, "request", return_value=(0, "refused", {})
        ):
            with self.assertRaises(PluginError) as caught:
                whisparr_service.status({"whisparrUrl": ENDPOINT})
        self.assertEqual(caught.exception.code, "common.unreachable")
        self.assertEqual(caught.exception.params["host"], "whisparr.test:6969")

    def test_a_200_that_is_not_json_is_a_bad_response(self):
        with mock.patch.object(
            whisparr_service.net, "request", return_value=(200, "<html>", {})
        ):
            with self.assertRaises(PluginError) as caught:
                whisparr_service.status({"whisparrUrl": ENDPOINT})
        self.assertEqual(caught.exception.code, "whisparr.badResponse")

    def test_filesystem_lists_names_from_both_response_shapes(self):
        cases = [
            [
                {
                    "name": "sdl-probe-x.txt",
                    "path": "/data/whisparr/sdl-probe-x.txt",
                }
            ],
            {
                "directories": [
                    {"name": "folder", "path": "/data/whisparr/folder"}
                ],
                "files": [
                    {
                        "name": "sdl-probe-x.txt",
                        "path": "/data/whisparr/sdl-probe-x.txt",
                    }
                ],
            },
        ]
        for payload in cases:
            with mock.patch.object(
                whisparr_service.net,
                "request",
                return_value=(200, json.dumps(payload), {}),
            ) as request:
                names = whisparr_service.filesystem_names(
                    {"whisparrUrl": ENDPOINT, "whisparrApiKey": "k"},
                    "/data/whisparr",
                )
            self.assertIn("sdl-probe-x.txt", names)
            url = request.call_args[0][0]
            self.assertIn("/api/v3/filesystem?", url)
            self.assertIn("includeFiles=true", url)

    def test_a_200_filesystem_body_that_is_not_json_is_a_bad_response(self):
        with mock.patch.object(
            whisparr_service.net, "request", return_value=(200, "<html>", {})
        ):
            with self.assertRaises(PluginError) as caught:
                whisparr_service.filesystem_names(
                    {"whisparrUrl": ENDPOINT, "whisparrApiKey": "k"},
                    "/data/whisparr",
                )
        self.assertEqual(caught.exception.code, "whisparr.badResponse")


class CheckTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def run_check(self, table=None, **overrides):
        with mock.patch.object(
            whisparr_service.net,
            "request",
            side_effect=respond(
                table or routes(), lambda: os.listdir(self.folder.name)
            ),
        ), mock.patch.object(
            importer,
            "stash_paths",
            return_value=[self.folder.name],
        ), mock.patch.object(
            importer, "system_info", return_value={"workingDir": "/"}
        ):
            return whisparr_ops.test(ctx_for(self.folder.name, **overrides))

    def probe_markers(self):
        return [
            name
            for name in os.listdir(self.folder.name)
            if name.startswith(path_marker.PREFIX)
        ]

    def test_a_complete_setup_passes_and_returns_the_options(self):
        result = self.run_check()
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["detail"]["code"], "common.ready")
        self.assertEqual(result["version"], "3.6.6")
        self.assertEqual(
            result["quality_profiles"],
            [{"id": 1, "name": "HD"}, {"id": 2, "name": "4K"}],
        )
        self.assertEqual(
            result["root_folders"][0]["path"], "/data/whisparr"
        )
        self.assertEqual(result["tags"], [{"id": 3, "label": "stashdiscover"}])
        self.assertTrue(result["mappings"][0]["in_library"])
        self.assertTrue(result["tested"])
        self.assertEqual(self.probe_markers(), [])

    def test_connection_only_skips_profile_and_root_validation(self):
        result = self.run_check(
            quality_profile_id="",
            roots="[]",
            connection_only=True,
        )
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["version"], "3.6.6")
        self.assertEqual(
            result["quality_profiles"],
            [{"id": 1, "name": "HD"}, {"id": 2, "name": "4K"}],
        )
        self.assertEqual(result["root_folders"][0]["path"], "/data/whisparr")

    def test_download_only_does_not_need_a_stash_mapping(self):
        result = self.run_check(
            roots=json.dumps([{"root": "/data/whisparr", "stashPath": ""}]),
            download_only=True,
        )
        self.assertEqual(result["state"], "ok")
        self.assertEqual(self.probe_markers(), [])

    def test_a_v2_version_is_refused(self):
        result = self.run_check(
            routes({"/system/status": (200, {"version": "2.3.0"})})
        )
        self.assertEqual(result["state"], "fail")
        self.assertEqual(
            result["detail"]["code"], "whisparr.versionUnsupported"
        )
        self.assertEqual(
            result["hint"]["code"], "whisparr.versionUnsupportedHint"
        )

    def test_a_missing_url_or_key_fails_without_a_request(self):
        with mock.patch.object(whisparr_service.net, "request") as request:
            result = whisparr_ops.test(
                FakeCtx(args={"url": "", "api_key": "", "stash_path": ""})
            )
        request.assert_not_called()
        self.assertEqual(result["detail"]["code"], "common.missingConfig")
        self.assertEqual(result["detail"]["params"]["product"], "Whisparr")

    def test_the_profile_must_be_chosen_and_known(self):
        missing = self.run_check(quality_profile_id="")
        self.assertEqual(missing["detail"]["code"], "whisparr.noProfile")
        unknown = self.run_check(quality_profile_id="9")
        self.assertEqual(
            unknown["detail"]["code"], "whisparr.profileUnknown"
        )

    def test_every_root_folder_must_exist_in_whisparr(self):
        missing = self.run_check(
            roots=json.dumps([{"root": "", "stashPath": self.folder.name}])
        )
        self.assertEqual(
            missing["detail"][0]["code"], "whisparr.mappingRootMissing"
        )
        unknown = self.run_check(
            roots=json.dumps(
                [{"root": "/elsewhere", "stashPath": self.folder.name}]
            )
        )
        self.assertEqual(
            unknown["detail"][0]["code"], "whisparr.rootFolderUnknown"
        )
        self.assertEqual(
            unknown["detail"][0]["params"],
            {"root": "/elsewhere", "path": self.folder.name},
        )

    def test_download_only_reports_an_unknown_root_without_a_mapping_path(self):
        result = self.run_check(
            roots=json.dumps(
                [{"root": "/elsewhere", "stashPath": ""}]
            ),
            download_only=True,
        )
        self.assertEqual(result["state"], "fail")
        self.assertEqual(
            result["detail"][0]["code"], "whisparr.rootFolderUnknownBare"
        )
        self.assertEqual(
            result["detail"][0]["params"], {"root": "/elsewhere"}
        )

    def test_every_mapping_must_have_a_visible_stash_path(self):
        missing = self.run_check(roots=roots_for(self.folder.name, stashPath=""))
        self.assertEqual(missing["detail"][0]["code"], "whisparr.mappingMissing")
        self.assertEqual(
            missing["detail"][0]["params"], {"root": "/data/whisparr"}
        )
        gone = self.run_check(
            roots=roots_for(self.folder.name + "/missing")
        )
        self.assertEqual(
            gone["detail"][0]["code"], "whisparr.mappingMissingPath"
        )
        self.assertEqual(
            gone["detail"][0]["params"],
            {"root": "/data/whisparr", "path": self.folder.name + "/missing"},
        )
        with mock.patch.object(importer, "library_path", return_value=""):
            outside = self.run_check()
        self.assertEqual(
            outside["detail"][0]["code"], "whisparr.mappingNotLibrary"
        )
        self.assertEqual(
            outside["detail"][0]["params"],
            {"root": "/data/whisparr", "path": self.folder.name},
        )

    def test_a_mapping_whisparr_cannot_see_is_refused(self):
        result = self.run_check(routes({"/filesystem": (200, [])}))
        self.assertEqual(result["state"], "fail")
        self.assertEqual(
            result["detail"][0]["code"], "whisparr.mappingNotVisible"
        )
        self.assertEqual(
            result["detail"][0]["params"],
            {"root": "/data/whisparr", "path": self.folder.name},
        )
        self.assertEqual(self.probe_markers(), [])

    def test_a_mapping_stash_cannot_write_is_refused(self):
        with mock.patch.object(
            path_marker, "write", side_effect=OSError("permission denied")
        ):
            result = self.run_check()
        self.assertEqual(result["state"], "fail")
        self.assertEqual(result["detail"][0]["code"], "whisparr.mappingNoWrite")
        self.assertEqual(
            result["detail"][0]["params"],
            {"root": "/data/whisparr", "path": self.folder.name},
        )

    def test_a_failed_filesystem_probe_reports_the_error_and_cleans_up(self):
        result = self.run_check(routes({"/filesystem": (500, "boom")}))
        self.assertEqual(result["state"], "fail")
        self.assertEqual(
            result["detail"][0]["code"], "whisparr.mappingProbeFailed"
        )
        self.assertEqual(
            result["detail"][0]["params"],
            {"root": "/data/whisparr", "path": self.folder.name},
        )
        self.assertEqual(result["hint"]["code"], "whisparr.httpError")
        self.assertEqual(self.probe_markers(), [])

    def test_a_mapping_can_skip_the_probe(self):
        with mock.patch.object(path_marker, "write") as write, mock.patch.object(
            whisparr_service, "filesystem_names"
        ) as names:
            result = self.run_check(roots=roots_for(self.folder.name, probe=False))
        write.assert_not_called()
        names.assert_not_called()
        self.assertEqual(result["state"], "ok")
        self.assertFalse(result["tested"])

    def test_every_bad_mapping_is_named(self):
        roots = json.dumps(
            [
                {
                    "root": "/data/whisparr",
                    "stashPath": self.folder.name + "/missing",
                },
                {"root": "/data/other", "stashPath": self.folder.name},
            ]
        )
        result = self.run_check(
            routes(
                {
                    "/rootfolder": (
                        200,
                        [
                            {"path": "/data/whisparr", "freeSpace": 1},
                            {"path": "/data/other", "freeSpace": 1},
                        ],
                    ),
                    "/filesystem": (200, []),
                }
            ),
            roots=roots,
        )
        self.assertEqual(result["state"], "fail")
        self.assertIsInstance(result["detail"], list)
        self.assertEqual(
            [item["code"] for item in result["detail"]],
            ["whisparr.mappingMissingPath", "whisparr.mappingNotVisible"],
        )
        self.assertEqual(
            result["detail"][0]["params"],
            {"root": "/data/whisparr", "path": self.folder.name + "/missing"},
        )
        self.assertEqual(
            result["detail"][1]["params"],
            {"root": "/data/other", "path": self.folder.name},
        )
        self.assertEqual(self.probe_markers(), [])

    def test_no_mapping_at_all_is_refused_before_any_path_check(self):
        result = self.run_check(roots="[]")
        self.assertEqual(result["detail"]["code"], "whisparr.noRootFolder")

    def test_a_key_rejection_is_a_failure(self):
        result = self.run_check(
            {"/system/status": (401, ""), "/qualityprofile": (401, "")}
        )
        self.assertEqual(
            result["detail"]["code"], "common.keyRejected"
        )
        self.assertIsNone(result["hint"])


class PushTest(unittest.TestCase):
    """Handing a scene over: the movie, the search and the ledger row."""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.conn = db.connect(db.db_path(self.folder.name))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        self.requests = []

    def config(self, **overrides):
        cfg = {
            "whisparrUrl": ENDPOINT,
            "whisparrApiKey": "k",
            "whisparrEnabled": True,
            "whisparrQualityProfileId": "1",
            "whisparrRoots": json.dumps(
                [
                    {
                        "root": "/stash/archived",
                        "stashPath": "/data/Downloads/archived",
                    }
                ]
            ),
            "whisparrMovieTagIds": json.dumps(["3"]),
            "whisparrGroupId": "g1",
            "whisparrGroupName": "JAV",
            "whisparrTagIds": json.dumps(["11", "12"]),
        }
        cfg.update(overrides)
        return cfg

    def ctx(self, config=None, **overrides):
        args = {
            "endpoint": "https://stashdb.org/graphql",
            "scene_id": "01a2",
            "title": "A scene",
            "code": "ABC-1",
        }
        args.update(overrides)
        return FakeCtx(
            config=config or self.config(),
            args=args,
            stash=None,
            plugin_dir=self.folder.name,
        )

    def router(self, movie=None):
        def request(url, method="GET", data=None, headers=None, timeout=30):
            self.requests.append((method, url, data))
            path = url.split("/api/v3", 1)[1]
            if path.startswith("/movie?stashId="):
                return 200, json.dumps([movie] if movie else []), {}
            if method == "POST" and path == "/movie":
                return 201, json.dumps({"id": 42, "title": "A scene"}), {}
            if method == "POST" and path == "/command":
                return 201, json.dumps({"id": 7}), {}
            if method == "PUT" and path.startswith("/movie/"):
                return 200, json.dumps(movie or {}), {}
            if path == "/system/status":
                return 200, json.dumps({"version": "3.6.6"}), {}
            return 404, "", {}

        return request

    def run_push(self, config=None, **ctx_args):
        ctx = self.ctx(config=config, **ctx_args)
        with mock.patch.object(
            whisparr_service.net, "request", side_effect=self.router()
        ):
            return whisparr_ops.push(ctx)

    def row(self, key="https://stashdb.org/graphql:01a2"):
        return downloads.get(self.conn, key)

    def test_a_new_scene_is_added_searched_and_recorded(self):
        result = self.run_push()
        self.assertEqual(result["state"], "requested")
        self.assertEqual(result["movie_id"], "42")
        add = next(
            data
            for method, url, data in self.requests
            if method == "POST" and url.endswith("/api/v3/movie")
        )
        payload = json.loads(add)
        self.assertEqual(payload["foreignId"], "01a2")
        self.assertEqual(payload["qualityProfileId"], 1)
        self.assertEqual(payload["rootFolderPath"], "/stash/archived")
        self.assertTrue(payload["monitored"])
        self.assertEqual(payload["tags"], [3])
        command = next(
            data
            for method, url, data in self.requests
            if method == "POST" and url.endswith("/api/v3/command")
        )
        self.assertEqual(
            json.loads(command), {"name": "MoviesSearch", "movieIds": [42]}
        )
        row = self.row()
        self.assertEqual(row["provider"], "whisparr")
        self.assertEqual(row["status"], "requested")
        self.assertEqual(row["external_id"], "42")
        self.assertEqual(row["command_id"], "7")
        self.assertEqual(row["track_upgrades"], 1)
        # The import maps Whisparr's root onto the Stash spelling.
        self.assertEqual(row["path_from"], "/stash/archived")
        self.assertEqual(row["path_to"], "/data/Downloads/archived")
        # The import actions come from the Whisparr settings, not a downloader
        # policy.
        self.assertEqual(json.loads(row["group_id"]), ["g1"])
        self.assertEqual(json.loads(row["tag_ids"]), [11, 12])

    def test_download_only_records_no_import_half(self):
        result = self.run_push(config=self.config(whisparrDownloadOnly=True))
        self.assertEqual(result["state"], "requested")
        row = self.row()
        self.assertEqual(row["import_enabled"], 0)
        self.assertEqual(row["path_from"], "")
        self.assertEqual(row["path_to"], "")
        self.assertEqual(json.loads(row["group_id"]), [])
        self.assertEqual(json.loads(row["tag_ids"]), [])
        add = next(
            data
            for method, url, data in self.requests
            if method == "POST" and url.endswith("/api/v3/movie")
        )
        self.assertEqual(json.loads(add)["tags"], [3])

    def test_download_only_does_not_require_a_stash_mapping(self):
        config = self.config(
            whisparrDownloadOnly=True,
            whisparrRoots=json.dumps(
                [{"root": "/stash/archived", "stashPath": ""}]
            ),
        )
        result = self.run_push(config=config)
        self.assertEqual(result["state"], "requested")
        self.assertEqual(self.row()["import_enabled"], 0)

    def test_an_existing_movie_without_a_file_is_reused_and_searched(self):
        movie = {"id": 9, "hasFile": False}
        ctx = self.ctx()
        with mock.patch.object(
            whisparr_service.net,
            "request",
            side_effect=self.router(movie=movie),
        ):
            result = whisparr_ops.push(ctx)
        self.assertEqual(result["movie_id"], "9")
        self.assertFalse(
            any(
                method == "POST" and url.endswith("/api/v3/movie")
                for method, url, _data in self.requests
            )
        )
        self.assertTrue(
            any(
                method == "POST" and url.endswith("/api/v3/command")
                for method, url, _data in self.requests
            )
        )
        self.assertEqual(self.row()["external_id"], "9")

    def test_an_existing_file_waits_for_the_import(self):
        movie = {
            "id": 9,
            "hasFile": True,
            "movieFile": {"path": "/stash/archived/A scene.mkv"},
        }
        ctx = self.ctx()
        with mock.patch.object(
            whisparr_service.net,
            "request",
            side_effect=self.router(movie=movie),
        ):
            result = whisparr_ops.push(ctx)
        self.assertEqual(result["state"], "done")
        self.assertFalse(
            any(
                method == "POST" and url.endswith("/api/v3/command")
                for method, url, _data in self.requests
            )
        )
        row = self.row()
        self.assertEqual(row["status"], "done")
        self.assertEqual(row["content_path"], "/stash/archived/A scene.mkv")
        self.assertEqual(row["external_id"], "9")

    def test_a_non_stashdb_endpoint_is_refused_before_any_request(self):
        ctx = self.ctx(endpoint="https://javstash.org/graphql")
        with mock.patch.object(whisparr_service.net, "request") as request:
            with self.assertRaises(PluginError) as caught:
                whisparr_ops.push(ctx)
        request.assert_not_called()
        self.assertEqual(caught.exception.code, "whisparr.notStashdb")
        self.assertIsNone(self.row("https://javstash.org/graphql:01a2"))

    def test_a_direct_download_blocks_the_push(self):
        downloads.record(
            self.conn,
            "https://stashdb.org/graphql:01a2",
            "qbittorrent",
            "http://qb",
            "A scene",
            "/downloads",
            status="downloading",
        )
        with self.assertRaises(PluginError) as caught:
            self.run_push()
        self.assertEqual(caught.exception.code, "push.alreadyDownloading")

    def test_a_scene_already_in_the_library_is_refused(self):
        owned_store.refresh_owned(
            self.conn,
            {fields.stash_key("https://stashdb.org/graphql", "01a2"): "1"},
        )
        with self.assertRaises(PluginError) as caught:
            self.run_push()
        self.assertEqual(caught.exception.code, "push.alreadyOwned")
        self.assertEqual(self.requests, [])

    def test_a_whisparr_row_answers_its_state_instead_of_pushing_again(self):
        downloads.record(
            self.conn,
            "https://stashdb.org/graphql:01a2",
            "whisparr",
            ENDPOINT,
            "A scene",
            "/stash/archived",
            status="downloading",
            external_id="9",
            track_upgrades=True,
        )
        with mock.patch.object(whisparr_service.net, "request") as request:
            result = whisparr_ops.push(self.ctx())
        request.assert_not_called()
        self.assertEqual(result["state"], "downloading")
        self.assertEqual(result["movie_id"], "9")

    def test_the_switch_and_the_configuration_gate_the_push(self):
        with self.assertRaises(PluginError) as caught:
            whisparr_ops.push(FakeCtx(config=self.config(whisparrEnabled=False)))
        self.assertEqual(caught.exception.code, "whisparr.disabled")
        with self.assertRaises(PluginError) as caught:
            whisparr_ops.push(FakeCtx(config={}))
        self.assertEqual(caught.exception.code, "whisparr.disabled")

    def test_the_saved_choices_are_required(self):
        with self.assertRaises(PluginError) as caught:
            whisparr_ops.push(
                FakeCtx(config=self.config(whisparrQualityProfileId=""))
            )
        self.assertEqual(caught.exception.code, "whisparr.noProfile")
        with self.assertRaises(PluginError) as caught:
            whisparr_ops.push(FakeCtx(config=self.config(whisparrRoots="[]")))
        self.assertEqual(caught.exception.code, "whisparr.noRootFolder")
        with self.assertRaises(PluginError) as caught:
            whisparr_ops.push(
                FakeCtx(
                    config=self.config(
                        whisparrRoots=json.dumps(
                            [{"root": "/stash/archived", "stashPath": ""}]
                        )
                    )
                )
            )
        self.assertEqual(caught.exception.code, "whisparr.mappingMissing")

    def test_the_push_dialog_overrides_one_push(self):
        result = self.run_push(
            root="/stash/incoming",
            stash_path="/data/Downloads/incoming",
            quality_profile_id="2",
            movie_tags=json.dumps(["4"]),
            group_id="",
            group_name="",
            tag_ids=json.dumps(["12"]),
        )
        self.assertEqual(result["state"], "requested")
        add = next(
            data
            for method, url, data in self.requests
            if method == "POST" and url.endswith("/api/v3/movie")
        )
        payload = json.loads(add)
        self.assertEqual(payload["rootFolderPath"], "/stash/incoming")
        self.assertEqual(payload["qualityProfileId"], 2)
        self.assertEqual(payload["tags"], [4])
        row = self.row()
        self.assertEqual(row["path_from"], "/stash/incoming")
        self.assertEqual(row["path_to"], "/data/Downloads/incoming")
        self.assertEqual(json.loads(row["group_id"]), [])
        self.assertEqual(json.loads(row["tag_ids"]), [12])

    def test_reusing_a_movie_adds_only_the_missing_tags(self):
        movie = {"id": 9, "hasFile": False, "tags": [1]}
        with mock.patch.object(
            whisparr_service.net,
            "request",
            side_effect=self.router(movie=movie),
        ):
            whisparr_ops.push(self.ctx())
        sent = next(
            data
            for method, url, data in self.requests
            if method == "PUT" and "/movie/" in url
        )
        self.assertEqual(json.loads(sent)["tags"], [1, 3])
