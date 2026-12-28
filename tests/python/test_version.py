"""The installed manifest version and the User-Agent built from it."""

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend import MANIFEST  # noqa: E402
from backend.core import version  # noqa: E402


class VersionTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def write_manifest(self, text):
        (pathlib.Path(self.dir) / MANIFEST).write_text(text, encoding="utf-8")

    def test_reads_the_manifest_version(self):
        self.write_manifest("name: test\nversion: 1.2.3\n")
        self.assertEqual(version.read_version(self.dir), "1.2.3")

    def test_only_the_top_level_version_line_counts(self):
        self.write_manifest("metadata:\n  version: 9.9.9\nversion: 1.2.3\n")
        self.assertEqual(version.read_version(self.dir), "1.2.3")

    def test_a_missing_manifest_reads_as_empty(self):
        self.assertEqual(version.read_version(self.dir), "")

    def test_the_user_agent_names_the_plugin_and_its_version(self):
        self.write_manifest("version: 1.2.3\n")
        self.assertEqual(
            version.user_agent(self.dir), "stashDiscoverLite/1.2.3"
        )

    def test_the_user_agent_falls_back_to_the_plugin_name(self):
        self.assertEqual(version.user_agent(self.dir), "stashDiscoverLite")
