# Deferred work

Things left out on purpose, and what unblocks each one. Nothing here is a
promise; the order is the order they become cheap.

## CSS partials

Split `src/styles/index.css` (2,253 lines) into ownership partials, still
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
- **The rule blocks are interleaved.** The 256 `.sdr-dp-*` rules start at line
  409 (a modal helper) and run to the end of the file, mixed with tab and modal
  rules, so this is block-by-block moving, not range cuts.
- **Shared selectors.** `.sdr-card-grid` and its `.scene-card` descendants
  serve both the tab and the discover page (the page overrides through
  `.sdr-dp-page .sdr-card-grid`). Pick one home for the shared base rules.
- Keep `:root`/reset first, and keep each selector's base rules and its later
  `@media` overrides in the same partial and in the original order. The file
  has 15 media blocks, 5 keyframes, 6 `!important` and 2 `url()`.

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
   - Stash's `.nav-tabs` sets `margin: auto`; the page is a column flex
     container, so the page tabs take that default and centre themselves,
     while `.sdr-dp-subtabs { margin: 0 0 14px }` keeps the sub-tabs in their
     header row.

   Still open from this step: the page's tabs could drive `?view=`, retiring
   the one-second `syncViewFromLocation` poll (the injected tab and the
   performer page already put their counts in a `Badge`).
2. **Buttons — done (2026-11-07).** Every `.sdr-dp-btn` is a native `btn`
   variant: primary for the leading action, `btn-outline-secondary` for the
   rest, `btn-success` / `btn-danger` for the import button's result faces and
   the armed ignore button, `btn-sm` where the row is compact. The base,
   gradient, tonal, heart, busy and pop rules are deleted.

   The two-click armed button survives in the scene modal (`btn-secondary` →
   `btn-danger` with `Icon`/`faBan`); the per-performer ignore button that
   lived in the old panel went with v20, which has no per-performer ignore
   (backlog #10 is where an entity-level mark would return).
3. **State panels — done (2026-11-09).** The loading panel is Stash's
   `LoadingIndicator` (`native/LoadingIndicator.tsx`), the error panel is the
   native danger `Alert` with a `btn-secondary` retry; `.sdr-dp-state` stays
   only as the wrapper the E2E suite hooks onto.
4. **Form controls — done (2026-11-09).** Settings switches are the native
   `Form.Check type="switch"`, selects are `Form.Control as="select"`, page
   size reuses the ported `PageSizeSelector`, search reuses `ClearableInput`,
   and the tab's toolbar is the same control set.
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
   desktop and 150px at ≤720. The old `.sdr-dp-mini-name` / `-sub` classes and
   the rest of the unrendered `.sdr-dp-ig*` / `pf*` / `fgrp*` styles were
   removed on 2026-11-09 (a dead-rule sweep of the stylesheet).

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

The page has been split and is fully React: `src/features/discover/index.ts` composes the
shell, `page.tsx` renders the header, tabs and views, and all of the page's
interface text is keyed. Two things are still open:

- **Bundles merged (done 2026-11-09).** The Discover page was a second,
  lazily-injected script behind `window.SDR` — 24 keys, three separately
  declared bridge interfaces, a readiness handshake and a route shell that had
  to handle loading/failed/disabled. Two bundles also meant the shared modules
  (19 `lib/`, 19 `ui/`, 13 `native/`) shipped twice. Merging removed about
  300 lines of plumbing and the whole class of silent no-op bridge bugs (one
  was found and deleted before the merge: `discover/prefs.ts` wrote through a
  key nothing ever set). Cost: the main bundle grew from 339 KB to 450 KB raw
  (uncompressed), so every Stash page parses the page code; measured
  alternatives and the decision are in the commit for 3.31.390.
  `window.SDR` and `discover/bridge.ts` no longer exist; the one marker left
  for the smoke test is `<html data-sdr-version>`.
- **Catalog or cache** for the box data. The page reads the server catalog;
  what it cannot get from there (trending performers, co-star derivations) is
  still the page's own work. Keep the split as it is unless a view needs a
  field the catalog does not store.


## Entity pages: repainting without blanking the page (2026-11-10, half done)

The performer, studio and tag pages paint only when three things are there:
the group's performer record, the source (`state.d.latest`, which carries it)
and the entity. Any action that clears either one turns the whole panel into
a loading box for a round trip.

Done: **page-layer filters** (the released switch, the tri-state scene
filter) no longer clear the datasets on an entity view. The works reader
keys on the filter itself, and the only dataset the page wants (`latest`, for
the subscription cutoff and a deep link's group) does not depend on it — so
the header, the toolbar and the address stay while just the list reloads.
See `reloadViewDataForFilter` in `discover/page.tsx`.

Open:

- **Switching the source** pushes the other source's box id, the router
  effect nulls `perfGroup` (the old id belongs to the source left behind), and
  the page blanks until the deep-link resolution rebuilds the group. The same
  performer on two sources has the same name, portrait and local record, so
  the old group can be carried over with only the id swapped
  (`{...group, performer: {...group.performer, stashId: id}}`) and the profile
  effect left to refetch that source's fields. Needs a decision on
  `detailLoading`: keep the old fields painted, or show the header spinner.
- **Switching the entity tab** (`recent` / `scenes`) runs
  `dropPageFilters()`, which still clears the datasets — the same blanking.
  Fixing it means `dropPageFilters` stops reloading and `switchView` asks for
  the new view's data explicitly (its current `!dropped` shortcut assumes the
  drop already reloaded).

## Discover page chrome (parked 2026-11-07)

The page is header, tabs and content. The filter row that used to sit under the
header is gone; its controls now live where they belong — the lists carry the
toolbar (`FilteredToolbar`), and the source is chosen in the settings view.
`dpPrefs().sort` and `.csize` are still read for the page-level defaults, and
`.perPage` for the list size.

The one thing lost with the row is the page's multi-select bar (exit / count /
select-all / follow / ignore), removed with `selection.ts`, its test, the
`dp.sel.*` keys and the checkbox styles. The last commit that still carries it
is `959c2e4`. Rebuilding it means restoring it from there, or writing it again
against the tab's native controls — with a home for the bar (a compact header
group or a floating bar) and the E2E spec that walked the seam.

## State: zustand or a plain module (decision, 2026-11-07)

The reactive UI state is on zustand — one `create()` per store, actions on the
store, `getState()` outside React, selectors inside: the carousel, the tab
view, the modal's search slice, the selection set and the modal details.

Three kinds of state deliberately stay plain modules, and the difference is what
their subscribers are, not a matter of taste:

- **server-backed records** (`stores/decisions.ts`): a copy of the server's
  ignored/wanted rows, read synchronously by the tab and the cards (`kindOf`,
  `isIgnored`). Nothing subscribes — the ignore flow announces through the
  `sdr:ignore-changed` event; the store's own listener set went with the unused
  exports in 3.31.394.
- **local records** (`stores/image-fail.ts`): a failed-cover negative cache with
  a TTL, cleared by the settings refresh.
- **session facts** (`features/tab/state/session.ts`): read synchronously on
  the request path, rendered by nobody.

The Discover page's `pageState` (`features/discover/state.ts`) is a plain external store
with `usePageVersion` for the same reason, not zustand.

A store would add a wrapper around `getState()` with no selector to serve, and
migrating the decision copy in particular risks the sync contract. If a
component ever needs to re-render on one of these (for example an "ignored"
count in the UI chrome), wrap that one piece in a store then — the event and the
module stay the source of truth.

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

Sync runs as a Stash task (the daemon keeps it warm) and the settings page
shows the worker and the last pass. What is still missing is the history: each
run's pages, rows and failures only go to stderr, so a sync that did nothing
looks the same as one that did not run.

**Partly covered (2026-11-09):** the request log (`box_requests`, v26) now
records every source attempt with its operation, page size, entity count and
timing, and the settings page draws it under the sync panel. What it still
cannot say is which *sync pass* a request belonged to — the next step is a
pass id on the row (or a small `sync_runs` table) and a per-pass summary.

