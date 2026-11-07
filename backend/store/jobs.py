"""The sync queue: one job at a time, claimed by a lease.

The crawl used to run because a page was open; it now runs because something
asked for a job. A job is a small record — what to crawl, how much, and
whether the freshness rule applies — and the queue's only invariant is that
**one job runs at a time**. The lease is what keeps a crashed process from
blocking the next one: a job whose lease went stale is failed, not honoured.

`sync_schedule` holds the timestamps that make "is today's run due?" survive a
restart; `sync_heartbeat` holds the single row that says whether the worker is
alive at all.
"""

from . import db, fields

# A running job refreshes its lease between pages. Thirty minutes is longer
# than any single page and shorter than "the user gave up waiting".
# Ten minutes, with the worker renewing the lease between pages: a job that
# dies mid-walk is noticed two ticks later instead of thirty minutes later,
# which is how long a wedged queue used to last.
LEASE_MS = 10 * 60 * 1000
KINDS = ("entities", "entity", "recent", "trending")


def _clamp_limit(value, default=0, hi=100000):
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    return max(0, min(hi, number))


def enqueue(conn, payload, _plugin_dir=None):
    """Queue one job. `manual` raises its priority above scheduled work."""
    kind = fields.text(payload, "kind").strip().lower()
    if kind not in KINDS:
        raise ValueError("kind must be one of {}".format(", ".join(KINDS)))
    scope = fields.optional_text(payload.get("scope"), 300).strip()
    if kind == "entity" and not scope:
        raise ValueError("an entity job needs a scope")
    limit = _clamp_limit(payload.get("scenes_limit"))
    ignore = 1 if payload.get("ignore_freshness") is True else 0
    priority = 1 if payload.get("manual") is True else 0
    now = db.now_ms()
    with conn:
        cursor = conn.execute(
            "INSERT INTO sync_jobs"
            "(kind, scope, scenes_limit, ignore_freshness, priority, status,"
            " created_at) VALUES(?, ?, ?, ?, ?, 'queued', ?)",
            (kind, scope, limit, ignore, priority, now),
        )
        job_id = cursor.lastrowid
    pending = conn.execute(
        "SELECT COUNT(*) FROM sync_jobs WHERE status = 'queued'"
    ).fetchone()[0]
    return {"id": job_id, "kind": kind, "queued": pending}


def _row(row):
    return {
        "id": row[0],
        "kind": row[1],
        "scope": row[2],
        "scenes_limit": row[3],
        "ignore_freshness": bool(row[4]),
        "priority": row[5],
        "status": row[6],
        "created_at": row[7],
        "started_at": row[8],
        "finished_at": row[9],
        "lease_at": row[10],
        "error": row[11],
        "result": row[12],
    }


_SELECT = (
    "SELECT id, kind, scope, scenes_limit, ignore_freshness, priority,"
    " status, created_at, started_at, finished_at, lease_at, error, result"
    " FROM sync_jobs"
)


def heartbeat(conn, source="", note=""):
    """One row that says the worker is alive; also keeps the UI honest."""
    now = db.now_ms()
    conn.execute(
        "INSERT INTO sync_heartbeat(id, at, source, note) VALUES(1, ?, ?, ?)"
        " ON CONFLICT(id) DO UPDATE SET at=excluded.at, source=excluded.source,"
        " note=excluded.note",
        (now, fields.optional_text(source, 40), fields.optional_text(note, 200)),
    )
    conn.commit()
    return now


def heartbeat_state(conn, now=None):
    now = db.now_ms() if now is None else now
    row = conn.execute(
        "SELECT at, source, note FROM sync_heartbeat WHERE id = 1"
    ).fetchone()
    if not row:
        return {"at": 0, "age_ms": None, "source": "", "note": ""}
    return {
        "at": row[0],
        "age_ms": max(0, now - row[0]),
        "source": row[1],
        "note": row[2],
    }


def expire_stale(conn, now=None):
    """Fail a running job whose lease stopped being refreshed."""
    now = db.now_ms() if now is None else now
    with conn:
        cursor = conn.execute(
            "UPDATE sync_jobs SET status='error', finished_at=?,"
            " error='lease expired (the worker stopped responding)'"
            " WHERE status='running' AND COALESCE(lease_at, started_at, 0) < ?",
            (now, now - LEASE_MS),
        )
    return cursor.rowcount


def cancel_running(conn, payload=None, _plugin_dir=None):
    """Fail whatever is running, so a stuck job cannot block the queue."""
    payload = payload if isinstance(payload, dict) else {}
    reason = fields.optional_text(payload.get("reason"), 200)
    reason = reason or "cancelled by the reader"
    now = db.now_ms()
    with conn:
        cursor = conn.execute(
            "UPDATE sync_jobs SET status='error', finished_at=?, error=?"
            " WHERE status='running'",
            (now, reason),
        )
    return {"cancelled": cursor.rowcount}


