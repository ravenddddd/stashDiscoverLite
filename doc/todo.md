# Deferred work

Things left out on purpose, and what unblocks each one. Nothing here is a
promise; the order is the order they become cheap.

Completed work is in the commit history, not here. The numbers carried over
from the old backlog (#10, #12, #14, #15, #17, #18, #20, #22, #23, #25, #27,
#28, #29, #31) stay stable so old references still point at the right
item.

## Discover page — native Stash style (remaining)

The page's controls, typography and spacing come from Stash; the hub layout
(tabs over modules) stays, because native has no equivalent page. Done so far:
tabs, buttons, state panels, form controls, the performer cards and their
corner ribbon. Open:

- **Bespoke rows and cards.** Align type, spacing and badges with native
  (`Badge`, native type scale) for the parts the plugin still draws itself —
  the performer card's sub line and count row, and the overview's module rows.
  The card badge itself is Stash's corner ribbon since 2026-11-11.
- **Theme.** Text, surfaces and borders derive from `currentColor`, so they
  follow any theme that changes the page's text colour; the accent and success
  marks read Stash's `--primary` / `--success` directly (2026-11-11), so a
  theme that repaints those is followed too. Still worth checking a light body
  and a theme that only swaps Stash's classes rather than its variables.

## CSS partials

Split `src/styles/index.css` into ownership partials, still shipped as one
stylesheet:

```
src/styles/
  index.css      @import entry; the only file the manifest names
  base.css       :root tokens, reset, shared atoms (buttons, chips, toast)
  tab.css        tab pane, toolbar, card grid, pager
  modal.css      scene modal, carousel, performer card
  discover.css   .sdl-dp-*, .sdl-nav-item, the discover modals
```

Facts to carry into the work:

- **The build copies the stylesheet today** (`build.mjs` uses
  `copyFileSync`). `@import` only becomes one file if esbuild bundles it
  (`bundle: true`), so the build change comes first and must leave the output
  byte-identical.
- **The rule blocks are interleaved.** The `.sdl-dp-*` rules are mixed with tab
  and modal rules, so this is block-by-block moving, not range cuts.
- **Shared selectors.** `.sdl-card-grid` and its `.scene-card` descendants
  serve both the tab and the Discover page (the page overrides through
  `.sdl-dp-page .sdl-card-grid`). Pick one home for the shared base rules.
- Keep `:root`/reset first, and keep each selector's base rules and its later
  `@media` overrides in the same partial and in the original order.

Verification: a rule-level invariant (parse old and new, compare the multiset
of selector + declarations, list selectors split across partials); built
stylesheet bytes and rule count; the E2E suite plus desktop and 390×844
screenshots of the tab, the scene modal, the Discover page and the settings
view.

Order (one commit each): bundle the CSS in the build with no content change;
move the blocks with no declaration changed; delete dead rules (`sdl-find-*`
and `sdl-import-*` are already unreferenced); later, remove the `!important`s
one at a time. Do the native-style pass first — it rewrites a large part of
`.sdl-dp-*`.

## Discover page chrome

The page's multi-select bar (exit / count / select-all / follow / ignore) was
removed with `selection.ts`; the last commit that still carries it is
`959c2e4`. Rebuilding it means restoring it from there, or writing it again
against the tab's native controls — with a home for the bar (a compact header
group or a floating bar) and the E2E spec that walked the seam.

## Filter sidebar

- **Plugin criteria, tied to the quick filters.** The dialog knows only the
  catalog's fields. It should also offer the list's own axes — not yet
  released, cache-only vs a source read, and the tri-state scene filter — as
  criteria that stay in step with the toolbar buttons and the address, in both
  directions: picking one moves the button, pressing the button moves the
  criterion. That needs a decision on which layer owns the state, because the
  toolbar's toggles are page-layer and the criteria are the model's.

- **Filtering the performers page.** The performers view filters by gender,
  trans and library today; the native filter stack (a `ListFilterModel` over
  performers) would give it the same dialog and sidebar the scene lists have.
  It needs its own criterion set (name, gender, country, birth date, scene
  count, library) and a picker that reads the box performers table.

- **Keep testing the filter.** This area keeps producing small bugs — a rename
  missing one map key, a picker refetching with an empty source, a section
  forgetting its open state — and `tests/unit` still has no rendered sidebar or
  dialog test. Every change here should add a case to `filter-model`,
  `filter-selection` or a new DOM test, and the E2E probes on :9997 are worth
  keeping as a script rather than retyping them each time.

- **The payload field is still called `latest`.** The subscription dataset is
  keyed `subscribed` now, but the object it returns still carries its rows as
  `latest` (`DiscoverResult.latest`, the pipeline's accumulator, and
  `DrillConfig.items: (data) => data.latest`). That is the last place where one
  word means the subscription list; renaming it means moving the result shape
  and its mocks together, which is why it is separate from the view-id pass.

- **The bundle got expensive.** Attaching the filter stack (and the bundled
  `react-datepicker` + `date-fns`) took the bundle from 1.05 MB to **2.71 MB**
  unminified. The minify switch in *Integrations and security* is no longer
  optional polish — measure it here before choosing between the picker and a
  native `<input type="date">`.
- **Saved filters and pinned criteria — deliberate, low priority.** Stash's
  sidebar opens with a saved-filters section, its toolbar has a bookmark
  dropdown, its dialog rows carry a pin, and its footer holds load/save. All
  four need one capability — a named filter stored somewhere — which the v1
  scope excluded. The store would be a `saved_filters` table (name, view,
  find filter, UI options); pins fit the plugin settings.
- **The bundled date picker throws React #130 in Stash's page.** Opening its
  popup fails with "Element type is invalid … got: object". Not reproduced
  under jsdom (tests use their own React), and Stash's React is minified, so
  the component that arrives as an object is unnamed. `DateFilter` is back to
  a text field (`YYYY-MM-DD`); the dependency, the `react-dom` alias and the
  named React exports are still in place for the next attempt. Start from a
  non-minified Stash build, or replace `customInput` with the library's own
  input first — that is the one path the port changed.
