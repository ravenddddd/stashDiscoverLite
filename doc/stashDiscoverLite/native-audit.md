# Native UI audit

Audit of every file under `src/native/` against the Stash checkout in
`reference/stash`, revision `9e9ad972643320e737c711884f10e4285f0f3a88`
(2026-10-26).

- 57 copied files audited (the rules doc, `stash.ts` and `plugin-api.ts` are
  not copies).
- Each local file was compared with the upstream file named in its header.
- Findings marked **verified** were re-read in both trees during this audit;
  the rest come from the file-by-file pass and should be confirmed before a
  fix.

**Fixed since the audit:** commit `057c6505` addressed the Behaviour section
below (outside-click, keyboard activation, `disabled`, `fullWidth`,
LoadingIndicator reuse, DetailItem semantics, TagPage documentation, the age
line and the dead props); the Boundaries section followed (the accessors were
unified, `stash.ts`'s dead exports removed, and the remaining plugin additions
— the library cloud, the section memory, `pretitle`, the approximate-total
marker — recorded in their headers); and the filter dialog's header search and
term input no longer share one focus ref; the three entity pages' details
panels are separate copies (`PerformerDetailsPanel.tsx`,
`StudioDetailsPanel.tsx`, `TagDetailsPanel.tsx`), as upstream has them, and the
pages no longer list `index.scss` as a copied source. The file table reflects
the state at
audit time.

## The checklist

Every file under `src/native/` should satisfy all of these:

- [ ] **Path** mirrors upstream (`components/...`, `models/list-filter/...`,
      `utils/...`); a partial copy keeps a local name and says so.
- [ ] **Header**: `Copied from Stash, <path>` (or a `Copied from Stash:` list),
      the exact revision, and the licence line.
