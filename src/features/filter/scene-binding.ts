/**
 * The scene-list toolbar binding built from an explicit state and actions.
 *
 * The Discover lists and the entity pages keep their search, sort and filter
 * in the page layer, while the injected tab keeps them in its session. Both
 * answer the toolbar the same way, so the values and write-backs live here and
 * each surface supplies where its state lives.
 */
import {
  defaultSortDir,
  sortOptions,
  type SortDir,
  type SortKey,
} from "@/config/sort";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import type { ListBinding } from "@/ui/scene-list/list-binding";
import {
  setIncludeOwned,
  setReleasedValues,
  setSceneStateValues,
} from "./criteria";
import type { SceneQuickFilters } from "./quick";

export interface SceneListBindingInput {
  /** The dataset key: names the sort keys the list offers. */
  view: string;
  perPage: number;
  onPerPage(size: number): void;
  zoom: number;
  onZoom(zoom: number): void;
  /** The criteria's quick values (see `useSceneQuickFiltersFor`). */
  quick: SceneQuickFilters;
  /** Where the toolbar's search and sort values live. */
  state: {
    search: string;
    sortBy: SortKey;
    sortDir: SortDir;
  };
  /** How a toolbar control writes its choice back. */
  actions: {
    setSearch(value: string): void;
    setSort(key: SortKey, dir: SortDir): void;
    setFilter(next: ListFilterModel): void;
  };
  manual?: boolean;
  onSubmit?(value: string): void;
}

export function sceneListBinding(input: SceneListBindingInput): ListBinding {
  const quick = input.quick;
  return {
    search: input.state.search,
    onSearch: input.actions.setSearch,
    manual: input.manual,
    onSubmit: input.onSubmit,
    sortBy: input.state.sortBy,
    sortOptions: sortOptions(input.view),
    onSortBy: (key) => {
      const next = key as SortKey;
      input.actions.setSort(next, defaultSortDir(next));
    },
    onReshuffleSort: () => input.actions.setSort("random", input.state.sortDir),
    sortDirection: input.state.sortDir,
    onSortDirection: (direction) =>
      input.actions.setSort(input.state.sortBy, direction),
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
      input.actions.setFilter(
        setReleasedValues(quick.model, only ? ["released"] : [])
      ),
    includeOwned: quick.owned.value,
    includeOwnedFrozen: quick.owned.frozen,
    onIncludeOwned: (on) =>
      input.actions.setFilter(setIncludeOwned(quick.model, on)),
    sceneState: quick.sceneState.value ?? undefined,
    sceneStateFrozen: quick.sceneState.frozen,
    onSceneState: (next) =>
      input.actions.setFilter(setSceneStateValues(quick.model, [next])),
  };
}
