"""Screenshot URLs for one scene, cached on its row.

"ok" and "nosource" live for 30 days, "none"/errors for one day; a `force`
request bypasses the cache. "nosource" means the scene has no link the backend
can query at all, so there is nothing to retry until the URL list changes
(`catalog._upsert_scene` clears it when a link appears).

The sources are r18.dev for JAV scenes and data18.com for Western scenes. The
data18 image host refuses a request without a data18 Referer, so those images
are downloaded through the image cache and the response points at the plugin's
own asset files; the other sources keep their URLs.
"""

import json

from .. import PLUGIN_ID
from ..services import data18
from ..services import r18
from . import db, fields, images, trailers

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


def _local_urls(conn, payload, plugin_dir, urls):
    """The data18 CDN refuses a request without a data18 Referer, so those
    shots are downloaded through the image cache and served from the plugin's
    own asset route. Other sources keep their URLs."""
    cdn = [url for url in urls if data18.is_cdn(url)]
    if not cdn or not plugin_dir or payload.get("cache_enabled") is False:
        return urls
    files = {}
    # `image.ensure` takes at most 20 URLs per call and defaults to its own
    # batch of 6; without an explicit limit only the first six shots would get
    # a local file. Walk the list in windows and ask for each window's size.
    try:
        for start in range(0, len(cdn), 20):
            chunk = cdn[start:start + 20]
            result = images.ensure(
                conn,
                {
                    "urls": chunk,
                    "limit": len(chunk),
                    "cache_mb": payload.get("cache_mb"),
                    "enabled": True,
                },
                plugin_dir,
            )
            files.update(result.get("files") or {})
    except Exception:
        # A failed cache write must not blank the modal: fall back to the
        # source URLs (the browser may still refuse them).
        return urls
    out = []
    for url in urls:
        rel_path = files.get(url)
        if rel_path:
            out.append("/plugin/{}/assets/{}".format(PLUGIN_ID, rel_path))
        elif not data18.is_cdn(url):
            out.append(url)
    return out


def _trailer(conn, plugin_dir, data18_id, urls, page_url=""):
    """The data18 preview URL and its cached file, when the scene has one."""
    if not data18_id:
        return "", ""
    try:
        trailer_url = data18.trailer(data18_id, urls, page_url)
    except Exception:
        return "", ""
    if not trailer_url:
        return "", ""
    return trailer_url, trailers.lookup(conn, plugin_dir, trailer_url)


def fetch(conn, payload, plugin_dir=None):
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
            "trailer": "",
            "trailer_local": "",
        }

    now = db.now_ms()
    status = str(row[3] or "")
    fetched_at = int(row[2] or 0)
    ttl = SHOTS_TTL_MS if status in ("ok", "nosource") else SHOTS_MISS_TTL_MS
    links = fields.url_list(json.loads(row[0] or "[]"), fields.MAX_URLS)
    json_url = r18.r18_json_url(links) or ""
    data18_id = data18.data18_scene(links) if not json_url else None
    source_url = json_url or (data18.gallery_url(data18_id) if data18_id else "")

    # A stale "nosource" with a link now present is refetched.
    if (
        not force
        and status
        and now - fetched_at < ttl
        and not (status == "nosource" and source_url)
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
        trailer_url, trailer_local = _trailer(
            conn,
            plugin_dir,
            data18_id,
            urls,
            data18.data18_page(links),
        )
        return {
            "json_url": source_url,
            "urls": _local_urls(conn, payload, plugin_dir, urls),
            "status": status,
            "fetched_at": fetched_at,
            "cached": True,
            "trailer": trailer_url,
            "trailer_local": trailer_local,
        }

    if not source_url:
        _write(conn, endpoint, scene_id, [], "nosource", now)
        return {
            "json_url": "",
            "urls": [],
            "status": "nosource",
            "fetched_at": now,
            "cached": False,
            "trailer": "",
            "trailer_local": "",
        }

    error = ""
    try:
        if json_url:
            urls = r18.r18_gallery(json_url)
        else:
            urls = data18.gallery(data18_id)
        status = "ok" if urls else "none"
    except Exception as exc:  # network, proxy, non-JSON: cache the failure
        urls = []
        status = "error"
        error = str(exc)[:300]
    _write(conn, endpoint, scene_id, urls, status, now)
    trailer_url, trailer_local = _trailer(
        conn, plugin_dir, data18_id, urls, data18.data18_page(links)
    )
    return {
        "json_url": source_url,
        "urls": _local_urls(conn, payload, plugin_dir, urls),
        "status": status,
        "fetched_at": now,
        "cached": False,
        "error": error,
        "trailer": trailer_url,
        "trailer_local": trailer_local,
    }
