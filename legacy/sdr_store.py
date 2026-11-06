"""
The plugin's own server-side store.

Stash gives a plugin no durable storage on the host: plugin settings live in
Stash's YAML, and everything else the frontend writes is browser-local. A
private window therefore loses every ignore, follow and read mark. This module
is the other half of the fix: a SQLite database beside the plugin entry point,
reached through `runPluginOperation` in `mode: "store"`.

It is not Stash's database and never touches it. The layout and the reasoning
are in doc/schema.md.

v1 holds decisions only:

    ignore_scenes, ignore_performers, followed, read_marks, prefs, app_state

The operations are `load`, `patch` and `prune_read`. `patch` takes a list of
small per-record operations, so one ignore click is one row write rather than a
rewrite of a megabyte-sized JSON blob.
"""

import concurrent.futures
import hashlib
import json
import os
import re
import sqlite3
import time
import urllib.request

SCHEMA_VERSION = 8

# Read marks expire after seven days, matching the browser's own rule.
READ_MARK_TTL_MS = 7 * 24 * 3600 * 1000

# Guard rails for a malformed client. The browser already clips its snapshots
# (IGN_TEXT_CAP) well below this, and one patch is a handful of ops.
MAX_VALUE_CHARS = 20000
MAX_OPS = 5000

_SCHEMA_V1 = """
CREATE TABLE IF NOT EXISTS ignore_scenes (
  endpoint TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, scene_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS ignore_performers (
  endpoint TEXT NOT NULL,
  performer_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, performer_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS followed (
  endpoint TEXT NOT NULL,
  performer_id TEXT NOT NULL,
  meta TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, performer_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS read_marks (
  scene_key TEXT PRIMARY KEY,
  marked_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS read_marks_at ON read_marks(marked_at);

CREATE TABLE IF NOT EXISTS prefs (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
"""

# v2: the shadow catalog and the bookkeeping the sync loop needs. One row per
# (source, box id); the same release on two boxes stays two rows and views
# dedupe by `dedupe_key`.
_SCHEMA_V2 = """
CREATE TABLE IF NOT EXISTS scenes (
  endpoint TEXT NOT NULL,
  box_scene_id TEXT NOT NULL,
  code TEXT,
  dedupe_key TEXT NOT NULL,
  title TEXT,
  release_date TEXT,
  studio_id TEXT,
  studio_name TEXT,
  details TEXT,
  images_json TEXT NOT NULL DEFAULT '[]',
  urls_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  metadata_at INTEGER,
  gone_at INTEGER,
  PRIMARY KEY (endpoint, box_scene_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS scenes_date ON scenes(endpoint, release_date DESC);
CREATE INDEX IF NOT EXISTS scenes_dedupe ON scenes(dedupe_key);
CREATE INDEX IF NOT EXISTS scenes_code ON scenes(code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS scenes_studio ON scenes(endpoint, studio_id, release_date DESC);
CREATE INDEX IF NOT EXISTS scenes_last_seen ON scenes(last_seen_at);

CREATE TABLE IF NOT EXISTS scene_performers (
  endpoint TEXT NOT NULL,
  box_scene_id TEXT NOT NULL,
  box_performer_id TEXT NOT NULL,
  PRIMARY KEY (endpoint, box_scene_id, box_performer_id),
  FOREIGN KEY (endpoint, box_scene_id)
    REFERENCES scenes(endpoint, box_scene_id) ON DELETE CASCADE
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS scene_performers_by_performer
  ON scene_performers(endpoint, box_performer_id);

CREATE TABLE IF NOT EXISTS box_performers (
  endpoint TEXT NOT NULL,
  box_performer_id TEXT NOT NULL,
  name TEXT,
  image TEXT,
  aliases_json TEXT,
  updated_at INTEGER,
  PRIMARY KEY (endpoint, box_performer_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS box_studios (
  endpoint TEXT NOT NULL,
  box_studio_id TEXT NOT NULL,
  name TEXT,
  image TEXT,
  PRIMARY KEY (endpoint, box_studio_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS scene_details (
  endpoint TEXT NOT NULL,
  box_scene_id TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, box_scene_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS owned_keys (
  key TEXT PRIMARY KEY,
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS sync_targets (
  endpoint TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  cursor_page INTEGER NOT NULL DEFAULT 1,
  last_synced_at INTEGER,
  last_full_at INTEGER,
  status TEXT NOT NULL DEFAULT 'idle',
  error TEXT,
  PRIMARY KEY (endpoint, kind, target_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS sync_targets_queue ON sync_targets(last_synced_at);

CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT,
  kind TEXT,
  target_id TEXT,
  started_at INTEGER,
  finished_at INTEGER,
  pages INTEGER,
  upserts INTEGER,
  status TEXT,
  error TEXT
);

CREATE TABLE IF NOT EXISTS sync_state (
  endpoint TEXT PRIMARY KEY,
  recent_window_days INTEGER,
  recent_cursor_page INTEGER NOT NULL DEFAULT 1,
  recent_cursor_date TEXT,
  recent_last_at INTEGER,
  last_error TEXT
);
"""

# v3: the card shows a duration badge; the catalog has to carry it.
_SCHEMA_V3 = """
ALTER TABLE scenes ADD COLUMN duration INTEGER NOT NULL DEFAULT 0;
"""

# v4: the modal reads from the catalog instead of asking the box on every
# open, so the projection has to carry what the detail query used to add:
# production date, director, performer gender and URL site names.
_SCHEMA_V4 = (
    "ALTER TABLE scenes ADD COLUMN production_date TEXT",
    "ALTER TABLE scenes ADD COLUMN director TEXT",
    "ALTER TABLE box_performers ADD COLUMN gender TEXT",
    # A placeholder for a write-back that never landed: the modal reads the
    # catalog now, so there is nothing to cache here.
    "DROP TABLE IF EXISTS scene_details",
)

# v5: DMM/r18 screenshots are fetched by the backend (so the Stash host's
# network and proxy apply) and cached on the scene row. 1:1, so no table.
_SCHEMA_V5 = (
    "ALTER TABLE scenes ADD COLUMN shots_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE scenes ADD COLUMN shots_at INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE scenes ADD COLUMN shots_status TEXT NOT NULL DEFAULT ''",
)

# v7: the performer card shows age at production and the country flag, so the
# box performer record has to carry the two fields its source provides.
_SCHEMA_V7 = (
    "ALTER TABLE box_performers ADD COLUMN birth_date TEXT",
    "ALTER TABLE box_performers ADD COLUMN country TEXT",
)

