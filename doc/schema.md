# Server-side store

The plugin keeps its own SQLite database on the Stash host. It is not Stash's
database, and nothing in it is read from Stash's schema beyond the ids and links
the plugin already asks for over GraphQL.

The catalog is a cache; decisions and sync state are the durable part. A row is
a card: one source's scene, with no URL identity and no cross-source merge.

## Location and connection

```
<pluginDir>/data/sdl.sqlite3
<pluginDir>/data/sdl.sqlite3-wal
<pluginDir>/data/sdl.sqlite3-shm
```

`backend/store/db.py` opens it with `journal_mode=WAL`, `busy_timeout=30000`,
`foreign_keys=ON` and `synchronous=FULL`. Several plugin processes can run at
once (an operation, a task, the heartbeat), so the busy timeout is not optional.

## Schema version 1

`SCHEMA_VERSION` is 1: the public baseline. `backend/store/schema.py` carries
the whole DDL, and `ensure_schema` builds any fresh file from it; there is no
migration chain.

Policy after 1.0.0:

- at most one schema bump per public release, folded in before the release;
- rebuildable data (the catalog, stream state, the media ledgers) is not
  promised compatibility;
- user data — decisions, the custom fields in Stash, the settings — moves
  forward and is never dropped.

A development database is moved onto the baseline by the release's one-off
reset script, which stamps `user_version = 1` without touching the data. A
fresh file is built from the DDL. A file at a **newer** version is refused
(`common.schemaTooNew`, telling the reader to update the plugin) rather than
rebuilt: rebuilding would drop decisions when an older plugin opens a newer
database. That mirrors Stash's own `MismatchedSchemaVersionError`.

### scenes — one row per (source, box scene)

| column | notes |
|---|---|
| `endpoint`, `box_scene_id` | primary key |
| `code`, `title`, `release_date`, `duration` | card fields |
| `studio_id`, `studio_name`, `details`, `production_date`, `director` | dialog fields |
| `images_json`, `urls_json`, `tags_json`, `cover_url` | as the card and dialog draw them |
| `stash_key` | `lower(endpoint || ':' || box_scene_id)`, indexed; the ownership key |
| `shots_json`, `shots_at`, `shots_status` | screenshots from the scraper rules, fetched by the backend |
| `trailer_url` (v32) | the preview mp4 the last shot fetch discovered |
| `shots_cache` (v33) | the rule's cache policy (`auto` / `always`), so a cached read knows whether the URLs are browser-loadable |

Indexes: `(endpoint, release_date DESC)`, `(stash_key)`, and since v45
`(endpoint, box_scene_id, release_date, studio_id)` (`scenes_list_cover`).
The last one is not for filtering: the performers page aggregates every stored
scene through its links and needs only `release_date` and `studio_id`
(`cached_performers`, the co-stars list). The primary key alone would read the
whole row — details, the JSON lists — once per link, and whether the planner
chooses that path depends on statistics that the sampled `PRAGMA optimize`
can leave years out of date. Covering those columns keeps the join on index
pages and gives the planner a scenes-side path regardless of the row counts;
v45 therefore also runs one full `ANALYZE`, and `Sync`/`Scan` refresh the
statistics after a pass that wrote rows.

There is no `feed` column since v22: "new releases of the people I follow" is
a read (a date window plus the subscribed entities' box ids), not a mark on
the row.

There are no `first_seen_at` / `last_seen_at` / `metadata_at` / `gone_at`
columns: freshness is a property of a crawl (`sync_state`), and "is this row
still on the source" needs a full scan anyway.

### trend — the ranking order, nothing else

```sql
trend(endpoint, scene_id, rank, fetched_at, PRIMARY KEY(endpoint, scene_id))
```

Card fields are in `scenes`; this table only says in what order the source
listed them. A refresh of page one replaces the previous ordering.

### owned_keys — the library mirror

```sql
owned_keys(key TEXT PRIMARY KEY, local_id TEXT NOT NULL DEFAULT '')
                                     -- "<endpoint>:<stash_id>", lower-cased;
                                     -- local_id is the Stash scene
```

Derived from Stash's own `scene_stash_ids` table: every `missing_only` read
refreshes it through a read-only `ATTACH` of Stash's database (see
`ops/owned.py`), and `Sync` refreshes it too. v20 keeps one key form: this
source's link is in the library. Codes and URLs do not participate.

### decisions — ignored / wanted

```sql
decisions(kind TEXT, key TEXT, created_at INTEGER, PRIMARY KEY(kind, key))
```

`kind` is `ignored` or `wanted`; `key` is `<endpoint>:<box scene id>`. The two
are answers to the same question and never coexist on one key. There is no
performer decision (a future version would add `kind='ignored_performer'`).

