"""The configured sources, keyed by endpoint.

A plugin process is authenticated against Stash, so reading the source list
here means the page never hands an API key over. A payload may carry the list
instead (a test, or a caller that already resolved it).

`enabled_endpoints` is the page's source list, read by a task that runs
without a page (`Sync`, and `Scan` from Stash's own Tasks page). Whether the
endpoint actually speaks stash-box is a separate question, answered by the
capability probe in `capabilities.py`.
"""

import json


def _stored_sources(cfg):
    """The saved `sources` list as endpoint → enabled, or None when unset.

    The setting is one JSON string (`[{endpoint, enabled}]`). A missing,
    unreadable or empty list means "never saved": the install predates the
    list, or predates the plugin's own settings page.
    """
    raw = str((cfg or {}).get("sources") or "").strip()
    if not raw:
        return None
    try:
        entries = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(entries, list):
        return None
    out = {}
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        endpoint = str(entry.get("endpoint") or "").strip().lower()
        if endpoint:
            out[endpoint] = entry.get("enabled") is not False
    return out or None


def source_states(cfg, boxes):
    """endpoint → (listed, enabled), as the settings page draws them.

    A saved list is authoritative: an endpoint it does not mention is off.
    An install that never saved a list keeps the old behavior — every
    configured box on — so adding the list to the backend does not silently
    stop an existing sync.
    """
    stored = _stored_sources(cfg)
    out = {}
    for endpoint in boxes:
        if stored is None:
            out[endpoint] = (False, True)
        else:
            listed = endpoint in stored
            out[endpoint] = (listed, listed and stored.get(endpoint) is True)
    return out


def enabled_endpoints(cfg, boxes):
    """The configured endpoints the reader switched on."""
    return {
        endpoint
        for endpoint, (_listed, enabled) in source_states(cfg, boxes).items()
        if enabled
    }


def ordered_endpoints(cfg, boxes):
    """The saved order first, then the configured boxes it does not mention."""
    stored = _stored_sources(cfg)
    if stored is None:
        return list(boxes)
    return [endpoint for endpoint in stored if endpoint in boxes] + [
        endpoint for endpoint in boxes if endpoint not in stored
    ]


def boxes_from(payload, stash):
    out = {}
    boxes = payload.get("boxes") if isinstance(payload, dict) else None
    if boxes is None and stash is not None:
        boxes = stash.stash_boxes()
    if not isinstance(boxes, list):
        raise ValueError("no configured sources")
    for entry in boxes:
        if not isinstance(entry, dict):
            continue
        endpoint = str(entry.get("endpoint") or "").strip().lower()
        if not endpoint:
            continue
        out[endpoint] = {
            "endpoint": endpoint,
            "name": str(entry.get("name") or "").strip(),
            "api_key": str(entry.get("api_key") or "").strip(),
        }
    return out
