"""The per-source request cap: Stash's setting, applied to the pacer."""

import pathlib
import sys
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.adapters.stash import StashApi  # noqa: E402
from backend.services.source import client as box_service  # noqa: E402
from backend.services.source import sources  # noqa: E402

BOX = {"endpoint": "https://box.test/graphql"}
LIMITED = {"endpoint": "https://limited.test/graphql", "max_requests_per_minute": 60}


class StashHost(StashApi):
    """A host that answers `stashBoxes`, optionally rejecting the new field."""

    def __init__(self, boxes, reject_limit=False):
        super().__init__({})
        self.boxes = boxes
        self.reject_limit = reject_limit
        self.queries = []

    def graphql(self, query, variables=None):
        self.queries.append(query)
        if self.reject_limit and "max_requests_per_minute" in query:
            raise RuntimeError(
                'GQL error: [{"message": "Cannot query field '
                '\\"max_requests_per_minute\\" on type \\"StashBox\\"."}]'
            )
        return {"configuration": {"general": {"stashBoxes": self.boxes}}}


class BoxLimitTest(unittest.TestCase):
    def setUp(self):
        box_service._last_request.clear()

    def test_zero_and_junk_read_as_the_default(self):
        self.assertEqual(
            box_service.requests_per_minute({}),
            box_service.DEFAULT_MAX_REQUESTS_PER_MINUTE,
        )
        self.assertEqual(
            box_service.requests_per_minute({"max_requests_per_minute": 0}),
            240,
        )
        self.assertEqual(
            box_service.requests_per_minute({"max_requests_per_minute": "x"}),
            240,
        )
        self.assertEqual(
            box_service.requests_per_minute({"max_requests_per_minute": 120}),
            120,
        )

    def test_the_slot_is_the_sources_own_minute(self):
        clock = {"now": 1000.0}

        def monotonic():
            return clock["now"]

        def sleep(seconds):
            clock["now"] += seconds

        with mock.patch.object(box_service.time, "monotonic", monotonic), \
                mock.patch.object(box_service.time, "sleep", sleep):
            self.assertEqual(box_service._wait_for_slot(BOX), 0)
            self.assertEqual(box_service._wait_for_slot(BOX), 250)
            self.assertEqual(box_service._wait_for_slot(LIMITED), 0)
            self.assertEqual(box_service._wait_for_slot(LIMITED), 1000)

    def test_another_endpoint_has_its_own_slot(self):
        clock = {"now": 1000.0}
        other = {"endpoint": "https://other.test/graphql"}

        with mock.patch.object(
            box_service.time, "monotonic", lambda: clock["now"]
        ), mock.patch.object(
            box_service.time, "sleep", lambda s: clock.update(now=clock["now"] + s)
        ):
            self.assertEqual(box_service._wait_for_slot(LIMITED), 0)
            self.assertEqual(box_service._wait_for_slot(other), 0)

    def test_the_host_list_carries_the_limit(self):
        out = sources.boxes_from(
            {
                "boxes": [
                    {
                        "endpoint": "https://A.test/graphql",
                        "max_requests_per_minute": 120,
                    },
                    {"endpoint": "https://b.test/graphql"},
                    {
                        "endpoint": "https://c.test/graphql",
                        "max_requests_per_minute": "junk",
                    },
                ]
            },
            None,
        )
        self.assertEqual(
            out["https://a.test/graphql"]["max_requests_per_minute"], 120
        )
        self.assertEqual(
            out["https://b.test/graphql"]["max_requests_per_minute"], 0
        )
        self.assertEqual(
            out["https://c.test/graphql"]["max_requests_per_minute"], 0
        )

    def test_the_request_url_keeps_the_readers_case(self):
        out = sources.boxes_from(
            {"boxes": [{"endpoint": "https://Box.Test/StashProxy/graphql"}]},
            None,
        )
        self.assertEqual(
            out["https://box.test/stashproxy/graphql"]["url"],
            "https://Box.Test/StashProxy/graphql",
        )

    def test_an_old_host_falls_back_to_the_plain_query(self):
        host = StashHost(
            [{"name": "A", "endpoint": "https://a.test/graphql", "api_key": "k"}],
            reject_limit=True,
        )
        boxes = host.stash_boxes()
        self.assertEqual(len(host.queries), 2)
        self.assertIn("max_requests_per_minute", host.queries[0])
        self.assertNotIn("max_requests_per_minute", host.queries[1])
        self.assertEqual(boxes[0]["max_requests_per_minute"], 0)

    def test_a_new_host_reads_the_limit(self):
        host = StashHost(
            [
                {
                    "name": "A",
                    "endpoint": "https://a.test/graphql",
                    "api_key": "k",
                    "max_requests_per_minute": 60,
                }
            ]
        )
        boxes = host.stash_boxes()
        self.assertEqual(len(host.queries), 1)
        self.assertEqual(boxes[0]["max_requests_per_minute"], 60)

    def test_other_failures_do_not_fall_back(self):
        class Broken(StashApi):
            def __init__(self):
                super().__init__({})
                self.queries = []

            def graphql(self, query, variables=None):
                self.queries.append(query)
                raise RuntimeError("Stash GraphQL request failed (HTTP 500)")

        host = Broken()
        with self.assertRaises(RuntimeError):
            host.stash_boxes()
        self.assertEqual(len(host.queries), 1)


if __name__ == "__main__":
    unittest.main()
