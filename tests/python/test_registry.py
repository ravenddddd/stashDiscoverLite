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
TABLE_ROW = re.compile(r"^\| `([^`]+)` \| `([^`]+)` \| (.*?) \|\s*$", re.M)


def literals(pattern):
    found = set()
    for path in pathlib.Path(ROOT, "src").rglob("*.ts*"):
        text = path.read_text(encoding="utf-8", errors="replace")
        found.update(pattern.findall(text))
    return found


def table_rows(doc, heading):
    """The rows of the table under one heading in doc/ops.md."""
    section = doc.split(heading, 1)[1].split("## ", 1)[0]
    return TABLE_ROW.findall(section)


def handler_path(module, attribute, default):
    return "{}.{}".format(module or default, attribute)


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

    def test_a_scraper_op_loads_the_reader_config(self):
        # The scraper service keeps the chain in module state; a handler that
        # names it has to ask `store.run` to apply the config first.
        offenders = []
        for name, (_module, _attribute, needs) in store_ops.OPS.items():
            handler = store_ops.handler_for(name)
            code = getattr(handler, "__code__", None)
            if (
                code is not None
                and "scrapers" in code.co_names
                and store_ops.SCRAPERS not in needs
            ):
                offenders.append(name)
        self.assertEqual(offenders, [])

    def test_every_op_is_documented(self):
        # doc/ops.md is written by hand after a registry change; this is what
        # makes forgetting it a red test rather than a stale file.
        doc = (ROOT / "doc" / "ops.md").read_text(encoding="utf-8")
        missing = sorted(name for name in store_ops.OPS if "`" + name + "`" not in doc)
        self.assertEqual(missing, [])

    def test_every_mode_and_task_is_documented(self):
        doc = (ROOT / "doc" / "ops.md").read_text(encoding="utf-8")
        missing = sorted(
            ["mode:" + name for name in MODES if "`" + name + "`" not in doc]
            + [f"task:{name}" for name in task_ops.TASKS if "`" + name + "`" not in doc]
        )
        self.assertEqual(missing, [])

    def test_every_documented_handler_matches_the_registry(self):
        # The name check above does not notice a handler that points at the
        # wrong module. Compare the documented path with the registry's.
        doc = (ROOT / "doc" / "ops.md").read_text(encoding="utf-8")
        ops = {
            name: handler
            for name, handler, _ in table_rows(doc, "## Store operations")
        }
        for name, (module, attribute, _needs) in store_ops.OPS.items():
            self.assertEqual(
                ops.get(name),
                handler_path(module, attribute, "backend.ops.store"),
                name,
            )
        modes = {name: handler for name, handler, _ in table_rows(doc, "## Modes")}
        for name, (module, attribute) in MODES.items():
            self.assertEqual(
                modes.get(name),
                handler_path(module, attribute, "backend.entry.main"),
                name,
            )
        tasks = {name: handler for name, handler, _ in table_rows(doc, "## Tasks")}
        for name, handler in task_ops.TASKS.items():
            self.assertEqual(
                tasks.get(name), "backend.ops.tasks." + handler.__name__, name
            )

    def test_every_documented_row_has_a_description(self):
        doc = (ROOT / "doc" / "ops.md").read_text(encoding="utf-8")
        empty = [
            "{}: {}".format(heading, name)
            for heading in ("## Modes", "## Store operations", "## Tasks")
            for name, _handler, description in table_rows(doc, heading)
            if not description.strip()
        ]
        self.assertEqual(empty, [])

    def test_the_tasks_are_the_manifest_s(self):
        manifest = (ROOT / "stashDiscoverLite.yml").read_text(encoding="utf-8")
        declared = {
            match.group(1).strip().lower()
            for match in re.finditer(r"^\s*-\s*name:\s*(\S+)\s*$", manifest, re.M)
        }
        self.assertEqual(set(task_ops.TASKS), declared)


if __name__ == "__main__":
    unittest.main()
