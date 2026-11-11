"""What the last `Sync` pass that refreshed anything actually did.

The settings page shows the pass's age from `sync_state`; this row answers the
next question — did it write anything? Groups, pages and rows are the numbers
the task already logs, kept so the page can show them without parsing logs.
`truncated` counts the groups that stopped at the request budget while the recent
range still had more, which the page turns into a warning: that gap is not
visible from the numbers alone.

One row, replaced by each pass that runs; a pass with nothing due leaves it
alone, exactly like the `last` clock.
"""

from . import db


def record(conn, groups, pages, rows, truncated=0, now=None):
    """Replace the summary with this pass's counts."""
    now = db.now_ms() if now is None else now
    conn.execute(
        "INSERT INTO sync_summary"
        "(id, at, groups_count, pages_count, rows_count, truncated_count)"
        " VALUES(1, ?, ?, ?, ?, ?)"
        " ON CONFLICT(id) DO UPDATE SET"
        " at=excluded.at, groups_count=excluded.groups_count,"
        " pages_count=excluded.pages_count, rows_count=excluded.rows_count,"
        " truncated_count=excluded.truncated_count",
        (now, groups, pages, rows, truncated),
    )
    conn.commit()
    return now


def read(conn):
    """The stored summary, zeros when no pass has recorded one yet."""
    row = conn.execute(
        "SELECT at, groups_count, pages_count, rows_count, truncated_count"
        " FROM sync_summary"
    ).fetchone()
    if not row:
        return {"at": 0, "groups": 0, "pages": 0, "rows": 0, "truncated": 0}
    return {
        "at": int(row[0] or 0),
        "groups": int(row[1] or 0),
        "pages": int(row[2] or 0),
        "rows": int(row[3] or 0),
        "truncated": int(row[4] or 0),
    }