- **`maxDate` on the date picker.** The port keeps Stash's cap at today, but
  `production_date` can legitimately be in the future (a pre-order). Decide
  whether the cap belongs only on `date`, where "has been released" is the
  meaning, and leave `production_date` open.

## Scene dialog

28. _Retired 2026-11-12: not needed. The dialog's entities keep the RSS /
    struck-eye mark as a read-only indicator (2026-11-11); the name still opens
    the entity page, where the controls live._

32. **Scene dialog: the behaviour after a wanted/ignored mark.** The decision
    itself is not session-only: `set`/`clear` write the server's `decisions`
    table and the store is reloaded on start (`stores/decisions`). The
    after-decision choice (`close` / `stay` / `next`) is the plugin setting
    `modalAfter` since 2026-11-13 — it was the browser's `SDL:modalAfter`,
    which read as "lost" on a second browser. What waits for the
    dialog to close is the *list* behind it: `pendingRepaint` holds one repaint
    until then, so a decided card stays visible under the dialog. Open: is
    `close` still the right default (the dialog moves or closes before the
    reader can see the mark), and should the card leave immediately under
    `stay`.

35. **Trailer player: polish, and play/pause from the keyboard.** The trailer
    slide is a poster with a play button that becomes a native
    `<video controls autoPlay muted playsInline>` once `trailer.ensure` has
    the file (`features/modal/ui/carousel.tsx`). Polish: keep the 800×538
    stage's letterboxing when the video replaces the poster (`object-fit:
    contain`, no stage resize), match the play overlay and spinner label to
    the shots' type size, and decide whether the video keeps native chrome
    alone or gets a small plugin row (play, mute, fullscreen). Shortcuts: the
    dialog's handler (`scene-modal.tsx`) currently owns only arrows and Esc, so
    add Space/K play-pause, M mute and F fullscreen while the trailer slide is
    active — `preventDefault` so Space does not scroll, do nothing when
    `isTypingTarget` matches or the search panel has focus, and leave ←/→ on
    the carousel (a native video would otherwise take them as seeks). Also
    decide whether the click's autoplay stays muted (today it is) and what the
    end of the clip does: stay on the slide, or move on to the first shot.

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

14. More **filters** for the lists. The sort side landed 2026-11-12 (date,
    marked, duration, studio, code, title, tag and performer counts, random,
    and the ranking on Trending), and the sort is a page layer in the address.
    The fields are already on the rows; what remains is the filter controls
    and their read payload. Deferred: needs a concrete field list before it
    can be sized.

15. An editable overview layout: which modules show, and in what order. The
    module list is fixed in `page-data.viewDataKeys` and the overview's
    renderer; the order would live in the page preferences (localStorage).

17. _Retired 2026-11-12: the tab's search and sort no longer lock, so there is
    no disabled input to style. A search is a stored-rows read._

20. **Bring back the list (table) display mode.** The pre-rewrite table renderer
    (`scene-table`) survives in git history (`git log -- legacy/`; the
    `ListViewOptions` copy was deleted in 3.31.393). Missing: the table
    component (code, title, date, studio, performers, duration, actions), the
    views rendering it instead of the grid, and the `displayMode` preference.
    Decide which surfaces get the toggle first; columns/sorting can grow from
    #14.

22. **The injected tab's toolbar should spend the load in the "not fully
    scanned" state.** Search and sort no longer wait for the whole
    filmography (both read the store), so the remaining control is the Scan
    button: it must not start a second walk while a read is in flight.
    `applyPage` still sets `tabComplete` before `loadTabAll` has the full
    list. Shape: publish one `busy` fact from the renderer
    (`viewState === "loading" || pageLoading || wholeListLoading`) and let
    that button wait on `busy`. Verify on a slow first visit and on a list
    that turns `complete` mid-read.

23. **Remaining:** a toast explaining the restart when an expired read answers
    page 1 for a request that asked for a deeper page. Without it the page
    number and the index simply change, which reads as a jump to the top. This
    is the non-cache path only: a cache-only read never refreshes.

27. **A force-refresh button on a list's toolbar.** The page head's refresh
    button is gone; freshness is each list's own note, so the forced re-read
    belongs to the toolbar beside it. It calls `refreshStreams(endpoint)` —
    `reset: true` for `trend` then `latest`, re-reading page 1 whatever the
    clock says, returning whether anything changed.

    Wiring: when the server reports `refreshed: true`, set `page = 1` and clear
    `ceilings[trend]` / `ceilings[latest]`; disable the button while the two
    source reads run (keep the double-tap guard) and toast the outcome. Entity
    streams are out of scope — that clock belongs to `Scan`. Open: one button
    or two, whether a busy state dims the grid, and how the two refresh
    meanings read differently at a glance.

29. **One row promising hundreds — the pager half is fixed (2026-11-14); the
    denominator is still open.** A tab showed one card with an index like
    `1-1 of 8xx` and empty pages after the first. Earlier fixes: a failed owned
    count no longer reads as "owns nothing" (`tabOwnedKnown`), an empty read
    past page 1 records `tabCeiling`, and a same-entity re-read whose owned
    count failed no longer keeps the flag over a zeroed `tabOwned`.
    **Root cause found on the live instance on 2026-11-14** (performer 469 on
    JavStash: page one `1-40 of 1,629`, page two `40-40 of 40`): the catalog
    read applies local filters the count knows nothing about — owned rows and
    every ignored performer/studio/tag. A stored page of 100 rows left 27 after
    them, so page two's slice was empty, and the tab capped the whole list at
    that offset. `walk` now leaves `pages` on the last non-empty page and the
    refill loop walks a bounded three extra pages for any entity stream, under
    any filter, reporting `ended` only when the source itself answers empty or
    short; the tab records its ceiling only on `ended` (commit `6df446a`,
    verified live: page two answered 40 rows after a three-page walk).
    **What waits:** the footer's `of N` on page one still says the source total
    minus owned (`1,678 − 49 = 1,629`) although the filters leave 24 rows. The
    options weighed: show the stored reach while the list is partial
    (`1–24 · 已读 1 页 · 源站 1,678`), cap the denominator at the stored reach
    until complete, or add an "N rows hidden by the ignore rules" line so the
    27-of-100 drop is legible. Also decide whether the three-page refill should
    shrink to two (JavStash pages take ~6–7 s; the verified walk cost 22 s) or
    stop as soon as the requested slice holds one row for the released-only
    case too. If the "one row" symptom recurs with a `tabCeiling` the source
    did not justify, capture the index text, the fetched-rows note and the
    stream answer (`count`, `stored`, `total`, `complete`, `pages`, `rows`,
    `ended`, `refreshed`).

31. **A view of every film, with sorts — mostly landed 2026-11-12.** The
    cached view lists the catalog with date, marked, duration, studio, code,
    title, tag/performer count and random sorts, server-paged; every other
    list sorts by marked time too. Open: whether the cached view should
    include the library's own rows (it is `missing_only` today, like every
    Discover view), and whether "all films" should mean the stored source
    lists rather than the catalog.

33. **The search box cannot be typed in smoothly.** Reported 2026-11-12. The
    suspicion is that a list refresh repaints the toolbar along with the grid,
    so the input is rebuilt under the cursor; the debounce only masks part of
    it. Current shape: `FilteredToolbar` keeps a local `draft`, commits after
    `SEARCH_DEBOUNCE_MS` once IME composition ends, and the page re-reads the
    stored rows and rewrites the address. That is a read of a fresh Python
    process, so the lag may also be the round trip rather than React. Order:
    measure typing with the network panel and a profiler on the Discover page
    and the injected tab (which are separate renderers); if the toolbar is the
    cost, keep the input's state and DOM out of the list's render tree (memo
    the toolbar, or move the field above it); if the read is, widen the
    debounce, commit on Enter/blur as well, and drop intermediate commits that
    a later keystroke has already superseded. Then re-check Chinese IME
    composition, where the composition state is the second source of repaints.

36. **A card's context menu: the Discover view or the Stash scene page.** A
    plain click opens the plugin's scene dialog, and the card's `href` points at
    the source's web page (the middle-click work, 2026-11-12). Reported
    2026-11-12: a right-click (and a long-press on touch) should offer the two
    other places the scene lives — the plugin's own detail (the dialog, with the
    list around it) and Stash's scene page (`/scene/<local id>`). Shape: hook
    `contextmenu` on the card; the Stash entry exists only when the catalog row
    has a local id (the owned/`stash_key` state), disabled with "not in the
    library" when it does not; one menu component shared by the injected tab
    and the Discover page; Esc and an outside click close it, and it must not
    fight the dialog's own key handler. The same menu can later carry "open
    source page", "copy link" and the wanted/ignored actions.

37. **The Discover tab's count badge sometimes does not clear promptly.**
    Reported 2026-11-12. The badge is the pill beside the injected tab's
    label; `paintTabCount` (`features/tab/ui/inject.ts`) writes
    `footer.total`, which the renderer publishes from `missingTotal()` on each
    `renderTabContent`. Two paths can leave it stale: (a) a decision made in
    the scene dialog only schedules one repaint (`pendingRepaint`) and that
    runs on close, so the number stands while the dialog stays open — most
    visible with the after-decision preference set to `stay`/`next`; (b) the
    badge element is rebuilt on every re-injection (entity change) and starts
    hidden, so it depends on the next publish — a read that returns early
    without publishing leaves it wrong. Reproduce before fixing: note the
    action (mark wanted/ignored, import, background sync, switch performer),
    whether the count clears only on close or on reload, and whether the badge
    is stale-high or stale-visible-at-zero. Then publish the count from the
    same store update that changes it, or move the badge onto its own
    subscription rather than the whole footer. Reported again 2026-11-13 on
    the live instance: it is not only slow to clear, the number is sometimes
    simply wrong — the same reproduce-first pass applies, and the two stale
    paths above are the first suspects. One more: the count is a footer
    publish, so any early return in `renderTabContent` (no source, a failed
    read) can leave the previous entity's number in place.

38. **The tab's list paging needs one careful pass (2026-11-14).** `6df446a`
    fixed the "an empty page is the list's end" bug; the pager around it still
    mixes three different numbers. The footer's `of N` is the source total
    minus owned (`1,678 − 49 = 1,629` for performer 469); the jump control
    stops at `floor(stored / perPage)` pages while `next` walks to the footer's
    count; and the rows actually reachable after the local filters (owned,
    ignored performers/studios/tags, the released toggle) are a third, much
    smaller number that grows as pages are walked. A partially filled page
    also costs up to three source pages per visit (JavStash pages take ~6–7 s;
    the first page-2 read took 22 s, a later page-3 read 1.5 s).
    Too many small inconsistencies to patch one at a time: run an **ultracode
    pass** over this area — enumerate every number the tab shows
    (`count`/`total`/`stored`/`rows`/`pages`/`ended`/`tabOwned`/`filteredCount`),
    map each to its source, propose one coherent rule for the footer and both
    pager limits, and cover it with tests before touching the code. Verify
    against performer 469 on :9998 (JavStash: 1,678 source rows, 49 owned,
    ~24–256 reachable rows as pages are read), using cache-only reads where
    possible and a bounded number of JavStash page reads.

## Entities

- **One source, several ids: check every place that assumes one.** Stash
  allows a record to carry more than one `{endpoint, stash_id}` link, and both
  sides of this plugin assume one per source in places: the ownership key is
  `<endpoint>:<box scene id>` (a single `stash_key` per scene row), an
  `entity_states` row is keyed by one `box_id` per entity, and the import
  writes one link. Merged performers, a scene linked twice, or a local record
  whose id on that source was migrated are the cases to test.

  The questions to answer, each with a fixture: does `owned` report a scene
  linked by any of its ids; does an entity with two ids on one source get both
  into `entity_states` (so ignoring it hides the scenes under either id); does
  the picker's "in library" mark it when only the second id matches; does the
  catalog dedupe two rows that resolve to the same library record; and does
  `Sync`/`Scan` keep both links when it writes. The library-membership query
  (`services/library.py`) already collects every link, which suggests the rest
  should follow it rather than the other way round.

25. **Importing an entity into the library** — needed before a box-only
    performer, studio or tag can be ignored (the state lives on the local
    record, #10). The plugin issues no create mutation today. The work: a create
    with its `stash_ids` link, name and image; dedupe against an entity that
    already exists under another source; what to copy; what to do when the
    source is unreachable; and an "import and ignore" action on the box-only
    entity's page.

## Downloaders

- **Per-push and per-provider options.** The push currently sends only the
  magnet/`.torrent` URL and an optional save path; both providers accept more
  that a reader will want: a category (qBittorrent's `category`, Transmission's
  `labels` on 4.x), whether the torrent starts immediately (`paused`), a
  default save path, and the provider's own extras (`sequentialDownload`,
  first/last-piece priority). Shape: one options object through
  `downloader.push` (`savepath`, `category`, `paused`), per-provider defaults
  in the downloader section (the selected type's rows), and a per-push
  override in the result row if the defaults are not enough. Transmission 3.x
  has no labels, so the category row has to say so (the `session-get` answer
  carries `rpc-version`). Open: one shared "start paused" default or one per
  provider; whether a category is required when the downloader has categories;
  and whether a missing category/label is created or only existing ones are
  offered.

- **From push to library: progress, then a scan and the box link.** The big
  one, raised 2026-11-13: after a push the reader should see the live state,
  and a completed download should end up in the library with its stash-box
  link, automatically. Three stages, each useful on its own:
  1. **Ledger and progress.** The push is fire-and-forget today
     (`downloader.push` returns nothing and nothing is stored). Record
     (scene key, provider, source, save path, torrent id/hash, added_at).
     The **resident heartbeat polls, not the browser**: the existing detached
     daemon (`backend/daemon.py`, started by `sync.daemon`) already lives
     between plugin calls and is the only thing alive with the browser
     closed — the same reason it dispatches `Sync`. It queries each provider
     once per tick for the tracked hashes — qBittorrent
     `torrents/info?hashes=` (`progress`, `dlspeed`, `eta`, `state`,
     `content_path`), Transmission `torrent-get` (`percentDone`,
     `rateDownload`, `eta`, `downloadDir`) — and writes the ledger. Tick
     cadence is its own, not Sync's 300 s: **3–5 s while a row is
     `downloading`, 15–30 s while one waits for its scan, 60 s+ when idle**;
     a tick is one batched request per provider plus a local write, and it
     never runs the long work itself (stage 2 is dispatched as a Stash task,
     so the tick cannot grow). Provider errors back off exponentially and
     record the time.
     The UI never talks to a downloader: it reads the local ledger every
     2–3 s while visible (a tiny SQLite read, not an op that queries a
     provider), and extrapolates between reads with `dlspeed` (`progress +
     speed × elapsed / total`) so the bar moves every second while the tick
     stays coarse. Each row carries `checked_at`, so a stale answer reads as
     "checked 8 s ago", never as live. Surface it in the scene dialog first
     (one row, like the trailer's), then on the card (joined into the catalog
     projection, not a second call).
     The gap: qBittorrent before 5.3 answers "Ok." with no torrent id; a
     magnet's `btih` can be parsed, a `.torrent` URL cannot, so either pass
     the release name to the push and match by name+added window, or keep
     "unknown" rows honest.
  2. **Completed → scan → link, on a button first.** When the torrent is
     `done`, call Stash's `metadataScan` with the download's path (the
     content_path, not the whole library), poll `findJob`, read the scenes
     under that path, pick the main file and append the box link with
     `sceneUpdate(stash_ids: …)`. Selecting the main file among ads and
     extras: the box row's duration against the scanned file's (± a few
     seconds or a couple of percent) and the code in the file or torrent
     name; anything else in the folder is reported as extra, never deleted.
     If it does not verify, stop at "downloaded, needs a look" rather than
     write.
  3. **Automatic.** The same chain triggered by the completion, with retry,
     several downloads at once, a per-step status, and undo. 1–1.5 weeks in
     all, most of it edge cases and tests, not the happy path.
  **Where this stops.** The chain is the one Whisparr and MoviePilot already
  run (watch → search → push → import), but this plugin is a launcher and a
  finisher, not a library manager. Stash owns scanning, identification and
  naming; a second manager on top would duplicate it and fight it. Two
  consequences stay firm: the pipeline covers **only downloads the plugin
  pushed** — that is where the torrent-to-box-scene mapping is exact, and why
  it does not need filename/code recognition to link; a torrent added to the
  client by hand is out of scope until someone asks for the MoviePilot-style
  identify step. Out of scope as well: quality profiles, upgrades (洗版),
  hard links and seeding, media-server integration. Worth borrowing later if
  the automation grows: subscription semantics with a few simple filters
  (date, studio, tag) rather than quality tiers; notifications from the
  daemon (Telegram/ntfy) instead of a toast that needs the page open; and a
  visible queue (pending / downloading / done / imported) — which is the
  ledger in stage 1.
  Policy this needs before it is built: writing to the library (a scene's
  `stash_ids`) is a step past the plugin's "read the library, write only our
  own custom fields" rule, so — append only (never replace another endpoint's
  link), a setting that is off by default, a log of what was changed and an
  undo that removes only the link we added. Prerequisites to check: Stash must
  be able to read the downloader's save path (same host or a shared mount,
  otherwise the pipeline cannot work), and `metadataScan`'s job must be
  observable (`findJob`) for the next step to wait on.

- **Downloader → Stash path mapping (added 2026-11-13, mostly done).** The
  downloader and Stash usually run in separate containers, so one NAS folder
  can carry different names on each side (`/downloads` vs `/download`), and
  the import scans a path Stash cannot see. Shipped: a per-provider prefix
  pair (the row's provider, not the selected one), a Stash-side folder picker
  over Stash's own `directory` query, and a marker-file probe — write
  `sdl-probe-<id>.txt` into the picked folder, ask qBittorrent for
  `getDirectoryContent` on its save path, save the pair when the marker comes
  back. Remaining gaps:
  - **Read-only download folder on Stash's side.** The marker cannot be
    written, so the probe cannot run. A list comparison against the client's
    directory was considered and rejected as confusing; a probe torrent with
    a web seed was considered too — it works with a read-only Stash mount,
    but it needs an HTTP source the client can reach and would put the Stash
    API key into a `.torrent`.
  - **Transmission has no directory listing**, so its pair is entered by
    hand; no automatic verification until it grows one.
  - qBittorrent before 4.3 (and some reverse proxies) lack
    `getDirectoryContent`; the probe reports it as unreachable.
  - **One mapping per provider is enough for now (2026-11-14).** A downloader
    can be configured with several save paths, and a category (qBittorrent)
    or label (Transmission) can carry a path of its own. The mapping is a
    single `(from, to)` pair per provider, so the day the push starts sending
    a category, two downloads from the same provider can land in folders one
    pair cannot describe. The shape to grow into: key the pair by the save
    path or by category/label and resolve it from the ledger row, which
    already records `save_path`. Parked until the push actually sends one.
  - **A probe torrent cannot replace the marker (tried 2026-11-14).** Making
    the probe provider-neutral by adding a torrent with one empty file was
    built and tested against a live qBittorrent: libtorrent rejects a
    zero-length torrent outright (`torrents/add` answers 415, "not a valid
    torrent file", with either an empty `pieces` or a placeholder one), and a
    one-byte torrent is accepted but its file is never created without data
    to fetch (`stalledDL`, progress 0; `skip_checking` changes nothing). A
    probe torrent would need a web seed (BEP19) pointing at an HTTP URL the
    *downloader* can reach — a new and fragile setting, because Stash's
    in-container address is not necessarily reachable from the client. So the
    marker stays qBittorrent-only and Transmission keeps "connect without the
    test".

## Integrations and security

- **Minification: a release switch, not a dev default.** SortableJS adds
  ~128 KB, but `minify` is an **output** option in esbuild (it rewrites the
  whole dependency graph into one file), so the choice is for the bundle, not
  for one dependency. Measured 2026-11-13 with the build's own flags
  (es2019, iife, one output): 939,977 B now (gzip 197,283) → 675,429 B with
  whitespace+syntax only → **516,043 B with `minify: true`** (gzip 142,863)
  → 541,285 B with `minify: true` + `keepNames`. So ~424 KB, not 128 KB.
  What it does and does not touch: unit tests run on the sources (vitest),
  the artifact test only requires the bundle to parse (`new Function`) and
  the naming-residue tests match string literals, which survive — but the
  built bundle is exactly what a dev-install loads, and minifying it costs
  function names and line numbers for devtools breakpoints and stacks
  (`keepNames` restores the names only). Plan: `build.mjs` takes a flag
  (`SDL_MINIFY=1`), the dev loop keeps the readable output, the publish step
  builds with it, and CI (or the pre-publish run) builds minified once and
  runs the artifact tests plus an E2E smoke — so a minify-only break is not
  first seen by an installer. CSS is a separate output; Python is untouched.

## Media scrapers (shots and trailers)

- **A chain that finds nothing must say so.** With scraper rules configured,
  a scene whose shots come back empty looks exactly like one nobody tried: no
  badge, no toast, nothing. The reader cannot tell "the rules matched the page
  and found no gallery" from "no rule matched" from "the request failed". Open
  of the shot fetch should end in a toast when a chain exists and the result is
  empty — naming the rule that matched, or saying that none did — rather than
  leaving the card silent.

- **Say why a link test failed.** The scraper chain's per-rule test reports
  "不可访问" with no reason: a 403 from a site that wants a cookie, a DNS
  failure, a timeout and a wrong URL all read the same. The error the probe
  already has (status, exception text) should hang on the badge as a tooltip,
  the way a failed download row explains itself. That turns the settings page
  from "try the URL again and guess" into something the reader can act on —
  and it is where most of the per-site notes in this section end up.

The first cut landed 2026-11-12: rules are YAML under `scrapers/`, compiled
to JSON by the build; the backend engine (`services/scrapers.py`) matches a
scene link, fetches named requests (`http` or the data18 transport), extracts
JSON paths or HTML regexes, and post-processes (replace / unique / limit).
Built-ins: r18.dev (shots + DMM preview), data18.com (shots + the two-step
trailer) and Kink.com (gallery JSON + JSON-LD preview; the privacy gate is
the `age_gate_accepted` cookie Stash's own scraper seeds). A rule's
`order` is the global order; a `cache: always` rule says the browser cannot
load its media and localizes it through the image cache, and the same rule's
`shots.hosts`/`shots.headers` tell the cache which URLs it owns and what a
Referer-protected host needs (data18's `dt18.com`). The backend probe
(`probe.backend`) skips a rule that cannot answer; no Python dependency is
needed at runtime. `shots.fetch` answers with the rule's `cache` policy and
the effective `route`: the `shotsRoute` setting picks `prefer-direct`
(default), `prefer-cache`, `direct` or `cache`. In the direct-first auto case
the page probes the host once, remembers the answer for a day in this
browser's localStorage, and asks `shots.cache` for the gallery when it cannot
load it; a cache-first auto gallery is downloaded by the backend, and a failed
download leaves the source URL behind with `route: auto` so the probe is the
fallback. `direct` never writes the shot pool and skips an `always` rule
(data18's Referer-only CDN). The settings page lists the chain with those
verdicts, a HEAD from the Stash host to every media host (the backend's own
route), and a button that reruns both. The backend answers live in the plugin settings
(`scraperBackend`), one per host with the time it was taken; a host is tested
only when it has no answer, or when the button forces every host. The check is image-only: Stash's page CSP
keeps `connect-src` at `'self'` and `media-src` at `blob:`/`'self'`, so an
external preview can neither be fetched nor played from the page. A trailer
therefore has no `cache` field at all: it is always downloaded by the backend,
and data18's host also needs a Referer a `<video>` could not send.

Remaining:

- **Route names say who fetches, and a cached file should win.** Raised
  2026-11-13: "direct" and "cache" read as *where the bytes come from*, but
  they mean *who fetches* — the browser directly, or the Stash host pulling
  it into the shot pool. The consequence is that with `prefer-direct` and a
  file already in the pool, `fetch` returns the source URL without looking
  at the pool (`_local_urls` is gated on `_needs_cache`): the cached copy
  only serves as the fallback when the browser probe fails, and otherwise
  sits there counting against the budget until LRU drops it. Proposed: in an
  auto route, consult the pool first — a `status='ok'` row whose file exists
  answers with the plugin asset (touching `accessed_at`), and only a miss
  falls back to the direct/cache preference. Decide before building: what
  the returned `route` is when the file was a hit (the settings chain column
  currently derives "browser direct / server cache" from policy, verdict and
  route, and would have to say "cache" for a hit); whether the browser probe
  still runs at all when the file exists; what a pooled hit does to the
  `shotsRoute: direct` promise ("direct never writes the shot cache" — a
  read-only hit writes nothing, but the label already says "cache"); and
  whether the reader gets a fifth option ("use the cache when it has it")
  instead of changing what `prefer-direct` means.
- **Custom rule editing.** The chain's order and per-rule disable landed
  2026-11-12: SortableJS reorders the rows, a switch disables one, and the
  `scraperChain` plugin setting (`{order, disabled}`) is read by every
  backend process before matching, so the reader's order decides which rule
  answers first and a disabled rule is not tried. What remains is adding and
  editing rules: a YAML editor with validation, user rules alongside the
  built-ins, and a version so an update does not overwrite a reader's edit.
- **XPath extractor.** `html.xpath` with a lazily imported lxml; the built-ins
  use regex today.
- **Script step.** A Python escape hatch for the cases the declarative fields
  cannot express (data18's old constructed-URL fallback was dropped rather
  than scripted; add the mechanism when a real rule needs it).

- **data18 search for scenes without a data18 link.** A fair share of the
  library's scenes exist on data18 while their stash-box record carries no
  data18 URL, so the rule never matches and the scene keeps no shots. Idea
  (raised 2026-11-13): when no data18 link exists, search data18 by the
  scene's title, take the first result, and scrape it when the title is close
  enough. What the work involves: `find()` receives links only, so the
  dialog's scene title (and release date, and maybe the studio) would have to
  reach the engine; the rule format gains a `search` block (a URL template
  with the query, an extraction for result links, and the title/date to
  compare); the candidate link is confirmed by a normalised title comparison
  (lowercase, punctuation stripped, token overlap or Levenshtein above a
  threshold) and, when both sides have one, a release date within a few days.
  Cache the resolved URL on the scene row with its time (one search per
  scene, and a negative result that is not retried every open), and keep the
  box's own links as the source of truth — a search hit is a fallback, never
  a rewrite. Risks to decide before building: a title collision picking the
  wrong scene (the threshold and whether the dialog shows which data18 page
  was used), JAV titles on the box vs data18's English titles (the reason a
  plain equality test would fail and the reason to weigh token overlap over
  edit distance), the extra requests per scene (search + page; the data18
  rate limit), and whether the reader can opt out or pin a URL by hand.
- **MGStage (shots and trailers).** A JAV storefront like DMM; a scene's link
  is `https://www.mgstage.com/product/product_detail/<code>/`. Measured
  2026-11-12: 1 of 300 stored JavStash rows carried an mgstage link, and that
  row also carried r18, so the first question is what it buys — a fallback for
  an r18 gallery that is empty or missing, or the only source for titles r18
  does not index. Reachability is the blocker: CloudFront answers **403** for
  the product page from the dev machine even with a browser user agent, a
  referer and the age cookie, so check the NAS's egress and decide the route (a
  proxy, or leaving the fetch to the browser) before writing a
  parser. The page's own sample view and `image.mgstage.com` host are the
  expected places for the stills and the preview mp4, but their current shape
  is unverified behind the 403. Once reachable: a shots rule and a trailer
  source, with the host's Referer declared in `shots.headers` (the data18
  case), and a cap on what the rule is allowed to infer (probe numbered
  stills rather than guess a count).

