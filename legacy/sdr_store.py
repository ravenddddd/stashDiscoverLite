"""
The plugin's own server-side store.

Stash gives a plugin no durable storage on the host: plugin settings live in
Stash's YAML, and everything else the frontend writes is browser-local. A
private window therefore loses every ignore, follow and read mark. This module
is the other half of the fix: a SQLite database beside the plugin entry point,
reached through `runPluginOperation` in `mode: "store"`.

It is not Stash's database and never touches it. The layout and the reasoning
are in doc/schema.md.

v1 holds decisions only:

    ignore_scenes, ignore_performers, followed, read_marks, prefs, app_state

The operations are `load`, `patch` and `prune_read`. `patch` takes a list of
small per-record operations, so one ignore click is one row write rather than a
rewrite of a megabyte-sized JSON blob.
"""

import json
import os
import sqlite3
import time

SCHEMA_VERSION = 1

# Read marks expire after seven days, matching the browser's own rule.
READ_MARK_TTL_MS = 7 * 24 * 3600 * 1000

# Guard rails for a malformed client. The browser already clips its snapshots
# (IGN_TEXT_CAP) well below this, and one patch is a handful of ops.
MAX_VALUE_CHARS = 20000
MAX_OPS = 5000

_SCHEMA = """
CREATE TABLE IF NOT EXISTS ignore_scenes (
  endpoint TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, scene_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS ignore_performers (
  endpoint TEXT NOT NULL,
  performer_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, performer_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS followed (
  endpoint TEXT NOT NULL,
  performer_id TEXT NOT NULL,
  meta TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, performer_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS read_marks (
  scene_key TEXT PRIMARY KEY,
  marked_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS read_marks_at ON read_marks(marked_at);

CREATE TABLE IF NOT EXISTS prefs (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
"""


def now_ms():
    return int(time.time() * 1000)


def db_path(plugin_dir):
    """The database file, creating data/ on first use."""
    data_dir = os.path.join(plugin_dir, "data")
    os.makedirs(data_dir, exist_ok=True)
    return os.path.join(data_dir, "sdr.sqlite3")


def connect(path):
    """Open a connection configured the way doc/schema.md specifies.

    `synchronous=FULL` is deliberate: losing the last ignore click to a power
    cut would defeat the point of moving it off the browser.
    """
    conn = sqlite3.connect(path, timeout=60.0)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=30000")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA synchronous=FULL")
    return conn


def ensure_schema(conn):
    """Create the v1 tables if they are not there yet.

    Two plugin processes can race on the first call. Every statement is
    `IF NOT EXISTS`, and the version is set last, so the loser of the race is
    a no-op rather than an error.
    """
    version = conn.execute("PRAGMA user_version").fetchone()[0] or 0
    if version >= SCHEMA_VERSION:
        return version
    conn.executescript(_SCHEMA)
    conn.execute("PRAGMA user_version = {}".format(SCHEMA_VERSION))
    conn.commit()
    return SCHEMA_VERSION


def _text(op, key, required=True, max_chars=MAX_VALUE_CHARS):
    value = op.get(key)
    if value is None and not required:
        return ""
    if not isinstance(value, str) or (required and not value):
        raise ValueError("{} must be a non-empty string".format(key))
    if len(value) > max_chars:
        raise ValueError("{} is too long".format(key))
    return value


def _part(op, key):
    return _text(op, key).strip().lower()


def _stamp(op):
    value = op.get("created_at")
    if isinstance(value, (int, float)) and value > 0:
        return int(value)
    return now_ms()


def _load(conn):
    # Expiry is part of reading: an old mark must not come back just because
    # the browser was closed before its own prune ran.
    cutoff = now_ms() - READ_MARK_TTL_MS
    with conn:
        conn.execute("DELETE FROM read_marks WHERE marked_at < ?", (cutoff,))

    ignore_scenes = [
        {"endpoint": row[0], "id": row[1], "snapshot": row[2], "created_at": row[3]}
        for row in conn.execute(
            "SELECT endpoint, scene_id, snapshot, created_at"
            " FROM ignore_scenes ORDER BY created_at"
        )
    ]
    ignore_performers = [
        {"endpoint": row[0], "id": row[1], "snapshot": row[2], "created_at": row[3]}
        for row in conn.execute(
            "SELECT endpoint, performer_id, snapshot, created_at"
            " FROM ignore_performers ORDER BY created_at"
        )
    ]
    followed = [
        {"endpoint": row[0], "id": row[1], "meta": row[2], "created_at": row[3]}
        for row in conn.execute(
            "SELECT endpoint, performer_id, meta, created_at"
            " FROM followed ORDER BY created_at"
        )
    ]
    read_marks = {
        row[0]: row[1]
        for row in conn.execute("SELECT scene_key, marked_at FROM read_marks")
    }
    prefs = {
        row[0]: row[1] for row in conn.execute("SELECT key, value FROM prefs")
    }
    app_state = {
        row[0]: row[1] for row in conn.execute("SELECT key, value FROM app_state")
    }

    return {
        "version": SCHEMA_VERSION,
        "ignore_scenes": ignore_scenes,
        "ignore_performers": ignore_performers,
        "followed": followed,
        "read_marks": read_marks,
        "prefs": prefs,
        "app_state": app_state,
    }


