"""The ranking: what a source says is hot, and in what order.

One row per (endpoint, scene id) with its absolute rank. The card fields live
in `scenes`; this table only carries the order, so a view joins the two. A
refresh of page one replaces the previous ordering, because a rank is an
observation of one moment, not a property of the row.
"""

from . import db

MAX_ROWS = 5000


def replace(conn, endpoint, rows, now=None):
    """Store one page of a ranking; `rows` are `(scene_id, rank)` pairs."""
    now = db.now_ms() if now is None else now
    if not rows:
        return 0
    conn.executemany(
        "INSERT INTO trend(endpoint, scene_id, rank, fetched_at)"
        " VALUES(?, ?, ?, ?)"
        " ON CONFLICT(endpoint, scene_id) DO UPDATE SET"
        " rank=excluded.rank, fetched_at=excluded.fetched_at",
        [(endpoint, scene_id, rank, now) for scene_id, rank in rows],
    )
    conn.commit()
    return len(rows)


def clear(conn, endpoint):
    conn.execute("DELETE FROM trend WHERE endpoint=?", (endpoint,))
    conn.commit()


def _filter_clause(missing_only=False, decision=None, released_before=None):
    """The WHERE continuation `page` and `filtered_count` share.

    `missing_only` leaves out the rows the library owns, by the same
    ownership key the catalog read uses (`owned_keys.key`, the lowercased
    `<endpoint>:<scene id>`). `decision` is the tri-state scene filter: the
    same keys, from the `decisions` table — `wanted` keeps only wanted rows,
    `ignored` only ignored ones, and `normal` drops both, which is the plain
    unfiltered ranking. `released_before` drops the rows dated after that day
    (a ranking can carry a pre-order), by the same rule the catalog read
    applies; a row with no date is not a release.

    Returns `(sql, params)` — the params are the clause's own, in order.
    """
    clause = ""
    if missing_only:
        clause += (
            " AND NOT EXISTS (SELECT 1 FROM owned_keys o"
            " WHERE o.key = lower(t.endpoint || ':' || t.scene_id))"
        )
    if decision == "wanted":
        clause += (
            " AND EXISTS (SELECT 1 FROM decisions d"
            " WHERE d.kind='wanted'"
            " AND d.key = lower(t.endpoint || ':' || t.scene_id))"
        )
    elif decision == "ignored":
        clause += (
            " AND EXISTS (SELECT 1 FROM decisions d"
            " WHERE d.kind='ignored'"
            " AND d.key = lower(t.endpoint || ':' || t.scene_id))"
        )
    elif decision == "normal":
        clause += (
            " AND NOT EXISTS (SELECT 1 FROM decisions d"
            " WHERE d.key = lower(t.endpoint || ':' || t.scene_id))"
        )
    # The reader's ignores, before LIMIT/OFFSET like the decision filter: a
    # ranking is a slice of what is left, and its order does not move.
    clause += (
        " AND NOT EXISTS (SELECT 1 FROM scene_performers sp"
        " JOIN entity_states i ON i.endpoint = sp.endpoint"
        "  AND i.kind = 'performer' AND i.box_id = sp.box_performer_id"
        " WHERE sp.endpoint = t.endpoint AND sp.box_scene_id = t.scene_id"
        "  AND i.state = 'ignored')"
        " AND NOT EXISTS (SELECT 1 FROM scenes s"
        " JOIN entity_states i ON i.endpoint = s.endpoint"
        "  AND i.kind = 'studio' AND i.box_id = s.studio_id"
        " WHERE s.endpoint = t.endpoint AND s.box_scene_id = t.scene_id"
        "  AND i.state = 'ignored')"
        " AND NOT EXISTS (SELECT 1 FROM scene_tags st"
        " JOIN entity_states i ON i.endpoint = st.endpoint"
        "  AND i.kind = 'tag' AND i.box_id = st.box_tag_id"
        " WHERE st.endpoint = t.endpoint AND st.box_scene_id = t.scene_id"
        "  AND i.state = 'ignored')"
    )
    params = []
    if released_before:
        clause += (
            " AND EXISTS (SELECT 1 FROM scenes s"
            " WHERE s.endpoint = t.endpoint AND s.box_scene_id = t.scene_id"
            " AND s.release_date IS NOT NULL AND s.release_date <> ''"
            " AND s.release_date <= ?)"
        )
        params.append(released_before)
    return clause, params


