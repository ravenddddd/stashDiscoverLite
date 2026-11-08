# Deferred work

Things left out on purpose, and what unblocks each one. Nothing here is a
promise; the order is the order they become cheap.

## CSS partials

Split `src/styles/index.css` (2,852 lines) into ownership partials, still
shipped as one stylesheet:

```
src/styles/
  index.css      @import entry; the only file the manifest names
  base.css       :root tokens, reset, shared atoms (buttons, chips, toast)
  tab.css        tab pane, toolbar, card grid, pager
  modal.css      scene modal, carousel, performer card
  discover.css   .sdr-dp-*, .sdr-nav-item, the discover modals
```

`discover.css` is permanent now that the page is React — it is not a
migration leftover.

Facts to carry into the work:

- **The build copies the stylesheet today** (`build.mjs` uses
  `copyFileSync`). `@import` only becomes one file if esbuild bundles it
  (`bundle: true`), so the build change comes first and must leave the output
  byte-identical.
- **The rule blocks are interleaved.** `.sdr-dp-*` runs from line 213 to
  2846, mixed with tab and modal rules, so this is block-by-block moving, not
  range cuts.
- **Shared selectors.** `.sdr-card-grid` and its `.scene-card` descendants
  serve both the tab and the discover page (the page overrides through
  `.sdr-dp-page .sdr-card-grid`). Pick one home for the shared base rules.
- Keep `:root`/reset first, and keep each selector's base rules and its later
  `@media` overrides in the same partial and in the original order. The file
  has 17 media blocks, 8 keyframes, 7 `!important` and 2 `url()`.

Verification:

- a rule-level invariant: parse the old and the new stylesheet, compare the
  multiset of rules (selector + declarations), and list any selector that
  appears in two partials;
- built stylesheet bytes and rule count; only whitespace and comments may
  differ;
- the E2E suite, plus desktop and 390×844 screenshots of the tab, the scene
  modal, the discover page and the settings view.

Order (one commit each, so a regression is attributable):

1. bundle the CSS in the build, with no content change;
2. move the blocks into the partials, with no declaration changed;
3. delete dead rules — `sdr-find-*` and `sdr-import-*` are already
   unreferenced by `src`;
4. later: remove the `!important`s one at a time.

Do the native-style pass below first: it deletes or rewrites a large part of
`.sdr-dp-*`, and splitting the smaller file afterwards is cheaper and has less
to undo.

## Discover page — native Stash style

Goal: the page's controls, typography and spacing come from Stash; the hub
layout (tabs over modules) stays, because native has no equivalent page. This
is not a rewrite into a list page — that would trade the page's shape for
parity it does not need.

Reference anchors, all in the workspace's `reference/stash` checkout (sparse:
a missing directory means it is out of the cone, not that the file is absent):

| Surface | Native reference |
|---|---|
| Detail-page tabs | `ui/v2.5/src/components/Shared/DetailsPage/Tabs.tsx`, used by the performer page: react-bootstrap `Tabs`/`Tab`, which renders Bootstrap `nav-tabs` / `nav-link` |
| List page shell | `ui/v2.5/src/App.tsx` (`.main.container-fluid`), toolbar, `PaginationIndex` / `Pagination` |
| Empty result | a native empty list, not a custom loading panel |

`PluginApi.libraries.Bootstrap` is the whole react-bootstrap namespace, so
`Tabs`, `Tab`, `Nav`, `Form`, `Button` and `Badge` are reachable without a
port; the work is adding the exports to `native/stash.ts` and using them.

### What stays bespoke

Recorded as plugin-specific, restyled but not replaced: the overview module
sections, the follow accordion rows, the ignored cards, the settings sections
and the mini performer cards. Write this list, with screenshots, into
`doc/ui-parity.md` before the first swap — "looks native" needs a judgement
basis that survives the next session.

### Order

