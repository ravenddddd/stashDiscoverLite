"""The browser's decisions, moved off localStorage: ignore, follow, prefs.

Writes arrive as a list of small per-record operations, so one ignore click is
one row write rather than a rewrite of a megabyte-sized JSON blob.
"""

from . import db, fields, schema

def load(conn, _payload=None, _plugin_dir=None):
    ignore_scenes = [
        {"endpoint": row[0], "id": row[1], "snapshot": row[2],
         "created_at": row[3]}
        for row in conn.execute(
            "SELECT endpoint, scene_id, snapshot, created_at"
            " FROM ignore_scenes ORDER BY created_at"
        )
    ]
    ignore_performers = [
        {"endpoint": row[0], "id": row[1], "snapshot": row[2],
         "created_at": row[3]}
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
    prefs = {
        row[0]: row[1] for row in conn.execute("SELECT key, value FROM prefs")
    }
    app_state = {
        row[0]: row[1]
        for row in conn.execute("SELECT key, value FROM app_state")
    }

    return {
        "version": schema.SCHEMA_VERSION,
        "ignore_scenes": ignore_scenes,
        "ignore_performers": ignore_performers,
        "followed": followed,
        "prefs": prefs,
        "app_state": app_state,
    }


def apply_op(conn, op):
    if not isinstance(op, dict):
        raise ValueError("op must be an object")
    name = op.get("op")
    if not isinstance(name, str) or "." not in name:
        raise ValueError("op name must look like kind.action")

    kind, action = name.split(".", 1)
    stamp = fields.stamp(op)

    if kind == "ignore_scene":
        endpoint, scene_id = fields.part(op, "endpoint"), fields.part(op, "id")
        if action == "set":
            conn.execute(
                "INSERT INTO ignore_scenes(endpoint, scene_id, snapshot, created_at)"
                " VALUES(?, ?, ?, ?)"
                " ON CONFLICT(endpoint, scene_id) DO UPDATE SET"
                " snapshot=excluded.snapshot",
                (endpoint, scene_id, fields.text(op, "snapshot"), stamp),
            )
            return
        if action == "del":
            conn.execute(
                "DELETE FROM ignore_scenes WHERE endpoint=? AND scene_id=?",
                (endpoint, scene_id),
            )
            return

    if kind == "ignore_performer":
        endpoint, performer_id = fields.part(op, "endpoint"), fields.part(
            op, "id"
        )
        if action == "set":
            conn.execute(
                "INSERT INTO ignore_performers"
                "(endpoint, performer_id, snapshot, created_at)"
                " VALUES(?, ?, ?, ?)"
                " ON CONFLICT(endpoint, performer_id) DO UPDATE SET"
                " snapshot=excluded.snapshot",
                (endpoint, performer_id, fields.text(op, "snapshot"), stamp),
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
        endpoint, performer_id = fields.part(op, "endpoint"), fields.part(
            op, "id"
        )
        if action == "set":
            conn.execute(
                "INSERT INTO followed(endpoint, performer_id, meta, created_at)"
                " VALUES(?, ?, ?, ?)"
                " ON CONFLICT(endpoint, performer_id) DO UPDATE SET"
                " meta=excluded.meta",
                (endpoint, performer_id, fields.text(op, "meta"), stamp),
            )
            return
        if action == "del":
            conn.execute(
                "DELETE FROM followed WHERE endpoint=? AND performer_id=?",
                (endpoint, performer_id),
            )
            return

    if kind in ("pref", "state"):
        table = "prefs" if kind == "pref" else "app_state"
        key = fields.text(op, "key")
        if action == "set":
            conn.execute(
                "INSERT INTO {}(key, value, updated_at) VALUES(?, ?, ?)"
                " ON CONFLICT(key) DO UPDATE SET"
                " value=excluded.value, updated_at=excluded.updated_at".format(table),
                (key, fields.text(op, "value"), stamp),
            )
            return
        if action == "del":
            conn.execute("DELETE FROM {} WHERE key=?".format(table), (key,))
            return

    raise ValueError("unknown op: {}".format(name))


def patch(conn, payload, _plugin_dir=None):
    ops = payload.get("ops") if isinstance(payload, dict) else None
    if not isinstance(ops, list):
        raise ValueError("patch payload must contain an ops list")

    applied = 0
    errors = []
    with conn:
        for index, op in enumerate(ops[: fields.MAX_OPS]):
            try:
                apply_op(conn, op)
                applied += 1
            except Exception as exc:  # one bad op must not lose the rest
                errors.append("op {}: {}".format(index, exc))
    if len(ops) > fields.MAX_OPS:
        errors.append("patch truncated to {} ops".format(fields.MAX_OPS))
    return {"applied": applied, "errors": errors}