def page(conn, endpoint, limit, offset, missing_only=False, decision=None,
         released_before=None):
    """`(scene_id, rank)` in rank order, under the shared filters.

    Both clauses run before LIMIT/OFFSET, so the page is a slice of the
    filtered ranking and its order is unchanged.
    """
    clause, params = _filter_clause(missing_only, decision, released_before)
    return [
        (row[0], int(row[1]))
        for row in conn.execute(
            "SELECT t.scene_id, t.rank FROM trend t WHERE t.endpoint=?"
            + clause
            + " ORDER BY t.rank LIMIT ? OFFSET ?",
            [endpoint, *params, limit, offset],
        )
    ]


def filtered_count(conn, endpoint, missing_only=False, decision=None,
                   released_before=None):
    """How many stored ranking rows the same filters leave.

    The page's `count` is its own length; this is the list's size, which the
    pager needs — "wanted" on a 200-row ranking may hold four rows, and the
    index must say four, not two hundred.
    """
    clause, params = _filter_clause(missing_only, decision, released_before)
    return int(
        conn.execute(
            "SELECT COUNT(*) FROM trend t WHERE t.endpoint=?" + clause,
            [endpoint, *params],
        ).fetchone()[0]
    )


def count(conn, endpoint):
    return int(
        conn.execute(
            "SELECT COUNT(*) FROM trend WHERE endpoint=?", (endpoint,)
        ).fetchone()[0]
    )


def fetched_at(conn, endpoint):
    row = conn.execute(
        "SELECT MAX(fetched_at) FROM trend WHERE endpoint=?", (endpoint,)
    ).fetchone()
    return int((row[0] if row else 0) or 0)


def performers(conn, endpoint, limit, genders=()):
    """The performers in the ranking, in first-seen rank order."""
    allowed = None
    if genders:
        allowed = {str(gender).strip().upper() for gender in genders if gender}
    rows = conn.execute(
        "SELECT sp.box_performer_id, COALESCE(bp.name, ''),"
        " COALESCE(bp.image, ''), COALESCE(bp.gender, ''),"
        " COALESCE(bp.birth_date, ''), COALESCE(bp.country, ''),"
        " COALESCE(f.rel_path, '')"
        " FROM trend t"
        " JOIN scene_performers sp"
        "   ON sp.box_scene_id = t.scene_id AND sp.endpoint = t.endpoint"
        " LEFT JOIN box_performers bp"
        "   ON bp.endpoint = sp.endpoint"
        "  AND bp.box_performer_id = sp.box_performer_id"
        " LEFT JOIN image_files f ON f.source_url = bp.image"
        " WHERE t.endpoint = ?"
        " AND NOT EXISTS (SELECT 1 FROM entity_states i"
        "  WHERE i.endpoint = sp.endpoint AND i.kind = 'performer'"
        "  AND i.box_id = sp.box_performer_id AND i.state = 'ignored')"
        " ORDER BY t.rank, sp.box_performer_id",
        (endpoint,),
    ).fetchall()

    order = []
    found = {}
    for performer_id, name, image, gender, birth_date, country, image_local in rows:
        if allowed is not None and (gender or "").upper() not in allowed:
            continue
        entry = found.get(performer_id)
        if entry is None:
            entry = {
                "id": performer_id,
                "name": name,
                "image": image,
                "image_local": image_local,
                "gender": gender,
                "birth_date": birth_date,
                "country": country,
                "scene_count": 0,
            }
            found[performer_id] = entry
            order.append(performer_id)
        entry["scene_count"] += 1

    return [found[performer_id] for performer_id in order][:limit]
