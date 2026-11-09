"""The source request log: one row per HTTP attempt to a stash-box.

`services/box.py` is the only place that talks to a source, so it is also the
only writer here. A row says what was asked (operation, page size, variables
summary), what it cost (throttle wait, duration, retry wait, bytes) and what
came back (the number of entities and the source's total).

The log is best effort: a database that is busy or missing must never fail a
request, so every write is guarded and a failure only means one row is lost.
It keeps seven days — `_prune` runs once per process after the first write —
because this is an operations aid, not an archive.

`configure()` is called once per process by `main()`; a process that never
configures it (a unit test calling the service directly) simply records
nothing.
"""

import json

from . import db, schema

RETENTION_MS = 7 * 24 * 60 * 60 * 1000
# A variables summary is a debugging aid, not the payload; the cap keeps a
# pathological filter (hundreds of performer ids) from bloating the log.
VARS_LIMIT = 512

_path = None
_caller = ""
_conn = None
_ready = None
_pruned = False


def configure(plugin_dir, caller=""):
    """Point the recorder at this install's database for this process."""
    global _path, _caller, _conn, _ready, _pruned
    _path = db.db_path(plugin_dir)
    _caller = str(caller or "")
    _conn = None
    _ready = None
    _pruned = False


def caller():
    """The operation this process runs, as the log labels it."""
    return _caller


def close():
    """Drop the process's connection (tests, and a clean shutdown)."""
    global _conn, _ready
    if _conn is not None:
        try:
            _conn.close()
        except Exception:
            pass
    _conn = None
    _ready = None


def _connection():
    global _conn, _ready
    if _ready is False:
        return None
    if _conn is not None:
        return _conn
    if not _path:
        _ready = False
        return None
    try:
        conn = db.connect(_path)
        # The log must not wait out a long catalogue write: a lost row beats a
        # stalled request.
        conn.execute("PRAGMA busy_timeout=2000")
        schema.ensure_schema(conn)
        _conn = conn
        _ready = True
        return conn
    except Exception:
        _ready = False
        return None


def vars_text(variables):
    """The variables as a short single-line JSON string ('' when unusable)."""
    try:
        text = json.dumps(
            variables or {}, ensure_ascii=False, separators=(",", ":")
        )
    except (TypeError, ValueError):
        return ""
    return text[:VARS_LIMIT]


def record(
    endpoint="",
    op="",
    attempt=1,
    wait_ms=0,
    retry_wait_ms=0,
    duration_ms=0,
    status=0,
    outcome="ok",
    size=0,
    page=None,
    per_page=None,
    returned=None,
    total=None,
    error="",
    variables=None,
):
    """Append one attempt. Never raises."""
    conn = _connection()
    if conn is None:
        return
    try:
        conn.execute(
            "INSERT INTO box_requests(at, endpoint, op, caller, attempt,"
            " wait_ms, retry_wait_ms, duration_ms, status, outcome, bytes,"
            " page, per_page, returned, total, error, vars)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                db.now_ms(),
                str(endpoint or ""),
                str(op or ""),
                _caller,
                int(attempt or 1),
                int(wait_ms or 0),
                int(retry_wait_ms or 0),
                int(duration_ms or 0),
                int(status or 0),
                str(outcome or "ok"),
                int(size or 0),
                page if isinstance(page, int) else None,
                per_page if isinstance(per_page, int) else None,
                returned if isinstance(returned, int) else None,
                total if isinstance(total, int) else None,
                str(error or "")[:200],
                vars_text(variables),
            ),
        )
        conn.commit()
    except Exception:
        return
    _prune(conn)


def _prune(conn):
    global _pruned
    if _pruned:
        return
    _pruned = True
    try:
        conn.execute(
            "DELETE FROM box_requests WHERE at < ?",
            (db.now_ms() - RETENTION_MS,),
        )
        conn.commit()
    except Exception:
        pass


# ─── reads, for the settings page ───────────────────────────────────────────


def _window(conn, since):
    row = conn.execute(
        "SELECT COUNT(*),"
        " COALESCE(SUM(CASE WHEN outcome <> 'ok' THEN 1 ELSE 0 END), 0),"
        " COALESCE(SUM(CASE WHEN attempt > 1 THEN 1 ELSE 0 END), 0),"
        " COALESCE(SUM(CASE WHEN status = 429 THEN 1 ELSE 0 END), 0),"
        " COALESCE(SUM(bytes), 0),"
        " COALESCE(SUM(returned), 0),"
        " AVG(duration_ms)"
        " FROM box_requests WHERE at >= ?",
        (since,),
    ).fetchone()
    return {
        "requests": int(row[0] or 0),
        "errors": int(row[1] or 0),
        "retries": int(row[2] or 0),
        "ratelimit": int(row[3] or 0),
        "bytes": int(row[4] or 0),
        "returned": int(row[5] or 0),
        "avg_duration_ms": int(row[6]) if row[6] is not None else None,
    }


def summary(conn, now=None):
    """Totals for 24 hours and 7 days, plus the busiest minute of the day."""
    now = db.now_ms() if now is None else now
    day = 24 * 60 * 60 * 1000
    since24 = now - day
    since7 = now - 7 * day
    busiest = conn.execute(
        "SELECT COALESCE(MAX(n), 0) FROM ("
        " SELECT COUNT(*) AS n FROM box_requests WHERE at >= ?"
        " GROUP BY at / 60000)",
        (since24,),
    ).fetchone()
    return {
        "day": _window(conn, since24),
        "week": _window(conn, since7),
        "busiest_minute": int(busiest[0] or 0) if busiest else 0,
        "retention_ms": RETENTION_MS,
    }


