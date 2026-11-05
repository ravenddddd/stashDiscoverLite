"""Tests for the plugin's own SQLite store.

The store is the half that survives a private window, so these cover the rules
the browser cannot enforce on its own: normalization, upserts, deletion,
independent application of a bad op, and read-mark expiry.
"""

import importlib.util
import pathlib
import tempfile
import unittest

STORE = (
    pathlib.Path(__file__).resolve().parents[2] / "legacy" / "sdr_store.py"
)


def load_store():
    spec = importlib.util.spec_from_file_location("sdr_store_under_test", STORE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.store = load_store()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name

    def run_op(self, op, payload=None):
        return self.store.run(op, payload or {}, self.dir)

    def patch(self, *ops):
        return self.run_op("patch", {"ops": list(ops)})

    def test_empty_load_has_the_v1_shape(self):
        data = self.run_op("load")
        self.assertEqual(data["version"], 1)
        self.assertEqual(data["ignore_scenes"], [])
        self.assertEqual(data["ignore_performers"], [])
        self.assertEqual(data["followed"], [])
        self.assertEqual(data["read_marks"], {})
        self.assertEqual(data["prefs"], {})

    def test_schema_version_is_written(self):
        self.run_op("load")
        conn = self.store.connect(self.store.db_path(self.dir))
        try:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(version, 1)

    def test_ignore_roundtrip_and_delete(self):
        result = self.patch(
            {
                "op": "ignore_scene.set",
                "endpoint": "HTTPS://EXAMPLE/GRAPHQL",
                "id": "ABC",
                "snapshot": '{"title":"x"}',
                "created_at": 100,
            },
            {
                "op": "ignore_performer.set",
                "endpoint": "https://example/graphql",
                "id": "P1",
                "snapshot": '{"name":"A"}',
            },
        )
        self.assertEqual(result, {"applied": 2, "errors": []})

        data = self.run_op("load")
        self.assertEqual(data["ignore_scenes"][0]["endpoint"], "https://example/graphql")
        self.assertEqual(data["ignore_scenes"][0]["id"], "abc")
        self.assertEqual(data["ignore_performers"][0]["id"], "p1")

        self.patch(
            {
                "op": "ignore_scene.del",
                "endpoint": "https://example/graphql",
                "id": "abc",
            }
        )
        self.assertEqual(self.run_op("load")["ignore_scenes"], [])

    def test_upsert_replaces_the_snapshot(self):
        self.patch(
            {
                "op": "ignore_scene.set",
                "endpoint": "e",
                "id": "1",
                "snapshot": '{"title":"old"}',
                "created_at": 1,
            }
        )
        self.patch(
            {
                "op": "ignore_scene.set",
                "endpoint": "e",
                "id": "1",
                "snapshot": '{"title":"new"}',
                "created_at": 2,
            }
        )
        rows = self.run_op("load")["ignore_scenes"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["snapshot"], '{"title":"new"}')

    def test_follow_and_prefs_roundtrip(self):
        self.patch(
            {
                "op": "follow.set",
                "endpoint": "e",
                "id": "p1",
                "meta": '{"name":"A"}',
                "created_at": 5,
            },
            {"op": "pref.set", "key": "recentDays", "value": "30"},
        )
        data = self.run_op("load")
        self.assertEqual(data["followed"][0]["meta"], '{"name":"A"}')
        self.assertEqual(data["prefs"], {"recentDays": "30"})

        self.patch({"op": "follow.del", "endpoint": "e", "id": "p1"})
        self.patch({"op": "pref.del", "key": "recentDays"})
        data = self.run_op("load")
        self.assertEqual(data["followed"], [])
        self.assertEqual(data["prefs"], {})

    def test_read_marks_roundtrip_and_expire(self):
        now = self.store.now_ms()
        self.patch({"op": "read.set", "key": "e:one", "at": now})
        self.patch(
            {
                "op": "read.set",
                "key": "e:old",
                "at": now - self.store.READ_MARK_TTL_MS - 1000,
            }
        )
        marks = self.run_op("load")["read_marks"]
        self.assertIn("e:one", marks)
        self.assertNotIn("e:old", marks)

    def test_prune_read(self):
        self.patch({"op": "read.set", "key": "e:one", "at": 1000})
        result = self.run_op("prune_read", {"before": 2000})
        self.assertEqual(result["deleted"], 1)
        self.assertEqual(self.run_op("load")["read_marks"], {})

    def test_a_bad_op_does_not_discard_the_others(self):
        result = self.patch(
            {"op": "nonsense"},
            {"op": "pref.set", "key": "k", "value": "v"},
        )
        self.assertEqual(result["applied"], 1)
        self.assertEqual(len(result["errors"]), 1)
        self.assertEqual(self.run_op("load")["prefs"], {"k": "v"})

    def test_unknown_op_raises(self):
        with self.assertRaises(ValueError):
            self.run_op("explode")

    def test_data_survives_a_reconnect(self):
        self.patch({"op": "pref.set", "key": "k", "value": "v"})
        # run() opens and closes a connection per call; a second call reads it.
        self.assertEqual(self.run_op("load")["prefs"], {"k": "v"})


if __name__ == "__main__":
    unittest.main()
