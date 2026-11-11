# Deferred work

Things left out on purpose, and what unblocks each one. Nothing here is a
promise; the order is the order they become cheap.

Completed work is in the commit history, not here. The numbers carried over
from the old backlog (#10, #12, #14, #15, #17, #18, #20, #22, #23, #25, #27,
#28, #29, #31, #32) stay stable so old references still point at the right
item.

## Discover page — native Stash style (remaining)

The page's controls, typography and spacing come from Stash; the hub layout
(tabs over modules) stays, because native has no equivalent page. Done so far:
tabs, buttons, state panels, form controls and the performer cards. Open:

- **Page head — needs a decision.** Native list pages have a toolbar, not a
  title. Either keep the title as the page's identity (lower weight, refresh
  folded into a toolbar look) or replace the head with one toolbar row. Decide
  with a screenshot before writing it.
- **Bespoke rows and cards.** Align type, spacing and badges with native
  (`Badge`, native type scale). The performer card's own badge is plain text on
  the sub line; its designed form (a chip over the portrait was the first
  attempt) is still deferred to a design pass.
- **Page tabs could drive `?view=`**, retiring the one-second
  `syncViewFromLocation` poll (the injected tab and the performer page already
  put their counts in a `Badge`).
- **Theme.** `--sdr-sx-*` is a static CSS block: correct for the default theme
  and for anything that changes the page's text colour, but a theme plugin that
  only swaps classes is not adapted to. Check a light body when the coloured
  icons and gradients are gone.

## CSS partials

Split `src/styles/index.css` into ownership partials, still shipped as one
stylesheet:

```
src/styles/
  index.css      @import entry; the only file the manifest names
  base.css       :root tokens, reset, shared atoms (buttons, chips, toast)
  tab.css        tab pane, toolbar, card grid, pager
  modal.css      scene modal, carousel, performer card
  discover.css   .sdr-dp-*, .sdr-nav-item, the discover modals
```

Facts to carry into the work:

- **The build copies the stylesheet today** (`build.mjs` uses
  `copyFileSync`). `@import` only becomes one file if esbuild bundles it
  (`bundle: true`), so the build change comes first and must leave the output
  byte-identical.
- **The rule blocks are interleaved.** The `.sdr-dp-*` rules are mixed with tab
  and modal rules, so this is block-by-block moving, not range cuts.
- **Shared selectors.** `.sdr-card-grid` and its `.scene-card` descendants
  serve both the tab and the Discover page (the page overrides through
  `.sdr-dp-page .sdr-card-grid`). Pick one home for the shared base rules.
- Keep `:root`/reset first, and keep each selector's base rules and its later
  `@media` overrides in the same partial and in the original order.

Verification: a rule-level invariant (parse old and new, compare the multiset
of selector + declarations, list selectors split across partials); built
stylesheet bytes and rule count; the E2E suite plus desktop and 390×844
screenshots of the tab, the scene modal, the Discover page and the settings
view.

Order (one commit each): bundle the CSS in the build with no content change;
move the blocks with no declaration changed; delete dead rules (`sdr-find-*`
and `sdr-import-*` are already unreferenced); later, remove the `!important`s
one at a time. Do the native-style pass first — it rewrites a large part of
`.sdr-dp-*`.

## Entity pages: repainting without blanking the page

The performer, studio and tag pages paint only when the group record, the
source (`state.d.latest`) and the entity are all there; any action that clears
them turns the panel into a loading box. Page-layer filters no longer do this
(`reloadViewDataForFilter` in `discover/page.tsx`). Still open:

- **Switching the source** pushes the other source's box id, the router effect
  nulls `perfGroup`, and the page blanks until the deep-link resolution rebuilds
  the group. The same entity on two sources has the same name, portrait and
  local record, so the old group can be carried over with only the id swapped
  (`{...group, performer: {...group.performer, stashId: id}}`) and the profile
  effect left to refetch that source's fields. Needs a decision on
  `detailLoading`: keep the old fields painted, or show the header spinner.
- **Switching the entity tab** (`recent` / `scenes`) runs `dropPageFilters()`,
  which still clears the datasets. Fixing it means `dropPageFilters` stops
  reloading and `switchView` asks for the new view's data explicitly (its
  current `!dropped` shortcut assumes the drop already reloaded).

## Discover page chrome

