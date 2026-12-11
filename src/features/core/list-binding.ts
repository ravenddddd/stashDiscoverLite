/**
 * The page layer's list controls, built once.
 *
 * The Discover lists, the search window and the entity pages all keep their
 * criteria in the page layer and re-read after a change. They used to build
 * the toolbar's values and write-backs separately — and the quick values
 * three times — so a change to the criteria's meaning had to be made in every
 * copy. This module is that wiring in one place: a surface supplies the page
 * size, the zoom and the read's own words, and gets a `ListBinding` for
 * `ListToolbar`.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import {
  releasedOnlyOf,
  sceneFilterValues,
  sceneLibraryIncluded,
  sceneStateOf,
  type SceneFilterValues,
} from "@/config/list-preferences";
import { defaultSortDir, sortOptions, type SortKey } from "@/config/sort";
import {
  ownedShape,
  type QuickValue,
  releasedShape,
  sceneStateShape,
  useQuickValue,
} from "@/features/filter/quick";
import {
  setIncludeOwned,
  setReleasedValues,
  setSceneStateValues,
} from "@/features/filter/criteria";
import { filterFromPage } from "@/features/filter/host";
import { criteriaSeeded } from "@/features/filter/scene-criteria";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import type { ListBinding } from "@/ui/scene-list/list-binding";
import { pageActions } from "./context";
import { pageState } from "./state";

/** The page criteria's quick values, as the toolbar and the dialog read them. */
export interface SceneQuickFilters {
  /** The page's criteria as a filter model, ready to apply back. */
  model: ListFilterModel;
  /** The saved preferences the controls fall back to. */
  defaults: SceneFilterValues;
  /** Whether the address names criteria of its own. */
  seeded: boolean;
  released: QuickValue<boolean>;
  sceneState: QuickValue<SceneStateFilter | null>;
  owned: QuickValue<boolean>;
}

/**
 * The page criteria's quick values.
 *
 * The settings arrive from the caller: a surface that loads them asynchronously
 * needs to know when they landed (to seed its list), and a surface that reads
 * the snapshot paints once. Both read the same values from here.
 */
export function useSceneQuickFilters(
  settings: Record<string, unknown> | null | undefined
): SceneQuickFilters {
  // One host adapter for the page: the criteria live in `pageState` and ride
  // in the address; applying one writes both and re-reads.
  const model = filterFromPage(
    { criteria: pageState.criteria, search: pageState.search },
    FilmListFilterOptions
  );
  const defaults = sceneFilterValues(settings ?? {});
  const seeded = criteriaSeeded(pageState.criteria, window.location.search);
  // The quick controls draw one value each; a criterion the dialog has in a
  // shape they cannot draw freezes them until a press writes the shown value.
  const stateDefault = sceneStateOf(defaults.scene_state) ?? "normal";
  const released = useQuickValue(
    releasedShape(model),
    releasedOnlyOf(defaults.released)
  );
  const sceneState = useQuickValue(
    sceneStateShape(model, stateDefault, seeded),
    stateDefault
  );
  const owned = useQuickValue(
    ownedShape(model),
    sceneLibraryIncluded(defaults.library)
  );
  return { model, defaults, seeded, released, sceneState, owned };
}

/**
 * The page-driven binding: search, order, page size and zoom from the page,
 * the quick values from its criteria.
 *
 * Applying a control writes the page (address and state) and re-reads, the
 * same way the filter dialog does; the caller keeps the page size's own rule
 * (a feed restarts its dataset, an entity page turns to page 1).
 */
export function pageListBinding(input: {
  /** The dataset key: names the sort keys the list offers. */
  view: string;
  perPage: number;
  onPerPage(size: number): void;
  zoom: number;
  onZoom(zoom: number): void;
  /** The criteria's quick values (see `useSceneQuickFilters`). */
  quick: SceneQuickFilters;
  manual?: boolean;
  onSubmit?(value: string): void;
}): ListBinding {
  const quick = input.quick;
  return {
    search: pageState.search,
    onSearch: (value) => pageActions().setSearch?.(value),
    manual: input.manual,
    onSubmit: input.onSubmit,
    sortBy: pageState.sortKey,
    sortOptions: sortOptions(input.view),
    onSortBy: (key) => {
      const next = key as SortKey;
      pageActions().setSort?.(next, defaultSortDir(next));
    },
    onReshuffleSort: () => pageActions().setSort?.("random", pageState.sortDir),
    sortDirection: pageState.sortDir,
    onSortDirection: (direction) =>
      pageActions().setSort?.(pageState.sortKey, direction),
    perPage: input.perPage,
    onPerPage: input.onPerPage,
    zoom: input.zoom,
    onZoom: input.onZoom,
    releasedOnly: quick.released.value,
    releasedFrozen: quick.released.frozen,
    // The three quick switches write the same criteria the dialog edits. Going
    // through the model keeps a list the reader cleared cleared (the bare `c=`
    // marker), which a direct criteria write would drop.
    onReleasedOnly: (only) =>
      pageActions().setFilter?.(
        setReleasedValues(quick.model, only ? ["released"] : [])
      ),
    includeOwned: quick.owned.value,
    includeOwnedFrozen: quick.owned.frozen,
    onIncludeOwned: (on) =>
      pageActions().setFilter?.(setIncludeOwned(quick.model, on)),
    sceneState: quick.sceneState.value ?? undefined,
    sceneStateFrozen: quick.sceneState.frozen,
    onSceneState: (next) =>
      pageActions().setFilter?.(setSceneStateValues(quick.model, [next])),
  };
}
