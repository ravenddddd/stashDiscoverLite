# Server-side store

The plugin keeps its own SQLite database on the Stash host. It is not Stash's
database, it is never opened by Stash, and nothing in it is derived from Stash's
schema beyond the ids the plugin already reads over GraphQL.

The reason it exists: `localStorage` is per browser and disappears in a private
window. An ignore decision or a read mark is not a cache — losing it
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

A v10 migration drops the `read_marks` table an earlier version created: the
read/unread records are gone.

`prefs` holds the Discover page's settings blob (`discover`). The `import` blob
is no longer written (the import flow was removed) but old rows may still
exist.

`app_state` holds derived values. It is created in v1 but not synchronised
yet: losing it costs a refresh, not a decision.

## Operations

One `runPluginOperation` call, `mode: "store"`, with `op` and `payload`:

| op | payload | returns |
|---|---|---|
| `load` | — | every row, shaped for the client |
| `patch` | `{"ops": [...]}` | `{"applied": n, "errors": [...]}` |
| `catalog.upsert` | `{"endpoint", "scenes": [...], "origin"}` | `{"upserted", "known", "errors"}` |
| `catalog.query` | filters (`endpoint`, `performer`, `studio`, `since`, `until`, `exclude_origin`, `missing_only`, `limit`, `offset`) | `{"count", "scenes"}` |
| `catalog.films` | the same filters | `{"count", "films": [{"key", "state", "sources", "scene"}], "truncated"}` |
| `catalog.replace_owned` | `{"keys": [...]}` | `{"count", "urls"}` |
| `decisions.set` / `decisions.clear` | `{"kind": "wanted"|"ignored", "endpoint", "scene_id"}` | `{"kind", "keys"}` |
| `decisions.list` | optional `kind` | `{"decisions": [{"kind", "key_kind", "key", "raw_url", "created_at"}]}` |
| `catalog.clear` | — | `{"ok": true}` (catalog only; decisions stay) |
| `ranks.capture` | `{"endpoint", "list", "scenes": [{"id", "rank"?}]}` | `{"captured", "snapshot_id", "list", "count"}` |
| `ranks.latest` | `{"endpoint", "list"}` | `{"snapshot", "rows": [{"id", "rank"}]}` |
| `sync.targets` | `{"targets": [...]}` | `{"added", "total"}` |
| `sync.next` | optional `endpoint` | `{"target": {...} \| null}` |
| `sync.status` | optional `endpoint` | `{"targets": [{endpoint, kind, target_id, cursor_page, last_synced_at, status, error}]}` |
| `sync.report` | target, cursor, status, counters | `{"ok": true}` |

`patch` runs in one transaction. Each op is applied independently; a bad op is
reported in `errors` and does not discard the rest.

```
ignore_scene.set      endpoint, id, snapshot, created_at
ignore_scene.del      endpoint, id
ignore_performer.set  endpoint, id, snapshot, created_at
ignore_performer.del  endpoint, id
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
scene_urls(endpoint, box_scene_id, url_key);   -- v11: identity keys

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

Targets: every subscribed entity (v14), plus one `recent` and one `trending`
target per box (v15). `recent` and `trending` are keyed by their source alone,
so their empty `target_id` is the correct value — a non-empty rule there
silently dropped both kinds until the queue was inspected. A
library entity that is not subscribed is not queued — it stays browsable, and
a refresh is something the reader asks for. `sync.targets` is a replace for
the endpoints it is given: a target no longer listed (unsubscribed, or an
entity that lost its box link) is deleted, so the queue cannot crawl anything
nobody follows. `recent` is keyed by its source alone, so its empty id is the
correct value, not a bad payload. A run walks pages in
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

A pass is triggered by the settings in the manifest: one when a plugin page
opens (rate-limited to one per ten minutes), and one every
`syncIntervalMinutes` while any Stash page is open — skipped on a hidden tab
unless `syncIdleOnly` is off. Every trigger goes through one guard, so two
passes never overlap; a due interval that fires mid-pass is dropped, not
queued. `syncPagesPerPass` bounds each pass and the queue resumes at the
stored cursor.

A page ends a target when it is short, when every id on it was already in the
catalog (`known === sceneCount`), or when a `recent` walk crosses the date
window. Only a full walk sets `last_full_at`; stopping at a known page is the
normal incremental case. There is no UI trigger yet: the pass is exposed as
`window.SDR.catalogSync({maxPages})` for Phase 3 to call.

## v11 — URL identity keys

A film is not its row. The same release is one row per source, and a performer
or studio may carry one, two or three source ids, so "the same film" has to be
decided from something the sources share: the pages a release points at.

```sql
scene_urls(endpoint, box_scene_id, url_key,
           PRIMARY KEY (endpoint, box_scene_id, url_key));
