/**
 * Whether the lists read the source or only what is cached.
 *
 * Three layers, highest first — the same shape as the released filter:
 *   page    — the address's `cached` parameter: this page only, never saved
 *   session — this browser tab's pick (`sessionStorage`), set by the head button
 *   default — the `cachedOnly` plugin setting, the saved answer
 *
 * "Cache only" does not forbid the plugin from talking to a source elsewhere;
 * it makes the *lists* read the stored rows only, so their pages and counts
 * are the cached subset. Pressing the session button drops the address's own
 * parameter, or the page layer would keep answering.
 */
import { settingBool } from "@/config/settings-registry";
import { withParam } from "@/lib/url";
import type { SceneStateFilter } from "@/config/scene-state";

const SESSION_KEY = "SDL:cachePick";
const PARAM = "cached";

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

/** The `cached` parameter's value, or null when the address names none. */
export function cacheOnlyFromSearch(search: string): boolean | null {
  try {
    const value = new URLSearchParams(search || "").get(PARAM);
    if (value === "1" || value === "true") return true;
    if (value === "0" || value === "false") return false;
  } catch {
    // A malformed address names nothing; the lower layers answer.
  }
  return null;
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
 * The value a list uses: its page layer (null when the address names none),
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

/** The same resolution, reading the page layer off an address. */
export function resolveCacheOnly(
  settings: Record<string, unknown> | null | undefined,
  search: string
): boolean {
  return effectiveCacheOnly(cacheOnlyFromSearch(search), settings);
}

/** `url` with the cache layer written, or removed when null. */
export function withCacheParam(url: string, cacheOnly: boolean | null): string {
  return withParam(
    url,
    PARAM,
    cacheOnly === null ? null : cacheOnly ? "1" : "0"
  );
}
