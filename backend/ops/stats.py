"""The settings page's statistics: the request log and the image cache.

Nothing here talks to a source or downloads anything; the request rows are
written by `services/box.py`, the image rows by `store/images.py`, and both
ops read them back as aggregates.
"""

from ..store import db
from ..store import images as image_store
from ..store import requests


def box_stats(conn, payload, _plugin_dir=None):
    """`stats.box` — totals, per source, per operation, per caller, hourly.

    The windows are fixed at the log's own horizon (24 hours for the detail
    tables, 24 hours and 7 days for the totals); `failures` caps the recent
    failure list.
    """
    payload = payload if isinstance(payload, dict) else {}
    limit = payload.get("failures", 10)
    if not isinstance(limit, int) or limit <= 0:
        limit = 10
    limit = min(limit, 50)
    return {
        "summary": requests.summary(conn),
        "by_endpoint": requests.by_endpoint(conn),
        "by_op": requests.by_op(conn),
        "by_caller": requests.by_caller(conn),
        "hourly": requests.hourly(conn),
        "page_sizes": requests.page_sizes(conn),
        "failures": requests.failures(conn, limit),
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
