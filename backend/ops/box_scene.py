"""One scene re-read from its source, for the modal's refresh button.

The modal used to fetch the detail in the browser and send it back as a
catalog row. The source call and the row mapping both live on the server now,
so the browser makes no request to a source and only receives the card row the
refresh needs.
"""

from ..services import box as box_service
from ..services import capabilities, sources
from ..services.queries import catalog_rows
from ..store import catalog


def refresh_scene(conn, payload, plugin_dir=None, stash=None):
    """Re-read one scene from its source, store it, and return its card row."""
    endpoint = str(payload.get("endpoint") or "").strip()
    if not endpoint:
        raise ValueError("box.refresh_scene needs an endpoint")
    scene_id = str(payload.get("scene_id") or "").strip()
    if not scene_id:
        raise ValueError("box.refresh_scene needs a scene id")
    api_key = str(payload.get("api_key") or "").strip()
    box = {"endpoint": endpoint.lower(), "api_key": api_key}
    if stash is not None:
        # The page no longer receives keys; an older caller may still send
        # one, and the endpoint is enough to resolve it here.
        configured = sources.boxes_from({}, stash).get(endpoint.lower())
        if configured:
            box = configured
            api_key = api_key or str(configured.get("api_key") or "").strip()

    cap = capabilities.ensure(conn, endpoint, box)
    if not cap or cap["status"] != capabilities.SUPPORTED:
        raise ValueError(
            "source is unavailable: {}".format(
                capabilities.unavailable_detail(cap)
            )
        )

    detail = box_service.scene_detail(
        {"endpoint": endpoint, "api_key": api_key}, scene_id
    )
    if not detail:
        raise ValueError("scene not found on the source")

    rows = catalog_rows({"scenes": [detail]})
    if not rows:
        raise ValueError("scene not found on the source")
    result = catalog.upsert(conn, {"endpoint": endpoint, "scenes": rows},
                            plugin_dir)
    if not result.get("upserted"):
        errors = result.get("errors") or []
        raise ValueError(errors[0] if errors else "scene was not stored")

    return {"scene": catalog.card(conn, endpoint, rows[0]["id"], plugin_dir)}
