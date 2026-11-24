"""One row per source: what its identity probe last answered.

The probe is one `version` query, cached with a TTL by
`services/capabilities.py`. The row is diagnostics as much as a gate: the
version and build type are what explain a source's behavior later.
"""

from . import db


def get(conn, endpoint):
    row = conn.execute(
        "SELECT endpoint, status, version, build_type, detail, probed_at"
        " FROM source_caps WHERE endpoint=?",
        (endpoint,),
    ).fetchone()
    if not row:
        return None
    return {
        "endpoint": row[0],
        "status": row[1],
        "version": row[2],
        "build_type": row[3],
        "detail": row[4],
        "probed_at": int(row[5] or 0),
    }


def put(conn, endpoint, status, version="", build_type="", detail="",
        now=None):
    now = db.now_ms() if now is None else now
    conn.execute(
        "INSERT INTO source_caps(endpoint, status, version, build_type,"
        " detail, probed_at) VALUES(?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(endpoint) DO UPDATE SET status=excluded.status,"
        " version=excluded.version, build_type=excluded.build_type,"
        " detail=excluded.detail, probed_at=excluded.probed_at",
        (endpoint, status, version, build_type, detail, now),
    )
    conn.commit()
    return now


def clear(conn, endpoint=None):
    """Forget one endpoint's verdict, or every verdict."""
    if endpoint is None:
        conn.execute("DELETE FROM source_caps")
    else:
        conn.execute("DELETE FROM source_caps WHERE endpoint=?", (endpoint,))
    conn.commit()
