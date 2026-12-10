"""Removing catalog rows and starting their streams over."""

from .. import fields
from .constants import BATCH


def remove(conn, payload, _plugin_dir=None):
    """Remove catalog rows (used by tests and cleanup tools).

    Two forms: an explicit `scenes` list, or one entity (`performer` or
    `studio`) — every stored scene it appears in, plus its stream state, so a
    later read starts over from the source instead of answering from rows that
    are no longer there.
    """
    endpoint = fields.part(payload, "endpoint").strip().lower()
    if not endpoint:
        raise ValueError("catalog.remove needs an endpoint")
    entity = _remove_entity(payload)
    if entity is not None:
        kind, box_id = entity
        ids = _entity_scene_ids(conn, endpoint, kind, box_id)
        removed = _remove_scenes(conn, endpoint, ids)
        stream = "entity:{}:{}".format(kind, box_id)
        with conn:
            conn.execute(
                "DELETE FROM stream_state WHERE endpoint = ? AND stream = ?",
                (endpoint, stream),
            )
        return {"removed": removed, "stream": stream}
    scenes_in = payload.get("scenes")
    if not isinstance(scenes_in, list):
        raise ValueError("catalog.remove needs a scenes list or an entity")
    ids = [str(item) for item in scenes_in if str(item)]
    return {"removed": _remove_scenes(conn, endpoint, ids)}


def _remove_entity(payload):
    """`(kind, id)` from a `performer`/`studio`/`tag` payload, or None."""
    for kind in ("performer", "studio", "tag"):
        value = payload.get(kind)
        if isinstance(value, str) and value.strip():
            return kind, value.strip()
    return None


def _entity_scene_ids(conn, endpoint, kind, box_id):
    """The scene ids one entity is stored against."""
    if kind == "studio":
        rows = conn.execute(
            "SELECT box_scene_id FROM scenes WHERE endpoint = ? AND studio_id = ?",
            (endpoint, box_id),
        )
    elif kind == "tag":
        rows = conn.execute(
            "SELECT DISTINCT box_scene_id FROM scene_tags"
            " WHERE endpoint = ? AND box_tag_id = ?",
            (endpoint, box_id),
        )
    else:
        rows = conn.execute(
            "SELECT DISTINCT box_scene_id FROM scene_performers"
            " WHERE endpoint = ? AND box_performer_id = ?",
            (endpoint, box_id),
        )
    return [row[0] for row in rows]


def _remove_scenes(conn, endpoint, ids):
    """Delete the scenes, their performer links and their ranking rows."""
    removed = 0
    with conn:
        for start in range(0, len(ids), BATCH):
            chunk = ids[start:start + BATCH]
            if not chunk:
                continue
            placeholders = ",".join("?" for _ in chunk)
            for table, column in (
                ("scene_performers", "box_scene_id"),
                ("scene_tags", "box_scene_id"),
                ("trend", "scene_id"),
                ("scenes", "box_scene_id"),
            ):
                cursor = conn.execute(
                    "DELETE FROM {} WHERE endpoint = ? AND {} IN ({})".format(
                        table, column, placeholders
                    ),
                    [endpoint] + chunk,
                )
                if table == "scenes":
                    removed += cursor.rowcount
    return removed
