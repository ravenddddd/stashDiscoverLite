"""The subscribed/ignored state of the library's entities, and its mirror.

The state is one custom field on a local performer, studio or tag:

    plugin.stashDiscoverLite.state = "subscribed" | "ignored"   (absent: neither)

One field rather than two booleans because the two are exclusive by
definition: pressing "ignore" replaces a subscription, and un-ignoring leaves
nothing behind. Stash's own UI shows custom fields on the detail panel, edits
them in the edit panel and can filter lists by them, which is the point of
keeping the state there rather than in a table only this plugin can see.

The list reads cannot afford to join Stash's database, so the state is copied
into `entity_states` on the reads that need it — the same arrangement as the
ownership mirror (`owned.py`), and refreshed at the same points. A box-only
entity has no local record and therefore no state; the ignore control is not
offered for one (an entity import would be what changes that).

The old boolean field (`...stashDiscoverLite.subscribed`) is not read any more:
the plugin has not been released, so there is no data to migrate, and a state
written by hand
in Stash's edit panel is enough for a test instance.
"""

import logging
import os

from ..adapters import stash_db
from ..store import entity_states, mirror_marks

logger = logging.getLogger("stashDiscoverLite")

STATE_FIELD = "plugin.stashDiscoverLite.state"
STATES = ("subscribed", "ignored")

# kind -> (entity table, custom-field table, stash-id table, id column)
_KINDS = (
    ("performer", "performers", "performer_custom_fields",
     "performer_stash_ids", "performer_id"),
    ("studio", "studios", "studio_custom_fields",
     "studio_stash_ids", "studio_id"),
    ("tag", "tags", "tag_custom_fields", "tag_stash_ids", "tag_id"),
)


def _rows(conn, path):
    """One row per (source, entity) that carries a state."""
    rows = []
    with stash_db.reading(conn, path) as source:
        for kind, table, fields, links, id_col in _KINDS:
            sql = (
                "SELECT e.id, e.name, cf.value, l.endpoint, l.stash_id"
                " FROM {source}.{table} e"
                " JOIN {source}.{fields} cf"
                "   ON cf.{id} = e.id AND cf.field = ?"
                " LEFT JOIN {source}.{links} l ON l.{id} = e.id"
            ).format(
                source=source, table=table, fields=fields, links=links,
                id=id_col,
            )
            for local_id, name, value, endpoint, stash_id in conn.execute(
                sql, (STATE_FIELD,)
            ):
                state = str(value or "").strip().lower()
                endpoint = str(endpoint or "").strip().lower()
                box_id = str(stash_id or "").strip().lower()
                # A value Stash's editor let through that is neither state is
                # treated as "no state", not as an error.
                if state not in STATES or not endpoint or not box_id:
                    continue
                rows.append(
                    (endpoint, kind, box_id, state, str(name or "").strip(),
                     str(local_id))
                )
    return rows


def refresh(conn, _payload=None, plugin_dir=None, stash=None):
    """Rebuild `entity_states` from Stash's database, unless it is current.

    The mark is the same one the ownership mirror keeps
    (`store/mirror_marks`): a read skips the copy when a recent rebuild saw
    the same library state, and the reads a page opens together share it.
    """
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
    except Exception as error:  # noqa: BLE001 - a read must not fail on this
        logger.warning("[SDL] entity-state read failed: %s", error)
        return {"refreshed": False, "changed": False, "count": 0}
    state = mirror_marks.signature(path)
    if not mirror_marks.begin(conn, mirror_marks.STATES, state):
        count = int(
            conn.execute("SELECT COUNT(*) FROM entity_states").fetchone()[0]
            or 0
        )
        return {"refreshed": True, "changed": False, "count": count}
    try:
        rows = _rows(conn, path)
    except Exception as error:  # noqa: BLE001 - a read must not fail on this
        mirror_marks.failed(conn, mirror_marks.STATES)
        logger.warning("[SDL] entity-state read failed: %s", error)
        return {"refreshed": False, "changed": False, "count": 0}
    changed = entity_states.replace(conn, rows)
    mirror_marks.done(conn, mirror_marks.STATES, state)
    return {"refreshed": True, "changed": changed, "count": len(rows)}


def list_states(conn, payload=None, plugin_dir=None, stash=None):
    """The states on record, refreshed first when Stash can be read.

    The refresh is the same one a list read runs: the settings page wants the
    current answer, not the last read's.
    """
    payload = payload if isinstance(payload, dict) else {}
    if stash is not None:
        refresh(conn, payload, plugin_dir, stash=stash)
    kind = str(payload.get("kind") or "").strip().lower()
    return {"entities": entity_states.listing(conn, kind or None)}
