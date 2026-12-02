"""The performers page's lists, aggregated and paged on the store side.

`performers.list` answers one window of one list. The browser sends the page,
the sort and the search; the aggregation over stored scenes, the scene filters
and the ordering happen here, so the page draws whatever it is given.

`mode=local` is the subscription feed's performer list: the performers the
reader follows that have new works in the recent window. The ranking
(`hot`) and the catalog (`cached`) lists follow the same shape once they move
here; until then they are their own ops.
"""

import re

from ..core import settings as settings_service
from ..store import fields

# Stash builds image URLs from the host the plugin called it on, which is the
# plugin process's loopback; the browser needs the same path on its own host.
_ABSOLUTE_URL = re.compile(r"^https?://[^/]+(/.*)$")

DEFAULT_LIMIT = 40
MAX_LIMIT = 500
DEFAULT_RECENT_DAYS = 30


def _positive_int(value, default):
    try:
        number = int(str(value or "").strip())
    except (TypeError, ValueError):
        return default
    return number if number > 0 else default


def _image_path(value):
    """A performer image as the browser can load it.

    The library's `image_path` is absolute in the host the plugin called
    Stash on — the plugin process's loopback — and that address is not the
    browser's. The path is the same on any host, so the absolute prefix goes.
    """
    text = str(value or "").strip()
    if not text:
        return None
    match = _ABSOLUTE_URL.match(text)
    return match.group(1) if match else text


def _window(payload):
    limit = payload.get("limit", DEFAULT_LIMIT)
    if not isinstance(limit, int) or limit <= 0:
        limit = DEFAULT_LIMIT
    limit = min(limit, MAX_LIMIT)
    offset = payload.get("offset", 0)
    if not isinstance(offset, int) or offset < 0:
        offset = 0
    return offset, limit


def _scene_payload(payload, endpoint, cutoff):
    """The scene conditions a mode's aggregation runs with."""
    scene = {
        "endpoint": endpoint,
        "released_only": payload.get("include_upcoming") is not True,
    }
    if cutoff:
        scene["since"] = cutoff
    for key in ("only_wanted", "only_ignored", "exclude_wanted", "include_ignored"):
        if payload.get(key) is True:
            scene[key] = True
    return scene


def _ordered(rows, sort, direction):
    """The rows in the order the toolbar asked for."""
    sort = str(sort or "").strip().lower()
    if sort not in ("", "name", "scenes", "newest"):
        sort = ""
    direction = str(direction or "").strip().lower()
    if direction not in ("asc", "desc"):
        direction = "asc" if sort == "name" else "desc"
    reverse = direction == "desc"
    # A stable tiebreak keeps paging deterministic; the name is unique enough
    # within one source and is the list's own secondary order.
    if sort == "name":
        rows.sort(key=lambda row: (row["name"].casefold(), row["id"]), reverse=reverse)
    elif sort == "scenes":
        rows.sort(key=lambda row: (row["scene_count"], row["id"]), reverse=reverse)
    elif sort == "newest":
        rows.sort(key=lambda row: (row["newest"], row["id"]), reverse=reverse)
    else:
        rows.sort(
            key=lambda row: (row["scene_count"], row["newest"], row["id"]),
            reverse=reverse,
        )
    return rows


def _local(conn, payload, plugin_dir, stash):
    """Subscribed performers with new works in the recent window."""
    from ..services import subscriptions as subscriptions_service
    from ..store import catalog
    from . import entities, owned

    endpoint = fields.part(payload, "endpoint")
    config = stash.config() if hasattr(stash, "config") else {}
    days = _positive_int(config.get("recentDays"), DEFAULT_RECENT_DAYS)
    cutoff = settings_service.cutoff_date(days)

    subscribed = [
        row
        for row in subscriptions_service.subscribed(stash, kind="performer")
        if row.get("endpoint") == endpoint
    ]
    if not subscribed:
        return []

    boxes = _boxes(payload, stash)
    # The scene filters read the ownership mirror ("missing") and the entity
    # states (ignored entities); refresh both before the aggregation, the way
    # the subscribed feed's own read does.
    owned.refresh(conn, {"boxes": boxes}, plugin_dir, stash=stash)
    entities.refresh(conn, {}, plugin_dir, stash=stash)

    if not cutoff:
        # A window of "everything" is not what the setting means; the feed's
        # cutoff is always a date.
        cutoff = settings_service.cutoff_date(DEFAULT_RECENT_DAYS)
    scene = _scene_payload(payload, endpoint, cutoff)
    scene["missing_only"] = True
    clauses, params = catalog.scene_filter(scene)
    ids = sorted({row["stash_id"] for row in subscribed})
    marks = ",".join("?" for _ in ids)
    clauses.append("sp.box_performer_id IN ({})".format(marks))
    params.extend(ids)
    rows = conn.execute(
        "SELECT sp.box_performer_id, COUNT(DISTINCT sp.box_scene_id),"
        " MAX(s.release_date)"
        " FROM scenes s"
        " JOIN scene_performers sp"
        "   ON sp.endpoint = s.endpoint"
        "  AND sp.box_scene_id = s.box_scene_id"
        " WHERE " + " AND ".join(clauses) +
        " GROUP BY sp.box_performer_id",
        params,
    ).fetchall()
    groups = {
        row[0]: {"scene_count": int(row[1]), "newest": row[2] or ""}
        for row in rows
    }

    query = str(payload.get("q") or "").strip().casefold()
    performers = []
    for row in subscribed:
        group = groups.get(row["stash_id"])
        if group is None:
            continue
        name = row.get("name") or ""
        if query and query not in name.casefold():
            continue
        performers.append(
            {
                "id": row["stash_id"],
                "local_id": row.get("local_id") or "",
                "name": name,
                "image": _image_path(row.get("image")),
                "favorite": row.get("favorite") is True,
                "gender": row.get("gender") or None,
                "birth_date": row.get("birth_date") or None,
                "country": row.get("country") or None,
                # The card's number here is the new works, not the lifetime
                # count: that is what this list is about.
                "scene_count": group["scene_count"],
                "image_count": int(row.get("image_count") or 0),
                "newest": group["newest"],
                "state": "subscribed",
                "in_library": True,
            }
        )
    return performers


def _boxes(payload, stash):
    """The configured boxes as `owned.refresh` wants them."""
    from ..services import sources

    try:
        boxes = sources.boxes_from(payload, stash)
    except Exception:  # noqa: BLE001 - no boxes only means no ownership read
        return []
    return [
        {"endpoint": endpoint, "api_key": box.get("api_key", "")}
        for endpoint, box in boxes.items()
    ]


def list_performers(conn, payload, plugin_dir=None, stash=None):
    """One page of one performer list.

    Answers `{endpoint, mode, performers, total, offset, limit}`; the rows are
    the list's natural rows and the page slices them after ordering, so the
    caller never sorts or filters.
    """
    payload = payload if isinstance(payload, dict) else {}
    mode = str(payload.get("mode") or "local").strip().lower()
    if mode != "local":
        raise ValueError(
            "performers.list does not know mode {!r}".format(mode)
        )
    if stash is None:
        raise ValueError("performers.list needs a Stash connection")
    offset, limit = _window(payload)
    rows = _local(conn, payload, plugin_dir, stash)
    rows = _ordered(rows, payload.get("sort"), payload.get("direction"))
    total = len(rows)
    return {
        "endpoint": fields.part(payload, "endpoint"),
        "mode": mode,
        "performers": rows[offset:offset + limit],
        "total": total,
        "offset": offset,
        "limit": limit,
    }
