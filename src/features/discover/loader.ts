/**
 * The switch-gated loader for the Discover page module.
 *
 * `discover.js` is injected only when `enableDiscoverPage` is on, so a
 * disabled install pays nothing for it: no script parse, no page code, no
 * queries. The nav entry and route shell register synchronously from a cached
 * flag; this module refreshes that cache from the real setting and corrects
 * within one load.
 */
import { getPluginSettings } from "@/config/settings";
import { PLUGIN_ID } from "@/constants";
import { appUrl } from "@/lib/url";

const DISCOVER_CACHE_KEY = "SDR:discoverOn";

export function discoverCachedOn(): boolean {
  try {
    return localStorage.getItem(DISCOVER_CACHE_KEY) !== "0";
  } catch {
    return true;
  }
}

let injected = false;

export function injectDiscoverScript(force = false): void {
  if (injected && !force) return;
  injected = true;
  const script = document.createElement("script");
  // The assets endpoint sends no cache headers (unlike /javascript and /css,
  // which revalidate), so a timestamp keeps a plugin update from serving a
  // stale discover.js.
  script.src = `${appUrl(`/plugin/${PLUGIN_ID}/assets/discover.js`)}?t=${Date.now()}`;
  script.onerror = () => {
    console.warn(
      "[SDR] discover.js failed to load — check the plugin directory"
    );
  };
  document.head.appendChild(script);
}

export function maybeLoadDiscover(): void {
  const cachedOn = discoverCachedOn();
  if (cachedOn) injectDiscoverScript(); // immediate: lands in the early script wave
  getPluginSettings()
    .then((settings) => {
      let on: unknown = settings?.enableDiscoverPage;
      // Stash only records plugin settings the user has touched: a fresh
      // install has no entry, and the yml default is true.
      if (on === undefined || on === null) on = true;
      if (on === "true") on = true;
      if (on === "false") on = false;
      try {
        localStorage.setItem(DISCOVER_CACHE_KEY, on ? "1" : "0");
      } catch {
        /* a full storage only costs one stale load */
      }
      if (on) {
        if (!cachedOn) injectDiscoverScript();
      } else if (cachedOn) {
        // The cached flag said on but the switch is off: hide the entry now;
        // the next load skips registration entirely.
        window.dispatchEvent(new CustomEvent("sdr:discover-disabled"));
      }
    })
    .catch((error: unknown) => {
      console.warn("[SDR] discover setting check failed:", error);
    });
}
