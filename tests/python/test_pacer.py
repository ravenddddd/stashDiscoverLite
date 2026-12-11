"""The cross-process request pacer: one source's slots, in the store."""

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.store import db, pacer, schema  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"


class PacerTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)

    def test_the_first_slot_is_immediate_and_the_next_is_spaced(self):
        self.assertEqual(pacer.reserve(self.conn, ENDPOINT, 60), 0)
        second = pacer.reserve(self.conn, ENDPOINT, 60)
        # 60 requests a minute is a 1000 ms gap; allow for clock rounding.
        self.assertGreaterEqual(second, 950)
        self.assertLessEqual(second, 1000)

    def test_sources_are_paced_independently(self):
        pacer.reserve(self.conn, ENDPOINT, 60)
        self.assertEqual(
            pacer.reserve(self.conn, "https://other.test/graphql", 60), 0
        )

    def test_another_connection_sees_the_reservation(self):
        pacer.reserve(self.conn, ENDPOINT, 60)
        other = db.connect(db.db_path(self.dir))
        self.addCleanup(other.close)
        self.assertGreaterEqual(pacer.reserve(other, ENDPOINT, 60), 950)