**Panel done (2026-11-10):** the request statistics card has the 24h/7d toggle
(both windows in one `stats.box` answer), hourly/daily bars, and a collapsible
detail section with per-source / per-operation / per-caller tables; the
operation and caller labels are translated, with the raw GraphQL operation or
plugin op in each label's tooltip.

Shape when it is picked up: sync events through a small `src/lib/log.ts`
wrapper (not written yet), an event store on the server, and a short log panel
in the settings page next to the worker status.

## Filter sidebar

The filter sidebar was never ported — it needs a `ListFilterModel` equivalent —
and is the last native-parity item tracked in `doc/ui-parity.md`.

## Entity streams: how a tab stays whole (2026-11-10, built)

A performer's tab reads one stream (`entity:<kind>:<box id>`) and shows what
the catalog holds for that entity. The rule the reader feels is "the list
keeps what the box has", and four mechanisms now hold it — each one was
added because the others alone left a hole:

- **A refresh reads down to the overlap.** On the 12-hour clock, page one is
  re-read and the walk continues until a page holds a row the store already
  had. A burst bigger than a page (150 new, page two holding 50 of them) is
  therefore whole; without it the store kept page one and skipped the 50,
  and no later read asked for page two (`stored >= need`).
- **"Complete" is `rows >= total`.** Rows are the entity's stored rows with
  no filter, comparable with the source's own count. The page-based test
  stays inside the walk, where "we read every page" is what it means; a page
  count says nothing about coverage once new releases push the old pages
  down.
- **Scan walks from the head.** The old resume (`pages + 1`) stepped over
  anything the source dated back into the middle of the list — a 2019 scene
  entered today. The button is now only offered while `rows < total`, so it
  reads as a repair rather than a first-time action, and it confirms the head
  as it goes.
