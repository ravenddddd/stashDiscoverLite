/**
 * Whether the lists include scenes that are not released yet.
 *
 * Three layers, highest first:
 *   page    — the address's `upcoming` parameter: this page only, never saved
 *   session — this browser tab's pick (`sessionStorage`), set by the head button
 *   default — the `includeUpcoming` plugin setting, the saved answer
 *
 * The page layer lives in the URL because that is how Stash's own list filters
 * behave: a reload, a link or the back button reproduces the same list, and
 * leaving the page forgets the choice. The session layer exists for "this tab,
 * for now" without touching the saved default.
 *
 * The session keeps only a value that differs from the default. Once it says
 * the same thing as the default it is dropped, so a later change to the
 * default carries the session along instead of being shadowed forever.
 */
import { settingFlag } from "@/config/plugin-settings";

const SESSION_KEY = "SDR:releasedPick";
const PARAM = "upcoming";

/** The `upcoming` parameter's value, or null when the address names none. */
export function includeUpcomingFromSearch(search: string): boolean | null {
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
export function sessionIncludeUpcoming(): boolean | null {
  try {
    const value = sessionStorage.getItem(SESSION_KEY);
    if (value === "1") return true;
    if (value === "0") return false;
  } catch {
    // A blocked storage only costs the pick.
  }
  return null;
}

export function setSessionIncludeUpcoming(value: boolean | null): void {
  try {
    if (value === null) sessionStorage.removeItem(SESSION_KEY);
    else sessionStorage.setItem(SESSION_KEY, value ? "1" : "0");
  } catch {
    // A blocked storage only costs the pick.
  }
}

/** The default layer: the `includeUpcoming` setting, however it was stored. */
export function defaultIncludeUpcoming(
  settings: Record<string, unknown> | null | undefined
): boolean {
  return settingFlag(settings?.includeUpcoming);
}

/**
 * The value a page uses, given its own page-layer value (null when the address
 * does not name one), then this tab's pick, then the setting.
 *
 * A session pick that agrees with the default is dropped here: it no longer
 * says anything, and dropping it lets the default's next change carry the
 * session with it.
 */
export function effectiveIncludeUpcoming(
  pageValue: boolean | null,
  settings: Record<string, unknown> | null | undefined
): boolean {
  if (pageValue !== null) return pageValue;
  const fallback = defaultIncludeUpcoming(settings);
  const session = sessionIncludeUpcoming();
  if (session === null) return fallback;
  if (session === fallback) {
    setSessionIncludeUpcoming(null);
    return fallback;
  }
  return session;
}

/** The same resolution, reading the page layer off an address. */
export function resolveIncludeUpcoming(
  settings: Record<string, unknown> | null | undefined,
  search: string
): boolean {
  return effectiveIncludeUpcoming(includeUpcomingFromSearch(search), settings);
}

/**
 * `url` with the `upcoming` parameter set, or removed when the value is null.
 * The rest of the query (the endpoint, the tab, the page) is kept as it is.
 */
export function withUpcomingParam(
  url: string,
  includeUpcoming: boolean | null
): string {
  const hashAt = url.indexOf("#");
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const body = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const queryAt = body.indexOf("?");
  const path = queryAt >= 0 ? body.slice(0, queryAt) : body;
  const params = new URLSearchParams(
    queryAt >= 0 ? body.slice(queryAt + 1) : ""
  );
  if (includeUpcoming === null) params.delete(PARAM);
  else params.set(PARAM, includeUpcoming ? "1" : "0");
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${hash}`;
}
