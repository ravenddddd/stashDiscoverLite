"""The exclusive pid-file primitive the daemons and a restore share."""

import os
import pathlib
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core import lockfile  # noqa: E402


class LockfileTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.path = os.path.join(self._tmp.name, "one.lock")

    def dead_pid(self):
        process = subprocess.Popen([sys.executable, "-c", "pass"])
        process.wait()
        return process.pid

    def test_one_claim_wins_and_release_frees_it(self):
        self.assertTrue(lockfile.claim(self.path))
        self.assertFalse(lockfile.claim(self.path))
        lockfile.drop(self.path)
        self.assertTrue(lockfile.claim(self.path))

    def test_a_dead_owner_is_taken_over(self):
        with open(self.path, "w", encoding="ascii") as handle:
            handle.write(str(self.dead_pid()))
        self.assertTrue(lockfile.claim(self.path))
        self.assertFalse(lockfile.claim(self.path))

    def test_a_half_written_marker_counts_as_live_while_fresh(self):
        with open(self.path, "w", encoding="ascii") as handle:
            handle.write("")
        self.assertTrue(lockfile.held(self.path))
        old = time.time() - lockfile.GRACE_SECONDS - 5
        os.utime(self.path, (old, old))
        self.assertFalse(lockfile.held(self.path))
        self.assertFalse(os.path.exists(self.path))


if __name__ == "__main__":
    unittest.main()