0. **Pin the reference.** Screenshot a native detail page and a list page on
   :9997, note the classes and paddings, and add the inventory plus the
   deviations above to `doc/ui-parity.md`. This step is what makes the rest
   checkable instead of a matter of taste.
1. **Tabs — done (2026-11-07).** All five rows (the page's tabs, drill's
   Released/Upcoming, performers' Local/Co-star/Hot, the ignored manager's
   Scenes/Performers) render through `ui/tabs.tsx` as native
   `nav nav-tabs` / `nav-pills` markup; the ignored row uses pills. Two
   findings worth keeping:

   - the markup is built by hand, not with react-bootstrap's `Nav`: the
     Bootstrap namespace is absent in jsdom, so a `Nav` from there would
     render nothing in the unit tests, and `Nav` gives only the classes,
     `role`, `aria-selected` and `active`, which the 20-line component sets.
     `native/stash.ts` now exposes `NavLink` (Bootstrap's `Nav.Link`), and
     `features/discover/nav.tsx` uses it instead of reading
     `libraries.Bootstrap.Nav` itself;
   - Stash's `.nav-tabs` sets `margin: auto` (it centers the row on detail
     pages), so `.sdr-dp-tabs { margin: 0 }` and
     `.sdr-dp-subtabs { margin: 0 0 14px }` keep the rows in reading order.

   Still open from this step: the tab labels carry their counts inline
   ("Scenes · 3"); native tabs put the count in a `Badge` (`Counter`), which
   needs four label keys without the number. And the tabs could drive
   `?view=`, retiring the one-second `syncViewFromLocation` poll.
2. **Buttons — done (2026-11-07).** Every `.sdr-dp-btn` is a native `btn`
   variant: primary for the leading action, `btn-outline-secondary` for the
   rest, `btn-success` / `btn-danger` for the import button's result faces and
   the armed ignore button, `btn-sm` where the row is compact. The base,
   gradient, tonal, heart, busy and pop rules are deleted.

   The ignore button came with it: it is a React component now
   (`views/perf-ignore.tsx`), using the scene modal's `btn-secondary` →
   `btn-danger` two-click pattern and `Icon`/`faBan`, so
   `src/ui/ban-button.ts`, `window.SDR.banButton` and the DOM factory are
   gone. The import label lost its leading heart — the icon already says it.
3. **State panels.** `.sdr-dp-state` becomes native `Spinner` + text; the
   error state uses a native button. The tab's empty result is the reference.
4. **Form controls.** Settings switches become `Form.Check type="switch"`,
   selects `Form.Select`; the ignored page size reuses the ported
   `PageSizeSelector`; search reuses `ClearableInput`.
5. **Page head — needs a decision.** Native list pages have a toolbar, not a
   title. Either keep the title as the page's identity (lower weight, refresh
   folded into a toolbar look) or replace the head with one toolbar row. The
   two change the information hierarchy differently, so decide with a
   screenshot before writing it.
6. **Bespoke rows and cards.** Keep the structure; align type, spacing and
   badges with native (`Badge`, native type scale).

   **Performer cards — done (2026-11-07).** The overview's actor/performer
   modules and the performers view use `native/PerformerCard` (Stash's
   `performer-card` grid card, portrait 2:3) instead of the old horizontal
   `sdr-dp-mini` row. The card carries three discover extras as optional
   props: a badge over the portrait, the sub line ("newest …", "with X",
   "N scenes") and a followed heart; the image falls back to the letter
   avatar. The grid track sizes the card (`grid-card` margin 0,
   `performer-card` width auto, image `min-width: 0`), 180px minimum on
   desktop and 150px at ≤720. The follow rows and ignored cards keep the old
   `.sdr-dp-mini-name` / `-sub` text classes for now.

   The card's badge ("#1", "Co-star", "N new") is plain text on the line
   under the name, merged with the sub line. Its designed form — a chip over
   the portrait was the first attempt — is deferred to a later design pass.
7. **Then the CSS split** (above): the custom rules will be much smaller.

### Risks