Reads filter with correlated subqueries:

```sql
NOT EXISTS (SELECT 1 FROM decisions d WHERE d.kind='ignored' AND d.key=s.stash_key)
EXISTS     (SELECT 1 FROM decisions d WHERE d.kind='wanted'  AND d.key=s.stash_key)
```

Both are index hits (`decisions_by_key`).

### sync_state — the one background clock

```sql
sync_state(key TEXT PRIMARY KEY, at INTEGER NOT NULL)
```

Keys: `recent:<endpoint>:<kind>` for a subscription group, `heartbeat` /
`dispatch` for the resident process. `Sync` reads these to decide whether a
group is due; nothing else schedules crawl work.

### sync_summary (v29) — what the last pass refreshed

```sql
sync_summary(id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER,
             groups_count INTEGER, attempted_count INTEGER,
             failed_count INTEGER, partial_count INTEGER,
             pages_count INTEGER, rows_count INTEGER)
```

One row, replaced by each `Sync` pass that refreshed at least one group — the
same counts the task logs. v43 dropped `truncated_count`, which counted groups
cut off by the retired request budget; a database from v30–v42 is rebuilt
without it. v57 added the group counters: `attempted_count` is the succeeded
plus the failed groups, and `partial_count` is how many of the failed groups
had already written pages or rows. A pass with nothing due leaves the row
alone, like the `last` clock in `sync_state`; the page reads it beside that
clock so "2 hours ago" can say what those two hours produced.

### request_results (v42) — one request task's answer

```sql
request_results(request_id TEXT PRIMARY KEY, created_at INTEGER,
                data TEXT, error TEXT)
```

A caller outside a Stash job (a plugin operation, the media daemon) submits a
one-request `Request` task and waits. Stash's job result is not readable through
GraphQL, so the task writes its answer here under the caller's request id; the
caller polls this row and the job status, reads and deletes it. `data` and
`error` are JSON. A row no caller collects is pruned after an hour.

### request_pacer (v59) — each source's next allowed request

```sql
request_pacer(endpoint TEXT PRIMARY KEY, next_at INTEGER)
```

A routed source request is executed by a fresh task process, whose in-process
pacer starts empty. The caller reserves the request's slot here before
submitting the task: `BEGIN IMMEDIATE`, read the endpoint's `next_at`, write
the moment after this request, commit, sleep. Keyed by the source's base URL
(see `client.source_key`), so `/graphql` and `/api/graphql` share one cap.

### stream_state — how much of a source list is stored

```sql
stream_state(endpoint, stream, pages, total, total_released, fetched_at,
             lock_at, head_id, PRIMARY KEY(endpoint, stream))
```

`stream` is `trend`, `latest`, or `entity:<performer|studio|tag>:<box id>`.
`pages` is how many source pages of that list are in `scenes`; `total` and
`total_released` are the source's counts, cached until the stream's clock runs
out (`recentRefreshHours` for `trend`/`latest`, `entityRefreshHours` for an
entity); `lock_at` is a soft lock renewed by `Scan` so a reader does not crawl
the same pages beside it.

`head_id` (v41) is the first row of the last head walk over an entity stream.
A TTL refresh reads page one downwards until it meets that row, rather than
stopping at the first row the catalog already holds: another stream (trend,
search, another entity) may have written a row first, and that must not hide
the new rows below it. An empty `head_id` — a stream from before v41, or one
whose list was empty — falls back to stopping only when a whole page is
already stored. `Scan` and any refresh that reads page one update the marker;
a deeper append does not.

### scene_performers / box_performers / box_studios

### box_performers.profile_json (v21)

The card fields and the performer page's extra fields (ethnicity, colours,
height, band/cup/waist/hip, breast type, career years, death date, tattoos,
piercings, disambiguation) are refreshed by every scene crawl. `SCENE_FIELDS` selects
`PERFORMER_FIELDS` inside each scene's performer block, and `catalog.upsert`
writes the extras as one JSON column with `profile_at`; the `profile_seen`
marker says the query asked for them, so an empty profile is still a fresh
answer. Nothing filters on them, they are read whole for one page, and a future
source field needs no migration. A page opens `box.profile` only after seven
days without a crawl, when the row has no profile, or when forced; a failed
refresh keeps the previous copy.

