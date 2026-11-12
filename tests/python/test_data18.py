"""The data18 transport helpers that do not call the network."""

import unittest
from types import SimpleNamespace

from backend.services import data18


class CookieHeaderTest(unittest.TestCase):
    def setUp(self):
        self._jar = data18._JAR
        self.addCleanup(setattr, data18, "_JAR", self._jar)

    def test_a_stale_last_media_is_appended(self):
        data18._JAR = [
            SimpleNamespace(name="age_check_done", value="1"),
            SimpleNamespace(name="last_media", value="scene-9"),
        ]
        self.assertEqual(
            data18.cookie_header(), "age_check_done=1; last_media=scene-0"
        )

    def test_no_jar_means_no_cookie(self):
        data18._JAR = None
        self.assertEqual(data18.cookie_header(), "")