- **Theme.** The page no longer samples the theme at runtime. `--sdr-sx-*` is
  a static CSS block: text inherits the page colour, surfaces and borders are
  that colour at low alpha (`color-mix` with `currentColor`), and the accent is
  Stash's default primary. Colour is therefore correct for the default theme
  and follows anything that changes the page's text colour; a theme plugin that
  only swaps classes is not adapted to (accepted for now). Check dark and a
  light body, especially once the coloured tab icons and the button gradients
  are gone.
- **Behaviour lost in markup swaps.** The tab click, the scroll-to-top on a
  view switch and the badge data attributes are not visible in a screenshot.
  Pin each surface with a class assertion or an E2E step, and keep the suite
  green at every step.
- **Do not turn the hub into a list page** in the name of parity.

## Discover page — what remains

The page has been split: `src/discover/index.ts` is a typed entry point that
composes the shell, the data orchestrator and the views.
Every module under `src/discover/` is type-checked and linted by the same rules
as the rest of the repository, and all of the page's interface text is keyed
(`dp.shell.*`, `dp.sel.*`, `dp.ignored.*`, `dp.settings.*`).

Left:

- **React migration — done (2026-11-07).** `page.tsx` renders the whole page:
  header, tabs, the view from `VIEW_COMPONENTS`, and the performer modal
  through a portal. `pageState` is read through `useSyncExternalStore`;
  `notifyPage()` replaced `render()`. Every view is a component, the DOM
  renderer and its helpers (`el`, `stateBox`, `miniPerfCard`, `pagerBar`,
  `trimRows`, `render/react-roots.ts`) are gone, and the row trim is a layout
  effect (`ui/row-trim.ts`). What is left of the old shape: `pageState.refs`
  (the page root for the badge attributes, and the content width the prefetch
  estimate reads), which goes away with the CSS work. Every icon is now an
  `Icon` + `fa*` from `native/stash.ts`; the page draws no SVG of its own.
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

## Released-only toggle scope (parked 2026-11-08)

The performer/studio tab's toolbar has a "Released only" toggle. Today it is
one module-level flag in `sessionState`: it survives switching performers and
studios, resets on a page reload (nothing is persisted), and only affects the
injected tab — the Discover page has its own `includeUpcoming` setting
(v22) and the plugin's performer page always includes upcoming rows.

Open: what the intended scope is.

- persist it (localStorage, like the Discover page's `prefs`), so a reload
  keeps the choice; or
- reset it per entity in `loadMissingScenes`, so every performer starts with
  the default; or
- leave it session-global (current behaviour) and stop thinking about it.

Both changes are small; the decision is a product one.

## Rename the plugin to stashDiscoverLite

Decided 2026-11-08: the name is no longer right (the plugin is not a "ravend"
fork of anything the reader sees), and the subscription field already carries
the new name (`plugin.stashDiscoverLite.subscribed`), so the codebase would
otherwise run two names indefinitely.

The plugin ID comes from the manifest's file name, and it is structural
everywhere else: the plugin directory, the settings namespace, the route
(`/plugins/<id>`), the asset path, the localStorage prefix (`SDR:dp:`), the
event names (`sdr:*`), the `window.SDR` bridge, and the `sdr-` CSS class
prefix. Roughly 900 occurrences (137 `SDR`, 676 `sdr-` in the stylesheet, 94
`stashDiscover-ravend`) plus the repository name, the GitHub repo, the
`stash-plugin-repo` source entry and the E2E configuration.

Do it as one mechanical pass, not piecemeal: a half-renamed plugin (new ID,
old storage prefix) is worse than either name. The artifact tests already
guard the manifest, the bundles, the stylesheet and stray old prefixes, and
the test instance's database may be discarded, so the risk is in the sweep
being incomplete rather than in migration.

Open choices when it is done: the new prefix (`SDL:` / `sdl-` / `sdl:*`),
whether the repository is renamed with the ID, and whether the version resets
(currently 3.31.x) or continues.