# v8: covers and performer photos are fetched by the backend and written under
# assets/cache, so the UI never asks the box CDN directly. Files are
# content-addressed by source URL; image_files is the ledger (budget, failure
# TTL, reconcile) and cover_url gives the scene read a join key.
_SCHEMA_V8 = (
    "ALTER TABLE scenes ADD COLUMN cover_url TEXT",
    "CREATE TABLE IF NOT EXISTS image_files ("
    " source_url TEXT PRIMARY KEY,"
    " rel_path TEXT NOT NULL DEFAULT '',"
    " content_type TEXT NOT NULL DEFAULT '',"
    " bytes INTEGER NOT NULL DEFAULT 0,"
    " status TEXT NOT NULL DEFAULT 'ok',"
    " fetched_at INTEGER NOT NULL DEFAULT 0,"
    " accessed_at INTEGER NOT NULL DEFAULT 0"
    ") WITHOUT ROWID",
)


def now_ms():
    return int(time.time() * 1000)


def db_path(plugin_dir):
    """The database file, creating data/ on first use."""
    data_dir = os.path.join(plugin_dir, "data")
    os.makedirs(data_dir, exist_ok=True)
    return os.path.join(data_dir, "sdr.sqlite3")


def connect(path):
    """Open a connection configured the way doc/schema.md specifies.

    `synchronous=FULL` is deliberate: losing the last ignore click to a power
    cut would defeat the point of moving it off the browser.
    """
    conn = sqlite3.connect(path, timeout=60.0)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=30000")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA synchronous=FULL")
    return conn


def ensure_schema(conn):
    """Create the v1 tables if they are not there yet.

    Two plugin processes can race on the first call. Every statement is
    `IF NOT EXISTS`, and the version is set last, so the loser of the race is
    a no-op rather than an error.
    """
    version = conn.execute("PRAGMA user_version").fetchone()[0] or 0
    if version >= SCHEMA_VERSION:
        return version
    if version < 1:
        conn.executescript(_SCHEMA_V1)
    if version < 2:
        conn.executescript(_SCHEMA_V2)
    if version < 3:
        try:
            conn.executescript(_SCHEMA_V3)
        except sqlite3.OperationalError as exc:
            # A fresh v2 build already has the column; re-running is a no-op.
            if "duplicate column" not in str(exc).lower():
                raise
    if version < 4:
        for statement in _SCHEMA_V4:
            try:
                conn.execute(statement)
            except sqlite3.OperationalError as exc:
                # Same reasoning: a partial migration may have added one of
                # these columns already.
                if "duplicate column" not in str(exc).lower():
                    raise
    if version < 5:
        for statement in _SCHEMA_V5:
            try:
                conn.execute(statement)
            except sqlite3.OperationalError as exc:
                if "duplicate column" not in str(exc).lower():
                    raise
    if version < 7:
        for statement in _SCHEMA_V7:
            try:
                conn.execute(statement)
            except sqlite3.OperationalError as exc:
                if "duplicate column" not in str(exc).lower():
                    raise
    if version < 8:
        for statement in _SCHEMA_V8:
            try:
                conn.execute(statement)
            except sqlite3.OperationalError as exc:
                if "duplicate column" not in str(exc).lower():
                    raise
        # The join key for image_files; older rows carry the cover in the
        # single-entry images list.
        for endpoint, scene_id, images_json in conn.execute(
            "SELECT endpoint, box_scene_id, images_json FROM scenes"
            " WHERE cover_url IS NULL"
        ).fetchall():
            try:
                images = json.loads(images_json or "[]")
            except ValueError:
                images = []
            cover = images[0] if isinstance(images, list) and images else ""
            conn.execute(
                "UPDATE scenes SET cover_url=?"
                " WHERE endpoint=? AND box_scene_id=?",
                (_optional_text(cover, 2000), endpoint, scene_id),
            )
    if version < 6:
        for endpoint, scene_id, urls_json in conn.execute(
            "SELECT endpoint, box_scene_id, urls_json FROM scenes"
            " WHERE shots_status = ''"
        ).fetchall():
            try:
                urls = _url_list(json.loads(urls_json or "[]"), MAX_URLS)
            except ValueError:
                continue
            if not _r18_json_url(urls):
                conn.execute(
                    "UPDATE scenes SET shots_status = 'nosource'"
                    " WHERE endpoint = ? AND box_scene_id = ?"
                    " AND shots_status = ''",
                    (endpoint, scene_id),
                )
    conn.execute("PRAGMA user_version = {}".format(SCHEMA_VERSION))
    conn.commit()
    return SCHEMA_VERSION


def _text(op, key, required=True, max_chars=MAX_VALUE_CHARS):
    value = op.get(key)
    if value is None and not required:
        return ""
    if not isinstance(value, str) or (required and not value):
        raise ValueError("{} must be a non-empty string".format(key))
    if len(value) > max_chars:
        raise ValueError("{} is too long".format(key))
    return value


def _part(op, key):
    return _text(op, key).strip().lower()


def _stamp(op):
    value = op.get("created_at")
    if isinstance(value, (int, float)) and value > 0:
        return int(value)
    return now_ms()


def _load(conn):
    # Expiry is part of reading: an old mark must not come back just because
    # the browser was closed before its own prune ran.
    cutoff = now_ms() - READ_MARK_TTL_MS
    with conn:
        conn.execute("DELETE FROM read_marks WHERE marked_at < ?", (cutoff,))

    ignore_scenes = [
        {"endpoint": row[0], "id": row[1], "snapshot": row[2], "created_at": row[3]}
        for row in conn.execute(
            "SELECT endpoint, scene_id, snapshot, created_at"
            " FROM ignore_scenes ORDER BY created_at"
        )
    ]
    ignore_performers = [
        {"endpoint": row[0], "id": row[1], "snapshot": row[2], "created_at": row[3]}
        for row in conn.execute(
            "SELECT endpoint, performer_id, snapshot, created_at"
            " FROM ignore_performers ORDER BY created_at"
        )
    ]
    followed = [
        {"endpoint": row[0], "id": row[1], "meta": row[2], "created_at": row[3]}
        for row in conn.execute(
            "SELECT endpoint, performer_id, meta, created_at"
            " FROM followed ORDER BY created_at"
        )
    ]
    read_marks = {
        row[0]: row[1]
        for row in conn.execute("SELECT scene_key, marked_at FROM read_marks")
    }
    prefs = {
        row[0]: row[1] for row in conn.execute("SELECT key, value FROM prefs")
    }
    app_state = {
        row[0]: row[1] for row in conn.execute("SELECT key, value FROM app_state")
    }

    return {
        "version": SCHEMA_VERSION,
        "ignore_scenes": ignore_scenes,
        "ignore_performers": ignore_performers,
        "followed": followed,
        "read_marks": read_marks,
        "prefs": prefs,
        "app_state": app_state,
    }


