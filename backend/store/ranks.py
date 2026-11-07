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

from . import catalog, db, fields

# The lists a source can report. `trending` is the only one today.
LISTS = ("trending",)
MAX_ROWS = 5000


def _snapshot(conn, endpoint, list_name):
    """The newest capture of one list, or None."""
    return conn.execute(
        "SELECT id, captured_at FROM rank_snapshots"
        " WHERE endpoint = ? AND list = ?"
        " ORDER BY captured_at DESC, id DESC LIMIT 1",
        (endpoint, list_name),
    ).fetchone()


def _list_name(payload):
    list_name = fields.optional_text(payload.get("list"), 40).strip().lower()
    return list_name or "trending"


def _payload_key(payload):
    endpoint = fields.part(payload, "endpoint")
    list_name = _list_name(payload)
    if list_name not in LISTS:
        raise ValueError("unknown list: {}".format(list_name))
    return endpoint, list_name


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
    list_name = _list_name(payload)
    snapshot = _snapshot(conn, endpoint, list_name)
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


def _limit(payload, default, maximum):
    value = payload.get("limit", default)
    if not isinstance(value, int) or value <= 0:
        value = default
    return min(value, maximum)


def _snapshot_payload(endpoint, list_name, snapshot):
    return {
        "id": snapshot[0],
        "endpoint": endpoint,
        "list": list_name,
        "captured_at": snapshot[1],
    }


def films(conn, payload, _plugin_dir=None):
    """The newest ranked list as card rows, in the source's rank order.

    `rank_rows` keeps the source's scene ids; the join with the catalog happens
    here, so a row the catalog has not crawled is simply skipped.
    """
    endpoint, list_name = _payload_key(payload)
    snapshot = _snapshot(conn, endpoint, list_name)
    if not snapshot:
        return {"snapshot": None, "count": 0, "films": []}

    limit = _limit(payload, 100, MAX_ROWS)
    rank_rows = conn.execute(
        "SELECT box_scene_id, rank FROM rank_rows"
        " WHERE snapshot_id = ? ORDER BY rank LIMIT ?",
        (snapshot[0], limit),
    ).fetchall()
    pairs = [(endpoint, scene_id) for scene_id, _rank in rank_rows]
    cards = catalog.cards_for(conn, pairs) if pairs else {}

    out = []
    for scene_id, rank in rank_rows:
        card = cards.get((endpoint, scene_id))
        if card is not None:
            out.append({"rank": rank, "scene": card})
    return {
        "snapshot": _snapshot_payload(endpoint, list_name, snapshot),
        "count": len(out),
        "films": out,
    }


def performers(conn, payload, _plugin_dir=None):
    """The performers in the newest ranked list, in first-seen rank order.

    The gender filter is the page's preference; an empty list keeps everyone.
    `scene_count` is how many of the snapshot's scenes the performer appears in,
    because that is what the snapshot can answer.
    """
    endpoint, list_name = _payload_key(payload)
    snapshot = _snapshot(conn, endpoint, list_name)
    if not snapshot:
        return {"snapshot": None, "count": 0, "performers": []}

    genders = payload.get("genders")
    allowed = None
    if isinstance(genders, list) and genders:
        allowed = {str(gender).strip().upper() for gender in genders if gender}

    rows = conn.execute(
        "SELECT sp.box_performer_id, COALESCE(bp.name, ''),"
        " COALESCE(bp.image, ''), COALESCE(bp.gender, ''),"
        " COALESCE(bp.birth_date, ''), COALESCE(bp.country, '')"
        " FROM rank_rows r"
        " JOIN scene_performers sp"
        "   ON sp.box_scene_id = r.box_scene_id AND sp.endpoint = ?"
        " LEFT JOIN box_performers bp"
        "   ON bp.endpoint = sp.endpoint"
        "  AND bp.box_performer_id = sp.box_performer_id"
        " WHERE r.snapshot_id = ?"
        " ORDER BY r.rank, sp.box_performer_id",
        (endpoint, snapshot[0]),
    ).fetchall()

    order = []
    found = {}
    for performer_id, name, image, gender, birth_date, country in rows:
        if allowed is not None and (gender or "").upper() not in allowed:
            continue
        entry = found.get(performer_id)
        if entry is None:
            entry = {
                "id": performer_id,
                "name": name,
                "image": image,
                "gender": gender,
                "birth_date": birth_date,
                "country": country,
                "scene_count": 0,
            }
            found[performer_id] = entry
            order.append(performer_id)
        entry["scene_count"] += 1

    limit = _limit(payload, 24, 200)
    out = [found[performer_id] for performer_id in order][:limit]
    return {
        "snapshot": _snapshot_payload(endpoint, list_name, snapshot),
        "count": len(out),
        "performers": out,
    }
