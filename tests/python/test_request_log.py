"""The source request log: what one attempt writes, and what reads give back.

`services/source/client.py`'s `query()` is the only writer; these tests drive it with a
fake HTTP layer, then read the aggregates the settings page asks for.
"""

import io
import json
import pathlib
import sys
import tempfile
import unittest
import urllib.error
from email.message import Message
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core import version as package_version  # noqa: E402
from backend.services.source import client as box_service  # noqa: E402
from backend.store import db, requests, schema  # noqa: E402

ENDPOINT = "https://box.test/graphql"
BOX = {"endpoint": ENDPOINT, "name": "Test Box", "api_key": "k"}


class FakeResponse:
    def __init__(self, body):
        self._body = body.encode("utf-8")
        self.status = 200

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


def http_error(code, retry_after=None):
    headers = Message()
    if retry_after is not None:
        headers["Retry-After"] = str(retry_after)
    return urllib.error.HTTPError(ENDPOINT, code, "error", headers, io.BytesIO(b""))


def page_body(returned=2, total=42):
    scenes = [{"id": "scene-{}".format(index)} for index in range(returned)]
    return json.dumps(
        {"data": {"queryScenes": {"count": total, "scenes": scenes}}}
    )


class RequestLogTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = self._tmp.name
        requests.configure(self.dir, "catalog.stream")
        # The throttle is per process; a test starts from a clean slate.
        box_service._last_request.clear()

    def tearDown(self):
        requests.close()
        self._tmp.cleanup()

    def connect(self):
        conn = db.connect(db.db_path(self.dir))
        # The recorder brings the schema up itself; a test that writes or
        # reads before any request has to do the same.
        schema.ensure_schema(conn)
        return conn

    def rows(self):
        conn = self.connect()
        try:
            return conn.execute(
                "SELECT endpoint, op, caller, attempt, status, outcome,"
                " page, per_page, returned, total, error, vars"
                " FROM box_requests ORDER BY id"
            ).fetchall()
        finally:
            conn.close()

    def read(self, function, *args):
        conn = self.connect()
        try:
            return function(conn, *args)
        finally:
            conn.close()

    def span(self, days=7):
        """A window that includes the rows these tests wrote."""
        now = db.now_ms()
        return now - days * 24 * 60 * 60 * 1000, now + 1000

    def test_source_requests_identify_the_plugin_and_its_version(self):
        seen = []

        def answer(request, timeout=None):
            seen.append(request)
            return FakeResponse(page_body())

        with mock.patch.object(
            box_service.urllib.request, "urlopen", side_effect=answer
        ):
            box_service.scene_page(BOX, {"page": 1, "per_page": 10})

        agent = seen[0].get_header("User-agent")
        self.assertEqual(agent, package_version.user_agent())
        self.assertRegex(agent, r"^stashDiscoverLite/\d+\.\d+\.\d+")

    def test_a_page_records_what_was_asked_and_what_came_back(self):
        with mock.patch.object(
            box_service.urllib.request,
            "urlopen",
            return_value=FakeResponse(page_body(returned=2, total=42)),
        ):
            page = box_service.scene_page(
                BOX, {"page": 2, "per_page": 100, "sort": "DATE"}
            )
        self.assertEqual(page["count"], 42)

        (row,) = self.rows()
        self.assertEqual(row[0], ENDPOINT)
        self.assertEqual(row[1], "queryScenes")
        self.assertEqual(row[2], "catalog.stream")
        self.assertEqual(row[3], 1)
        self.assertEqual(row[4], 200)
        self.assertEqual(row[5], "ok")
        self.assertEqual(row[6], 2)
        self.assertEqual(row[7], 100)
        self.assertEqual(row[8], 2)
        self.assertEqual(row[9], 42)
        self.assertIn('"per_page":100', row[11])

        since, until = self.span()
        summary = self.read(requests.summary, since, until)
        self.assertEqual(summary["requests"], 1)
        self.assertEqual(summary["returned"], 2)
        self.assertEqual(summary["errors"], 0)
        self.assertEqual(summary["retries"], 0)

        (op,) = self.read(requests.by_op, since, until)
        self.assertEqual(op["op"], "queryScenes")
        self.assertEqual(op["avg_per_page"], 100.0)
        self.assertEqual(op["avg_returned"], 2.0)
        self.assertEqual(op["total"], 42)

        (endpoint,) = self.read(requests.by_endpoint, since, until)
        self.assertEqual(endpoint["endpoint"], ENDPOINT)
        self.assertEqual(endpoint["requests"], 1)

        (caller,) = self.read(requests.by_caller, since, until)
        self.assertEqual(caller["caller"], "catalog.stream")

        (hour,) = self.read(requests.hourly, since, until)
        self.assertEqual(hour["requests"], 1)

    def test_a_429_is_retried_and_both_attempts_are_logged(self):
        with mock.patch.object(
            box_service.urllib.request,
            "urlopen",
            side_effect=[
                http_error(429, retry_after=0),
                FakeResponse(page_body(returned=1)),
            ],
        ):
            box_service.scene_page(BOX, {"page": 1, "per_page": 40})

        first, second = self.rows()
        self.assertEqual(first[3], 1)
        self.assertEqual(first[4], 429)
        self.assertEqual(first[5], "retry")
        self.assertEqual(second[3], 2)
        self.assertEqual(second[5], "ok")
        since, until = self.span()
        summary = self.read(requests.summary, since, until)
        self.assertEqual(summary["requests"], 2)
        self.assertEqual(summary["retries"], 1)
        self.assertEqual(summary["ratelimit"], 1)

    def test_a_network_failure_is_logged_and_raised(self):
        with mock.patch.object(
            box_service.urllib.request,
            "urlopen",
            side_effect=urllib.error.URLError("no route"),
        ):
            with self.assertRaises(box_service.BoxError):
                box_service.scene_detail(BOX, "scene-1")

        (row,) = self.rows()
        self.assertEqual(row[1], "findScene")
        self.assertEqual(row[4], 0)
        self.assertEqual(row[5], "network")
        self.assertIn("no route", row[10])
        since, until = self.span()
        self.assertEqual(self.read(requests.summary, since, until)["errors"], 1)

    def test_an_auth_failure_names_itself(self):
        with mock.patch.object(
            box_service.urllib.request,
            "urlopen",
            side_effect=http_error(401),
        ):
            with self.assertRaises(box_service.BoxError) as caught:
                box_service.scene_detail(BOX, "scene-1")
        self.assertEqual(caught.exception.kind, "auth")
        (row,) = self.rows()
        self.assertEqual(row[5], "auth")
        self.assertEqual(row[4], 401)

    def test_a_find_records_one_entity(self):
        body = json.dumps({"data": {"findScene": {"id": "scene-1"}}})
        with mock.patch.object(
            box_service.urllib.request, "urlopen", return_value=FakeResponse(body)
        ):
            box_service.scene_detail(BOX, "scene-1")
        (row,) = self.rows()
        self.assertEqual(row[1], "findScene")
        self.assertEqual(row[8], 1)

    def test_an_empty_find_records_nothing_returned(self):
        body = json.dumps({"data": {"findScene": None}})
        with mock.patch.object(
            box_service.urllib.request, "urlopen", return_value=FakeResponse(body)
        ):
            box_service.scene_detail(BOX, "scene-1")
        (row,) = self.rows()
        self.assertEqual(row[8], 0)

    def test_an_old_row_is_kept(self):
        # There is no time-based retention: a row stays until it is cleared.
        old = db.now_ms() - 30 * 24 * 60 * 60 * 1000
        conn = self.connect()
        try:
            conn.execute(
                "INSERT INTO box_requests(at, endpoint, op, outcome)"
                " VALUES (?, ?, ?, ?)",
                (old, ENDPOINT, "queryScenes", "ok"),
            )
            conn.commit()
        finally:
            conn.close()

        with mock.patch.object(
            box_service.urllib.request,
            "urlopen",
            return_value=FakeResponse(page_body()),
        ):
            box_service.scene_page(BOX, {"page": 1, "per_page": 40})

        self.assertEqual(len(self.rows()), 2)
        since, until = self.span(days=60)
        self.assertEqual(
            self.read(requests.summary, since, until)["requests"], 2
        )

    def test_the_stats_answer_is_one_selected_range(self):
        from backend.ops import stats as stats_ops

        now = db.now_ms()
        hour = 60 * 60 * 1000
        start = now - 3 * hour
        conn = self.connect()
        try:
            for offset in (0, 1, 2):
                conn.execute(
                    "INSERT INTO box_requests(at, endpoint, op, outcome)"
                    " VALUES (?, ?, ?, ?)",
                    (start + offset * hour, ENDPOINT, "queryScenes", "ok"),
                )
            conn.commit()
            result = stats_ops.box_stats(conn, {"from": start, "to": now})
        finally:
            conn.close()

        self.assertEqual(result["bucket"], "hour")
        self.assertEqual(result["summary"]["requests"], 3)
        self.assertEqual(
            sum(bucket["requests"] for bucket in result["buckets"]), 3
        )
        self.assertEqual(result["summary"]["busiest"], 1)
        self.assertEqual(result["by_endpoint"][0]["endpoint"], ENDPOINT)

    def test_the_bucket_unit_follows_the_span(self):
        from backend.ops import stats as stats_ops

        conn = self.connect()
        try:
            for days, unit in (
                (1, "hour"),
                (7, "day"),
                (60, "week"),
                (200, "month"),
            ):
                now = db.now_ms()
                found, _series = stats_ops._series(
                    conn, now - days * 24 * 60 * 60 * 1000, now
                )
                self.assertEqual(found, unit, days)
        finally:
            conn.close()
