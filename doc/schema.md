# Server-side store

The plugin keeps its own SQLite database on the Stash host. It is not Stash's
database, it is never opened by Stash, and nothing in it is derived from Stash's
schema beyond the ids the plugin already reads over GraphQL.

The reason it exists: `localStorage` is per browser and disappears in a private
window. An ignore decision, a follow or a read mark is not a cache — losing it
means losing work — so it has to live on the server. Scene *caches* stay in the
browser; only decisions and the catalog live here.

## Location and connection

```
<pluginDir>/data/sdr.sqlite3
<pluginDir>/data/sdr.sqlite3-wal
<pluginDir>/data/sdr.sqlite3-shm
```

- Next to the plugin entry point, the same choice Watchtower makes. The Stash
  package manager deletes only the files listed in the previous manifest, so
  this survives an update; uninstalling the plugin deletes the directory.
  `load` returns the full contents for a backup, and a dedicated export/import
  op lands with the catalog.
- Never under `assets/`: that route is served anonymously.
- Packaged files are an explicit list, so `data/` never enters a release zip.

Connection pragmas, set by `backend/store/db.py` on every connection:

```sql
PRAGMA journal_mode = WAL;      -- readers never block the writer
PRAGMA busy_timeout = 30000;    -- wait instead of "database is locked"
PRAGMA foreign_keys = ON;
PRAGMA synchronous = FULL;      -- a decision must survive a power cut
```

`PRAGMA user_version` is the schema version. Each migration runs in one
transaction and is guarded by `CREATE TABLE IF NOT EXISTS`, so two plugin
processes racing on first use converge instead of failing.

## v1 — decisions

```sql
CREATE TABLE ignore_scenes (
  endpoint TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,        -- JSON: title/date/code/cover/studio/performers
  created_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, scene_id)
) WITHOUT ROWID;

CREATE TABLE ignore_performers (
  endpoint TEXT NOT NULL,
  performer_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, performer_id)
) WITHOUT ROWID;

CREATE TABLE followed (
  endpoint TEXT NOT NULL,
  performer_id TEXT NOT NULL,
  meta TEXT NOT NULL,             -- JSON: name/image/localId/addedAt
  created_at INTEGER NOT NULL,
  PRIMARY KEY (endpoint, performer_id)
) WITHOUT ROWID;

CREATE TABLE read_marks (
  scene_key TEXT PRIMARY KEY,     -- endpoint:scene_id, lower-cased
  marked_at INTEGER NOT NULL
);
CREATE INDEX read_marks_at ON read_marks(marked_at);

CREATE TABLE prefs (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,            -- JSON
  updated_at INTEGER NOT NULL
);

CREATE TABLE app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

`endpoint`, `scene_id` and `performer_id` are stored lower-cased; the browser
already normalises them that way, and the primary key is what dedupes writes
from two browsers.

`read_marks` expires after seven days, matching the browser's own rule. `load`
prunes expired rows before returning.

`prefs` holds the Discover page's settings blob (`discover`) and the
notification switch (`notify`). The `import` blob is no longer written (the
import flow was removed) but old rows may still exist.

`app_state` holds derived values (unread badge, last poll time). It is created
in v1 but not synchronised yet: losing it costs one badge refresh, not a
decision.

## Operations

One `runPluginOperation` call, `mode: "store"`, with `op` and `payload`:

| op | payload | returns |
|---|---|---|
| `load` | — | every row, shaped for the client |
| `patch` | `{"ops": [...]}` | `{"applied": n, "errors": [...]}` |
| `prune_read` | `{"before": ms}` | `{"deleted": n}` |
| `catalog.upsert` | `{"endpoint", "scenes": [...]}` | `{"upserted", "known", "errors"}` |
| `catalog.query` | filters (`endpoint`, `performer`, `studio`, `since`, `missing_only`, `limit`, `offset`) | `{"count", "scenes"}` |
| `catalog.replace_owned` | `{"keys": [...]}` | `{"count"}` |
| `catalog.clear` | — | `{"ok": true}` (catalog only; decisions stay) |
| `sync.targets` | `{"targets": [...]}` | `{"added", "total"}` |
| `sync.next` | optional `endpoint` | `{"target": {...} \| null}` |
| `sync.report` | target, cursor, status, counters | `{"ok": true}` |

`patch` runs in one transaction. Each op is applied independently; a bad op is
reported in `errors` and does not discard the rest.

```
ignore_scene.set      endpoint, id, snapshot, created_at
ignore_scene.del      endpoint, id
ignore_performer.set  endpoint, id, snapshot, created_at
ignore_performer.del  endpoint, id
follow.set            endpoint, id, meta, created_at
follow.del            endpoint, id
read.set              key, at
read.del              key
pref.set              key, value
pref.del              key
state.set             key, value
state.del             key
```

The client sends only what changed. A diff over the ignore record is how one
click becomes one op instead of a one-megabyte blob.

## v2 — shadow catalog

```sql
scenes(endpoint, box_scene_id, code, dedupe_key, title, release_date,
       production_date, director, duration, studio_id, studio_name, details,
       images_json, urls_json, tags_json, first_seen_at, last_seen_at,
       metadata_at, gone_at, PRIMARY KEY (endpoint, box_scene_id));