## Infrastructure

- **A refresh sometimes comes back in English — native UI included.** Reported
  as common enough to be a pattern: after a reload, both this plugin's text and
  Stash's own labels can land in English until the next navigation. Because
  Stash's own strings are affected, the first suspect is Stash's locale
  plumbing (the language is read from the stored setting through a request the
  SPA makes after mount), not the plugin's catalogs. But the plugin installs an
  intl bridge by patching the app root and reading `useIntl` there, and its
  catalogs fall back to `en-GB` while the locale is unknown — so the bridge is
  worth checking for a first frame that renders before the locale arrives, or
  for a patch that runs before Stash's own provider is in place.

  To settle it: load the page with the network log open and see whether the
  `configuration` query (or whatever carries `interface.language`) answers
  before or after the first paint; then repeat with the plugin disabled. If
  plugin-off still shows English, it is upstream and worth reporting there.

- **Transient SSL EOF from a source surfaces as "未知错误".** Entering a feed
  for the first time, or refreshing one, sometimes ends the whole page with
  `BoxError: [SSL: UNEXPECTED_EOF_WHILE_READING] EOF occurred in violation of
  protocol` under `runPluginOperation`; asking again usually works. The error
  is a dropped connection mid-read from the stash-box, so it is transient by
  nature and the plugin treats it as fatal.

  Two things to settle: **retry** — a source request that fails with a
  connection-level error (SSL EOF, reset, timeout) should be tried again once
  or twice with the existing backoff before the read is reported as failed; and
  **presentation** — the raw `BoxError` reaches the reader as "未知错误", which
  says nothing. The message should name the source and the fact that it did
  not answer. Worth reproducing first with the request log (`stats.box` has the
  per-source history) to see whether it clusters on the first request after an
  idle period.

