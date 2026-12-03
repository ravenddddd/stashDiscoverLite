/**
 * Whether the lists read the source or only what is cached.
 *
 * Three layers, highest first — the same shape as the released filter:
 *   page    — the page's own choice: this page only, never saved
 *   session — this browser tab's pick (`sessionStorage`), set by the head button
 *   default — the `cachedOnly` plugin setting, the saved answer
 *
 * "Cache only" does not forbid the plugin from talking to a source elsewhere;
 * it makes the *lists* read the stored rows only, so their pages and counts
 * are the cached subset. Pressing the session button drops the page layer, or
 * it would keep answering.
 */
import { settingBool } from "@/config/settings-registry";
import type { SceneStateFilter } from "@/config/scene-state";

const SESSION_KEY = "SDL:cachePick";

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

/** This tab's pick, or null when it follows the default. */
export function sessionCacheOnly(): boolean | null {
  try {
    const value = sessionStorage.getItem(SESSION_KEY);
    if (value === "1") return true;
    if (value === "0") return false;
  } catch {
    // A blocked storage only costs the pick.
  }
  return null;
}

export function setSessionCacheOnly(value: boolean | null): void {
  try {
    if (value === null) sessionStorage.removeItem(SESSION_KEY);
    else sessionStorage.setItem(SESSION_KEY, value ? "1" : "0");
  } catch {
    // A blocked storage only costs the pick.
  }
}

/** The default layer: the `cachedOnly` setting, however it was stored. */
export function defaultCacheOnly(
  settings: Record<string, unknown> | null | undefined
): boolean {
  return settingBool(settings, "cachedOnly");
}

/**
 * The value a list uses: its page layer (null when the page names none),
 * then this tab's pick, then the setting. A session pick that agrees with the
 * default is dropped here, so the default's next change carries it along.
 */
export function effectiveCacheOnly(
  pageValue: boolean | null,
  settings: Record<string, unknown> | null | undefined
): boolean {
  if (pageValue !== null) return pageValue;
  const fallback = defaultCacheOnly(settings);
  const session = sessionCacheOnly();
  if (session === null) return fallback;
  if (session === fallback) {
    setSessionCacheOnly(null);
    return fallback;
  }
  return session;
}
