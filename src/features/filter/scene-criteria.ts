/**
 * The list's own criteria: the release window and the scene state, seeded
 * when a list names none and read back off it afterwards; the stored-rows
 * scope rides in the same model but is never seeded from a setting.
 *
 * Every scene list carries the window and the state as criteria — the dialog
 * edits them with the others, and the request they make is the only source of
 * truth. A
 * list whose address names no criteria at all is a fresh visit and opens with
 * the saved answers; a list that names them, including one the reader has
 * cleared, keeps its own (an absent window is both ends, an absent state is
 * every state). The two halves lived at each call site and drifted once;
 * they live here so "seeded" and "read back" cannot disagree.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import {
  sceneLibraryIncluded,
  releasedOnlyOf,
  sceneStateOf,
  type SceneFilterValues,
} from "@/config/list-preferences";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import {
  cachedOnlyOf,
  criterionValuesOf,
  libraryValuesOf,
  setLibraryValues,
  setReleasedValues,
  setSceneStateValues,
} from "./criteria";
import { criteriaFromSearch, filterFromPage } from "./host";

/** What a list's criteria say, with the defaults answering for a fresh list. */
interface SceneCriteriaValues {
  /** The criterion's values, undefined when the list names none. */
  released: string[] | undefined;
  states: string[] | undefined;
  /** The window the list shows; both ends once the criteria are the list's. */
  includeUpcoming: boolean;
  /** The state the toolbar shows, or null when no state filter is applied. */
  sceneState: SceneStateFilter | null;
  /** The stored-rows scope the criteria carry; never seeded from a setting. */
  cacheOnly: boolean;
  /** The library halves the list shows; undefined is both. */
  library: string[] | undefined;
  includeOwned: boolean;
}

/**
 * Whether a list names its own answers rather than opening from the settings.
 *
 * A bare `c=` (the cleared marker) counts: the list is the reader's, and the
 * defaults must not be seeded over it. The address is consulted besides the
 * page state because a view can render before the page's address sync.
 */
export function criteriaSeeded(
  criteria: readonly string[],
  search = ""
): boolean {
  return criteria.length > 0 || criteriaFromSearch(search).length > 0;
}

/** The model with every list-own criterion the criteria do not name. */
export function seedSceneCriteria(
  model: ListFilterModel,
  defaults: SceneFilterValues,
  options: { library?: boolean } = {}
): ListFilterModel {
  let next = model;
  if (criterionValuesOf(next, "released") === undefined) {
    next = setReleasedValues(next, defaults.released);
  }
  if (criterionValuesOf(next, "scene_state") === undefined) {
    next = setSceneStateValues(next, defaults.scene_state);
  }
  // The performer list carries its own "library" criterion (local/remote
  // performers), so that surface leaves this one alone.
  if (
    options.library !== false &&
    criterionValuesOf(next, "library") === undefined
  ) {
    next = setLibraryValues(next, defaults.library);
  }
  return next;
}

/** The address entries for a list seeded with the saved answers. */
export function seedSceneCriteriaValues(
  criteria: readonly string[],
  defaults: SceneFilterValues
): string[] {
  return seedSceneCriteria(
    filterFromPage({ criteria }, FilmListFilterOptions),
    defaults
  ).criteriaQueryParams();
}

/**
 * The list's own answers, read back off its criteria.
 *
 * An absent entry means "both ends" / "every state" once the criteria are the
 * list's own; before that, the defaults are what its read will use.
 */
export function readSceneCriteria(
  model: ListFilterModel,
  defaults: SceneFilterValues,
  seeded: boolean
): SceneCriteriaValues {
  const released = criterionValuesOf(model, "released");
  const states = criterionValuesOf(model, "scene_state");
  const window = released?.length
    ? released.includes("upcoming")
    : seeded
      ? true
      : !releasedOnlyOf(defaults.released);
  const state = states?.length
    ? (states[0] as SceneStateFilter)
    : seeded
      ? null
      : sceneStateOf(defaults.scene_state);
  const cache = cachedOnlyOf(model);
  const library = libraryValuesOf(model);
  // An absent library criterion is both halves once the list is its own; a
  // fresh list before seeding follows the saved answer.
  const includeOwned =
    criterionValuesOf(model, "library") !== undefined
      ? !(library.length === 1 && library[0] === "missing")
      : seeded
        ? true
        : sceneLibraryIncluded(defaults.library);
  return {
    released,
    states,
    includeUpcoming: window,
    sceneState: state,
    cacheOnly: cache,
    library: criterionValuesOf(model, "library"),
    includeOwned,
  };
}
