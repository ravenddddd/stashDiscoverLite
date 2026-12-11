"""The schema's public baseline.

`SCHEMA_VERSION` is 1 and the target DDL is the whole schema: there is no
migration chain to keep in step with it. A development database is moved onto
the baseline by the release's one-off reset script; any other version has no
supported shape and is rebuilt.
"""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.store import schema  # noqa: E402


class SchemaVersionTest(unittest.TestCase):
    def test_the_public_baseline_is_one(self):
        self.assertEqual(schema.SCHEMA_VERSION, 1)


if __name__ == "__main__":
    unittest.main()
