/**
 * The page layer's list controls, built from the shared scene-list helpers.
 *
 * The Discover lists, the search window and the entity pages keep their
 * criteria in the page layer and re-read after a change. The generic toolbar
 * and quick-filter rules live with the filter feature; this module supplies
 * the page state they read and the page actions they write back to.
 */
import {
  type SceneQuickFilters,
  useSceneQuickFiltersFor,
} from "@/features/filter/quick";
import {
  sceneListBinding,
  type SceneListBindingInput,
} from "@/features/filter/scene-binding";
import { criteriaSeeded } from "@/features/filter/scene-criteria";
import type { ListBinding } from "@/ui/scene-list/list-binding";
import { pageActions } from "./context";
import { pageState } from "./state";

export type { SceneQuickFilters } from "@/features/filter/quick";

/** Whether the address names criteria of its own for the current page. */
export function pageCriteriaSeeded(): boolean {
  return criteriaSeeded(pageState.criteria, window.location.search);
}

/** The page-layer filter actions shared by the toolbar and the entity lists. */
export function pageFilterActions(): SceneListBindingInput["actions"] {
  return {
    setSearch: (value) => pageActions().setSearch?.(value),
    setSort: (key, dir) => pageActions().setSort?.(key, dir),
    setFilter: (next) => pageActions().setFilter?.(next),
  };
}

/** The page criteria's quick values, as the toolbar and the dialog read them. */
export function useSceneQuickFilters(
  settings: Record<string, unknown> | null | undefined
): SceneQuickFilters {
  return useSceneQuickFiltersFor({
    criteria: pageState.criteria,
    search: pageState.search,
    settings,
    seeded: pageCriteriaSeeded(),
  });
}

/**
 * The page-driven binding: search, order, page size and zoom from the page,
 * the quick values from its criteria.
 *
 * Applying a control writes the page (address and state) and re-reads, the
 * same way the filter dialog does; the caller keeps the page size's own rule
 * (a feed restarts its dataset, an entity page turns to page 1).
 */
export function pageListBinding(
  input: Omit<SceneListBindingInput, "state" | "actions">
): ListBinding {
  return sceneListBinding({
    ...input,
    state: {
      search: pageState.search,
      sortBy: pageState.sortKey,
      sortDir: pageState.sortDir,
    },
    actions: pageFilterActions(),
  });
}
