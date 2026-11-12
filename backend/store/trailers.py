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

DEFAULT_CACHE_MB = 2048
ERROR_TTL_MS = 3600 * 1000
# The single-file limit. A rule can raise it with `trailer.max_mb`: Kink's
# legacy shoots only publish a high preview of around 100 MB.
MAX_TRAILER_BYTES = 64 * 1024 * 1024
TRAILER_TIMEOUT_S = 60
TRAILER_UA = "stashDiscover-ravend"


def _budget(payload):
    try:
        mb = int(payload.get("cache_mb"))
    except (TypeError, ValueError):
        mb = DEFAULT_CACHE_MB
    return max(16, mb) * 1024 * 1024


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
        "SELECT rel_path FROM trailer_files"
        " WHERE source_url=? AND status='ok'",
        (url,),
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


def _trim(conn, plugin_dir, budget):
    total = conn.execute(
        "SELECT COALESCE(SUM(bytes), 0) FROM trailer_files"
        " WHERE status='ok'"
    ).fetchone()[0] or 0
    if total <= budget:
        return 0
    target = int(budget * 0.9)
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


def _cap(policy):
    """The single-file limit: the rule's `max_mb`, else the default."""
    try:
        mb = int((policy or {}).get("max_mb"))
    except (TypeError, ValueError):
        return MAX_TRAILER_BYTES
    return mb * 1024 * 1024 if mb > 0 else MAX_TRAILER_BYTES


def _download(url, extra_headers=None, max_bytes=MAX_TRAILER_BYTES):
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
            if size > max_bytes:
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

    now = db.now_ms()
    failed = conn.execute(
        "SELECT status, error, fetched_at FROM trailer_files"
        " WHERE source_url=?",
        (trailer_url,),
    ).fetchone()
    if (
        failed
        and failed[0] != "ok"
        and now - (failed[2] or 0) < ERROR_TTL_MS
    ):
        return {
            "status": "error",
            "url": "",
            "error": failed[1] or "download failed",
        }

    try:
        data = _download(
            trailer_url, (policy or {}).get("headers") or {}, _cap(policy)
        )
    except Exception as exc:  # network, content type, size
        _record_error(conn, trailer_url, str(exc)[:200], now)
        return {"status": "error", "url": "", "error": str(exc)[:200]}

    root = _root(plugin_dir)
    name = hashlib.sha1(trailer_url.encode("utf-8")).hexdigest() + ".mp4"
    rel_path = "cache/trailers/" + name
    target = os.path.join(root, name)
    temp = target + ".tmp-" + str(os.getpid())
    with open(temp, "wb") as handle:
        handle.write(data)
    os.replace(temp, target)

    conn.execute(
        "INSERT INTO trailer_files(source_url, rel_path, bytes, status,"
        " error, fetched_at, accessed_at) VALUES(?, ?, ?, 'ok', '', ?, ?)"
        " ON CONFLICT(source_url) DO UPDATE SET"
        " rel_path=excluded.rel_path, bytes=excluded.bytes,"
        " status='ok', error='',"
        " fetched_at=excluded.fetched_at, accessed_at=excluded.accessed_at",
        (trailer_url, rel_path, len(data), now, now),
    )
    conn.commit()
    _trim(conn, plugin_dir, _budget(payload))
    return {"status": "ok", "url": _asset(rel_path), "cached": False}


def _record_error(conn, url, message, now):
    """Keeps a failed preview out of the way for an hour."""
    conn.execute(
        "INSERT INTO trailer_files(source_url, rel_path, bytes, status,"
        " error, fetched_at, accessed_at) VALUES(?, '', 0, 'error', ?, ?, ?)"
        " ON CONFLICT(source_url) DO UPDATE SET"
        " rel_path='', bytes=0, status='error', error=excluded.error,"
        " fetched_at=excluded.fetched_at, accessed_at=excluded.accessed_at",
        (url, message, now, now),
    )
    conn.commit()


def stats(conn, budget_mb=None):
    """The trailer pool as the settings page draws it."""
    try:
        mb = int(budget_mb)
    except (TypeError, ValueError):
        mb = DEFAULT_CACHE_MB
    budget = max(16, mb) * 1024 * 1024
    now = db.now_ms()
    since = now - 24 * 60 * 60 * 1000
    files, used = conn.execute(
        "SELECT COUNT(*), COALESCE(SUM(bytes), 0) FROM trailer_files"
        " WHERE status='ok'"
    ).fetchone()
    failed = conn.execute(
        "SELECT COUNT(*) FROM trailer_files WHERE status <> 'ok'"
    ).fetchone()[0] or 0
    fetched, fetched_bytes = conn.execute(
        "SELECT COUNT(*), COALESCE(SUM(bytes), 0) FROM trailer_files"
        " WHERE fetched_at >= ?",
        (since,),
    ).fetchone()
    accessed = conn.execute(
        "SELECT COUNT(*) FROM trailer_files"
        " WHERE status='ok' AND accessed_at >= ?",
        (since,),
    ).fetchone()[0] or 0
    oldest = conn.execute(
        "SELECT MIN(accessed_at) FROM trailer_files WHERE status='ok'"
    ).fetchone()[0]
    newest = conn.execute(
        "SELECT MAX(fetched_at) FROM trailer_files"
    ).fetchone()[0]
    files = int(files or 0)
    used = int(used or 0)
    return {
        "files": files,
        "bytes": used,
        "avg_bytes": int(used / files) if files else 0,
        "failed": int(failed),
        "budget_bytes": budget,
        "fetched_day": int(fetched or 0),
        "fetched_bytes_day": int(fetched_bytes or 0),
        "accessed_day": int(accessed),
        "oldest_access": int(oldest) if oldest else None,
        "newest_fetch": int(newest) if newest else None,
    }


def clear(conn, plugin_dir):
    """Deletes every trailer file and ledger row; returns the row count."""
    rows = conn.execute("SELECT rel_path FROM trailer_files").fetchall()
    removed = 0
    for (rel_path,) in rows:
        if rel_path and plugin_dir:
            try:
                os.remove(_file(plugin_dir, rel_path))
                removed += 1
            except OSError:
                pass
    conn.execute("DELETE FROM trailer_files")
    conn.commit()
    return len(rows)
