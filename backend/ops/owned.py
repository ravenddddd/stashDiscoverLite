"""The library's ownership mirror, read from Stash's own SQLite file.

"Missing" is answered from `owned_keys`; that table is a copy of the
`scene_stash_ids` rows in Stash's database, restricted to the sources the
plugin is configured with. Stash exposes its database path through GraphQL
(`configuration.general.databasePath`), and a plugin process runs beside it on
the same host, so the copy is refreshed with one read-only ATTACH instead of
paging the GraphQL API.

The attach is read-only by construction (`mode=ro`) and only SELECTs run
against it. If the read cannot happen — no path, no permission, a Stash
upgrade that renames the table — the error is logged and the existing mirror
is left as it was: a page still answers, from the last successful copy, and
the next `Sync` retries. There is deliberately no second read path.
"""

import logging
import os

from ..services import sources
from ..store import catalog

logger = logging.getLogger("stashDiscover-ravend")

# Attach under a name of our own so a call site cannot collide with `main`.
ATTACHED = "stash_source"


def _read_links(conn, path, endpoints):
    """`<endpoint>:<stash id>` for the configured endpoints, from Stash's DB."""
    marks = ",".join("?" * len(endpoints))
    # A SQLite URI wants forward slashes even on Windows, and `mode=ro` is
    # what makes "never write Stash's database" a property of the connection.
    uri = "file:{}?mode=ro".format(path.replace("\\", "/"))
    conn.execute("ATTACH DATABASE ? AS " + ATTACHED, (uri,))
    try:
        rows = conn.execute(
            "SELECT DISTINCT lower(endpoint), lower(stash_id)"
            " FROM {}.scene_stash_ids"
            " WHERE lower(endpoint) IN ({})"
            " AND stash_id IS NOT NULL AND stash_id <> ''".format(
                ATTACHED, marks
            ),
            endpoints,
        ).fetchall()
    finally:
        try:
            conn.execute("DETACH DATABASE " + ATTACHED)
        except Exception:  # noqa: BLE001 - the read already has its answer
            pass
    return sorted(
        "{}:{}".format(endpoint, stash_id)
        for endpoint, stash_id in rows
        if endpoint and stash_id
    )


def refresh(conn, payload=None, _plugin_dir=None, stash=None):
    """Rebuild the mirror from Stash's scene links.

    Returns `{"refreshed", "changed", "count"}`. `changed` is true when the
    mirror actually moved; nothing else observes it, it is there for tests and
    the console.
    """
    payload = payload if isinstance(payload, dict) else {}
    if stash is None:
        return {"refreshed": False, "changed": False, "count": 0}
    try:
        endpoints = sorted(sources.boxes_from(payload, stash))
    except ValueError:
        endpoints = []
    if not endpoints:
        # No source is configured: there is nothing to own and the previous
        # mirror cannot match anything either. Leave it for the next pass.
        return {"refreshed": False, "changed": False, "count": 0}
    try:
        path = stash.database_path()
        if not path or not os.path.exists(path):
            raise RuntimeError(
                "Stash database is not reachable from the plugin: {!r}".format(
                    path
                )
            )
        keys = _read_links(conn, path, endpoints)
    except Exception as error:  # noqa: BLE001 - a read must not fail on this
        logger.warning("[SDR] ownership read failed: %s", error)
        return {"refreshed": False, "changed": False, "count": 0}
    result = catalog.refresh_owned(conn, keys)
    return {
        "refreshed": True,
        "changed": bool(result.get("added") or result.get("removed")),
        "count": int(result.get("count") or 0),
    }
