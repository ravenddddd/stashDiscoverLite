"""Tests for grouping rows into films.

The rules are the design: intersect-or-not decides, transitively, and a hub key
must not be allowed to join unrelated releases.
"""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services import films  # noqa: E402


class GroupRowsTest(unittest.TestCase):
    def test_rows_sharing_a_key_are_one_film(self):
        self.assertEqual(
            films.group_rows([["a", "b"], ["b", "c"], ["d"]]),
            [[0, 1], [2]],
        )

    def test_the_relation_is_transitive(self):
        # A{a,b} ~ B{b,c} ~ C{c,d}: A and C share nothing and still join.
        self.assertEqual(
            films.group_rows([["a", "b"], ["b", "c"], ["c", "d"]]),
            [[0, 1, 2]],
        )

    def test_a_row_without_keys_is_its_own_film(self):
        self.assertEqual(films.group_rows([[], [], []]), [[0], [1], [2]])

    def test_a_hub_key_does_not_join_rows(self):
        self.assertEqual(
            films.group_rows([["hub", "a"], ["hub", "b"]], hub_keys={"hub"}),
            [[0], [1]],
        )

    def test_a_row_falls_back_to_its_other_keys(self):
        # The hub is ignored, so the two rows join through `a` only.
        self.assertEqual(
            films.group_rows(
                [["hub", "a"], ["hub", "a", "b"], ["b"]], hub_keys={"hub"}
            ),
            [[0, 1, 2]],
        )

    def test_a_row_with_only_a_hub_key_matches_nothing(self):
        self.assertEqual(
            films.group_rows([["hub", "a"], ["hub"], ["a"]], hub_keys={"hub"}),
            [[0, 2], [1]],
        )

    def test_groups_are_ordered_by_their_first_row(self):
        groups = films.group_rows([["a"], ["b"], ["a"], ["b"]])
        self.assertEqual(groups, [[0, 2], [1, 3]])

    def test_empty_input(self):
        self.assertEqual(films.group_rows([]), [])

    def test_blank_keys_never_join(self):
        self.assertEqual(films.group_rows([[""], [""]]), [[0], [1]])