- [ ] **Body**: identical to upstream apart from the allowed adaptations.
- [ ] **Allowed adaptations** only:
      - imports from `native/stash` (exposed libraries) and the intl bridge;
      - `PatchComponent` identity shim;
      - plain prop typing (the plugin's React shim has no `FC` types);
      - removal of code the plugin never renders (recorded, not silent);
      - placement of a partial copy under the split rule.
- [ ] **Every difference is in the header's Adaptations note**, with the reason.
- [ ] **No plugin-only logic**: no plugin translation calls, no plugin UI
      markers, no feature state or storage. Those belong in `src/ui/` or
      `src/features/`, passed in as props.
- [ ] **No dead code or dead props**: an accepted prop must be read; a branch
      that no caller can reach is removed.
- [ ] **Splits stay coherent**: each partial copy names the upstream file it
      came from, and `native.md` lists it.

## Result

| Outcome | Count | Files |
|---|---|---|
| 1:1 (imports/types only) | 10 | `CountryLabel`, `AliasList`, `DoubleRangeInput`, `ModifierSelect`, `PageSizeSelector`, `ZoomSlider`, `DurationFilter`, `FilterButton`, `InputFilter`, `NumberFilter` |
| Adapted (behaviour changes, documented or not) | 40 | the rest of `components/`, the models, `utils/navigation` |
| Diverged (behaviour change that should be questioned) | 7 | `CountrySelect`, `DetailItem`, `DetailTitle`, `HeaderImage`, `StudioOverlay`, `Sidebar`, `TagPage` |

Every header carries the right `Copied from` path, revision and licence line;
the problems are mostly *unrecorded* adaptations and a few behaviour slips.

## File table

Legend: **Parity** – 1:1 / adapted / diverged / infra (not a copy);
**Docs** – whether the Adaptations note covers every real difference.

### Models and utils

| File | Upstream | Parity | Docs | Key finding |
|---|---|---|---|---|
| `models/list-filter/filter.ts` | `models/list-filter/filter.ts` | adapted | yes | `makeFilter`/`criteriaQueryParams` silently drop invalid criteria; upstream sends them. |
| `models/list-filter/filter-options.ts` | `models/list-filter/filter-options.ts` | adapted | yes | Sort/display lists removed as documented; upstream exports dropped. |
| `models/list-filter/types.ts` | `models/list-filter/types.ts` | adapted | partly | Plugin additions `ILabeledId.inLibrary`, `IGenderFilterValue` are not mentioned. |
| `models/list-filter/scenes.ts` | `models/list-filter/scenes.ts` | adapted | partly | Subset plus plugin criteria, but the order differs from upstream and the header claims it is Stash's order. |
| `models/list-filter/criteria/criterion.ts` | `criteria/criterion.ts` | adapted | partly | Studios gains `Excludes`; boolean input shape, number-option nullability, label plumbing and sfw removal are undocumented. |
| `utils/navigation.ts` | `utils/navigation.ts` | adapted | yes | Only `makePerformerScenesUrl` kept; the `{`/`}` escape differs from `makeQueryParameters()` (documented as "matches", loosely). |

### Shared components

| File | Upstream | Parity | Docs | Key finding |
|---|---|---|---|---|
| `Shared/ClearableInput.tsx` | `Shared/ClearableInput.tsx` | adapted | yes | Default export dropped; `aria-label` added. |
| `Shared/CollapseButton.tsx` | `Shared/CollapseButton.tsx` | adapted | partly | `ExpandCollapseButton` drops the upstream icon overrides. |
| `Shared/CountryFlag.tsx` | `Shared/CountryFlag.tsx` | adapted | yes | Extra `countryName` export; unknown code falls back to the code. |
| `Shared/CountryLabel.tsx` | `Shared/CountryLabel.tsx` | 1:1 | yes | — |
| `Shared/CountrySelect.tsx` | `Shared/CountrySelect.tsx` | diverged | partly | Uses base `react-select`, not `creatable`: free-text entry lost. Component currently unused. |
| `Shared/DateInput.tsx` | `Shared/DateInput.tsx` | adapted | partly | Drops `isTime` (documented) and `BulkUpdateDateInput` (not). |
| `Shared/DetailImage.tsx` | `Shared/DetailImage.tsx` | adapted | partly | Narrowed API (`className/src/alt`); spinner is the plugin's own (documented). |
| `Shared/DetailItem.tsx` | `Shared/DetailItem.tsx` | diverged | no | Renders `0` and `"Na"` where upstream hides them; `className/label/labelTitle/showEmpty` dropped. |
| `Shared/DetailsPage/AliasList.tsx` | `DetailsPage/AliasList.tsx` | 1:1 | yes | — |
| `Shared/DetailsPage/DetailTitle.tsx` | `DetailsPage/DetailTitle.tsx` | diverged | no | Adds plugin `pretitle`; drops upstream `disambiguation`. |
| `Shared/DetailsPage/HeaderImage.tsx` | `DetailsPage/HeaderImage.tsx` | diverged | no | Drops `encodingImage` and the LoadingIndicator branch. |
| `Shared/DoubleRangeInput.tsx` | `Shared/DoubleRangeInput.tsx` | 1:1 | yes | — |
| `Shared/DurationInput.tsx` | `Shared/DurationInput.tsx` | adapted | partly | Drops `allowNegative`. |
| `Shared/GridCard/GridCard.tsx` | `GridCard/GridCard.tsx` | adapted | partly | Selection/checkbox, progress, heatmap and move targets removed; width helpers moved to `ui/cards/card-width`; `elementRef` added. |
| `Shared/GridCard/StudioOverlay.tsx` | `GridCard/StudioOverlay.tsx` | diverged | partly | `disabled` is declared but never read (navigation still happens). |
| `Shared/HoverPopover.tsx` | `Shared/HoverPopover.tsx` | adapted | partly | `target` is declared but not used; `PopoverCard` removed. |
| `Shared/LoadingIndicator.tsx` | `Shared/LoadingIndicator.tsx` | adapted | partly | `card` prop / `card-based` class dropped. |
| `Shared/PopoverCountButton.tsx` | `Shared/PopoverCountButton.tsx` | adapted | partly | `showZero`, `Count`, plural titles and most link types dropped. |
| `Shared/Sidebar.tsx` | `Shared/Sidebar.tsx` | diverged | partly | Outside-click condition inverted; `sectionID` + `localStorage` persistence added here (plugin logic). |
| `Shared/StashIdPill.tsx` | `Shared/StashID.tsx` | adapted | partly | `StashIDsField` dropped; rename from `StashIDPill` not noted. |
| `Shared/TruncatedText.tsx` | `Shared/TruncatedText.tsx` | adapted | yes | `TruncatedInlineText` omitted as documented. |

### List and filters

| File | Upstream | Parity | Docs | Key finding |
|---|---|---|---|---|
| `List/CriterionEditor.tsx` | `List/CriterionEditor.tsx` | adapted | partly | `OptionCriterion` handled at the top level; `cloneDeep`→`clone()` unmentioned. |
| `List/EditFilterDialog.tsx` | `List/EditFilterDialog.tsx` | adapted | partly | Header describes a `Collapse` that does not exist; `entityResults`/`renderOptionMark`/`hiddenTypes` unmentioned; two inputs share one focus ref. |
| `List/FilterTags.tsx` | `List/FilterTags.tsx` | adapted | partly | Unsupported-criterion warning glyph dropped. |
| `List/ModifierSelect.tsx` | `List/ModifierSelect.tsx` | 1:1 | yes | Unused `<select>` variant removed. |
| `List/PageSizeSelector.tsx` | `List/ListFilter.tsx` | 1:1 | yes | Partial copy; `PatchComponent` shim. |
| `List/Pagination.tsx` | `List/Pagination.tsx` | adapted | partly | `PaginationIndex` gains plugin `totalIsApproximate`/`approximateTitle`/`rowCount`. |
| `List/SearchTermInput.tsx` | `List/ListFilter.tsx` | adapted | partly | No longer resets the page itself (host compensates); header cites a stale path. |
| `List/SortBySelect.tsx` | `List/SortBySelect.tsx` | adapted | yes | Plugin `label` override and the Discover glyph on plugin-only keys are documented in the header; upstream's pinned-options branch is gone. |
| `List/ZoomSlider.tsx` | `List/ZoomSlider.tsx` | 1:1 | yes | — |
| `List/Filters/BooleanFilter.tsx` | `Filters/BooleanFilter.tsx` | adapted | partly | Plugin title/sectionID fallbacks unmentioned. |
| `List/Filters/DateFilter.tsx` | `Filters/DateFilter.tsx` | adapted | partly | `Form.Group` wrappers dropped. |
| `List/Filters/DurationFilter.tsx` | `Filters/DurationFilter.tsx` | 1:1 | yes | — |
| `List/Filters/FilterButton.tsx` | `Filters/FilterButton.tsx` | 1:1 | yes | — |
| `List/Filters/FilterSidebar.tsx` | `Filters/FilterSidebar.tsx` | adapted | partly | Touch media query and Esc handling differ. |
| `List/Filters/InputFilter.tsx` | `Filters/InputFilter.tsx` | 1:1 | yes | — |
| `List/Filters/LabeledIdFilter.tsx` | `Filters/LabeledIdFilter.tsx` | adapted | yes | Removals recorded. |
| `List/Filters/NumberFilter.tsx` | `Filters/NumberFilter.tsx` | 1:1 | yes | Local `NumberField` reimplements the util. |
| `List/Filters/OptionFilter.tsx` | `Filters/OptionFilter.tsx` | adapted | partly | Parentheses around selected null-modifier labels are new. |
| `List/Filters/SelectableFilter.tsx` | `Filters/SelectableFilter.tsx` | adapted | partly | Keyboard activation dropped from the main rows; plugin `t()` + cloud mark inside native. |
| `List/Filters/SidebarAgeFilter.tsx` | `Filters/SidebarAgeFilter.tsx` | adapted | partly | Resync-on-every-change differs from upstream. |
| `List/Filters/SidebarDurationFilter.tsx` | `Filters/SidebarDurationFilter.tsx` | adapted | partly | Same resync change. |
| `List/Filters/SidebarListFilter.tsx` | `Filters/SidebarListFilter.tsx` | adapted | partly | Keyboard activation dropped; plugin cloud/`leading`/`defaultOpen` added. |

### Entity cards and pages

| File | Upstream | Parity | Docs | Key finding |
|---|---|---|---|---|
| `Performers/PerformerCard.tsx` | `Performers/PerformerCard.tsx` (+ `GenderIcon.tsx`, unlisted) | adapted | partly | Plugin status marks undocumented; `ageFromDate` never passed, so the age line never renders; default tooltip is `scene_count`. |
| `Performers/PerformerPage.tsx` | `Performer.tsx` (the panel is now its own copy) | adapted | partly | No `fullWidth` on its `DetailItem`s (fixed later); age helper and LoadingIndicator were unlisted sources (fixed later). |
| `Scenes/SceneCardImage.tsx` | `Scenes/SceneCard.tsx` | adapted | partly | `video` branch is dead and contradicts the header; `ScenePreview`/`SceneSpecsOverlay` exported but unused outside. |
| `Studios/StudioCard.tsx` | `Studios/StudioCard.tsx` | adapted | partly | Cloud/state marks undocumented; `loading="lazy"` dropped; `id` prop dead. |
| `Studios/StudioPage.tsx` | `Studio.tsx` (the panel is now its own copy) | adapted | partly | LoadingIndicator and TagLink copies were unlisted sources (fixed later); plugin slots undocumented. |
| `Tags/TagPage.tsx` | `Tag.tsx` (the panel is now its own copy) | diverged | partly | Related tags are a plain list, not `TagLink` badges; the panel header now records that and the plugin page link. |

### Infrastructure

| File | Parity | Docs | Key finding |
|---|---|---|---|
| `stash.ts` | infra | n/a | 17 dead exports; 67 of 132 exports serve feature code, so the header understates the module. |
| `plugin-api.ts` | infra | n/a | Header says "everything is optional", but `PluginApiLike` requires most keys; `ReactDOMLike` duplicates `ui/react`. |

## Behaviour findings (fix first)

1. **`Sidebar.tsx` outside-click close is inverted — verified.**
   Upstream registers the handler when the pane is visible
   (`isMobile && !hide`); the local effect returns early unless `props.hide`.
   The caller passes `hide={!showSidebar}`, so on a phone an open pane no
   longer closes on an outside tap.
2. **Filter rows lost keyboard activation — verified.**
   `SelectableFilter`'s `SelectedItem`/`UnselectedItem` and
   `SidebarListFilter`'s rows keep `tabIndex={0}` but drop upstream's
   `onKeyDown={keyboardClickHandler(...)}`. Only the plugin's `Valued*` rows
   have it. Enter/Space do nothing on those rows.
3. **`StudioOverlay` ignores `disabled` — verified.**
   The prop is declared but never read; upstream calls `preventDefault()` so a
   disabled studio does not navigate.
4. **`PerformerPage` never passes `fullWidth` — verified.**
   `StudioPage` and `TagPage` forward `fullWidth={!collapsed}`; the performer
   page does not, so expanded-header labels lose the trailing colon.
5. **Three pages hand-copy `LoadingIndicator` and inline "Loading…" — verified.**
   `PerformerPage`, `StudioPage` and `TagPage` reproduce the native markup and
   hardcode an English fallback, although
   `Shared/LoadingIndicator.tsx` exists and resolves `loading.generic`
   through the bridge. The extra `sdl-dp-state` class is the only reason.
6. **`DetailItem` emptiness semantics changed — verified.**
   Local renders `0` and `"Na"` where upstream hides them; callers rely on the
   skip-empty behaviour.
7. **`TagPage` related tags diverge from native — verified.**
   Plain `<ul>/<li>` links replace `TagLink` badges (hierarchy icon/tooltip);
   box-linked tags open the plugin's tag page, not Stash's, contrary to the
   header.
8. **`PerformerCard` age line is dead — verified.**
   `ageFromDate` is never passed by the callers, so `ageAtDate` returns `""`
   and the line never renders; the header presents it as the Discover card's
   replacement for the badge/sub line. The default scene-count tooltip is
   Stash's field label "Scene Count", not native's "N scenes".
9. **Dead props/branches — verified:** `HoverPopover.target`,
   `StudioOverlay.disabled`, `SceneCardImage.video`, `PerformerCardData.id`,
   `StudioCardData.id`.
10. **Plugin logic inside native — verified:** `SelectableFilter` and
    `SidebarListFilter` call `t()` and draw the `sdl-cloud` library mark;
    `Sidebar` persists section state in `localStorage`; `DetailTitle` carries
    the `pretitle` slot; `PaginationIndex` carries the approximate-total
    props.

## Documentation findings

- `EditFilterDialog`'s header describes "one `Collapse` per option"; the code
  has no `Collapse` and renders `<div className="card">`.
- `scenes.ts` claims the criteria keep Stash's order; they are reordered.
- `PerformerPage` says gender labels come from the plugin's catalog (they come
  from the host intl first) and that the plugin has no localised country table
  (it now uses `Intl.DisplayNames`).
