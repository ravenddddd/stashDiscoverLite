"""The download ledger, as the pages read it.

`downloads.list` is one local read — it never talks to a downloader; the
heartbeat is what refreshes the rows. `downloads.clear` is the reader's
"stop tracking", which also lifts the scene's lock.
"""

from ..services import downloads_poll
from ..store import catalog, db, downloads


def _cover(conn, scene_key, plugin_dir):
    """The scene's cover from the catalog: (url, cached file path).

    A row whose scene the catalog no longer holds — removed, or never stored —
    simply has no cover, and the page draws its placeholder.
    """
    endpoint, _, scene_id = str(scene_key or "").rpartition(":")
    if not endpoint or not scene_id:
        return "", ""
    card = catalog.card(conn, endpoint, scene_id, plugin_dir)
    if not card:
        return "", ""
    images = card.get("images") or []
    return (images[0] if images else ""), str(card.get("cover_local") or "")


def list_rows(conn, payload, plugin_dir=None):
    payload = payload if isinstance(payload, dict) else {}
    scene_keys = payload.get("scene_keys")
    if not isinstance(scene_keys, list):
        scene_keys = None
    rows = downloads.listing(conn, scene_keys)
    for row in rows:
        cover, local = _cover(conn, row.get("scene_key"), plugin_dir)
        row["cover"] = cover
        row["cover_local"] = local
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


def reset_import(conn, payload, _plugin_dir=None):
    """Hands a stuck `importing` row back without waiting for the heartbeat.

    A task the reader canceled in Stash's queue never reaches the code that
    writes its row, and the heartbeat's own recovery waits out the scan's
    timeout. Pressing reset drops the row to "done, needs a look", where the
    manual import is offered again.
    """
    payload = payload if isinstance(payload, dict) else {}
    scene_key = str(payload.get("scene_key") or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    row = downloads.get(conn, scene_key)
    if row is None:
        raise ValueError("no such download")
    if row["status"] != "importing":
        return {"reset": False, "status": row["status"]}
    downloads.update(
        conn,
        scene_key,
        {
            "status": "done",
            "error": "import stopped",
            "checked_at": db.now_ms(),
        },
    )
    return {"reset": True, "row": downloads.get(conn, scene_key)}


def clear_row(conn, payload, _plugin_dir=None):
    payload = payload if isinstance(payload, dict) else {}
    scene_key = str(payload.get("scene_key") or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    return {"removed": downloads.clear(conn, scene_key)}
