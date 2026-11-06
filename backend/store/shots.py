"""Screenshot URLs for one scene, cached on its row.

"ok" and "nosource" live for 30 days, "none"/errors for one day; a `force`
request bypasses the cache. "nosource" means the scene has no link the backend
can query at all, so there is nothing to retry until the URL list changes
(`catalog._upsert_scene` clears it when a link appears).
"""

import json

from ..services import r18
from . import db, fields

SHOTS_TTL_MS = 30 * 24 * 3600 * 1000
SHOTS_MISS_TTL_MS = 24 * 3600 * 1000


def _write(conn, endpoint, scene_id, urls, status, now):
    with conn:
        conn.execute(
            "UPDATE scenes SET shots_json=?, shots_at=?, shots_status=?"
            " WHERE endpoint=? AND box_scene_id=?",
            (json.dumps(urls, ensure_ascii=False), now, status, endpoint,
             scene_id),
        )


def fetch(conn, payload, _plugin_dir=None):
    endpoint = fields.part(payload, "endpoint")
    scene_id = fields.text(payload, "scene_id").strip()
    force = payload.get("force") is True
    row = conn.execute(
        "SELECT urls_json, shots_json, shots_at, shots_status FROM scenes"
        " WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    if row is None:
        return {
            "json_url": "",
            "urls": [],
            "status": "missing",
            "fetched_at": 0,
            "cached": False,
        }

    now = db.now_ms()
    status = str(row[3] or "")
    fetched_at = int(row[2] or 0)
    ttl = SHOTS_TTL_MS if status in ("ok", "nosource") else SHOTS_MISS_TTL_MS
    json_url = r18.r18_json_url(
        fields.url_list(json.loads(row[0] or "[]"), fields.MAX_URLS)
    ) or ""

    # A stale "nosource" with a link now present is refetched.
    if (
        not force
        and status
        and now - fetched_at < ttl
        and not (status == "nosource" and json_url)
    ):
        try:
            cached = json.loads(row[1] or "[]")
        except ValueError:
            cached = []
        urls = [
            url
            for url in cached
            if isinstance(url, str) and url.startswith("https://")
        ]
        return {
            "json_url": json_url,
            "urls": urls[: r18.SHOTS_MAX],
            "status": status,
            "fetched_at": fetched_at,
            "cached": True,
        }

    if not json_url:
        _write(conn, endpoint, scene_id, [], "nosource", now)
        return {
            "json_url": "",
            "urls": [],
            "status": "nosource",
            "fetched_at": now,
            "cached": False,
        }

    error = ""
    try:
        urls = r18.r18_gallery(json_url)
        status = "ok" if urls else "none"
    except Exception as exc:  # network, proxy, non-JSON: cache the failure
        urls = []
        status = "error"
        error = str(exc)[:300]
    _write(conn, endpoint, scene_id, urls, status, now)
    return {
        "json_url": json_url,
        "urls": urls,
        "status": status,
        "fetched_at": now,
        "cached": False,
        "error": error,
    }