CREATE INDEX scene_urls_by_key ON scene_urls(url_key);
```

- `url_key` is a normalized URL, not a raw one: scheme dropped, host
  lower-cased with `www.` and default ports removed, path lower-cased with its
  trailing slash removed, query and fragment dropped. The rules live in
  `backend/services/urls.py`; the raw URLs stay in `urls_json` for display.
- A row's keys are the URLs it lists **plus its own source page**
  (`<web base>/scenes/<id>`). The second one matters across boxes: StashDB's
  record for a film may list `theporndb.net/scenes/<uuid>` while ThePornDB's
  own row lists nothing, and the derived page is then the only bridge. One
  side carrying the key is enough.
- Two rows are the same film when their key sets intersect. That relation is
  transitive — A{a,b} ~ B{b,c} ~ C{c,d} is one film — so grouping is the
  connected component the keys form. `url_key` is an edge, never a group id:
  one key may belong to many rows, which is why hub keys are excluded.
- `catalog.films` returns the list as films: the same filters as
  `catalog.query`, grouped by `backend/services/films.py`, with the group's
  first row in the list's order as the card and the rest as `sources`.
  `count` and paging are over films.
- Hub keys: a key carried by more than `HUB_MIN_ROWS` (5) rows is a landing
  page, not an identity — a series or studio page linked from hundreds of
  releases. Hub keys are skipped when building the graph, so a shared link
  cannot merge half a library. A row that carries only hub keys is a film of
  its own. The set is recomputed at most every ten minutes and cached in
  `app_state`.
- Grouping has to see every matching row before it can page over films, so the
  candidate set is capped at `MAX_FILM_ROWS` (5000); `truncated` says when the
  cap was hit and `count` is then the count within the cap.
- Keys are replaced on every upsert, not merged: a URL the source dropped must
  stop matching, or a stale key silently merges films.
- `dedupe_key` stays for display and for rows that carry no URL; it is no
  longer the identity rule.
- The backfill runs once with the migration: every stored row's `urls_json`
  plus its own source page.

## v12 — the library side of the identity

`owned_keys` says which library scenes have a stash-box link; `owned_urls` says
which *pages* those scenes have. The second is derived from the first and from
the catalog, never uploaded: the keys already arrive with every sync pass, and
the rows they name already carry their URL keys, so a browser upload of every
library URL would be megabytes for an answer the store can compute.

```sql
owned_urls(url_key PRIMARY KEY, scene_id, updated_at) WITHOUT ROWID;
owned_meta(key PRIMARY KEY, value) WITHOUT ROWID;
```

- `catalog.replace_owned` replaces `owned_keys`, then re-derives `owned_urls`
  by joining the named rows to `scene_urls`. `owned_meta` records how many
  keys and URLs the last pass wrote, and when.
- Hub keys are dropped here exactly as in grouping. Without that, an owned row
  that lists its series page marks every other release on that page as owned —
  measured on the test library: one owned scene, 191 unrelated films claimed.
- `catalog.films` now returns `state`: `owned` when any of the film's rows has
  a page the library holds, `none` otherwise. This is the same mirror the
  ownership filter uses, just keyed by page instead of by row.
- A library scene that carries a page but no stash id is not in the mirror:
  nothing names its catalog row. Keeping those would require the upload the
  derivation avoids; the import path is where that can be added per scene.

## v13 — decisions on the film, not the row

A row is one source's copy of a film; "I want this" and "I never want this"
are about the film. They are stored per page, the same way identity and
ownership are.

```sql
decisions(kind, key_kind, key, raw_url, created_at,
          PRIMARY KEY (kind, key_kind, key));
