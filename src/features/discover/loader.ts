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

/** How the readiness handshake ends: the page mounted, or the switch is off. */
export type DiscoverSignal = "ready" | "disabled";

let settle: ((state: DiscoverSignal) => void) | null = null;
let settled: DiscoverSignal | null = null;
const signal = new Promise<DiscoverSignal>((resolve) => {
  settle = resolve;
});

/**
 * One promise for the route shell to await.
 *
 * The page module is a separate script; it resolves this right after it
 * publishes `discoverMount`. The shell needs no polling: awaiting beats
 * racing an event against React's effect timing.
 */
export function discoverSignal(): Promise<DiscoverSignal> {
  return signal;
}

/** The page module calls this through `window.SDR` once it has mounted. */
export function markDiscoverReady(): void {
  if (settled) return;
  settled = "ready";
  settle?.("ready");
}

/** The cached flag said on but the real setting says off. */
export function markDiscoverDisabled(): void {
  if (!settled) {
    settled = "disabled";
    settle?.("disabled");
  }
  // The event is how a nav item (and a shell mounted before the settings
  // fetch finished) hides immediately; the promise is only read once.
  window.dispatchEvent(new CustomEvent("sdr:discover-disabled"));
}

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
        markDiscoverDisabled();
      }
    })
    .catch((error: unknown) => {
      console.warn("[SDR] discover setting check failed:", error);
    });
}
