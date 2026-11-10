"""Read-only access to Stash's own SQLite file, shared by the mirrors.

Two facts come from Stash's database rather than its API: which scenes the
library owns (`owned_keys`) and which performers, studios and tags carry a
subscribed/ignored state (`entity_states`). Both are read the same way — one
read-only ATTACH, a few SELECTs, then the mirror is rebuilt in our own file.

The attach is read-only by construction (`mode=ro`) and only SELECTs run
against it. If the read cannot happen — no path, no permission, a Stash
upgrade that renames a table — the caller logs it and leaves the mirror as it
was: a page still answers from the last successful copy, and the next read
retries.
"""

import contextlib

# Attached under a name of our own so a call site cannot collide with `main`.
ATTACHED = "stash_source"


@contextlib.contextmanager
def reading(conn, path):
    """Attach Stash's database read-only for the duration of the block."""
    # A SQLite URI wants forward slashes even on Windows, and `mode=ro` is
    # what makes "never write Stash's database" a property of the connection.
    uri = "file:{}?mode=ro".format(path.replace("\\", "/"))
    conn.execute("ATTACH DATABASE ? AS " + ATTACHED, (uri,))
    try:
        yield ATTACHED
    finally:
        try:
            conn.execute("DETACH DATABASE " + ATTACHED)
        except Exception:  # noqa: BLE001 - the read already has its answer
            pass