The page's multi-select bar (exit / count / select-all / follow / ignore) was
removed with `selection.ts`; the last commit that still carries it is
`959c2e4`. Rebuilding it means restoring it from there, or writing it again
against the tab's native controls — with a home for the bar (a compact header
group or a floating bar) and the E2E spec that walked the seam.

## Filter sidebar

The filter sidebar was never ported — it needs a `ListFilterModel` equivalent —
and is the last native-parity item tracked in `doc/ui-parity.md`.

## Scene dialog

28. **Subscribe/ignore on the dialog's own entities.** (Requested 2026-11-11;
    the marks are built, the controls are not.) The dialog lists its performers
    (`ui/performer-tag-row`), tags (`TagChip` in `features/modal/ui/details.tsx`)
    and studio (`native/StudioCard`); each shows a cloud when the entity is not
    in the library.

    **Built (2026-11-11):** local entities with a state now wear the RSS /
    struck-eye glyph in exactly that slot — `PerformerCard`/`StudioCard` take
    `titleState`, the tag chip reads its own — and the dialog reads the
    session's state map once (`useKnownEntityStates`) instead of asking the
    server per row. Cloud and state are exclusive in practice (the state lives
    on the local record).

    **Remaining: make the mark a control.** Clicking toggles subscribe/ignore
    through `setEntityState` (the store is already read here), or opens a small
    choice; the name must keep opening the entity's page. Source-only entities
    have no local record: either the slot offers the import action (item 25's
    "import and ignore" shape), or the cloud stays and the controls live on the
    entity page after import — decide before building.

    Open: two buttons or one toggling control (both grey when empty); whether an
    ignore needs a confirm; whether the scene card's performer popover (the same
    `PerformerTagRow` on a hover surface, where clicks fight navigation) gets
    them too; and whether the studio card's logo overlay or the name row is the
    host. The footer already carries the **scene's own** want/ignore — these are
    the entities *on* the scene, and must not read as the same action.

32. **The dialog keeps a scene the normal view no longer shows.** (Reported
    2026-11-11.) With the normal scene filter, marking the open scene wanted or
    ignored leaves the dialog on it; stepping to the previous scene lands on
    that same marked film, which the list behind has already dropped. The
    dialog's navigation is a snapshot taken at open (`collectNav`), and a
    decision does not rebuild it; the list applies the change when the dialog
    closes (`actions.closed()`).

    Expected: the marked scene is out of the dialog's navigation as soon as it
    is out of the view. Options: rebuild the snapshot after a decision, or
    filter it through `kindOf` when stepping. Both directions and the page-edge
    turn have the same hole; a blank target must not be opened. Test: normal
    view, mark wanted, step back, expect the neighbour.

### Explaining the dialog shortcuts

The dialog answers to `←/→` (carousel), `Ctrl`/`Shift`+`←/→` (previous/next
scene), held `↑/↓` (scroll), `Ctrl`/`Shift`+`↑` (want), `Ctrl`/`Shift`+`↓`
(ignore), `Esc` (close) — and nothing in the UI says so. Recommended home:
Settings → Interface, as a static reference block under the existing
after-decision select (it is also the only surface a phone reader can consult).
Content rules: name both modifiers, and say that `←/→` never leaves the current
scene.

## Discover backlog — lists

12. The co-star row shows 12 and stops; make it expandable, draw it as icons,
    and say who the co-stars are and how many shared scenes each has (the
    pipeline already carries `coWith` and the per-co-star scene count).

14. More sort and filter options for the lists (the fields are already on the
    rows; this is the toolbar and the read payload). Deferred: needs a concrete
    field list before it can be sized.

15. An editable overview layout: which modules show, and in what order. The
    module list is fixed in `page-data.viewDataKeys` and the overview's
    renderer; the order would live in the page preferences (localStorage).

17. The disabled search box in the tab toolbar looks wrong. When the list is
    one page (search and sort locked), the input is `disabled` and inherits
    Bootstrap's disabled form-control colours; style it like Stash's own
    disabled fields without touching the enabled state.

20. **Bring back the list (table) display mode.** The pre-rewrite table renderer
    (`scene-table`) survives in git history (`git log -- legacy/`; the
    `ListViewOptions` copy was deleted in 3.31.393). Missing: the table
    component (code, title, date, studio, performers, duration, actions), the
    views rendering it instead of the grid, and the `displayMode` preference.
    Decide which surfaces get the toggle first; columns/sorting can grow from
    #14.