- **The pager's reach is a lower bound**: `max(source − owned, matching
  rows)`. A cached source count can lag behind rows Sync has just stored, and
  the last page was cut off until the count caught up.

The tab also confirms its head on **every activation** — one stream read,
touching the source only when the clock has run out — because a tab opened
once in a session would otherwise never notice a release (local mode reads
nothing at all).

Known limits, both accepted:

- a scene added *and* one delisted in the same window keeps `rows == total`
  and goes unseen; finding it means listing the source's whole id set;
- `total` is as fresh as the last head confirmation, so the index can read
  slightly low for up to twelve hours (`max` keeps the pager honest in the
  meantime).

## Explaining freshness to readers (to write)

Everything above is invisible until someone asks why a list stops, why a
number shrinks after a while, or why a new release is already there. Worth a
short page (README section, or a help block on the settings view) that says,
in the reader's terms:

- what the 12-hour number is ("the head of this list was last checked with
  the source at …"), and that it is *not* the background sync's clock;
- what the two numbers mean: the rows this list can show from the store (the
  toolbar's fetched-rows count), and the reach (`1-40 of 2,000` — the list's ceiling,
  not its size);
- why a list sometimes stops early (only what has been fetched is local) and
  what the scan button does when it appears (a full walk — the only thing
  that finds a backdated addition);
- where new releases come from: the head refresh, or `Sync` when the entity
  is subscribed.

Decide the surface first — the README is read once, a settings note is read
by whoever wonders, and the byline has room for a tooltip but not a
paragraph.

## Native tooltips for the chrome (2026-11-10, not started)

The plugin's own controls mostly use Stash's `OverlayTrigger` + `Tooltip`
already (eight files: `released-picker`, `scene-state-picker`,
`state-filter-button`, `filtered-toolbar`, `SortBySelect`, `request-stats`,
`CountryFlag`, `PopoverCountButton`), while other controls fall back to the
browser's `title` attribute. Side by side in one toolbar, the two read as
different products: the browser's waits a second, is unstyled, and cannot be
placed.

The repository holds **67 `title=` attributes in 31 files**, in three groups:

| | | |
|---|---|---|
| **Component props** (~12) | `overview.tsx`'s `<Section title=…>`, the tab panels' `title={tabTitle(…)}`, `tab-pane`'s `<SourceNotice title=…>` | not tooltips at all; nothing to change |
| **Content hints** (~10) | `scene-card`'s tags and performers, `search-panel`'s `<td title>`, `stat-tile`'s SVG `<rect title>` | per-row per-card; leave them |
| **Control hints** (~15) | the dialog's prev/next arrows, the selection bar, the search panel's advanced/open buttons, the connection badge, the source picker, the cache-trim button, the toolbar's disabled search box | the ones worth converting |

Plus **23 in `src/native/`**, which are copies of Stash's own components
(header carries the revision and licence) — Stash uses `title` there itself,
so converting them means diverging from the copy.

Why not convert everything:

- **Per-card overlays.** A 40-card grid with two hints per card is ~120
  `OverlayTrigger` instances; Stash's own cards keep `title` for that reason.
- **Touch.** A hover tooltip never appears on a phone, while `title` at least
  shows on a long press. Anything whose only statement is the hint has to gain
  a visible label or an `aria-label` first.
- **Screen readers.** A Bootstrap tooltip is not announced; an icon-only
  button still needs its `aria-label` (most already have one).
- **Tests.** Ten assertions read `getAttribute("title")` today
  (`jackett-status`, `qb-status`, `modal-details`, `source-order-list`,
  `tab-render`, `native-performer-page`, …) and move to the tooltip's text.

Shape: one helper, `src/ui/tip.tsx` —

```tsx
<Tip text={t("tab.select.exit")}><Button … /></Tip>
```

— wrapping `OverlayTrigger` + `Tooltip` with a generated `id`,
`trigger={["hover", "focus"]}` and an optional `placement`. Two rules the
helper must carry, both learned from `native/stash.ts`:

- `OverlayTrigger` renders **null** when `PluginApi.libraries.Bootstrap` is
  absent (so do the `libraries()`-backed shims), which would take the child
  with it — in jsdom and on a host without the namespace the helper must
  render its children directly, and keep `title` as the fallback.
- A disabled `<input>`/`<select>` does not fire hover events; those sites need
  a wrapper element (the toolbar's locked search box and sort select, two of
  the ~15).

Open when it is picked up: the exact scope (the ~15 control hints is the
recommendation; the cards and tables stay), and whether the two
"reason" hints that carry information found nowhere else — the cache-trim
button and the connection badge — keep `title` for touch.

## Studio images and library state

**Done (2026-11-09)**, with two deliberately different surfaces:

- **Scene card's studio line** (`StudioOverlay`): the studio's logo when the
  source has one, else the name, linking to the studio on its source — no
  local/source resolution and no cloud marker here.
- **Scene modal's studio card**: resolves the box studio against the library
  (`data/studio-links.ts`); a linked studio opens its local page under the
  local name with no marker, a source-only one keeps the box name, opens the
  box studio page and carries the cloud before the name.

## Image cache throughput

**Observable now (2026-11-09):** the settings page's image-cache card
(`stats.images`) shows the files and bytes against the budget, what arrived and
what was served in the last 24 hours, the failure count and the missing
backlog — the numbers the bullets below were measured with.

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
- the frontend sweep is gone (2026-11-09). `cacheMissingImages` outlived the
  console entry point it was written for — `SDR.cacheImages()` went with
  `window.SDR` — and had no caller but its unit test, so it was deleted rather
  than left to advertise a call that no longer exists. The backend's
  `missing: true` mode is untouched: a future settings button can loop it
  through `runPluginOperation` (20 images per call, with `remaining` in the
  answer) and would inherit the same bandwidth cost, so it should say so.

**Site icons (2026-11-10):** a scene's detail load now queues its
`urls[].icon` with the other prefetches, and the downloader accepts
`image/x-icon` / `image/svg+xml` (some boxes serve favicons). The list
projections still carry no icon URLs, so an icon is cached when its scene is
opened, not when a list renders — the list-time batch in the first bullet is
still open.

## Image cache: a per-image cap, and failures that say why (2026-11-11)

`IMAGE_MAX_BYTES` is a hard-coded 4 MiB (`backend/services/images.py`): an
image over it is dropped, the card falls back to the default image, and the
ledger records only `status='error'` — the reason is not stored, so the
failure count cannot say whether the cap, a timeout, an unsupported type or a
404 caused it. Nothing today can answer "how many covers does 4 MiB cost us",
which is what should decide the number.

Order that makes the setting worth having:

1. **Store the failure reason** (a column, or a finer status) and group the
   image cache card's failures by it: too large / timed out / unsupported
   type / not found. This is evidence, not a knob.
2. **Then add `imageMaxMb`**, beside the budget in the image cache card,
   clamped 1–32 like `imageCacheMb` is clamped at 16, four locales, and passed
   with the prefetch payload the way `cache_mb` is. The whole-library budget
   remains the real dial; the per-image cap exists for pathological files and
   for readers whose sources serve large originals.
3. **Stream the download to a temp file** (`copyfileobj` with a byte counter)
   instead of `read(cap + 1)` into memory before raising the cap: today eight
   workers × cap is the memory ceiling, so a bigger cap is a bigger burst on
   the NAS.
4. A cap change only affects *new* fetches: files already cached above the new
   cap stay until evicted, and URLs that failed on size wait out the error TTL
   (an hour) before being retried. Say both in the setting's hint.

Whether step 1 alone is enough — raise the constant to 8–12 MiB and skip the
setting — depends on what it counts. The budget-staleness bug this section sat
next to was fixed 2026-11-11 (`src/lib/image-cache.ts` no longer keeps its own
copy of `imageCacheMb`).

## Cold start / imports

Every plugin call is a fresh Python process, so the import graph is paid on
every operation. `import backend.main` measures ~110 ms on the development
machine, which is about what a small op costs end to end — the work is
negligible, the imports are not.

Rough breakdown: urllib/http.client 23 ms, xml.etree.ElementTree 23 ms,
concurrent.futures 13 ms, traceback 18 ms; the rest is json, sqlite3 and the
package itself.

- resolve `MODES` in `backend/main.py` and the `OPS` registry in
  `backend/ops/store.py` lazily by module path, so a table read does not import
  ElementTree, the image downloader or the task module;
- import `traceback` in the exception branch only.

Expected: the network-free ops (`load`, `catalog.scenes`, `catalog.stream`)
drop from ~110 ms of imports to ~20 ms. `search` and `push` are unchanged —
they need urllib and XML anyway. Tests import the modules they patch, so
nothing there changes; the store contract replay covers the behaviour.

## Server maintenance

Small housekeeping that is currently nobody's job:

- run `PRAGMA optimize` after the ops that write many rows (catalog upsert,
  a sync pass), and check `ANALYZE` once the catalog is large;
- `debug.reset` deletes rows but leaves the file at its high-water mark;
  `VACUUM` after a reset would return the space;
- nothing explicitly checkpoints the WAL; the last connection to close does it.

## Released-only toggle scope — done (2026-11-09)

The toggle has three layers now, highest first:

- **page** — the address's `upcoming` parameter (`?upcoming=1` means include
  unreleased). Written by the toolbar's square calendar button in every list
  that shows it (the Discover views and the injected tab), reproduced by a
  reload, a link or the back button, and forgotten with the page. Nothing is
  saved. On the injected tab the parameter survives Stash's redirect to the
  native tab path by riding in the captured deep-link intent.
- **session** — `sessionStorage["SDR:releasedPick"]`, written by the square
  button in the Discover page head. Holds for this browser tab only, and is
  dropped as soon as it agrees with the default (so a later change to the
  default carries it along).
- **default** — the `includeUpcoming` plugin setting, still the settings row's
  switch.

The resolution (`src/config/released-preference.ts`) is what the datasets read
(`resolveBase`) and what the four Discover views display, so the button state
and the rows always come from the same answer. The toolbar no longer writes
the setting: its old behaviour (persisting every toggle) was the reason the
toggle looked scoped differently on every surface.

## Rename the plugin to stashDiscoverLite

Decided 2026-11-08: the name is no longer right (the plugin is not a "ravend"
fork of anything the reader sees), and the subscription field already carries
the new name (`plugin.stashDiscoverLite.subscribed`), so the codebase would
otherwise run two names indefinitely.

The plugin ID comes from the manifest's file name, and it is structural
everywhere else: the plugin directory, the settings namespace, the route
(`/plugins/<id>`), the asset path, the localStorage prefix (`SDR:dp:`), the
event names (`sdr:*`), the `<html data-sdr-version>` marker the smoke test reads
(the `window.SDR` bridge is gone since 3.31.390), and the `sdr-` CSS class
prefix. About 900 occurrences today (31 `SDR` in `src/`, 777 `sdr-` in the
stylesheet, 128 `stashDiscover-ravend` in 107 files) plus the repository
name, the GitHub repo, the `stash-plugin-repo` source entry and the E2E
configuration. The bridge's removal made the sweep simpler — it is all string
prefixes now — but barely shorter: the stylesheet grew as the bridge went.

Do it as one mechanical pass, not piecemeal: a half-renamed plugin (new ID,
old storage prefix) is worse than either name. The artifact tests already
guard the manifest, the bundles, the stylesheet and stray old prefixes, and
the test instance's database may be discarded, so the risk is in the sweep
being incomplete rather than in migration.

Open choices when it is done: the new prefix (`SDL:` / `sdl-` / `sdl:*`),
whether the repository is renamed with the ID, and whether the version resets
(currently 3.31.x) or continues.

## Discover backlog (2026-11-09)

Product wishes recorded after the tag-subscription work. Nothing here is
scheduled; the notes say what the current code already gives us and where the
seam is. Decisions recorded on 2026-11-09: #10 means **global hiding**; #5 and
#14 are deferred (the ordered multi-select should look at how mangaTools does
it; the extra sorts/filters need a concrete field list first).

### Integrations

1. **Jackett as a qBittorrent prerequisite — dropped (2026-11-10).** The
   downloader has exactly one consumer: the push button on a Jackett search
   result. With Jackett off there are no results, so no push button; a
   downloader switch left on is simply unused. Forcing it off (and disabled)
   would add a state machine to a dead end, and a backend `push_download`
   guard protects a path no UI reaches.

2. **The Jackett connection test runs by itself — done (2026-11-10).** The
   switch row draws a badge before the switch: "checking", then usable or not.
   Only two states — a missing URL or key, a rejected key (401/403) and an
   unreachable host all read as the same failure, with the backend's sentence
   in the badge's tooltip. Nothing is drawn while the integration is off.

   A 200 is not success by itself: Torznab answers errors with a 200 and an
   `<error>` document (Jackett does for a bad API key), and a wrong host or
   port can answer with something that is not Torznab at all (an HTML page, a
   proxy login). The body names the failure: `jackett.errorResponse` for
   Jackett's own error, `jackett.notTorznab` for everything else that is not
   a caps document.

   The check is a dedicated `test_jackett` op (one `t=caps` request, 8 s
   timeout, values from the payload or the saved settings; never the downloader
   or stash-box). Address completion follows Jackett's README: the endpoint
   carries a trailing `/api` (`/api/v2.0/indexers/all/results/torznab/api`),
   both of the documented shapes are accepted, and a pasted full URL with a
   query is left alone. The row triggers it on mount (switch on with values), after
   the URL/key fields save, and when the switch turns on; 800 ms debounce, a
   60 s cache keyed by the values, one request in flight, latest answer wins.
   The manual Test section is gone (2026-11-10): both integrations check
   themselves beside their switches, and the real proof is a search or a push.
   The automatic requests appear in the request log under `test_jackett` /
   `test_qbittorrent`.

3. **The same for qBittorrent — done (2026-11-10), account/password only.**
   The downloader row got the shared connection badge
   (`connection-status`, `qb-status`): one login plus the version read,
   debounced and cached exactly like Jackett's. Both login answers the WebUI
   API documents are accepted (200 "Ok." up to 5.2, 204 on 5.3+), and the
   session cookie is the one the push path already reads (`SID`, then
   `QBT_SID_<port>`). The API-key scheme (5.2+) is deliberately not offered:
   account/password covers every version the docs list, and a second auth
   path would double the states the row can be in.

21. **The scene modal draws "Search Resources" only when Jackett is on — done
    (2026-11-10).** `lib/integrations.ts` holds the one answer both surfaces
    use (`integrationsOf`: the `jackettEnabled` flag, falling back to URL and
    key both present), and `features/modal/ui/actions.tsx` reads it through
    `usePluginSettings`, so a settings write re-renders the row. The button is
    hidden, not disabled. It also hides after a search fails with a Jackett
    error code (`jackett.*`, read with the new `pluginErrorCode`): the failure
    is toasted, and `search-state.jackettDown` keeps the button off until a
    search answers or the integration is switched on again.

    Search failures no longer draw a row in the dialog at all: `search.failed`,
    `search.noQuery` and `search.pushFailed` are toasts now (the `.sdr-search-error`
    block is gone). The notice strip that remains belongs to the modal actions
    (ignore/want failures).

### Data sources

4. **A source switch on the entity tab — done (2026-11-10).** When the
   entity is linked to more than one enabled source, the tab's toolbar names
   the current source and switches to another. The choice has the same three
   layers as the released filter: the address's `endpoint` parameter, then this
   browser tab's source pick, then the settings' first enabled one; a switch
   names the source in the address and re-reads the same entity there (counts,
   `stream_state` and the Scan scope are per source, nothing new is stored).

5. **The settings' source is an ordered list — done (2026-11-09).** The
   single `preferredBox` select became a list of Stash's configured boxes with
   a native switch per row and SortableJS on the grip (desktop drag and the
   touch fallback in one implementation); the value is JSON under `sources`,
   and a v20 `preferredBox` migrates to the front of it on read. The Discover
   page and the performer tab both take the first enabled entry. SortableJS
   adds about 128 KB to the unminified bundle — the minify decision is due.
   The page-level switcher is done (2026-11-10): the Discover performer,
   studio and tag pages show one when the entity has links on more than one
   enabled source; picking one opens the same entity under the id that source
   knows, with `?endpoint=` naming the source (the page layer).

6. **Studio and tag detail pages in the Discover page.** The studio page is
   done (2026-11-09): `/studio/<box id>[/recent|/scenes]?endpoint=` renders
   Stash's studio header (logo, name, aliases, details, urls, parent, tags,
   stash ids) over the same recent/scenes tabs the performer page uses. The
   profile is the local record when the studio is linked, otherwise the
   source's answer (`box.studio`, cached in `box_studios.profile_json`, schema
   v24). The card's studio line and the scene modal's studio card open it.
   The **tag page** is done the same way (2026-11-09): `/tag/<box id>[/recent|
   /scenes]?endpoint=` with Stash's tag header (description, aliases, parents,
   sub-tags and stash ids for a local tag; description and aliases for a source
   one), the profile cached in the new `box_tags` table (schema v25). A tag's
   "works" means every scene carrying the tag; the scene modal's tag chips and
   the card popovers open it.

### Scene modal

7. **Remove the `box-shadow` on the performer cards inside the scene modal —
   done (2026-11-09).** The ring came from Stash's own `.card` rule; the modal's
   performer row clears it (`.sdr-performer-row .sdr-performer-tile
   .performer-card { box-shadow: none }`).

8. **A "wanted" button in the scene modal — done (2026-11-10).** The
   action row gained a star toggle beside Ignore
   (`features/modal/ui/actions.tsx`), wired through
   `toggleWantScene` (`features/tab/actions.ts`): it reads the kind from the
   decisions store, writes `wanted` or clears it, and the store's own write
   replaces the other kind, so wanted and ignored stay exclusive. The button's
   start state comes from the modal controller (`wanted()`), which knows the
   item the row acts on.

13. **Show the studio as a card in the scene modal — done (2026-11-09).** The
    box scene query now selects `studio { id name images { url } }`, the catalog
    stores the logo in `box_studios.image` (kept when a later upsert carries
    none) and the scene read joins it back — no schema change, the column
    existed. The modal renders `native/StudioCard` (GridCard shell: 13rem wide,
    150px native header, name under the logo) to the left of the performer
    cards, drawn bare like the tiles beside it (no panel, radius or shadow) with
    no side padding on its section. A studio without a logo shows the native
    video glyph; clicking opens the local studio page when the box studio is
    linked, otherwise the studio on its source (see "Studio images and library
    state"). The old "studio" metadata line is gone.

28. **Subscribe/ignore on the dialog's own entities.** (Requested 2026-11-11.)
    The scene dialog lists its performers (`ui/performer-tag-row`), its tags
    (`TagChip` in `features/modal/ui/details.tsx`) and its studio
    (`native/StudioCard`); each shows a small cloud at the name when the entity
    is not in the library. That slot should also carry the entity's state —
    subscribe and ignore, the same pair the entity pages draw.

    The constraint that shapes it: the state is a custom field on the **local**
    record, so a source-only entity has nowhere to write. Two cases, and the
    dialog must not pretend they are one:

    - **In the library** (no cloud today): draw the state control in the
      cloud's place — the RSS / struck-eye glyphs the cards use, wired through
      `setEntityState`/`useEntityState` so every surface agrees; the name
      still opens the entity's page. One row per performer and tag means one
      shared read of `knownEntityStates`, not a hook per row.
    - **Source only** (the cloud): either the slot offers the import action
      (item 25's "import and ignore" shape — create the local record, then
      write the state), or it keeps the cloud and the controls live on the
      entity page after import. Decide before building; the first is a longer
      reach but is what the request implies.

    Open when building it: two buttons or one toggling control (both grey when
    the state is empty, as the entity pages draw them); whether an ignore needs
    its confirm; whether the scene card's performer popover — the same
    `PerformerTagRow` on a hover surface — gets the controls too (clicks there
    fight navigation, so probably not); and whether the studio card's logo
    overlay or the name row is the host. The dialog's footer already carries
    the scene's own want/ignore; this item is about the entities *on* the
    scene, so the two must not read as the same action.

32. **The dialog keeps a scene the normal view no longer shows.** (Reported
    2026-11-11.) With the normal scene filter, marking the open scene wanted
    or ignored leaves the dialog on it; stepping to the previous scene lands on
    that same marked film, which the list behind has already dropped. The
    dialog's navigation is a snapshot taken at open (`collectNav` reads the
    sibling cards), and a decision does not rebuild it — the list behind only
    applies the change when the dialog closes (`actions.closed()`).

    Expected: the marked scene is out of the dialog's navigation as soon as it
    is out of the view. Options: rebuild the snapshot from the remaining cards
    after a decision (the card leaves the grid on close, so it means a second
    read of the DOM or a filtered snapshot), or filter the snapshot by the
    decisions store when stepping (`kindOf`). Both the "previous" and "next"
    edges have the same hole, including the page-edge turn: a blank target
    must not be opened. Pin it with a test: normal view, mark wanted, step
    back, expect the neighbour — not the marked scene.

### Lists

29. **A list that holds one row but promises hundreds, then pages empty.**
    (Reported 2026-11-11, the injected Discover tab.) A view drew one card
    while its index read something like `1-1 of 8xx`, and every page past the
    first came back empty. The reporter believes it happens on the first visit,
    before the twelve-hour head read has run: the tab then has a page of rows,
    while its reach comes from the source's count.

    **Defensive fixes (2026-11-11).** Both are in the injected tab, where the
    reach `total - owned` and the pager's pages are decided; the Discover
    page's own lists already had the ceiling rule.

    - A failed owned count (`countOwnedOnSource`) used to fall back to `0`,
      which reads as "the library owns nothing" and turns a one-row list into
      `1 of 800`. The count's failure now leaves `tabOwnedKnown` false, and
      `missingTotal` falls back to the rows the read answered (`filteredCount`).
    - A page read past page 1 that comes back empty now records its offset in
      `tabCeiling` and goes back to the page that had rows, and
      `missingTotal` caps the reach there — the Discover page's `ceilings`,
      same rule. Before this, an empty read painted an empty page and the
      pager kept offering the rest.

    The exact trigger is still unconfirmed (the reporter could not reproduce
    it on demand). If it recurs, capture: the entity page and tab, the index
    text, the toolbar's fetched-rows note, and the `catalog.stream` answer for
    that window (`count`, `stored`, `total`, `complete`, `pages`, `rows`,
    `refreshed`) — with `tabOwned`/`tabOwnedKnown` from the controller.

31. **A view of every film, with sorts — "by marked time" first.** (Requested
    2026-11-11.) A Discover view that lists the whole catalog (not a source
    window, not a subscription feed), with a sort control. The requested sorts
    are "by marked time" — when the reader marked a scene wanted or ignored
    (`decisions.created_at`) — then others, to be discussed.

    Open before building: what "all films" means (every catalog row, the
    stored source lists, or the missing-only set every current view uses); the
    paging model (per-window reads like `newest`/`trend` need the server to
    know the sort, and the trend read's positional table is the precedent);
    whether "marked time" is the decision's `created_at`, the row's own
    `fetched_at`, or both as separate sorts; and how rows marked neither sort
    (last? filtered by the tri-state scene filter like every other list?).
    The decisions table already stores `created_at` per `(kind, key)`, so the
    join exists — the work is the sort in `catalog.stream` and the toolbar.

9. **Toolbar filter for normal / wanted / ignored — done (2026-11-10).** One
   icon button that cycles normal → wanted → ignored (`ui/state-filter-button`,
   `config/scene-state`): `faEye` secondary, `faStar` primary, `faEyeSlash`
   warning, with the state as its tooltip and accessible name. It sits beside
   the released toggle in the entity tab and on every Discover list toolbar.
   The value is a page layer only — `state=wanted|ignored` in the address,
   absent for normal — so a reload reproduces the list and leaving the page
   forgets it.

   `normal` excludes wanted (`exclude_wanted`, new on `catalog.scenes` and in
   the stream read's filter pass) and ignored (the read's default); `wanted`
   and `ignored` use `only_wanted` / `only_ignored` (the latter now also
   carried by `catalog.stream`). The ranking read honours the same filter
   (`trend.page(decision=…)`), before LIMIT, so its order is unchanged. The
   tab's old "temporarily show ignored" toggle is gone: the strip now only
   counts the hidden rows, and the button is the way to see them.

   **Three layers since 2026-11-10**, the same shape as the released filter:
   the toolbar button is the page layer (the address's `state` parameter, with
   an explicit `normal` written out so it differs from "follow the lower
   layers"); the Discover page head's eye/star/eye-slash button is the session
   pick (`SDR:scenePick`, dropped when it agrees with the default); the
   settings' scene-filter row cycles the default (`sceneState`). Resolution is
   `effectiveSceneState` — page, then session, then default — and every read
   (datasets, the tab, the entity panels) resolves it once and passes the
   effective value on.

11. **Paging on Newest and Trending — done (2026-11-10).** (Request of the
    same day.) The two views read one window at a time instead of asking for
    30 rows and paging locally.

    The read: `page-data.loadDataset` builds the window from `pageSize()`
    (the toolbar's page size, clamped to the server's 500-row cap) and
    `pageState.page` — `offset = (page − 1) × limit` — and passes it to
    `getLatestData` / `getTrendingData`, which hand it to `catalog.stream`.
    The server already knew how to answer: `backend/ops/streams.py` takes
    `offset` + `limit`, stores the source pages the slice needs
    (`need = ceil((offset + limit) / 100)`), and returns `count`, `total`,
    `stored` and `complete`. `getStreamData` now keeps those four on the
    result instead of dropping them.

    The list: `DrillView` draws the read's rows as they are (no second slice),
    dims the grid while the next window lands (`state.loading[key]` → 
    `.sdr-dp-pagebusy`), and takes the pager's extent from
    `streamRowCount(result, stream, perPage)`:
    - Newest counts the matching rows the store holds (`count` — missing-only
      and released-only are applied in the catalog read); Trending answers
      from the stored ranking, so it counts `min(stored, total)`.
    - A read fills exactly its window, so those numbers would leave the pager
      on the page it just drew; one more page is offered while `complete` is
      false and the store is under `STREAM_MAX_STORED` (20 × 100 = 2000 rows,
      the backend's `MAX_PAGES`). The next turn is what finds out whether it
      holds anything.
    - `complete` on a short source keeps it to one page.

    A page turn, a page-size change and a search all re-read the window
    (`loadDataset(key, true)`, the last read wins); the scene dialog's page
    edge awaits the same read before it looks for the first card. The source
    switch, the released toggle and a view switch reset the page to 1. The
    page itself is named in the address (`?p=3`, the parameter the injected
    tab already reads), written with `replaceState` because the view is the
    step worth a history entry and the page is its state.

    The offered page can come back empty (the store's filtered rows may end
    exactly on a page boundary). Two rules keep that from turning into a dead
    end:
    - an empty window past page 1 falls back to the page that had rows, and
      the offset it came back empty at is remembered in
      `pageState.ceilings[key]`, which caps the pager until the dataset is
      reloaded (a refresh, a source switch, a filter change);
    - a **trend** refresh (the 12h TTL) clears the ranking and rewrites page
      1, so the store now holds one page. `ensure()` used to keep the old page
      count there, which made `stored` promise 2000 rows while the ranking had
      100 — the pager offered pages that could only be empty, and `ensure`
      never refilled them (`stored >= need`). It now writes the page count the
      refresh actually left behind.

    Still bounded, not buggy: `MAX_PAGES` (raise it, or let an offset past
    `stored` fetch more), and the source's own `TRENDING`/`DATE` sort depth —
    some boxes stop paging a sort at N rows, which is worth checking against
    the live source before promising a bottomless list. The rows are not
    accumulated client-side: each page is read on demand, so going back and
    forth re-reads the store (a DB read, not a source read) and there is
    nothing to dedupe.

12. The co-star row shows 12 and stops; make it expandable, draw it as icons,
    and say who the co-stars are and how many shared scenes each has (the
    pipeline already carries `coWith` and the per-co-star scene count).

20. **Bring back the list (table) display mode.** The upstream fork had a
    grid/list toggle; the list mode was dropped when the views were rebuilt.
    The pre-rewrite table renderer (`scene-table`) survives in git history —
    `git log -- legacy/` finds the commit, `git show <commit>:legacy/discover.js`
    reads it — and the copied `native/ListViewOptions.tsx` was deleted in
    3.31.393 (it had no callers), so the toggle component has to be written or
    recovered from the commit before it. Missing: the table component itself
    (columns for code, title, date, studio, performers, duration, actions), the
    Discover views rendering it instead of the grid, and the preference
    (`displayMode`, the old key was `sdrDisplayMode`) with its default. Decide
    which surfaces get the toggle (the Discover lists, the performer page, the
    tab) before building it; sorting/columns can grow from #14.

14. More sort and filter options for the lists (the fields are already on the
    rows; this is the toolbar and the read payload). Deferred: needs a concrete
    field list before it can be sized.

22. **The injected tab's toolbar should spend the load in the "not fully
    scanned" state.** (2026-11-10 request.) While the tab is reading — the
    first read, a page read, or the whole-list read behind a stream that has
    just turned `complete` — the toolbar should look and behave like the
    catalogue-not-stored case: the controls that depend on a complete list are
    disabled, and they enable once the rows are actually local. Today the
    toolbar's only input is `filterable`, published as `_state.tabComplete`
    (`features/tab/ui/render.ts`), so the loading facts never reach it.
    `TabToolbar` (`features/tab/ui/toolbar.tsx`) turns `!filterable` into
    `locked`, which disables the search input and the sort select and reveals
    the Scan button. Two gaps to check against the ask:
    - `applyPage` sets `tabComplete` from the server's `complete` *before*
      `loadTabAll` fetches the full list (`features/tab/data/sources.ts`), so
      the toolbar unlocks while `cachedMissing` still holds one page — exactly
      the loading window being described. `loadTabAll` also has no loading flag
      of its own (`footer.loading` only covers `pageLoading` and
      `viewState === "loading"`);
    - only search and sort are ever disabled. Page size, the released toggle,
      the source switch and zoom stay live during a read. Decide which are
      meaningfully usable then — the source switch re-reads the entity, and the
      Scan button (shown because the list is "not scanned") must not start a
      second walk while one is in flight.
    Shape: publish one `busy` fact from the renderer (`viewState ===
    "loading" || pageLoading || wholeListLoading`) alongside `filterable`, and
    let the toolbar disable on `busy || !filterable`; do not let each control
    re-derive it. Verify on a slow first visit and on a list that turns
    `complete` mid-read: nothing filterable responds until the local rows are
    there, then everything unlocks in one step.

23. **The paging contract for the two view lists.** (Built 2026-11-10,
    3.31.543. The read path, the server counters, the empty-window fallback,
    the decision-view flag and the `count = 0` fix shipped earlier, with
    3.31.536–3.31.539.)

    `page-data.loadDataset` reads one window
    (`offset = (page − 1) × pageSize()`), `catalog.stream` stores the source
    pages that window needs, and `views/drill` draws exactly the rows it got.
    What this item settles is what the pager *says*, and what a twelve-hour-old
    list does.

    **Four numbers.**

    - **servable** (`servableRows`) — rows this list can answer right now:
      `min(count, stored)` for Newest (count is the matching rows the store
      holds; a wanted/ignored view is the whole store), `min(stored, total)`
      for Trending (its `count` is only the page's length). It grows one
      source page per fetched page and stops at `MAX_PAGES × 100 = 2,000`.
    - **totalItems** — what the index reads. The list's *reach*, not the local
      row count: `servable` when the store holds the list whole (`complete`,
      or a wanted/ignored view — `exhaustive`), otherwise
      `min(sourceTotal || CAP, CAP)` with `CAP = 2,000` and `sourceTotal =
      released_total ?? total` (already cached in `stream_state` for twelve
      hours). A box whose list is shorter than the cap shows its real size.
    - **jumpLimit** — `ceil(servable / pageSize)`: the pages the pager's jump
      popup may open. `Pagination` takes this prop already; the entity tab
      uses it the same way (`knownPages`). "Next" is not limited by it, so
      the reader walks one page at a time and the list grows as they go.
    - **ceiling** — the offset an empty read came back at. While it is set,
      `totalItems` is capped there, so a list that filtering ends early stops
      growing once a read has proved it.

    The index then reads `41–80 of 2000` with "50 pages" under it, while the
    jump popup offers only the pages already walked. This is the tab's model,
    and it removed three patches: the `+ pageSize` bump on the total, an index
    number that climbed with every page, and the clamp `page > totalPages → 1`
    (a leftover from the days when the list was sliced locally — for a
    windowed list it only mislabelled the page).

    **Expiry, for `trend` and `latest` only.**

    - A refresh resets `pages` to what it fetched — `latest` included, whose
      rows live in the catalog and survive the refresh. (`trend` already
      resets: it clears its ranking and rewrites page 1, which is what
      3.31.538 fixed.)
    - An expired read answers the head. The server forces the window to
      `offset = 0` and returns `refreshed: true`; the client sets `page = 1`
      and clears `ceilings` (the old reach was measured on the old state).
      One cheap request — one source page — and page, content and page count
      agree immediately. The alternative, fetching `1..need` so a deep page
      can be answered, was rejected: it is up to twenty source pages in one
      request, which is the slow path this shape exists to avoid.
    - Not built yet: the toast that would explain the restart when the
      requested page was not page 1. Without it the page number and the index
      simply change, which reads as a jump to the top of the list.

    **Scope.** Entity streams keep today's behaviour. Their progress belongs
    to `Scan`, and the tab's jump limit (`knownPages = floor(tabStored /
    perPage)`) would collapse from ten pages to two after every twelve-hour
    idle — a loss its readers would feel and the Discover page's would not.
    The tab keeps showing a real total (`tabTotal − tabOwned`) with a jump
    limit of its own: the same model with a different meaning for "total",
    because a performer's scene count is a number its reader cares about and a
    box's newest list is not.

    **Consequences to accept.** No deep jumping: the popup stops at the walked
    edge and the reader walks ("jumping" would mean confirming up to twenty
    source pages, or promising rows nobody confirmed). An expired deep click
    lands on page 1. And a list whose filtered rows end early is only known to
    be short after a read comes back empty (the ceiling) or the stream turns
    `complete`.

    **Why not a `latest` table** (a position table like `trend`): the source's
    newest list is queried with `sort: DATE DESC` (`services/queries.py`),
    the same order the catalog read uses (`ORDER BY release_date DESC,
    box_scene_id`), so a position table would reproduce the ordering the
    catalog already has. What it would add is *membership* — a scene the box
    delisted would leave the view — and that is not wanted: a row the store
    keeps is still a valid missing scene. The only gap it would close is a
    delisted scene still appearing while it sorts inside the window.

    Not doing, for the same reasons: `cursor + has_more` (all three surfaces
    have page numbers and a jump control; cursor cannot open page N directly.
    What needed splitting was count-versus-contract, not offset itself), and
    `1..need` on refresh (replaced by "serve the head").

24. **When the 12h refresh actually happens.** (Half built 2026-11-10.) The
    TTL rule is "the head of the list has not been confirmed for twelve
    hours", but the page disagreed with it:

    - `page.tsx` used to call `refreshStreams(sourceEndpoint())` on mount,
      which sent `reset: true` for `trend` and `latest` **unconditionally** —
      no cooldown, despite the comment there saying the lists "refresh
      themselves when they are older than their cooldowns". On a warm remount
      (the module state still holds `d.latest`) that was two source requests
      per visit; on a cold one `sourceEndpoint()` was undefined and the reset
      was skipped, so the TTL answered instead. **Fixed:** the mount now only
      asks for the `Sync` task when it is due (`syncIfDue`), and the two lists
      refresh on their own TTL when they are read.
    - The refresh button (`doRefresh`) resets nothing server-side: it clears
      the client caches and re-reads, which touches the box only if
      `stored < need`.

    The force exists as `refreshStreams(endpoint)` in `features/discover/data/live.ts`
    — `reset: true` for `trend` then `latest`, returning whether anything
    changed — and **nothing calls it**: the button's meaning is still open
    (reload the page? force the two lists? also run `Sync`?). Wiring it is
    this item's remaining half. Keep the button's double-tap guard (it has one
    for the reload today).

27. **A force-refresh button on the Discover page.** (Requested 2026-11-11.)
    The page head's refresh button only clears the client caches and re-reads:
    it touches the box only when `stored < need`, so a list whose twelve-hour
    clock has not run out keeps its old head. The new button is the explicit
    override: it calls `refreshStreams(endpoint)`, which sends `reset: true`
    for `trend` and then for `latest`, re-reads page 1 from the source whatever
    the clock says, and returns whether anything changed.

    What wiring it means, from item 23's expiry rules:

    - the server answers the head and reports `refreshed: true`; the client
      must then set `page = 1` and clear `ceilings[trend]` / `ceilings[latest]`
      (the old reach was measured on the rows the refresh just replaced);
    - the two reads are source requests: disable the button while they run,
      keep the existing double-tap guard, and toast the outcome — a quiet
      ranking and a changed one must not look the same;
    - entity streams are deliberately out of scope: their twelve-hour number
      belongs to `Scan`, and this button must not start a walk.

    Open when building it: one button or two (one per list), whether a busy
    state dims the grid like a page turn, and whether the toast names which
    list changed. The page head already has a refresh control, so the two
    meanings ("reload this page" vs "ask the source again") have to read
    differently at a glance.

### Entities

10. Performers, studios and tags can be subscribed, ignored, or neither — and
    the ignored ones stop appearing. **Decided 2026-11-09: global hiding** —
    an ignored entity's scenes stay out of every Discover list even when they
    arrive through another subscription (a tag or a studio), and Sync stops
    crawling it. **Design settled 2026-11-10:**

    - *State*: one tri-state custom field `plugin.stashDiscoverLite.state`
      (`subscribed` / `ignored` / absent), so the two are exclusive by
      construction and Stash's native UI can show, edit and filter them (its
      detail panel renders custom fields and its list filters take a
      `CustomFieldCriterionInput`). The old `subscribed` field is migrated
      once (`subscribed` -> `state=subscribed`); the migration code is
      temporary and goes after the first release writes the new field.
    - *Reads*: a mirror table (`entity_states`, schema v27) because catalog
      filters cannot join Stash's database + JSON fields + `*_stash_ids` on
      every list read. Field = truth, table = cache; refreshed on our own
      writes, on page load (same query shape as `subscriptions_service`,
      10-minute memo) and after a Sync pass. The precedent is `owned_keys`.
    - *Local entities only*: a custom field needs a local record, so a
      box-only entity cannot be ignored — its scenes are source ids. Building
      an import path is item 25; until then the control is not shown on
      box-only entities.
    - *UI*: two buttons (subscribe / ignore), both grey when the state is
      empty; pressing one fills it and hides the other. Same control on
      Stash's native entity page and on the Discover entity page. Un-ignoring
      returns to *empty*, not to subscribed. A hidden entity is otherwise
      unreachable, so two surfaces point at it: the entity page's own note
      (with Restore), and a settings section that counts what is ignored per
      source and links into Stash's own lists (`?c=` custom-field filter;
      built with a second criterion for the source, see below).

    **Built 2026-11-11.** The field and its mirror are live, and there is no
    migration code: the test server was fixed by hand, so the temporary
    migration this item planned was never written. What exists:

    - the two buttons on Stash's own entity page and on the Discover entity
      page, a mark on both kinds of card, the injected tab showing the note
      and Restore instead of a list, and `Sync` skipping ignored entities;
    - the mirror feeding the catalog's scene reads, `trend`'s pages and the
      performer ranking, so an ignored entity's scenes are out of every
      Discover list whichever source they arrived through;
    - a Status section in Stash's own performer/studio/tag list sidebars
      (any/none/subscribed/ignored, with include and exclude), drawn in Stash's classes
      and written by cloning its live filter model, with the chips re-worded
      from the text of each chip;
    - a Status row in Stash's bulk edit dialogs (react-select, matching the
      dialog's other fields); the value rides in the bulk update's
      `custom_fields` through an Apollo link once the server accepts it, and
      the session store is refreshed so the card marks and buttons follow;
    - a Status card in Stash's "edit filters" dialog — an empty criterion plus
      our own rows, and a chip in the dialog's row that mirrors the card
      (choosing makes it appear, its ✕ clears the card). Apply merges through
      the sidebar section, the one place with the router's history; Cancel
      leaves it unused. The URL keeps writing `custom_fields`, so a filter
      set here comes back as a custom-field condition;
    - the settings section now links with **two** criteria — the state field
      AND a stash id on that source (`stash_id_endpoint`, NOT_NULL) — so a
      count and the list it opens agree;
    - the Discover performer cards carry the state as marks in their count
      row — the cloud for a performer not in the library, the RSS glyph for
      `subscribed`, the struck eye for `ignored` — each wrapped so the
      `.btn-group` flex rule cannot stretch it (`native/PerformerCard.tsx`).

    **The Apply loop — fixed (2026-11-11).** The dialog's chip rewording
    happened after render, and Stash's `FilterTags` measures its tags in a
    dependency-less `useLayoutEffect`; a reworded chip changed the widths the
    loop was measuring, and `useFilterURL` kept replacing the address. The fix
    is two-part: the criterion's own `getLabel`/`getValueLabel` are wrapped
    once so the words are right on the first render (`state-filter-words.ts`),
    and the merge waits until the published model's identity has changed
    before writing, polling until the apply's replacement has landed
    (`edit-filter-card.ts`). Two smaller notes remain open: after a reload the
    dialog's state card does not light up (the condition shows under Stash's
    generic custom-fields card), and a direct page load can render the state
    buttons in English until the locale bridge lands.

25. **Importing an entity into the library** — needed before a box-only
    performer, studio or tag can be ignored (the state lives on the local
    record, see item 10). Today the plugin issues no create mutation at all:
    the only entity write is the subscribe field, and the old import UI's
    `sdr-import-*` styles are already deleted. The work is a create with its
    `stash_ids` link, name and image; dedupe against an entity that already
    exists under another source; what to copy; what to do when the source is
    unreachable; and a "import and ignore" action on the box-only entity's
    page. Its own feature, not a side effect of item 10.

19. **One click subscribes every favourite — done (2026-11-11).** The
    settings page has a Favourites section whose dialog lists performer, studio
    and tag switches: each row counts the kind's favourites and says what the action
    leaves out (`{n} ignored, skipped`, `{n} already subscribed`). Ignored
    favourites are never written — a bulk action is not the place to undo an
    explicit no — and already-subscribed rows are not written again, so the
    confirm button's count is what it says.

    Two corrections from the live schema (checked by introspection against
    the test instance's v0.32.0, and against the reference checkout):

    - only `BulkPerformerUpdateInput` carries `custom_fields`; the studio and
      tag bulk inputs have no such field, despite what this item first said.
      Performers go out as one `bulkPerformerUpdate`; studios and tags go one
      `studioUpdate`/`tagUpdate` per entity, four in flight at a time
      (`features/entity/import-favorites.tsx`).
    - the performer list filter spells the flag `filter_favorites`;
      `favorite` is the studio and tag filter's name.

    After the write the entity-state store is refreshed and the settings page
    refetches its datasets, so the dashboards pick up the new subscriptions.

26. **"New releases" lists only the performers you follow — done (2026-11-11).**
    The feed selects scenes by the subscription scope (any subscribed
    performer, studio or tag on them), and the pipeline then grouped **every**
    linked library performer on those scenes, so a co-star who was never
    subscribed appeared with their films. The linked snapshot now carries each
    performer's `plugin.stashDiscoverLite.state` (the browser memo is
    `linked.v3` — a v2 entry has no state and would empty every group), and
    `filterPipeline` draws a group only for `subscribed`. The feed itself is
    not narrowed: the scenes stay in the stream. The performer's own page is
    unaffected (it reads the catalog by entity id, not by subscription).

### Layout

15. An editable overview layout: which modules show, and in what order. The
    module list is fixed in `page-data.viewDataKeys` and the overview's
    renderer; the order would live in the page preferences, which have lived in
    localStorage since the server-side prefs mirror was removed (v20's store
    dropped the `prefs` table; the dead bridge was deleted in 3.31.388).

### Detail page

16. **The Discover performer page's own controls — done (2026-11-11).** The
    title row draws the same subscribe/ignore pair Stash's entity page carries
    (`EntityStateButtons`, through `useEntityState`), and the `details-edit`
    row has Open in Stash (`EntityActions`). The same two exist on
    Stash's own performer/studio/tag pages, with the Discover link added on
    their action row. Studio and tag pages carry them too.

### Polish

17. The disabled search box in the tab toolbar looks wrong. When the list is
    one page (search and sort locked), the input is `disabled` and inherits
    Bootstrap's disabled form-control colours, which clash with Stash's theme;
    style it like Stash's own disabled fields (muted background, reduced
    opacity, `cursor: not-allowed`) without touching the enabled state.

### Long term

18. **End to end: Jackett → downloader → library.** With the downloader on,
    a search result could be pushed and the finished download imported into
    Stash automatically (a job that watches the downloader, then creates the
    scene with its stash id). Long term: it needs write access to the library,
    a scene identity to avoid duplicates, and a policy for what gets imported
    — none of which the plugin does today.



## Native plugin settings card — done (2026-11-10)

Stash's Settings → Plugins list draws one card per plugin
(`SettingsPluginsPanel`). The header row (`topLevel`) holds the manifest-url
link button, an optional Reload UI button and Enable/Disable; a plugin with
hooks or settings is collapsed by default, so the header is the only
always-visible strip.

**Done:** `src/features/settings-card.tsx` patches `SettingGroup` with
`patch.before` and, on our card only, wraps `topLevel` in a fragment holding a
primary button (gear + "Settings") to `${DISCOVER_PATH}/settings` ahead of the
native controls.

What it rests on (checked against Stash v0.32.0, hash 9e9ad972, the version
the test instance runs):

- Identity comes from the group's children — the `<PluginSettings
  pluginID={...} settings={...}>` element — not from `settingProps.heading`
  (`"<name> (<version>)"`, which moves with every release).
- The link is an `<a>` (`RouterLink`), never a `<button>`: the "Collapsable
  Plugin Settings" plugin adopts the last button in that row as the enable
  switch. Upstream's connection-test button hit the same hazard.
- `SettingGroup.onDivClick` skips `a`/`button` targets, so the link does not
  toggle the card.
- `before` returns new props rather than mutating the element tree. Upstream's
  version mutates `topLevel.props.children` in an `after` hook, which only
  works because production React does not freeze element props.
- Everything is wrapped in try/catch and returns the props untouched on any
  failure. A disabled plugin never runs its script, so its card simply has no
  link.

## The plugin sometimes hides Stash's own UI — fixed (2026-11-11)

30. **Plugin settings and the About page's version/update block went missing.**
    Observed on the live library (`:9998`, not `:9997`): the Settings →
    Plugins cards and the About page's version and "check for updates" area
    rendered their headings but no contents, while the plugin was enabled.

    **Cause: the plugin's `patch.before` hooks returned only `[props]`.**
    React calls a function component with `(props, legacyContext)`, and
    Stash's patch chain threads the whole argument list on:
    `args = beforeHook(...args); result = component(...args); result =
    afterHook(...args, result)`. A before-hook that returns a one-element
    array drops the legacy context, so every later `after` hook written as
    `(props, context, original)` reads the render as its `context` and
    `undefined` as its `original` — and returning that `original` blanks the
    component. On `:9998` the user's external-player-launcher has such an
    after-hook on `SettingGroup`, so every SettingGroup (the About version
    blocks, the plugin cards) rendered nothing; `:9997` has no plugin with
    that hook, which is why it looked fine there.

    Found by blocking each plugin's script in Playwright (read-only: no
    server writes) until the block that restored the version block —
    external-player-launcher — and then isolating JS from CSS (only the
    script mattered).

    **Fix:** `beforeProps` in `native/plugin-api.ts` rewrites the props and
    returns the whole argument list; all four before-hooks use it
    (`SettingGroup`, `CheckboxGroup`, `MainNavBar.MenuItems`, and `App` in
    both the i18n and toast bridges). Tests in
    `tests/unit/patch-before.test.ts` simulate Stash's apply order and assert
    an after-hook still receives the context and the render result.

## Scene dialog shortcuts — where to explain them (2026-11-10)

The dialog now answers to:

| Key | Action |
|---|---|
| `←` / `→` | the carousel's images (strict: a single image leaves them idle; first/last wrap) |
| `Ctrl`/`Shift` + `←` / `→` | previous / next scene, page edges included |
| `↑` / `↓` held | scroll the dialog |
| `Ctrl`/`Shift` + `↑` | want (toggle) |
| `Ctrl`/`Shift` + `↓` | ignore (toggle; one press, no confirmation) |
| `Esc` | close |

Nothing in the UI says any of this. Where the explanation could live:

1. **Settings → the Interface section (recommended).** The section already exists
   (`dp.settings.interface`, which holds the after-decision select). One
   static reference block under it — a small table, or native `.setting` rows
   — costs nothing at runtime and sits where the reader looks for settings.
   It is also the only surface a phone reader can consult.
2. **Inside the dialog: a "?" button in the footer opening a popover.** It is
   where the keys are used, but the footer already carries four actions and
   the dialog deliberately has no chrome of its own.
3. **Tooltips on the arrows / action buttons.** A chord does not fit a tooltip
   cleanly, and the decision keys are not pointer targets at all.

Content rules for the copy: name both modifiers (`Ctrl` and `Shift` are both
accepted, so macOS — where Ctrl+arrow belongs to the system — still has a
chord), and say that `←/→` never leaves the current scene.

## Jackett API key: write-only — parked (2026-11-10)

The settings page shows the key, and `configuration{plugins}` returns it to any
authenticated client — pasting the password input's `value` was how this was
noticed. Stash's `PluginSetting` has no secret type (`name` / `display_name` /
`description` / `type` only), so hiding the field in the UI changes nothing
that a devtools user cannot read.

Design if it is picked up again (parked: more plumbing than the exposure
warrants for a private install):

- store the key in the plugin's own SQLite — a `secrets(name, value,
  updated_at)` table, schema v27, deliberately outside `_TABLES` so
  `debug.reset` keeps it;
- `Ctx.config` overlays the secret onto the Stash map, server-side, so
  `services/jackett`, the diagnostics and `settings.jackett_enabled` read the
  same key they always did;
- new store ops `secret.status` / `secret.set` / `secret.clear` with a name
  allowlist; none of them returns the value. `secret.set` also writes a
  non-secret `jackettKeySet: true` mirror into the Stash map, so the
  frontend's "configured means on" fallback stays synchronous;
- the settings row becomes: unconfigured → a password input that is only ever
  sent, plus a save button; configured → "configured, enter a new key to
  replace" and a clear button. The key never enters the input's `value`;
- migration on the settings page's first load: `secret.status` moves a legacy
  `jackettApiKey` from the Stash map into the table and rewrites the map
  without it; until that runs the key is still readable, which is the
  transition window;
- caveats to state in the docs: this is write-only to the browser, not
  encryption — the key is plain text in the plugin DB and its backups; a reset
  keeps it, an uninstall loses it.

## qBittorrent auto check vs login bans (2026-11-10)

qBittorrent's WebUI bans an IP after too many failed logins — the options are
`WebUI\MaxAuthenticationFailCount` (default 5) and `WebUI\BanDuration`
(default one hour). Each of our checks is a login attempt, so an automatic
check is a way to get the Stash host banned from its own downloader: with a
wrong password saved, every settings visit after the cache expires spends one
attempt, and a few visits (or saved edits) inside the window reach the limit.
A ban breaks the push path too, and the reader has to unban from the WebUI.

Today the downloader check runs automatically (settings page load, and on the
URL/username/password/type saves), with a 60 s cache and 800 ms debounce.
Options, cheapest first:

1. **Manual only for the downloader.** Keep the automatic check for Jackett
   (no such ban) and let the downloader badge run on an explicit press — click
   the badge to check, or a small "test" button beside the switch. Safest, and
   the one this note leans to.
2. **Automatic, but failures are sticky.** Keep the automatic run, but cache a
   failure for much longer (e.g. 30 minutes) and only retry on a value change;
   never retry on a bare page load after a failure.
3. **Auto on save only**, not on page load: one attempt per edit, never a
   background retry. A typo saved twice still costs two attempts.

Whichever is chosen: recognise the `403` "Your IP has been banned" body
(`qb.loginRefused` today) and stop retrying automatically once it is seen —
that response is exactly the state more attempts cannot fix.

## Publishing stashDiscover-ravend (parked 2026-11-09)

The source is pushed (`ravenddddd/stashDiscover-ravend`) but the plugin is not
in the distribution index. `stash-plugin-repo`'s `publish.yml` lists two
sources; this plugin is not one of them, and the pipeline clones each source
anonymously, which a **private** source repository cannot satisfy.

To publish, both halves are needed:

- add `ravenddddd/stashDiscover-ravend` to `SOURCES` in
  `stash-plugin-repo/.github/workflows/publish.yml` (one line; the repository
  name is the plugin ID), then publish from the Actions tab or with
  `gh workflow run publish.yml -R ravenddddd/stash-plugin-repo`;
- decide how the workflow reads the source: make the repository public (the
  pipeline's assumption — nothing in the tree is a secret; `.env` never was
  committed) or give the clone step a token with read access (a stored
  credential, which the two-repo design deliberately avoids).

Decided 2026-11-09: not yet — the code is pushed, the index stays untouched.
