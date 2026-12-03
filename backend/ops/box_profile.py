"""One performer's full profile, fetched when its page opens.

The catalog stores what a card needs; the extra fields (ethnicity, colours,
height, measurements, career) cost one source request per performer and are
only shown on the performer page. They are cached in the store for a week, so
opening the same page again is a local read.
"""

from ..services import box as box_service
from ..services import capabilities, sources
from ..store import db, fields, profiles


def _gated(conn, endpoint, box):
    """The cached error sentence, or "" when the source may be read."""
    cap = capabilities.ensure(conn, endpoint, box)
    if not cap or cap["status"] != capabilities.SUPPORTED:
        return capabilities.unavailable_detail(cap)
    return ""


def profile(conn, payload, _plugin_dir=None, stash=None):
    endpoint = fields.part(payload, "endpoint")
    performer_id = fields.text(payload, "performer_id").strip()
    force = payload.get("force") is True

    stored = profiles.load(conn, endpoint, performer_id)
    now = db.now_ms()
    # The cache is keyed on `profile_at` alone: a performer with none of the
    # extra fields stores an empty JSON object, and that is still a fresh
    # answer (the same rule studio()/tag() follow).
    if not force and stored["at"] and now - stored["at"] < profiles.TTL_MS:
        return {"performer": stored["performer"], "cached": True}

    boxes = sources.boxes_from(payload, stash)
    box = boxes.get(endpoint)
    if box is None:
        raise ValueError("source is not configured")
    blocked = _gated(conn, endpoint, box)
    if blocked:
        return {
            "performer": stored["performer"],
            "cached": False,
            "error": blocked,
        }
    try:
        data = box_service.performer_detail(box, performer_id)
    except box_service.BoxError as error:
        # A source failure is not a page failure: the basics still render.
        return {
            "performer": stored["performer"],
            "cached": False,
            "error": error.message,
        }
    if not isinstance(data, dict):
        return {"performer": stored["performer"], "cached": False}
    fresh = profiles.save(conn, endpoint, performer_id, data)
    return {"performer": fresh["performer"], "cached": False}


def studio(conn, payload, _plugin_dir=None, stash=None):
    """One studio's full record, fetched when its page opens.

    The cache is keyed on `profile_at` alone: a studio with no aliases, links
    or parent stores an empty JSON object, and that is still a fresh answer.
    """
    endpoint = fields.part(payload, "endpoint")
    studio_id = fields.text(payload, "studio_id").strip()
    force = payload.get("force") is True

    stored = profiles.load_studio(conn, endpoint, studio_id)
    now = db.now_ms()
    if not force and stored["at"] and now - stored["at"] < profiles.TTL_MS:
        return {"studio": stored["studio"], "cached": True}

    boxes = sources.boxes_from(payload, stash)
    box = boxes.get(endpoint)
    if box is None:
        raise ValueError("source is not configured")
    blocked = _gated(conn, endpoint, box)
    if blocked:
        return {
            "studio": stored["studio"],
            "cached": False,
            "error": blocked,
        }
    try:
        data = box_service.studio_detail(box, studio_id)
    except box_service.BoxError as error:
        # A source failure is not a page failure: the basics still render.
        return {
            "studio": stored["studio"],
            "cached": False,
            "error": error.message,
        }
    if not isinstance(data, dict):
        return {"studio": stored["studio"], "cached": False}
    fresh = profiles.save_studio(conn, endpoint, studio_id, data)
    return {"studio": fresh["studio"], "cached": False}


def tag(conn, payload, _plugin_dir=None, stash=None):
    """One tag's full record, fetched when its page opens."""
    endpoint = fields.part(payload, "endpoint")
    tag_id = fields.text(payload, "tag_id").strip()
    force = payload.get("force") is True

    stored = profiles.load_tag(conn, endpoint, tag_id)
    now = db.now_ms()
    if not force and stored["at"] and now - stored["at"] < profiles.TTL_MS:
        return {"tag": stored["tag"], "cached": True}

    boxes = sources.boxes_from(payload, stash)
    box = boxes.get(endpoint)
    if box is None:
        raise ValueError("source is not configured")
    blocked = _gated(conn, endpoint, box)
    if blocked:
        return {"tag": stored["tag"], "cached": False, "error": blocked}
    try:
        data = box_service.tag_detail(box, tag_id)
    except box_service.BoxError as error:
        # A source failure is not a page failure: the basics still render.
        return {"tag": stored["tag"], "cached": False, "error": error.message}
    if not isinstance(data, dict):
        return {"tag": stored["tag"], "cached": False}
    fresh = profiles.save_tag(conn, endpoint, tag_id, data)
    return {"tag": fresh["tag"], "cached": False}