def _apply(conn, op):
    if not isinstance(op, dict):
        raise ValueError("op must be an object")
    name = op.get("op")
    if not isinstance(name, str) or "." not in name:
        raise ValueError("op name must look like kind.action")

    kind, action = name.split(".", 1)
    stamp = _stamp(op)

    if kind == "ignore_scene":
        endpoint, scene_id = _part(op, "endpoint"), _part(op, "id")
        if action == "set":
            conn.execute(
                "INSERT INTO ignore_scenes(endpoint, scene_id, snapshot, created_at)"
                " VALUES(?, ?, ?, ?)"
                " ON CONFLICT(endpoint, scene_id) DO UPDATE SET"
                " snapshot=excluded.snapshot",
                (endpoint, scene_id, _text(op, "snapshot"), stamp),
            )
            return
        if action == "del":
            conn.execute(
                "DELETE FROM ignore_scenes WHERE endpoint=? AND scene_id=?",
                (endpoint, scene_id),
            )
            return

    if kind == "ignore_performer":
        endpoint, performer_id = _part(op, "endpoint"), _part(op, "id")
        if action == "set":
            conn.execute(
                "INSERT INTO ignore_performers"
                "(endpoint, performer_id, snapshot, created_at)"
                " VALUES(?, ?, ?, ?)"
                " ON CONFLICT(endpoint, performer_id) DO UPDATE SET"
                " snapshot=excluded.snapshot",
                (endpoint, performer_id, _text(op, "snapshot"), stamp),
            )
            return
        if action == "del":
            conn.execute(
                "DELETE FROM ignore_performers"
                " WHERE endpoint=? AND performer_id=?",
                (endpoint, performer_id),
            )
            return

    if kind == "follow":
        endpoint, performer_id = _part(op, "endpoint"), _part(op, "id")
        if action == "set":
            conn.execute(
                "INSERT INTO followed(endpoint, performer_id, meta, created_at)"
                " VALUES(?, ?, ?, ?)"
                " ON CONFLICT(endpoint, performer_id) DO UPDATE SET"
                " meta=excluded.meta",
                (endpoint, performer_id, _text(op, "meta"), stamp),
            )
            return
        if action == "del":
            conn.execute(
                "DELETE FROM followed WHERE endpoint=? AND performer_id=?",
                (endpoint, performer_id),
            )
            return

    if kind == "read":
        scene_key = _part(op, "key")
        if action == "set":
            at = op.get("at")
            if not isinstance(at, (int, float)) or at <= 0:
                at = stamp
            conn.execute(
                "INSERT INTO read_marks(scene_key, marked_at) VALUES(?, ?)"
                " ON CONFLICT(scene_key) DO UPDATE SET marked_at=excluded.marked_at",
                (scene_key, int(at)),
            )
            return
        if action == "del":
            conn.execute("DELETE FROM read_marks WHERE scene_key=?", (scene_key,))
            return

    if kind in ("pref", "state"):
        table = "prefs" if kind == "pref" else "app_state"
        key = _text(op, "key")
        if action == "set":
            conn.execute(
                "INSERT INTO {}(key, value, updated_at) VALUES(?, ?, ?)"
                " ON CONFLICT(key) DO UPDATE SET"
                " value=excluded.value, updated_at=excluded.updated_at".format(table),
                (key, _text(op, "value"), stamp),
            )
            return
        if action == "del":
            conn.execute("DELETE FROM {} WHERE key=?".format(table), (key,))
            return

    raise ValueError("unknown op: {}".format(name))


def _patch(conn, payload):
    ops = payload.get("ops") if isinstance(payload, dict) else None
    if not isinstance(ops, list):
        raise ValueError("patch payload must contain an ops list")

    applied = 0
    errors = []
    with conn:
        for index, op in enumerate(ops[:MAX_OPS]):
            try:
                _apply(conn, op)
                applied += 1
            except Exception as exc:  # one bad op must not lose the rest
                errors.append("op {}: {}".format(index, exc))
    if len(ops) > MAX_OPS:
        errors.append("patch truncated to {} ops".format(MAX_OPS))
    return {"applied": applied, "errors": errors}


def _prune_read(conn, payload):
    before = payload.get("before") if isinstance(payload, dict) else None
    if not isinstance(before, (int, float)) or before <= 0:
        before = now_ms() - READ_MARK_TTL_MS
    with conn:
        cursor = conn.execute(
            "DELETE FROM read_marks WHERE marked_at < ?", (int(before),)
        )
    return {"deleted": cursor.rowcount if cursor.rowcount and cursor.rowcount > 0 else 0}


# ─── v2: the shadow catalog ────────────────────────────────────────────────

DETAIL_CLIP_CHARS = 4000
MAX_PAGE_SCENES = 500
# The box lists a cover followed by community uploads; only the first is a
# cover, and the modal's gallery is the r18 shots, so one is all we keep.
MAX_IMAGES = 1
MAX_URLS = 10
MAX_TAGS = 40

# Screenshot fetching. The backend does it so the request leaves from the
# Stash host (and therefore uses that host's network/proxy); urllib picks up
# HTTP(S)_PROXY from the environment without any plugin setting.
SHOTS_MAX = 30
SHOTS_TTL_MS = 30 * 24 * 3600 * 1000
SHOTS_MISS_TTL_MS = 24 * 3600 * 1000
SHOTS_TIMEOUT_S = 8
R18_DETAIL_BASE = "https://r18.dev/videos/vod/movies/detail/-"
# The page URL carries the id the JSON endpoint uses; the rewrite below is the
# whole extent of "content id" handling.
# r18 ids can carry an underscore (`h_1324skmj00785`); the class has to keep it
# or the scene looks like it has no link and the shot fetch is skipped.
R18_DETAIL_RE = re.compile(
    r"r18\.dev/videos/vod/movies/detail/-/(?:id|combined)=([A-Za-z0-9_-]{2,60})"
)


def _optional_text(value, max_chars=MAX_VALUE_CHARS):
    if value is None:
        return ""
    text = value if isinstance(value, str) else str(value)
    return text[:max_chars]


def _string_list(value, take):
    if not isinstance(value, list):
        return []
    out = []
    for item in value[:take]:
        if isinstance(item, str) and item:
            out.append(item)
    return out