- **No auto-refresh after Sync (decided 2026-11-11).** An open Discover page
  keeps the list the reader is on; a browser reload is the refresh, and the
  per-list toolbar note carries freshness. The `sdl:catalog-synced` event had
  no dispatcher and was removed with its listener. A forced re-read, if added,
  belongs to each list's toolbar (#27).

- **Python type hints (measured 2026-11-13: not now).** mypy 2.4 finds 2 things
  on the backend by default and 36 with `--check-untyped-defs`; of those, 21
  are "annotate this empty list/dict", 11 are dynamic-call false positives
  (`Popen(**kwargs)`, `int(x)` inside try/except) and one is the `OPS`
  dispatch table's union of handler signatures — none was a bug. Everything
  that crosses a boundary here is a dict or a tuple (payloads, YAML rules,
  GraphQL bodies, SQLite rows), so hints without TypedDicts would only say
  `dict[str, Any]`; and mypy 2.4 no longer supports Python 3.9, the ruff
  target. Ruff covers the cheap mistakes in the meantime. The narrow version,
  if a payload shape ever mismatches the page: TypedDict for
  `backend/protocol.py` and the rule object in `services/scrapers.py`, mypy on
  `backend/ops` only with `disallow_untyped_defs`, and the target moved to
  3.10 (or an older mypy pinned).
