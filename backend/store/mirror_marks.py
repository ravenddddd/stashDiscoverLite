"""Which state of the library each mirror was built from.

`owned_keys` and `entity_states` are copies of rows in Stash's own database,
so a list never has to join Stash's tables. Rebuilding them is O(library): the
ownership mirror scans `scene_stash_ids` without an index and diffs every key
in Python, and one page opens several reads at once, each in its own process.

A mark records the moment a mirror was rebuilt and the state of the library it
saw: the file signature of Stash's database and its write-ahead log, plus the
configured source list for the ownership mirror. A read that finds a recent
mark for the same state skips the rebuild. Any write to the library moves a
file this reads, so a subscription toggled in Stash or a scene imported since
the last read is still seen on the next one.

The mark is claimed before the rebuild starts, so the other processes of the
same burst wait for it instead of each scanning the database. Finishing
replaces the claim with the real mark; failing clears it, and the next read
tries again. A mark older than `MAX_AGE_MS` is not trusted: a process killed
mid-rebuild would otherwise keep later reads on a mirror it never wrote.
"""

import os
import time

from . import db, sync_state

# One key per mirror: a read that refreshes the states alone must not vouch
# for the ownership rows.
OWNED = "mirrors:owned"
STATES = "mirrors:states"

# The longest a mark is believed, even for the same database state. It is the
# recovery window for a claim whose process died; under active use it costs at
# most one rebuild per minute.
MAX_AGE_MS = 60_000

# The longest a reader waits for another process's claim. The rebuild is a
# scan of the local database and normally finishes well inside this; a burst
# that waits longer answers from the rows it has rather than stall the page.
WAIT_MS = 3_000
POLL_S = 0.02

# The prefix that tells a claim apart from a finished mark.
PENDING = "pending:"


def signature(path, endpoints=()):
    """The library state a rebuild would be based on, or "" when unreadable.

    The source list is part of the ownership mirror's signature: adding or
    removing a configured source changes which rows belong in it, with no
    write to Stash's database at all.
    """
    if not path:
        return ""
    parts = sorted(str(endpoint or "").strip().lower() for endpoint in endpoints)
    for name in (path, path + "-wal"):
        try:
            stat = os.stat(name)
        except OSError:
            # The WAL file is absent until the first write; the main file is
            # missing only when the library cannot be read, which the rebuild
            # will find out for itself.
            parts.append("-")
        else:
            parts.append("{}:{}".format(stat.st_mtime_ns, stat.st_size))
    return "|".join(parts)


def _try_claim(conn, key, signature, claim, now):
    """Read the mark and claim the rebuild under the write lock.

    `True` when this process owns the rebuild, `False` when a finished mark
    already names the state, and `None` while another process's claim stands.
    One `BEGIN IMMEDIATE` around the read and the write is what stops a burst
    that starts together from every process seeing "no mark" and scanning.
    """
    conn.execute("BEGIN IMMEDIATE")
    try:
        at, value = sync_state.row(conn, key)
        current = db.now_ms() if now is None else now
        recent = at > 0 and current - at < MAX_AGE_MS
        if recent and value == signature:
            conn.commit()
            return False
        if recent and value == claim:
            conn.commit()
            return None
        sync_state.mark(conn, key, current, value=claim)
        return True
    except Exception:
        conn.rollback()
        raise


def begin(conn, key, signature, now=None):
    """Whether this process should rebuild the mirror for `signature`.

    Returns False when a recent mark already names it. A fresh claim by
    another process is waited on briefly, because its rebuild is what this
    read is waiting for; if it takes longer than a page can wait, this process
    takes over.
    """
    if not signature:
        return True
    claim = PENDING + signature
    deadline = time.monotonic() + WAIT_MS / 1000.0
    while True:
        owner = _try_claim(conn, key, signature, claim, now)
        if owner is not None:
            return owner
        if time.monotonic() >= deadline:
            return True
        time.sleep(POLL_S)


def done(conn, key, signature, now=None):
    """Record that the mirror now matches `signature`."""
    if signature:
        sync_state.mark(conn, key, now, value=signature)


def failed(conn, key):
    """Forget a claim: the rebuild failed and the next read retries."""
    sync_state.clear(conn, key)
