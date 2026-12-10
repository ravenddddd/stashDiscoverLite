"""The library's performer links, mirrored from Stash's database.

A source performer is "in the library" when a local performer record carries
its stash-box id (the same link the performer page resolves); the favourite
flag is a column on that record. The performers lists ask both per row, so the
links are copied into `performer_links` by the reads that need them — the same
arrangement as `owned.py` and `entities.py`.

Only the rows that carry a source link matter: a local performer with no
stash-box id cannot match any row of any list.
"""

import logging
import os

from ..adapters import stash_db
from ..store import performer_links

logger = logging.getLogger("stashDiscoverLite")


def _rows(conn, path):
    out = []
    with stash_db.read_only(conn, path) as source:
        for local_id, favorite, endpoint, stash_id in conn.execute(
            "SELECT p.id, p.favorite, l.endpoint, l.stash_id"
            " FROM {source}.performers p"
            " JOIN {source}.performer_stash_ids l"
            "   ON l.performer_id = p.id".format(source=source)
        ):
            endpoint = str(endpoint or "").strip().lower()
            box_id = str(stash_id or "").strip().lower()
            if not endpoint or not box_id:
                continue
            out.append(
                (endpoint, box_id, str(local_id or ""), 1 if favorite else 0)
            )
    return out


def refresh(conn, _payload=None, plugin_dir=None, stash=None):
    """Rebuild `performer_links` from Stash's database."""
    if stash is None:
        return {"refreshed": False, "changed": False, "count": 0}
    try:
        path = stash.database_path()
        if not path or not os.path.exists(path):
            raise RuntimeError(
                "Stash database is not reachable from the plugin: {!r}".format(
                    path
                )
            )
        rows = _rows(conn, path)
    except Exception as error:  # noqa: BLE001 - a read must not fail on this
        logger.warning("[SDL] performer link read failed: %s", error)
        return {"refreshed": False, "changed": False, "count": 0}
    changed = performer_links.replace(conn, rows)
    return {"refreshed": True, "changed": changed, "count": len(rows)}
