"""Database maintenance for the settings page.

Two questions and one operation. The questions are what the file holds
(size, pages, whether SQLite still considers it sound) and whether the
volume has room to reclaim the free pages. The
operation is `VACUUM` (reclaim the space deleted rows left) — the only one
that needs a button: analyze now runs after the sync's bulk write, and WAL
checkpoints are SQLite's own job.

`db.clear` is the destructive half: the request log, the image cache, one
source's catalog, or everything. The request log prunes itself at seven days
(`store/requests.py`), so clearing it is the only manual action it needs — for
a clean slate before a measured run, or to drop the recorded URLs. Deleting rows does not shrink the file, so the
page offers VACUUM beside them; and a reader record (`decisions`) is never part
of a catalog clear — those keys survive a re-sync and losing them is losing the
reader's work.
"""

import os
import shutil

from ..store import db, schema, shot_cache, trailers

# A catalog clear takes the rows a source's lists are built from. Profiles
# (`box_performers` and friends) are kept: they cost a source request to fetch
# and are not part of the catalog's row count.
CATALOG_TABLES = ("scenes", "scene_performers", "scene_tags", "trend", "stream_state")


def _bytes(path):
    try:
        return int(os.path.getsize(path))
    except OSError:
        return 0


def stats(conn, payload, _plugin_dir=None):
    """`db.stats` — the file, its pages and its health."""
    payload = payload if isinstance(payload, dict) else {}
    del payload
    path = db.db_path(_plugin_dir)
    page_size = int(conn.execute("PRAGMA page_size").fetchone()[0] or 0)
    page_count = int(conn.execute("PRAGMA page_count").fetchone()[0] or 0)
    free_pages = int(conn.execute("PRAGMA freelist_count").fetchone()[0] or 0)
    journal = str(conn.execute("PRAGMA journal_mode").fetchone()[0] or "")
    check = [str(row[0]) for row in conn.execute("PRAGMA quick_check").fetchall()]
    # The file's own migration mark, not the code's constant: a database whose
    # `user_version` lags means an upgrade did not finish, and `quick_check`
    # would still call it sound.
    version = int(conn.execute("PRAGMA user_version").fetchone()[0] or 0)
    disk_free = 0
    try:
        disk_free = int(shutil.disk_usage(_plugin_dir).free)
    except OSError:
        pass
    return {
        "file_bytes": _bytes(path),
        "wal_bytes": _bytes(path + "-wal"),
        "page_count": page_count,
        # Deleted rows free pages inside the file; only VACUUM returns them to
        # the filesystem. Both numbers are shown so the gain is predictable.
        "free_bytes": free_pages * page_size,
        "journal_mode": journal,
        "quick_check": check,
        "healthy": check == ["ok"],
        "schema_version": version,
        "schema_expected": schema.SCHEMA_VERSION,
        "schema_ok": version == schema.SCHEMA_VERSION,
        "disk_free_bytes": disk_free,
    }


def maintenance(conn, payload, plugin_dir=None):
    """`db.maintenance` — optimize, checkpoint or vacuum."""
    payload = payload if isinstance(payload, dict) else {}
    action = str(payload.get("action") or "").strip().lower()
    path = db.db_path(plugin_dir)
    before = _bytes(path)

    # The page offers one action: compaction. Analyze runs itself after the
    # sync's bulk write (`store/catalog.py`) and WAL checkpoints are SQLite's
    # own job, so neither needs a button.
    if action != "vacuum":
        raise ValueError("unknown maintenance action: {}".format(action))
    # VACUUM refuses to run inside a transaction; the connection may hold one
    # from an earlier write on this op. The rebuild travels through the
    # write-ahead log; folding it back before measuring makes the returned
    # sizes the ones on disk rather than numbers waiting for a checkpoint.
    conn.commit()
    conn.execute("VACUUM")
    conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    conn.commit()
    return {
        "action": action,
        "before_bytes": before,
        "after_bytes": _bytes(path),
        "wal_bytes": _bytes(path + "-wal"),
    }


def _remove_ledger_files(conn, table, plugin_dir):
    """Delete the files one ledger points at; the caller deletes its rows."""
    if not plugin_dir:
        return 0
    removed = 0
    for (rel_path,) in conn.execute(
        "SELECT rel_path FROM {}".format(table)
    ).fetchall():
        if not rel_path:
            continue
        try:
            os.remove(os.path.join(plugin_dir, "assets", rel_path))
            removed += 1
        except OSError:
            pass
    return removed


def _remove_cache_files(plugin_dir):
    """Delete the cached image files under `assets/cache/`; returns a count."""
    if not plugin_dir:
        return 0
    root = os.path.join(plugin_dir, "assets", "cache")
    removed = 0
    for dirpath, _dirnames, filenames in os.walk(root):
        for name in filenames:
            try:
                os.remove(os.path.join(dirpath, name))
                removed += 1
            except OSError:
                pass
    return removed


def clear(conn, payload, plugin_dir=None):
    """`db.clear` — the destructive operations, each with its own scope.

    `all` needs the confirmation word, because it drops the reader's decisions
    too — the one thing here that cannot be fetched again.
    """
    payload = payload if isinstance(payload, dict) else {}
    what = str(payload.get("what") or "").strip().lower()
    removed = 0

    if what == "requests":
        removed = conn.execute("DELETE FROM box_requests").rowcount
        conn.commit()
    elif what == "images":
        removed = _remove_ledger_files(conn, "image_files", plugin_dir)
        conn.execute("DELETE FROM image_files")
        conn.commit()
    elif what == "shots":
        removed = shot_cache.clear(conn, plugin_dir)
    elif what == "trailers":
        removed = trailers.clear(conn, plugin_dir)
    elif what == "catalog":
        endpoint = str(payload.get("endpoint") or "").strip().lower()
        for table in CATALOG_TABLES:
            if endpoint:
                cursor = conn.execute(
                    "DELETE FROM {} WHERE endpoint = ?".format(table),
                    (endpoint,),
                )
            else:
                cursor = conn.execute("DELETE FROM {}".format(table))
            removed += max(0, cursor.rowcount)
        conn.commit()
    elif what == "all":
        if str(payload.get("confirm") or "").strip() != "RESET":
            raise ValueError("a full reset needs the confirmation word")
        schema.reset(conn)
        _remove_cache_files(plugin_dir)
        removed = -1
    else:
        raise ValueError("unknown clear target: {}".format(what))

    return {"what": what, "removed": removed}
