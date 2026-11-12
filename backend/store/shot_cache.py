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
from .pool import Pool, asset_path

SHOT_BATCH = 20
SHOT_WORKERS = 4
DEFAULT_CACHE_MB = 512
ERROR_TTL_MS = 3600 * 1000
# A full-size still (Kink's gallery PNGs, say) is routinely over the 4 MiB
# the cover cache accepts.
SHOT_MAX_BYTES = 16 * 1024 * 1024


POOL = Pool("shot_files", DEFAULT_CACHE_MB, content_type=True)


def ensure(conn, payload, plugin_dir):
    """Localizes the URLs; the answer is `{files, errors, evicted}`."""
    if not plugin_dir:
        return {"files": {}, "errors": {}, "evicted": 0}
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
                and os.path.exists(asset_path(plugin_dir, rel_path))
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

    # The prefetch loop's `accessed_at` updates (and any stale-row delete)
    # are persisted before the network phase; a download batch can take tens
    # of seconds and must not hold the database's write lock for all of it.
    conn.commit()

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
                    POOL.record(conn, url, "", "", 0, "error", now)
                    conn.commit()
                    errors[url] = message
                    continue
                name = (
                    hashlib.sha1(url.encode("utf-8")).hexdigest()
                    + "."
                    + ext
                )
                rel_path = "cache/shots/" + name
                target = asset_path(plugin_dir, rel_path)
                os.makedirs(os.path.dirname(target), exist_ok=True)
                temp = target + ".tmp-" + str(os.getpid())
                with open(temp, "wb") as handle:
                    handle.write(data)
                os.replace(temp, target)
                POOL.record(
                    conn, url, rel_path, content_type, len(data), "ok", now
                )
                # One commit per file: the next `.result()` may wait on a
                # slow sibling, and the lock must not be held across it.
                conn.commit()
                files[url] = rel_path

    conn.commit()
    # The files answered for this batch are not the ones to evict: a single
    # still larger than the budget would otherwise be deleted and its path
    # returned anyway.
    evicted = POOL.trim(
        conn, plugin_dir, POOL.budget(payload), keep=set(files)
    )
    conn.commit()
    if files:
        live = POOL.present(conn, files.keys())
        files = {url: rel for url, rel in files.items() if url in live}
    return {"files": files, "errors": errors, "evicted": evicted}


def stats(conn, budget_mb=None):
    """The pool as the settings page draws it."""
    return POOL.stats(conn, budget_mb)


def clear(conn, plugin_dir):
    """Deletes every shot file and ledger row; returns the row count."""
    return POOL.clear(conn, plugin_dir)
