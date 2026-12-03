"""Due dates for the one background clock, and mirror marks.

`Sync` asks "was the subscription feed refreshed within the window?" and the
answer has to survive a restart, so it is a row rather than memory. Keys:
`recent:<endpoint>:<kind>` for a subscription group.

A mirror mark is the same table with the `value` column: the database state
the mirror was built from (`store/mirror_marks.py`). Due dates leave it empty.
"""

from . import db

# The two resident workers mark their own liveness, so a settings page can tell
# which half of the background is alive: the sync scheduler and the media
# worker (download polling and imports). One key used to hold both answers.
HEARTBEAT_SYNC = "heartbeat:sync"
HEARTBEAT_MEDIA = "heartbeat:media"


def get(conn, key):
    row = conn.execute(
        "SELECT at FROM sync_state WHERE key=?", (key,)
    ).fetchone()
    return int(row[0]) if row else 0


def row(conn, key):
    """`(at, value)`; `(0, "")` when the key was never written."""
    found = conn.execute(
        "SELECT at, value FROM sync_state WHERE key=?", (key,)
    ).fetchone()
    if not found:
        return 0, ""
    return int(found[0]), str(found[1] or "")


def mark(conn, key, now=None, value=None):
    """Record `now`, and the signature when one is given.

    A call without a value leaves any signature in place: the due dates and
    the mirror marks share the table but never the same key.
    """
    now = db.now_ms() if now is None else now
    if value is None:
        conn.execute(
            "INSERT INTO sync_state(key, at) VALUES(?, ?)"
            " ON CONFLICT(key) DO UPDATE SET at=excluded.at",
            (key, now),
        )
    else:
        conn.execute(
            "INSERT INTO sync_state(key, at, value) VALUES(?, ?, ?)"
            " ON CONFLICT(key) DO UPDATE SET at=excluded.at,"
            " value=excluded.value",
            (key, now, value),
        )
    conn.commit()
    return now


def clear(conn, key):
    """Drop a key: a claim whose rebuild failed is what this is for."""
    conn.execute("DELETE FROM sync_state WHERE key=?", (key,))
    conn.commit()


def due(conn, key, interval_ms, now=None):
    now = db.now_ms() if now is None else now
    at = get(conn, key)
    return at <= 0 or now - at >= interval_ms, at


def prune(conn, keep):
    """Drop `recent:` clocks whose group is gone; returns the keys removed.

    A subscription that is unsubscribed leaves its clock behind. Kept, it
    would hold "last sync" at the day it stopped, and make every pass look
    due — the daemon would dispatch a `Sync` every tick to do nothing.
    """
    wanted = set(keep)
    rows = [
        row[0]
        for row in conn.execute("SELECT key FROM sync_state WHERE key LIKE 'recent:%'")
    ]
    removed = [key for key in rows if key not in wanted]
    for key in removed:
        conn.execute("DELETE FROM sync_state WHERE key=?", (key,))
    if removed:
        conn.commit()
    return removed


def state(conn):
    return {
        row[0]: row[1]
        for row in conn.execute("SELECT key, at FROM sync_state ORDER BY key")
    }
