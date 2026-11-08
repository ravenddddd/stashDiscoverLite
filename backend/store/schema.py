"""The database schema.

v20 is the target shape, not a step on the way to it: the project has never
been released, so the migration drops everything an earlier development build
left behind and recreates the tables the design calls for. There is no
backfill, no column-by-column rewrite and no upgrade path to maintain.

A row is a card: one (source, box scene) pair, with no URL identity and no
cross-source merge. `feed` says whether a subscription crawl is why the row is
here. `stash_key` is the ownership key, computed at write time so the filter is
an index lookup.

The reasoning is in doc/schema.md and doc/architecture.md.
"""

import sqlite3

SCHEMA_VERSION = 20

_TABLES = (
    "scenes",
    "trend",
    "owned_keys",
    "decisions",
    "sync_state",
    "stream_state",
    "scene_performers",
    "box_performers",
    "box_studios",
    "image_files",
)

# Names earlier builds created. v20 deletes them and then creates the target
# schema; a fresh database simply has none of them.
_LEGACY_TABLES = (
    "scene_urls",
    "owned_urls",
    "owned_meta",
    "rank_snapshots",
    "rank_rows",
    "sync_targets",
    "sync_runs",
    "sync_jobs",
    "sync_heartbeat",
    "sync_schedule",
    "prefs",
    "app_state",
    "ignore_scenes",
    "ignore_performers",
    "scene_details",
    "subscriptions",
    "followed",
    "read_marks",
) + _TABLES

_SCHEMA = """
CREATE TABLE IF NOT EXISTS scenes (
  endpoint TEXT NOT NULL,
  box_scene_id TEXT NOT NULL,
  code TEXT,
  title TEXT,
  release_date TEXT,
  duration INTEGER NOT NULL DEFAULT 0,
  studio_id TEXT,
  studio_name TEXT,
  details TEXT,
  production_date TEXT,
  director TEXT,
  images_json TEXT NOT NULL DEFAULT '[]',
  urls_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  cover_url TEXT NOT NULL DEFAULT '',
  stash_key TEXT NOT NULL DEFAULT '',
  shots_json TEXT NOT NULL DEFAULT '[]',
  shots_at INTEGER NOT NULL DEFAULT 0,
  shots_status TEXT NOT NULL DEFAULT '',
  feed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (endpoint, box_scene_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS scenes_date ON scenes(endpoint, release_date DESC);
CREATE INDEX IF NOT EXISTS scenes_feed ON scenes(feed, release_date DESC);
CREATE INDEX IF NOT EXISTS scenes_stash_key ON scenes(stash_key);

CREATE TABLE IF NOT EXISTS trend (
  endpoint TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, scene_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS trend_rank ON trend(endpoint, rank);

CREATE TABLE IF NOT EXISTS owned_keys (
  key TEXT PRIMARY KEY
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS decisions (
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (kind, key)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS decisions_by_key ON decisions(key);

CREATE TABLE IF NOT EXISTS sync_state (
  key TEXT PRIMARY KEY,
  at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS stream_state (
  endpoint TEXT NOT NULL,
  stream TEXT NOT NULL,
  pages INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  total_released INTEGER,
  fetched_at INTEGER NOT NULL DEFAULT 0,
  lock_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (endpoint, stream)
) WITHOUT ROWID;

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
  gender TEXT,
  birth_date TEXT,
  country TEXT,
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

CREATE TABLE IF NOT EXISTS image_files (
  source_url TEXT PRIMARY KEY,
  rel_path TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT '',
  bytes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  fetched_at INTEGER NOT NULL DEFAULT 0,
  accessed_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
"""


def _drop_tables(conn):
    for table in _LEGACY_TABLES:
        conn.execute("DROP TABLE IF EXISTS {}".format(table))


def _migrate_v20(conn):
    _drop_tables(conn)
    conn.executescript(_SCHEMA)


MIGRATIONS = ((20, _migrate_v20),)


def reset(conn, drop_files=False):
    """Drop every table and recreate the current schema (`debug.reset`).

    `conn` is expected to be a fresh connection; the caller keeps the file.
    """
    _drop_tables(conn)
    conn.executescript(_SCHEMA)
    conn.execute("PRAGMA user_version = {}".format(SCHEMA_VERSION))
    if drop_files:
        conn.execute("DELETE FROM image_files")
    conn.commit()
    return SCHEMA_VERSION


def ensure_schema(conn):
    """Bring the database up to SCHEMA_VERSION and return the version."""
    version = conn.execute("PRAGMA user_version").fetchone()[0] or 0
    if version >= SCHEMA_VERSION:
        return version
    for target, migrate in MIGRATIONS:
        if version < target:
            try:
                migrate(conn)
            except sqlite3.Error:
                conn.rollback()
                raise
    conn.execute("PRAGMA user_version = {}".format(SCHEMA_VERSION))
    conn.commit()
    return SCHEMA_VERSION
