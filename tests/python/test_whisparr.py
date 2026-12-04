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
    def __init__(self, config=None, args=None, stash=None):
        self.config = config or {}
        self.args = args or {}
        self.stash = stash

    def raw_arg(self, key, default=None):
        return self.args.get(key, default)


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
