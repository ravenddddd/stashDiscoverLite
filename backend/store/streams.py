"""Per-stream crawl state: how much of a source list is already in the store.

A stream is a source list read on demand (`trend`, `latest`) or one entity's
filmography (`entity:<kind>:<box id>`). `pages` is how many source pages of
that list have been written to the catalog; `total` is the count the source
reported, cached until the stream's clock runs out. `lock_at` is a soft lock:
a manual `Scan` renews it per page, and a reader that sees a fresh lock reads
the store instead of fetching the same pages beside it.
"""

from . import db

# Both source counts and the page-1 refresh share this clock. The live value
# comes from the settings (`recentRefreshHours` for a view list,
# `entityRefreshHours` for an entity); this is the fallback for a caller that
# names none.
TTL_MS = 24 * 60 * 60 * 1000
# A view list (the newest list and the ranking) never walks further than this:
# two pages of a hundred is more than its pager ever shows, and anything more
# would only cost requests.
VIEW_MAX_PAGES = 2
# An entity's filmography may be deeper: `Scan` walks it page by page.
ENTITY_MAX_PAGES = 20
# How long a lock stays believable without a renewal.
LOCK_MS = 60 * 1000

_PER_PAGE = 100


def max_pages(stream):
    """How many source pages one stream may keep in the store."""
    return VIEW_MAX_PAGES if stream in ("latest", "trend") else ENTITY_MAX_PAGES


def entity_key(kind, ids):
    """The canonical stream key for one entity's id set.

    A single id keeps the old `entity:<kind>:<id>` spelling, so existing
    `stream_state` rows stay valid. Several ids (the same local entity linked
    to more than one source tag) are sorted and comma-joined: the key names
    the set, not the order Stash returned it in.
    """
    values = sorted({
        str(item or "").strip().lower()
        for item in ids
        if str(item or "").strip()
    })
    return "entity:{}:{}".format(kind, ",".join(values))


def per_page():
    return _PER_PAGE


def get(conn, endpoint, stream):
    row = conn.execute(
        "SELECT pages, total, total_released, fetched_at, lock_at, head_id"
        " FROM stream_state WHERE endpoint=? AND stream=?",
        (endpoint, stream),
    ).fetchone()
    if not row:
        return None
    return {
        "pages": int(row[0] or 0),
        "total": int(row[1] or 0),
        "total_released": None if row[2] is None else int(row[2]),
        "fetched_at": int(row[3] or 0),
        "lock_at": int(row[4] or 0),
        "head_id": str(row[5] or ""),
    }


def save(conn, endpoint, stream, pages=None, total=None, total_released=None,
         fetched_at=None, lock_at=None, head_id=None):
    """Write one stream's state; `None` keeps the stored value."""
    now = db.now_ms()
    current = get(conn, endpoint, stream) or {
        "pages": 0,
        "total": 0,
        "total_released": None,
        "fetched_at": 0,
        "lock_at": 0,
        "head_id": "",
    }
    values = {
        "pages": current["pages"] if pages is None else int(pages),
        "total": current["total"] if total is None else int(total),
        "total_released": (
            current["total_released"] if total_released is None else total_released
        ),
        "fetched_at": current["fetched_at"] if fetched_at is None else int(fetched_at),
        "lock_at": current["lock_at"] if lock_at is None else int(lock_at),
        "head_id": current["head_id"] if head_id is None else str(head_id),
    }
    conn.execute(
        "INSERT INTO stream_state"
        "(endpoint, stream, pages, total, total_released, fetched_at, lock_at,"
        " head_id)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(endpoint, stream) DO UPDATE SET"
        " pages=excluded.pages, total=excluded.total,"
        " total_released=excluded.total_released,"
        " fetched_at=excluded.fetched_at, lock_at=excluded.lock_at,"
        " head_id=excluded.head_id",
        (
            endpoint,
            stream,
            values["pages"],
            values["total"],
            values["total_released"],
            values["fetched_at"],
            values["lock_at"],
            values["head_id"],
        ),
    )
    conn.commit()
    return {"endpoint": endpoint, "stream": stream, **values, "at": now}


def lock(conn, endpoint, stream):
    """Say "a scan is walking this stream right now".

    The row may not exist yet: a stream that was never read has no
    `stream_state` row, and a scan locks page 1 before the first save. The
    upsert creates the row (`pages`/`total` 0), so the first page is covered
    like the rest.
    """
    conn.execute(
        "INSERT INTO stream_state(endpoint, stream, pages, total, lock_at)"
        " VALUES(?, ?, 0, 0, ?)"
        " ON CONFLICT(endpoint, stream) DO UPDATE SET lock_at=excluded.lock_at",
        (endpoint, stream, db.now_ms()),
    )
    conn.commit()


def locked(state, now=None):
    if not state:
        return False
    now = db.now_ms() if now is None else now
    return int(state.get("lock_at") or 0) > now - LOCK_MS


def stale(state, now=None, ttl_ms=None):
    if not state:
        return True
    now = db.now_ms() if now is None else now
    ttl = TTL_MS if ttl_ms is None else int(ttl_ms)
    return now - int(state.get("fetched_at") or 0) >= ttl


def complete(state):
    if not state:
        return False
    total = int(state.get("total") or 0)
    return total > 0 and int(state.get("pages") or 0) * _PER_PAGE >= total
