"""The filter dialog's entity picker, answered from the catalog.

A scene row's entities are box ids; the picker offers the ids the rows carry,
grouped by the library record they resolve to.
"""

from .. import fields, search, search_windows
from ..sql import in_clause
from . import filters

ENTITY_KINDS = {
    "performers": {
        "link": "scene_performers x",
        "link_on": "x.endpoint = s.endpoint AND x.box_scene_id = s.box_scene_id",
        "endpoint": "x.endpoint",
        "profile": "box_performers",
        "join": "JOIN",
        "profile_id": "box_performer_id",
        "id": "x.box_performer_id",
        "aliases": "b.aliases_json",
    },
    "studios": {
        "link": "",
        "link_on": "",
        "endpoint": "s.endpoint",
        "profile": "box_studios",
        "join": "JOIN",
        "profile_id": "box_studio_id",
        "id": "s.studio_id",
        "aliases": None,
    },
    "tags": {
        "link": "scene_tags x",
        "link_on": "x.endpoint = s.endpoint AND x.box_scene_id = s.box_scene_id",
        "endpoint": "x.endpoint",
        "profile": "box_tags",
        "join": "LEFT JOIN",
        "profile_id": "box_tag_id",
        "id": "x.box_tag_id",
        "aliases": None,
    },
}


def _profile_join(spec, endpoint_expr, id_expr):
    return (
        f"{spec['join']} {spec['profile']} b"
        f" ON b.endpoint = {endpoint_expr}"
        f" AND b.{spec['profile_id']} = {id_expr}"
    )


def _search_clauses(payload, local_ids, id_expr, aliases):
    """The name/alias search clauses, with the local-id OR arm."""
    local_clause, local_args = (
        in_clause(id_expr, local_ids) if local_ids else ("", [])
    )
    clauses = []
    params = []
    for term in search.terms(payload.get("q")):
        like = "%" + term + "%"
        parts = ["b.name LIKE ?"]
        args = [like]
        if aliases:
            parts.append(aliases + " LIKE ?")
            args.append(like)
        if local_clause:
            parts.append(local_clause)
            args.extend(local_args)
        clauses.append("(" + " OR ".join(parts) + ")")
        params.extend(args)
    return clauses, params


def _pick_rows(rows, local_by_box=None):
    out = []
    for row in rows:
        row_id = row[0]
        if local_by_box:
            local = local_by_box.get(str(row_id))
            if local:
                row_id = "local:" + local
        out.append({"id": row_id, "name": row[1], "count": int(row[2])})
    return out


