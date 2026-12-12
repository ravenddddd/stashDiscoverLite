# Tab UI parity

> **Historical.** This is the plan as it stood on 2026-11-06, before the
> pieces were built. Some paths below (`src/data/native-scene.ts`,
> `src/native/SceneCard.tsx`, `src/native/nav.ts`, `src/native/TagLink.tsx`)
> were superseded by the React card in `src/ui/cards/` and the copied rows;
> the live rules for `src/native` are in `doc/stashDiscoverLite/native.md`,
> with the copy audit beside it in `native-audit.md`. Keep this for the
> decisions, not as a map of the tree.

Goal: the plugin's Discover tab should look and behave like Stash's own list
page. The data is ours (the catalog); the layout is native's.

Decided 2026-11-06.

## How we copy

**Copy the native source into `src/native/` and feed it our data.**

Decided 2026-11-06: the repository is now AGPL-3.0 (see `LICENSE`,
`LICENSES/MIT.txt`, `NOTICE`), so Stash's component code can be copied verbatim.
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
| View options | `ZoomSlider` | done | zoom slider; the tab is grid-only |
| Result index | `List/Pagination` (`PaginationIndex`) | done | `1-1 of N` above the grid |
| Pager | `List/Pagination` (`Pagination`, `PageCount`) | done | sticky bottom, « ‹ n › », page-count dropdown and jump input open upwards |
| Scene card | `Scenes/SceneCard` (+ Image/Overlays/Details/Popovers) | done | React card; native classes checked against the audit and by hand |
| Card hover | `Shared/HoverPopover`, `PopoverCountButton`, `PerformerPopoverButton` | done | body-portalled Overlay/Popover, 200ms delays |
| Tag link | `Shared/TagLink` | partial | native Badge markup; no link target yet because catalog rows store tag names only |
| List table | `List/ListTable` + scene columns | removed | the tab is grid-only; the discover page keeps its legacy table |
| Selection bar | `ListOperationButtons` | done | React bar inside the toolbar |
| Filter sidebar | `List/ListFilter`, `FilterTags`, `SavedFilterList` | pending | largest piece; needs a local filter model |
| Scene dialog | `Scenes/SceneDetails`… | done | React throughout: frame, carousel, details block, search panel; native modal/header/footer classes |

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

- The catalog sync has no UI entry (console only) since the status bar went.
- The one compact notice strip above the grid (catalog-read failure, and the
  ignored toggle when rows are hidden). Everything else is the native empty
  state: an entity the catalog does not cover shows "0-0 of 0", exactly like
  a native empty result.
- The catalog data path and the shadow-catalog concepts. The tab makes no
  stash-box request except the scene-detail fetch when the dialog opens.

## Order

Deferred work and what unblocks it is kept outside this repository, in the
maintainer's planning notes.

1. Decide the sidebar's scope: a small catalog filter bar, or a faithful
   `ListFilterModel` port (much larger).
2. Re-check every surface against the native DOM by hand; the seeded E2E
   suite that used to pin it was retired 2026-12-11.

## Next: the SceneCard copy

Everything the copy needs is in place:

- `src/data/native-scene.ts` (`toNativeScene`) maps a catalog row to the Scene
  shape the card reads, including `paths.screenshot`.
- tags carry `{id, name}`; performers carry `{id, name, image}`.
- `src/native/nav.ts` builds the native `/scenes?c=…` links.
- `src/native/TagLink.tsx` provides `TagLink` / `PerformerLink`.
- `src/native/stash.ts` provides the React/Bootstrap/Intl/FontAwesome seam.

Copy order (each file keeps its upstream header and only import-level
adaptations):

1. `Scenes/SceneCard.tsx` → `src/native/SceneCard.tsx`
   - `SceneCard` plus `SceneCardImage`, `SceneCardOverlays`,
     `SceneCardSpecs`, `SceneCardDetails`, `SceneCardPopovers`.
   - Feed `toNativeScene(entry.item)`; keep the plugin cover fallback in
     `SceneCardImage` until native image paths are stored.
   - `useConfigurationContext` is not available: replace the preview-type read
     with the plugin's default and note it in the file header.
2. Replace `src/features/discover-tab/ui/scene-card.tsx`'s hand-written shell with the native card;
   keep the grid, the claim of `__sdlItem`, and the click/selection handlers.
3. ~~Keep the pinned E2E (`tests/e2e/specs/scene-card-structure.spec.ts`) as the
   guard; extend it for the native image and popovers.~~ Retired 2026-12-11
   with the seeded E2E suite; only the read-only plugin-load smoke remains.

Known deviations to record in the copied file: no router context (anchors),
no `TagPopover` (no tag detail in the catalog), no Apollo/GQL model (local
types).
