/**
 * The saved answers the lists open with: the release window, the cache scope,
 * the library half, the scene state and the performer filter.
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
import { settingBool, settingEnum } from "@/config/settings-registry";
import type { PerformerFilter } from "@/config/performer-filter";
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

/**
 * The performers view's opening filter, from the three saved answers.
 *
 * There is no `effective` twin: this view seeds its choices into the criteria
 * and has no page-layer scalar beside them.
 */
export function defaultPerformerFilter(
  settings: Record<string, unknown> | null | undefined
): PerformerFilter {
  return {
    gender: settingEnum(settings, "perfGender") as PerformerFilter["gender"],
    // Unset means "on": a filter that starts by keeping every gender.
    trans: settingBool(settings, "perfTrans"),
    lib: settingBool(settings, "perfLib"),
  };
}

/**
 * A wanted or ignored list reads the plugin's own decisions, never a source.
 *
 * Cache-only is then a fact of the list, not a choice: every control that
 * draws the switch shows it on and disabled while the scene filter names one
 * of those two states.
 */
export function cacheOnlyForced(sceneState: SceneStateFilter | null): boolean {
  return sceneState !== null && sceneState !== "normal";
}

/** The default layer: the `cachedOnly` setting, however it was stored. */
export function defaultCacheOnly(
  settings: Record<string, unknown> | null | undefined
): boolean {
  return settingBool(settings, "cachedOnly");
}

/**
 * The value a list uses: its own page-layer value (null when the page has
 * not made one), else the setting.
 */
export function effectiveCacheOnly(
  pageValue: boolean | null,
  settings: Record<string, unknown> | null | undefined
): boolean {
  return pageValue !== null ? pageValue : defaultCacheOnly(settings);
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
