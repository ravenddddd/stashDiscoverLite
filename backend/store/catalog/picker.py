"""The filter dialog's entity picker, answered from the catalog.

A scene row's entities are box ids; the picker offers the ids the rows carry,
grouped by the library record they resolve to.
"""

from .. import fields, search, search_windows
from ..sql import in_clause
from . import filters

ENTITY_KINDS = {
    "performers": (
        "scene_performers x",
        "x.endpoint = s.endpoint AND x.box_scene_id = s.box_scene_id",
        "JOIN box_performers b ON b.endpoint = x.endpoint"
        " AND b.box_performer_id = x.box_performer_id",
        "x.box_performer_id",
        "b.aliases_json",
    ),
    "studios": (
        "",
        "",
        "JOIN box_studios b ON b.endpoint = s.endpoint"
        " AND b.box_studio_id = s.studio_id",
        "s.studio_id",
        None,
    ),
    "tags": (
        "scene_tags x",
        "x.endpoint = s.endpoint AND x.box_scene_id = s.box_scene_id",
        "LEFT JOIN box_tags b ON b.endpoint = x.endpoint"
        " AND b.box_tag_id = x.box_tag_id",
        "x.box_tag_id",
        None,
    ),
}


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
    link, link_on, join, id_column, aliases = spec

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
    grouped = bool(local_map)
    if grouped:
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
            [
                (str(box).strip().lower(), str(local).strip())
                for box, local in local_map.items()
                if str(box).strip() and str(local).strip()
            ],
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
    # The scene filters run once per scene in a materialized CTE before the
    # link table is joined: the ignored-entity checks are predicates on the
    # scene, so evaluating them after the link multiply multiplies their cost.
    clauses = []
    params = []
    from_sql = (
        f"filtered s CROSS JOIN {link} {join}"
        if link
        else f"filtered s {join}"
    )
    if grouped:
        from_sql += (
            " LEFT JOIN temp.picker_local lm ON lm.box_id = " + id_column
        )
    if link_on:
        clauses.append(link_on)

    local_clause, local_args = (
        in_clause(id_column, local_ids) if local_ids else ("", [])
    )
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
        clauses.append(
            "(" + " OR ".join(parts) + ")" if len(parts) > 1 else parts[0]
        )
        params.extend(args)
    clauses.append(f"{id_column} IS NOT NULL AND {id_column} <> ''")
    where = " WHERE " + " AND ".join(clauses)

    if grouped:
        group_key = (
            "CASE WHEN lm.local_id IS NULL THEN " + id_column
            + " ELSE 'local:' || lm.local_id END"
        )
        sql = f"""
            WITH filtered AS MATERIALIZED (
                SELECT s.endpoint,
                       s.box_scene_id,
                       s.studio_id
                FROM scenes s
                {scene_where}
            )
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
            WITH filtered AS MATERIALIZED (
                SELECT s.endpoint,
                       s.box_scene_id,
                       s.studio_id
                FROM scenes s
                {scene_where}
            )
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
        sql, [*scene_params, *params, limit]
    ).fetchall()
    return [
        {"id": row[0], "name": row[1], "count": int(row[2])} for row in rows
    ]
