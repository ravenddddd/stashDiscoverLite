"""The settings registry: one file, two languages, and the coverage it buys.

The tests here are about the contract rather than a feature: every setting the
two halves read is declared, every declared setting is read somewhere, and the
defaults the front end and the backend see are the same because they come from
the same JSON.
"""

import pathlib
import re
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core import settings as settings_service  # noqa: E402
from backend.core import settings_registry  # noqa: E402

# `settings.autoScan`, and the readers that take a key as their second word.
TS_READERS = re.compile(
    r"\bsetting(?:Bool|Text|Number|Enum|Json)\(\s*[A-Za-z_][\w.?]*\s*,\s*\"([A-Za-z]+)\""
)
# `text(cfg, "autoScan")`, `flag(cfg, "…")`, `int_setting(cfg, "…")`.
PY_READERS = re.compile(
    r"\b(?:text|flag|int_setting)\(\s*cfg\s*,\s*\"([A-Za-z]+)\""
)


def sources(root, suffixes):
    for path in root.rglob("*"):
        if path.is_file() and path.suffix in suffixes:
            yield path


class RegistryTest(unittest.TestCase):
    def test_the_defaults_both_halves_read(self):
        self.assertFalse(settings_registry.default("autoScan"))
        self.assertTrue(settings_registry.default("syncEnabled"))
        self.assertTrue(settings_registry.default("imageCacheEnabled"))
        self.assertTrue(settings_registry.default("trailerMuted"))
        self.assertTrue(settings_registry.default("importMatchAliases"))
        self.assertEqual(settings_registry.default("mediaScope"), "all")
        self.assertEqual(settings_registry.default("indexerType"), "jackett")
        self.assertEqual(settings_registry.default("imageCacheMb"), 512)
        # The two switches whose unset answer is "on when it was configured".
        self.assertTrue(settings_registry.spec("indexerEnabled").get("configured"))
        self.assertTrue(
            settings_registry.spec("downloaderEnabled").get("configured")
        )

    def test_the_backend_readers_take_their_defaults_from_the_registry(self):
        self.assertTrue(settings_service.flag({}, "syncEnabled"))
        self.assertFalse(settings_service.flag({}, "autoScan"))
        self.assertTrue(settings_service.import_match_aliases({}))
        self.assertEqual(settings_service.text({}, "indexerType"), "jackett")
        # Registered bounds answer when the caller names none.
        self.assertEqual(settings_service.int_setting({}, "indexerTimeout"), 120)
        self.assertEqual(
            settings_service.int_setting({"indexerTimeout": "5"}, "indexerTimeout"),
            10,
        )

    def test_an_unknown_key_is_a_typo_not_a_default(self):
        with self.assertRaises(KeyError):
            settings_registry.default("autoScanEnabled")

    def test_every_reader_names_a_declared_key(self):
        known = set(settings_registry.keys())
        missing = set()
        for path in sources(ROOT / "src", {".ts", ".tsx"}):
            text = path.read_text(encoding="utf-8")
            missing.update(TS_READERS.findall(text))
        for path in sources(ROOT / "backend", {".py"}):
            text = path.read_text(encoding="utf-8")
            missing.update(PY_READERS.findall(text))
        self.assertEqual(sorted(missing - known), [])

    def test_every_declared_key_is_read_somewhere(self):
        text = ""
        for path in sources(ROOT / "src", {".ts", ".tsx", ".json"}):
            text += path.read_text(encoding="utf-8")
        for path in sources(ROOT / "backend", {".py"}):
            text += path.read_text(encoding="utf-8")
        unused = [
            key for key in settings_registry.keys() if '"{}"'.format(key) not in text
        ]
        self.assertEqual(unused, [])


if __name__ == "__main__":
    unittest.main()