def _url_list(value, take):
    """Scene URLs as [{url, site, icon, category, category_order}].

    The box supplies site {name, icon, category {name, sort_order}}; rows stored
    before these fields existed simply come back with empty values.
    """
    out = []
    if not isinstance(value, list):
        return out
    for item in value[:take]:
        if isinstance(item, str) and item:
            out.append({"url": item, "site": "", "icon": "",
                        "category": "", "category_order": 0})
            continue
        if not isinstance(item, dict):
            continue
        url = _optional_text(item.get("url"), 2000)
        if not url:
            continue
        icon = _optional_text(item.get("icon"), 2000)
        category = _optional_text(item.get("category"), 200)
        try:
            order = int(item.get("category_order") or 0)
        except (TypeError, ValueError):
            order = 0
        site = item.get("site")
        if isinstance(site, dict):
            icon = icon or _optional_text(site.get("icon"), 2000)
            cat = site.get("category")
            if isinstance(cat, dict):
                category = category or _optional_text(cat.get("name"), 200)
                try:
                    order = int(cat.get("sort_order") or order)
                except (TypeError, ValueError):
                    pass
            site = site.get("name")
        out.append({
            "url": url,
            "site": _optional_text(site, 200),
            "icon": icon,
            "category": category,
            "category_order": order,
        })
    return out


def _attach_icon_locals(conn, urls):
    """Add the cached file for each site icon, when one exists."""
    icons = [url.get("icon") for url in urls if url.get("icon")]
    if not icons:
        return urls
    marks = ",".join("?" for _ in icons)
    rows = conn.execute(
        "SELECT source_url, rel_path FROM image_files"
        " WHERE source_url IN ({})".format(marks),
        icons,
    ).fetchall()
    local = {source: path for source, path in rows if path}
    for url in urls:
        url["icon_local"] = local.get(url.get("icon", ""), "")
    return urls


def _tag_list(value):
    """stash-box tags as [{\"id\", \"name\"}] (strings accepted for old rows)."""
    out = []
    if not isinstance(value, list):
        return out
    for item in value[:MAX_TAGS]:
        if isinstance(item, dict):
            tag_id = item.get("id")
            name = item.get("name")
            if tag_id or name:
                out.append(
                    {"id": "" if tag_id is None else str(tag_id),
                     "name": "" if name is None else str(name)}
                )
        elif isinstance(item, str) and item:
            out.append({"id": "", "name": item})
    return out


def _id_text(value, what="id"):
    if isinstance(value, (int, float)):
        value = str(value)
    if not isinstance(value, str) or not value:
        raise ValueError("{} must be a non-empty string".format(what))
    return value


def _dedupe_key(endpoint, scene_id, code):
    if code:
        return "code:" + code.strip().lower()
    return "id:{}:{}".format(endpoint, scene_id.lower())


def _upsert_box_performer(conn, endpoint, performer, now):
    if not isinstance(performer, dict):
        return
    performer_id = _id_text(performer.get("id"), "performer id")
    name = _optional_text(performer.get("name"), 200)
    image = _optional_text(performer.get("image"), 500)
    gender = _optional_text(performer.get("gender"), 40)
    birth_date = _optional_text(performer.get("birth_date"), 20)
    country = _optional_text(performer.get("country"), 8)
    conn.execute(
        "INSERT INTO box_performers"
        "(endpoint, box_performer_id, name, image, gender, birth_date,"
        " country, updated_at)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(endpoint, box_performer_id) DO UPDATE SET"
        " name=CASE WHEN excluded.name!='' THEN excluded.name"
        "      ELSE box_performers.name END,"
        " image=CASE WHEN excluded.image!='' THEN excluded.image"
        "      ELSE box_performers.image END,"
        " gender=CASE WHEN excluded.gender!='' THEN excluded.gender"
        "      ELSE box_performers.gender END,"
        " birth_date=CASE WHEN excluded.birth_date!='' THEN excluded.birth_date"
        "      ELSE box_performers.birth_date END,"
        " country=CASE WHEN excluded.country!='' THEN excluded.country"
        "      ELSE box_performers.country END,"
        " updated_at=excluded.updated_at",
        (endpoint, performer_id, name, image, gender, birth_date, country, now),
    )