scene_performers(endpoint, box_scene_id, box_performer_id);   -- co-performers
box_performers(endpoint, box_performer_id, name, image, gender, aliases_json);
box_studios(endpoint, box_studio_id, name, image);

owned_keys(key, updated_at);    -- replaced wholesale on each page load
```

Decisions:

- One row per `(endpoint, box_scene_id)`. The same release on two boxes stays
  two rows; views dedupe by `dedupe_key` (`code:<normalised code>`, falling
  back to `id:<endpoint>:<id>`).
- The modal's fields are part of the projection. Opening a scene is a local
  read (`catalog.scene`): title, synopsis, director, production date, URL site
  names and performer gender all arrive with the sync page, so no box request
  happens on open. Images are URLs, never bytes; `images_json` keeps only the
  first entry — the box's list is a cover followed by community uploads, and
  the modal's gallery comes from the r18 shots.
- `urls_json` holds `[{"url", "site"}]`; the site name is what the modal shows
  for a link ("DAHLIA"). Older rows that stored plain strings are normalised on
  read.
- Co-performers are stored: the discover page groups and filters by them, and
  the box payload already carries their names and images — storing them avoids
  a later request per performer.
- `owned_keys` is replaced, not merged, on every page load; it is a snapshot of
  the library, not history.
- Rows are not deleted when a source drops a scene. `gone_at` is set only when
  `findScene` confirms it is missing. A retention job for the global-recent
  range is a later decision.

Schema version 3 adds `scenes.duration`, which the card's duration badge reads.

Schema version 4 adds `scenes.production_date`, `scenes.director`,
`box_performers.gender`, and the URL site names described above. It also drops
the `scene_details` placeholder table: it was meant to cache a live detail
fetch, and there is no live fetch left to cache.

Schema version 5 adds `scenes.shots_json`, `scenes.shots_at` and
`scenes.shots_status`. `shots.fetch` maps an r18.dev page URL from the scene to
its JSON endpoint (`/detail/-/id=<x>/` → `/detail/-/combined=<x>/json`),
downloads the gallery **on the Stash host** — `urllib` picks up `HTTP(S)_PROXY`
from the environment — and caches the URLs on the row: `ok` and `nosource` for
30 days, `none` and errors for one day. No id is derived from the code and no
image is probed or enumerated.

`shots_status` is the verdict the UI reads, and the backend owns it:

- `""` — not answered yet;
- `ok` — URLs cached in `shots_json`;
- `none` — queried, the gallery was empty;
- `nosource` — the scene has no link the backend can query at all;
- `error` — the request failed (retried after a day).

Version 6 has `catalog.upsert` maintain `nosource` from the URL list (clearing
it if a link later appears) and backfills existing rows once. `catalog.query`
and `catalog.scene` return the column, so the modal knows "no screenshots"
before it opens instead of waiting for a round trip. The sync never touches
`shots_json`/`shots_at`.

## v8 — local image cache

Covers and performer photos are fetched by the backend and written under the
plugin's `assets/cache/`, served by Stash's own plugin-asset route. The browser
never requests the box CDN for these: an image is either a local asset or a
placeholder until `image.ensure` has written the file.

```sql
scenes.cover_url TEXT;             -- join key; images_json keeps the cover
image_files(source_url PRIMARY KEY, rel_path, content_type, bytes,
            status, fetched_at, accessed_at);
