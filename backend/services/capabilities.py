"""Whether each configured source speaks stash-box, and how that is known.

Every stash-box implementation answers `{version{version build_type}}`: the
field is in the server's schema, and StashDB, JavStash and FansDB all return
it. ThePornDB does not — its `Query` has no `version` and no `getConfig`, and
its `Site` carries only id and name — which matches the other differences
that break the shared scene query (no `Site.icon`; string inputs where
stash-box takes criteria). One cheap query tells the two apart.

Only a GraphQL validation error means "not a stash-box". An auth failure or a
network error is a failed probe, not a verdict: the source stays usable so the
walk reports the real problem, instead of a temporary outage silently dropping
a subscription.
"""

from ..store import db, source_caps
from . import box as box_service
from . import sources

SUPPORTED = "ok"
UNSUPPORTED = "unsupported"
ERROR = "error"

VERSION_QUERY = "query{version{version build_type}}"

# A verdict is cheap to keep for a week. A failed probe is retried sooner, so
# the next pass does not wait a week to notice a transient outage ended.
TTL_MS = 7 * 24 * 60 * 60 * 1000
ERROR_TTL_MS = 60 * 60 * 1000


def probe(box, timeout=box_service.DEFAULT_TIMEOUT):
    """Ask one source whether it is a stash-box."""
    try:
        data = box_service.query(
            box, VERSION_QUERY, timeout=timeout, op="version"
        )
    except box_service.BoxError as error:
        status = UNSUPPORTED if error.kind == "graphql" else ERROR
        return {
            "status": status,
            "version": "",
            "build_type": "",
            "detail": "{}: {}".format(error.kind, error.message),
        }
    version = data.get("version")
    version_text = ""
    build_type = ""
    if isinstance(version, dict):
        version_text = str(version.get("version") or "").strip()
        build_type = str(version.get("build_type") or "").strip()
    if not version_text:
        # The field exists in a stash-box schema and is non-null. An answer
        # without it is not one this plugin can use.
        return {
            "status": UNSUPPORTED,
            "version": "",
            "build_type": "",
            "detail": "the version query answered without a version",
        }
    return {
        "status": SUPPORTED,
        "version": version_text,
        "build_type": build_type,
        "detail": "",
    }


def _fresh(row, now):
    if not row:
        return False
    ttl = ERROR_TTL_MS if row["status"] == ERROR else TTL_MS
    return now - int(row["probed_at"] or 0) < ttl


def ensure(conn, endpoint, box, now=None, timeout=box_service.DEFAULT_TIMEOUT):
    """The cached capability row, probing when it is missing or stale."""
    now = db.now_ms() if now is None else now
    row = source_caps.get(conn, endpoint)
    if _fresh(row, now):
        return row
    source_caps.put(conn, endpoint, now=now, **probe(box, timeout=timeout))
    return source_caps.get(conn, endpoint)


def usable_endpoints(conn, cfg, boxes, now=None):
    """The enabled endpoints that look like stash-box.

    The reader's own switches decide first (`sources.enabled_endpoints`); the
    probe only removes an endpoint that definitively is not a stash-box. A
    failed probe stays in the set: the walk surfaces the real error and the
    group keeps its due clock.
    """
    enabled = sources.enabled_endpoints(cfg, boxes)
    out = set()
    for endpoint in sorted(enabled):
        row = ensure(conn, endpoint, boxes[endpoint], now=now)
        if row is not None and row["status"] != UNSUPPORTED:
            out.add(endpoint)
    return out
