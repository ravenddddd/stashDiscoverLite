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

**Blocked by:** the discover-page rules and the tab rules interleave in 47
runs. Concatenating them as separate partials reorders the cascade and can
flip same-specificity overrides. Do this as part of the discover-page
migration (below), when the rules can be separated by owner for real.

**When doing it:** keep `index.css` as the only entry, compare the built CSS
(rule count and bytes) before and after, and re-run the E2E suite.

## Discover page migration (phase 4)

The page is now built from `src/discover/index.ts` (esbuild), so it can be
split module by module. `theme.ts` is out; `index.ts` still holds the rest —
its own cache, its own list mode, and the biggest CSS block. Each extracted
module replaces one `window.SDR` read with an import. Finishing this unblocks
the CSS split and retires `SDR.buildSceneCard` / `SDR.buildSceneTable` /
`SDR.layoutCardGrid`.

**i18n goes with it, not before.** The page is English-only today: about 120
hardcoded strings, plus 24 zh/en pairs that are already dead (`errText` always
returns English, the nav reads `.en`, `lookbackText`'s `zh` argument is never
true). Translating the blob now means touching every one of those lines twice,
in a file with no tests; keying each screen as its module is extracted touches
them once, at the moment the key namespace is clear. Checklist per extracted
module:

- every string goes through `t("dp.<screen>.<name>")`, concatenations become
  `{params}`, and the four catalogs gain the keys;
- delete the dead `{zh, en}` / `[zh, en]` pairs rather than translating them;
- log lines stay English (`console.warn("[SDR] …")`), and Chinese comments are
  translated as part of the move;
- once the whole file is split, `tests/unit/no-inline-chinese.test.ts` drops
  `src/discover/index.ts` from its allowlist (the test arrives with the first
  translated module).

Two things the page needs that the tab already has: a locale across the bundle
boundary (the lazy bundle gets its own copy of `lib/i18n`, so `setLocale` in
the main bundle does not reach it — persist the locale in `sessionStorage` and
read it at startup), and native labels via `tn()` for anything Stash already
names (the scene-list column headers are the first case).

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