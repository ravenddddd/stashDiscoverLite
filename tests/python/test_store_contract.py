"""The store's wire contract, frozen.

The store is being split into a package without changing a single byte of what
the frontend receives. This test replays one scripted session against the
store and compares every response with a fixture that was recorded from the
pre-split code (see `--record` below). Any accidental change in a field name,
an ordering rule, a clamp or a truncation message shows up as a diff here.

The script touches no network: the image download and the r18 gallery are
replaced with fixed answers, and the clock is a monotonic counter.
"""

import contextlib
import importlib.util
import json
import pathlib
import sys
import tempfile
import unittest
from itertools import count
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
FIXTURE = pathlib.Path(__file__).resolve().parent / "fixtures" / "store_contract.json"

from backend.store.catalog import LIST_DETAIL_CHARS  # noqa: E402

# The list projection, expressed as a rule over the frozen full rows: the
# fixture was recorded before the split and still describes `catalog.scene`
# exactly. If the list starts sending more or less than this, the test fails.
LIST_KEYS = (
    "id", "code", "title", "release_date", "duration", "studio", "details",
    "images", "tags", "cover_local", "shots_status",
)
LIST_PERFORMER_KEYS = ("id", "name", "image", "image_local")
BASE_MS = 1_700_000_000_000
ENDPOINT = "https://box.test/graphql"

SCENES = [
    {
        "id": "Scene-A",
        "code": "ABC-123",
        "title": "Title A",
        "release_date": "2026-01-02",
        "duration": 5400,
        "studio": {"id": "S-1", "name": "Studio One"},
        "details": "Details A",
        "production_date": "2026-01-01",
        "director": "Dir",
        "images": ["https://img.test/a.jpg"],
        "urls": [
            {
                "url": "https://r18.dev/videos/vod/movies/detail/-/id=abc001/",
                "site": {
                    "name": "Site One",
                    "icon": "https://img.test/icon.png",
                    "category": {"name": "Streaming", "sort_order": 2},
                },
            },
            {"url": "https://other.test/x", "site": {"name": "Other"}},
        ],
        "tags": [{"id": "T-1", "name": "Tag One"}, "plain"],
        "performers": [
            {
                "id": "P-1",
                "name": "Perf One",
                "image": "https://img.test/p.jpg",
                "gender": "Female",
                "birth_date": "1990-01-01",
                "country": "JP",
            }
        ],
    },
    {"id": "Scene-B", "title": "No code"},
]


def fake_image_fetch(url):
    return b"fake-image-bytes", "image/png", "png"


def fake_gallery(_json_url):
    return ["https://img.test/shot1.jpg", "https://img.test/shot2.jpg"]


def contract(adapter, plugin_dir):
    """Every op the frontend uses, in the order a session would hit them."""
    records = []

    def step(name, op, payload=None):
        try:
            records.append({"op": name, "result": adapter.run(op, payload or {}, plugin_dir)})
        except Exception as exc:  # recorded, not swallowed
            records.append(
                {"op": name, "error": type(exc).__name__, "message": str(exc)}
            )

    step("load.empty", "load")
    step(
        "patch.mixed",
        "patch",
        {
            "ops": [
                {"op": "ignore_scene.set", "endpoint": ENDPOINT, "id": "Scene-A",
                 "snapshot": '{"x":1}', "created_at": BASE_MS - 5000},
                {"op": "ignore_performer.set", "endpoint": ENDPOINT, "id": "P-1",
                 "snapshot": '{"n":"A"}'},
                {"op": "follow.set", "endpoint": ENDPOINT, "id": "P-1",
                 "meta": '{"name":"A"}'},
                {"op": "read.set", "key": ENDPOINT + ":Scene-A", "at": BASE_MS + 5000},
                {"op": "pref.set", "key": "theme", "value": "dark"},
                {"op": "state.set", "key": "lastTab", "value": "all"},
                {"op": "read.set", "key": "k2"},
                {"op": "bogus.action", "id": "x"},
                {"op": "ignore_scene.del", "endpoint": ENDPOINT, "id": "not-there"},
            ]
        },
    )
    step("load.filled", "load")
    step("patch.no_ops", "patch", {})
    step("prune_read", "prune_read", {"before": BASE_MS + 1000})
    step("load.pruned", "load")
    step("catalog.upsert", "catalog.upsert", {"endpoint": ENDPOINT, "scenes": SCENES})
    step("catalog.upsert.again", "catalog.upsert", {"endpoint": ENDPOINT, "scenes": SCENES[:1]})
    step("catalog.upsert.bad", "catalog.upsert", {"endpoint": ENDPOINT})
    step("catalog.query.all", "catalog.query")
    step("catalog.query.endpoint", "catalog.query", {"endpoint": ENDPOINT.upper()})
    step("catalog.query.performer", "catalog.query", {"performer": "p-1"})
    step("catalog.query.studio", "catalog.query", {"studio": "S-1"})
    step("catalog.query.since", "catalog.query", {"since": "2026-01-01"})
    step("catalog.query.paged", "catalog.query", {"limit": 1, "offset": 1})
    step("catalog.query.silly", "catalog.query", {"limit": -4, "offset": -1})
    step("catalog.scene", "catalog.scene", {"endpoint": ENDPOINT, "scene_id": "Scene-A"})
    step("catalog.scene.missing", "catalog.scene", {"endpoint": ENDPOINT, "scene_id": "nope"})
    step("catalog.replace_owned", "catalog.replace_owned",
         {"keys": [ENDPOINT + ":Scene-A", "code:abc-123", " Code:ABC-123 "]})
    step("catalog.query.missing", "catalog.query", {"missing_only": True})
    step("shots.nosource", "shots.fetch", {"endpoint": ENDPOINT, "scene_id": "Scene-B"})
    step("shots.cached", "shots.fetch", {"endpoint": ENDPOINT, "scene_id": "Scene-A"})
    step("shots.force", "shots.fetch", {"endpoint": ENDPOINT, "scene_id": "Scene-A", "force": True})
    step("shots.missing", "shots.fetch", {"endpoint": ENDPOINT, "scene_id": "nope"})
    step("sync.targets", "sync.targets", {"targets": [
        {"endpoint": ENDPOINT, "kind": "performer", "target_id": "P-1"},
        {"endpoint": ENDPOINT, "kind": "studio", "target_id": "S-1"},
        {"endpoint": ENDPOINT, "kind": "performer", "target_id": "P-1"},
        {"endpoint": ENDPOINT, "kind": "performer"},
    ]})
    step("sync.next", "sync.next")
    step("sync.report", "sync.report", {
        "endpoint": ENDPOINT, "kind": "performer", "target_id": "p-1",
        "cursor_page": 2, "status": "done", "pages": 3, "upserts": 20,
    })
    step("sync.next.after", "sync.next")
    step("image.ensure", "image.ensure", {"urls": [
        "https://img.test/a.jpg", "https://img.test/p.jpg", "not-a-url",
    ]})
    step("image.ensure.again", "image.ensure", {"urls": ["https://img.test/a.jpg"]})
    step("image.missing", "image.ensure", {"missing": True, "limit": 2})
    step("image.reconcile", "image.reconcile")
    step("catalog.remove", "catalog.remove", {"endpoint": ENDPOINT, "scenes": ["Scene-B"]})
    step("catalog.remove.bad", "catalog.remove", {"endpoint": ENDPOINT})
    step("catalog.query.after_remove", "catalog.query")
    step("catalog.clear", "catalog.clear")
    step("catalog.query.cleared", "catalog.query")
    step("unknown", "nope")
    return records


