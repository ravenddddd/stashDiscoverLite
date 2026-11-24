"""The configured sources as the page should draw them.

The page used to read Stash's `stashBoxes` over its own GraphQL session, which
handed it every source's API key and left it to decide which sources this
plugin supports. The backend already knows both: the keys never leave this
process, and the capability table holds the probe's verdict. One read returns
the merged list, in the order the reader saved.

`probe: true` refreshes stale verdicts; the settings page asks for it, the
read paths (source pickers) do not, so opening the Discover page never waits
on an external source.
"""

from ..services import capabilities
from ..services import sources as source_service
from ..store import source_caps

# A probe is a tiny metadata query; it should not hold the settings page for
# the scene request timeout when a source is unreachable.
PROBE_TIMEOUT = 10


def _flag(value):
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in ("true", "1", "yes", "on")


def list_sources(conn, payload, _plugin_dir=None, stash=None):
    """Every configured box: name, order, enabled, and the probe's verdict.

    No API key is in the answer. An unsupported box is returned (the settings
    page shows why it is off) but never enabled.
    """
    config = stash.config() if stash is not None else {}
    boxes = source_service.boxes_from({}, stash)
    states = source_service.source_states(config, boxes)
    if _flag((payload or {}).get("probe")):
        for endpoint in source_service.ordered_endpoints(config, boxes):
            capabilities.ensure(
                conn, endpoint, boxes[endpoint], timeout=PROBE_TIMEOUT
            )
    rows = []
    for endpoint in source_service.ordered_endpoints(config, boxes):
        listed, enabled = states[endpoint]
        cap = source_caps.get(conn, endpoint) or {}
        status = str(cap.get("status") or "unknown")
        if status == capabilities.UNSUPPORTED:
            enabled = False
        rows.append({
            "endpoint": endpoint,
            "name": boxes[endpoint].get("name") or "",
            "listed": listed,
            "enabled": enabled,
            "status": status,
            "version": str(cap.get("version") or ""),
            "build_type": str(cap.get("build_type") or ""),
            "detail": str(cap.get("detail") or ""),
        })
    return {"boxes": rows}
