"""The label parsed out of a Stash job description, and the queue lookup."""

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.jobs import has_job, job_label  # noqa: E402


class JobLabelTest(unittest.TestCase):
    def test_the_task_name_is_the_label(self):
        self.assertEqual(
            job_label({"description": "Running plugin task: Sync"}), "Sync"
        )

    def test_an_explicit_description_replaces_the_task_name(self):
        description = (
            "Running plugin task: stash-box request: findScenes"
            " https://box.test"
        )
        self.assertEqual(
            job_label({"description": description}),
            "stash-box request: findScenes https://box.test",
        )

    def test_a_native_job_names_no_plugin_task(self):
        self.assertEqual(
            job_label(
                {"description": "Generating cover for Chapter 2: Trailer"}
            ),
            "",
        )
        self.assertEqual(job_label({"description": "Scanning files"}), "")

    def test_a_job_without_a_description_names_none(self):
        self.assertEqual(job_label({}), "")
        self.assertEqual(job_label({"description": None}), "")


class HasJobTest(unittest.TestCase):
    class Stash:
        def __init__(self, jobs):
            self.jobs = jobs

        def job_queue(self):
            return self.jobs

    def test_a_queued_job_matches(self):
        stash = self.Stash(
            [
                {"description": "Running plugin task: Sync"},
                {"description": "Running plugin task: Scan"},
            ]
        )
        self.assertTrue(has_job(stash, "Sync"))
        self.assertFalse(has_job(stash, "Trailer"))

    def test_an_unreadable_queue_is_unknown(self):
        class Broken:
            def job_queue(self):
                raise RuntimeError("down")

        self.assertIsNone(has_job(Broken(), "Sync"))


if __name__ == "__main__":
    unittest.main()
