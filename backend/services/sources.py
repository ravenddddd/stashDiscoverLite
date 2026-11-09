"""The configured sources, keyed by endpoint.

A plugin process is authenticated against Stash, so reading the source list
here means the page never hands an API key over. A payload may carry the list
instead (a test, or a caller that already resolved it).
"""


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
            "api_key": str(entry.get("api_key") or "").strip(),
        }
    return out
