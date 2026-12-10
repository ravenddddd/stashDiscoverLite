"""The back end's layer rules, as a check that fails on a wrong import.

doc/architecture.md orders the back end core -> adapters -> store -> services ->
entry -> ops. The modules still sit flat in `backend/`, but the direction of
their imports already follows that order — and this pins it, so a later move
into directories cannot quietly invert it.

Imports are read from the syntax tree, not the text, so a `from ... import`
inside a function counts: those are exactly the ones that hide from a grep.
Relative imports are resolved against the file's own package, which is how a
late `from .ops import store` in `main.py` is caught.
"""

import ast
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

PACKAGES = {"ops", "services", "store", "core", "entry", "adapters"}
ROOT_LAYER = "root"


def bucket(name):
    """The layer a dotted module name belongs to, or None if it is outside."""
    parts = name.split(".")
    if parts and parts[0] == "backend":
        parts = parts[1:]
    if not parts:
        return None
    if parts[0] in PACKAGES:
        return parts[0]
    return ROOT_LAYER


def resolve(file_path, node):
    """The dotted module an ImportFrom names, or None when it is not ours."""
    if node.level:
        package = file_path.relative_to(ROOT).with_suffix("").parts
        if package and package[0] == "backend":
            package = package[1:]
        # package[:-1] is the containing package: drop the module file name,
        # then walk up for each extra dot.
        base = list(package[:-1])
        for _ in range(node.level - 1):
            base = base[:-1]
        tail = node.module.split(".") if node.module else []
        return ".".join(["backend", *base, *tail]) if base or tail else None
    if node.module and (node.module == "backend" or node.module.startswith("backend.")):
        return node.module
    return None


def edges():
    """(file, from_layer, to_layer, to_module) for every backend import."""
    out = []
    for path in sorted(pathlib.Path(ROOT, "backend").rglob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.ImportFrom):
                continue
            module = resolve(path, node)
            if module is None:
                continue
            source = bucket(".".join(path.relative_to(ROOT).with_suffix("").parts))
            target = bucket(module)
            if source and target:
                out.append(
                    (
                        str(path.relative_to(ROOT)).replace("\\", "/"),
                        source,
                        target,
                        module,
                    )
                )
    return out


class LayeringTest(unittest.TestCase):
    def test_store_never_reaches_up_into_services(self):
        # Persistence does not call domain code. The five files below are the
        # caches that sit beside the tables they write; each moves when it is
        # extracted, and this list is the ratchet that makes that visible.
        offenders = sorted(
            {file for file, s, t, _m in edges() if s == "store" and t == "services"}
        )
        self.assertEqual(
            offenders,
            [
                "backend/store/cache/images.py",
                "backend/store/cache/shot_cache.py",
                "backend/store/cache/trailers.py",
                "backend/store/catalog/projection.py",
                "backend/store/catalog/write.py",
                "backend/store/shots.py",
            ],
        )

    def test_only_the_entry_point_reaches_ops(self):
        # ops is the top of the tree: everything above it is the process
        # boundary, and only main.py has a reason to name one (it dispatches).
        offenders = sorted(
            {
                f"{file} -> {module}"
                for file, s, t, module in edges()
                if t == "ops" and s != "ops"
            }
        )
        self.assertEqual(offenders, ["backend/entry/main.py -> backend.ops"])

    def test_services_and_store_never_reach_ops(self):
        offenders = sorted(
            {
                f"{file} -> {module}"
                for file, s, t, module in edges()
                if s in ("services", "store") and t == "ops"
            }
        )
        self.assertEqual(offenders, [])

    def test_the_packages_do_not_form_cycles(self):
        # Two packages that import each other cannot be read in either order.
        # The ledgered store -> services edges are the only pair that points
        # back; when they go, this expectation becomes an empty set.
        pairs = {
            (s, t)
            for _f, s, t, _m in edges()
            if s != t and s in PACKAGES and t in PACKAGES
        }
        cycles = sorted(
            {tuple(sorted((s, t))) for s, t in pairs if (t, s) in pairs}
        )
        self.assertEqual(cycles, [("services", "store")])


if __name__ == "__main__":
    unittest.main()
