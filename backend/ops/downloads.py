"""The download ledger, as the pages read it.

`downloads.list` is one local read — it never talks to a downloader; the
heartbeat is what refreshes the rows. `downloads.clear` is the reader's
"stop tracking", which also lifts the scene's lock.
"""

from ..store import downloads


def list_rows(conn, payload, _plugin_dir=None):
    payload = payload if isinstance(payload, dict) else {}
    scene_keys = payload.get("scene_keys")
    if not isinstance(scene_keys, list):
        scene_keys = None
    return {"downloads": downloads.listing(conn, scene_keys)}


def clear_row(conn, payload, _plugin_dir=None):
    payload = payload if isinstance(payload, dict) else {}
    scene_key = str(payload.get("scene_key") or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    return {"removed": downloads.clear(conn, scene_key)}
