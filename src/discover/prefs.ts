/**
 * The Discover page's preferences bridge to the main bundle.
 *
 * The page and the tab share one preferences blob (see `dpSetPrefs`); the main
 * bundle persists it in the plugin store, and this is the seam that reaches it.
 * Without the bridge — an older install, or a host without Python — every call
 * is a no-op and the page keeps its settings in `localStorage` alone.
 */
interface Bridge {
  prefs?(raw: string): void;
  prefsReset?(): void;
}

/** The server bridge, owned by the main bundle. */
export function storeBridge(): Bridge | null {
  const api = window as Window & { SDR?: { store?: Bridge } };
  return api.SDR?.store ?? null;
}

export function storePrefs(raw: string): void {
  storeBridge()?.prefs?.(raw);
}

export function storePrefsReset(): void {
  storeBridge()?.prefsReset?.();
}
