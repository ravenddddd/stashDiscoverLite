"""The Whisparr half of the media heartbeat.

Whisparr leads a row: it searches, downloads and imports, and this pass copies
what it says onto the ledger. One queue read and one movie read per tick cover
every Whisparr row, so a library with many watched rows still costs two
requests — not one per row.

The import handoff is the row's `done` state: the file Whisparr imported is
written as `content_path`, and the existing importer maps it with the row's
`path_from`/`path_to` pair. When automatic import is on the row goes straight
to `importing`, which is the state the daemon's import loop picks up.

Nothing here raises to the caller: an unreachable Whisparr leaves the rows as
they are and the next tick tries again.
"""

import datetime
import json
import re

from ..core import log
from ..core import settings as settings_service
from ..core.errors import PluginError
from ..store import db, downloads
from . import whisparr as whisparr_service

# Released but not imported after a day: the search found nothing (yet).
RELEASE_GRACE_MS = 24 * 60 * 60 * 1000

# Rows this pass looks at. `imported` is included: tracking upgrades is the
# next step's work, and the movie read that answers it is already here.
WATCHED = {
    "waiting_release",
    "requested",
    "searching",
    "downloading",
    "import_pending",
    "blocked",
    "done",
    "no_release",
    "imported",
}

_CLOCK = re.compile(r"^(?:(\d+)\.)?(\d+):(\d+):(\d+)$")


def _seconds(text):
    """Whisparr's `timeleft` (`HH:MM:SS`, optionally `D.HH:MM:SS`) as seconds."""
    match = _CLOCK.match(str(text or "").strip())
    if not match:
        return 0
    days, hours, minutes, seconds = (int(part or 0) for part in match.groups())
    return ((days * 24 + hours) * 60 + minutes) * 60 + seconds


def _messages(entry):
    """Every status message Whisparr attached to a queue entry."""
    out = []
    for item in entry.get("statusMessages") or []:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        for line in item.get("messages") or []:
            text = str(line or "").strip()
            if text:
                out.append(text)
        if title and not item.get("messages"):
            out.append(title)
    return out


def _queue_values(entry):
    """The ledger values one queue entry answers with."""
    state = str(entry.get("trackedDownloadState") or "").strip().lower()
    messages = _messages(entry)
    if state in ("failed", "failedpending", "ignored"):
        status = "error"
    elif state == "importblocked":
        status = "blocked"
    elif state in ("importpending", "importing", "imported"):
        status = "import_pending"
    else:
        status = "downloading"
    size = float(entry.get("size") or 0)
    left = float(entry.get("sizeleft") or 0)
    progress = 0.0 if size <= 0 else max(0.0, min(1.0, (size - left) / size))
    quality = (
        ((entry.get("quality") or {}).get("quality") or {}).get("name")
        or (entry.get("quality") or {}).get("name")
        or ""
    )
    return {
        "status": status,
        "state": state,
        "progress": progress,
        "eta": _seconds(entry.get("timeleft")),
        "queue_id": str(entry.get("id") or ""),
        "quality": str(quality),
        "indexer": str(entry.get("indexer") or ""),
        "error": " · ".join(messages) if status in ("error", "blocked") else "",
        "warnings": json.dumps(messages, ensure_ascii=False) if messages else "[]",
    }


def _release_date(conn, scene_key):
    at = str(scene_key or "").rfind(":")
    if at <= 0:
        return ""
    endpoint, box_id = scene_key[:at], scene_key[at + 1 :]
    row = conn.execute(
        "SELECT release_date FROM scenes WHERE endpoint=? AND box_scene_id=?",
        (endpoint, box_id),
    ).fetchone()
    return str(row[0] or "") if row else ""


def _released(release, today):
    return not release or release[:10] <= today


def _past_grace(release, added_at, now):
    """True once a scene has had its day — after release and after the push."""
    deadline = int(added_at or 0) + RELEASE_GRACE_MS
    if release:
        try:
            day = datetime.date.fromisoformat(release[:10])
        except ValueError:
            day = None
        if day is not None:
            stamp = datetime.datetime.combine(
                day, datetime.time.min
            ).timestamp() * 1000
            deadline = max(deadline, int(stamp) + RELEASE_GRACE_MS)
    return now > deadline


def refresh(conn, stash=None):
    """One pass over the Whisparr rows; returns whether any row is still moving."""
    rows = [
        row
        for row in downloads.listing(conn)
        if row["provider"] == "whisparr" and row["status"] in WATCHED
    ]
    if not rows:
        return False
    cfg = stash.config() if stash is not None else {}
    if not whisparr_service.enabled(cfg) or not whisparr_service.configured(cfg):
        return False
    try:
        queue_entries = whisparr_service.queue(cfg)
        movies = whisparr_service.movies(cfg)
    except PluginError as exc:
        log.warn(
            "Whisparr poll: {} ({})".format(exc.code, ", ".join(exc.params))
        )
        return True

    by_movie = {
        str(entry.get("id")): entry
        for entry in movies
        if entry.get("id") is not None
    }
    queued = {}
    for entry in queue_entries:
        movie_id = entry.get("movieId")
        if movie_id is not None:
            queued[str(movie_id)] = entry

    now = db.now_ms()
    today = datetime.date.today().isoformat()
    auto_scan = settings_service.auto_scan(cfg)
    moving = False
    for row in rows:
        movie_id = str(row.get("external_id") or "")
        if not movie_id:
            continue
        movie = by_movie.get(movie_id)
        if movie is None:
            # The movie was deleted in Whisparr: nothing is watching this row.
            downloads.update(
                conn,
                row["scene_key"],
                {"state": "movie-gone", "checked_at": now},
            )
            continue
        entry = queued.get(movie_id)
        if entry is not None:
            values = _queue_values(entry)
            values["checked_at"] = now
            downloads.update(conn, row["scene_key"], values)
            moving = True
            continue

        path = whisparr_service.movie_file(movie)
        if path:
            if row["status"] in ("done", "importing", "imported"):
                downloads.update(
                    conn, row["scene_key"], {"checked_at": now}
                )
                moving = moving or row["status"] == "importing"
                continue
            status = "importing" if auto_scan else "done"
            downloads.update(
                conn,
                row["scene_key"],
                {
                    "status": status,
                    "content_path": path,
                    "completed_at": now,
                    "checked_at": now,
                    "error": "",
                    "warnings": "[]",
                },
            )
            moving = moving or status == "importing"
            continue

        release = _release_date(conn, row["scene_key"])
        if not _released(release, today):
            downloads.update(
                conn,
                row["scene_key"],
                {"status": "waiting_release", "checked_at": now},
            )
            moving = True
            continue
        if row["status"] == "no_release":
            downloads.update(conn, row["scene_key"], {"checked_at": now})
            moving = True
            continue
        status = (
            "searching"
            if not _past_grace(release, row.get("added_at"), now)
            else "no_release"
        )
        downloads.update(
            conn,
            row["scene_key"],
            {"status": status, "checked_at": now},
        )
        moving = True
    return moving
