# How stashDiscoverLite works

This is the core of the plugin: where data comes from, how a card is
identified, what is stored, and what is allowed to run when. Everything else
in `doc/` is a detail of one of these decisions.

## 1. The shape of the thing

Four participants, and each has exactly one job:

| Participant | Job |
|---|---|
| **Stash** | Owns the library, the source configuration, the JobManager (queue, progress, cancel) and the process that runs a plugin operation. |
| **Plugin process (Python)** | Started by Stash for one operation or one task, prints one JSON line, exits. Anything that must outlive a call lives in the store. |
| **SQLite store** (`data/sdl.sqlite3`) | The catalog, decisions, ownership mirror, crawl timestamps and stream state. |
| **Browser** | Reads the store and asks for work. **It never talks to a source.** |

Source requests live in `backend/services/source/client.py`, so API keys never
reach the page and a 429 is retried once for everyone. Rate limiting has one
module's math and two clocks: the in-process one for task reads, and the
store's `request_pacer` for reads routed through a task.

## 2. One operation, end to end

```
browser  fetch POST /graphql
         mutation { runPluginOperation(plugin_id, args:{mode:"store", op, payload}) }
Stash    spawn python {pluginDir}/stashDiscoverLite.py {fragment}
python   protocol.read_fragment()        -> args.mode / op / payload
         Ctx(fragment).stash             -> Stash GraphQL client (session cookie)
         ops.store.run(op, payload, dir, stash)
stdout   one line: {"output": ...} or {"error": ...}
```

A task (mode `task`) is the same process shape, but Stash spawns it from its
own JobManager (`runPluginTask`) and parses progress markers from stderr.

## 3. Identity: a card is a row

A row is one `(endpoint, box_scene_id)` pair. It is not merged with the same
release on another source, and it does not carry URL identity.

- `stash_key = lower(endpoint || ':' || box_scene_id)` is the ownership and
  decision key, stored on the row and indexed;
- owned means "this source's link is in the library" (`owned_keys`);
- there is no hub detection, no transitive closure and no `dedupe_key`.

The cost is explicit: the same release is two cards on two sources, and a
decision on one does not answer for the other.

## 4. The four states

| State | Meaning | Test |
|---|---|---|
| **owned** | the library has it | `owned_keys` has the row's `stash_key` |
| **ignored** | the reader hid it | `decisions('ignored')` has the key |
| **wanted** | the reader saved it | `decisions('wanted')` has the key |
| **none** | no opinion | neither |

Priority: owned > ignored > wanted > none. The lists name the states they
want as the `scene_state` criterion: no value means the default (ignored
hidden, wanted kept), and a wanted or ignored set narrows to it. The two
decision lookups are index hits.

## 5. What is stored

`doc/schema.md` is the authoritative list. In one line: `scenes` (the cards),
`trend` (a ranking's order), `owned_keys`, `decisions`,
`sync_state` (when a group was last refreshed), `stream_state` (how many pages
of a source list are stored), and the performer/studio/image caches.

## 6. Sync and Scan are Stash tasks

Execution has one place: Stash's JobManager.

```
runPluginTask(plugin_id, task_name: "Sync" | "Scan", args_map)
```

- `Sync` reads the subscriptions (a custom field on performers, studios and —
  since v23 — tags) and refreshes each due `(endpoint, kind)` group's recent
  window: the source is asked for scenes dated after the cutoff (`recentDays`)
  in one date-filtered walk, which also returns upcoming pre-orders because
  their dates are in the future. There is no page budget: the walk stops at
  the window's short page. A group that fails is logged and retried next pass.
  It refreshes the ownership mirror first. No walk of individual entities, no
  cursor: every run starts at page 1. The rows are ordinary catalogue rows; the
  subscription scope is a read-time filter, not a mark (v22). All the subscribed
  tags on one source are a single group, so the source query asks for their ids
  together. Each scene row also carries its performers' full profile (the
  scene query selects the performer page's fields inline), so a crawl stores
  everything the performer page shows and that page is a local read. The
  lower-bandwidth batch query (`findPerformers(ids:)`) is dormant in
  `services/performer_profiles.py` until a source release ships it.
- `Scan` walks one entity's whole filmography (`scope: entity:<endpoint>|<kind>|<id>`,
  kind `performer`, `studio` or `tag`)
  or every subscribed entity (`scope: subscribed`) with no page budget. With no
  scope it does nothing but log — clicking it in Stash's Tasks page must not
  crawl the world.
