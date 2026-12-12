/**
 * The source this browser reads from, when it is not the first one in the
 * settings' order.
 *
 * The pick lives in `localStorage`, so it holds for every tab of this browser
 * and across reloads; another browser or device keeps the settings' own order.
 * It is still not a preference: the order's first enabled source is the
 * default, and choosing that source clears the pick again. A pick that names a
 * source which is gone from the settings, or is switched off there, changes
 * nothing — the order module ignores it.
 */
const KEY = "SDL:sourcePick";

export function sourcePick(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function setSourcePick(endpoint: string): void {
  try {
    if (endpoint) localStorage.setItem(KEY, endpoint);
    else localStorage.removeItem(KEY);
  } catch {
    // A blocked storage only costs the pick.
  }
}
