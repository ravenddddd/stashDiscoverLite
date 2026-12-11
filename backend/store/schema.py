"""The database schema.

A row is a card: one (source, box scene) pair, with no URL identity and no
cross-source merge. `stash_key` is the ownership key, computed at write time so
the filter is an index lookup.

v22 removes the `feed` flag. "New releases of the people I follow" is a read
(one date window plus the subscribed entities' ids), not a mark on the row.

v23 adds `scene_tags`, so a tag can be subscribed and read like a performer or
studio: the ids are indexed, the same way `scene_performers` indexes them.

v24 gives `box_studios` the same profile columns `box_performers` got in v21:
the studio page shows aliases, links and its parent, and those cost one source
request kept as JSON.

v25 adds `box_tags`, the tag page's name and cached profile: a stash-box tag
carries a description, aliases and a category, none of which a card needs.

v26 adds `box_requests`, one row per HTTP attempt to a source: the settings
page's request statistics. The table is a log with seven-day retention, not
part of the catalog.

v27 adds `entity_states`, the mirror of the subscribed/ignored custom field
on the library's performers, studios and tags: one row per (source, entity),
so a list read can filter without touching Stash's database.

v28 adds `entity_states.local_id`, the local record the settings list
restores a state on. A v27 table built before the column existed claims to
be current, so the version check cannot repair it; this step can.

v31 adds `trailer_files`, the preview-trailer cache: data18's mp4 needs a
data18 Referer, so it is downloaded once into `assets/cache/trailers/` and
served from the plugin's own assets.

v32 adds `scenes.trailer_url`, the preview URL the last shot fetch discovered.
Storing it keeps a cached read from asking r18 or data18 again just to find
the same mp4.

v33 adds `scenes.shots_cache`, the cache policy of the rule that produced the
shots (`auto` or `always`), so a cached read knows whether the URLs are
browser-loadable or have to be localized again.

v34 adds the shot cache (`shot_files`, `assets/cache/shots/`) as its own pool,
separate from covers and entity images, and moves today's shot rows and files
out of `image_files` once. It also gives `trailer_files` a `status`/`error`
pair so a failed preview is not retried on every play.

v35 gives `trailer_files` a `total_bytes` column and lets a row sit in
`downloading` while a Stash task fetches it: `bytes` is the progress so far,
and the carousel polls the row to draw a progress bar.

v36 adds `downloads`, one row per scene the reader pushed to a downloader:
which provider took it, the torrent's identity, its save path and the last
state seen. It is the ledger the downloads view and the automatic import
read; one row per scene, because a scene is allowed one download at a time.

v37 gives a ledger row `local_id`, the library scene the import matched and
linked. The downloads view opens that scene once it exists; a row without one
is still waiting to be imported.

v40 gives a ledger row `warnings`, the entities an otherwise successful import
refused to attach because the match was ambiguous or the name already belongs
to another record. It stays apart from `error`, which means the row needs a
look.

v41 gives `stream_state` a `head_id`, the first row of the last head walk. A
refresh stops when it meets that row again, so rows another stream already
wrote no longer make it stop early.

v42 adds `request_results`, the hand-off between a caller outside a Stash job
and the one-request task it submits. The row is short-lived: the caller reads
and deletes it, and old rows are pruned.

v43 drops `sync_summary.truncated_count`: the subscription walk no longer has
a request budget, so nothing can be cut off by it.

v44 adds `performer_links`: the library's stash-box links and favourite flags,
mirrored out of Stash's database so a performers list can ask both per row.

v45 adds `scenes_list_cover`, a covering index over the scene columns a list
aggregation reads. The performers aggregation joins every stored scene to its
links and needs only `release_date` and `studio_id`; without the index SQLite
reads the whole row — details, JSON lists — once per link, and its plan
depends on statistics that can be months stale. The index keeps that read on
small pages and gives the planner a scenes-side path either way. This version
also runs one full `ANALYZE`: `PRAGMA optimize` only samples, and a database
whose `scenes` statistics were never refreshed keeps planning last year's
table.

v46 scrubs indexer API keys out of stored download sources. The push used to
keep the tracker's download URL verbatim; a Prowlarr, Jackett or generic
Torznab result carries its key in the query, and the ledger is read by the
downloads page and copied into backups. No reader needs the key — a torrent is
tracked by hash, id, tag or name — so existing rows are redacted here and new
pushes redact before they record.

v48 gives `source_caps` the failed-probe count and the next retry clock. The
status alone could not tell a source that failed once from one that has been
down for days, so a failed probe was retried at one fixed interval. The count
drives the backoff (one minute to one week); the clock is what every read path
checks before it asks the source anything.

v54 records the source's own `updated` timestamp on a scene and gives a
stream the two values incremental refresh needs: `baseline_at` (the source
time the full pass started) and `watermark` (the newest change the store has
processed). The source's list queries hide deleted rows and carry the scene's
update time, so a byte-for-byte list walk cannot see an edit in the middle; an
`UPDATED_AT`-ordered read bounded by the watermark can.

v55 stores the window a source search answered (`search_windows` and its
rows), so the search pane's filters, order and pages are applied by the same
store reads as every other list instead of over a client-side copy.

v56 records the local scene behind an owned key, so a read can draw the
library's own cover for an owned row instead of the source's.

v57 counts what a Sync pass attempted, failed and left partial, so the
settings summary can show a mixed pass instead of only its successful groups.

v58 records which indexer manager answered the search a direct push came
from, so the downloads page can show the same "(Prowlarr)"-style name the
Whisparr queue gives.

v59 adds `request_pacer`, each source's next allowed request moment, so the
spacing survives the process boundary a routed request crosses.

The reasoning is in doc/schema.md and doc/architecture.md.
"""

