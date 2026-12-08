"""The download ledger, as the pages read it.

`downloads.list` is one local read — it never talks to a downloader; the
heartbeat is what refreshes the rows. `downloads.clear` is the reader's
"stop tracking", which also lifts the scene's lock.
"""

from ..core.errors import PluginError
from ..services import downloads_poll, importer
from ..store import catalog, db, downloads


def _cover(conn, scene_key, plugin_dir):
    """The scene's cover and title from the catalog.

    A row whose scene the catalog no longer holds — removed, or never stored —
    simply has no cover, and the page draws its placeholder.
    """
    endpoint, _, scene_id = str(scene_key or "").rpartition(":")
    if not endpoint or not scene_id:
        return "", "", ""
    card = catalog.card(conn, endpoint, scene_id, plugin_dir)
    if not card:
        return "", "", ""
    images = card.get("images") or []
    return (
        (images[0] if images else ""),
        str(card.get("cover_local") or ""),
        str(card.get("title") or ""),
    )


def list_rows(conn, payload, plugin_dir=None):
    payload = payload if isinstance(payload, dict) else {}
    scene_keys = payload.get("scene_keys")
    if not isinstance(scene_keys, list):
        scene_keys = None
    rows = downloads.listing(conn, scene_keys)
    for row in rows:
        cover, local, title = _cover(conn, row.get("scene_key"), plugin_dir)
        row["cover"] = cover
        row["cover_local"] = local
        row["scene_title"] = title
    return {"downloads": rows}


def import_now(conn, payload, plugin_dir=None):
    """Queues one row for the heartbeat's import pass.

    The import itself must not run as a Stash task (the job queue is serial,
    so a task that waits for its own scan deadlocks); it runs in the daemon,
    where the queue is free. This only marks the row and wakes the heartbeat.
    """
    payload = payload if isinstance(payload, dict) else {}
    scene_key = str(payload.get("scene_key") or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    row = downloads.get(conn, scene_key)
    if row is None:
        raise ValueError("no such download")
    if not int(row.get("import_enabled", 1) or 0):
        raise ValueError("download only")
    if row["status"] in ("downloading", "untracked"):
        raise ValueError("download is not done")
    downloads.update(
        conn,
        scene_key,
        {"status": "importing", "error": "", "checked_at": db.now_ms()},
    )
    downloads_poll.wake(plugin_dir or "")
    return {"queued": True, "status": "importing"}


def list_files(conn, payload, _plugin_dir=None, stash=None):
    """The videos a row can pick from, for the manual import dialog."""
    payload = payload if isinstance(payload, dict) else {}
    scene_key = str(payload.get("scene_key") or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    return importer.candidates(conn, stash, scene_key)


def pick_file(conn, payload, plugin_dir=None, stash=None):
    """Records the reader's file and queues the import for it."""
    payload = payload if isinstance(payload, dict) else {}
    scene_key = str(payload.get("scene_key") or "").strip()
    path = str(payload.get("path") or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    row = importer.choose_file(conn, stash, scene_key, path)
    downloads_poll.wake(plugin_dir or "")
    return {"row": row}


def refresh_row(conn, payload, plugin_dir=None, stash=None):
    """Runs the catch-up steps on a row that is already imported."""
    payload = payload if isinstance(payload, dict) else {}
    scene_key = str(payload.get("scene_key") or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    metadata = payload.get("metadata") is True
    generate = payload.get("generate") is True
    if not metadata and not generate:
        raise ValueError("nothing to do")
    row = importer.refresh(
        conn,
        stash,
        scene_key,
        metadata=metadata,
        generate=generate,
        plugin_dir=plugin_dir or "",
    )
    return {"row": row}


def clear_row(conn, payload, _plugin_dir=None):
    payload = payload if isinstance(payload, dict) else {}
    scene_key = str(payload.get("scene_key") or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    row = downloads.get(conn, scene_key)
    if row is not None and row["status"] == "importing":
        raise PluginError("downloads.actionImporting")
    return {"removed": downloads.clear(conn, scene_key)}
