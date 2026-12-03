"""When a mirror rebuild can be skipped, and when it cannot.

The marks live in `sync_state` beside the due dates; these tests pin the rules
the two mirrors depend on: a finished mark for the same library state skips
the next rebuild, a write to the library or an expired mark forces one, a
failed rebuild leaves nothing behind, and another process's claim is waited on
before this one scans the same tables.
"""

import os
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.store import db, mirror_marks, schema, sync_state  # noqa: E402

KEY = "mirrors:test"


class MirrorMarksTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        self.stash_path = os.path.join(self.dir, "stash-go.sqlite")
        self.write_library(b"one")

    def write_library(self, marker):
        with open(self.stash_path, "ab") as handle:
            handle.write(marker)

    def state(self):
        return mirror_marks.signature(self.stash_path)

    def test_a_finished_mark_skips_the_next_rebuild(self):
        state = self.state()
        self.assertTrue(mirror_marks.begin(self.conn, KEY, state))
        mirror_marks.done(self.conn, KEY, state)
        self.assertFalse(mirror_marks.begin(self.conn, KEY, state))

    def test_a_write_to_the_library_forces_a_rebuild(self):
        state = self.state()
        self.assertTrue(mirror_marks.begin(self.conn, KEY, state))
        mirror_marks.done(self.conn, KEY, state)
        self.write_library(b"two")
        moved = self.state()
        self.assertNotEqual(moved, state)
        self.assertTrue(mirror_marks.begin(self.conn, KEY, moved))

    def test_the_source_list_is_part_of_the_ownership_signature(self):
        first = mirror_marks.signature(
            self.stash_path, ["https://a/graphql"]
        )
        second = mirror_marks.signature(
            self.stash_path, ["https://a/graphql", "https://b/graphql"]
        )
        self.assertNotEqual(first, second)

    def test_a_failed_rebuild_is_retried(self):
        state = self.state()
        self.assertTrue(mirror_marks.begin(self.conn, KEY, state))
        mirror_marks.failed(self.conn, KEY)
        self.assertEqual(sync_state.row(self.conn, KEY), (0, ""))
        self.assertTrue(mirror_marks.begin(self.conn, KEY, state))

    def test_a_mark_older_than_the_max_age_is_not_trusted(self):
        state = self.state()
        old = db.now_ms() - mirror_marks.MAX_AGE_MS - 1000
        sync_state.mark(self.conn, KEY, old, value=state)
        self.assertTrue(mirror_marks.begin(self.conn, KEY, state))

    def test_another_process_claim_is_waited_on(self):
        state = self.state()
        sync_state.mark(
            self.conn,
            KEY,
            db.now_ms(),
            value=mirror_marks.PENDING + state,
        )
        with mock.patch.object(mirror_marks, "WAIT_MS", 40):
            # The claim never completes; the wait ends and this process takes
            # the rebuild over rather than answer from an unbuilt mirror.
            self.assertTrue(mirror_marks.begin(self.conn, KEY, state))

    def test_an_unreadable_library_has_no_signature(self):
        self.assertEqual(mirror_marks.signature(""), "")
        # Without a signature nothing can vouch for the rows; the rebuild runs
        # and finds out for itself that the library cannot be read.
        self.assertTrue(mirror_marks.begin(self.conn, KEY, ""))


if __name__ == "__main__":
    unittest.main()
