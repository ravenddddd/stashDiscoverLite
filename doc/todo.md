# Deferred work

Things left out on purpose, and what unblocks each one. Nothing here is a
promise; the order is the order they become cheap.

## CSS partials

Split `src/styles/index.css` (≈3.4k lines) into ownership partials:

```
src/styles/
  index.css        @import entry, still the only file Stash receives
  base.css         variables, reset, buttons/chips/toast
  tab.css          toolbar, grid, cards, pager, selection bar
  modal.css        scene modal, carousel, performer card
  discover.css     .sdr-dp-* (until that page is migrated)
```

esbuild inlines `@import`, so the output stays one stylesheet.

**No longer blocked by:** the discover-page migration (below) is done,
so the rules can be separated by owner. Keep `index.css` as the only entry,
compare the built CSS (rule count and bytes) before and after, and re-run the
E2E suite.

## Discover page — what remains

The page has been split: `src/discover/index.ts` is a typed entry point that
composes the shell, the data orchestrator, the selection module and the views.
Every module under `src/discover/` is type-checked and linted by the same rules
as the rest of the repository, and all of the page's interface text is keyed
(`dp.shell.*`, `dp.sel.*`, `dp.ignored.*`, `dp.settings.*`).

Left:

- **React migration, in progress (2026-11-07).** The shell is React:
  `page.tsx` renders the header, the tabs and a content container, and reads
  `pageState` through `useSyncExternalStore` (`notifyPage()` replaced the old
  `render()`). The view renderers still paint into that container one at a
  time (`views/paint.ts`). Remaining: convert the views to components, then
  delete `el()`, `stateBox()`, `miniPerfCard()`, `pagerBar()`,
  `render/react-roots.ts` and `pageState.refs`. The row trim moves to a layout
  effect plus `ResizeObserver` at the same time.
