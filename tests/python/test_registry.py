"""The op registry, the mode registry and the task list are one each.

Every op the frontend names has to exist here, or the call dies at the wire
with an "unknown store op" the reader cannot act on. The check reads the
TypeScript for the literals it sends, which is the only way to see a typo
before a user does.
"""

import importlib.util
import pathlib
import re
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.entry.main import MODES  # noqa: E402
from backend.ops import store as store_ops  # noqa: E402
from backend.ops import tasks as task_ops  # noqa: E402

OP_LITERAL = re.compile(r'\bop:\s*"([a-z][a-z_.]+)"')
MODE_LITERAL = re.compile(r'\bmode:\s*"([a-z][a-z_]+)"')


def literals(pattern):
    found = set()
    for path in pathlib.Path(ROOT, "src").rglob("*.ts*"):
        text = path.read_text(encoding="utf-8", errors="replace")
        found.update(pattern.findall(text))
    return found


class RegistryTest(unittest.TestCase):
    def test_every_op_the_frontend_names_is_registered(self):
        missing = sorted(literals(OP_LITERAL) - set(store_ops.OPS))
        self.assertEqual(missing, [])

    def test_every_mode_the_frontend_names_is_registered(self):
        # `mode: "task"` and the rest of the dispatch keys.
        missing = sorted(literals(MODE_LITERAL) - set(MODES))
        self.assertEqual(missing, [])

    def test_every_op_module_resolves(self):
        broken = []
        for name, (module, _attribute, _needs) in store_ops.OPS.items():
            if module is None:
                continue
            if importlib.util.find_spec(module) is None:
                broken.append(f"{name} -> {module}")
        self.assertEqual(broken, [])

    def test_every_op_declares_a_handler(self):
        # `handler_for` would import the module anyway; this fails at test time
        # instead of at the first call.
        missing = []
        for name, (_module, attribute, _needs) in store_ops.OPS.items():
            if store_ops.handler_for(name) is None:
                missing.append(f"{name} -> {attribute}")
        self.assertEqual(missing, [])

    def test_the_tasks_are_the_manifest_s(self):
        manifest = (ROOT / "stashDiscoverLite.yml").read_text(encoding="utf-8")
        declared = {
            match.group(1).strip().lower()
            for match in re.finditer(r"^\s*-\s*name:\s*(\S+)\s*$", manifest, re.M)
        }
        self.assertEqual(set(task_ops.TASKS), declared)


if __name__ == "__main__":
    unittest.main()
