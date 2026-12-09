/**
 * The saved answers the lists open with: the release window, the library
 * half, the scene state and the performer filter.
 *
 * Each has two layers, highest first:
 *   page    — the list's own choice (a criterion): this page only
 *   default — the plugin setting, the saved answer
 *
 * The page layer lives in the address as a criterion, as Stash's own list
 * filters do: a reload, a link or the back button reproduces the same list,
 * and leaving the page forgets the choice.
 */
import { settingFlag } from "@/config/plugin-settings";
import {
  settingBool,
  settingEnum,
  settingJson,
} from "@/config/settings-registry";
import {
  LIBRARY_VALUES,
  performerFilterOfValues,
  type PerformerFilter,
} from "@/config/performer-filter";
import { GENDER_VALUES } from "@/data/gender";
import type { SceneStateFilter } from "@/config/scene-state";

/** The default layer: the `includeUpcoming` setting, however it was stored. */
export function defaultIncludeUpcoming(
  settings: Record<string, unknown> | null | undefined
): boolean {
  return settingFlag(settings?.includeUpcoming);
}

/**
 * The value a page uses: its own page-layer value (null when the page has
 * not made one), else the setting.
 */
export function effectiveIncludeUpcoming(
  pageValue: boolean | null,
  settings: Record<string, unknown> | null | undefined
): boolean {
  return pageValue !== null ? pageValue : defaultIncludeUpcoming(settings);
}

/** The default layer: the `sceneState` setting, however it was stored. */
export function defaultSceneState(
  settings: Record<string, unknown> | null | undefined
): SceneStateFilter {
  return settingEnum(settings, "sceneState") as SceneStateFilter;
}

/**
 * The value a page uses: its own page-layer value (null when the page has
 * not made one), else the setting.
 */
export function effectiveSceneState(
  pageValue: SceneStateFilter | null,
  settings: Record<string, unknown> | null | undefined
): SceneStateFilter {
  return pageValue !== null ? pageValue : defaultSceneState(settings);
}

/** The saved performer filter, as the two criteria's value sets. */
export interface PerformerFilterValues {
  /** The gender criterion's values; empty means no gender criterion. */
  gender: string[];
  /** The library criterion's values; empty means both halves. */
  library: string[];
}

/**
 * The performers view's opening filter, from the `performerFilter` setting.
 *
 * The value is the filter's own parameters, not a second model: the two
 * criterion value sets the list would otherwise carry in its address. Values
 * the current lists do not know are dropped, so an old save cannot smuggle a
 * criterion the dialog no longer offers.
 */
export function performerFilterValues(
  settings: Record<string, unknown> | null | undefined
): PerformerFilterValues {
  const saved = settingJson<Partial<PerformerFilterValues>>(
    settings,
    "performerFilter"
  );
  const gender = Array.isArray(saved?.gender)
    ? saved.gender.filter((value) => GENDER_VALUES.includes(String(value)))
    : [];
  const library = Array.isArray(saved?.library)
    ? saved.library.filter((value) =>
        (LIBRARY_VALUES as readonly string[]).includes(String(value))
      )
    : [];
  return { gender, library };
}

/** The saved values as the toolbar's three-button shape. */
export function savedPerformerFilter(
  settings: Record<string, unknown> | null | undefined
): PerformerFilter {
  const values = performerFilterValues(settings);
  return performerFilterOfValues(values.gender, values.library);
}

/**
 * The saved answer for the library half: whether a fresh list also shows the
 * scenes the library already owns. Off is the plugin's default — every list
 * is a list of what the library lacks.
 */
export function effectiveShowOwned(
  settings: Record<string, unknown> | null | undefined
): boolean {
  return settingBool(settings, "showOwned");
}