def _apply(conn, op):
    if not isinstance(op, dict):
        raise ValueError("op must be an object")
    name = op.get("op")
    if not isinstance(name, str) or "." not in name:
        raise ValueError("op name must look like kind.action")

    kind, action = name.split(".", 1)
    stamp = _stamp(op)

    if kind == "ignore_scene":
        endpoint, scene_id = _part(op, "endpoint"), _part(op, "id")
        if action == "set":
            conn.execute(
                "INSERT INTO ignore_scenes(endpoint, scene_id, snapshot, created_at)"
                " VALUES(?, ?, ?, ?)"
                " ON CONFLICT(endpoint, scene_id) DO UPDATE SET"
                " snapshot=excluded.snapshot",
                (endpoint, scene_id, _text(op, "snapshot"), stamp),
            )
            return
        if action == "del":
            conn.execute(
                "DELETE FROM ignore_scenes WHERE endpoint=? AND scene_id=?",
                (endpoint, scene_id),
            )
            return

    if kind == "ignore_performer":
        endpoint, performer_id = _part(op, "endpoint"), _part(op, "id")
        if action == "set":
            conn.execute(
                "INSERT INTO ignore_performers"
                "(endpoint, performer_id, snapshot, created_at)"
                " VALUES(?, ?, ?, ?)"
                " ON CONFLICT(endpoint, performer_id) DO UPDATE SET"
                " snapshot=excluded.snapshot",
                (endpoint, performer_id, _text(op, "snapshot"), stamp),
            )
            return
        if action == "del":
            conn.execute(
                "DELETE FROM ignore_performers"
                " WHERE endpoint=? AND performer_id=?",
                (endpoint, performer_id),
            )
            return

    if kind == "follow":
        endpoint, performer_id = _part(op, "endpoint"), _part(op, "id")
        if action == "set":
            conn.execute(
                "INSERT INTO followed(endpoint, performer_id, meta, created_at)"
                " VALUES(?, ?, ?, ?)"
                " ON CONFLICT(endpoint, performer_id) DO UPDATE SET"
                " meta=excluded.meta",
                (endpoint, performer_id, _text(op, "meta"), stamp),
            )
            return
        if action == "del":
            conn.execute(
                "DELETE FROM followed WHERE endpoint=? AND performer_id=?",
                (endpoint, performer_id),
            )
            return

    if kind == "read":
        scene_key = _part(op, "key")
        if action == "set":
            at = op.get("at")
            if not isinstance(at, (int, float)) or at <= 0:
                at = stamp
            conn.execute(
                "INSERT INTO read_marks(scene_key, marked_at) VALUES(?, ?)"
                " ON CONFLICT(scene_key) DO UPDATE SET marked_at=excluded.marked_at",
                (scene_key, int(at)),
            )
            return
        if action == "del":
            conn.execute("DELETE FROM read_marks WHERE scene_key=?", (scene_key,))
            return

    if kind in ("pref", "state"):
        table = "prefs" if kind == "pref" else "app_state"
        key = _text(op, "key")
        if action == "set":
            conn.execute(
                "INSERT INTO {}(key, value, updated_at) VALUES(?, ?, ?)"
                " ON CONFLICT(key) DO UPDATE SET"
                " value=excluded.value, updated_at=excluded.updated_at".format(table),
                (key, _text(op, "value"), stamp),
            )
            return
        if action == "del":
            conn.execute("DELETE FROM {} WHERE key=?".format(table), (key,))
            return

    raise ValueError("unknown op: {}".format(name))


def _patch(conn, payload):
    ops = payload.get("ops") if isinstance(payload, dict) else None
    if not isinstance(ops, list):
        raise ValueError("patch payload must contain an ops list")

    applied = 0
    errors = []
    with conn:
        for index, op in enumerate(ops[:MAX_OPS]):
            try:
                _apply(conn, op)
                applied += 1
            except Exception as exc:  # one bad op must not lose the rest
                errors.append("op {}: {}".format(index, exc))
    if len(ops) > MAX_OPS:
        errors.append("patch truncated to {} ops".format(MAX_OPS))
    return {"applied": applied, "errors": errors}


def _prune_read(conn, payload):
    before = payload.get("before") if isinstance(payload, dict) else None
    if not isinstance(before, (int, float)) or before <= 0:
        before = now_ms() - READ_MARK_TTL_MS
    with conn:
        cursor = conn.execute(
            "DELETE FROM read_marks WHERE marked_at < ?", (int(before),)
        )
    return {"deleted": cursor.rowcount if cursor.rowcount and cursor.rowcount > 0 else 0}


def run(op, payload, plugin_dir):
    """Entry point used by the plugin's main dispatcher.

    Raises on an unknown op or an unreadable database; the caller turns the
    exception into the single `{"error": ...}` line on stdout.
    """
    op = (op or "load").strip().lower()
    payload = payload if isinstance(payload, dict) else {}

    conn = connect(db_path(plugin_dir))
    try:
        ensure_schema(conn)
        if op == "load":
            return _load(conn)
        if op == "patch":
            return _patch(conn, payload)
        if op == "prune_read":
            return _prune_read(conn, payload)
        raise ValueError("unknown store op: {}".format(op))
    finally:
        conn.close()
