"""The schema's public baseline.

`SCHEMA_VERSION` is 1 and the target DDL is the whole schema: there is no
migration chain to keep in step with it. A development database is moved onto
the baseline by the release's one-off reset script; a newer version is
refused rather than rebuilt, so a downgrade cannot drop the decisions.
"""

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.errors import PluginError  # noqa: E402
from backend.store import db, schema  # noqa: E402


class SchemaVersionTest(unittest.TestCase):
    def test_the_public_baseline_is_one(self):
        self.assertEqual(schema.SCHEMA_VERSION, 1)

    def test_a_newer_database_is_refused_not_rebuilt(self):
        # A downgrade after a future schema bump must not silently drop the
        # reader's decisions: the build refuses the file instead.
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        conn = db.connect(db.db_path(directory.name))
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        conn.execute(
            "INSERT INTO decisions(kind, key, created_at)"
            " VALUES('wanted', 'e:s', 1)"
        )
        conn.execute("PRAGMA user_version = 2")
        conn.commit()

        with self.assertRaises(PluginError) as caught:
            schema.ensure_schema(conn)
        self.assertEqual(caught.exception.code, "common.schemaTooNew")
        self.assertEqual(
            conn.execute("SELECT COUNT(*) FROM decisions").fetchone()[0],
            1,
        )
        self.assertEqual(
            conn.execute("PRAGMA user_version").fetchone()[0], 2
        )


if __name__ == "__main__":
    unittest.main()
