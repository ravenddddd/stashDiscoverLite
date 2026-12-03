/**
 * The tri-state scene filter: normal, wanted or ignored.
 *
 * Two layers, highest first — the same shape as the released filter:
 *   page    — the list's own choice (the `scene_state` criterion): this page only
 *   default — the `sceneState` plugin setting, the saved answer
 *
 * `normal` means a scene that is neither wanted nor ignored. Owned scenes are
 * a separate axis: every read still asks for `missing_only`, so the plugin
 * never shows the library's own rows.
 */
export type SceneStateFilter = "normal" | "wanted" | "ignored";

import { settingEnum } from "@/config/settings-registry";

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

/** The next state in the cycle: normal → wanted → ignored → normal. */
export function nextSceneState(current: SceneStateFilter): SceneStateFilter {
  if (current === "normal") return "wanted";
  if (current === "wanted") return "ignored";
  return "normal";
}
