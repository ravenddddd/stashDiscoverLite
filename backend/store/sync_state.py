"""Due dates for the one background clock.

`Sync` asks "was the subscription feed refreshed within the window?" and the
answer has to survive a restart, so it is a row rather than memory. Keys:
`recent:<endpoint>:<kind>` for a subscription group.
"""

from . import db

# The two resident workers mark their own liveness, so a settings page can tell
# which half of the background is alive: the sync scheduler and the media
# worker (download polling and imports). One key used to hold both answers.
HEARTBEAT_SYNC = "heartbeat:sync"
HEARTBEAT_MEDIA = "heartbeat:media"
# A group that just failed waits this long before a pass tries it again. The
# due clock stays where it was, so the group is still due afterwards; the
# backoff only keeps a page open (or a tick) from hammering a source that just
# broke.
FAILURE_BACKOFF_MS = 10 * 60 * 1000


def get(conn, key):
    row = conn.execute(
        "SELECT at FROM sync_state WHERE key=?", (key,)
    ).fetchone()
    return int(row[0]) if row else 0


def value(conn, key):
    """The free-form value stored beside a key (a group's JSON, or "")."""
    row = conn.execute(
        "SELECT value FROM sync_state WHERE key=?", (key,)
    ).fetchone()
    return str(row[0] or "") if row else ""


def set_value(conn, key, text, now=None):
    """Record a group's JSON and stamp its clock in one write."""
    now = db.now_ms() if now is None else now
    conn.execute(
        "INSERT INTO sync_state(key, at, value) VALUES(?, ?, ?)"
        " ON CONFLICT(key) DO UPDATE SET at=excluded.at,"
        " value=excluded.value",
        (key, now, str(text or "")),
    )
    conn.commit()
    return now


def mark(conn, key, now=None):
    now = db.now_ms() if now is None else now
    conn.execute(
        "INSERT INTO sync_state(key, at) VALUES(?, ?)"
        " ON CONFLICT(key) DO UPDATE SET at=excluded.at",
        (key, now),
    )
    conn.commit()
    return now


def due(conn, key, interval_ms, now=None):
    now = db.now_ms() if now is None else now
    at = get(conn, key)
    return at <= 0 or now - at >= interval_ms, at


def failed(conn, key, backoff_ms, now=None):
    """Whether a group failed recently enough to stay backed off."""
    now = db.now_ms() if now is None else now
    at = get(conn, key)
    return at > 0 and now - at < backoff_ms


def mark_failed(conn, key, now=None):
    """Record a failed walk so the next page open does not retry it at once."""
    return mark(conn, key, now)


def clear_failed(conn, key):
    conn.execute("DELETE FROM sync_state WHERE key=?", (key,))
    conn.commit()


def prune(conn, keep):
    """Drop `recent:` clocks whose group is gone; returns the keys removed.

    A subscription that is unsubscribed leaves its clock behind. Kept, it
    would hold "last sync" at the day it stopped, and make every pass look
    due — the daemon would dispatch a `Sync` every tick to do nothing.
    """
    wanted = set(keep)
    wanted.update({
        key.replace("recent:", "failed:", 1)
        for key in wanted
        if key.startswith("recent:")
    })
    rows = [
        row[0]
        for row in conn.execute(
            "SELECT key FROM sync_state"
            " WHERE key LIKE 'recent:%' OR key LIKE 'failed:%'"
        )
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
