"""The browser's decisions, moved off localStorage: ignore, follow, prefs.

Writes arrive as a list of small per-record operations, so one ignore click is
one row write rather than a rewrite of a megabyte-sized JSON blob.
"""

from . import db, fields, schema, urls_store

# The two answers a reader can give about a missing scene.
KINDS = ("wanted", "ignored")
# The two things a reader can follow.
SUBSCRIPTS = ("performer", "studio")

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


def _kind(payload):
    kind = fields.text(payload, "kind").strip().lower()
    if kind not in KINDS:
        raise ValueError("kind must be wanted or ignored")
    return kind


def set_decision(conn, kind, endpoint, scene_id, raw_url="", now=None):
    """Write one decision onto every page the film carries.

    The film is the URL closure around the row, so the same decision answers
    from whichever source the film is opened on. A row that has never been
    synced has no pages: it is remembered by row key and expanded by the next
    upsert (`catalog._upsert_scene`).
    """
    now = db.now_ms() if now is None else now
    keys = urls_store.film_keys(conn, endpoint, scene_id, now=now)
    if not keys:
        conn.execute(
            "INSERT OR IGNORE INTO decisions"
            "(kind, key_kind, key, raw_url, created_at)"
            " VALUES(?, 'row', ?, ?, ?)",
            (kind, fields.stash_key(endpoint, scene_id), raw_url, now),
        )
        return 0
    conn.executemany(
        "INSERT OR IGNORE INTO decisions(kind, key_kind, key, raw_url, created_at)"
        " VALUES(?, 'url', ?, ?, ?)",
        [(kind, key, raw_url, now) for key in keys],
    )
    # Wanted and ignored answer the same question: the later one wins.
    other = "wanted" if kind == "ignored" else "ignored"
    for start in range(0, len(keys), 400):
        chunk = keys[start:start + 400]
        marks = ",".join("?" for _ in chunk)
        conn.execute(
            "DELETE FROM decisions WHERE kind=? AND key_kind='url'"
            " AND key IN ({})".format(marks),
            [other] + chunk,
        )
    return len(keys)


def clear_decision(conn, kind, endpoint, scene_id, now=None):
    """Remove a decision from every page the film carries."""
    keys = urls_store.film_keys(conn, endpoint, scene_id, now=now)
    for start in range(0, len(keys), 400):
        chunk = keys[start:start + 400]
        marks = ",".join("?" for _ in chunk)
        conn.execute(
            "DELETE FROM decisions WHERE kind=? AND key_kind='url'"
            " AND key IN ({})".format(marks),
            [kind] + chunk,
        )
    conn.execute(
        "DELETE FROM decisions WHERE kind=? AND key_kind='row' AND key=?",
        (kind, fields.stash_key(endpoint, scene_id)),
    )
    return len(keys)


def set_op(conn, payload, _plugin_dir=None):
    kind = _kind(payload)
    endpoint = fields.part(payload, "endpoint")
    scene_id = fields.text(payload, "scene_id").strip()
    raw_url = fields.optional_text(payload.get("raw_url"), 2000)
    with conn:
        count = set_decision(conn, kind, endpoint, scene_id, raw_url)
    return {"kind": kind, "keys": count}


def clear_op(conn, payload, _plugin_dir=None):
    kind = _kind(payload)
    endpoint = fields.part(payload, "endpoint")
    scene_id = fields.text(payload, "scene_id").strip()
    with conn:
        count = clear_decision(conn, kind, endpoint, scene_id)
    return {"kind": kind, "keys": count}


def list_op(conn, payload, _plugin_dir=None):
    kind = payload.get("kind")
    kind = kind.strip().lower() if isinstance(kind, str) else ""
    sql = (
        "SELECT kind, key_kind, key, raw_url, created_at FROM decisions"
    )
    params = []
    if kind:
        sql += " WHERE kind = ?"
        params.append(kind)
    return {
        "decisions": [
            {
                "kind": row[0],
                "key_kind": row[1],
                "key": row[2],
                "raw_url": row[3],
                "created_at": row[4],
            }
            for row in conn.execute(sql + " ORDER BY created_at, key", params)
        ]
    }


def _subscription(payload):
    entity_type = fields.text(payload, "entity_type").strip().lower()
    if entity_type not in SUBSCRIPTS:
        raise ValueError("entity_type must be performer or studio")
    local_id = fields.text(payload, "local_id").strip()
    endpoint = fields.optional_text(payload.get("endpoint"), 500).strip().lower()
    stash_id = fields.optional_text(payload.get("stash_id"), 200).strip().lower()
    return entity_type, local_id, endpoint, stash_id


def set_subscription(conn, payload, _plugin_dir=None):
    """Follow an entity, so its filmography is refreshed without being asked.

    The subscription is the plugin's own flag: Stash's favourite and the
    library entry are separate facts, and the library entry is the one that
    has to exist — the tab only lives on an entity page, and the box link that
    makes a target possible comes from that page.
    """
    entity_type, local_id, endpoint, stash_id = _subscription(payload)
    with conn:
        conn.execute(
            "INSERT INTO subscriptions"
            "(entity_type, local_id, endpoint, stash_id, created_at)"
            " VALUES(?, ?, ?, ?, ?)"
            " ON CONFLICT(entity_type, local_id) DO UPDATE SET"
            " endpoint=excluded.endpoint, stash_id=excluded.stash_id",
            (entity_type, local_id, endpoint, stash_id, fields.stamp(payload)),
        )
    return {
        "entity_type": entity_type,
        "local_id": local_id,
        "subscribed": True,
    }


def clear_subscription(conn, payload, _plugin_dir=None):
    entity_type = fields.text(payload, "entity_type").strip().lower()
    if entity_type not in SUBSCRIPTS:
        raise ValueError("entity_type must be performer or studio")
    local_id = fields.text(payload, "local_id").strip()
    with conn:
        conn.execute(
            "DELETE FROM subscriptions"
            " WHERE entity_type = ? AND local_id = ?",
            (entity_type, local_id),
        )
    return {"entity_type": entity_type, "local_id": local_id, "subscribed": False}


def list_subscriptions(conn, payload, _plugin_dir=None):
    entity_type = payload.get("entity_type")
    entity_type = entity_type.strip().lower() if isinstance(entity_type, str) else ""
    sql = (
        "SELECT entity_type, local_id, endpoint, stash_id, created_at"
        " FROM subscriptions"
    )
    params = []
    if entity_type:
        sql += " WHERE entity_type = ?"
        params.append(entity_type)
    return {
        "subscriptions": [
            {
                "entity_type": row[0],
                "local_id": row[1],
                "endpoint": row[2],
                "stash_id": row[3],
                "created_at": row[4],
            }
            for row in conn.execute(sql + " ORDER BY created_at, local_id", params)
        ]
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
            # The snapshot is the old client face of this decision; the URL
            # decisions are what a film's state reads.
            set_decision(conn, "ignored", endpoint, scene_id, now=stamp)
            return
        if action == "del":
            conn.execute(
                "DELETE FROM ignore_scenes WHERE endpoint=? AND scene_id=?",
                (endpoint, scene_id),
            )
            clear_decision(conn, "ignored", endpoint, scene_id, now=stamp)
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