- **Media cache: delete the v34/v35 migrations once the live catalog
  upgrades.** The split (shot_files, the trailer status/error pair, the two
  budgets and `stats.media`) landed 2026-11-12; v35 added
  `trailer_files.total_bytes` for the download progress the next day. When the
  live catalog has upgraded, remove `_migrate_v34` and `_migrate_v35`, raise the
  minimum schema version, and make sure nothing still reads the old mixed
  `image_files` shape. The migrations are the only pieces that know about the
  old layouts.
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
- **Trailer cache lifecycle.** Both previews are `cache: always`: Stash's page
  CSP sets `media-src blob: 'self'`, so an external `<video>` cannot play in
  the page at all, and data18's CDN additionally wants a Referer the browser
  cannot send. A streaming proxy is not an option: Stash's plugin routes are
  static only (`internal/api/routes_plugin.go` serves `assets/` through
  `http.FileServer`), and a Python plugin cannot register an HTTP endpoint.
  Since 2026-11-13 the download is the `Trailer` task: `trailer.ensure` is a
  lookup (`ok`/`downloading`/`ready`/`error`), the task writes progress rows
  and Stash's stderr markers, and the carousel polls. Two facts checked on the
  test instance on 2026-11-12: Stash's asset route answers a Range request
  (206), so seeking works; and it is **not** anonymous — a request without the
  session or the API key gets 401, so the plugin's assets are no more open
  than Stash itself. Two facts settled by the 2026-11-13 installs: a **plugin
  update keeps the directory** (it unpacks over it — the shot pool, the
  trailer files, the image cache and `data/sdl.sqlite3` all survived a dozen
  reinstalls); an **uninstall deletes the package directory**, so `data/`
  (decisions, catalog, mirrors, request log) and every cache file go with it —
  the entity states survive, being Stash custom fields (see the backup entry
  below). Still open: what a cancelled job should do to its `downloading` row
  (today it is trusted until the ten-minute TTL expires).