```

- `kind` is `wanted` or `ignored`; setting one deletes the other on the same
  keys, because they answer the same question. `owned` is not a decision: it
  is a fact, mirrored in `owned_urls`, and it outranks both.
- `key_kind='url'` with a normalized key is the normal case. A decision
  written by `decisions.set` goes onto the whole URL closure of the row —
  breadth-first over `scene_urls`, bounded at 200 keys, hub keys skipped — so
  the film answers from whichever source it is opened on.
- `key_kind='row'` holds a decision made before the row was ever synced (the
  tab can ignore something the catalog has not crawled yet). `catalog.upsert`
  expands it into page keys as soon as the row arrives and deletes the row
  record.
- `raw_url` keeps the page the reader actually clicked, for repair and for the
  management list; it is not used for matching.
- `catalog.films` reports the four states in the only order that makes sense:
  `owned` (a fact), then `ignored`, then `wanted`, then `none`.
- The existing `ignore_scenes` table stays for now: it is the client's
  snapshot face of the same decision and is what the ignore manager renders
  without a query. `ignore_scene.set`/`del` write both, so the two cannot
  drift; the table goes when the manager reads `films` instead.

## v14 — subscriptions

What the background crawler follows.

```sql
subscriptions(entity_type, local_id, endpoint, stash_id, created_at,
              PRIMARY KEY (entity_type, local_id));
```

- A subscription is the plugin's own flag on a library entity, not Stash's
  favourite: favouriting is a library decision the user makes for their own
  reasons, and following is a choice about this plugin's traffic.
- The library entry is the prerequisite. The tab only exists on an entity
  page, and the box link a sync target needs comes from that page's
  `stash_ids`, so an entity the library does not hold cannot be followed —
  nor browsed, since there is no page to open.
- `entity_type` is `performer` or `studio`; the two share a local id space, so
  the pair is the key.
- Subscribing does not mean the entity is fetched on demand or kept
  up to date by itself: it puts the entity's filmography in the background
  queue. An unsubscribed entity can still be browsed and refreshed by hand.
- The link columns are a point-in-time copy. A different source can be chosen
  later; the target list re-reads the entity's `stash_ids` when it runs.
- **Superseded by v17**: the flag is a custom field on the entity, and none of
  this table remains.

## v15 — ranking snapshots

A ranking is an observation, not a fact: the same film moves, entries appear
and vanish, and a stored list without its capture time claims to be true
forever. So a capture is a snapshot.

```sql
rank_snapshots(id, endpoint, list, captured_at, content_hash,
               UNIQUE (endpoint, list, content_hash));
rank_rows(snapshot_id, box_scene_id, rank, PRIMARY KEY (snapshot_id, box_scene_id));
```

- The sync's `trending` target fetches the source's top page (`sort:
  TRENDING`) and calls `ranks.capture` with the scenes in the order they
  arrived; the target is done after that one page — the order is the
  information, and a second page is a different list.
- A capture whose content matches the newest snapshot of that list is not
  stored again: the source's ordering often holds for hours, and repeating it
  every pass would grow the table for no information. The hash covers
  `id:rank` pairs, so a moved entry is a new snapshot.
- Rows keep the source's scene ids, not catalog keys: a trending list can name
  a film the catalog has never crawled, and the join happens when a view asks.
- Retention is not implemented yet; the plan is to keep the newest snapshot
  and prune older ones on capture.

## v16 — the sync runs as jobs

A pass used to happen because a page was open. It happens because a job was
asked for, and the queue's only invariant is that one job runs at a time.

```sql
sync_jobs(id, kind, scope, scenes_limit, ignore_freshness, priority,
          status, created_at, started_at, finished_at, lease_at, error, result);
