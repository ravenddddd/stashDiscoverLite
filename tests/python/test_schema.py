"""The schema check every store op opens through.

A complete file is answered without the write lock, so a reader does not
queue behind a catalog write; only a file that needs building takes it.
"""

import os
import pathlib
import sys
import tempfile
import threading
import time
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.store import db, schema  # noqa: E402


class SchemaCheckTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.path = db.db_path(self._tmp.name)
        self.conn = db.connect(self.path)
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def _hold_writer(self, seconds):
        """A second connection keeps the write lock for `seconds`."""
        ready = threading.Event()
        done = threading.Event()

        def writer():
            conn = db.connect(self.path)
            try:
                conn.execute("BEGIN IMMEDIATE")
                conn.execute(
                    "INSERT INTO request_pacer(endpoint, next_at)"
                    " VALUES('probe', 1)"
                )
                ready.set()
                time.sleep(seconds)
                conn.commit()
            finally:
                conn.close()
                done.set()

        thread = threading.Thread(target=writer)
        thread.start()
        self.assertTrue(ready.wait(5))
        self.addCleanup(thread.join, 5)
        return done

    def test_a_complete_schema_does_not_wait_for_a_writer(self):
        done = self._hold_writer(0.4)
        start = time.perf_counter()
        version = schema.ensure_schema(self.conn)
        waited = time.perf_counter() - start
        done.wait(5)
        self.assertEqual(version, schema.SCHEMA_VERSION)
        self.assertLess(waited, 0.1)

    def test_an_incomplete_schema_is_rebuilt(self):
        self.conn.execute("DROP TABLE decisions")
        self.conn.commit()
        self.assertFalse(schema._complete(self.conn))

        schema.ensure_schema(self.conn)

        self.assertTrue(schema._complete(self.conn))

    def test_two_connections_racing_a_fresh_file(self):
        path = os.path.join(self._tmp.name, "fresh.sqlite3")
        # Make the file (and its WAL mode) first: this test is about two
        # builders racing, not about two first opens racing the journal
        # switch, which the busy timeout does not cover that early.
        db.connect(path).close()
        ready = threading.Event()
        versions = []

        def build():
            conn = db.connect(path)
            try:
                ready.wait(5)
                versions.append(schema.ensure_schema(conn))
            finally:
                conn.close()

        threads = [threading.Thread(target=build) for _ in range(2)]
        for thread in threads:
            thread.start()
        ready.set()
        for thread in threads:
            thread.join(10)
        self.assertEqual(versions, [schema.SCHEMA_VERSION] * 2)
        conn = db.connect(path)
        try:
            self.assertTrue(schema._complete(conn))
        finally:
            conn.close()