22. **The injected tab's toolbar should spend the load in the "not fully
    scanned" state.** Today the toolbar's only input is `filterable`
    (`_state.tabComplete`), so loading facts never reach it. Two gaps:
    `applyPage` sets `tabComplete` before `loadTabAll` has the full list (the
    toolbar unlocks while `cachedMissing` holds one page), and only search and
    sort are ever disabled. Shape: publish one `busy` fact from the renderer
    (`viewState === "loading" || pageLoading || wholeListLoading`) and let the
    toolbar disable on `busy || !filterable`; decide which controls are
    meaningfully usable during a read (the Scan button must not start a second
    walk). Verify on a slow first visit and on a list that turns `complete`
    mid-read.

23. **Remaining:** a toast explaining the restart when an expired read answers
    page 1 for a request that asked for a deeper page. Without it the page
    number and the index simply change, which reads as a jump to the top.

27. **A force-refresh button on the Discover page.** The page head's refresh
    button only clears the client caches and re-reads (touching the box only
    when `stored < need`), so a list whose twelve-hour clock has not run out
    keeps its old head. The new button calls `refreshStreams(endpoint)` —
    `reset: true` for `trend` then `latest`, re-reading page 1 whatever the
    clock says, returning whether anything changed.

    Wiring: when the server reports `refreshed: true`, set `page = 1` and clear
    `ceilings[trend]` / `ceilings[latest]`; disable the button while the two
    source reads run (keep the double-tap guard) and toast the outcome. Entity
    streams are out of scope — that clock belongs to `Scan`. Open: one button
    or two, whether a busy state dims the grid, and how the two refresh
    meanings read differently at a glance.

