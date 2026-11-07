"""The job queue: one job at a time, claimed by a lease."""

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.store import db, jobs, schema  # noqa: E402


class JobsTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def test_a_manual_job_goes_first(self):
        jobs.enqueue(self.conn, {"kind": "recent"})
        jobs.enqueue(self.conn, {"kind": "entities"})
        manual = jobs.enqueue(self.conn, {"kind": "entities", "manual": True})
        job, why = jobs.claim_next(self.conn)
        self.assertEqual(why, "claimed")
        self.assertEqual(job["id"], manual["id"])

    def test_one_job_at_a_time(self):
        jobs.enqueue(self.conn, {"kind": "recent"})
        first, _ = jobs.claim_next(self.conn)
        self.assertIsNotNone(first)
        second, why = jobs.claim_next(self.conn)
        self.assertIsNone(second)
        self.assertEqual(why, "busy")

    def test_a_finished_job_frees_the_queue(self):
        jobs.enqueue(self.conn, {"kind": "recent"})
        job, _ = jobs.claim_next(self.conn)
        jobs.finish(self.conn, job["id"], "done", result="{}")
        again, why = jobs.claim_next(self.conn)
        self.assertIsNone(again)
        self.assertEqual(why, "idle")

    def test_a_stale_lease_is_failed_not_honoured(self):
        jobs.enqueue(self.conn, {"kind": "recent"})
        job, _ = jobs.claim_next(self.conn)
        # Pretend the worker died: its lease stopped being refreshed.
        self.conn.execute(
            "UPDATE sync_jobs SET lease_at = ? WHERE id = ?",
            (db.now_ms() - jobs.LEASE_MS - 1000, job["id"]),
        )
        self.conn.commit()
        failed = self.conn.execute(
            "SELECT status, error FROM sync_jobs WHERE id = ?", (job["id"],)
        ).fetchone()
        jobs.enqueue(self.conn, {"kind": "entity", "scope": "e|performer|x"})
        next_job, why = jobs.claim_next(self.conn)
        self.assertEqual(why, "claimed")
        self.assertEqual(next_job["kind"], "entity")
        row = self.conn.execute(
            "SELECT status, error FROM sync_jobs WHERE id = ?", (job["id"],)
        ).fetchone()
        self.assertEqual(row[0], "error")
        self.assertIn("lease", row[1])
        # The old row was still running when we looked; it is failed by now.
        self.assertEqual(failed, ("running", None))

    def test_an_entity_job_needs_a_scope(self):
        with self.assertRaises(ValueError):
            jobs.enqueue(self.conn, {"kind": "entity"})

    def test_an_unknown_kind_is_rejected(self):
        with self.assertRaises(ValueError):
            jobs.enqueue(self.conn, {"kind": "everything"})

    def test_heartbeat_roundtrip(self):
        self.assertEqual(jobs.heartbeat_state(self.conn)["at"], 0)
        at = jobs.heartbeat(self.conn, source="daemon", note="idle")
        state = jobs.heartbeat_state(self.conn)
        self.assertEqual(state["at"], at)
        self.assertEqual(state["source"], "daemon")
        self.assertEqual(state["note"], "idle")

    def test_a_schedule_is_due_until_marked(self):
        due, last = jobs.scheduled(self.conn, "streams", 24 * 3600_000)
        self.assertTrue(due)
        self.assertEqual(last, 0)
        jobs.mark_scheduled(self.conn, "streams")
        due, _ = jobs.scheduled(self.conn, "streams", 24 * 3600_000)
        self.assertFalse(due)

    def test_listing_reports_newest_first(self):
        jobs.enqueue(self.conn, {"kind": "recent"})
        second = jobs.enqueue(self.conn, {"kind": "entities"})
        listed = jobs.list_jobs(self.conn, {"limit": 5})["jobs"]
        self.assertEqual(listed[0]["id"], second["id"])
        self.assertEqual(len(listed), 2)


if __name__ == "__main__":
    unittest.main()

    def test_counts_cover_the_whole_table_not_the_page(self):
        for _ in range(3):
            jobs.enqueue(self.conn, {"kind": "recent"})
        first, _ = jobs.claim_next(self.conn)
        jobs.finish(self.conn, first["id"], "error", error="boom")
        page = jobs.list_jobs(self.conn, {"limit": 1})
        self.assertEqual(len(page["jobs"]), 1)
        self.assertEqual(page["counts"]["error"], 1)
        self.assertEqual(page["counts"]["queued"], 2)

    def test_clearing_removes_queued_and_forgets_old_cancellations(self):
        jobs.enqueue(self.conn, {"kind": "recent"})
        self.conn.execute(
            "INSERT INTO sync_jobs(kind, scope, scenes_limit, ignore_freshness,"
            " priority, status, created_at, finished_at, error)"
            " VALUES('recent', '', 0, 0, 0, 'error', 1, 2,"
            " 'cleared before it started')"
        )
        self.conn.commit()
        self.assertEqual(jobs.clear_queued(self.conn)["cleared"], 2)
        counts = jobs.list_jobs(self.conn, {})["counts"]
        self.assertEqual(counts["queued"], 0)
        self.assertEqual(counts["error"], 0)