def entities(conn, payload, _plugin_dir=None, local_map=None):
    """The stored performers, studios or tags a filter picker offers.

    Stash's own picker queries its library. This one answers from the catalog,
    because a scene row's link is a box id: the ids the filter compares must
    be the ids the row carries, and a local performer id would match nothing.

    Ordered by how many stored scenes carry the entity, which is what makes
    the top of an unfiltered list useful; a search narrows by name and aliases
    first. `count` is the whole endpoint's stored scenes, not the filtered
    list's — the picker is a chooser, not a result count.
    """
    kind = str(payload.get("kind") or "performers").strip().lower()
    spec = ENTITY_KINDS.get(kind)
    if spec is None:
        raise ValueError("catalog.entities got an unknown kind: " + kind)
    link = spec["link"]
    link_on = spec["link_on"]
    id_column = spec["id"]
    aliases = spec["aliases"]
    profile_join = _profile_join(spec, spec["endpoint"], id_column)
    fast_profile_join = _profile_join(spec, "?", "t.box_id")

    # An absent endpoint is "every source", not an error: the films views hold
    # no source until the reader picks one.
    endpoint = fields.text(payload, "endpoint", required=False).strip().lower()
    limit = payload.get("limit", 200)
    if not isinstance(limit, int) or limit <= 0:
        limit = 200
    limit = min(limit, 1000)
    # The box ids whose *library* name matches the search term, resolved by
    # the caller's library read. The picker shows the local name, so the
    # search has to find it too; the ids join the source-name test below.
    local_ids = [
        str(item).strip().lower()
        for item in (payload.get("local_ids") or [])
        if str(item).strip()
    ]
    # A merged local record (one library tag linked to two box tags, say) is
    # one row of the picker, not one per link: `local_map` says which box ids
    # belong together, the group's id becomes `local:<id>`, and the caller
    # turns that back into the box ids the criterion has to match.
    local_pairs = [
        (str(box).strip().lower(), str(local).strip())
        for box, local in (local_map or {}).items()
        if str(box).strip() and str(local).strip()
    ]
    local_by_box = dict(local_pairs)
    grouped = bool(local_pairs)
    merged = len(set(local_by_box.values())) < len(local_by_box)
    fast_grouped = grouped and bool(endpoint) and not merged
    if grouped and not fast_grouped:
        conn.execute(
            """
            CREATE TEMP TABLE IF NOT EXISTS picker_local (
                box_id TEXT PRIMARY KEY,
                local_id TEXT NOT NULL
            ) WITHOUT ROWID
            """
        )
        conn.execute("DELETE FROM temp.picker_local")
        conn.executemany(
            "INSERT OR REPLACE INTO temp.picker_local (box_id, local_id)"
            " VALUES (?, ?)",
            local_pairs,
        )

    # The scene filters the list is showing, so the picker offers the
    # entities of *these* rows — Stash's own picker queries the filtered list
    # the same way. Without this the section lists the whole catalog.
    scene_clauses, scene_params = filters._where(payload)

    # The list's own window. A feed is not the whole catalog: "latest" lists
    # the stored pages of the newest window and "trend" the ranking's rows, so
    # a picker over a feed offers the entities of those rows — a performer
    # cached by some filmography elsewhere is not on this page.
    stream = str(payload.get("stream") or "").strip().lower()
    if stream == "trend":
        scene_clauses.append(
            """
            EXISTS (
                SELECT 1
                FROM trend t
                WHERE t.endpoint = s.endpoint
                  AND t.scene_id = s.box_scene_id
            )
            """
        )
    elif stream in ("latest", "newest"):
        row = conn.execute(
            "SELECT pages FROM stream_state WHERE endpoint = ? AND stream = ?",
            (endpoint, "latest"),
        ).fetchone()
        pages = int(row[0]) if row and row[0] else 0
        if pages:
            scene_clauses.append(
                """
                s.box_scene_id IN (
                    SELECT x.box_scene_id
                    FROM scenes x
                    WHERE x.endpoint = s.endpoint
                    ORDER BY x.release_date DESC, x.box_scene_id
                    LIMIT ?
                )
                """
            )
            scene_params.append(pages * 100)

    # A search's window is the list a picker belongs to. The term matched a
    # window of at most 100 rows through the code or title criterion; the
    # sections offer the entities of *those* rows, not the whole catalog —
    # the same rule a feed's window follows above.
    search_term = search_windows.normalize_term(payload.get("search_term"))
    if search_term:
        scene_clauses.append(
            """
            s.box_scene_id IN (
                SELECT r.box_scene_id
                FROM search_window_rows r
                WHERE r.endpoint = s.endpoint
                  AND r.term = ?
            )
            """
        )
        scene_params.append(
            search_windows.window_key(payload.get("search_by"), search_term)
        )

    scene_where = " WHERE " + " AND ".join(scene_clauses)
    filtered_cte = f"""
        WITH filtered AS MATERIALIZED (
            SELECT s.endpoint,
                   s.box_scene_id,
                   s.studio_id
            FROM scenes s
            {scene_where}
        )
    """

    link_filters = ([link_on] if link_on else []) + [
        f"{id_column} IS NOT NULL AND {id_column} <> ''"
    ]
    if fast_grouped:
        # No merged local record: aggregate per box id first, then join the
        # profile once per row. The local id is a one-to-one rename after the
        # window, so it needs neither the temp table nor a second grouping.
        link_from = f" CROSS JOIN {link}" if link else ""
        base_where = " WHERE " + " AND ".join(link_filters)
        search_sql, search_params = _search_clauses(
            payload, local_ids, "t.box_id", aliases
        )
        where = (
            (" WHERE " + " AND ".join(search_sql)) if search_sql else ""
        )
        sql = f"""
            {filtered_cte},
            per_id AS (
                SELECT {id_column} AS box_id,
                       COUNT(*) AS scene_count
                FROM filtered s{link_from}
                {base_where}
                GROUP BY {id_column}
            )
            SELECT t.box_id,
                   COALESCE(b.name, '') AS name,
                   t.scene_count
            FROM per_id t
            {fast_profile_join}
            {where}
            ORDER BY t.scene_count DESC,
                     name COLLATE NOCASE ASC
            LIMIT ?
        """
        rows = conn.execute(
            sql, [*scene_params, endpoint, *search_params, limit]
        ).fetchall()
        return _pick_rows(rows, local_by_box)

    clauses = list(link_filters)
    search_sql, search_params = _search_clauses(
        payload, local_ids, id_column, aliases
    )
    clauses.extend(search_sql)
    where = " WHERE " + " AND ".join(clauses)
    from_sql = (
        f"filtered s CROSS JOIN {link} {profile_join}"
        if link
        else f"filtered s {profile_join}"
    )
    if grouped:
        from_sql += " LEFT JOIN temp.picker_local lm ON lm.box_id = " + id_column
        group_key = (
            "CASE WHEN lm.local_id IS NULL THEN " + id_column
            + " ELSE 'local:' || lm.local_id END"
        )
        sql = f"""
            {filtered_cte}
            SELECT {group_key} AS id,
                   MIN(COALESCE(b.name, '')) AS name,
                   COUNT(DISTINCT s.box_scene_id) AS scene_count
            FROM {from_sql}
            {where}
            GROUP BY {group_key}
            ORDER BY scene_count DESC,
                     name COLLATE NOCASE ASC
            LIMIT ?
        """
    else:
        sql = f"""
            {filtered_cte}
            SELECT {id_column},
                   COALESCE(b.name, ''),
                   COUNT(*) AS scene_count
            FROM {from_sql}
            {where}
            GROUP BY {id_column}, b.name
            ORDER BY scene_count DESC,
                     b.name COLLATE NOCASE ASC
            LIMIT ?
        """
    rows = conn.execute(
        sql, [*scene_params, *search_params, limit]
    ).fetchall()
    return _pick_rows(rows)