- **Fill: a page the store does not have yet.** Raised 2026-11-13 after
  measuring the live instance: a box page request is not cheap — `queryScenes`
  averaged **3.85 s** (24 calls) and `queryScenes.count` **3.0 s** (7 calls) in
  the log window — and today `catalog.stream` fetches the missing page inside
  the synchronous op, so the reader waits that long with no progress and no way
  to stop. Shape proposed: the read answers from the store only, with a state
  (`complete` / `fetching` / `failed`) beside the rows; a `Fill` task
  (endpoint, key, kind, pages needed, target) fetches what is missing, upserts
  it and is cancellable (`stopJob`); the view repaints when the rows land. The
  detail to settle first:
  - **No progress bar.** One request is 0 → 1; the state and a spinner are the
    UI, with the sentence saying the source is being read. A deep page can
    need several pages (`need = ceil((offset + limit) / PAGE)`), shown as an
    "x/y pages" text rather than a bar.
  - **Dedupe.** Ops are separate processes, so "one fill per (list, page)" needs
    a row (job id, started, TTL) the way the trailer's `downloading` record
    works; two readers on the same page must not fetch it twice.
  - **Failure is not emptiness.** A failed fill shows "could not read this
    page" with a retry in the list area; a pending fill must never read as "no
    results". The pager's reach (already derived from stored rows, #29) grows
    as pages land — stepping forward stays allowed rather than waiting on the
    count.
  - **Queue relation.** Stash's jobs may run per plugin in order; a fill must
    not sit in front of a trailer/scan for long, so keep one fill to a page or
    two, and confirm the queue's parallelism before relying on it.
  - **Polling.** Poll only while a fill is in flight (the call that enqueued it
    or a read that said `fetching`), back off 300 ms → 2 s, cap the watch at
    ~10 s, and stop on done/failed; an idle page polls nothing. Each poll is a
    Python process (~100 ms), so a constant 1 Hz poll per tab would cost about
    a tenth of a core — bounded polling costs a handful of processes per fill.
    Better if it is ever needed for Sync/Scan too: Stash exposes
    `jobsSubscribe` (`JobStatusUpdate` over the websocket); a bridge mounted in
    Stash's tree (the toast and lightbox seam) would remove polling entirely.
  - **Interim.** Without the task, give the synchronous fetch a hard timeout
    and a retry entry in the list area — still a 4 s wait, but honest about
    failure.
  The read stays interactive and local; the task wraps the side effect (the
  store write), not the page turn.
