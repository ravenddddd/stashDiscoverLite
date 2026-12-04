"""The Whisparr integration's settings side: the client and the connection check.

The check is also the settings card's options source, so these cases cover
both what it accepts (version, root folder, mapping) and what it passes back
(profiles, root folders, health).
"""

import json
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
from backend.services import importer  # noqa: E402
from backend.services import whisparr as whisparr_service  # noqa: E402
from backend.store import db, downloads, schema  # noqa: E402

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
        "/health": (200, []),
    }
    base.update(extra or {})
    return base


def respond(table):
    def request(url, method="GET", data=None, headers=None, timeout=30):
        path = url.split("/api/v3", 1)[1]
        status, body = table.get(path, (404, ""))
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


def ctx_for(folder, **overrides):
    args = {
        "url": ENDPOINT,
        "api_key": "k",
        "quality_profile_id": "1",
        "root_folder": "/data/whisparr",
        "stash_path": folder,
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
        self.assertEqual(caught.exception.code, "whisparr.keyRejected")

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


class CheckTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def run_check(self, table=None, **overrides):
        with mock.patch.object(
            whisparr_service.net, "request", side_effect=respond(table or routes())
        ), mock.patch.object(
            importer,
            "stash_paths",
            return_value=[self.folder.name],
        ), mock.patch.object(
            importer, "system_info", return_value={"workingDir": "/"}
        ):
            return whisparr_ops.test(ctx_for(self.folder.name, **overrides))

    def test_a_complete_setup_passes_and_returns_the_options(self):
        result = self.run_check()
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["detail"]["code"], "whisparr.ready")
        self.assertEqual(result["version"], "3.6.6")
        self.assertEqual(
            result["quality_profiles"],
            [{"id": 1, "name": "HD"}, {"id": 2, "name": "4K"}],
        )
        self.assertEqual(
            result["root_folders"][0]["path"], "/data/whisparr"
        )
        self.assertTrue(result["mapping"]["in_library"])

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
        self.assertEqual(result["detail"]["code"], "whisparr.missing")

    def test_the_profile_must_be_chosen_and_known(self):
        missing = self.run_check(quality_profile_id="")
        self.assertEqual(missing["detail"]["code"], "whisparr.noProfile")
        unknown = self.run_check(quality_profile_id="9")
        self.assertEqual(
            unknown["detail"]["code"], "whisparr.profileUnknown"
        )

    def test_the_root_folder_must_be_chosen_and_known(self):
        missing = self.run_check(root_folder="")
        self.assertEqual(missing["detail"]["code"], "whisparr.noRootFolder")
        unknown = self.run_check(root_folder="/elsewhere")
        self.assertEqual(
            unknown["detail"]["code"], "whisparr.rootFolderUnknown"
        )

    def test_the_mapping_must_exist_and_be_inside_a_library(self):
        missing = self.run_check(stash_path="")
        self.assertEqual(missing["detail"]["code"], "whisparr.mappingMissing")
        gone = self.run_check(stash_path=self.folder.name + "/missing")
        self.assertEqual(
            gone["detail"]["code"], "whisparr.mappingMissingPath"
        )
        with mock.patch.object(importer, "library_path", return_value=""):
            outside = self.run_check()
        self.assertEqual(
            outside["detail"]["code"], "whisparr.mappingNotLibrary"
        )

    def test_an_unreadable_health_list_does_not_fail_the_check(self):
        result = self.run_check(
            routes({"/health": (500, "boom")})
        )
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["health"], [])

    def test_health_warnings_are_shown(self):
        result = self.run_check(
            routes(
                {
                    "/health": (
                        200,
                        [{"type": "warning", "message": "No indexers"}],
                    )
                }
            )
        )
        self.assertEqual(result["health"][0]["message"], "No indexers")

    def test_a_key_rejection_is_a_failure_with_a_hint(self):
        result = self.run_check(
            {"/system/status": (401, ""), "/qualityprofile": (401, "")}
        )
        self.assertEqual(
            result["detail"]["code"], "whisparr.keyRejected"
        )
        self.assertEqual(
            result["hint"]["code"], "whisparr.keyRejectedHint"
        )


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
            "whisparrRootFolder": "/stash/archived",
            "whisparrStashPath": "/data/Downloads/archived",
        }
        cfg.update(overrides)
        return cfg

    def ctx(self, **overrides):
        args = {
            "endpoint": "https://stashdb.org/graphql",
            "scene_id": "01a2",
            "title": "A scene",
            "code": "ABC-1",
        }
        args.update(overrides)
        return FakeCtx(
            config=self.config(),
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
            if path == "/system/status":
                return 200, json.dumps({"version": "3.6.6"}), {}
            return 404, "", {}

        return request

    def run_push(self, **ctx_args):
        ctx = self.ctx(**ctx_args)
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
        for key, code in (
            ("whisparrQualityProfileId", "whisparr.noProfile"),
            ("whisparrRootFolder", "whisparr.noRootFolder"),
            ("whisparrStashPath", "whisparr.mappingMissing"),
        ):
            with self.assertRaises(PluginError) as caught:
                whisparr_ops.push(FakeCtx(config=self.config(**{key: ""})))
            self.assertEqual(caught.exception.code, code)