class ContractRunner(unittest.TestCase):
    def test_the_store_matches_the_frozen_contract(self):
        adapter = new_adapter()
        with tempfile.TemporaryDirectory() as tmp:
            with adapter.frozen(count(BASE_MS, 1000)):
                actual = contract(adapter, tmp)
        self.assertEqual(actual, expected_records())


def _slim_row(row):
    slim = {key: row[key] for key in LIST_KEYS}
    slim["details"] = (row["details"] or "")[:LIST_DETAIL_CHARS]
    slim["performers"] = [
        {key: performer[key] for key in LIST_PERFORMER_KEYS}
        for performer in row["performers"]
    ]
    return slim


def expected_records():
    """The fixture, with the list projection applied to `catalog.query`."""
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    for step in data:
        result = step.get("result")
        if (
            step["op"].startswith("catalog.query")
            and isinstance(result, dict)
            and "scenes" in result
        ):
            result["scenes"] = [_slim_row(row) for row in result["scenes"]]
    return data


class _Adapter:
    run = None

    @contextlib.contextmanager
    def frozen(self, clock):
        yield


class _OldAdapter(_Adapter):
    """The pre-split flat module, used only by `--record`."""

    def __init__(self, module):
        self.module = module
        self.run = module.run

    @contextlib.contextmanager
    def frozen(self, clock):
        with mock.patch.object(self.module, "now_ms", side_effect=clock), \
                mock.patch.object(self.module, "image_fetch", fake_image_fetch), \
                mock.patch.object(self.module, "_r18_gallery", fake_gallery):
            yield


class _NewAdapter(_Adapter):
    """The package: the clock and the two network calls live one layer down."""

    def __init__(self):
        from backend.ops import store as store_ops
        from backend.services import images as images_service
        from backend.services import r18 as r18_service
        from backend.store import db

        self._db = db
        self._images = images_service
        self._r18 = r18_service
        self.run = store_ops.run

    @contextlib.contextmanager
    def frozen(self, clock):
        with mock.patch.object(self._db, "now_ms", side_effect=clock), \
                mock.patch.object(self._images, "image_fetch", fake_image_fetch), \
                mock.patch.object(self._r18, "r18_gallery", fake_gallery):
            yield


def new_adapter():
    return _NewAdapter()


def load_module_by_path(path):
    spec = importlib.util.spec_from_file_location("sdr_store_frozen", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def record(module_path):
    module = load_module_by_path(module_path)
    with tempfile.TemporaryDirectory() as tmp:
        clock = count(BASE_MS, 1000)
        with _OldAdapter(module).frozen(clock):
            data = contract(_OldAdapter(module), tmp)
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    # Write LF explicitly: Python's text mode would translate to CRLF on
    # Windows, and the repo's formatter (and git) expect LF.
    with open(FIXTURE, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print("recorded {} steps → {}".format(len(data), FIXTURE))


if __name__ == "__main__":
    if "--record" in sys.argv:
        record(sys.argv[sys.argv.index("--record") + 1])
    else:
        unittest.main()