def clear_queued(conn, payload=None, _plugin_dir=None):
    """Take back the work nobody started.

    The queue is a list of requests, not history, and a request that never ran
    did not fail: the rows are deleted rather than re-marked. (They were marked
    `error` first, which made the status page report a screenful of failures
    that were really the reader's own cancelled clicks.) Finished rows stay;
    they are the record.
    """
    with conn:
        cursor = conn.execute("DELETE FROM sync_jobs WHERE status = 'queued'")
        # Reasons that are not the crawl failing: a request taken back, a
        # worker replaced mid-job, an older version marking both as `error`.
        # They are cleared with the queue, because a queue that reports six
        # failures nobody can act on teaches the reader to ignore the line.
        legacy = conn.execute(
            "DELETE FROM sync_jobs WHERE status = 'error'"
            " AND (error = 'cleared before it started'"
            "      OR error LIKE 'cancelled by the reader%'"
            "      OR error LIKE 'lease expired%')"
        )
    return {"cleared": cursor.rowcount + legacy.rowcount}


def claim_id(conn, job_id, now=None):
    """Claim one specific queued job, if it is still queued.

    What "run now" needs: `claim_next` takes the oldest job, which is somebody
    else's work whenever the queue has anything in it, and the request the
    reader just made then waits for a tick.
    """
    now = db.now_ms() if now is None else now
    with conn:
        cursor = conn.execute(
            "UPDATE sync_jobs SET status='running', started_at=?, lease_at=?"
            " WHERE id=? AND status='queued'",
            (now, now, job_id),
        )
    if not cursor.rowcount:
        return None
    return _row(conn.execute(_SELECT + " WHERE id=?", (job_id,)).fetchone())


def running_count(conn):
    return int(
        conn.execute(
            "SELECT COUNT(*) FROM sync_jobs WHERE status='running'"
        ).fetchone()[0]
    )


def claim_next(conn, now=None):
    """Take the next queued job, or report why there is none.

    Manual jobs sort first (`priority`), then oldest first. The claim is one
    statement, so two processes cannot both take it.
    """
    now = db.now_ms() if now is None else now
    expire_stale(conn, now)
    running = conn.execute(
        "SELECT COUNT(*) FROM sync_jobs WHERE status='running'"
    ).fetchone()[0]
    if running:
        return None, "busy"
    row = conn.execute(
        _SELECT + " WHERE status='queued' ORDER BY priority DESC, created_at, id"
        " LIMIT 1"
    ).fetchone()
    if not row:
        return None, "idle"
    with conn:
        conn.execute(
            "UPDATE sync_jobs SET status='running', started_at=?, lease_at=?"
            " WHERE id=? AND status='queued'",
            (now, now, row[0]),
        )
    claimed = conn.execute(_SELECT + " WHERE id=?", (row[0],)).fetchone()
    return _row(claimed), "claimed"


def renew(conn, job_id, now=None):
    now = db.now_ms() if now is None else now
    conn.execute(
        "UPDATE sync_jobs SET lease_at=? WHERE id=? AND status='running'",
        (now, job_id),
    )
    conn.commit()


def finish(conn, job_id, status, result=None, error=None):
    now = db.now_ms()
    with conn:
        conn.execute(
            "UPDATE sync_jobs SET status=?, finished_at=?, error=?, result=?"
            " WHERE id=?",
            (status, now, fields.optional_text(error, 500),
             fields.optional_text(result, 4000), job_id),
        )


def list_jobs(conn, payload=None, _plugin_dir=None):
    payload = payload if isinstance(payload, dict) else {}
    limit = payload.get("limit", 20)
    if not isinstance(limit, int) or limit <= 0:
        limit = 20
    limit = min(limit, 200)
    rows = conn.execute(
        _SELECT + " ORDER BY id DESC LIMIT ?", (limit,)
    ).fetchall()
    # Counts over the whole table, not over the page: the status line said
    # "N failed" from the twenty newest rows, so it grew and shrank as older
    # rows slid in and out of the window.
    counts = {
        status: 0 for status in ("queued", "running", "error", "done")
    }
    for status, total in conn.execute(
        "SELECT status, COUNT(*) FROM sync_jobs GROUP BY status"
    ):
        counts[str(status)] = int(total)
    return {"jobs": [_row(row) for row in rows], "counts": counts}


def enqueue_op(conn, payload, _plugin_dir=None):
    return enqueue(conn, payload)


def scheduled(conn, key, interval_ms, now=None):
    """True when `key`'s schedule is due (or has never run)."""
    now = db.now_ms() if now is None else now
    row = conn.execute(
        "SELECT last_run_at FROM sync_schedule WHERE key = ?", (key,)
    ).fetchone()
    last = row[0] if row else 0
    if last <= 0:
        return True, last
    return (now - last) >= interval_ms, last


def mark_scheduled(conn, key, now=None):
    now = db.now_ms() if now is None else now
    conn.execute(
        "INSERT INTO sync_schedule(key, last_run_at) VALUES(?, ?)"
        " ON CONFLICT(key) DO UPDATE SET last_run_at=excluded.last_run_at",
        (key, now),
    )
    conn.commit()
