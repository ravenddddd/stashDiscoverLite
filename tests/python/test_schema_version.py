"""One source of truth for the schema version.

`schema.py` states the current version twice: as `SCHEMA_VERSION` and as the
last entry of `MIGRATIONS`. A bump that touches one and not the other is silent
— the file opens at the old version and the new migration never runs — so the
two are asserted equal here.
"""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.store import schema  # noqa: E402


class SchemaVersionTest(unittest.TestCase):
    def test_the_constant_is_the_last_migration(self):
        self.assertTrue(schema.MIGRATIONS, "no migrations")
        self.assertEqual(schema.SCHEMA_VERSION, schema.MIGRATIONS[-1][0])

    def test_the_migrations_are_ordered_and_unique(self):
        versions = [step[0] for step in schema.MIGRATIONS]
        self.assertEqual(versions, sorted(versions))
        self.assertEqual(len(versions), len(set(versions)))
        # The first kept migration is v20: earlier ones are folded into it.
        self.assertEqual(versions[0], 20)


if __name__ == "__main__":
    unittest.main()
