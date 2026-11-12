"""The image cache ledger: which URL has a file, and what to evict.

Covers, performer photos and studio logos are written under assets/cache and
served by
Stash's own plugin-asset route, so the browser never requests the box CDN.
Files are content-addressed by source URL; this module keeps the ledger that
the budget, the failure backoff and the reconcile sweep work from.
"""

import concurrent.futures
import hashlib
import os

from ..services import images as image_service
from ..services import scrapers
from . import db

IMAGE_BATCH = 6
IMAGE_WORKERS = 4
# The cap is a plugin setting (`imageCacheMb`); this is the default when the
# caller does not pass one.
DEFAULT_CACHE_MB = 512
IMAGE_ERROR_TTL_MS = 3600 * 1000


def _budget(payload):
    value = payload.get("cache_mb")
    try:
        mb = int(value)
    except (TypeError, ValueError):
        mb = DEFAULT_CACHE_MB
    return max(16, mb) * 1024 * 1024


def _record(conn, url, rel_path, content_type, size, status, now):
    conn.execute(
        "INSERT INTO image_files"
        "(source_url, rel_path, content_type, bytes, status, fetched_at,"
        " accessed_at)"
        " VALUES(?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(source_url) DO UPDATE SET"
        " rel_path=excluded.rel_path, content_type=excluded.content_type,"
        " bytes=excluded.bytes, status=excluded.status,"
        " fetched_at=excluded.fetched_at, accessed_at=excluded.accessed_at",
        (url, rel_path, content_type, size, status, now, now),
    )


def _trim(conn, root, budget):
    """Drop least-recently-used files until the cache is back under budget."""
    total = conn.execute(
        "SELECT COALESCE(SUM(bytes), 0) FROM image_files WHERE status='ok'"
    ).fetchone()[0] or 0
    if total <= budget:
        return 0
    target = int(budget * 0.9)
    removed = 0
    for url, rel_path, size in conn.execute(
        "SELECT source_url, rel_path, bytes FROM image_files"
        " WHERE status='ok' ORDER BY accessed_at ASC"
    ).fetchall():
        if total <= target:
            break
        if rel_path:
            try:
                os.remove(os.path.join(root, rel_path))
            except OSError:
                pass
        conn.execute("DELETE FROM image_files WHERE source_url=?", (url,))
        total -= size
        removed += 1
    return removed


_MISSING_SQL = (
    "SELECT cover_url FROM ("
    " SELECT s.cover_url AS cover_url FROM scenes s"
    " WHERE s.cover_url != '' AND NOT EXISTS ("
    "   SELECT 1 FROM image_files f WHERE f.source_url = s.cover_url"
    "   AND (f.status = 'ok' OR f.fetched_at > ?))"
    " UNION"
    " SELECT bp.image AS cover_url FROM box_performers bp"
    " WHERE bp.image != '' AND NOT EXISTS ("
    "   SELECT 1 FROM image_files f WHERE f.source_url = bp.image"
    "   AND (f.status = 'ok' OR f.fetched_at > ?))"
    " UNION"
    " SELECT bs.image AS cover_url FROM box_studios bs"
    " WHERE bs.image != '' AND NOT EXISTS ("
    "   SELECT 1 FROM image_files f WHERE f.source_url = bs.image"
    "   AND (f.status = 'ok' OR f.fetched_at > ?))"
    ")"
)


def _missing_urls(conn, limit, now):
    """URLs with no file and no recent failure, capped at `limit`."""
    rows = conn.execute(
        _MISSING_SQL + " LIMIT ?",
        (
            now - IMAGE_ERROR_TTL_MS,
            now - IMAGE_ERROR_TTL_MS,
            now - IMAGE_ERROR_TTL_MS,
            limit,
        ),
    ).fetchall()
    return [row[0] for row in rows if row[0]]


def _missing_count(conn, now):
    row = conn.execute(
        "SELECT COUNT(*) FROM (" + _MISSING_SQL + ")",
        (
            now - IMAGE_ERROR_TTL_MS,
            now - IMAGE_ERROR_TTL_MS,
            now - IMAGE_ERROR_TTL_MS,
        ),
    ).fetchone()
    return row[0] or 0


def missing_count(conn, now=None):
    """How many catalog URLs have no cached file (the prefetch backlog)."""
    return _missing_count(conn, db.now_ms() if now is None else now)


