"""The database schema, as an ordered list of migrations.

Each entry is a version and the step that brings an older database up to it.
`ensure_schema` walks the list in order and records the final version; every
step is idempotent, because two plugin processes can race on the first call.

The reasoning behind the tables is in doc/schema.md.
"""

import json
import sqlite3

from ..services import r18
from ..services import urls as url_service
from . import fields

SCHEMA_VERSION = 19

# v1 holds decisions only: what the browser used to keep in localStorage.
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
_SCHEMA_V3 = ("ALTER TABLE scenes ADD COLUMN duration INTEGER NOT NULL DEFAULT 0",)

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

# v9: the ownership filter compared `lower(endpoint || ':' || box_scene_id)`
# against owned_keys, which cannot use an index. The key is now a column,
# written on upsert and indexed, so "missing only" is an index lookup.
_SCHEMA_V9 = (
    "ALTER TABLE scenes ADD COLUMN stash_key TEXT NOT NULL DEFAULT ''",
    "CREATE INDEX IF NOT EXISTS scenes_stash_key ON scenes(stash_key)",
)

def _statements(conn, statements):
    """Run DDL that may already be applied; anything else is a real error."""
    for statement in statements:
        try:
            conn.execute(statement)
        except sqlite3.OperationalError as exc:
            # A partial migration may have added one of these columns already,
            # and a fresh database created at a later version has all of them.
            if "duplicate column" not in str(exc).lower():
                raise


def _migrate_v1(conn):
    conn.executescript(_SCHEMA_V1)


def _migrate_v2(conn):
    conn.executescript(_SCHEMA_V2)


def _migrate_v3(conn):
    _statements(conn, _SCHEMA_V3)


def _migrate_v4(conn):
    _statements(conn, _SCHEMA_V4)


def _migrate_v5(conn):
    _statements(conn, _SCHEMA_V5)


def _migrate_v6(conn):
    """Old rows learn whether they ever had a screenshot source."""
    for endpoint, scene_id, urls_json in conn.execute(
        "SELECT endpoint, box_scene_id, urls_json FROM scenes"
        " WHERE shots_status = ''"
    ).fetchall():
        try:
            urls = fields.url_list(
                json.loads(urls_json or "[]"), fields.MAX_URLS
            )
        except ValueError:
            continue
        if not r18.r18_json_url(urls):
            conn.execute(
                "UPDATE scenes SET shots_status = 'nosource'"
                " WHERE endpoint = ? AND box_scene_id = ?"
                " AND shots_status = ''",
                (endpoint, scene_id),
            )


def _migrate_v7(conn):
    _statements(conn, _SCHEMA_V7)


def _migrate_v8(conn):
    _statements(conn, _SCHEMA_V8)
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
            (fields.optional_text(cover, 2000), endpoint, scene_id),
        )


def _migrate_v9(conn):
    _statements(conn, _SCHEMA_V9)
    # Backfill the key for rows written before the column existed.
    conn.execute(
        "UPDATE scenes SET stash_key = lower(endpoint || ':' || box_scene_id)"
        " WHERE stash_key = ''"
    )


def _migrate_v10(conn):
    # The read/unread records are gone; drop what an earlier version created.
    conn.execute("DROP TABLE IF EXISTS read_marks")


# v11: a film's identity is the set of pages it points at, not its row.
# `scene_urls` holds one row per (scene, normalized URL); two rows are the same
# film when their keys intersect. `dedupe_key` stays for display and for rows
# that carry no URL. See doc/schema.md.
_SCHEMA_V11 = """
CREATE TABLE IF NOT EXISTS scene_urls (
  endpoint TEXT NOT NULL,
  box_scene_id TEXT NOT NULL,
  url_key TEXT NOT NULL,
  PRIMARY KEY (endpoint, box_scene_id, url_key),
  FOREIGN KEY (endpoint, box_scene_id)
    REFERENCES scenes(endpoint, box_scene_id) ON DELETE CASCADE
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS scene_urls_by_key ON scene_urls(url_key);
"""


def _migrate_v11(conn):
    conn.executescript(_SCHEMA_V11)
    # Backfill: every stored row's listed URLs plus its own source page.
    rows = conn.execute(
        "SELECT endpoint, box_scene_id, urls_json FROM scenes"
    ).fetchall()
    for endpoint, scene_id, urls_json in rows:
        try:
            listed = json.loads(urls_json or "[]")
        except ValueError:
            listed = []
        for key in url_service.scene_keys(endpoint, scene_id, listed):
            conn.execute(
                "INSERT OR IGNORE INTO scene_urls"
                "(endpoint, box_scene_id, url_key) VALUES(?, ?, ?)",
                (endpoint, scene_id, key),
            )


# v12: the library side of the same identity. `owned_keys` says which scenes
# are in the library; `owned_urls` says which *pages* are, derived from the
# catalog rows those keys point at. No client change: the keys already arrive,
# and the URLs of the row they name are already stored.
_SCHEMA_V12 = """
CREATE TABLE IF NOT EXISTS owned_urls (
  url_key TEXT PRIMARY KEY,
  scene_id TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS owned_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
"""


def _migrate_v12(conn):
    conn.executescript(_SCHEMA_V12)