- **Should every request go through Stash?** Open question (asked
  2026-11-13): today three routes exist — the browser loads images straight
  from the source (and answers the per-host "browser direct" check), the
  backend fetches pages, galleries, trailers and icons, and GraphQL goes to
  the box hosts from both sides. A single route through the Stash host would
  remove the per-reader differences (the browser check, the proxy-only
  reader, the CSP split), give one cache and one request log, and let the
  server's headers (Referer, cookies) apply everywhere. What it costs: every
  image would cross the Stash host (bandwidth and CPU on the NAS, no browser
  or CDN caching, an op round trip per file), and the plugin cannot open an
  HTTP endpoint — routes are static `assets/` only — so media would still be
  a copy on disk rather than a stream, unless a task/download step is added
  for every fetch. Also weigh the latency the browser's parallel requests
  hide. Decide before more features lean on the browser path; the answer
  changes `scraper-network`, the shot route and the settings chain UI.
- **Removing the plugin's own fields (a real uninstall).** The
  subscribed/ignored state lives in Stash's library as the custom field
  `plugin.stashDiscoverLite.state` on performers, studios and tags; removing
  the plugin leaves it behind for ever. Reference: mangaTools' clear-fields
  feature (`mangaTools/src/settings/clear-fields.tsx` and its manifest task) —
  one settings row that opens a dialog shaped like Stash's "clean generated
  files": a switch per field, a dry run, a destructive footer button; the row
  *queues a task* rather than mutating from the page, so progress and the log
  live in Settings → Tasks and the work survives closing the page. For this
  plugin: one field, so the dialog is a confirm with the kind counts and a dry
  run; a `ClearFields` task (`mode: task`) that counts first, then clears via
  Stash's bulk update or per-entity updates (`custom_fields.partial` with the
  key set to null), batched, with stderr progress; the args as strings
  (`fields=all`, `dryRun=true|false`) so a run from the Tasks page and one from
  the settings row read the same code; four locales; and a line in the
  settings hint saying to clear before uninstalling. Decide: whether an
  empty-string value is cleared too, the batch size for a large library, and
  what the entity pages show afterwards (the mirror rebuilds to empty, which
  is the point).
