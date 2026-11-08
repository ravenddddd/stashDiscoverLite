"""Due dates for the one background clock.

`Sync` asks "was the subscription feed refreshed within the window?" and the
answer has to survive a restart, so it is a row rather than memory. Keys:
`recent:<endpoint>:<kind>` for a subscription group, `owned_at` for the library
mirror.
"""

from . import db


def get(conn, key):
    row = conn.execute(
        "SELECT at FROM sync_state WHERE key=?", (key,)
    ).fetchone()
    return int(row[0]) if row else 0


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


def state(conn):
    return {
        row[0]: row[1]
        for row in conn.execute("SELECT key, at FROM sync_state ORDER BY key")
    }
