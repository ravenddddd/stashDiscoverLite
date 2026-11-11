"""Screenshot URLs and the preview trailer for one scene, cached on its row.

"ok" and "nosource" live for 30 days, "none"/errors for one day; a `force`
request bypasses the cache. "nosource" means the scene has no link the backend
can query at all, so there is nothing to retry until the URL list changes
(`catalog._upsert_scene` clears it when a link appears).

The sources are r18.dev for JAV scenes and data18.com for Western scenes. The
r18 JSON answers both the gallery and the DMM preview mp4 in one request; a
scene that only links DMM asks r18 by the link's content id for the preview
alone, and has no shots. The discovered trailer URL is stored on the row, so a
cached read does not ask the source again.

The data18 image host refuses a request without a data18 Referer, so those
images are downloaded through the image cache and the response points at the
plugin's own asset files; the other sources keep their URLs. Trailers are
always downloaded on demand by `trailers.ensure`.
"""

import json

from .. import PLUGIN_ID
from ..services import data18
from ..services import r18
from . import db, fields, images, trailers

SHOTS_TTL_MS = 30 * 24 * 3600 * 1000
SHOTS_MISS_TTL_MS = 24 * 3600 * 1000


def _write(conn, endpoint, scene_id, urls, status, now, trailer_url=""):
    with conn:
        conn.execute(
            "UPDATE scenes SET shots_json=?, shots_at=?, shots_status=?,"
            " trailer_url=? WHERE endpoint=? AND box_scene_id=?",
            (
                json.dumps(urls, ensure_ascii=False),
                now,
                status,
                trailer_url,
                endpoint,
                scene_id,
            ),
        )


def _write_trailer(conn, endpoint, scene_id, url):
    """Record a URL discovered after the shots were cached."""
    if not url:
        return
    with conn:
        conn.execute(
            "UPDATE scenes SET trailer_url=? WHERE endpoint=? AND box_scene_id=?",
            (url, endpoint, scene_id),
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


def _discover(json_url, dmm_json, data18_id, gallery_urls, page_url):
    """The preview URL, asking one source.

    The r18 JSON carries DMM's free preview; a DMM-only scene reaches that
    same JSON through the link's content id. data18 names its preview on the
    scene page and needs the gallery for the path it reconstructs.
    """
    if json_url:
        try:
            return r18.r18_media(json_url)[1]
        except Exception:
            return ""
    if dmm_json:
        try:
            return r18.r18_media(dmm_json)[1]
        except Exception:
            return ""
    if data18_id:
        try:
            return data18.trailer(data18_id, gallery_urls, page_url)
        except Exception:
            return ""
    return ""


def fetch(conn, payload, plugin_dir=None):
    endpoint = fields.part(payload, "endpoint")
    scene_id = fields.text(payload, "scene_id").strip()
    force = payload.get("force") is True
    row = conn.execute(
        "SELECT urls_json, shots_json, shots_at, shots_status, trailer_url"
        " FROM scenes WHERE endpoint=? AND box_scene_id=?",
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
    dmm_json = (
        "" if (json_url or data18_id) else (r18.dmm_json_url(links) or "")
    )
    source_url = json_url or (data18.gallery_url(data18_id) if data18_id else "")
    page_url = data18.data18_page(links)
    stored_trailer = str(row[4] or "")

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
        trailer_url = stored_trailer or _discover(
            json_url, dmm_json, data18_id, urls, page_url
        )
        if trailer_url and not stored_trailer:
            _write_trailer(conn, endpoint, scene_id, trailer_url)
        return {
            "json_url": source_url,
            "urls": _local_urls(conn, payload, plugin_dir, urls),
            "status": status,
            "fetched_at": fetched_at,
            "cached": True,
            "trailer": trailer_url,
            "trailer_local": trailers.lookup(conn, plugin_dir, trailer_url),
        }

    if not source_url:
        # No gallery source. A DMM link can still name a preview through r18.
        trailer_url = _discover("", dmm_json, None, [], "")
        _write(conn, endpoint, scene_id, [], "nosource", now, trailer_url)
        return {
            "json_url": "",
            "urls": [],
            "status": "nosource",
            "fetched_at": now,
            "cached": False,
            "trailer": trailer_url,
            "trailer_local": trailers.lookup(conn, plugin_dir, trailer_url),
        }

    error = ""
    trailer_url = ""
    try:
        if json_url:
            urls, trailer_url = r18.r18_media(json_url)
        else:
            urls = data18.gallery(data18_id)
        status = "ok" if urls else "none"
    except Exception as exc:  # network, proxy, non-JSON: cache the failure
        urls = []
        status = "error"
        error = str(exc)[:300]
    if not trailer_url and data18_id:
        # A failed gallery does not mean the scene page cannot name the
        # preview.
        trailer_url = _discover("", "", data18_id, urls, page_url)
    _write(conn, endpoint, scene_id, urls, status, now, trailer_url)
    return {
        "json_url": source_url,
        "urls": _local_urls(conn, payload, plugin_dir, urls),
        "status": status,
        "fetched_at": now,
        "cached": False,
        "error": error,
        "trailer": trailer_url,
        "trailer_local": trailers.lookup(conn, plugin_dir, trailer_url),
    }
