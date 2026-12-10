"""A source request outside a Stash job goes through a one-request task.

The queue is Stash's JobManager, which runs one job at a time. A plugin
operation and the media daemon are not jobs, so they submit a `Request` task
and wait; a process already running as a task calls the source directly.
"""

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services.source import client as box_service  # noqa: E402
from backend.services.source import routing as source_routing  # noqa: E402
from backend.store import db, request_results, schema  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"


class FakeStash:
    """Runs the Request task's side effect synchronously instead of a job."""

    def __init__(self, conn, answer=None, error=None, status="FINISHED"):
        self.conn = conn
        self.answer = answer
        self.error = error
        self.status = status
        self.args = None

    def run_plugin_task(self, task, args, description=None):
        self.args = dict(args)
        self.description = description
        request_results.save(
            self.conn,
            args["request_id"],
            data=self.answer,
            error=self.error,
        )
        return "1"

    def find_job(self, _job_id):
        return {"status": self.status, "error": None}


class NoResultStash(FakeStash):
    """A task that never writes an answer, as a killed process would."""

    def run_plugin_task(self, _task, args, description=None):
        self.args = dict(args)
        self.description = description
        return "1"


class SourceRoutingTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        self.addCleanup(source_routing.configure, None, "", False)

    def test_a_caller_outside_a_job_submits_one_request_task(self):
        stash = FakeStash(self.conn, answer={"version": {"version": "x"}})
        source_routing.configure(stash, self.dir, in_task=False)

        data = box_service.query(
            {"endpoint": ENDPOINT, "api_key": "k"},
            "query{version}",
            {"x": 1},
            op="test",
        )

        self.assertEqual(data, {"version": {"version": "x"}})
        self.assertEqual(stash.args["task"], "Request")
        self.assertEqual(stash.args["endpoint"], ENDPOINT)
        self.assertEqual(stash.args["query"], "query{version}")
        self.assertEqual(stash.args["variables"], '{"x": 1}')
        self.assertEqual(stash.args["op"], "test")
        self.assertIsNone(
            request_results.get(self.conn, stash.args["request_id"])
        )

    def test_a_task_process_does_not_submit_another_task(self):
        stash = FakeStash(self.conn, answer={})
        source_routing.configure(stash, self.dir, in_task=True)
        self.assertFalse(source_routing.should_route())
        self.assertIsNone(stash.args)

    def test_a_cancelled_task_is_an_error(self):
        stash = NoResultStash(self.conn, status="CANCELLED")
        source_routing.configure(stash, self.dir, in_task=False)

        with self.assertRaises(box_service.BoxError) as caught:
            box_service.query({"endpoint": ENDPOINT}, "query{x}")

        self.assertEqual(caught.exception.kind, "job")

    def test_a_task_error_comes_back_as_a_box_error(self):
        stash = FakeStash(
            self.conn, error={"kind": "network", "message": "down"}
        )
        source_routing.configure(stash, self.dir, in_task=False)

        with self.assertRaises(box_service.BoxError) as caught:
            box_service.query({"endpoint": ENDPOINT}, "query{x}")

        self.assertEqual(caught.exception.kind, "network")
        self.assertEqual(caught.exception.message, "down")

    def test_a_finished_task_without_a_result_is_an_error(self):
        stash = NoResultStash(self.conn, status="FINISHED")
        source_routing.configure(stash, self.dir, in_task=False)

        with self.assertRaises(box_service.BoxError):
            box_service.query({"endpoint": ENDPOINT}, "query{x}")


if __name__ == "__main__":
    unittest.main()
