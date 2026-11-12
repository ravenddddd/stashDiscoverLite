"""The settings page's statistics: the request log and the image cache.

Nothing here talks to a source or downloads anything; the request rows are
written by `services/box.py`, the image rows by `store/images.py`, and both
ops read them back as aggregates.
"""

from ..store import db, requests, shot_cache, trailers
from ..store import images as image_store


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
    usage figure is measured against the same cap the trim uses. The shared
    pool stats give the common fields; the image card adds the prefetch
    backlog and the per-status breakdown.
    """
    payload = payload if isinstance(payload, dict) else {}
    try:
        budget_mb = int(payload.get("budget_mb"))
    except (TypeError, ValueError):
        budget_mb = image_store.DEFAULT_CACHE_MB
    result = image_store.stats(conn, budget_mb)
    result["missing"] = image_store.missing_count(conn, db.now_ms())
    result["by_status"] = image_store.by_status(conn)
    return result
