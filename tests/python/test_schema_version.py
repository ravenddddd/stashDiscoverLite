"""The schema's public baseline and its data migrations.

`SCHEMA_VERSION` is 3. The DDL is the whole schema; version 1 to version 2
rewrites the hidden decision value from `ignored` to `hidden`, and version 2
to version 3 backfills `box_tags` names from each scene's `tags_json`. A newer
version is refused rather than rebuilt, so a downgrade cannot drop the
decisions.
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
    def test_the_public_baseline_is_three(self):
        self.assertEqual(schema.SCHEMA_VERSION, 3)

    def test_a_version_one_database_renames_ignored_decisions(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        conn = db.connect(db.db_path(directory.name))
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        conn.execute(
            "INSERT INTO decisions(kind, key, created_at)"
            " VALUES('wanted', 'e:wanted', 1)"
        )
        conn.execute(
            "INSERT INTO decisions(kind, key, created_at)"
            " VALUES('ignored', 'e:old', 2)"
        )
        conn.execute("PRAGMA user_version = 1")
        conn.commit()

        self.assertEqual(schema.ensure_schema(conn), 3)
        rows = [
            tuple(row)
            for row in conn.execute(
                "SELECT kind, key, created_at FROM decisions ORDER BY key"
            )
        ]
        self.assertEqual(
            rows,
            [("hidden", "e:old", 2), ("wanted", "e:wanted", 1)],
        )
        self.assertEqual(
            conn.execute("PRAGMA user_version").fetchone()[0], 3
        )

    def test_a_version_two_database_backfills_box_tag_names(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        conn = db.connect(db.db_path(directory.name))
        self.addCleanup(conn.close)
        schema.ensure_schema(conn)
        conn.execute(
            "INSERT INTO scenes(endpoint, box_scene_id, tags_json)"
            " VALUES(?, ?, ?)",
            (
                "e",
                "s1",
                '[{"id": "T1", "name": "Tag One"},'
                ' {"id": "t2", "name": "Tag Two"},'
                ' {"id": "t3", "name": "Tag Three"},'
                ' {"id": "t4", "name": ""},'
                ' {"id": "", "name": "Bare"}]',
            ),
        )
        conn.execute(
            "INSERT INTO box_tags(endpoint, box_tag_id, name,"
            " profile_json, profile_at) VALUES(?, ?, ?, ?, ?)",
            ("e", "t2", "", "", 0),
        )
        conn.execute(
            "INSERT INTO box_tags(endpoint, box_tag_id, name,"
            " profile_json, profile_at) VALUES(?, ?, ?, ?, ?)",
            ("e", "t3", "Existing", '{"aliases":["A"]}', 123),
        )
        conn.execute("PRAGMA user_version = 2")
        conn.commit()

        self.assertEqual(schema.ensure_schema(conn), 3)
        rows = [
            tuple(row)
            for row in conn.execute(
                "SELECT endpoint, box_tag_id, name, profile_json, profile_at"
                " FROM box_tags ORDER BY box_tag_id"
            )
        ]
        self.assertEqual(
            rows,
            [
                ("e", "t1", "Tag One", "", 0),
                ("e", "t2", "Tag Two", "", 0),
                ("e", "t3", "Existing", '{"aliases":["A"]}', 123),
            ],
        )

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
        conn.execute("PRAGMA user_version = 4")
        conn.commit()

        with self.assertRaises(PluginError) as caught:
            schema.ensure_schema(conn)
        self.assertEqual(caught.exception.code, "common.schemaTooNew")
        self.assertEqual(
            conn.execute("SELECT COUNT(*) FROM decisions").fetchone()[0],
            1,
        )
        self.assertEqual(
            conn.execute("PRAGMA user_version").fetchone()[0], 4
        )


if __name__ == "__main__":
    unittest.main()
