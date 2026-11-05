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
  modal-import.css scene modal, carousel, import dialogs, performer card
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

`legacy/discover.js` is still the standalone page: its own cache, its own
list mode, and the biggest CSS block. Migrating it unblocks the CSS split and
retires `SDR.buildSceneCard` / `SDR.buildSceneTable` / `SDR.layoutCardGrid`.

## Sync surface

The catalog sync is console-only (`SDR.catalogSync()`). A log/status system —
event store plus a page — is planned later; `src/lib/log.ts` is the seam to
build on. Until then a fresh install shows an empty tab until the command is
run.

## Scene modal and filter sidebar

The scene modal is still the DOM renderer; the filter sidebar was never
ported (it needs a `ListFilterModel` equivalent). Both are native-parity
items tracked in `doc/ui-parity.md`.

## Find/link flow

Removed with the live-query path: linking a performer from inside the tab is
gone. If it comes back, it belongs with the sync/log surface rather than the
tab, which now only reads the catalog.

## Small leftovers

- `src/ui/icons.ts` and a few `bits.ts` helpers are only used by the import
  dialog and the discover page; shrink when those move.
- `session.ts` still carries fields for the removed panels/find flow
  (`findOpen`, `editWatching`, `boxStatus`, …); prune once nothing reads them.
- `find.*` and `panel.*` message keys are unused since the tab was reduced to
  the catalog view.