- Progress is sent on stderr as `\x01p\x02<0..1>` per page; messages as
  `\x01i\x02<text>`; cancel is `stopJob`, which kills the process.

Two resident processes do the work between plugin calls; each has its own
runtime file, pid file, control file and log under `data/`.

The `sync` worker is a scheduler, not a crawler: every few minutes it checks
whether a subscription group is due and calls `runPluginTask("Sync")`. One
setting governs it: `syncEnabled` (on by default) is both the permission to
dispatch and the reason `ensure` starts the process at all — turning it off
stops the process at the next click, and the process also exits by itself when
a tick reads the switch as off. Opening the Discover page performs the same due
check in the browser and dispatches the task when something is due; other
Stash pages still make the call as a backend-health probe, but do not start a
crawl from a library browse.

The `media` worker polls the downloader and runs the imports (the import itself
must not be a Stash task: the job queue is serial, so a task waiting for its own
scan would deadlock). No setting gates it — a pushed download's progress and a
manual scan both need it — so `ensure` always starts it; `autoScan` only decides
whether a finished row is queued by itself. Its liveness and the sync worker's
are separate rows (`heartbeat:sync`, `heartbeat:media`), which is what the
settings page reports.

A group's walk has no request cap: the `recentDays` window is its bound, and
`Scan` is what fills a gap deeper than it. A `Sync` run can be forced
(`force: true`), which ignores a group's clock but still respects the range.

## 7. Reading

- `catalog.scenes` is the local read every view shares: filters by endpoint,
  performer, studio, tag, subscribed entities (the backend resolves Stash's
  custom field into box ids), date window, ownership and decision state.
- `catalog.stream` reads a source list on demand. A view asks for a slice; the
  operation stores the source pages that slice needs (`stream_state.pages`),
  then answers from SQLite. `trend` and `latest` share this path, as does one
  entity's filmography — a performer, a studio or, since v23, a tag. Both
  paths re-read page one when the stream's clock runs out: `trend`/`latest`
  use `recentRefreshHours`, the same clock that schedules the subscription
  sync, while an entity's list uses its own `entityRefreshHours`. The box
  query for a tag is `tags: {value, modifier: INCLUDES}`, the same criterion
  shape the other two use. The ranking honours `missing_only` as well: owned
  rows are filtered before the LIMIT, so they do not take a slot and the order
  is unchanged. The tri-state scene filter — normal, wanted or ignored — and
  the release window are criteria on every list, the injected entity tab and
  the Discover entity pages included, and every read reads them from the same
  criteria dict.
- The "released only" toggle is a filter, not a second stream: when the first
  pages are pre-orders, the operation keeps fetching until the filtered slice
  is full or the list's page cap is reached (two for the view lists, twenty
  for an entity).
- A decision view (the `scene_state` criterion names wanted or ignored) is a
  view over the rows already stored — it never walks the source to fill its slice. Walking a
  large filmography for the few marked rows is a request storm that made the
  tab look stuck; the page simply shows what the store has.
- The performer/studio/tag tab counts two things — the source's total (cached
  in `stream_state.total`) and the library's own count (a Stash query, the tag
  criterion for a tag) — and pages the difference. Search stays disabled until
  `pages * 100 >= total`; the sort works in both modes. A stored-rows order
  (anything but the stream's own date-descending order, or the newest list's
  or ranking's source order on the Discover page) reads the cache instead of a
  source page, and the cache switch shows that as its lock reason.
- Every `missing_only` read reconciles the ownership mirror first. The mirror
  is read from Stash's own SQLite file (`scene_stash_ids`), not from GraphQL:
  the path comes from `configuration.general.databasePath` and the file is
  opened with a read-only `ATTACH` (`mode=ro`). Only the configured sources'
  rows are copied, and the write is a diff.
  - A page that shows an entity's "already in the library" count asks for it
    on the same read (`owned_entity` in the payload): the number comes from the
    same attach that refreshes the mirror, so it and the "missing" rows cannot
    come from different moments. The response carries the attempt's outcome
    (`owned.refreshed`, `detail`), which is what the tab's `?` mark is drawn
    from. The browser no longer counts owned scenes itself.
  - This is an *unsupported* interface by Stash's own docs (plugins are
    documented to use `server_connection`/GraphQL). If the read fails — no
    path, permissions, WAL, a renamed table after an upgrade — the failure is
    logged and the previous mirror is kept; the read still answers, and `Sync`
    retries. There is deliberately no second read path.