sync_heartbeat(id=1, at, source, note);
sync_schedule(key, last_run_at);
```

- `kind` is `entity` (one performer or studio, subscribed or not — a manual
  request), `entities` (every subscription — a manual "sync everything"), or
  `streams` (the `recent` groups and `trending`).
- Manual jobs carry `priority = 1`, so they sort ahead of scheduled work.
- A claimed job holds a lease that the worker refreshes between pages; a lease
  older than ten minutes is failed, not honoured, so a crashed process cannot
  block the queue.
- `sync_schedule` makes "is today's run due?" survive a restart; `sync_heartbeat`
  is the one row a status view reads to say whether the worker is alive.

**No cursors.** Every entity walk starts at page 1: "the newest N" is what an
entity means, and a scene inserted in the middle must not be skipped. A walk
that runs out of budget stops without remembering where it was; the next one
starts over. The cost is paid only by entities larger than the budget, which
are what an unlimited ("full") run is for.

## v17 — the subscription is Stash's own field

The v14 table mirrored a flag Stash could hold itself, and only one of the two
copies could be right. A subscription is now the custom field
`plugin.stashDiscoverLite.subscribed` on the performer or studio — written as
`"true"`, absent when the entity is not subscribed — and the table is dropped.

- **One source of truth.** The flag sits on the entity, in Stash's own custom
  fields: it is visible and editable there, survives anything this plugin does,
  and cannot drift from the entity it belongs to.
- **Presence, not a value.** The key existing *is* the flag, so the sync asks
  for it with `custom_fields: [{field, value: [".+"], modifier:
  MATCHES_REGEX}]` and a hand-edited `yes` counts. Clearing removes the key
  rather than storing `"false"`.
- **One key per write.** Stash's update inputs take `custom_fields:
  {partial: {...}}` and `{remove: [...]}`, so a write names only this field —
  no read-modify-write of the map, and no other field of the entity is touched.
- **Written from the page, read by the sync.** The switch and the card marks go
  through Stash's GraphQL with the page's own session (the mutation asks for
  nothing but the id, so Apollo's cache is left alone); the sync reads the flag
  and resolves the box links from the entity's `stash_ids` when it builds the
  target. `subscriptions.*` is not an operation of this plugin.

## v18 — the follow list goes

The Following view and the performer panel's follow button were the last
writers of the `followed` table, and neither survives the subscription moving
onto the entity (v17). The table is dropped.

- A follow was keyed by `(endpoint, stash-box performer id)`, so it could name
  an entity the library did not hold — and the sync, which reads the custom
  field, could not see it. The two lists drifted the moment v17 landed: a
  performer followed in the panel was invisible to the crawler, and a
  performer subscribed from their Stash page was invisible to the page.
- What is left is one way to subscribe (the switch beside the name icons and
  the mark on the cards) and one source of truth (the field on the entity).
- `localStorage`'s `SDR:dp:follow.v1` is no longer read or written; a stale
  copy is harmless and is left for the browser to expire.

## v19 — a row remembers which stream fetched it

Two shapes of crawl fill the catalog: the walks that follow a subscription (an
entity's filmography, and the `recent` group whose query names the subscribed
ids) and the one source-wide stream, `trending`. The feed is read as "what my
subscriptions hold", so the one stream that reaches outside them has to be
tellable apart.

```sql
ALTER TABLE scenes ADD COLUMN origin TEXT NOT NULL DEFAULT '';
```

- `origin` is `entity`, `recent`, `trending`, or `""` for a row written before
  this version. It is set by the walk that fetched the page, not by the row's
  own contents.
- A row fetched by more than one stream keeps the strongest: `entity` >
  `recent` > `trending`. "A subscribed entity has it" outranks "it was in a
  ranking", and a later weaker walk must not downgrade the row.
- `catalog.films` takes `exclude_origin`, and the feed sends `trending`: those
  rows exist only so a ranking has card fields to join, and they are not part
  of what the subscriptions fetched. The Trending view reads them by snapshot
  id and is unaffected.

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
- No full-site mirror: the catalog holds what the library and subscriptions can
  reach, plus a bounded recent window.
- No FTS index initially; browsing is by performer, studio and date.