29. **One row promising hundreds. The root cause is still unconfirmed.** A tab
    showed one card with an index like `1-1 of 8xx` and empty pages after the
    first; the reporter links it to a first visit before the twelve-hour head
    read. Two defensive fixes landed 2026-11-11: a failed owned count no longer
    reads as "owns nothing" (`tabOwnedKnown`, falls back to the read's count),
    and an empty read past page 1 records `tabCeiling`, returns to the last page
    with rows and caps the reach. If it recurs, capture the entity page and tab,
    the index text, the fetched-rows note, and the stream answer (`count`,
    `stored`, `total`, `complete`, `pages`, `rows`, `refreshed`) with
    `tabOwned`/`tabOwnedKnown`.

31. **A view of every film, with sorts — "by marked time" first.** (Requested
    2026-11-11.) A Discover view listing the whole catalog (not a source window
    or subscription feed), with a sort control; the first requested sort is
    when the reader marked a scene wanted or ignored (`decisions.created_at`).

    Open: what "all films" means (every catalog row, the stored source lists,
    or the missing-only set every current view uses); the paging model (a
    per-window read needs the server to know the sort — the trend read's
    positional table is the precedent); whether "marked time" is the decision's
    `created_at`, the row's own `fetched_at`, or both; and how unmarked rows
    sort. The decisions table already stores `created_at`.

## Entities

25. **Importing an entity into the library** — needed before a box-only
    performer, studio or tag can be ignored (the state lives on the local
    record, #10). The plugin issues no create mutation today. The work: a create
    with its `stash_ids` link, name and image; dedupe against an entity that
    already exists under another source; what to copy; what to do when the
    source is unreachable; and an "import and ignore" action on the box-only
    entity's page.

### State surfaces — small notes

- After a reload, the "edit filters" dialog's state card does not light up (the
  condition shows under Stash's generic custom-fields card).
- A direct page load can render the state buttons in English until the locale
  bridge lands.

## Integrations and security

- **qBittorrent auto check vs login bans.** The WebUI bans an IP after too many
  failed logins (`MaxAuthenticationFailCount` 5, `BanDuration` 1 h); each
  automatic check is an attempt. Options, cheapest first: make the downloader
  check manual only (recommended); keep it automatic but cache failures much
  longer and never retry on a bare page load; or check on save only. Whichever:
  recognise the 403 "banned" body (`qb.loginRefused`) and stop retrying
  automatically once it is seen.
- **Jackett API key is write-only — parked.** `configuration{plugins}` returns
  the key to any authenticated client, and Stash's `PluginSetting` has no secret
  type. Design if picked up: a `secrets` table in the plugin SQLite, a
  server-side overlay into `Ctx.config`, `secret.status/set/clear` ops with an
  allowlist, a settings row that never puts the key in an input's `value`, and a
  first-load migration. This is write-only to the browser, not encryption.
- **SortableJS adds ~128 KB** to the unminified bundle — the minify decision is
  due.

## Infrastructure

- **Cold start / imports.** Every plugin call is a fresh Python process;
  `import backend.main` costs ~110 ms. Resolve `MODES` in `backend/main.py` and
  the `OPS` registry lazily by module path, and import `traceback` in the
  exception branch only. Expected: network-free ops (`load`, `catalog.scenes`,
  `catalog.stream`) from ~110 ms to ~20 ms.
- **Server maintenance.** `PRAGMA optimize` after the ops that write many rows;
  `VACUUM` after `debug.reset`; nothing explicitly checkpoints the WAL.
- **Image cache: failures that say why, then a per-image cap.**
  `IMAGE_MAX_BYTES` (4 MiB) drops oversized images and records only
  `status='error'`. Order: store the failure reason (too large / timed out /
  unsupported type / not found) and group the card's failures by it; then add
  `imageMaxMb` (clamped 1–32, four locales, passed with the prefetch payload);
  stream the download to a temp file before raising the cap; say that a cap
  change only affects new fetches in the setting's hint.
- **Image cache throughput.** Prefetch covers during sync and only those;
  fetch performer photos on hover (or not at all); batch site icons separately
  (~390 → ~100 URLs per page). Then raise throughput (`IMAGE_WORKERS` 4 → 8,
  timeout 15 s → 8 s, frontend batch 6 → 20) after confirming the box CDN
  tolerates it. Order the full sweep newest-first. The list projections still
  carry no icon URLs, so icons are cached when a scene is opened, not when a
  list renders.
- **Sync surface.** The request log (`box_requests`) records every source
  attempt, but not which *sync pass* it belonged to. Next: a pass id on the row
  (or a `sync_runs` table) and a per-pass summary; sync events through a small
  `src/lib/log.ts`, an event store on the server, and a short log panel in the
  settings page.
- **DMM trailer (preview video).** r18.dev's `sample_url` can hold the DMM
  preview mp4; a browser cannot play it when only the NAS has a route. Shape: a
  Python op downloads it into `assets/cache/trailers/`, the path is recorded on
  the scene row, the page plays it from `/plugin/<id>/assets/...`. Open: a
  background job plus status poll (an op cannot outlive the proxy timeout);
  whether Stash's static handler supports Range; a size budget and eviction
  (plugin updates may clear `assets/`); and that `assets/` is anonymously
  readable.
- **Explaining freshness to readers (to write).** A short page (README section
  or a settings help block) covering: the twelve-hour number (the head's last
  confirmation, not the sync's clock); the two numbers (fetched rows vs the
  reach `1-40 of 2000`); why a list stops early and what Scan does; where new
  releases come from. Decide the surface first.
- **Native tooltips for the chrome.** ~15 control hints still use `title`
  (cards and tables stay). Shape: `src/ui/tip.tsx` wrapping `OverlayTrigger` +
  `Tooltip` with a generated id, `trigger={["hover", "focus"]}` and a placement.
  Two rules: render children directly when the Bootstrap namespace is absent
  and keep `title` as the fallback; disabled inputs/selects need a wrapper. Ten
  tests read `title` today and move to the tooltip's text. Open: the exact
  scope, and whether the cache-trim button and connection badge keep `title`
  for touch.
- **Rename the plugin to stashDiscoverLite (parked).** One mechanical pass, not
  piecemeal. ~900 string occurrences today plus the repository name, the GitHub
  repo, the `stash-plugin-repo` source entry and the E2E config. Open choices:
  the new prefix (`SDL:` / `sdl-`), whether the repository is renamed, and
  whether the version resets.

## Publishing (parked)

The source is pushed (`ravenddddd/stashDiscover-ravend`) but the plugin is not
in the distribution index. Both halves are needed: add the source to
`SOURCES` in `stash-plugin-repo/.github/workflows/publish.yml`, and decide how
the workflow reads the private repository (make it public, or give the clone a
token). Decided 2026-11-09: not yet.
