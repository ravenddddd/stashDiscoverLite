/**
 * The tri-state scene filter: normal, wanted or ignored.
 *
 * Three layers, highest first — the same shape as the released filter:
 *   page    — the page's own choice: this page only, never saved
 *   session — this browser tab's pick (`sessionStorage`), set by the head button
 *   default — the `sceneState` plugin setting, the saved answer
 *
 * `normal` means a scene that is neither wanted nor ignored. Owned scenes are
 * a separate axis: every read still asks for `missing_only`, so the plugin
 * never shows the library's own rows.
 *
 * The session keeps only a value that differs from the default. Once it says
 * the same thing as the default it is dropped, so a later change to the
 * default carries the session along instead of being shadowed forever.
 */
export type SceneStateFilter = "normal" | "wanted" | "ignored";

import { settingEnum } from "@/config/settings-registry";

const SESSION_KEY = "SDL:scenePick";

function asFilter(value: unknown): SceneStateFilter | null {
  return value === "normal" || value === "wanted" || value === "ignored"
    ? value
    : null;
}

/** This tab's pick, or null when it follows the default. */
export function sessionSceneState(): SceneStateFilter | null {
  try {
    return asFilter(sessionStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

export function setSessionSceneState(value: SceneStateFilter | null): void {
  try {
    if (value === null) sessionStorage.removeItem(SESSION_KEY);
    else sessionStorage.setItem(SESSION_KEY, value);
  } catch {
    // A blocked storage only costs the pick.
  }
}

/** The default layer: the `sceneState` setting, however it was stored. */
export function defaultSceneState(
  settings: Record<string, unknown> | null | undefined
): SceneStateFilter {
  return settingEnum(settings, "sceneState") as SceneStateFilter;
}

/**
 * The value a page uses, given its own page-layer value (null when the page
 * has not made one), then this tab's pick, then the setting. A session pick
 * that agrees with the default is dropped here, so the default's next change
 * carries it along.
 */
export function effectiveSceneState(
  pageValue: SceneStateFilter | null,
  settings: Record<string, unknown> | null | undefined
): SceneStateFilter {
  if (pageValue !== null) return pageValue;
  const fallback = defaultSceneState(settings);
  const session = sessionSceneState();
  if (session === null) return fallback;
  if (session === fallback) {
    setSessionSceneState(null);
    return fallback;
  }
  return session;
}

/** The next state in the cycle: normal → wanted → ignored → normal. */
export function nextSceneState(current: SceneStateFilter): SceneStateFilter {
  if (current === "normal") return "wanted";
  if (current === "wanted") return "ignored";
  return "normal";
}
