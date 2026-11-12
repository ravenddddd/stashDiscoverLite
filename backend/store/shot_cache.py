"""The shot pool: scene galleries localized by the server.

A data18 still needs a Referer the browser cannot send; the frontend probe
sends the same URLs here when a reader's browser cannot reach them. The pool
has its own ledger (`shot_files`), folder (`assets/cache/shots/`) and budget
(`shotsCacheMb`), so a gallery fetch cannot evict covers, and clearing media
does not touch the image cache.
"""

import concurrent.futures
import hashlib
import os

from ..services import images as image_service
from ..services import scrapers
from . import db

SHOT_BATCH = 20
SHOT_WORKERS = 4
DEFAULT_CACHE_MB = 512
ERROR_TTL_MS = 3600 * 1000
# A full-size still (Kink's gallery PNGs, say) is routinely over the 4 MiB
# the cover cache accepts.
SHOT_MAX_BYTES = 16 * 1024 * 1024


def _budget(payload):
    try:
        mb = int(payload.get("cache_mb"))
    except (TypeError, ValueError):
        mb = DEFAULT_CACHE_MB
    return max(16, mb) * 1024 * 1024


def _file(plugin_dir, rel_path):
    return os.path.join(plugin_dir, "assets", rel_path)


def _record(conn, url, rel_path, content_type, size, status, now):
    conn.execute(
        "INSERT INTO shot_files(source_url, rel_path, content_type, bytes,"
        " status, fetched_at, accessed_at) VALUES(?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(source_url) DO UPDATE SET"
        " rel_path=excluded.rel_path, content_type=excluded.content_type,"
        " bytes=excluded.bytes, status=excluded.status,"
        " fetched_at=excluded.fetched_at, accessed_at=excluded.accessed_at",
        (url, rel_path, content_type, size, status, now, now),
    )


def _trim(conn, plugin_dir, budget):
    """Drop least recently used shots until the pool is under budget."""
    total = conn.execute(
        "SELECT COALESCE(SUM(bytes), 0) FROM shot_files WHERE status='ok'"
    ).fetchone()[0] or 0
    if total <= budget:
        return 0
    target = int(budget * 0.9)
    removed = 0
    for url, rel_path, size in conn.execute(
        "SELECT source_url, rel_path, bytes FROM shot_files"
        " WHERE status='ok' ORDER BY accessed_at ASC"
    ).fetchall():
        if total <= target:
            break
        if rel_path:
            try:
                os.remove(_file(plugin_dir, rel_path))
            except OSError:
                pass
        conn.execute("DELETE FROM shot_files WHERE source_url=?", (url,))
        total -= size
        removed += 1
    return removed


def ensure(conn, payload, plugin_dir):
    """Localizes the URLs; the answer is `{files, errors, evicted}`."""
    if not plugin_dir:
        return {"files": {}, "errors": {}, "evicted": 0}
    assets = image_service.asset_root(plugin_dir)
    urls = payload.get("urls")
    urls = urls if isinstance(urls, list) else []
    limit = payload.get("limit")
    if not isinstance(limit, int) or limit <= 0:
        limit = SHOT_BATCH
    limit = min(limit, 20)
    now = db.now_ms()
    force = payload.get("force") is True
    files = {}
    errors = {}
    missing = []
    for raw in urls[:limit]:
        url = raw.strip() if isinstance(raw, str) else ""
        if not url.startswith(("http://", "https://")):
            continue
        if url in files or url in errors:
            continue
        row = conn.execute(
            "SELECT rel_path, status, fetched_at FROM shot_files"
            " WHERE source_url=?",
            (url,),
        ).fetchone()
        if row:
            rel_path, status, fetched_at = row
            if (
                status == "ok"
                and rel_path
                and os.path.exists(_file(plugin_dir, rel_path))
            ):
                conn.execute(
                    "UPDATE shot_files SET accessed_at=? WHERE source_url=?",
                    (now, url),
                )
                files[url] = rel_path
                continue
            if (
                status != "ok"
                and not force
                and now - (fetched_at or 0) < ERROR_TTL_MS
            ):
                errors[url] = status
                continue
            if status == "ok" and rel_path:
                # The file is gone (a plugin update or a manual delete): give
                # the row another chance instead of serving a dead path.
                conn.execute(
                    "DELETE FROM shot_files WHERE source_url=?", (url,)
                )
        missing.append(url)

    if missing:
        headers = {
            url: scrapers.image_headers(plugin_dir, url) for url in missing
        }
        with concurrent.futures.ThreadPoolExecutor(
            max_workers=SHOT_WORKERS
        ) as pool:
            futures = {
                url: pool.submit(
                    image_service.image_fetch,
                    url,
                    headers[url],
                    SHOT_MAX_BYTES,
                )
                for url in missing
            }
            for url in missing:
                try:
                    data, content_type, ext = futures[url].result()
                except Exception as exc:
                    message = str(exc)[:200] or "fetch failed"
                    _record(conn, url, "", "", 0, "error", now)
                    errors[url] = message
                    continue
                name = (
                    hashlib.sha1(url.encode("utf-8")).hexdigest()
                    + "."
                    + ext
                )
                rel_path = "cache/shots/" + name
                target = _file(plugin_dir, rel_path)
                os.makedirs(os.path.dirname(target), exist_ok=True)
                temp = target + ".tmp-" + str(os.getpid())
                with open(temp, "wb") as handle:
                    handle.write(data)
                os.replace(temp, target)
                _record(
                    conn, url, rel_path, content_type, len(data), "ok", now
                )
                files[url] = rel_path

    conn.commit()
    evicted = _trim(conn, plugin_dir, _budget(payload))
    conn.commit()
    return {"files": files, "errors": errors, "evicted": evicted}


def stats(conn, budget_mb=None):
    """The pool as the settings page draws it."""
    try:
        mb = int(budget_mb)
    except (TypeError, ValueError):
        mb = DEFAULT_CACHE_MB
    budget = max(16, mb) * 1024 * 1024
    now = db.now_ms()
    since = now - 24 * 60 * 60 * 1000
    files, used = conn.execute(
        "SELECT COUNT(*), COALESCE(SUM(bytes), 0) FROM shot_files"
        " WHERE status='ok'"
    ).fetchone()
    failed = conn.execute(
        "SELECT COUNT(*) FROM shot_files WHERE status <> 'ok'"
    ).fetchone()[0] or 0
    fetched, fetched_bytes = conn.execute(
        "SELECT COUNT(*), COALESCE(SUM(bytes), 0) FROM shot_files"
        " WHERE fetched_at >= ?",
        (since,),
    ).fetchone()
    accessed = conn.execute(
        "SELECT COUNT(*) FROM shot_files"
        " WHERE status='ok' AND accessed_at >= ?",
        (since,),
    ).fetchone()[0] or 0
    oldest = conn.execute(
        "SELECT MIN(accessed_at) FROM shot_files WHERE status='ok'"
    ).fetchone()[0]
    newest = conn.execute(
        "SELECT MAX(fetched_at) FROM shot_files"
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
    """Deletes every shot file and ledger row; returns the row count."""
    rows = conn.execute(
        "SELECT rel_path FROM shot_files"
    ).fetchall()
    removed = 0
    for (rel_path,) in rows:
        if rel_path and plugin_dir:
            try:
                os.remove(_file(plugin_dir, rel_path))
                removed += 1
            except OSError:
                pass
    conn.execute("DELETE FROM shot_files")
    conn.commit()
    return len(rows)
