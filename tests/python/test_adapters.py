"""The three adapters: Stash's API, its SQLite file, and the HTTP helper."""

import json
import os
import pathlib
import sqlite3
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend import PLUGIN_ID  # noqa: E402
from backend.adapters import net, stash_db  # noqa: E402
from backend.adapters.stash import StashApi  # noqa: E402


class FakeResponse:
    """What `urlopen` hands back, as much of it as the callers read."""

    def __init__(self, body, status=200, headers=None):
        self._body = body.encode("utf-8")
        self.status = status
        self.headers = headers or {}

    def read(self, *_args):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False


class StashDbTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="sdl space ")
        self.addCleanup(self._tmp.cleanup)

    def test_the_attach_survives_a_path_with_a_space(self):
        # The plugin's own check: a database under "My Stash" used to fail
        # with "unable to open database".
        path = os.path.join(self._tmp.name, "a b.sqlite")
        source = sqlite3.connect(path)
        source.execute("CREATE TABLE t (x)")
        source.execute("INSERT INTO t VALUES (1)")
        source.commit()
        source.close()

        # `uri=True` is what makes `file:...?mode=ro` a URI; the plugin's own
        # connection is opened that way (`store/db.connect`).
        conn = sqlite3.connect(":memory:", uri=True)
        try:
            with stash_db.read_only(conn, path) as name:
                value = conn.execute(
                    "SELECT x FROM {}.t".format(name)
                ).fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(value, 1)

    def test_the_uri_escapes_the_path_and_reads_only(self):
        uri = stash_db.attach_uri("C:\\My Stash\\stash-go.sqlite")
        self.assertEqual(uri, "file:C:/My%20Stash/stash-go.sqlite?mode=ro")


class NetTest(unittest.TestCase):
    def test_a_request_does_not_write_into_the_callers_headers(self):
        seen = {}

        def fake(req, timeout=None):
            seen["headers"] = dict(req.headers)
            return FakeResponse("ok")

        headers = {}
        with mock.patch("urllib.request.urlopen", side_effect=fake):
            status, body, _ = net.request(
                "http://host/api",
                method="POST",
                data={"username": "u"},
                headers=headers,
            )

        self.assertEqual(status, 200)
        self.assertEqual(body, "ok")
        self.assertEqual(headers, {})
        self.assertEqual(
            {k.lower(): v for k, v in seen["headers"].items()}.get(
                "content-type"
            ),
            "application/x-www-form-urlencoded",
        )


class StashApiTest(unittest.TestCase):
    def api(self):
        return StashApi({})

    def test_a_non_json_answer_is_a_readable_error(self):
        with mock.patch(
            "urllib.request.urlopen", return_value=FakeResponse("<html>login")
        ):
            with self.assertRaises(RuntimeError) as caught:
                self.api().graphql("query{__typename}")
        self.assertIn("non-JSON", str(caught.exception))

    def test_a_null_data_answer_reads_as_empty(self):
        with mock.patch(
            "urllib.request.urlopen",
            return_value=FakeResponse(json.dumps({"data": None})),
        ):
            self.assertEqual(self.api().graphql("query{__typename}"), {})

    def test_the_configuration_is_read_once(self):
        api = self.api()
        calls = []

        def graphql(*_args, **_kwargs):
            calls.append(1)
            return {"configuration": {"plugins": {PLUGIN_ID: {"a": 1}}}}

        api.graphql = graphql
        self.assertEqual(api.config(), {"a": 1})
        self.assertEqual(api.config(), {"a": 1})
        self.assertEqual(len(calls), 1)

    def test_the_boxes_read_also_caches_the_plugin_config(self):
        api = self.api()
        calls = []

        def graphql(*_args, **_kwargs):
            calls.append(1)
            return {
                "configuration": {
                    "general": {"stashBoxes": []},
                    "plugins": {PLUGIN_ID: {"sourceRateLimits": "{}"}},
                }
            }

        api.graphql = graphql
        api.stash_boxes()
        self.assertEqual(api.config(), {"sourceRateLimits": "{}"})
        self.assertEqual(len(calls), 1)

    def test_the_boxes_are_read_once(self):
        api = self.api()
        calls = []

        def graphql(*_args, **_kwargs):
            calls.append(1)
            return {
                "configuration": {
                    "general": {
                        "stashBoxes": [
                            {
                                "name": "A",
                                "endpoint": "https://a.test/graphql",
                                "api_key": "k",
                                "max_requests_per_minute": 0,
                            }
                        ]
                    }
                }
            }

        api.graphql = graphql
        first = api.stash_boxes()
        self.assertEqual(first[0]["endpoint"], "https://a.test/graphql")
        self.assertEqual(api.stash_boxes(), first)
        self.assertEqual(len(calls), 1)