## 8. Invariants

1. The browser never sends a request to a source; API keys stay in Python.
2. Page and backend speak only `runPluginOperation` / `runPluginTask`, one JSON
   line each way.
3. One row is one card: no cross-source merge and no URL identity.
4. Owned is derived from the library, per source, never inferred across
   sources.
5. The background only refreshes the subscription window; rankings, newest and
   tabs are read when someone looks.
6. Execution has one place: a Stash job. There is no second queue.
7. Success writes no log line; failure and warnings do, with a readable reason.
8. Every source request is rate limited and 429-retried in one module
   (`backend/services/source/client.py`); routed reads reserve their slot in
   the store first (`request_pacer`), so the spacing survives the process
   boundary.

## 9. Known limits

- The same release is one card per source; decisions do not cross sources.
- Owned means owned *on this source*; a library scraped from A shows B's copy
  of the same scene as missing.
- There is no per-performer ignore; a future version would extend
  `decisions.kind` without adding a table.
- A ranking or the newest list keeps what its row setting says
  (`latestRows` / `trendRows`, 200 by default, rounded up to whole 100-row
  source pages) and can be switched off; an entity's filmography may keep
  twenty pages, and the deeper reaches need `Scan`.
- The search is a page-layer query (`?q=`) over the stored card fields and the
  entities they carry: title, code, details, director, studio, performer and
  tag names with their aliases (`backend/store/search.py`). A searched
  source-backed list reads the cache, because a source has no search.
- A cache-only "newest" read is the stored pages' window, not the whole
  catalog: `catalog.stream` passes their row count as `newest_rows`, the read
  caps its first N (filtered) rows there, and the pager stops at the same
  number. When the stored pages have taken everything a view will hold, the
  cache switch is drawn locked (a statement, not a read mode).
- "Subscribed recent" covers the subscription window only (30 days by
  default); older scenes need the tab or a manual `Scan`.
