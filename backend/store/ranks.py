"""Ranking snapshots: what a source said was hot, and when.

A ranking is an observation, not a fact. The same film moves, entries appear
and vanish, and a stored list without its capture time is a claim about
forever. So a capture is a snapshot with a timestamp, and a list that has not
changed is not stored again — a source's ordering often holds for hours, and
storing it every pass would grow the table for no information.

`rank_rows` keeps the source's scene ids, not catalog keys: a trending list can
name a film the catalog has never crawled, and the join with the catalog
happens when a view asks for it.
"""

import hashlib

from . import db, fields

# The lists a source can report. `trending` is the only one today.
LISTS = ("trending",)
MAX_ROWS = 5000


def _rows(payload):
    scenes = payload.get("scenes")
    if not isinstance(scenes, list):
        raise ValueError("ranks.capture needs a scenes list")
    rows = []
    for index, scene in enumerate(scenes[:MAX_ROWS]):
        if isinstance(scene, dict):
            scene_id = scene.get("id")
            rank = scene.get("rank", index + 1)
        else:
            scene_id = scene
            rank = index + 1
        try:
            scene_id = fields.id_text(scene_id, "scene id").strip()
        except ValueError:
            continue
        if not isinstance(rank, int) or rank < 1:
            rank = index + 1
        rows.append((scene_id, rank))
    return rows


def capture(conn, payload, _plugin_dir=None):
    """Record one observation of a list, unless it repeats the last one."""
    endpoint = fields.part(payload, "endpoint")
    list_name = fields.optional_text(payload.get("list"), 40).strip().lower()
    list_name = list_name or "trending"
    if list_name not in LISTS:
        raise ValueError("unknown list: {}".format(list_name))
    rows = _rows(payload)
    digest = hashlib.sha1(
        "|".join("{}:{}".format(scene_id, rank) for scene_id, rank in rows).encode(
            "utf-8"
        )
    ).hexdigest()
    latest = conn.execute(
        "SELECT id, content_hash FROM rank_snapshots"
        " WHERE endpoint = ? AND list = ?"
        " ORDER BY captured_at DESC, id DESC LIMIT 1",
        (endpoint, list_name),
    ).fetchone()
    if latest and latest[1] == digest:
        return {
            "captured": False,
            "snapshot_id": latest[0],
            "list": list_name,
            "count": len(rows),
        }
    now = db.now_ms()
    with conn:
        cursor = conn.execute(
            "INSERT OR IGNORE INTO rank_snapshots"
            "(endpoint, list, captured_at, content_hash) VALUES(?, ?, ?, ?)",
            (endpoint, list_name, now, digest),
        )
        if cursor.rowcount:
            snapshot_id = cursor.lastrowid
            conn.executemany(
                "INSERT OR IGNORE INTO rank_rows"
                "(snapshot_id, box_scene_id, rank) VALUES(?, ?, ?)",
                [(snapshot_id, scene_id, rank) for scene_id, rank in rows],
            )
        else:
            snapshot_id = conn.execute(
                "SELECT id FROM rank_snapshots"
                " WHERE endpoint = ? AND list = ? AND content_hash = ?",
                (endpoint, list_name, digest),
            ).fetchone()[0]
    return {
        "captured": True,
        "snapshot_id": snapshot_id,
        "list": list_name,
        "count": len(rows),
    }


def latest(conn, payload, _plugin_dir=None):
    """The newest snapshot of a list, with its rows in rank order."""
    endpoint = fields.part(payload, "endpoint")
    list_name = fields.optional_text(payload.get("list"), 40).strip().lower()
    list_name = list_name or "trending"
    snapshot = conn.execute(
        "SELECT id, captured_at FROM rank_snapshots"
        " WHERE endpoint = ? AND list = ?"
        " ORDER BY captured_at DESC, id DESC LIMIT 1",
        (endpoint, list_name),
    ).fetchone()
    if not snapshot:
        return {"snapshot": None, "rows": []}
    rows = [
        {"id": row[0], "rank": row[1]}
        for row in conn.execute(
            "SELECT box_scene_id, rank FROM rank_rows"
            " WHERE snapshot_id = ? ORDER BY rank",
            (snapshot[0],),
        )
    ]
    return {
        "snapshot": {
            "id": snapshot[0],
            "endpoint": endpoint,
            "list": list_name,
            "captured_at": snapshot[1],
        },
        "rows": rows,
    }