- Sources lists omit what the pages hand-copy: `Shared/LoadingIndicator.tsx`
  (all three pages), `utils/text.ts` (`ageOf`), `Shared/TagLink.tsx` (studio
  and tag rows), `Performers/GenderIcon.tsx` (PerformerCard).
- `criterion.ts` keeps upstream code with undocumented changes: studios gain
  `Excludes`, the boolean criterion emits `{value, modifier}` instead of a
  boolean, number options become mandatory by default, label plumbing and
  `OptionCriterion` are additions, and sfw helpers are removed.
- `types.ts` adds `ILabeledId.inLibrary` and `IGenderFilterValue` without a
  note.
- `filter.ts` silently drops invalid criteria before encoding.
- `CountrySelect` uses the base `react-select`, not `creatable`; its header
  calls it the component Stash's picker is built on.
- `SearchTermInput`'s header cites `native/PageSizeSelector.tsx`, a path that
  no longer exists.
- Many small removals are unrecorded: `BulkUpdateDateInput`,
  `allowNegative`, `LoadingIndicator.card`, `PopoverCountButton.showZero` and
  link types, `CollapseButton`'s icon overrides, `StashIDsField`,
  `ClearableInput`'s default export, `SceneCardImage`'s unused exports.

## Infrastructure findings