```

- Source URLs are content-addressed (`cache/<sha1>.<ext>`), so a changed URL is
  a new file and the old one becomes an orphan.
- `image.ensure` fetches in batches of six with four parallel connections
  (UA `stashDiscover-ravend`, 15 s timeout, 4 MB cap), writes `tmp` then
  renames, and records the ledger row. Serial fetching took over a minute for a
  page of covers; the CDN throttles per connection, so parallelism is what
  makes the batch finish. Failures are retried after an hour; a success
  refreshes `accessed_at`.
- The sync loop queues each page's covers and performer photos to a background
  prefetch (`prefetchImages`), which drains one batch at a time while the sync
  continues. Rendering only reads what is already on disk: a missing file means
  the source URL is used, and nothing is swapped when a later download lands.
- `await SDR.cacheImages()` in the browser console runs the same downloads over
  every catalog row that has no file yet (a fresh install, an update that wiped
  the cache, a target synced before the cache existed). It reuses
  `image.ensure` with `{"missing": true}` and logs progress; recent failures are
  skipped for an hour.
- The cache is capped at 2 GB with LRU eviction by `accessed_at`.
- A plugin update replaces the plugin directory, cache included:
  `image.reconcile` drops ledger rows whose file is gone and files nothing
  references.
- `catalog.query`/`catalog.scene` read the cached path back as `cover_local`
  and `image_local`, so the first paint needs no op.
- Shots stay URLs: one gallery per scene, large, and viewed once.

## v3 — sync behaviour

The tables below ship in schema version 2 with the catalog; version 3 is the
orchestration that drives them. Keeping them separate here is for the reader,
not for the migration.

```sql
sync_targets(endpoint, kind, target_id, cursor_page, last_synced_at,
             last_full_at, status, error, PRIMARY KEY (endpoint, kind, target_id));
sync_runs(id, endpoint, kind, target_id, started_at, finished_at,
          pages, upserts, status, error);
sync_state(endpoint, recent_window_days, recent_cursor_page,
           recent_cursor_date, recent_last_at, last_error);
```

Targets: every library performer and studio with an id on that box, every
followed performer, plus one `recent` target per box. A run walks pages in
date-descending order and stops at the first page whose ids are all known,
unless `last_full_at` is older than 30 days. `cursor_page` makes an overnight
run resumable; each page is one transaction and upserts are idempotent.

The pass itself lives in `src/sync/`. One invocation:

1. reads the library's performers and studios over Stash GraphQL and builds the
   target list (`buildSyncTargets`), then `sync.targets`;
2. replaces `owned_keys` with the library snapshot (codes and `stash_ids`);
3. loops: `sync.next` → one box page (`callBoxSceneList`) → `catalog.upsert` →
   `sync.report`. Each page is reported before the next target is picked, so a
   closed tab loses at most one page. The freshest target goes to the back of
   the queue, which spreads a long filmography over many passes.

A page ends a target when it is short, when every id on it was already in the
catalog (`known === sceneCount`), or when a `recent` walk crosses the date
window. Only a full walk sets `last_full_at`; stopping at a known page is the
normal incremental case. There is no UI trigger yet: the pass is exposed as
`window.SDR.catalogSync({maxPages})` for Phase 3 to call.

## Python requirement

The store is reached through the plugin's Python entry point. Without a Python
interpreter decisions cannot persist at all; the client currently falls back to
`localStorage` so the plugin stays usable, and that fallback is scheduled for
removal. A configuration that is *not* data stays in Stash's plugin settings
(YAML); only decisions and the catalog belong here.

## Non-goals

- No image binaries, no Stash-owned rows, no per-browser data.
- No `localStorage` in the end state: sessionStorage and in-memory state cover
  the few facts that are genuinely per-session.
- No full-site mirror: the catalog holds what the library and followed list can
  reach, plus a bounded recent window.
- No FTS index initially; browsing is by performer, studio and date.