- **`window.SDR` — the last narrowing, parked (2026-11-07).** The namespace
  now carries the 32 keys the page actually reads; the dead exports are gone.
  What is left is the step the plan describes: make the stateless reads
  ordinary imports inside the lazy bundle, so the namespace holds only what
  must be a single instance.

  Move to imports: `appUrl`, `brandNameForEndpoint`, `localDateStr`,
  `callGQL`, `layoutCardGrid` (and the `t` they imply). Keep exported:
  `cacheImage` / `cacheImages` (the page's covers resolve through the main
  bundle's image map), `dpIgnore` and `store`, `modalBack` /
  `bindOverlayClose` / `guardScrollChain` / `banButton` (the scene modal and
  its back stack), `boxRateLimiter` and the three box calls, `pollFollowed`,
  `syncStickyEnv`, `toast`, `discoverMount`, `version`, `SCENE_SAVED_EVENT`.
  `catalogSync` and `cacheImages` also stay as the manual console entries.

  Why it is parked: `src/discover/bridge.ts` already turns every read into a
  typed function, so the payoff is mostly cosmetic; the risk is pulling a
  module that holds state (the image cache, the toast container, the ignore
  memo) into the lazy bundle as a second copy. Do it only with the page's E2E
  suite and with each moved module checked to be state-free — duplicating
  code is free, duplicating state is not.
- **No `@ts-nocheck` is left.** The last three verbatim modules (`ui/scene-dom`,
  `features/discover/nav`, `features/settings/test-button`) are typed and
  linted; the only biome override left is the stylesheet's `!important`-style
  rules, which are deliberate.
- **Catalog or cache** for the box data. The page fetches from stash-box with
  its own SWR cache; it cannot move wholesale to the server catalog, because
  the catalog holds no trending-performer or co-star data.


## Discover page chrome (parked 2026-11-07)

The filter row is gone. The page is now: header (title, meta chips, refresh),
tabs, content. Removed with the row: in-page search, sort, page size, the card-
size slider, the source select, and the multi-select entry button with its bar
(exit / count / select-all / follow / ignore).

What still exists underneath:

- `dpPrefs().sort`, `.perPage`, `.csize` and `.source` are still read by the
  views, and the settings view still writes `.source`, so changing the source
  happens there now; the others fall back to their defaults.
- The selection module went with the bar on 2026-11-07: `selection.ts`, its
  unit test, the `dp.sel.*` keys, the `state.sel` set and the checkbox /
  `is-selecting` stylesheet rules. The last commit that still carries it is
  `959c2e4`; rebuilding the bar means restoring it from there, or writing it
  again against the native `Button`/`ButtonGroup` controls.

When rebuilding, prefer the tab's native components — `ClearableInput`,
`SortBySelect`, `PageSizeSelector`, `ZoomSlider` and `Button`/`ButtonGroup` —
over the hand-rolled row, and give the selection bar a home (a compact header
group or a floating bar). Two things to restore with it: the E2E spec that
walked the selection seam (removed with the button) and the stylesheet rules.

## State: zustand or a plain module

The reactive UI state is on zustand — one `create()` per store, actions on the
store, `getState()` outside React, selectors inside: the carousel, the tab
view, the modal's search slice, the selection set and the modal details.

Four kinds of state deliberately stay plain modules, and the difference is what
their subscribers are, not a matter of taste:

- **persistent records** (`stores/ignore.ts`): a localStorage record with a
  memo, caps and a server mirror. Nothing subscribes to it — callers ask
  `isSceneIgnored` — and the discover page reaches it across the bundle
  boundary, where a store instance would not travel.
- **the server bridge** (`stores/server-store.ts`): an async hydrate/flush with
  a `whenStoreReady()` promise, not UI state.
- **session facts** (`features/tab/state/session.ts`): read synchronously on
  the request path, rendered by nobody.

A store would add a wrapper around `getState()` with no selector to serve, and
migrating `ignore` in particular risks the storage format and the caps that
protect user decisions. If a component ever needs to re-render on one of these
(for example an "ignored" count in the UI chrome), wrap that one piece in a
store then — the event and the module stay the source of truth.

## DMM trailer (preview video)

The r18.dev JSON has a `sample_url` field that can hold the DMM preview mp4
(for the sampled work it was `null`, so coverage is unverified). The URL is an
opaque DMM CDN token — it cannot be derived from the scene URL.

A browser cannot play it directly when only the NAS has a route to DMM. The
workable shape: a Python op downloads the mp4 through the Stash host's proxy
into `assets/cache/trailers/`, records the path on the scene row, and the page
plays it from `/plugin/<id>/assets/...`. Open questions before building it:

- `runPluginOperation` is synchronous and a download can outlive the reverse
  proxy timeout, so it needs a background job plus a status poll.
- Whether Stash's static handler supports Range (seeking).
- A size budget and eviction policy; plugin updates may clear `assets/`.
- `assets/` is anonymously readable — trailers would be too.

## Sync surface

The catalog sync is console-only (`SDR.catalogSync()`). A log/status system —
event store plus a page — is planned later. The intended seam is a small
`src/lib/log.ts` wrapper (not written yet): sync events go through it now, so
the later store only changes that one module. Until then a fresh install shows
an empty tab until the command is run.

## Covers stored as blobs

`scenes.images_json` keeps only URLs, so covers depend on the box CDN and every
card load is a network hit. Offline or after a CDN change, the fallback chain
eventually hides the image.

Goal: after a sync, download one cover per scene into the plugin's own storage
and let the card render it locally.

Notes for when this is picked up:

- A `scene_covers` table keyed by `(endpoint, box_scene_id)` with `bytes`,
  `content_type`, `fetched_at`, plus a size cap; bump `PRAGMA user_version`
  with a migration, following the migration pattern in `backend/store/schema.py`.
- Download during the sync pass in the background (bounded concurrency, same
  per-source rate limiting), never on card render.
- Serving is the open question: `interface: raw` answers with JSON, and plugin
  assets are static. Either an operation that returns a `data:` URL for the
  card, or files written beside the SQLite and referenced through the plugin's
  asset path — decide by measuring a few hundred covers.
- Budget: cap total bytes, evict least-recently-seen first, drop covers of
  scenes that went `gone`; keep the URL as the fallback until a blob exists.
- One small size is enough for cards; the modal keeps using the full-size URL.

## Filter sidebar

The scene modal has fully moved to React and now uses Stash's own
Bootstrap modal (header/body/footer, `.close`, `.btn` variants), so the
active theme — including community CSS themes — paints it. What remains in
`main.ts` is the body composition and the DMM probing that feeds the
carousel. The filter sidebar
was never ported — it needs a `ListFilterModel` equivalent — and is the last
native-parity item tracked in `doc/ui-parity.md`.

## Find/link flow

Removed with the live-query path: linking a performer from inside the tab is
gone. If it comes back, it belongs with the sync/log surface rather than the
tab, which now only reads the catalog.

## Studio images and library state

Add studio artwork to the scene cards' studio line and the modal's Studio
field, with the same local/source split as performers and tags:

- read the box studio's image (the studio cards already have one) through the
  catalog and cache it like the other images;
- resolve the local studio by `stash_id_endpoint`; when linked use the local
  name and image and open its Stash page, otherwise keep the box name/image
  and open the box studio page;
- show the state in both places: the card's studio text and the modal's Studio
  value need the same local/source marker (cloud for source-only, none for a
  linked studio).

## Image cache throughput

Measured on the test instance (1839 scenes): `image.ensure` sustains about 1.5
images per second with four workers, and a failing URL costs the full 15-second
timeout before the batch moves on. A 100-scene page yields roughly 390 URLs
(100 covers, ~250 performer photos, the site icons), while the sync loop
finishes a page in about a second — so the background prefetch never catches
up, and `remaining` sits around 1450.

The fix is scope before speed:

- prefetch covers during sync, and only those; fetch performer photos when a
  hover popover opens (or not at all), and put the small, heavily reused site
  icons in their own batch. That is ~390 → ~100 URLs per page;
- then raise throughput: `IMAGE_WORKERS` 4 → 8, the timeout 15 s → 8 s, and the
  frontend batch 6 → 20 (the backend's cap). Confirm the box CDN tolerates the
  concurrency before going further;
- order the full sweep (`missing: true`) newest-first, so a backlog fills with
  what the grid actually shows instead of arbitrary rows;
- decide whether a session should run a bounded `SDR.cacheImages()` pass on its
  own. It is manual today, and it costs bandwidth.

## Cold start / imports

Every plugin call is a fresh Python process, so the import graph is paid on
every operation. `import backend.main` measures ~110 ms on the development
machine, which is about what a `load` op costs end to end — the work is
negligible, the imports are not.

Rough breakdown: urllib/http.client 23 ms, xml.etree.ElementTree 23 ms,
concurrent.futures 13 ms, traceback 18 ms; the rest is json, sqlite3 and the
package itself.

- resolve `MODES` in `backend/main.py` and the `OPS` registry in
  `backend/ops/store.py` lazily by module path, so a `load` does not import
  ElementTree, the image downloader or the sync module;
- move the `services.r18` import inside `schema._migrate_v6`; it only runs on
  the upgrade;
- import `traceback` in the exception branch only.

Expected: the network-free ops (`load`, `catalog.query`, `sync.*`) drop from
~110 ms of imports to ~20 ms. `search` and `push` are unchanged — they need
urllib and XML anyway. Tests import the modules they patch, so nothing there
changes; the store contract replay covers the behaviour.

## Sync round-trips

The sync loop costs two plugin ops and one box request per page: `sync.next`
picks the target, `catalogUpsert` stores the page, `sync.report` moves the
cursor. With ~100 ms of fixed cost per op, two of the three calls are pure
overhead — about 200 ms per page, or 25% of a pass whose box request dominates.

- `sync.next` takes a `limit` and returns several targets that are not
  `running`; the loop processes one page each and then reports them in one
  `sync.report` call that accepts a list;
- keep the per-page report before the next `next`, or a crash would re-fetch
  already-reported cursors — batching is safe only across one page per target;
- `catalogUpsert` stays per page: buffering pages would grow the payload and
  lose rows on a crash between the report and the flush.

Expected: 3 ops per page → 1 + 2/N, roughly −25% of the loop's fixed cost at
N = 10. Measure with the dev instance's op timings before and after.

## Server maintenance

Small housekeeping that is currently nobody's job:

- run `PRAGMA optimize` after the ops that write many rows (sync report,
  catalog upsert), and check `ANALYZE` once the catalog is large;
- prune `sync_runs`: one row per target per report, with nothing deleting them;
- `catalog.clear` deletes rows but leaves the file at its high-water mark;
  `VACUUM` after a clear would return the space;
- nothing explicitly checkpoints the WAL; the last connection to close does it.

## Scene list truncation

`catalog.query` caps `limit` at 500, while the tab asks for 1000 rows per source
and shows `count` — the true total — next to a pager that only spans the rows
it received. A filmography with more than 500 missing scenes silently loses the
rest, and the header disagrees with the list.

Options, cheapest first:

- say "showing the first 500 of N" in the tab, so the number stops lying;
- page server-side: the op already takes `offset`, so the tab could load a page
  at a time and let the pager drive it (the honest fix, but it changes the tab's
  loading state);
- raising the cap only moves the payload problem: the list is already ~1 MB at
  500 rows.

## Small leftovers

- `find.*`, `panel.*` and `import.*` message keys are unused since the tab was
  reduced to the catalog view and the import flow was removed.
- `session.ts` still carries fields for the removed panels/find flow
  (`findOpen`, `editWatching`, `boxStatus`, …); prune once nothing reads them.