def ensure(conn, payload, plugin_dir):
    # The reader switched the cache off: nothing may be written, even if a
    # caller missed the page's own check. Existing files keep being served by
    # the ledger; clearing them is a separate, explicit action.
    if payload.get("enabled") is False:
        return {"files": {}, "errors": {}, "evicted": 0, "disabled": True}
    root = image_service.asset_root(plugin_dir)
    urls = payload.get("urls")
    urls = urls if isinstance(urls, list) else []
    now = db.now_ms()
    missing_mode = payload.get("missing") is True
    limit = payload.get("limit")
    if not isinstance(limit, int) or limit <= 0:
        limit = IMAGE_BATCH
    limit = min(limit, 20)
    if missing_mode:
        urls = _missing_urls(conn, limit, now)
    files = {}
    errors = {}
    missing = []
    for raw in urls[:limit]:
        url = raw.strip() if isinstance(raw, str) else ""
        if not url.startswith(("http://", "https://")):
            continue
        if url in files or url in errors or any(
            item[0] == url for item in missing
        ):
            continue
        row = conn.execute(
            "SELECT rel_path, status, fetched_at FROM image_files"
            " WHERE source_url=?",
            (url,),
        ).fetchone()
        if row:
            rel_path, status, fetched_at = row
            if (
                status == "ok"
                and rel_path
                and os.path.exists(os.path.join(root, rel_path))
            ):
                conn.execute(
                    "UPDATE image_files SET accessed_at=? WHERE source_url=?",
                    (now, url),
                )
                files[url] = rel_path
                continue
            if status != "ok" and now - (fetched_at or 0) < IMAGE_ERROR_TTL_MS:
                errors[url] = status
                continue
        missing.append((url, None))

    # The box CDN answers slowly from the Stash host (the route may be a
    # proxy), so fetch the batch in parallel; the database stays on the main
    # thread. Sequential fetching made eight covers take over a minute.
    if missing:
        # A rule's image host may want a Referer the browser cannot send; the
        # rules are read once, not per worker.
        headers = {
            url: scrapers.image_headers(plugin_dir or "", url)
            for url, _ in missing
        }
        with concurrent.futures.ThreadPoolExecutor(
            max_workers=IMAGE_WORKERS
        ) as pool:
            futures = {
                url: pool.submit(image_service.image_fetch, url, headers[url])
                for url, _ in missing
            }
            for url, _ in missing:
                try:
                    data, content_type, ext = futures[url].result()
                except Exception as exc:
                    message = str(exc)[:200] or "fetch failed"
                    _record(conn, url, "", "", 0, "error", now)
                    errors[url] = message
                    continue
                name = hashlib.sha1(url.encode("utf-8")).hexdigest() + "." + ext
                rel_path = "cache/" + name
                target = os.path.join(root, "cache", name)
                temp = target + ".tmp-" + str(os.getpid())
                with open(temp, "wb") as handle:
                    handle.write(data)
                os.replace(temp, target)
                _record(conn, url, rel_path, content_type, len(data), "ok", now)
                files[url] = rel_path

    conn.commit()
    evicted = _trim(conn, root, _budget(payload))
    conn.commit()
    result = {"files": files, "errors": errors, "evicted": evicted}
    if missing_mode:
        result["remaining"] = _missing_count(conn, db.now_ms())
    return result


def reconcile(conn, _payload=None, plugin_dir=None):
    """Drop ledger rows whose file is gone and files nothing references."""
    root = image_service.asset_root(plugin_dir)
    keep = set()
    removed_rows = 0
    for url, rel_path in conn.execute(
        "SELECT source_url, rel_path FROM image_files WHERE status='ok'"
    ).fetchall():
        if rel_path and os.path.exists(os.path.join(root, rel_path)):
            keep.add(os.path.basename(rel_path))
        else:
            conn.execute("DELETE FROM image_files WHERE source_url=?", (url,))
            removed_rows += 1
    removed_files = 0
    cache_dir = os.path.join(root, "cache")
    try:
        for entry in os.listdir(cache_dir):
            if entry in keep:
                continue
            try:
                os.remove(os.path.join(cache_dir, entry))
                removed_files += 1
            except OSError:
                pass
    except OSError:
        pass
    conn.commit()
    return {"rows": removed_rows, "files": removed_files}