import json
import os
import sqlite3

from ..core.urls import redact_source

SCHEMA_VERSION = 59

_TABLES = (
    "scenes",
    "trend",
    "owned_keys",
    "decisions",
    "sync_state",
    "sync_summary",
    "source_caps",
    "stream_state",
    "scene_performers",
    "scene_tags",
    "box_performers",
    "box_studios",
    "box_tags",
    "box_requests",
    "image_files",
    "shot_files",
    "trailer_files",
    "entity_states",
    "performer_links",
    "downloads",
    "request_results",
    "request_pacer",
    "search_windows",
    "search_window_rows",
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
  trailer_url TEXT NOT NULL DEFAULT '',
  shots_cache TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (endpoint, box_scene_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS scenes_date ON scenes(endpoint, release_date DESC);
CREATE INDEX IF NOT EXISTS scenes_stash_key ON scenes(stash_key);
-- The list aggregations (the performers page, the co-stars list) reach a scene
-- by its id and read `release_date` and `studio_id` only. Covering those
-- columns keeps the join on small index pages instead of taking the whole row
-- (details, JSON lists) per link (v45).
CREATE INDEX IF NOT EXISTS scenes_list_cover
  ON scenes(endpoint, box_scene_id, release_date, studio_id);

CREATE TABLE IF NOT EXISTS trend (
  endpoint TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, scene_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS trend_rank ON trend(endpoint, rank);

CREATE TABLE IF NOT EXISTS owned_keys (
  key TEXT PRIMARY KEY,
  local_id TEXT NOT NULL DEFAULT ''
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
  at INTEGER NOT NULL,
  value TEXT NOT NULL DEFAULT ''
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS sync_summary (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  at INTEGER NOT NULL DEFAULT 0,
  groups_count INTEGER NOT NULL DEFAULT 0,
  attempted_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  partial_count INTEGER NOT NULL DEFAULT 0,
  pages_count INTEGER NOT NULL DEFAULT 0,
  rows_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS source_caps (
  endpoint TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'unknown',
  version TEXT NOT NULL DEFAULT '',
  build_type TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  probed_at INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS stream_state (
  endpoint TEXT NOT NULL,
  stream TEXT NOT NULL,
  pages INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER NOT NULL DEFAULT 0,
  lock_at INTEGER NOT NULL DEFAULT 0,
  head_id TEXT NOT NULL DEFAULT '',
  baseline_at TEXT NOT NULL DEFAULT '',
  watermark TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (endpoint, stream)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS entity_states (
  endpoint TEXT NOT NULL,
  kind TEXT NOT NULL,
  box_id TEXT NOT NULL,
  state TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  local_id TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, kind, box_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS performer_links (
  endpoint TEXT NOT NULL,
  box_performer_id TEXT NOT NULL,
  local_id TEXT NOT NULL,
  favorite INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, box_performer_id)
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

CREATE TABLE IF NOT EXISTS scene_tags (
  endpoint TEXT NOT NULL,
  box_scene_id TEXT NOT NULL,
  box_tag_id TEXT NOT NULL,
  PRIMARY KEY (endpoint, box_scene_id, box_tag_id),
  FOREIGN KEY (endpoint, box_scene_id)
    REFERENCES scenes(endpoint, box_scene_id) ON DELETE CASCADE
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS scene_tags_by_tag
  ON scene_tags(endpoint, box_tag_id);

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
  -- The performer page's extra fields, as the source returned them (v21).
  profile_json TEXT NOT NULL DEFAULT '',
  profile_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (endpoint, box_performer_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS box_studios (
  endpoint TEXT NOT NULL,
  box_studio_id TEXT NOT NULL,
  name TEXT,
  image TEXT,
  -- The studio page's extra fields, as the source returned them (v24).
  profile_json TEXT NOT NULL DEFAULT '',
  profile_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (endpoint, box_studio_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS box_tags (
  endpoint TEXT NOT NULL,
  box_tag_id TEXT NOT NULL,
  name TEXT,
  -- The tag page's extra fields, as the source returned them (v25).
  profile_json TEXT NOT NULL DEFAULT '',
  profile_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (endpoint, box_tag_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS box_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  endpoint TEXT NOT NULL,
  op TEXT NOT NULL DEFAULT '',
  caller TEXT NOT NULL DEFAULT '',
  attempt INTEGER NOT NULL DEFAULT 1,
  wait_ms INTEGER NOT NULL DEFAULT 0,
  retry_wait_ms INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL DEFAULT 'ok',
  bytes INTEGER NOT NULL DEFAULT 0,
  page INTEGER,
  per_page INTEGER,
  returned INTEGER,
  total INTEGER,
  error TEXT NOT NULL DEFAULT '',
  vars TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS box_requests_at ON box_requests(at);
CREATE INDEX IF NOT EXISTS box_requests_by_endpoint
  ON box_requests(endpoint, at);
CREATE INDEX IF NOT EXISTS box_requests_by_op ON box_requests(op, at);

CREATE TABLE IF NOT EXISTS image_files (
  source_url TEXT PRIMARY KEY,
  rel_path TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT '',
  bytes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  fetched_at INTEGER NOT NULL DEFAULT 0,
  accessed_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS shot_files (
  source_url TEXT PRIMARY KEY,
  rel_path TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT '',
  bytes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  fetched_at INTEGER NOT NULL DEFAULT 0,
  accessed_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS trailer_files (
  source_url TEXT PRIMARY KEY,
  rel_path TEXT NOT NULL DEFAULT '',
  bytes INTEGER NOT NULL DEFAULT 0,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  error TEXT NOT NULL DEFAULT '',
  fetched_at INTEGER NOT NULL DEFAULT 0,
  accessed_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- One row per scene the reader pushed to a downloader. `scene_key` is the
-- catalog's own key (`<endpoint>:<box scene id>`), so the row is found by the
-- same identity the rest of the store uses. `status` is the mapped state
-- (`downloading`, `done`, `importing`, `imported`, `error`, `untracked`,
-- `unknown`), and `state` keeps the provider's raw word for diagnosis.
-- The hand-off from a caller outside a Stash job to the one-request task it
-- submits. `data`/`error` are JSON, and the caller reads and deletes the row.
CREATE TABLE IF NOT EXISTS request_results (
  request_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT ''
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS request_results_at ON request_results(created_at);

-- The next moment a request may go to a source. A routed request is executed
-- by a fresh task process, so the in-process clock cannot space it. The
-- caller reserves its slot here first.
CREATE TABLE IF NOT EXISTS request_pacer (
  endpoint TEXT PRIMARY KEY,
  next_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS search_windows (
  endpoint TEXT NOT NULL,
  term TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (endpoint, term)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS search_window_rows (
  endpoint TEXT NOT NULL,
  term TEXT NOT NULL,
  box_scene_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  PRIMARY KEY (endpoint, term, box_scene_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS search_window_rows_rank
  ON search_window_rows(endpoint, term, rank);

CREATE TABLE IF NOT EXISTS downloads (
  scene_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  save_path TEXT NOT NULL DEFAULT '',
  torrent_hash TEXT NOT NULL DEFAULT '',
  torrent_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'untracked',
  state TEXT NOT NULL DEFAULT '',
  progress REAL NOT NULL DEFAULT 0,
  dlspeed INTEGER NOT NULL DEFAULT 0,
  eta INTEGER NOT NULL DEFAULT 0,
  content_path TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  warnings TEXT NOT NULL DEFAULT '[]',
  added_at INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER NOT NULL DEFAULT 0,
  completed_at INTEGER NOT NULL DEFAULT 0,
  imported_at INTEGER NOT NULL DEFAULT 0,
  local_id TEXT NOT NULL DEFAULT '',
  profile TEXT NOT NULL DEFAULT '',
  path_from TEXT NOT NULL DEFAULT '',
  path_to TEXT NOT NULL DEFAULT '',
  group_id TEXT NOT NULL DEFAULT '',
  group_name TEXT NOT NULL DEFAULT '',
  tag_ids TEXT NOT NULL DEFAULT '[]',
  claim_tag TEXT NOT NULL DEFAULT '',
  import_enabled INTEGER NOT NULL DEFAULT 1,
  external_id TEXT NOT NULL DEFAULT '',
  queue_id TEXT NOT NULL DEFAULT '',
  command_id TEXT NOT NULL DEFAULT '',
  track_upgrades INTEGER NOT NULL DEFAULT 0,
  upgraded_at INTEGER NOT NULL DEFAULT 0,
  quality TEXT NOT NULL DEFAULT '',
  indexer TEXT NOT NULL DEFAULT '',
  indexer_type TEXT NOT NULL DEFAULT '',
  external_path TEXT NOT NULL DEFAULT '',
  external_size INTEGER NOT NULL DEFAULT 0,
  import_file TEXT NOT NULL DEFAULT '',
  metadata_at INTEGER NOT NULL DEFAULT 0,
  generate_at INTEGER NOT NULL DEFAULT 0,
  scan_job_id TEXT NOT NULL DEFAULT ''
) WITHOUT ROWID;
"""


def _drop_tables(conn):
    for table in _LEGACY_TABLES:
        conn.execute("DROP TABLE IF EXISTS {}".format(table))


def _create(conn):
    """Run the target DDL, one statement at a time.

    `executescript` commits the open transaction before it runs and after it
    ends, which would leave a racing process able to drop the tables between
    our writes. Every statement here runs inside the caller's transaction
    instead, so an upgrade is all-or-nothing.
    """
    for statement in _SCHEMA.split(";"):
        if statement.strip():
            conn.execute(statement)


def _migrate_v20(conn):
    _drop_tables(conn)
    _create(conn)


def _migrate_v21(conn):
    """The performer page asks its source for the fields cards do not need.

    Kept as JSON rather than a dozen columns: nothing filters on them, they are
    read whole for one page, and a future source field needs no new migration.
    """
    for column, ddl in (
        ("profile_json", "TEXT NOT NULL DEFAULT ''"),
        ("profile_at", "INTEGER NOT NULL DEFAULT 0"),
    ):
        try:
            conn.execute(
                "ALTER TABLE box_performers ADD COLUMN {} {}".format(column, ddl)
            )
        except sqlite3.OperationalError as exc:
            if "duplicate column" not in str(exc).lower():
                raise


def _migrate_v22(conn):
    """Drop the `feed` column; the column's meaning moved to the read.

    SQLite 3.35 added `DROP COLUMN`. On an older runtime the column is left in
    place — nothing reads or writes it — so the upgrade still succeeds; the
    next fresh database simply has no such column.
    """
    conn.execute("DROP INDEX IF EXISTS scenes_feed")
    columns = {row[1] for row in conn.execute("PRAGMA table_info(scenes)")}
    if "feed" not in columns:
        return
    try:
        conn.execute("ALTER TABLE scenes DROP COLUMN feed")
    except sqlite3.OperationalError:
        # Older SQLite: keep the dead column rather than rebuild the table
        # (a rebuild would cascade-delete scene_performers through its FK).
        pass


def _migrate_v23(conn):
    """`scene_tags`: a tag can be subscribed, so its scenes need an index.

    The rows are already in `tags_json`; the backfill reads them with SQLite's
    JSON1 functions. A runtime without them (very old SQLite) skips the
    backfill: the table stays empty and a scene re-read fills it in, so the
    upgrade still succeeds rather than blocking every read.
    """
    conn.execute(
        "CREATE TABLE IF NOT EXISTS scene_tags ("
        " endpoint TEXT NOT NULL,"
        " box_scene_id TEXT NOT NULL,"
        " box_tag_id TEXT NOT NULL,"
        " PRIMARY KEY (endpoint, box_scene_id, box_tag_id),"
        " FOREIGN KEY (endpoint, box_scene_id)"
        "   REFERENCES scenes(endpoint, box_scene_id) ON DELETE CASCADE"
        ") WITHOUT ROWID"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS scene_tags_by_tag"
        " ON scene_tags(endpoint, box_tag_id)"
    )
    try:
        conn.execute(
            "INSERT OR IGNORE INTO scene_tags(endpoint, box_scene_id, box_tag_id)"
            " SELECT s.endpoint, s.box_scene_id, json_extract(t.value, '$.id')"
            " FROM scenes s, json_each(s.tags_json) t"
            " WHERE json_extract(t.value, '$.id') IS NOT NULL"
            " AND json_extract(t.value, '$.id') <> ''"
        )
    except sqlite3.OperationalError:
        # No JSON1: the next crawl of a scene writes its links.
        pass


def _migrate_v24(conn):
    """`box_studios` gains the studio page's cached profile.

    The same shape as the performer columns in v21: aliases, links and the
    parent relationship as JSON, read whole by one page and filtered by
    nothing.
    """
    for column, ddl in (
        ("profile_json", "TEXT NOT NULL DEFAULT ''"),
        ("profile_at", "INTEGER NOT NULL DEFAULT 0"),
    ):
        try:
            conn.execute(
                "ALTER TABLE box_studios ADD COLUMN {} {}".format(column, ddl)
            )
        except sqlite3.OperationalError as exc:
            if "duplicate column" not in str(exc).lower():
                raise


def _migrate_v25(conn):
    """`box_tags`: the tag page's record, the way the other two entities have
    one. Nothing reads it but the page."""
    conn.execute(
        "CREATE TABLE IF NOT EXISTS box_tags ("
        " endpoint TEXT NOT NULL,"
        " box_tag_id TEXT NOT NULL,"
        " name TEXT,"
        " profile_json TEXT NOT NULL DEFAULT '',"
        " profile_at INTEGER NOT NULL DEFAULT 0,"
        " PRIMARY KEY (endpoint, box_tag_id)"
        ") WITHOUT ROWID"
    )


def _migrate_v26(conn):
    """`box_requests`: the settings page's request log, one row per attempt.

    A log, not a catalog: it carries its own seven-day retention and nothing
    else reads it. `AUTOINCREMENT` keeps the pruning (`DELETE ... WHERE at <`)
    from reusing ids between passes.
    """
    conn.execute(
        "CREATE TABLE IF NOT EXISTS box_requests ("
        " id INTEGER PRIMARY KEY AUTOINCREMENT,"
        " at INTEGER NOT NULL,"
        " endpoint TEXT NOT NULL,"
        " op TEXT NOT NULL DEFAULT '',"
        " caller TEXT NOT NULL DEFAULT '',"
        " attempt INTEGER NOT NULL DEFAULT 1,"
        " wait_ms INTEGER NOT NULL DEFAULT 0,"
        " retry_wait_ms INTEGER NOT NULL DEFAULT 0,"
        " duration_ms INTEGER NOT NULL DEFAULT 0,"
        " status INTEGER NOT NULL DEFAULT 0,"
        " outcome TEXT NOT NULL DEFAULT 'ok',"
        " bytes INTEGER NOT NULL DEFAULT 0,"
        " page INTEGER,"
        " per_page INTEGER,"
        " returned INTEGER,"
        " total INTEGER,"
        " error TEXT NOT NULL DEFAULT '',"
        " vars TEXT NOT NULL DEFAULT ''"
        ")"
    )
    for statement in (
        "CREATE INDEX IF NOT EXISTS box_requests_at ON box_requests(at)",
        "CREATE INDEX IF NOT EXISTS box_requests_by_endpoint"
        " ON box_requests(endpoint, at)",
        "CREATE INDEX IF NOT EXISTS box_requests_by_op"
        " ON box_requests(op, at)",
    ):
        conn.execute(statement)


def _migrate_v27(conn):
    """`entity_states`: the subscribed/ignored mirror, one row per source link.

    `_create` is idempotent and builds the table on a database that never had
    it; the column check repairs a development database that was opened
    between the version bump and this migration, where the table exists
    without `local_id`.
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(entity_states)")
    }
    if "local_id" not in columns:
        conn.execute(
            "ALTER TABLE entity_states"
            " ADD COLUMN local_id TEXT NOT NULL DEFAULT ''"
        )


def _migrate_v28(conn):
    """`entity_states.local_id`: the local record a state is written on.

    v27 shipped its table without the column for a few development builds. A
    database that adopted one has the table, so it claims to be current and
    the completeness check has nothing to complain about — only the column is
    missing, and only a step that looks at the columns can fix it.
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(entity_states)")
    }
    if "local_id" not in columns:
        conn.execute(
            "ALTER TABLE entity_states"
            " ADD COLUMN local_id TEXT NOT NULL DEFAULT ''"
        )


def _migrate_v29(conn):
    """`sync_summary`: what the last pass refreshed, for the settings page.

    One row, overwritten each time a pass refreshes anything. `_create` builds
    it on both a fresh and an existing database; there is nothing to rewrite
    in the old rows.
    """
    _create(conn)


def _migrate_v30(conn):
    """`sync_summary.truncated_count`: groups cut off by the request budget.

    v29's table has no column; only a step that looks at the columns can add
    it, since the table's presence already satisfies the completeness check.
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(sync_summary)")
    }
    if "truncated_count" not in columns:
        conn.execute(
            "ALTER TABLE sync_summary"
            " ADD COLUMN truncated_count INTEGER NOT NULL DEFAULT 0"
        )


def _migrate_v31(conn):
    """v31 adds `trailer_files`, the preview-trailer cache.

    `_create` is idempotent and adds the new table; the step exists so an
    existing catalog is upgraded in place rather than being mistaken for a
    partial current schema and recreated.
    """
    _create(conn)


def _migrate_v32(conn):
    """v32 adds `scenes.trailer_url`.

    A v31 `scenes` table already satisfies `_complete`, so the version check
    cannot repair the missing column; this step adds it in place.
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(scenes)")
    }
    if "trailer_url" not in columns:
        conn.execute(
            "ALTER TABLE scenes"
            " ADD COLUMN trailer_url TEXT NOT NULL DEFAULT ''"
        )


def _migrate_v33(conn):
    """v33 adds `scenes.shots_cache`, the rule's cache policy.

    A v32 `scenes` table already satisfies `_complete`; this step adds the
    column in place.
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(scenes)")
    }
    if "shots_cache" not in columns:
        conn.execute(
            "ALTER TABLE scenes"
            " ADD COLUMN shots_cache TEXT NOT NULL DEFAULT ''"
        )


def _main_dir(conn):
    """The plugin directory, derived from the database's own file path."""
    for _seq, name, path in conn.execute("PRAGMA database_list"):
        if name == "main" and path:
            return os.path.dirname(os.path.dirname(path))
    return ""


def _migrate_v34(conn):
    """v34: the shot pool, and the trailer failure record.

    Today's shot rows live in `image_files`; each source URL that appears in a
    scene's `shots_json` is moved here, and its file is moved to
    `cache/shots/`. A rerun after a crash sees the new file already in place.
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(trailer_files)")
    }
    for column, ddl in (
        ("status", "TEXT NOT NULL DEFAULT 'ok'"),
        ("error", "TEXT NOT NULL DEFAULT ''"),
    ):
        if column not in columns:
            conn.execute(
                "ALTER TABLE trailer_files ADD COLUMN {} {}".format(
                    column, ddl
                )
            )

    shot_urls = set()
    for (shots_json,) in conn.execute(
        "SELECT shots_json FROM scenes WHERE shots_json != '[]'"
    ):
        try:
            values = json.loads(shots_json or "[]")
        except ValueError:
            continue
        for url in values:
            if isinstance(url, str):
                shot_urls.add(url)
    if not shot_urls:
        return

    plugin_dir = _main_dir(conn)
    rows = conn.execute(
        "SELECT source_url, rel_path, content_type, bytes, status,"
        " fetched_at, accessed_at FROM image_files"
    ).fetchall()
    for (
        url,
        rel_path,
        content_type,
        size,
        status,
        fetched_at,
        accessed_at,
    ) in rows:
        if url not in shot_urls:
            continue
        rel_path = rel_path or ""
        new_rel = rel_path
        if plugin_dir and rel_path.startswith("cache/"):
            new_rel = "cache/shots/" + os.path.basename(rel_path)
            old_file = os.path.join(plugin_dir, "assets", rel_path)
            new_file = os.path.join(plugin_dir, "assets", new_rel)
            if os.path.exists(old_file):
                os.makedirs(os.path.dirname(new_file), exist_ok=True)
                try:
                    os.replace(old_file, new_file)
                except OSError:
                    new_rel = rel_path
        conn.execute(
            "INSERT OR REPLACE INTO shot_files(source_url, rel_path,"
            " content_type, bytes, status, fetched_at, accessed_at)"
            " VALUES(?, ?, ?, ?, ?, ?, ?)",
            (
                url,
                new_rel,
                content_type or "",
                size or 0,
                status or "ok",
                fetched_at or 0,
                accessed_at or 0,
            ),
        )
        conn.execute("DELETE FROM image_files WHERE source_url=?", (url,))


def _migrate_v35(conn):
    """v35 adds `trailer_files.total_bytes`, the progress denominator.

    A v34 table already satisfies `_complete`; the column is added in place.
    Rows written before this version keep `0`, which the read treats as
    "unknown total".
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(trailer_files)")
    }
    if "total_bytes" not in columns:
        conn.execute(
            "ALTER TABLE trailer_files"
            " ADD COLUMN total_bytes INTEGER NOT NULL DEFAULT 0"
        )


def _migrate_v39(conn):
    """v39 adds the source capability cache.

    One row per endpoint records what its identity probe answered — usually
    a stash-box version — so a task that runs on every heartbeat tick does
    not ask the same question every time. Created empty: the first probe
    fills it.
    """
    _create(conn)


def _migrate_v42(conn):
    """v42 adds `request_results`, the request-task hand-off.

    The table is new; a v41 database gets it from `_create` and keeps every
    existing row.
    """
    _create(conn)


def _migrate_v44(conn):
    """v44 adds `performer_links`: the library's source links and favourites.

    Nothing to move: the table is new, and the readers treat an absent row as
    "not in the library".
    """
    _create(conn)


def _migrate_v45(conn):
    """v45 adds the list read's covering index and refreshes the statistics.

    `_create` builds the index on a fresh database; on an existing one it is
    added here, over rows that are already there. The `ANALYZE` is what makes
    the upgrade worth it for a library that has grown since its statistics were
    written: the sampled `PRAGMA optimize` after each write leaves tables it
    considers small alone, and a stale row count is exactly what sends the
    performers aggregation down a link-by-link table scan. A full pass reads
    every index once; on a large library it is a second, paid once.
    """
    _create(conn)
    try:
        conn.execute("ANALYZE")
    except sqlite3.OperationalError:
        # A read-only or locked database still works; only the plan hint is
        # lost, and the next Sync's pass tries again.
        pass


def _migrate_v46(conn):
    """v46 redacts indexer keys from the download ledger's stored sources.

    The push used to record the tracker's download URL verbatim. For Prowlarr,
    Jackett and generic Torznab results that URL carries the indexer's API key
    in the query, and the ledger is returned by the downloads page and copied
    into backups; a pasted log or a downloaded backup then leaked it. Nothing
    reads the key back — a torrent is tracked by hash, provider id, claim tag
    or name — so every existing row is cleaned here. New pushes redact at the
    point they record.
    """
    rows = conn.execute(
        "SELECT scene_key, source FROM downloads"
    ).fetchall()
    for scene_key, source in rows:
        clean = redact_source(source)
        if clean != source:
            conn.execute(
                "UPDATE downloads SET source=? WHERE scene_key=?",
                (clean, scene_key),
            )


def _migrate_v47(conn):
    """v47 is an empty step, kept so a database that took it is not wiped.

    It briefly added a signature column to `sync_state` for a mirror refresh
    watermark; that feature was reverted, and no statement here reads or
    writes the column. The version must stay at 47 regardless: `ensure_schema`
    recreates any database newer than the code, so dropping the step would
    reset every instance that ran the experimental build — losing its
    decisions and cached catalog for a column nothing uses. A fresh database
    is built without the column and takes this step as a no-op.
    """
    return None


def _migrate_v51(conn):
    """v51 keeps Whisparr's own file path on the row.

    The importer overwrites `content_path` with Stash's spelling, so the watch
    for a later upgrade needs the raw path and size Whisparr reports.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(downloads)")}
    for name, ddl in (
        ("external_path", "TEXT NOT NULL DEFAULT ''"),
        ("external_size", "INTEGER NOT NULL DEFAULT 0"),
    ):
        if name not in columns:
            conn.execute(
                "ALTER TABLE downloads ADD COLUMN {} {}".format(name, ddl)
            )


def _migrate_v50(conn):
    """v50 puts the release's quality and indexer on the download row.

    Whisparr's queue names both, and the downloads page shows them beside the
    progress. `_create` builds the fresh table with them; an existing table is
    altered in place.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(downloads)")}
    for name in ("quality", "indexer"):
        if name not in columns:
            conn.execute(
                "ALTER TABLE downloads ADD COLUMN {} TEXT NOT NULL DEFAULT ''".format(
                    name
                )
            )


def _migrate_v49(conn):
    """v49 gives the download ledger the fields a Whisparr row needs.

    A row handed to Whisparr carries its movie id, the queue entry and search
    command it is watching, and whether upgrades are still tracked. `_create`
    builds the fresh table with them; an existing one is altered in place.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(downloads)")}
    for name, ddl in (
        ("external_id", "TEXT NOT NULL DEFAULT ''"),
        ("queue_id", "TEXT NOT NULL DEFAULT ''"),
        ("command_id", "TEXT NOT NULL DEFAULT ''"),
        ("track_upgrades", "INTEGER NOT NULL DEFAULT 0"),
        ("upgraded_at", "INTEGER NOT NULL DEFAULT 0"),
    ):
        if name not in columns:
            conn.execute(
                "ALTER TABLE downloads ADD COLUMN {} {}".format(name, ddl)
            )


def _migrate_v48(conn):
    """v48 gives `source_caps` the failed-probe count and retry clock.

    A v47 table already satisfies `_complete`, so the columns are added in
    place. Existing rows keep the defaults: zero failures, no retry clock.
    Their next stale probe starts the backoff at the first step.
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(source_caps)")
    }
    for name, ddl in (
        ("failures", "INTEGER NOT NULL DEFAULT 0"),
        ("retry_at", "INTEGER NOT NULL DEFAULT 0"),
    ):
        if name not in columns:
            conn.execute(
                "ALTER TABLE source_caps ADD COLUMN {} {}".format(name, ddl)
            )


def _migrate_v43(conn):
    """v43 drops `sync_summary.truncated_count`: the request cap is gone.

    `_create` builds the table without the column on a fresh database. An
    existing table is rebuilt, not altered in place: `DROP COLUMN` is not on
    every SQLite a host may run, and the summary is a single row.
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(sync_summary)")
    }
    if "truncated_count" not in columns:
        return
    conn.execute(
        "CREATE TABLE sync_summary_new ("
        " id INTEGER PRIMARY KEY CHECK (id = 1),"
        " at INTEGER NOT NULL DEFAULT 0,"
        " groups_count INTEGER NOT NULL DEFAULT 0,"
        " pages_count INTEGER NOT NULL DEFAULT 0,"
        " rows_count INTEGER NOT NULL DEFAULT 0)"
    )
    conn.execute(
        "INSERT INTO sync_summary_new"
        "(id, at, groups_count, pages_count, rows_count)"
        " SELECT id, at, groups_count, pages_count, rows_count"
        " FROM sync_summary"
    )
    conn.execute("DROP TABLE sync_summary")
    conn.execute("ALTER TABLE sync_summary_new RENAME TO sync_summary")


def _migrate_v41(conn):
    """v41 adds `stream_state.head_id`, the last head walk's first row.

    A v40 table already satisfies `_complete`, so the column is added in
    place. Existing rows keep the empty default: their first refresh has no
    marker and falls back to the whole-page rule.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(stream_state)")}
    if "head_id" not in columns:
        conn.execute(
            "ALTER TABLE stream_state"
            " ADD COLUMN head_id TEXT NOT NULL DEFAULT ''"
        )


def _migrate_v40(conn):
    """v40 gives a successful import a place to record skipped entities.

    A v39 table already satisfies `_complete`, so the column is added here
    rather than by recreating the table. Rows written before this version read
    the default, which the UI treats as "nothing was skipped".
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(downloads)")}
    if "warnings" not in columns:
        conn.execute(
            "ALTER TABLE downloads"
            " ADD COLUMN warnings TEXT NOT NULL DEFAULT '[]'"
        )


def _migrate_v38(conn):
    """v38 adds the download policy a push resolved to.

    The row carries the mapping and import actions as they were at push time:
    editing or deleting the profile later does not rewrite the fate of a
    download already in flight. `claim_tag` is the short-lived qB tag an
    untracked push is claimed by; it is cleared once the hash is known.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(downloads)")}
    for name, ddl in (
        ("profile", "TEXT NOT NULL DEFAULT ''"),
        ("path_from", "TEXT NOT NULL DEFAULT ''"),
        ("path_to", "TEXT NOT NULL DEFAULT ''"),
        ("group_id", "TEXT NOT NULL DEFAULT ''"),
        ("group_name", "TEXT NOT NULL DEFAULT ''"),
        ("tag_ids", "TEXT NOT NULL DEFAULT '[]'"),
        ("claim_tag", "TEXT NOT NULL DEFAULT ''"),
    ):
        if name not in columns:
            conn.execute(
                "ALTER TABLE downloads ADD COLUMN {} {}".format(name, ddl)
            )


def _migrate_v37(conn):
    """v37 adds `downloads.local_id`, the scene the import linked.

    A row written before the import existed simply has no local id; the read
    treats that as "not imported yet".
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(downloads)")}
    if "local_id" not in columns:
        conn.execute(
            "ALTER TABLE downloads ADD COLUMN local_id TEXT NOT NULL DEFAULT ''"
        )


def _migrate_v36(conn):
    """v36 adds the download ledger.

    Nothing to move: the table is new, and the read that uses it treats an
    absent row as "never pushed".
    """
    _create(conn)


def _migrate_v52(conn):
    """v52 marks a row as push-only (`import_enabled = 0`).

    A row written before the policy switch existed came from an importing
    policy, so the default keeps importing it; only a push from a
    download-only policy writes the zero.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(downloads)")}
    if "import_enabled" not in columns:
        conn.execute(
            "ALTER TABLE downloads"
            " ADD COLUMN import_enabled INTEGER NOT NULL DEFAULT 1"
        )


def _migrate_v53(conn):
    """v53 records what an import did and how it was started.

    `import_file` is the manually chosen main file (relative to the row's
    folder), `metadata_at` / `generate_at` say which catch-up steps already
    ran, and `scan_job_id` lets the heartbeat notice a cancelled Stash scan.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(downloads)")}
    for name, ddl in (
        ("import_file", "TEXT NOT NULL DEFAULT ''"),
        ("metadata_at", "INTEGER NOT NULL DEFAULT 0"),
        ("generate_at", "INTEGER NOT NULL DEFAULT 0"),
        ("scan_job_id", "TEXT NOT NULL DEFAULT ''"),
    ):
        if name not in columns:
            conn.execute(
                "ALTER TABLE downloads ADD COLUMN {} {}".format(name, ddl)
            )


def _migrate_v54(conn):
    """v54 adds the source update time and the incremental-refresh values.

    A scene written before the column existed has no source update time; the
    store keeps its empty value rather than guessing. A stream without a
    watermark keeps the head walk until its next full pass records one.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(scenes)")}
    if "updated_at" not in columns:
        conn.execute(
            "ALTER TABLE scenes ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''"
        )
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(stream_state)")
    }
    for name in ("baseline_at", "watermark"):
        if name not in columns:
            conn.execute(
                "ALTER TABLE stream_state ADD COLUMN {} TEXT NOT NULL DEFAULT ''"
                .format(name)
            )
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(sync_state)")
    }
    if "value" not in columns:
        conn.execute(
            "ALTER TABLE sync_state ADD COLUMN value TEXT NOT NULL DEFAULT ''"
        )


def _migrate_v55(conn):
    """v55 adds the search window cache.

    Nothing to move: the tables are new, and a missing window simply makes
    the next search read the source again.
    """
    _create(conn)


def _migrate_v56(conn):
    """v56 records the local scene id an owned key resolves to.

    The ownership refresh reads Stash's `scene_stash_ids` anyway; keeping the
    local id lets a page ask Stash for its own cover in one batch. An old row
    keeps an empty id until that read runs again.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(owned_keys)")}
    if "local_id" not in columns:
        conn.execute(
            "ALTER TABLE owned_keys"
            " ADD COLUMN local_id TEXT NOT NULL DEFAULT ''"
        )


def _migrate_v57(conn):
    """v57 counts what a Sync pass attempted, failed and left partial.

    A summary written before this version knows only its successful groups;
    that is the best attempt count it can hold, and it has no failures.
    """
    _create(conn)
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(sync_summary)")
    }
    for name in ("attempted_count", "failed_count", "partial_count"):
        if name not in columns:
            conn.execute(
                "ALTER TABLE sync_summary"
                " ADD COLUMN {} INTEGER NOT NULL DEFAULT 0".format(name)
            )
    conn.execute(
        "UPDATE sync_summary SET attempted_count=groups_count"
        " WHERE attempted_count=0 AND groups_count>0"
    )


def _migrate_v58(conn):
    """v58 records the indexer manager behind a direct push.

    Rows written before this version keep an empty type; the downloads page
    shows their indexer name as stored.
    """
    _create(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(downloads)")}
    if "indexer_type" not in columns:
        conn.execute(
            "ALTER TABLE downloads"
            " ADD COLUMN indexer_type TEXT NOT NULL DEFAULT ''"
        )


def _migrate_v59(conn):
    """v59 adds the cross-process request pacer."""
    _create(conn)


MIGRATIONS = (
    (20, _migrate_v20),
    (21, _migrate_v21),
    (22, _migrate_v22),
    (23, _migrate_v23),
    (24, _migrate_v24),
    (25, _migrate_v25),
    (26, _migrate_v26),
    (27, _migrate_v27),
    (28, _migrate_v28),
    (29, _migrate_v29),
    (30, _migrate_v30),
    (31, _migrate_v31),
    (32, _migrate_v32),
    (33, _migrate_v33),
    (34, _migrate_v34),
    (35, _migrate_v35),
    (36, _migrate_v36),
    (37, _migrate_v37),
    (38, _migrate_v38),
    (39, _migrate_v39),
    (40, _migrate_v40),
    (41, _migrate_v41),
    (42, _migrate_v42),
    (43, _migrate_v43),
    (44, _migrate_v44),
    (45, _migrate_v45),
    (46, _migrate_v46),
    (47, _migrate_v47),
    (48, _migrate_v48),
    (49, _migrate_v49),
    (50, _migrate_v50),
    (51, _migrate_v51),
    (52, _migrate_v52),
    (53, _migrate_v53),
    (54, _migrate_v54),
    (55, _migrate_v55),
    (56, _migrate_v56),
    (57, _migrate_v57),
    (58, _migrate_v58),
    (59, _migrate_v59),
)


def _complete(conn):
    """True when the target tables are all there.

    A process killed mid-upgrade, or a second process that dropped the tables
    while the first was creating them, can leave `user_version` at the current
    value with a partial schema. The check repairs that instead of failing
    every read with "no such table".
    """
    names = {row[0] for row in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    )}
    return set(_TABLES).issubset(names)


def complete(conn):
    """Whether the file has every table the current schema expects."""
    return _complete(conn)


def reset(conn):
    """Drop every table and recreate the current schema (`debug.reset`)."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        _drop_tables(conn)
        _create(conn)
        conn.execute("PRAGMA user_version = {}".format(SCHEMA_VERSION))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return SCHEMA_VERSION


def ensure_schema(conn):
    """Bring the database up to SCHEMA_VERSION and return the version.

    The whole check-and-upgrade runs under one `BEGIN IMMEDIATE`: several
    plugin processes (an operation, a task, the heartbeat) start at once, and
    without the write lock one of them can drop the tables another just
    created.

    A database from an earlier development build (v19 or older), or one left
    half-created at the current version, is recreated from scratch — that is
    the v20 rule. A database at a released version is upgraded in place, one
    additive step at a time, so the decisions and cached rows survive.

    Completeness is only demanded of a database that claims to be current: an
    older one is *expected* to lack the tables later versions add, and asking
    for them there would wipe every catalog on the next release.
    """
    conn.execute("BEGIN IMMEDIATE")
    try:
        version = conn.execute("PRAGMA user_version").fetchone()[0] or 0
        if version >= SCHEMA_VERSION and _complete(conn):
            conn.commit()
            return version
        current_but_partial = version >= SCHEMA_VERSION
        if version < 20 or version > SCHEMA_VERSION or current_but_partial:
            _migrate_v20(conn)
            # v20 recreates the database from the target DDL, which is the
            # current schema. The steps below exist for a database that
            # predates it, not for one just built at it: running them would
            # execute the whole DDL once per migration for nothing (and did,
            # on every fresh test database).
            version = SCHEMA_VERSION
        for target, step in MIGRATIONS:
            if version < target:
                step(conn)
                version = target
        conn.execute("PRAGMA user_version = {}".format(SCHEMA_VERSION))
        conn.commit()
        return SCHEMA_VERSION
    except Exception:
        conn.rollback()
        raise