def by_endpoint(conn, now=None):
    now = db.now_ms() if now is None else now
    day = 24 * 60 * 60 * 1000
    since24 = now - day
    since7 = now - 7 * day
    rows = conn.execute(
        "SELECT endpoint,"
        " COALESCE(SUM(CASE WHEN at >= ? THEN 1 ELSE 0 END), 0),"
        " COUNT(*),"
        " COALESCE(SUM(CASE WHEN at >= ? AND outcome <> 'ok' THEN 1 ELSE 0 END), 0),"
        " COALESCE(SUM(CASE WHEN at >= ? THEN bytes ELSE 0 END), 0),"
        " COALESCE(SUM(CASE WHEN at >= ? THEN returned ELSE 0 END), 0),"
        " AVG(CASE WHEN at >= ? THEN duration_ms END)"
        " FROM box_requests WHERE at >= ?"
        " GROUP BY endpoint ORDER BY 2 DESC, 3 DESC",
        (since24, since24, since24, since24, since24, since7),
    ).fetchall()
    return [
        {
            "endpoint": row[0],
            "day": int(row[1] or 0),
            "week": int(row[2] or 0),
            "errors": int(row[3] or 0),
            "bytes": int(row[4] or 0),
            "returned": int(row[5] or 0),
            "avg_duration_ms": int(row[6]) if row[6] is not None else None,
        }
        for row in rows
    ]


def by_op(conn, now=None):
    now = db.now_ms() if now is None else now
    since24 = now - 24 * 60 * 60 * 1000
    rows = conn.execute(
        "SELECT op, COUNT(*),"
        " COALESCE(SUM(CASE WHEN outcome <> 'ok' THEN 1 ELSE 0 END), 0),"
        " AVG(duration_ms), AVG(per_page), AVG(returned),"
        " COALESCE(SUM(returned), 0), COALESCE(SUM(total), 0)"
        " FROM box_requests WHERE at >= ?"
        " GROUP BY op ORDER BY 2 DESC",
        (since24,),
    ).fetchall()
    return [
        {
            "op": row[0],
            "requests": int(row[1] or 0),
            "errors": int(row[2] or 0),
            "avg_duration_ms": int(row[3]) if row[3] is not None else None,
            "avg_per_page": round(row[4], 1) if row[4] is not None else None,
            "avg_returned": round(row[5], 1) if row[5] is not None else None,
            "returned": int(row[6] or 0),
            "total": int(row[7] or 0),
        }
        for row in rows
    ]


def by_caller(conn, now=None):
    now = db.now_ms() if now is None else now
    since24 = now - 24 * 60 * 60 * 1000
    rows = conn.execute(
        "SELECT caller, COUNT(*),"
        " COALESCE(SUM(CASE WHEN outcome <> 'ok' THEN 1 ELSE 0 END), 0),"
        " COALESCE(SUM(returned), 0), COALESCE(SUM(bytes), 0)"
        " FROM box_requests WHERE at >= ?"
        " GROUP BY caller ORDER BY 2 DESC",
        (since24,),
    ).fetchall()
    return [
        {
            "caller": row[0],
            "requests": int(row[1] or 0),
            "errors": int(row[2] or 0),
            "returned": int(row[3] or 0),
            "bytes": int(row[4] or 0),
        }
        for row in rows
    ]


def hourly(conn, now=None):
    """Last 24 hours, one row per (hour, endpoint)."""
    now = db.now_ms() if now is None else now
    since24 = now - 24 * 60 * 60 * 1000
    rows = conn.execute(
        "SELECT (at / 3600000) * 3600000 AS hour, endpoint, COUNT(*),"
        " COALESCE(SUM(returned), 0)"
        " FROM box_requests WHERE at >= ?"
        " GROUP BY hour, endpoint ORDER BY hour",
        (since24,),
    ).fetchall()
    return [
        {
            "hour": int(row[0] or 0),
            "endpoint": row[1],
            "requests": int(row[2] or 0),
            "returned": int(row[3] or 0),
        }
        for row in rows
    ]


def page_sizes(conn, now=None):
    """Which page sizes the traffic uses (the tab reads 40, Sync 100)."""
    now = db.now_ms() if now is None else now
    since24 = now - 24 * 60 * 60 * 1000
    rows = conn.execute(
        "SELECT per_page, COUNT(*) FROM box_requests"
        " WHERE at >= ? AND per_page IS NOT NULL"
        " GROUP BY per_page ORDER BY 2 DESC",
        (since24,),
    ).fetchall()
    return [
        {"per_page": int(row[0]), "requests": int(row[1] or 0)} for row in rows
    ]


def failures(conn, limit=10):
    """The most recent failed attempts, newest first."""
    rows = conn.execute(
        "SELECT at, endpoint, op, caller, status, outcome, error"
        " FROM box_requests WHERE outcome <> 'ok'"
        " ORDER BY at DESC LIMIT ?",
        (int(limit),),
    ).fetchall()
    return [
        {
            "at": int(row[0] or 0),
            "endpoint": row[1],
            "op": row[2],
            "caller": row[3],
            "status": int(row[4] or 0),
            "outcome": row[5],
            "error": row[6],
        }
        for row in rows
    ]
