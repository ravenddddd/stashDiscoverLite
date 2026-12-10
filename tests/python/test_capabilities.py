"""The source identity probe and its cache.

Every stash-box answers `{version{...}}`; ThePornDB does not. Only a GraphQL
validation error is treated as that verdict — an auth, network, or transient
GraphQL failure stays a failed probe. A source is usable only while the cached
verdict is `ok`; a failed probe is retried on the same backoff for every kind
of failure.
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

from backend.services.source import capabilities  # noqa: E402
from backend.store import db, schema, source_caps  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"
OTHER = "https://javstash.org/graphql"
BOXES = {
    ENDPOINT: {"endpoint": ENDPOINT, "api_key": "k"},
    OTHER: {"endpoint": OTHER, "api_key": "k"},
}


def version_answer(version="v0.10.3", build_type="OFFICIAL"):
    return {"version": {"version": version, "build_type": build_type}}


class ProbeTest(unittest.TestCase):
    def test_a_version_answer_is_a_stash_box(self):
        with mock.patch.object(
            capabilities.box_service, "query", return_value=version_answer()
        ):
            result = capabilities.probe(BOXES[ENDPOINT])
        self.assertEqual(result["status"], capabilities.SUPPORTED)
        self.assertEqual(result["version"], "v0.10.3")
        self.assertEqual(result["build_type"], "OFFICIAL")

    def test_a_graphql_validation_error_is_not_a_stash_box(self):
        error = capabilities.box_service.BoxError(
            "graphql", 'Cannot query field "version" on type "Query".'
        )
        with mock.patch.object(
            capabilities.box_service, "query", side_effect=error
        ):
            result = capabilities.probe(BOXES[ENDPOINT])
        self.assertEqual(result["status"], capabilities.UNSUPPORTED)

    def test_an_extensions_validation_code_is_not_a_stash_box(self):
        error = capabilities.box_service.BoxError(
            "graphql",
            json.dumps([{
                "message": "bad request",
                "extensions": {"code": "GRAPHQL_VALIDATION_FAILED"},
            }]),
        )
        with mock.patch.object(
            capabilities.box_service, "query", side_effect=error
        ):
            result = capabilities.probe(BOXES[ENDPOINT])
        self.assertEqual(result["status"], capabilities.UNSUPPORTED)

    def test_a_transient_graphql_error_is_not_a_verdict(self):
        error = capabilities.box_service.BoxError(
            "graphql", json.dumps([{"message": "Internal server error"}])
        )
        with mock.patch.object(
            capabilities.box_service, "query", side_effect=error
        ):
            result = capabilities.probe(BOXES[ENDPOINT])
        self.assertEqual(result["status"], capabilities.ERROR)

    def test_auth_and_network_failures_are_not_a_verdict(self):
        for kind in ("auth", "network"):
            error = capabilities.box_service.BoxError(kind, "down")
            with mock.patch.object(
                capabilities.box_service, "query", side_effect=error
            ):
                result = capabilities.probe(BOXES[ENDPOINT])
            self.assertEqual(result["status"], capabilities.ERROR)

    def test_an_answer_without_a_version_is_not_a_stash_box(self):
        with mock.patch.object(
            capabilities.box_service, "query", return_value={}
        ):
            result = capabilities.probe(BOXES[ENDPOINT])
        self.assertEqual(result["status"], capabilities.UNSUPPORTED)


class CacheTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.conn = db.connect(db.db_path(self._tmp.name))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def test_a_verdict_is_reused_within_its_ttl(self):
        with mock.patch.object(
            capabilities.box_service, "query", return_value=version_answer()
        ) as query:
            first = capabilities.ensure(
                self.conn, ENDPOINT, BOXES[ENDPOINT], now=1_000
            )
            again = capabilities.ensure(
                self.conn,
                ENDPOINT,
                BOXES[ENDPOINT],
                now=1_000 + capabilities.TTL_MS - 1,
            )
        self.assertEqual(first["status"], capabilities.SUPPORTED)
        self.assertEqual(again["version"], "v0.10.3")
        self.assertEqual(query.call_count, 1)

    def test_a_stale_verdict_is_probed_again(self):
        with mock.patch.object(
            capabilities.box_service, "query", return_value=version_answer()
        ) as query:
            capabilities.ensure(self.conn, ENDPOINT, BOXES[ENDPOINT], now=1_000)
            capabilities.ensure(
                self.conn,
                ENDPOINT,
                BOXES[ENDPOINT],
                now=1_000 + capabilities.TTL_MS,
            )
        self.assertEqual(query.call_count, 2)

    def test_a_failed_probe_is_retried_on_the_backoff(self):
        error = capabilities.box_service.BoxError("network", "down")
        with mock.patch.object(
            capabilities.box_service, "query", side_effect=error
        ) as query:
            first = capabilities.ensure(
                self.conn, ENDPOINT, BOXES[ENDPOINT], now=1_000
            )
            # Still inside the first step: no second request.
            blocked = capabilities.ensure(
                self.conn,
                ENDPOINT,
                BOXES[ENDPOINT],
                now=1_000 + capabilities.BACKOFF_MS[0] - 1,
            )
            # At the retry clock: one more request and the next step.
            second = capabilities.ensure(
                self.conn,
                ENDPOINT,
                BOXES[ENDPOINT],
                now=1_000 + capabilities.BACKOFF_MS[0],
            )
        self.assertEqual(first["status"], capabilities.ERROR)
        self.assertEqual(first["failures"], 1)
        self.assertEqual(blocked["retry_at"], first["retry_at"])
        self.assertEqual(second["failures"], 2)
        self.assertEqual(
            second["retry_at"],
            first["retry_at"] + capabilities.BACKOFF_MS[1],
        )
        self.assertEqual(query.call_count, 2)

    def test_a_successful_probe_clears_the_backoff(self):
        error = capabilities.box_service.BoxError("network", "down")
        with mock.patch.object(
            capabilities.box_service, "query", side_effect=error
        ):
            capabilities.ensure(self.conn, ENDPOINT, BOXES[ENDPOINT], now=1_000)
        with mock.patch.object(
            capabilities.box_service, "query", return_value=version_answer()
        ):
            row = capabilities.ensure(
                self.conn,
                ENDPOINT,
                BOXES[ENDPOINT],
                now=1_000 + capabilities.BACKOFF_MS[0],
            )
        self.assertEqual(row["status"], capabilities.SUPPORTED)
        self.assertEqual(row["failures"], 0)
        self.assertEqual(row["retry_at"], 0)

    def test_a_forced_probe_ignores_the_retry_clock(self):
        source_caps.put(
            self.conn,
            ENDPOINT,
            capabilities.ERROR,
            detail="down",
            now=1_000,
            failures=4,
            retry_at=1_000 + capabilities.BACKOFF_MS[3],
        )
        with mock.patch.object(
            capabilities.box_service, "query", return_value=version_answer()
        ) as query:
            row = capabilities.ensure(
                self.conn, ENDPOINT, BOXES[ENDPOINT], now=1_500, force=True
            )
        self.assertEqual(query.call_count, 1)
        self.assertEqual(row["status"], capabilities.SUPPORTED)

    def test_a_forced_failure_does_not_extend_the_backoff(self):
        source_caps.put(
            self.conn,
            ENDPOINT,
            capabilities.ERROR,
            detail="down",
            now=1_000,
            failures=4,
            retry_at=1_000 + capabilities.BACKOFF_MS[3],
        )
        error = capabilities.box_service.BoxError("network", "still down")
        with mock.patch.object(
            capabilities.box_service, "query", side_effect=error
        ):
            row = capabilities.ensure(
                self.conn, ENDPOINT, BOXES[ENDPOINT], now=1_500, force=True
            )
        self.assertEqual(row["status"], capabilities.ERROR)
        self.assertEqual(row["failures"], 4)
        self.assertEqual(row["retry_at"], 1_000 + capabilities.BACKOFF_MS[3])

    def test_clear_forgets_the_verdict(self):
        source_caps.put(self.conn, ENDPOINT, capabilities.SUPPORTED, "v1")
        self.assertIsNotNone(source_caps.get(self.conn, ENDPOINT))
        source_caps.clear(self.conn, ENDPOINT)
        self.assertIsNone(source_caps.get(self.conn, ENDPOINT))


class UsableEndpointsTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.conn = db.connect(db.db_path(self._tmp.name))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def probe_for(self, verdicts):
        def probe(box, timeout=None):
            return verdicts[box["endpoint"]]
        return probe

    def test_only_enabled_endpoints_are_considered(self):
        cfg = {"sources": json.dumps(
            [{"endpoint": ENDPOINT, "enabled": True},
             {"endpoint": OTHER, "enabled": False}]
        )}
        ok = {"status": capabilities.SUPPORTED, "version": "v1",
              "build_type": "OFFICIAL", "detail": ""}
        with mock.patch.object(
            capabilities,
            "probe",
            side_effect=self.probe_for({ENDPOINT: ok}),
        ):
            usable = capabilities.usable_endpoints(self.conn, cfg, BOXES)
        self.assertEqual(usable, {ENDPOINT})

    def test_an_unlisted_box_is_off_once_a_list_is_saved(self):
        cfg = {"sources": json.dumps(
            [{"endpoint": OTHER, "enabled": True}]
        )}
        ok = {"status": capabilities.SUPPORTED, "version": "v1",
              "build_type": "OFFICIAL", "detail": ""}
        with mock.patch.object(
            capabilities,
            "probe",
            side_effect=self.probe_for({OTHER: ok}),
        ):
            usable = capabilities.usable_endpoints(self.conn, cfg, BOXES)
        self.assertEqual(usable, {OTHER})

    def test_no_saved_list_keeps_every_box_on(self):
        ok = {"status": capabilities.SUPPORTED, "version": "v1",
              "build_type": "OFFICIAL", "detail": ""}
        with mock.patch.object(
            capabilities,
            "probe",
            side_effect=self.probe_for({ENDPOINT: ok, OTHER: ok}),
        ):
            usable = capabilities.usable_endpoints(self.conn, {}, BOXES)
        self.assertEqual(usable, {ENDPOINT, OTHER})

    def test_an_unsupported_box_is_dropped(self):
        unsupported = {
            "status": capabilities.UNSUPPORTED,
            "version": "",
            "build_type": "",
            "detail": "no version",
        }
        with mock.patch.object(
            capabilities,
            "probe",
            side_effect=self.probe_for({ENDPOINT: unsupported}),
        ):
            usable = capabilities.usable_endpoints(
                self.conn, {}, {ENDPOINT: BOXES[ENDPOINT]}
            )
        self.assertNotIn(ENDPOINT, usable)

    def test_a_failed_probe_is_not_usable(self):
        failed = {
            "status": capabilities.ERROR,
            "version": "",
            "build_type": "",
            "detail": "network",
        }
        with mock.patch.object(
            capabilities,
            "probe",
            side_effect=self.probe_for({ENDPOINT: failed}),
        ):
            usable = capabilities.usable_endpoints(
                self.conn, {}, {ENDPOINT: BOXES[ENDPOINT]}
            )
        self.assertNotIn(ENDPOINT, usable)

    def test_an_unknown_endpoint_is_probed_before_it_is_usable(self):
        ok = {
            "status": capabilities.SUPPORTED,
            "version": "v1",
            "build_type": "OFFICIAL",
            "detail": "",
        }
        with mock.patch.object(
            capabilities, "probe", return_value=ok
        ) as probe:
            usable = capabilities.usable_endpoints(
                self.conn, {}, {ENDPOINT: BOXES[ENDPOINT]}
            )
        self.assertEqual(probe.call_count, 1)
        self.assertEqual(usable, {ENDPOINT})


if __name__ == "__main__":
    unittest.main()
