"""The settings page's statistics: the request log and the image cache.

Nothing here talks to a source or downloads anything; the request rows are
written by `services/box.py`, the image rows by `store/images.py`, and both
ops read them back as aggregates.
"""

from ..store import db
from ..store import images as image_store
from ..store import requests, shot_cache, trailers


def box_stats(conn, payload, _plugin_dir=None):
    """`stats.box` — the summary, both windows' breakdowns and the bars.

    Every breakdown is returned for 24 hours and 7 days so the page's window
    toggle is a client-side switch; the buckets are per hour for the day and
    per day for the week.
    """
    payload = payload if isinstance(payload, dict) else {}
    del payload  # no options yet; the window is carried in the answer
    return {
        "summary": requests.summary(conn),
        "by_endpoint": requests.by_endpoint(conn),
        "by_op": {
            "day": requests.by_op(conn, days=1),
            "week": requests.by_op(conn, days=7),
        },
        "by_caller": {
            "day": requests.by_caller(conn, days=1),
            "week": requests.by_caller(conn, days=7),
        },
        "hourly": requests.buckets(conn, size=60 * 60 * 1000, span=24),
        "daily": requests.buckets(conn, size=24 * 60 * 60 * 1000, span=7),
    }


def media_stats(conn, payload, _plugin_dir=None):
    """`stats.media` — the shot and trailer pools, side by side.

    The two budgets come from the page (the settings), so each usage figure is
    measured against the cap its own trim uses.
    """
    payload = payload if isinstance(payload, dict) else {}
    return {
        "shots": shot_cache.stats(conn, payload.get("shots_budget_mb")),
        "trailers": trailers.stats(conn, payload.get("trailers_budget_mb")),
    }


def image_stats(conn, payload, _plugin_dir=None):
    """`stats.images` — the cache ledger as the settings page draws it.

    `budget_mb` comes from the page (the `imageCacheMb` setting), so the
    usage figure is measured against the same cap the trim uses.
    """
    payload = payload if isinstance(payload, dict) else {}
    now = db.now_ms()
    try:
        budget_mb = int(payload.get("budget_mb"))
    except (TypeError, ValueError):
        budget_mb = image_store.DEFAULT_CACHE_MB
    budget = max(16, budget_mb) * 1024 * 1024
    since = now - 24 * 60 * 60 * 1000

    files, used = conn.execute(
        "SELECT COUNT(*), COALESCE(SUM(bytes), 0) FROM image_files"
        " WHERE status = 'ok'"
    ).fetchone()
    failed = conn.execute(
        "SELECT COUNT(*) FROM image_files WHERE status <> 'ok'"
    ).fetchone()[0] or 0
    fetched, fetched_bytes = conn.execute(
        "SELECT COUNT(*), COALESCE(SUM(bytes), 0) FROM image_files"
        " WHERE fetched_at >= ?",
        (since,),
    ).fetchone()
    accessed = conn.execute(
        "SELECT COUNT(*) FROM image_files"
        " WHERE status = 'ok' AND accessed_at >= ?",
        (since,),
    ).fetchone()[0] or 0
    oldest = conn.execute(
        "SELECT MIN(accessed_at) FROM image_files WHERE status = 'ok'"
    ).fetchone()[0]
    newest = conn.execute(
        "SELECT MAX(fetched_at) FROM image_files"
    ).fetchone()[0]
    by_status = [
        {
            "status": row[0],
            "files": int(row[1] or 0),
            "bytes": int(row[2] or 0),
        }
        for row in conn.execute(
            "SELECT status, COUNT(*), COALESCE(SUM(bytes), 0)"
            " FROM image_files GROUP BY status ORDER BY 2 DESC"
        ).fetchall()
    ]
    files = int(files or 0)
    used = int(used or 0)
    return {
        "files": files,
        "bytes": used,
        "avg_bytes": int(used / files) if files else 0,
        "failed": int(failed),
        "missing": image_store.missing_count(conn, now),
        "budget_bytes": budget,
        "fetched_day": int(fetched or 0),
        "fetched_bytes_day": int(fetched_bytes or 0),
        "accessed_day": int(accessed),
        "oldest_access": int(oldest) if oldest else None,
        "newest_fetch": int(newest) if newest else None,
        "by_status": by_status,
    }
