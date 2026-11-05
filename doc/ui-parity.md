# Tab UI parity

Goal: the plugin's Discover tab should look and behave like Stash's own list
page. The data is ours (the catalog); the layout is native's.

Decided 2026-11-06.

## How we copy

**Copy the native source into `src/native/` and feed it our data.**

Decided 2026-11-06: the repository is now AGPL-3.0 (see `LICENSE`,
`LICENSE-MIT`, `NOTICE`), so Stash's component code can be copied verbatim.
Files keep their upstream path/revision header; changes are limited to import
paths and small shims. The pieces use Stash's *exposed* libraries:

```
PluginApi.React / ReactDOMClient
PluginApi.libraries.Bootstrap        react-bootstrap (Overlay, Popover, Badge…)
PluginApi.libraries.FontAwesome*     icons
PluginApi.libraries.ReactRouterDOM   available, but see the router caveat
PluginApi.libraries.Intl
```

## Component inventory

"done" below means the surface is a local port at native parity; as each copied
component lands it moves into `src/native/` and the hand-written port goes.

| Area | Native reference | Status | Notes |
|---|---|---|---|
| Filter toolbar | `List/FilteredListToolbar`, `ListFilter`, `SortBySelect` | done | search with IME/debounce, date sort, page size, selection entry, refresh |
| View options | `List/ListViewOptions`, `ZoomSlider` | done | grid/list buttons, zoom slider |
| Result index | `List/Pagination` (`PaginationIndex`) | done | `1-1 of N` above the grid |
| Pager | `List/Pagination` (`Pagination`, `PageCount`) | done | sticky bottom, « ‹ n › », page-count dropdown and jump input open upwards |
| Scene card | `Scenes/SceneCard` (+ Image/Overlays/Details/Popovers) | done | React card; native classes pinned by an E2E spec |
| Card hover | `Shared/HoverPopover`, `PopoverCountButton`, `PerformerPopoverButton` | done | body-portalled Overlay/Popover, 200ms delays |
| Tag link | `Shared/TagLink` | partial | native Badge markup; no link target yet because catalog rows store tag names only |
| List table | `List/ListTable` + scene columns | pending | list mode still DOM |
| Selection bar | `ListOperationButtons` | partial | DOM bar bridged into a React slot |
| Filter sidebar | `List/ListFilter`, `FilterTags`, `SavedFilterList` | pending | largest piece; needs a local filter model |
| Scene modal | `Scenes/SceneDetails`… | pending | still DOM |

## Constraints found so far

- **No internal components through PluginApi.** It exposes libraries, not
  `SceneCard`, `TagLink`, `ListFilter` and friends. Every piece is a local port.
- **Router context is absent.** Plugin roots are created with `createRoot`
  outside Stash's router; a react-router `<Link>` throws `Invariant failed`.
  Popover links are plain `<a href>` with the native classes; navigation is a
  full page load.
- **The filter model is Stash-specific.** `ListFilterModel` and the filter
  contexts are not exposed; a sidebar of equivalent filters has to be built on
  our own state (performer/studio/date/code/owned), or limited to what the
  catalog can answer.
- **Tag ids are not stored.** `catalog.upsert` keeps tag names only, so tag
  badges cannot link to `/scenes?tag=…` yet.

## Plugin-specific surfaces (keep, not native)

- The status bar and the catalog sync button.
- The fallback panels (no-box, no-ids, net-fail, empty, ignored) — Stash has no
  equivalent; they keep the `.sdr-panel` styling but are not a native component.
- The catalog data path and the shadow-catalog concepts.

## Order

1. List table (list mode) — last card surface.
2. Selection bar in React.
3. Decide the sidebar's scope: a small catalog filter bar, or a faithful
   `ListFilterModel` port (much larger).
4. Scene modal.
5. Re-check every surface against the native DOM with the pinned E2E.