The batch alternative (`findPerformers(ids:)`, one request per page instead of
repeating a performer once per scene) is kept in
`services/performer_profiles.py` but not wired: stash-box added it on develop
in commit 4367809 (2026-08-26, PR #1211), and no tagged release has it yet.
javstash, StashDB and PMVStash reject the field today (introspected
2026-12-02).

`scene_performers(endpoint, box_scene_id, box_performer_id)` has a cascading
foreign key to `scenes` and an index on `(endpoint, box_performer_id)`.
`box_performers` and `box_studios` cache the profile fields the cards and the
dialog read (name, image, gender, birth date, country, aliases).

### scene_tags (v23)

`scene_tags(endpoint, box_scene_id, box_tag_id)` mirrors `scene_performers`,
same cascading foreign key, indexed on `(endpoint, box_tag_id)`. A tag can be
subscribed and opened as a tab like a performer or a studio, so its scenes have
to be answers to "give me this entity's rows" rather than a scan of the
`tags_json` on every card. The JSON stays: the card shows the tags, and the
link table is only the index. The v23 migration fills the table from
`tags_json` where SQLite has JSON1; where it does not, the table starts empty
and a scene's next crawl writes its links.

### image_files — the image cache ledger

Covers, performer photos and studio logos are downloaded by the backend into
`assets/cache`
and served through Stash's plugin-asset route, so the browser never requests a
box CDN. `image_files` records the file per source URL; the LRU trim runs after
every ensure, against the `imageCacheMb` budget (512 MB by default). The
settings page's image-cache card reads this table through `stats.images`
(files and bytes against the budget, the last 24 hours' fetches and accesses,
the missing backlog). Scene shots moved to `shot_files` in v34.

### shot_files (v34) — the shot pool

Scene galleries that need the backend (`data18`'s Referer-protected CDN, or a
browser that cannot reach DMM) are downloaded by `shot_cache.ensure` into
`assets/cache/shots/` and served through the same asset route. The pool has its
own ledger, its own `shotsCacheMb` budget (512 MB by default) and its own
`stats.media` / `media.clear` surfaces. v34 moved the rows and files that were
in `image_files` here; the migration matches a still's source URL against the
catalog's `shots_json`.

### trailer_files (v31) — the preview-trailer ledger

The preview mp4s from data18 and DMM are downloaded on demand by
`trailer.ensure` into `assets/cache/trailers/` and served through the same
asset route; `trailer_files` records the file per source URL and the last
access. The LRU trim runs against `trailersCacheMb` (2048 MB by default). A
failed download is recorded with `status='error'` and its message, and is not
retried for an hour; `status='ok'` rows whose file has disappeared are dropped
on the next lookup.

### box_requests (v26)

One row per HTTP attempt to a source, written by
`services/source/client.py` (the only caller that talks to a stash-box) and
read by the settings page's request statistics (`stats.box`). The row keeps
what was asked (`op`, `page`,
`per_page`, a truncated `vars` JSON), what it cost (`wait_ms` for the per-host
throttle, `duration_ms`, `retry_wait_ms`, `bytes`) and what came back
(`returned`, `total`). `outcome` is `ok`, `retry`, `auth`, `http`, `ratelimit`,
`network`, `parse` or `graphql`; `attempt` counts the 429 retries. `caller` is
the plugin operation that started the process (`box.profile`, `catalog.stream`,
`task sync`).

It is a log, not a catalog: rows have no time-based retention and no clear
target, so a row stays for as long as the database; there are no foreign keys.
Recording is best effort — a busy or missing database loses the row, never
the request.

## Tables that no longer exist

| table | why it is gone |
|---|---|
| `scene_urls`, `owned_urls`, `owned_meta` | URL identity: v20 rows are cards |
| `rank_snapshots`, `rank_rows` | replaced by `trend` |
| `sync_targets`, `sync_runs`, `sync_jobs`, `sync_heartbeat`, `sync_schedule` | replaced by Stash jobs and `sync_state` |
| `ignore_scenes`, `ignore_performers` | `decisions` |
| `prefs`, `app_state` | preferences belong in plugin settings; the hub cache died with URL identity |
| `subscriptions`, `followed`, `read_marks` | earlier removals |

## Debug reset

There is no UI for clearing the catalog — it is a cache, and "clear it" is a
debugging action. `runPluginOperation(plugin_id, {mode: "store", op:
"debug.reset", payload: {images?: bool}})` drops every business table,
recreates the schema, and (with `images: true`) removes the cached files too.

## Why it is shaped this way

- **One row per source** removes the whole failure class that came with URL
  identity (hub pages, transitive closures, eighty sources collapsing into one
  card). The cost — the same release twice, decisions not crossing sources — is
  accepted and documented in `doc/architecture.md` §4.
- **No `feed` column** (v22): one card table still serves every view, and the
  subscription scope is a filter in the read. The alternative — marking rows a
  subscription crawl wrote — made a scan of a followed entity mark its whole
  filmography, and the date window was the only thing hiding the old rows.
- **`stream_state` instead of snapshots and schedules**: trending and newest
  are read when someone looks, and "which pages do I already have" is the only
  thing that needs remembering.
