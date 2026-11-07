"""The parts of URL identity that read the database.

`services/films.py` groups keys that are already in memory. This module is the
other half: hub keys (a page shared by too many rows to be an identity), the
closure of keys a film spans, and the decision kinds that land on those keys.

Everything here is read-mostly, except the hub cache, which lives in
`app_state` and is refreshed at most every ten minutes: recomputing it per
query would scan the whole URL index each time.
"""

import json

from . import db

# A URL carried by more rows than this is a landing page, not an identity: a
# series or studio page linked from hundreds of releases.
HUB_MIN_ROWS = 5
HUB_CACHE_MS = 10 * 60 * 1000
# The closure is bounded: a wrong bridge must not pull half the catalog into
# one film's decisions.
CLOSURE_LIMIT = 200
_BATCH = 400


def hub_keys(conn, now=None):
    """Keys shared by more rows than `HUB_MIN_ROWS`, cached in `app_state`."""
    # The cache lives in `owned_meta`, not `app_state`: `load` hands `app_state`
    # back to the client, and an internal index has no business there.
    cached = conn.execute(
        "SELECT value FROM owned_meta WHERE key = 'hubs'"
    ).fetchone()
    now = db.now_ms() if now is None else now
    if cached:
        try:
            entry = json.loads(cached[0] or "{}")
        except ValueError:
            entry = {}
        if now - int(entry.get("at") or 0) < HUB_CACHE_MS:
            return set(entry.get("keys") or [])
    keys = [
        row[0]
        for row in conn.execute(
            "SELECT url_key FROM scene_urls GROUP BY url_key"
            " HAVING COUNT(*) > ?",
            (HUB_MIN_ROWS,),
        )
    ]
    conn.execute(
        "INSERT INTO owned_meta(key, value) VALUES('hubs', ?)"
        " ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (json.dumps({"at": now, "keys": keys}),),
    )
    conn.commit()
    return set(keys)


def invalidate_hubs(conn):
    """Forget the hub list.

    It is cached for ten minutes because recomputing it scans the URL index,
    and that cache is what let a page become a hub mid-crawl: the rows arrived,
    but the answer to "which keys are landing pages" was computed before they
    did, so the new key grouped every row quoting it into one film. Writes
    call this; the next read recomputes.
    """
    conn.execute("DELETE FROM owned_meta WHERE key = 'hubs'")


def resolve_row_id(conn, endpoint, scene_id):
    """The row's id as stored, which may differ in case from the caller's.

    Decisions arrive keyed the way the client keys its own store (lower-cased),
    while `scenes` keeps the box's spelling. One lookup settles it, and the
    primary key does the rest.
    """
    row = conn.execute(
        "SELECT box_scene_id FROM scenes"
        " WHERE endpoint = ? AND box_scene_id = ?",
        (endpoint, scene_id),
    ).fetchone()
    if row:
        return row[0]
    row = conn.execute(
        "SELECT box_scene_id FROM scenes"
        " WHERE endpoint = ? AND lower(box_scene_id) = lower(?) LIMIT 1",
        (endpoint, scene_id),
    ).fetchone()
    return row[0] if row else scene_id


def row_keys(conn, endpoint, scene_id):
    """One row's own URL keys."""
    return [
        row[0]
        for row in conn.execute(
            "SELECT url_key FROM scene_urls"
            " WHERE endpoint = ? AND box_scene_id = ?",
            (endpoint, scene_id),
        )
    ]


def film_keys(conn, endpoint, scene_id, limit=CLOSURE_LIMIT, hubs=None, now=None):
    """Every key the film around one row carries.

    Breadth-first over the URL graph: the row's keys, the rows those keys
    appear on, their keys, and so on. A decision written on this set applies
    to the film from whichever source it is opened on. Hub keys are skipped,
    or one series page would decide for every release on it.
    """
    hubs = hub_keys(conn, now) if hubs is None else hubs
    scene_id = resolve_row_id(conn, endpoint, scene_id)
    start = [key for key in row_keys(conn, endpoint, scene_id) if key not in hubs]
    seen = set(start)
    frontier = list(start)
    while frontier and len(seen) < limit:
        batch = frontier[:_BATCH]
        frontier = []
        marks = ",".join("?" for _ in batch)
        members = conn.execute(
            "SELECT DISTINCT endpoint, box_scene_id FROM scene_urls"
            " WHERE url_key IN ({})".format(marks),
            batch,
        ).fetchall()
        for member_endpoint, member_id in members:
            for key in row_keys(conn, member_endpoint, member_id):
                if key in seen or key in hubs:
                    continue
                if len(seen) >= limit:
                    break
                seen.add(key)
                frontier.append(key)
    return sorted(seen)


def decision_kinds(conn, rows, hubs=None):
    """`(endpoint, id)` -> the decision kinds that land on its pages."""
    hubs = hub_keys(conn) if hubs is None else hubs
    out = {}
    for start in range(0, len(rows), _BATCH):
        chunk = rows[start:start + _BATCH]
        conditions = " OR ".join(
            "(su.endpoint = ? AND su.box_scene_id = ?)" for _ in chunk
        )
        params = [value for row in chunk for value in row]
        for endpoint, scene_id, url_key, kind in conn.execute(
            "SELECT su.endpoint, su.box_scene_id, su.url_key, d.kind"
            " FROM scene_urls su"
            " JOIN decisions d ON d.key_kind = 'url' AND d.key = su.url_key"
            " WHERE " + conditions,
            params,
        ):
            if url_key in hubs:
                continue
            out.setdefault((endpoint, scene_id), set()).add(kind)
        # A decision made before the row was synced is remembered by row key
        # until the next upsert expands it.
        row_conditions = " OR ".join(
            "(s.endpoint = ? AND s.box_scene_id = ?)" for _ in chunk
        )
        for endpoint, scene_id, kind in conn.execute(
            "SELECT s.endpoint, s.box_scene_id, d.kind FROM scenes s"
            " JOIN decisions d ON d.key_kind = 'row' AND d.key = s.stash_key"
            " WHERE " + row_conditions,
            params,
        ):
            out.setdefault((endpoint, scene_id), set()).add(kind)
    return out
