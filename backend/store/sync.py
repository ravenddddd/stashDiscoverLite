"""The sync queue: which performer/studio to fetch next, and what happened.

The sync loop lives in the browser; this table is its cursor so a reload
resumes instead of starting over.
"""

from . import db, fields

MAX_TARGETS = fields.MAX_OPS
# Kinds keyed by their source alone: `trending` has no entity. `recent` does
# carry a group name ("performer"/"studio"), so it must keep its id.
IDLESS_KINDS = ("trending",)


def targets(conn, payload, _plugin_dir=None):
    targets_in = payload.get("targets")
    if not isinstance(targets_in, list):
        raise ValueError("sync.targets needs a targets list")
    now = db.now_ms()
    added = 0
    keep = {}
    with conn:
        for target in targets_in[:MAX_TARGETS]:
            if not isinstance(target, dict):
                continue
            try:
                endpoint = fields.part(target, "endpoint")
                kind = fields.text(target, "kind").strip().lower()
                # `recent` and `trending` have no entity id; their key is the
                # endpoint alone, so an empty id is the correct value rather
                # than a bad payload.
                if kind in IDLESS_KINDS:
                    target_id = ""
                else:
                    target_id = fields.text(target, "target_id").strip().lower()
            except ValueError:
                continue
            keep.setdefault(endpoint, set()).add((kind, target_id))
            cursor = conn.execute(
                "INSERT OR IGNORE INTO sync_targets"
                "(endpoint, kind, target_id, cursor_page, status)"
                " VALUES(?, ?, ?, 1, 'idle')",
                (endpoint, kind, target_id),
            )
            added += cursor.rowcount if cursor.rowcount > 0 else 0
        # The list is derived, so it is also the answer to what to forget: a
        # target on a configured source that is no longer listed is a stale
        # subscription (or an entity that lost its box link), and leaving it
        # queued would crawl something nobody follows.
        for endpoint, wanted in keep.items():
            for kind, target_id in conn.execute(
                "SELECT kind, target_id FROM sync_targets WHERE endpoint = ?",
                (endpoint,),
            ).fetchall():
                if (kind, target_id) not in wanted:
                    conn.execute(
                        "DELETE FROM sync_targets"
                        " WHERE endpoint = ? AND kind = ? AND target_id = ?",
                        (endpoint, kind, target_id),
                    )
    total = conn.execute("SELECT COUNT(*) FROM sync_targets").fetchone()[0]
    return {"added": added, "total": total, "at": now}


def status(conn, payload, _plugin_dir=None):
    """The queue as it stands: what is waited on, what failed, where it is."""
    endpoint = fields.optional_text(payload.get("endpoint"), 500).strip().lower()
    sql = (
        "SELECT endpoint, kind, target_id, cursor_page, last_synced_at,"
        " last_full_at, status, error FROM sync_targets"
    )
    params = []
    if endpoint:
        sql += " WHERE endpoint = ?"
        params.append(endpoint)
    return {
        "targets": [
            {
                "endpoint": row[0],
                "kind": row[1],
                "target_id": row[2],
                "cursor_page": row[3],
                "last_synced_at": row[4],
                "last_full_at": row[5],
                "status": row[6],
                "error": row[7],
            }
            for row in conn.execute(
                sql + " ORDER BY endpoint, kind, target_id", params
            )
        ]
    }


def next_target(conn, payload, _plugin_dir=None):
    clauses = ["status != 'running'"]
    params = []
    endpoint = payload.get("endpoint")
    if isinstance(endpoint, str) and endpoint:
        clauses.append("endpoint = ?")
        params.append(endpoint.strip().lower())
    row = conn.execute(
        "SELECT endpoint, kind, target_id, cursor_page, last_synced_at,"
        " last_full_at, status, error"
        " FROM sync_targets WHERE " + " AND ".join(clauses) +
        " ORDER BY (last_synced_at IS NULL) DESC, last_synced_at ASC,"
        " endpoint, kind, target_id LIMIT 1",
        params,
    ).fetchone()
    if not row:
        return {"target": None}
    return {
        "target": {
            "endpoint": row[0],
            "kind": row[1],
            "target_id": row[2],
            "cursor_page": row[3],
            "last_synced_at": row[4],
            "last_full_at": row[5],
            "status": row[6],
            "error": row[7],
        }
    }


def report(conn, payload, _plugin_dir=None):
    endpoint = fields.part(payload, "endpoint")
    kind = fields.text(payload, "kind").strip().lower()
    # Same rule as `targets`: these kinds are keyed by their source alone.
    if kind in IDLESS_KINDS:
        target_id = ""
    else:
        target_id = fields.text(payload, "target_id").strip().lower()
    now = db.now_ms()
    cursor = payload.get("cursor_page", 1)
    if not isinstance(cursor, int) or cursor < 1:
        cursor = 1
    status = fields.optional_text(payload.get("status"), 20) or "done"
    error = fields.optional_text(payload.get("error"), 500)
    last_synced = payload.get("last_synced_at")
    if not isinstance(last_synced, (int, float)) or last_synced <= 0:
        last_synced = now
    last_full = payload.get("last_full_at")
    if not isinstance(last_full, (int, float)) or last_full <= 0:
        last_full = None
    started = payload.get("started_at")
    if not isinstance(started, (int, float)) or started <= 0:
        started = now
    pages = payload.get("pages", 0)
    upserts = payload.get("upserts", 0)

    with conn:
        conn.execute(
            "UPDATE sync_targets SET cursor_page=?, last_synced_at=?,"
            " last_full_at=COALESCE(?, last_full_at), status=?, error=?"
            " WHERE endpoint=? AND kind=? AND target_id=?",
            (
                cursor,
                int(last_synced),
                int(last_full) if last_full else None,
                status,
                error,
                endpoint,
                kind,
                target_id,
            ),
        )
        conn.execute(
            "INSERT INTO sync_runs(endpoint, kind, target_id, started_at,"
            " finished_at, pages, upserts, status, error)"
            " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                endpoint,
                kind,
                target_id,
                int(started),
                now,
                int(pages) if isinstance(pages, int) else 0,
                int(upserts) if isinstance(upserts, int) else 0,
                status,
                error,
            ),
        )
    return {"ok": True}