- The "newest" view is the source's own newest list (`catalog.stream:
  latest`), not the subscriptions; the two are separate views since v22.
- The Discover tab's missing count is approximate until a full scan:
  `source total − library count`, with a "N ignored" note for hidden rows.
- Subscriptions exist only on entities that carry a stash id for a configured
  source.
- Only the current Stash version is supported, and the host needs Python 3.


## 10. How the code is laid out

The sections above describe what the program does. This one describes where it
lives, because the tree is the part that rots: three lineages of front-end code
(upstream copies, hand-written components, feature surfaces) and a back end
whose entry points, adapters and domain services sit in one flat directory.

### Contracts that survive any move

None of these may change as part of a refactor; each is a wire value, a file
Stash reads, or state in a database someone already has.

| Contract | Where |
|---|---|
| The plugin id | the manifest's file name (`stashDiscoverLite.yml`) |
| The bundle names | `build.mjs`: `stashDiscoverLite.js`, `.css`, `.py` |
| Operation names and payload keys | `mode`/`op` strings, `backend/entry/main.py` `MODES`, `backend/ops/store.py` `OPS` |
| The schema and its version | `backend/store/schema.py`, `data/sdl.sqlite3` |
| Plugin setting keys | the values under `configuration.plugins[<id>]` and every reader of them (`src/config/`, `backend/core/settings.py`) |
| The copies' provenance | `src/native/**` keeps its upstream header, revision and licence |

### The front end, bottom up

| Layer | What it is | May import |
|---|---|---|
| `src/lib/` | Leaves: i18n, dates, urls, errors, formatting | nothing outside `lib/` |
| `src/api/`, `src/data/`, `src/config/`, `src/stores/` | Stash's GraphQL, the plugin's ops, page-layer preferences, client-side stores | `lib/` |
| `src/native/` | **Copies** of Stash components: only import lines and a documented adaptation differ from upstream | `lib/` and `native/` |
| `src/ui/` | The plugin's own components, shared across surfaces: `scene-list` (the list shell), the React shim | `lib/`, `native/`, `ui/` |
| `src/features/` | One surface each: `discover` (the standalone page's shell, which composes the others), `core` (the page runtime those surfaces share), `discover-tab`, `entity`, `entities`, `dialog`, `settings`, `scenes`, `performers`, `overview`, `downloads`, and `filter` (the filter stack the lists share: the chrome kit, the scenes and performers filters, their sidebars, the criteria helpers, the address codec) | anything below |
| `src/messages/`, `src/styles/`, `src/types/` | Data, not code | — |

Two rules make the rest follow. **`native/` never imports a feature**: a copy
that reaches into the plugin's logic stops being a copy. **A feature never
imports another feature**, apart from the ledger in
`tests/unit/architecture.test.ts`: what two surfaces share belongs in `ui/`.
`features/filter` is one shared feature — its performer side draws the entity
feature's criterion editors, which `ui/` may not import, so every list that
filters imports it instead of keeping a copy. The other is `features/core`:
the Discover page's state, actions, dataset base and source switch, which every
Discover surface reads so that none of them has to read the page shell. The
Scenes tab owns its own mode table (`features/scenes/modes.ts`), which the
page's address reads for `?mode=`; the Performers tab owns its address codec
(`features/performers/route.ts`), with the mode/sort vocabulary and defaults
in `config/performer-list.ts` so the store can type its own fields without
reading a feature. The tab row itself is `src/ui/controls/tabs.tsx`, since it is only
Stash's Nav plus clicks. Pure `import type` statements are not
edges — they are erased before run time — so the ledger describes what may
run, not what the compiler sees.

`src/features/discover/` is the page's shell: `page.tsx` renders and follows
the address, `actions.ts` holds every state move a surface asks for (switching
a view, a filter, a sort, a page), `page-data.ts` owns the datasets,
`address/` reads, applies and builds the page's URL — one record that the host
router and the window poll both follow — and `nav.tsx` registers the entry and
the route. `features/core/` is what every surface
below it reads; it never imports the shell. The injected tab
(`features/discover-tab/`) keeps the same shell split apart from the address,
which only the page has.

### The back end, bottom up

| Layer | What it is | May import |
|---|---|---|
| `backend/core/` | `errors`, `log`, `messages`, `progress`, `settings` — the vocabulary everything else speaks | nothing above it |
| `backend/adapters/` | `stash` (Stash's GraphQL and database), `net` (outbound HTTP) | `core/` |
| `backend/store/` | Schema, SQLite reads and writes, migrations | `core/` |
| `backend/services/` | Domain work: sources, indexers, downloaders, import, scrapers | `core/`, `adapters/`, `store/` |
| `backend/entry/` | `protocol` (the JSON envelope), `context` (one invocation), `main` (dispatch), `daemon` (the background heartbeat) | everything below |
| `backend/ops/` | One use case per module, registered in `ops/store.py` | everything below |

The root used to hold `errors`, `log`, `messages`, `progress`, `settings`,
`protocol`, `context`, `main`, `daemon`, `stash` and `net` at the same level as
the three packages. They live in `core/`, `entry/` and `adapters/` now, and
`ops/`, `services/` and `store/` did not move: the six packages are the six
layers above, in name and in import direction.

### Tests follow the source

The target is `tests/unit/` mirroring `src/` (one file per module or module
group) and `tests/python` mirroring `backend/`. Today `tests/unit` is flat — 125
files in one directory — so this is a move to make, not a description of the
tree as it stands. `tests/e2e` stays flat: it drives a page, not a module.

Two boundary tests are the point of this document, and both exist:

- `tests/unit/architecture.test.ts` — reads the import graph under `src/` and
  asserts the table above.
- `tests/python/test_layering.py` — parses the imports under `backend/` and
  asserts its table.

Without them the tables are advice; with them a change that re-mixes the layers
fails the build, which is cheaper than noticing it a year later.

### How the layering was reached

The order this was done in, so a later change can tell what has already been
paid for:

1. **The two boundary tests and this document.** The rules are enforced against
   the tree, with the remaining exceptions listed by file.
2. **`backend/` split into `core/`, `adapters/`, `entry/`.** `ops/`, `services/`
   and `store/` did not move.
3. **The front end's cycles removed.** The three that existed (tab↔dialog,
   discover↔dialog, discover↔settings) are gone. The Discover page's shared
   runtime later moved out of the page shell into `features/core`, which
   removed the shell↔surface cycles too; the feature graph is acyclic and the
   test's ledger is a plain allow-list.
4. **The oversized files split** — the settings page by section.
5. **Still open:** `tests/unit` is flat rather than mirroring `src/`, and
   `doc/settings.md` does not exist yet; `tests/python/test_registry.py` keeps
   `doc/ops.md` honest.

Every phase ends with `pnpm test` green and one commit. Moving beats rewriting:
a file that works is moved, not re-typed, and `src/native/**` is never rewritten
at all — its provenance is the reason it can be trusted.
