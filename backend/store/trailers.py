"""The preview-trailer cache.

data18's preview mp4 sits on a hotlink-protected host: a browser request from
the plugin page is refused, and a browser cannot set the Referer the host
wants. The backend downloads it once with that header and serves it from the
plugin's own assets, like the image cache does for covers.

DMM's preview mp4 (r18's `sample_url`) is public, but the reader's browser may
not have a route to the host; the backend downloads it the same way, with a
DMM Referer.

The budget is a constant for now: `TRAILER_CACHE_BYTES`, trimmed by least
recent use. The setting that should own it is part of the scraper work in
doc/todo.md.
"""

import hashlib
import json
import os
import urllib.request

from .. import PLUGIN_ID
from ..services import scrapers
from . import db, fields

TRAILER_CACHE_BYTES = 512 * 1024 * 1024
MAX_TRAILER_BYTES = 64 * 1024 * 1024
TRAILER_TIMEOUT_S = 60
TRAILER_UA = "stashDiscover-ravend"


def _asset(rel_path):
    return "/plugin/{}/assets/{}".format(PLUGIN_ID, rel_path)


def _root(plugin_dir):
    root = os.path.join(plugin_dir, "assets", "cache", "trailers")
    os.makedirs(root, exist_ok=True)
    return root


def _file(plugin_dir, rel_path):
    return os.path.join(plugin_dir, "assets", rel_path)


def lookup(conn, plugin_dir, url):
    """The local asset URL for an already-downloaded trailer, or ""."""
    if not url or not plugin_dir:
        return ""
    row = conn.execute(
        "SELECT rel_path FROM trailer_files WHERE source_url=?", (url,)
    ).fetchone()
    if not row:
        return ""
    rel_path = row[0] or ""
    if not rel_path or not os.path.exists(_file(plugin_dir, rel_path)):
        conn.execute(
            "DELETE FROM trailer_files WHERE source_url=?", (url,)
        )
        conn.commit()
        return ""
    conn.execute(
        "UPDATE trailer_files SET accessed_at=? WHERE source_url=?",
        (db.now_ms(), url),
    )
    conn.commit()
    return _asset(rel_path)


def _trim(conn, plugin_dir):
    total = conn.execute(
        "SELECT COALESCE(SUM(bytes), 0) FROM trailer_files"
    ).fetchone()[0] or 0
    if total <= TRAILER_CACHE_BYTES:
        return 0
    target = int(TRAILER_CACHE_BYTES * 0.9)
    removed = 0
    for url, rel_path, size in conn.execute(
        "SELECT source_url, rel_path, bytes FROM trailer_files"
        " ORDER BY accessed_at ASC"
    ).fetchall():
        if total <= target:
            break
        if rel_path:
            try:
                os.remove(_file(plugin_dir, rel_path))
            except OSError:
                pass
        conn.execute("DELETE FROM trailer_files WHERE source_url=?", (url,))
        total -= size
        removed += 1
    conn.commit()
    return removed


def _download(url, extra_headers=None):
    """One trailer, read in chunks so an oversized file stops early."""
    headers = {"User-Agent": TRAILER_UA, "Accept": "video/*"}
    for key, value in (extra_headers or {}).items():
        headers[str(key)] = str(value)
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request, timeout=TRAILER_TIMEOUT_S) as response:
        content_type = (response.headers.get("Content-Type") or "").lower()
        if not content_type.startswith("video/"):
            raise ValueError(
                "unsupported trailer type: {}".format(content_type)
            )
        chunks = []
        size = 0
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if size > MAX_TRAILER_BYTES:
                raise ValueError("trailer too large")
            chunks.append(chunk)
    data = b"".join(chunks)
    if not data:
        raise ValueError("empty trailer")
    return data


def _discover(plugin_dir, links):
    """Ask the ordered scraper rules for the scene's preview URL."""
    try:
        return scrapers.trailer_only(plugin_dir or "", links)
    except Exception:
        return ""


def ensure(conn, payload, plugin_dir=None, stash=None):
    """Find and download one scene's preview trailer."""
    if not scrapers.trailers_enabled():
        return {"status": "off", "url": "", "cached": False}
    endpoint = fields.part(payload, "endpoint")
    scene_id = fields.text(payload, "scene_id").strip()
    row = conn.execute(
        "SELECT urls_json FROM scenes WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    if row is None:
        return {"status": "missing", "url": "", "cached": False}
    links = fields.url_list(json.loads(row[0] or "[]"), fields.MAX_URLS)

    # The carousel already discovered the URL in `shots.fetch`; accept it when
    # a rule declares its host, otherwise derive it again.
    if not plugin_dir:
        return {"status": "error", "url": "", "error": "no plugin dir"}
    trailer_url = fields.optional_text(payload.get("url"), 2000).strip()
    policy = (
        scrapers.trailer_policy(plugin_dir, trailer_url)
        if trailer_url
        else None
    )
    if trailer_url and policy is None:
        trailer_url = ""
    if not trailer_url:
        trailer_url = _discover(plugin_dir, links)
        policy = (
            scrapers.trailer_policy(plugin_dir, trailer_url)
            if trailer_url
            else None
        )
        if policy is None:
            trailer_url = ""
    if not trailer_url:
        status = "nosource" if not links else "none"
        return {"status": status, "url": "", "cached": False}
    local = lookup(conn, plugin_dir, trailer_url)
    if local:
        return {"status": "ok", "url": local, "cached": True}

    try:
        data = _download(trailer_url, (policy or {}).get("headers") or {})
    except Exception as exc:  # network, content type, size
        return {"status": "error", "url": "", "error": str(exc)[:200]}

    root = _root(plugin_dir)
    name = hashlib.sha1(trailer_url.encode("utf-8")).hexdigest() + ".mp4"
    rel_path = "cache/trailers/" + name
    target = os.path.join(root, name)
    temp = target + ".tmp-" + str(os.getpid())
    with open(temp, "wb") as handle:
        handle.write(data)
    os.replace(temp, target)

    now = db.now_ms()
    conn.execute(
        "INSERT INTO trailer_files(source_url, rel_path, bytes, fetched_at,"
        " accessed_at) VALUES(?, ?, ?, ?, ?)"
        " ON CONFLICT(source_url) DO UPDATE SET"
        " rel_path=excluded.rel_path, bytes=excluded.bytes,"
        " fetched_at=excluded.fetched_at, accessed_at=excluded.accessed_at",
        (trailer_url, rel_path, len(data), now, now),
    )
    conn.commit()
    _trim(conn, plugin_dir)
    return {"status": "ok", "url": _asset(rel_path), "cached": False}
