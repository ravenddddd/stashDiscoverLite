"""The regex filter modifiers: shared rules and the deadline worker."""

import contextlib
import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core import regex  # noqa: E402
from backend.entry import bounded  # noqa: E402
from backend.entry import main as backend_main
from backend.ops import store as store_ops  # noqa: E402
from backend.store import catalog, performer_criteria  # noqa: E402

from .store_call import call as store_call  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"


def row(scene_id, code, title):
    return {
        "id": scene_id,
        "code": code,
        "title": title,
        "release_date": "2026-01-01",
        "duration": 60,
        "studio": None,
        "details": "",
        "images": [],
        "urls": [],
        "tags": [],
        "performers": [],
    }


class RegexRuleTest(unittest.TestCase):
    def test_a_pattern_longer_than_the_limit_is_unusable(self):
        text = "a" * (regex.MAX_PATTERN_CHARS + 1)
        self.assertIsNone(regex.search(text, text))
        self.assertTrue(regex.search("a+", "aa"))

    def test_an_invalid_pattern_is_unusable(self):
        self.assertIsNone(regex.search("(", "text"))

    def test_the_modifiers_are_found_in_the_criteria(self):
        payload = {
            "criteria": {
                "code": {"modifier": "matches_regex", "value": "x"}
            }
        }
        self.assertTrue(regex.wanted(payload))
        self.assertFalse(
            regex.wanted(
                {"criteria": {"code": {"modifier": "EQUALS", "value": "x"}}}
            )
        )
        # Only criteria route the request; a modifier-shaped profile does not.
        self.assertFalse(
            regex.wanted({"profile": {"modifier": "MATCHES_REGEX"}})
        )

    def test_a_performer_regex_over_the_limit_lets_the_row_through(self):
        rows = [{"id": "p1", "name": "Alice", "aliases": []}]
        result = performer_criteria.filter_rows(
            rows,
            {"name": {"modifier": "MATCHES_REGEX", "value": "a" * 600}},
        )
        self.assertEqual([entry["id"] for entry in result], ["p1"])


class BoundedWorkerTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        store_call(
            self.dir,
            catalog.upsert,
            {
                "endpoint": ENDPOINT,
                "scenes": [
                    row("s1", "ABC-123", "Alpha"),
                    row("s2", "XYZ-9", "a" * 30 + "!"),
                ],
            },
            self.dir,
        )

    def run_main(self, fragment):
        out = io.StringIO()
        argv = ["stashDiscoverLite.py", json.dumps(fragment)]
        with contextlib.redirect_stdout(out):
            backend_main.main(self.dir, argv)
        lines = [line for line in out.getvalue().splitlines() if line.strip()]
        self.assertEqual(len(lines), 1, out.getvalue())
        return json.loads(lines[0])

    def fragment(self, criteria):
        return {
            "args": {
                "mode": "store",
                "op": "catalog.scenes",
                "payload": {
                    "endpoint": ENDPOINT,
                    "criteria": criteria,
                    "limit": 10,
                },
            }
        }

    def test_a_regex_request_runs_in_the_bounded_worker(self):
        answer = self.run_main(
            self.fragment(
                {"code": {"modifier": "MATCHES_REGEX", "value": "^ABC-"}}
            )
        )
        ids = [scene["id"] for scene in answer["output"]["scenes"]]
        self.assertEqual(ids, ["s1"])

    def test_a_plain_request_does_not_start_a_worker(self):
        with mock.patch.object(
            bounded, "run", side_effect=AssertionError("must not spawn")
        ):
            answer = self.run_main(
                self.fragment(
                    {"code": {"modifier": "EQUALS", "value": "ABC-123"}}
                )
            )
        ids = [scene["id"] for scene in answer["output"]["scenes"]]
        self.assertEqual(ids, ["s1"])

    def test_a_catastrophic_regex_is_stopped_at_the_deadline(self):
        with mock.patch.object(bounded, "TIMEOUT_SECONDS", 1.0):
            answer = self.run_main(
                self.fragment(
                    {"title": {"modifier": "MATCHES_REGEX", "value": "(a+)+$"}}
                )
            )
        self.assertEqual(
            json.loads(answer["error"]), {"code": "common.timedOut"}
        )

    def test_a_regex_pattern_over_the_limit_matches_nothing(self):
        result = store_ops.run(
            "catalog.scenes",
            {
                "endpoint": ENDPOINT,
                "criteria": {
                    "code": {
                        "modifier": "MATCHES_REGEX",
                        "value": "A" * (regex.MAX_PATTERN_CHARS + 1),
                    }
                },
            },
            self.dir,
        )
        self.assertEqual(result["scenes"], [])


if __name__ == "__main__":
    unittest.main()
