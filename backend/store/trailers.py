"""The preview-trailer cache.

data18's preview mp4 sits on a hotlink-protected host: a browser request from
the plugin page is refused, and a browser cannot set the Referer the host
wants. The backend downloads it once with that header and serves it from the
plugin's own assets, like the image cache does for covers.

DMM's preview mp4 (r18's `sample_url`) is public, but the reader's browser may
not have a route to the host; the backend downloads it the same way, with a
DMM Referer.

The transfer runs as a Stash plugin task (`Trailer` in the manifest): a preview
can be over 100 MB, and a task is the only place the plugin can report
progress — Stash reads the `\\x01p\\x02` lines on stderr and updates the job.
The task marks the row `downloading` and refreshes `bytes`/`total_bytes` as the
body arrives; `trailer.ensure` is a cheap lookup the carousel polls, so the bar
keeps working when the modal is closed and reopened.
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
# How long a `downloading` row is trusted before a fresh call may start over:
# the task refreshes `accessed_at` on every chunk, so this only expires when
# the process died.
DOWNLOADING_TTL_MS = 10 * 60 * 1000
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


def _download(
    url,
    extra_headers=None,
    max_bytes=MAX_TRAILER_BYTES,
    on_progress=None,
):
    """One trailer, read in chunks so an oversized file stops early.

    `on_progress(size, total)` runs once per chunk. `total` is the response's
    Content-Length, or 0 when it did not declare one.
    """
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
        try:
            total = int(response.headers.get("Content-Length") or 0)
        except (TypeError, ValueError):
            total = 0
        total = max(0, total)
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
            if on_progress is not None:
                try:
                    on_progress(size, total)
                except Exception:
                    # A progress write must never lose the download.
                    pass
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


def _links(conn, endpoint, scene_id):
    """The scene's stored links, or None when the catalog has no such row."""
    row = conn.execute(
        "SELECT urls_json FROM scenes WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    if row is None:
        return None
    return fields.url_list(json.loads(row[0] or "[]"), fields.MAX_URLS)


def _resolve(conn, payload, plugin_dir):
    """`(url, policy)`: the caller's URL, or the rule's answer for the scene."""
    url = fields.optional_text(payload.get("url"), 2000).strip()
    if url:
        policy = scrapers.trailer_policy(plugin_dir, url)
        if policy is not None:
            return url, policy
    endpoint = fields.part(payload, "endpoint")
    scene_id = fields.text(payload, "scene_id").strip()
    links = _links(conn, endpoint, scene_id) or []
    found = _discover(plugin_dir, links)
    if not found:
        return "", None
    return found, scrapers.trailer_policy(plugin_dir, found)


def _row(conn, url):
    return conn.execute(
        "SELECT status, error, bytes, total_bytes, accessed_at"
        " FROM trailer_files WHERE source_url=?",
        (url,),
    ).fetchone()


def ensure(conn, payload, plugin_dir=None, stash=None):
    """The cache lookup the carousel polls.

    `ok` carries the local asset; `downloading` carries the transfer's
    `bytes`/`total`; `error` keeps a failed preview out of the way for an
    hour; `ready` means a `Trailer` task should fetch it.
    """
    if not scrapers.trailers_enabled():
        return {"status": "off", "url": "", "cached": False}
    endpoint = fields.part(payload, "endpoint")
    scene_id = fields.text(payload, "scene_id").strip()
    links = _links(conn, endpoint, scene_id)
    if links is None:
        return {"status": "missing", "url": "", "cached": False}
    if not plugin_dir:
        return {"status": "error", "url": "", "error": "no plugin dir"}
    url, _policy = _resolve(conn, payload, plugin_dir)
    if not url:
        return {
            "status": "none" if links else "nosource",
            "url": "",
            "cached": False,
        }
    local = lookup(conn, plugin_dir, url)
    if local:
        return {"status": "ok", "url": local, "cached": True, "source": url}

    now = db.now_ms()
    row = _row(conn, url)
    if row is not None:
        status, error, size, total, at = row
        if status == "downloading" and now - (at or 0) < DOWNLOADING_TTL_MS:
            return {
                "status": "downloading",
                "url": "",
                "cached": False,
                "source": url,
                "bytes": int(size or 0),
                "total": int(total or 0),
            }
        if status == "error" and now - (at or 0) < ERROR_TTL_MS:
            return {
                "status": "error",
                "url": "",
                "cached": False,
                "source": url,
                "error": error or "download failed",
            }
    return {"status": "ready", "url": "", "cached": False, "source": url}


def _start(conn, url, now):
    """Marks the row `downloading` before the first byte arrives."""
    conn.execute(
        "INSERT INTO trailer_files(source_url, rel_path, bytes, total_bytes,"
        " status, error, fetched_at, accessed_at)"
        " VALUES(?, '', 0, 0, 'downloading', '', ?, ?)"
        " ON CONFLICT(source_url) DO UPDATE SET"
        " rel_path='', bytes=0, total_bytes=0, status='downloading',"
        " error='', accessed_at=excluded.accessed_at",
        (url, now, now),
    )
    conn.commit()


def download(conn, payload, plugin_dir, on_progress=None):
    """Fetch the preview into the cache; the `Trailer` task's body.

    The row exists as `downloading` for the whole transfer, so a second call
    (a reopened modal, a queued duplicate job) does not start another copy and
    `ensure` can report the progress. `on_progress(size, total)` receives the
    same numbers the row holds.
    """
    if not plugin_dir:
        return {"status": "error", "url": "", "error": "no plugin dir"}
    if not scrapers.trailers_enabled():
        return {"status": "off", "url": "", "cached": False}
    url, policy = _resolve(conn, payload, plugin_dir)
    if not url:
        return {"status": "none", "url": "", "cached": False}
    local = lookup(conn, plugin_dir, url)
    if local:
        return {"status": "ok", "url": local, "cached": True}

    now = db.now_ms()
    row = _row(conn, url)
    if row is not None:
        status, error, _size, _total, at = row
        if status == "downloading" and now - (at or 0) < DOWNLOADING_TTL_MS:
            return {"status": "downloading", "url": "", "cached": False}
        if status == "error" and now - (at or 0) < ERROR_TTL_MS:
            return {
                "status": "error",
                "url": "",
                "cached": False,
                "error": error or "download failed",
            }

    # At most one ledger write a second: each commit takes the database's
    # write lock, and a fast link would otherwise starve every other
    # operation (a cleanup op was seen waiting on a 100 MB transfer). The
    # stderr progress still goes out per chunk for Stash's job queue.
    last = [0]

    def mark(size, total):
        now = db.now_ms()
        if now - last[0] >= 1000:
            last[0] = now
            conn.execute(
                "UPDATE trailer_files SET bytes=?, total_bytes=?,"
                " accessed_at=? WHERE source_url=?",
                (size, total, now, url),
            )
            conn.commit()
        if on_progress is not None:
            on_progress(size, total)

    _start(conn, url, now)
    try:
        data = _download(
            url, (policy or {}).get("headers") or {}, _cap(policy), mark
        )
    except Exception as exc:  # network, content type, size
        _record_error(conn, url, str(exc)[:200], db.now_ms())
        return {
            "status": "error",
            "url": "",
            "cached": False,
            "error": str(exc)[:200],
            "source": url,
        }

    root = _root(plugin_dir)
    name = hashlib.sha1(url.encode("utf-8")).hexdigest() + ".mp4"
    rel_path = "cache/trailers/" + name
    target = os.path.join(root, name)
    temp = target + ".tmp-" + str(os.getpid())
    with open(temp, "wb") as handle:
        handle.write(data)
    os.replace(temp, target)

    now = db.now_ms()
    conn.execute(
        "INSERT INTO trailer_files(source_url, rel_path, bytes, total_bytes,"
        " status, error, fetched_at, accessed_at)"
        " VALUES(?, ?, ?, ?, 'ok', '', ?, ?)"
        " ON CONFLICT(source_url) DO UPDATE SET"
        " rel_path=excluded.rel_path, bytes=excluded.bytes,"
        " total_bytes=excluded.total_bytes, status='ok', error='',"
        " fetched_at=excluded.fetched_at, accessed_at=excluded.accessed_at",
        (url, rel_path, len(data), len(data), now, now),
    )
    conn.commit()
    _trim(conn, plugin_dir, _budget(payload))
    return {
        "status": "ok",
        "url": _asset(rel_path),
        "cached": False,
        "source": url,
    }


def _record_error(conn, url, message, now):
    """Keeps a failed preview out of the way for an hour."""
    conn.execute(
        "INSERT INTO trailer_files(source_url, rel_path, bytes, total_bytes,"
        " status, error, fetched_at, accessed_at)"
        " VALUES(?, '', 0, 0, 'error', ?, ?, ?)"
        " ON CONFLICT(source_url) DO UPDATE SET"
        " rel_path='', bytes=0, total_bytes=0, status='error',"
        " error=excluded.error, fetched_at=excluded.fetched_at,"
        " accessed_at=excluded.accessed_at",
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
        "SELECT COUNT(*) FROM trailer_files WHERE status='error'"
    ).fetchone()[0] or 0
    downloading = conn.execute(
        "SELECT COUNT(*) FROM trailer_files WHERE status='downloading'"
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
        "downloading": int(downloading),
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
