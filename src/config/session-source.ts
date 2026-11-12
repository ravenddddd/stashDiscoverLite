/**
 * The source this browser tab is reading from, when it is not the first one in
 * the settings' order.
 *
 * A session fact, not a preference: it lives in `sessionStorage`, so it holds
 * for this tab across reloads and disappears when the tab closes, and another
 * tab keeps the settings' own order. The value is an endpoint; a source that
 * is not configured, or is switched off in the settings, is ignored by the
 * order module.
 */
const KEY = "SDL:sourcePick";

export function sessionSource(): string {
  try {
    return sessionStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function setSessionSource(endpoint: string): void {
  try {
    if (endpoint) sessionStorage.setItem(KEY, endpoint);
    else sessionStorage.removeItem(KEY);
  } catch {
    // A blocked storage only costs the pick.
  }
}

export function clearSessionSource(): void {
  setSessionSource("");
}