- **Backing up the plugin's data.** `data/sdl.sqlite3` is the only copy of the
  decisions and the catalog; uninstalling the plugin deletes it (the entity
  states are Stash custom fields and survive; the plugin settings live in
  `configuration.plugins`, not in the file). A backup must be **data, not
  cache**: strip the three cache ledgers (`image_files`, `shot_files`,
  `trailer_files` — their files are under `assets/cache/…` and are not in the
  backup), and probably the operational tables too (`box_requests`, the sync
  state/summary), which are rebuildable. "Misread" is the risk to design
  against: a restored copy must never claim files it does not have (a ledger
  row whose file is missing is dropped by `lookup`, but the stats card would
  still count it until reconcile) and a reader must not mistake the file for a
  full cache backup — name it and mark it (a `meta` row or a manifest beside
  it: schema version, what is included, the date). Shape: an op `db.backup`
  (`VACUUM INTO` a temp copy, delete the excluded tables, write
  `data/backup-<date>.sqlite3`) plus a settings row that creates it and says
  where it landed; decide whether it is fetched through the plugin's asset
  route (static `assets/` only, behind Stash's auth) or copied from the host.
  Restore is the next question: replace the file (simplest — refuse a newer
  schema, and decide what happens to the target's caches, which the stripped
  backup does not touch) or merge (upsert the decisions and the catalog). The
  settings are not in the file and carry credentials, so a settings export is
  a separate decision.
- **Explaining freshness to readers (to write).** A short page (README section
  or a settings help block) covering: the twelve-hour number (the head's last
  confirmation, not the sync's clock); the two numbers (fetched rows vs the
  reach `1-40 of 200`); why a list stops early and what Scan does; where new
  releases come from. Decide the surface first.
- **Tooltips are a desktop-only enhancement (2026-11-14).** The control
  hints go through `src/ui/tip.tsx`: where `(hover: hover) and (pointer:
  fine)` matches it renders `OverlayTrigger` + `Tooltip`, and everywhere else
  — touch, and the test DOM, which has no `matchMedia` — it falls back to the
  plain `title`. Neither a tooltip nor `title` is reachable on touch (iOS
  never focuses a tapped button; Android shows the tooltip with no hover-out),
  so every converted control also carries an `aria-label`, which is what a
  screen reader uses. The `title` attributes left are data previews (a
  truncated row title, a table cell's full text) and component props (a tab
  or section heading), not hints.

## Publishing (parked)

The source is pushed and renamed (`ravenddddd/stashDiscoverLite`, 2026-11-13,
which is what the workflow's directory name and the plugin ID need to agree),
but the plugin is not in the distribution index. What remains: add the source
to `SOURCES` in `stash-plugin-repo/.github/workflows/publish.yml`, and decide
how the workflow reads the private repository (make it public, or give the
clone a token). Decided 2026-11-09: not yet.
