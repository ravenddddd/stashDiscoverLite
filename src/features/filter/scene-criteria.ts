/**
 * The list's own criteria: the release window, the scene state and the cache
 * scope, seeded when a list names none and read back off it afterwards.
 *
 * Every scene list carries these three as criteria — the dialog edits them
 * with the others, and the request they make is the only source of truth. A
 * list whose address names no criteria at all is a fresh visit and opens with
 * the saved answers; a list that names them, including one the reader has
 * cleared, keeps its own (an absent window is both ends, an absent state is
 * every state). The two halves lived at each call site and drifted once;
 * they live here so "seeded" and "read back" cannot disagree.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import type { ListFilterModel } from "@/native/filter/filter";
import {
  cachedOnlyOf,
  setCachedOnly,
  setReleasedValues,
  setSceneStateValues,
} from "./criteria";
import { criteriaFromSearch, criteriaValuesOf } from "./host";

/** The saved answers a fresh list opens with. */
export interface SceneCriteriaDefaults {
  /** Show pre-orders (the setting answered). */
  includeUpcoming: boolean;
  sceneState: SceneStateFilter;
  cacheOnly: boolean;
}

/** What a list's criteria say, with the defaults answering for a fresh list. */
export interface SceneCriteriaValues {
  /** The criterion's values, undefined when the list names none. */
  released: string[] | undefined;
  states: string[] | undefined;
  /** The window the list shows; both ends once the criteria are the list's. */
  includeUpcoming: boolean;
  /** The state the toolbar shows, or null when no state filter is applied. */
  sceneState: SceneStateFilter | null;
  cacheOnly: boolean;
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
  defaults: SceneCriteriaDefaults,
  options: { cache?: boolean } = {}
): ListFilterModel {
  let next = model;
  if (criteriaValuesOf(next, "released") === undefined) {
    next = setReleasedValues(
      next,
      defaults.includeUpcoming ? [] : ["released"]
    );
  }
  if (criteriaValuesOf(next, "scene_state") === undefined) {
    next = setSceneStateValues(next, [defaults.sceneState]);
  }
  if (
    options.cache !== false &&
    criteriaValuesOf(next, "cache") === undefined
  ) {
    next = setCachedOnly(next, defaults.cacheOnly);
  }
  return next;
}

/**
 * The list's own answers, read back off its criteria.
 *
 * An absent entry means "both ends" / "every state" once the criteria are the
 * list's own; before that, the defaults are what its read will use.
 */
export function readSceneCriteria(
  model: ListFilterModel,
  defaults: SceneCriteriaDefaults,
  seeded: boolean
): SceneCriteriaValues {
  const released = criteriaValuesOf(model, "released");
  const states = criteriaValuesOf(model, "scene_state");
  const window = released?.length
    ? released.includes("upcoming")
    : seeded
      ? true
      : defaults.includeUpcoming;
  const state = states?.length
    ? (states[0] as SceneStateFilter)
    : seeded
      ? null
      : defaults.sceneState;
  const cache =
    criteriaValuesOf(model, "cache") !== undefined
      ? cachedOnlyOf(model)
      : seeded
        ? false
        : defaults.cacheOnly;
  return {
    released,
    states,
    includeUpcoming: window,
    sceneState: state,
    cacheOnly: cache,
  };
}
