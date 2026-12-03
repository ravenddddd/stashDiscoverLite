/**
 * Whether the lists read the source or only what is cached.
 *
 * Two layers, highest first — the same shape as the released filter:
 *   page    — the list's own choice (the `cache` criterion): this page only
 *   default — the `cachedOnly` plugin setting, the saved answer
 *
 * "Cache only" does not forbid the plugin from talking to a source elsewhere;
 * it makes the *lists* read the stored rows only, so their pages and counts
 * are the cached subset.
 */
import { settingBool } from "@/config/settings-registry";
import type { SceneStateFilter } from "@/config/scene-state";

/**
 * A wanted or ignored list reads the plugin's own decisions, never a source.
 *
 * Cache-only is then a fact of the list, not a choice: every control that
 * draws the switch shows it on and disabled while the scene filter names one
 * of those two states.
 */
export function cacheOnlyForced(sceneState: SceneStateFilter): boolean {
  return sceneState !== "normal";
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