- `stash.ts` exposes both the copy bridge and a large feature surface
  (carousel, react-select, patch hooks, router history, Apollo). It has 17
  exports nothing imports, and duplicates `pluginApi()`/`PluginApiLike` from
  `plugin-api.ts` with a different shape.
- `plugin-api.ts`'s header claims every field is optional; the interface makes
  `React`, `ReactDOM`, `patch`, `register`, `GQL` and `libraries` required.

## Action checklist

Work top-down; each item is one reviewable commit.

### Behaviour

- [x] Fix `Sidebar` outside-click registration (`!props.hide`, not `props.hide`).
- [x] Restore `keyboardClickHandler` on `SelectableFilter` and
      `SidebarListFilter` rows (or move the plugin's `Valued*` pattern up).
- [x] Honor `StudioOverlay.disabled` with `preventDefault` (or drop the prop).
- [x] Pass `fullWidth={!collapsed}` on `PerformerPage`'s `DetailItem`s.
- [x] Use `Shared/LoadingIndicator` in the three pages; drop the inline
      "Loading…" fallback.
- [x] Decide `DetailItem` emptiness: restore upstream `showEmpty` semantics or
      document the change and the caller impact.
- [x] Restore `TagLink`-style related tags on `TagPage`, or document the plain
      list and fix the header's link-target claim. (Documented; the badges
      remain a follow-up.)
