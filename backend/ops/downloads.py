"""The download ledger, as the pages read it.

`downloads.list` is one local read — it never talks to a downloader; the
heartbeat is what refreshes the rows. `downloads.clear` is the reader's
"stop tracking", which also lifts the scene's lock.
"""

from ..store import catalog, downloads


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


def clear_row(conn, payload, _plugin_dir=None):
    payload = payload if isinstance(payload, dict) else {}
    scene_key = str(payload.get("scene_key") or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    return {"removed": downloads.clear(conn, scene_key)}