# v13: wanted and ignored as one decision per film, keyed the same way identity
# is: by every page the film carries. `key_kind='row'` exists for a decision
# made before the row was ever synced; `catalog.upsert` expands it into pages
# as soon as the row arrives.
_SCHEMA_V13 = """
CREATE TABLE IF NOT EXISTS decisions (
  kind TEXT NOT NULL,
  key_kind TEXT NOT NULL,
  key TEXT NOT NULL,
  raw_url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (kind, key_kind, key)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS decisions_by_key ON decisions(key);
"""


def _migrate_v13(conn):
    conn.executescript(_SCHEMA_V13)


# v14: what the background crawler follows. A subscription is the plugin's own
# flag on a library entity — not Stash's favourite — and it is what decides
# whether an entity's filmography is refreshed without being asked.
_SCHEMA_V14 = """
CREATE TABLE IF NOT EXISTS subscriptions (
  entity_type TEXT NOT NULL,
  local_id TEXT NOT NULL,
  endpoint TEXT NOT NULL DEFAULT '',
  stash_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (entity_type, local_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS subscriptions_by_target
  ON subscriptions(endpoint, entity_type, stash_id);
"""


def _migrate_v14(conn):
    conn.executescript(_SCHEMA_V14)


# v15: what a source said was hot, and when it said it. A ranking is an
# observation, not a fact: the same film moves, and "trending" without a
# timestamp is a claim about forever. One snapshot per distinct ordering — a
# repeated capture that changes nothing is not stored twice.
_SCHEMA_V15 = """
CREATE TABLE IF NOT EXISTS rank_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL,
  list TEXT NOT NULL,
  captured_at INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  UNIQUE (endpoint, list, content_hash)
);

CREATE TABLE IF NOT EXISTS rank_rows (
  snapshot_id INTEGER NOT NULL,
  box_scene_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  PRIMARY KEY (snapshot_id, box_scene_id),
  FOREIGN KEY (snapshot_id)
    REFERENCES rank_snapshots(id) ON DELETE CASCADE
) WITHOUT ROWID;
"""


def _migrate_v15(conn):
    conn.executescript(_SCHEMA_V15)


# v16: the sync runs as jobs, not as whatever page happens to be open.
# One job runs at a time — claimed by a lease, so a crashed process cannot
# block the queue forever — and the schedules are stored beside it, because
# "did today's run happen?" has to survive a restart.
_SCHEMA_V16 = """
CREATE TABLE IF NOT EXISTS sync_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '',
  scenes_limit INTEGER NOT NULL DEFAULT 0,
  ignore_freshness INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  lease_at INTEGER,
  error TEXT,
  result TEXT
);

CREATE INDEX IF NOT EXISTS sync_jobs_queue
  ON sync_jobs(status, priority DESC, created_at);

CREATE TABLE IF NOT EXISTS sync_heartbeat (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS sync_schedule (
  key TEXT PRIMARY KEY,
  last_run_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
"""


def _migrate_v16(conn):
    conn.executescript(_SCHEMA_V16)


def _migrate_v17(conn):
    """Subscriptions moved onto the entity as a Stash custom field.

    The table was a second source of truth for a flag Stash can hold itself;
    with the flag on the performer or studio, the sync asks Stash and nothing
    has to be reconciled.
    """
    conn.execute("DROP TABLE IF EXISTS subscriptions")
    # v12 kept the hub cache in app_state, which `load` returns to the client.
    conn.execute("DELETE FROM app_state WHERE key = 'url_hubs'")


def _migrate_v18(conn):
    """The follow list is gone; a subscription is Stash's own field.

    The Following view and the performer panel's follow button were the only
    writers, and the sync never read a row of this table — it asks Stash for
    the custom field instead (v17, doc/schema.md).
    """
    conn.execute("DROP TABLE IF EXISTS followed")


def _migrate_v19(conn):
    """A row remembers which stream fetched it.

    The catalog is filled by two shapes of crawl: the walks that follow a
    subscription (an entity's filmography, the subscription-scoped `recent`
    group) and the one source-wide stream, `trending`. The page reads the table
    as "what I subscribed to is here", so a trending row — which exists only so
    the ranking has card fields to join — has to be tellable apart.
    """
    conn.execute(
        "ALTER TABLE scenes ADD COLUMN origin TEXT NOT NULL DEFAULT ''"
    )


MIGRATIONS = (
    (1, _migrate_v1),
    (2, _migrate_v2),
    (3, _migrate_v3),
    (4, _migrate_v4),
    (5, _migrate_v5),
    (6, _migrate_v6),
    (7, _migrate_v7),
    (8, _migrate_v8),
    (9, _migrate_v9),
    (10, _migrate_v10),
    (11, _migrate_v11),
    (12, _migrate_v12),
    (13, _migrate_v13),
    (14, _migrate_v14),
    (15, _migrate_v15),
    (16, _migrate_v16),
    (17, _migrate_v17),
    (18, _migrate_v18),
    (19, _migrate_v19),
)


def ensure_schema(conn):
    """Bring the database up to SCHEMA_VERSION and return the version."""
    version = conn.execute("PRAGMA user_version").fetchone()[0] or 0
    if version >= SCHEMA_VERSION:
        return version
    for target, migrate in MIGRATIONS:
        if version < target:
            migrate(conn)
    conn.execute("PRAGMA user_version = {}".format(SCHEMA_VERSION))
    conn.commit()
    return SCHEMA_VERSION