- [x] Remove or wire `PerformerCard.ageFromDate`; align the scene-count
      tooltip with native's "N scenes".
- [x] Remove the dead props/branches (`HoverPopover.target`,
      `SceneCardImage.video`, `*Data.id`, `StudioOverlay.disabled`).

### Boundaries

- [x] Move the plugin cloud mark and `t()` out of `SelectableFilter` /
      `SidebarListFilter` (pass the mark in, as `sourceMarker` does for pages).
      (Kept and documented instead: the mark would need a render prop through
      every filter component and both filter paths; the headers now say it is
      the plugin's addition.)
- [x] Move `Sidebar`'s section persistence to the filter feature, or document
      it as a native adaptation. (Documented.)
- [x] Document or remove `DetailTitle.pretitle` and `PaginationIndex`'s
      approximate props as plugin additions. (Documented.)
- [x] Unify the two `PluginApi` accessors; delete `stash.ts`'s dead exports and
      describe its actual surface.

### Documentation (headers)

- [x] `EditFilterDialog`: replace the `Collapse` claim with what the code does;
      list `entityResults`, `renderOptionMark`, `hiddenTypes`.
- [x] `scenes.ts`: correct the order claim; list the plugin criteria.
- [x] `PerformerPage`: correct the gender/country claims.
- [x] Add the missing sources (`LoadingIndicator`, `utils/text`, `TagLink`,
      `GenderIcon`) to the three pages and the performer card.
- [x] `criterion.ts`: record studios `Excludes`, boolean input, number-option
      nullability, label plumbing, sfx/sfw removal.
- [x] `types.ts`, `filter.ts`, `CountrySelect`, `SearchTermInput` and the small
      removals: add the missing notes (see Documentation findings).
- [x] `plugin-api.ts`: correct the optionality sentence.

### Follow-ups

- [x] Decide the `// biome-ignore-all` placement policy: 15 files open with it
      before the header block. It is harmless, but a `Copied from` scan that
      expects line 1 misses them; the directive now follows the header block in every
      file, so a `Copied from` scan finds line 1.
