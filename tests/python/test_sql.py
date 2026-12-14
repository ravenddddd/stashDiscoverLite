"""The bounded `IN` clause helper."""

import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.store import sql  # noqa: E402


class InClauseTest(unittest.TestCase):
    def test_a_short_list_keeps_placeholders(self):
        clause, params = sql.in_clause("s.id", ["a", "b"])
        self.assertEqual(clause, "s.id IN (?,?)")
        self.assertEqual(params, ["a", "b"])
        negated, neg_params = sql.in_clause("s.id", ["a"], negate=True)
        self.assertEqual(negated, "s.id NOT IN (?)")
        self.assertEqual(neg_params, ["a"])

    def test_a_long_list_binds_one_json_parameter(self):
        ids = ["id-%d" % index for index in range(sql.INLINE_LIMIT + 1)]
        clause, params = sql.in_clause("x.col", ids)
        self.assertEqual(
            clause, "x.col IN (SELECT value FROM json_each(?))"
        )
        self.assertEqual(len(params), 1)
        self.assertEqual(json.loads(params[0]), ids)
        negated, neg_params = sql.in_clause("x.col", ids, negate=True)
        self.assertEqual(
            negated, "x.col NOT IN (SELECT value FROM json_each(?))"
        )
        self.assertEqual(neg_params, params)

    def test_an_empty_list_matches_nothing_or_everything(self):
        self.assertEqual(sql.in_clause("x", []), ("0", []))
        self.assertEqual(sql.in_clause("x", [], negate=True), ("1", []))


if __name__ == "__main__":
    unittest.main()
