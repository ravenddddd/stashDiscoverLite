"""The pager's window: the tab's and the feed's formulas, one at a time."""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services.paging import entity_allowance, window  # noqa: E402


def entity(**over):
    base = dict(
        kind="entity",
        quick=False,
        cached_only=False,
        decision_view=False,
        include_owned=False,
        matched=None,
        total=800,
        stored=500,
        rows=500,
        budget=500,
        owned_ok=True,
        owned_count=200,
        ended=False,
        complete=False,
        cap=200,
        count=120,
    )
    base.update(over)
    return window(**base)


def view(**over):
    base = dict(
        kind="latest",
        quick=False,
        cached_only=False,
        decision_view=False,
        include_owned=False,
        matched=None,
        total=5000,
        stored=200,
        rows=None,
        budget=None,
        owned_ok=False,
        owned_count=0,
        ended=False,
        complete=False,
        cap=200,
        count=120,
    )
    base.update(over)
    return window(**base)


class EntityWindowTest(unittest.TestCase):
    def test_a_missing_view_subtracts_owned_within_the_stored_bound(self):
        # max(total - owned, matched) = 600, then no promise past
        # matched + (total - stored) = 420, then the walk's budget.
        result = entity()
        self.assertEqual(result["matched"], 120)
        self.assertEqual(result["reach"], 420)
        self.assertFalse(result["whole"])

    def test_including_the_library_half_still_answers_what_the_filters_hide(self):
        # The source says 800, the store holds 500 and the filters leave 120.
        # The walk's budget is the only thing that may add rows: 300.
        result = entity(include_owned=True, budget=300)
        self.assertEqual(result["reach"], 300)

    def test_an_included_half_does_not_promise_rows_its_filters_hide(self):
        # 1,779 at the source, 1,758 stored, 865 visible after the ignored
        # entities took 893 out: the honest reach is 865 + the 21 rows still
        # unwalked, not the source's count.
        result = entity(
            include_owned=True,
            total=1779,
            stored=1758,
            rows=1758,
            budget=1758,
            count=865,
        )
        self.assertEqual(result["matched"], 865)
        self.assertEqual(result["reach"], 886)

    def test_a_fully_walked_filtered_half_ends_at_its_visible_rows(self):
        # Every source row is stored, so the filters are the whole reach.
        result = entity(
            include_owned=True,
            total=1779,
            stored=1779,
            rows=1779,
            budget=1779,
            count=865,
        )
        self.assertEqual(result["reach"], 865)

    def test_an_unreadable_owned_mirror_stops_at_the_rows_on_screen(self):
        result = entity(owned_ok=False)
        self.assertEqual(result["reach"], 120)

    def test_a_store_only_read_answers_what_it_matched(self):
        result = entity(cached_only=True)
        self.assertEqual(result["reach"], 120)

    def test_a_decision_view_answers_what_it_matched(self):
        result = entity(decision_view=True)
        self.assertEqual(result["reach"], 120)

    def test_a_read_past_the_end_is_the_last_word(self):
        result = entity(ended=True, count=100)
        self.assertEqual(result["reach"], 100)
        self.assertTrue(result["whole"])

    def test_a_complete_filmography_is_whole(self):
        result = entity(complete=True)
        self.assertTrue(result["whole"])

    def test_a_quick_paint_does_not_vouch_for_the_window(self):
        result = entity(quick=True, cached_only=True)
        self.assertFalse(result["whole"])


class ViewWindowTest(unittest.TestCase):
    def test_the_newest_list_reaches_what_the_pages_store(self):
        result = view()
        self.assertEqual(result["matched"], 120)
        self.assertEqual(result["reach"], 200)
        self.assertFalse(result["whole"])

    def test_a_whole_newest_list_ends_at_its_rows(self):
        result = view(complete=True)
        self.assertEqual(result["reach"], 120)
        self.assertTrue(result["whole"])

    def test_a_cache_only_view_answers_the_store(self):
        result = view(cached_only=True)
        self.assertEqual(result["reach"], 120)
        self.assertTrue(result["whole"])

    def test_a_decision_view_answers_the_store(self):
        result = view(decision_view=True)
        self.assertEqual(result["reach"], 120)
        self.assertTrue(result["whole"])

    def test_a_quick_view_does_not_vouch(self):
        result = view(quick=True, cached_only=True)
        self.assertFalse(result["whole"])

    def test_the_cap_never_exceeds_the_source_count(self):
        result = view(total=150, stored=100, count=60, cap=150)
        self.assertEqual(result["reach"], 150)


class EntityAllowanceTest(unittest.TestCase):
    def test_a_fully_walked_list_has_no_page_left_to_add(self):
        # Seven stored pages cover the source's 613 rows; the 323 linked rows
        # are all the list can serve (overlapping ids inflate the count).
        self.assertEqual(entity_allowance(323, 7, 613, 20, 100), 323)

    def test_a_partial_list_may_still_add_its_remaining_source_pages(self):
        self.assertEqual(entity_allowance(323, 4, 613, 20, 100), 613)

    def test_the_storage_ceiling_caps_an_unknown_length(self):
        self.assertEqual(entity_allowance(50, 0, 0, 20, 100), 2050)

    def test_pages_past_the_source_still_hold_their_rows(self):
        self.assertEqual(entity_allowance(323, 9, 613, 20, 100), 323)


class TrendWindowTest(unittest.TestCase):
    def test_a_settled_ranking_ends_at_what_the_filters_leave(self):
        result = view(kind="trend", matched=40, stored=200, total=900)
        self.assertEqual(result["matched"], 40)
        self.assertEqual(result["reach"], 40)
        self.assertTrue(result["whole"])

    def test_an_unsettled_ranking_reaches_the_cap(self):
        result = view(kind="trend", matched=40, stored=100, total=900)
        self.assertEqual(result["reach"], 200)
        self.assertFalse(result["whole"])

    def test_a_cached_ranking_has_no_further_page(self):
        result = view(
            kind="trend", matched=40, stored=40, total=40, cached_only=True
        )
        self.assertEqual(result["reach"], 40)
        self.assertTrue(result["whole"])


if __name__ == "__main__":
    unittest.main()