def _upsert_scene(conn, endpoint, scene, now):
    if not isinstance(scene, dict):
        raise ValueError("scene must be an object")
    scene_id = _id_text(scene.get("id"), "scene id")
    code = _optional_text(scene.get("code"), 40).strip()
    studio = scene.get("studio") if isinstance(scene.get("studio"), dict) else {}
    studio_id = _optional_text(studio.get("id"), 100)
    studio_name = _optional_text(studio.get("name"), 200)
    details = _optional_text(scene.get("details"), DETAIL_CLIP_CHARS)
    production_date = _optional_text(scene.get("production_date"), 20)
    director = _optional_text(scene.get("director"), 200)
    duration = scene.get("duration")
    if not isinstance(duration, (int, float)) or duration <= 0:
        duration = 0
    images = _string_list(scene.get("images"), MAX_IMAGES)
    urls = _url_list(scene.get("urls"), MAX_URLS)
    tags = _tag_list(scene.get("tags"))
    performers = scene.get("performers")
    performers = performers if isinstance(performers, list) else []

    existed = (
        conn.execute(
            "SELECT 1 FROM scenes WHERE endpoint=? AND box_scene_id=?",
            (endpoint, scene_id),
        ).fetchone()
        is not None
    )

    conn.execute(
        "INSERT INTO scenes"
        "(endpoint, box_scene_id, code, dedupe_key, title, release_date,"
        " duration, studio_id, studio_name, details, production_date, director,"
        " images_json, urls_json, tags_json, first_seen_at, last_seen_at,"
        " metadata_at, cover_url)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(endpoint, box_scene_id) DO UPDATE SET"
        " code=excluded.code, dedupe_key=excluded.dedupe_key,"
        " title=excluded.title, release_date=excluded.release_date,"
        " duration=excluded.duration,"
        " studio_id=excluded.studio_id, studio_name=excluded.studio_name,"
        " details=excluded.details,"
        " production_date=excluded.production_date,"
        " director=excluded.director,"
        " images_json=excluded.images_json,"
        " urls_json=excluded.urls_json, tags_json=excluded.tags_json,"
        " last_seen_at=excluded.last_seen_at,"
        " metadata_at=excluded.metadata_at,"
        " cover_url=excluded.cover_url",
        (
            endpoint,
            scene_id,
            code,
            _dedupe_key(endpoint, scene_id, code),
            _optional_text(scene.get("title"), 500),
            _optional_text(scene.get("release_date"), 20),
            int(duration),
            studio_id,
            studio_name,
            details,
            production_date,
            director,
            json.dumps(images, ensure_ascii=False),
            json.dumps(urls, ensure_ascii=False),
            json.dumps(tags, ensure_ascii=False),
            now,
            now,
            now,
            images[0] if images else "",
        ),
    )

    # No usable source means no gallery, ever: record that on the row so the
    # UI knows before asking. A scene that gains a link goes back to "unknown".
    if _r18_json_url(urls):
        conn.execute(
            "UPDATE scenes SET shots_status = ''"
            " WHERE endpoint = ? AND box_scene_id = ?"
            " AND shots_status = 'nosource'",
            (endpoint, scene_id),
        )
    else:
        conn.execute(
            "UPDATE scenes SET shots_status = 'nosource'"
            " WHERE endpoint = ? AND box_scene_id = ?"
            " AND shots_status = ''",
            (endpoint, scene_id),
        )

    conn.execute(
        "DELETE FROM scene_performers WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    )
    for performer in performers:
        if not isinstance(performer, dict):
            continue
        try:
            performer_id = _id_text(performer.get("id"), "performer id")
        except ValueError:
            continue
        conn.execute(
            "INSERT OR IGNORE INTO scene_performers"
            "(endpoint, box_scene_id, box_performer_id) VALUES(?, ?, ?)",
            (endpoint, scene_id, performer_id),
        )
        _upsert_box_performer(conn, endpoint, performer, now)

    if studio_id:
        conn.execute(
            "INSERT INTO box_studios(endpoint, box_studio_id, name, image)"
            " VALUES(?, ?, ?, ?)"
            " ON CONFLICT(endpoint, box_studio_id) DO UPDATE SET"
            " name=CASE WHEN excluded.name!='' THEN excluded.name"
            "      ELSE box_studios.name END",
            (endpoint, studio_id, studio_name, ""),
        )

    return existed


def _catalog_upsert(conn, payload):
    endpoint = _part(payload, "endpoint")
    scenes = payload.get("scenes")
    if not isinstance(scenes, list):
        raise ValueError("catalog.upsert needs a scenes list")

    now = now_ms()
    upserted = 0
    known = 0
    errors = []
    with conn:
        for index, scene in enumerate(scenes[:MAX_PAGE_SCENES]):
            try:
                if _upsert_scene(conn, endpoint, scene, now):
                    known += 1
                upserted += 1
            except Exception as exc:  # one bad row must not lose the page
                errors.append("scene {}: {}".format(index, exc))
    if len(scenes) > MAX_PAGE_SCENES:
        errors.append("page truncated to {} scenes".format(MAX_PAGE_SCENES))
    return {"upserted": upserted, "known": known, "errors": errors}


def _catalog_where(payload):
    clauses = []
    params = []
    endpoint = payload.get("endpoint")
    if isinstance(endpoint, str) and endpoint:
        clauses.append("s.endpoint = ?")
        params.append(endpoint.strip().lower())
    performer = payload.get("performer")
    if isinstance(performer, str) and performer:
        clauses.append(
            "EXISTS (SELECT 1 FROM scene_performers sp"
            " WHERE sp.endpoint=s.endpoint"
            " AND sp.box_scene_id=s.box_scene_id"
            " AND sp.box_performer_id=?)"
        )
        params.append(performer.strip().lower())
    studio = payload.get("studio")
    if isinstance(studio, str) and studio:
        clauses.append("s.studio_id = ?")
        params.append(studio.strip().lower())
    since = payload.get("since")
    if isinstance(since, str) and since:
        clauses.append("s.release_date >= ?")
        params.append(since)
    if payload.get("missing_only") is True:
        clauses.append(
            "NOT EXISTS (SELECT 1 FROM owned_keys o"
            " WHERE o.key = lower(s.endpoint || ':' || s.box_scene_id))"
        )
        clauses.append(
            "NOT EXISTS (SELECT 1 FROM owned_keys o WHERE o.key = s.dedupe_key)"
        )
    return clauses, params


def _scene_row(conn, row):
    endpoint = row[0]
    scene_id = row[1]
    performers = [
        {
            "id": item[0],
            "name": item[1],
            "image": item[2],
            "gender": item[3],
            "birth_date": item[4],
            "country": item[5],
            "image_local": item[6] or "",
        }
        for item in conn.execute(
            "SELECT sp.box_performer_id, COALESCE(bp.name, ''),"
            " COALESCE(bp.image, ''), COALESCE(bp.gender, ''),"
            " COALESCE(bp.birth_date, ''), COALESCE(bp.country, ''),"
            " COALESCE(f.rel_path, '')"
            " FROM scene_performers sp"
            " LEFT JOIN box_performers bp"
            "   ON bp.endpoint=sp.endpoint"
            "  AND bp.box_performer_id=sp.box_performer_id"
            " LEFT JOIN image_files f ON f.source_url = bp.image"
            " WHERE sp.endpoint=? AND sp.box_scene_id=?"
            " ORDER BY sp.box_performer_id",
            (endpoint, scene_id),
        )
    ]
    return {
        "endpoint": endpoint,
        "id": scene_id,
        "code": row[2],
        "dedupe_key": row[3],
        "title": row[4],
        "release_date": row[5],
        "duration": row[6] or 0,
        "studio": {"id": row[7] or "", "name": row[8] or ""},
        "details": row[9],
        "production_date": row[10] or "",
        "director": row[11] or "",
        "images": json.loads(row[12] or "[]"),
        "urls": _attach_icon_locals(
            conn, _url_list(json.loads(row[13] or "[]"), MAX_URLS)
        ),
        "tags": [
            tag if isinstance(tag, dict) else {"id": "", "name": str(tag)}
            for tag in json.loads(row[14] or "[]")
        ],
        "first_seen_at": row[15],
        "last_seen_at": row[16],
        "shots_status": row[17] or "",
        "cover_local": (row[18] if len(row) > 18 else "") or "",
        "performers": performers,
    }


def _catalog_query(conn, payload):
    clauses, params = _catalog_where(payload)
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""

    limit = payload.get("limit", 100)
    if not isinstance(limit, int) or limit <= 0:
        limit = 100
    limit = min(limit, 500)
    offset = payload.get("offset", 0)
    if not isinstance(offset, int) or offset < 0:
        offset = 0

    count = conn.execute(
        "SELECT COUNT(*) FROM scenes s" + where, params
    ).fetchone()[0]
    rows = conn.execute(
        "SELECT s.endpoint, s.box_scene_id, s.code, s.dedupe_key, s.title,"
        " s.release_date, s.duration, s.studio_id, s.studio_name, s.details,"
        " s.production_date, s.director,"
        " s.images_json, s.urls_json, s.tags_json,"
        " s.first_seen_at, s.last_seen_at, s.shots_status,"
        " COALESCE(f.rel_path, '')"
        " FROM scenes s"
        " LEFT JOIN image_files f ON f.source_url = s.cover_url" + where +
        " ORDER BY s.release_date DESC, s.box_scene_id"
        " LIMIT ? OFFSET ?",
        params + [limit, offset],
    ).fetchall()

    return {
        "count": count,
        "scenes": [_scene_row(conn, row) for row in rows],
    }


def _catalog_scene(conn, payload):
    """One scene with everything the modal shows, for a catalog-only open."""
    endpoint = _part(payload, "endpoint")
    scene_id = _text(payload, "scene_id").strip()
    row = conn.execute(
        "SELECT s.endpoint, s.box_scene_id, s.code, s.dedupe_key, s.title,"
        " s.release_date, s.duration, s.studio_id, s.studio_name, s.details,"
        " s.production_date, s.director,"
        " s.images_json, s.urls_json, s.tags_json,"
        " s.first_seen_at, s.last_seen_at, s.shots_status,"
        " COALESCE(f.rel_path, '')"
        " FROM scenes s"
        " LEFT JOIN image_files f ON f.source_url = s.cover_url"
        " WHERE s.endpoint=? AND s.box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    return {"scene": _scene_row(conn, row) if row else None}


def _r18_json_url(urls):
    """Map an r18.dev page URL from the scene to its JSON endpoint.

    This is a URL rewrite, not an id we own:
    `/detail/-/id=<X>/` -> `/detail/-/combined=<X>/json`. Scenes without an
    r18.dev link have no screenshots; nothing is derived from the code.
    """
    for item in urls or []:
        url = item.get("url") if isinstance(item, dict) else item
        match = R18_DETAIL_RE.search(str(url or ""))
        if match:
            return "{}/combined={}/json".format(
                R18_DETAIL_BASE, match.group(1)
            )
    return None


def _r18_gallery(json_url):
    """One request to r18.dev; [] means "this work has no gallery"."""
    request = urllib.request.Request(
        json_url, headers={"User-Agent": "stashDiscover-ravend"}
    )
    with urllib.request.urlopen(request, timeout=SHOTS_TIMEOUT_S) as response:
        payload = json.loads(response.read().decode("utf-8", "replace"))
    gallery = payload.get("gallery") if isinstance(payload, dict) else None
    if not isinstance(gallery, list):
        return []
    urls = []
    for entry in gallery[:SHOTS_MAX]:
        # r18 already returns the full-size URL; use it as-is.
        shot = str(
            (entry or {}).get("image_full")
            or (entry or {}).get("image_thumb")
            or ""
        )
        if shot.startswith("https://") and shot not in urls:
            urls.append(shot)
    return urls


def _write_shots(conn, endpoint, scene_id, urls, status, now):
    with conn:
        conn.execute(
            "UPDATE scenes SET shots_json=?, shots_at=?, shots_status=?"
            " WHERE endpoint=? AND box_scene_id=?",
            (json.dumps(urls, ensure_ascii=False), now, status, endpoint, scene_id),
        )


def _shots_fetch(conn, payload):
    """Screenshot URLs for one scene, cached on its row.

    "ok" and "nosource" live for 30 days, "none"/errors for one day; a `force`
    request bypasses the cache. "nosource" means the scene has no link the
    backend can query at all, so there is nothing to retry until the URL list
    changes (`_upsert_scene` clears it when a link appears).
    """
    endpoint = _part(payload, "endpoint")
    scene_id = _text(payload, "scene_id").strip()
    force = payload.get("force") is True
    row = conn.execute(
        "SELECT urls_json, shots_json, shots_at, shots_status FROM scenes"
        " WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    if row is None:
        return {
            "json_url": "",
            "urls": [],
            "status": "missing",
            "fetched_at": 0,
            "cached": False,
        }

    now = now_ms()
    status = str(row[3] or "")
    fetched_at = int(row[2] or 0)
    ttl = (
        SHOTS_TTL_MS if status in ("ok", "nosource") else SHOTS_MISS_TTL_MS
    )
    json_url = _r18_json_url(
        _url_list(json.loads(row[0] or "[]"), MAX_URLS)
    ) or ""

    # A stale "nosource" with a link now present is refetched.
    if (
        not force
        and status
        and now - fetched_at < ttl
        and not (status == "nosource" and json_url)
    ):
        try:
            cached = json.loads(row[1] or "[]")
        except ValueError:
            cached = []
        urls = [
            url
            for url in cached
            if isinstance(url, str) and url.startswith("https://")
        ]
        return {
            "json_url": json_url,
            "urls": urls[:SHOTS_MAX],
            "status": status,
            "fetched_at": fetched_at,
            "cached": True,
        }

    if not json_url:
        _write_shots(conn, endpoint, scene_id, [], "nosource", now)
        return {
            "json_url": "",
            "urls": [],
            "status": "nosource",
            "fetched_at": now,
            "cached": False,
        }

    error = ""
    try:
        urls = _r18_gallery(json_url)
        status = "ok" if urls else "none"
    except Exception as exc:  # network, proxy, non-JSON: cache the failure
        urls = []
        status = "error"
        error = str(exc)[:300]
    _write_shots(conn, endpoint, scene_id, urls, status, now)
    return {
        "json_url": json_url,
        "urls": urls,
        "status": status,
        "fetched_at": now,
        "cached": False,
        "error": error,
    }


def _catalog_remove(conn, payload):
    """Remove specific catalog rows (used by tests and cleanup tools).

    Unlike `catalog.clear`, this leaves every other source and scene alone:
    `payload = {"endpoint": "...", "scenes": ["id", ...]}`.
    """
    endpoint = _part(payload, "endpoint").strip().lower()
    scenes = payload.get("scenes")
    if not endpoint or not isinstance(scenes, list):
        raise ValueError("catalog.remove needs an endpoint and a scenes list")
    ids = [str(item) for item in scenes if str(item)]
    if not ids:
        return {"removed": 0}
    placeholders = ",".join("?" for _ in ids)
    removed = 0
    with conn:
        for table, column in (
            ("scene_performers", "box_scene_id"),
            ("scenes", "box_scene_id"),
        ):
            cur = conn.execute(
                "DELETE FROM {} WHERE endpoint = ? AND {} IN ({})".format(
                    table, column, placeholders
                ),
                [endpoint] + ids,
            )
            if table == "scenes":
                removed = cur.rowcount
    return {"removed": removed}


def _catalog_clear(conn, _payload):
    """Drop the catalog and its bookkeeping; decisions are untouched."""
    with conn:
        for table in (
            "scene_performers",
            "scenes",
            "box_performers",
            "box_studios",
            "owned_keys",
            "sync_targets",
            "sync_runs",
            "sync_state",
        ):
            conn.execute("DELETE FROM {}".format(table))
    return {"ok": True}


def _catalog_replace_owned(conn, payload):
    keys = payload.get("keys")
    if not isinstance(keys, list):
        raise ValueError("catalog.replace_owned needs a keys list")
    now = now_ms()
    cleaned = []
    seen = set()
    for key in keys:
        if not isinstance(key, str):
            continue
        value = key.strip().lower()
        if value and value not in seen:
            seen.add(value)
            cleaned.append((value, now))
    with conn:
        conn.execute("DELETE FROM owned_keys")
        conn.executemany(
            "INSERT INTO owned_keys(key, updated_at) VALUES(?, ?)", cleaned
        )
    return {"count": len(cleaned)}


# ─── v2: sync bookkeeping ──────────────────────────────────────────────────


def _sync_targets(conn, payload):
    targets = payload.get("targets")
    if not isinstance(targets, list):
        raise ValueError("sync.targets needs a targets list")
    now = now_ms()
    added = 0
    with conn:
        for target in targets[:MAX_OPS]:
            if not isinstance(target, dict):
                continue
            try:
                endpoint = _part(target, "endpoint")
                kind = _text(target, "kind").strip().lower()
                target_id = _text(target, "target_id").strip().lower()
            except ValueError:
                continue
            cursor = conn.execute(
                "INSERT OR IGNORE INTO sync_targets"
                "(endpoint, kind, target_id, cursor_page, status)"
                " VALUES(?, ?, ?, 1, 'idle')",
                (endpoint, kind, target_id),
            )
            added += cursor.rowcount if cursor.rowcount > 0 else 0
    total = conn.execute("SELECT COUNT(*) FROM sync_targets").fetchone()[0]
    return {"added": added, "total": total, "at": now}


def _sync_next(conn, payload):
    clauses = ["status != 'running'"]
    params = []
    endpoint = payload.get("endpoint")
    if isinstance(endpoint, str) and endpoint:
        clauses.append("endpoint = ?")
        params.append(endpoint.strip().lower())
    row = conn.execute(
        "SELECT endpoint, kind, target_id, cursor_page, last_synced_at,"
        " last_full_at, status, error"
        " FROM sync_targets WHERE " + " AND ".join(clauses) +
        " ORDER BY (last_synced_at IS NULL) DESC, last_synced_at ASC,"
        " endpoint, kind, target_id LIMIT 1",
        params,
    ).fetchone()
    if not row:
        return {"target": None}
    return {
        "target": {
            "endpoint": row[0],
            "kind": row[1],
            "target_id": row[2],
            "cursor_page": row[3],
            "last_synced_at": row[4],
            "last_full_at": row[5],
            "status": row[6],
            "error": row[7],
        }
    }


def _sync_report(conn, payload):
    endpoint = _part(payload, "endpoint")
    kind = _text(payload, "kind").strip().lower()
    target_id = _text(payload, "target_id").strip().lower()
    now = now_ms()
    cursor = payload.get("cursor_page", 1)
    if not isinstance(cursor, int) or cursor < 1:
        cursor = 1
    status = _optional_text(payload.get("status"), 20) or "done"
    error = _optional_text(payload.get("error"), 500)
    last_synced = payload.get("last_synced_at")
    if not isinstance(last_synced, (int, float)) or last_synced <= 0:
        last_synced = now
    last_full = payload.get("last_full_at")
    if not isinstance(last_full, (int, float)) or last_full <= 0:
        last_full = None
    started = payload.get("started_at")
    if not isinstance(started, (int, float)) or started <= 0:
        started = now
    pages = payload.get("pages", 0)
    upserts = payload.get("upserts", 0)

    with conn:
        conn.execute(
            "UPDATE sync_targets SET cursor_page=?, last_synced_at=?,"
            " last_full_at=COALESCE(?, last_full_at), status=?, error=?"
            " WHERE endpoint=? AND kind=? AND target_id=?",
            (
                cursor,
                int(last_synced),
                int(last_full) if last_full else None,
                status,
                error,
                endpoint,
                kind,
                target_id,
            ),
        )
        conn.execute(
            "INSERT INTO sync_runs(endpoint, kind, target_id, started_at,"
            " finished_at, pages, upserts, status, error)"
            " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                endpoint,
                kind,
                target_id,
                int(started),
                now,
                int(pages) if isinstance(pages, int) else 0,
                int(upserts) if isinstance(upserts, int) else 0,
                status,
                error,
            ),
        )
    return {"ok": True}


# ─── v8: local image cache ──────────────────────────────────────────────────
# Covers and performer photos are written under assets/cache and served by
# Stash's own plugin-asset route, so the browser never requests the box CDN.
# The files are content-addressed by source URL; image_files keeps the ledger.

IMAGE_BATCH = 6
IMAGE_WORKERS = 4
IMAGE_MAX_BYTES = 4 * 1024 * 1024
IMAGE_CACHE_BUDGET = 2 * 1024 * 1024 * 1024
IMAGE_TIMEOUT_S = 15
IMAGE_ERROR_TTL_MS = 3600 * 1000
IMAGE_UA = "stashDiscover-ravend"
IMAGE_EXT = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
}


def _asset_root(plugin_dir):
    """assets/ inside the plugin directory, with the cache folder present."""
    root = os.path.join(plugin_dir, "assets")
    os.makedirs(os.path.join(root, "cache"), exist_ok=True)
    return root


def image_fetch(url):
    """Download one image; kept separate so tests can replace it."""
    request = urllib.request.Request(
        url, headers={"User-Agent": IMAGE_UA, "Accept": "image/*"}
    )
    with urllib.request.urlopen(request, timeout=IMAGE_TIMEOUT_S) as response:
        content_type = (response.headers.get("Content-Type") or "")
        content_type = content_type.split(";")[0].strip().lower()
        ext = IMAGE_EXT.get(content_type)
        if not ext:
            raise ValueError("unsupported image type: {}".format(content_type))
        data = response.read(IMAGE_MAX_BYTES + 1)
    if not data:
        raise ValueError("empty image")
    if len(data) > IMAGE_MAX_BYTES:
        raise ValueError("image too large")
    return data, content_type, ext


def _image_record(conn, url, rel_path, content_type, size, status, now):
    conn.execute(
        "INSERT INTO image_files"
        "(source_url, rel_path, content_type, bytes, status, fetched_at,"
        " accessed_at)"
        " VALUES(?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(source_url) DO UPDATE SET"
        " rel_path=excluded.rel_path, content_type=excluded.content_type,"
        " bytes=excluded.bytes, status=excluded.status,"
        " fetched_at=excluded.fetched_at, accessed_at=excluded.accessed_at",
        (url, rel_path, content_type, size, status, now, now),
    )


def _image_trim(conn, root, budget):
    """Drop least-recently-used files until the cache is back under budget."""
    total = conn.execute(
        "SELECT COALESCE(SUM(bytes), 0) FROM image_files WHERE status='ok'"
    ).fetchone()[0] or 0
    if total <= budget:
        return 0
    target = int(budget * 0.9)
    removed = 0
    for url, rel_path, size in conn.execute(
        "SELECT source_url, rel_path, bytes FROM image_files"
        " WHERE status='ok' ORDER BY accessed_at ASC"
    ).fetchall():
        if total <= target:
            break
        if rel_path:
            try:
                os.remove(os.path.join(root, rel_path))
            except OSError:
                pass
        conn.execute("DELETE FROM image_files WHERE source_url=?", (url,))
        total -= size
        removed += 1
    return removed


_MISSING_SQL = (
    "SELECT cover_url FROM ("
    " SELECT s.cover_url AS cover_url FROM scenes s"
    " WHERE s.cover_url != '' AND NOT EXISTS ("
    "   SELECT 1 FROM image_files f WHERE f.source_url = s.cover_url"
    "   AND (f.status = 'ok' OR f.fetched_at > ?))"
    " UNION"
    " SELECT bp.image AS cover_url FROM box_performers bp"
    " WHERE bp.image != '' AND NOT EXISTS ("
    "   SELECT 1 FROM image_files f WHERE f.source_url = bp.image"
    "   AND (f.status = 'ok' OR f.fetched_at > ?))"
    ")"
)


def _missing_image_urls(conn, limit, now):
    """URLs with no file and no recent failure, capped at `limit`."""
    rows = conn.execute(
        _MISSING_SQL + " LIMIT ?",
        (now - IMAGE_ERROR_TTL_MS, now - IMAGE_ERROR_TTL_MS, limit),
    ).fetchall()
    return [row[0] for row in rows if row[0]]


def _missing_image_count(conn, now):
    row = conn.execute(
        "SELECT COUNT(*) FROM (" + _MISSING_SQL + ")",
        (now - IMAGE_ERROR_TTL_MS, now - IMAGE_ERROR_TTL_MS),
    ).fetchone()
    return row[0] or 0


def _image_ensure(conn, payload, plugin_dir):
    root = _asset_root(plugin_dir)
    urls = payload.get("urls")
    urls = urls if isinstance(urls, list) else []
    now = now_ms()
    missing_mode = payload.get("missing") is True
    limit = payload.get("limit")
    if not isinstance(limit, int) or limit <= 0:
        limit = IMAGE_BATCH
    limit = min(limit, 20)
    if missing_mode:
        urls = _missing_image_urls(conn, limit, now)
    files = {}
    errors = {}
    missing = []
    for raw in urls[:limit]:
        url = raw.strip() if isinstance(raw, str) else ""
        if not url.startswith(("http://", "https://")):
            continue
        if url in files or url in errors or any(item[0] == url for item in missing):
            continue
        row = conn.execute(
            "SELECT rel_path, status, fetched_at FROM image_files"
            " WHERE source_url=?",
            (url,),
        ).fetchone()
        if row:
            rel_path, status, fetched_at = row
            if (
                status == "ok"
                and rel_path
                and os.path.exists(os.path.join(root, rel_path))
            ):
                conn.execute(
                    "UPDATE image_files SET accessed_at=? WHERE source_url=?",
                    (now, url),
                )
                files[url] = rel_path
                continue
            if status != "ok" and now - (fetched_at or 0) < IMAGE_ERROR_TTL_MS:
                errors[url] = status
                continue
        missing.append((url, None))

    # The box CDN answers slowly from the Stash host (the route may be a
    # proxy), so fetch the batch in parallel; the database stays on the main
    # thread. Sequential fetching made eight covers take over a minute.
    if missing:
        with concurrent.futures.ThreadPoolExecutor(
            max_workers=IMAGE_WORKERS
        ) as pool:
            futures = {url: pool.submit(image_fetch, url) for url, _ in missing}
            for url, _ in missing:
                try:
                    data, content_type, ext = futures[url].result()
                except Exception as exc:
                    message = str(exc)[:200] or "fetch failed"
                    _image_record(conn, url, "", "", 0, "error", now)
                    errors[url] = message
                    continue
                name = hashlib.sha1(url.encode("utf-8")).hexdigest() + "." + ext
                rel_path = "cache/" + name
                target = os.path.join(root, "cache", name)
                temp = target + ".tmp-" + str(os.getpid())
                with open(temp, "wb") as handle:
                    handle.write(data)
                os.replace(temp, target)
                _image_record(
                    conn, url, rel_path, content_type, len(data), "ok", now
                )
                files[url] = rel_path

    conn.commit()
    evicted = _image_trim(conn, root, IMAGE_CACHE_BUDGET)
    conn.commit()
    result = {"files": files, "errors": errors, "evicted": evicted}
    if missing_mode:
        result["remaining"] = _missing_image_count(conn, now_ms())
    return result


def _image_reconcile(conn, plugin_dir):
    """Drop ledger rows whose file is gone and files nothing references."""
    root = _asset_root(plugin_dir)
    keep = set()
    removed_rows = 0
    for url, rel_path in conn.execute(
        "SELECT source_url, rel_path FROM image_files WHERE status='ok'"
    ).fetchall():
        if rel_path and os.path.exists(os.path.join(root, rel_path)):
            keep.add(os.path.basename(rel_path))
        else:
            conn.execute("DELETE FROM image_files WHERE source_url=?", (url,))
            removed_rows += 1
    removed_files = 0
    cache_dir = os.path.join(root, "cache")
    try:
        for entry in os.listdir(cache_dir):
            if entry in keep:
                continue
            try:
                os.remove(os.path.join(cache_dir, entry))
                removed_files += 1
            except OSError:
                pass
    except OSError:
        pass
    conn.commit()
    return {"rows": removed_rows, "files": removed_files}


def run(op, payload, plugin_dir):
    """Entry point used by the plugin's main dispatcher.

    Raises on an unknown op or an unreadable database; the caller turns the
    exception into the single `{"error": ...}` line on stdout.
    """
    op = (op or "load").strip().lower()
    payload = payload if isinstance(payload, dict) else {}

    conn = connect(db_path(plugin_dir))
    try:
        ensure_schema(conn)
        if op == "load":
            return _load(conn)
        if op == "patch":
            return _patch(conn, payload)
        if op == "prune_read":
            return _prune_read(conn, payload)
        if op == "catalog.upsert":
            return _catalog_upsert(conn, payload)
        if op == "catalog.query":
            return _catalog_query(conn, payload)
        if op == "catalog.scene":
            return _catalog_scene(conn, payload)
        if op == "shots.fetch":
            return _shots_fetch(conn, payload)
        if op == "image.ensure":
            return _image_ensure(conn, payload, plugin_dir)
        if op == "image.reconcile":
            return _image_reconcile(conn, plugin_dir)
        if op == "catalog.replace_owned":
            return _catalog_replace_owned(conn, payload)
        if op == "catalog.remove":
            return _catalog_remove(conn, payload)
        if op == "catalog.clear":
            return _catalog_clear(conn, payload)
        if op == "sync.targets":
            return _sync_targets(conn, payload)
        if op == "sync.next":
            return _sync_next(conn, payload)
        if op == "sync.report":
            return _sync_report(conn, payload)
        raise ValueError("unknown store op: {}".format(op))
    finally:
        conn.close()
