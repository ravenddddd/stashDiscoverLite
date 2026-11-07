/**
 * The Discover page's own state and preferences.
 *
 * `pageState` is one mutable object the page's renderer reads and writes —
 * moving it here does not change that; it is the first thing every other page
 * module will import. Preferences live in `localStorage` under the page's own
 * prefix, and a write is mirrored to the server store through a handler the
 * page registers (the store bridge belongs to the main bundle).
 */
import { localDateStr } from "@/lib/dates";
import { t } from "@/lib/i18n";

export const LS_PREFIX = "SDR:dp:";
export const DP_LOOKBACK_DEFAULT = 30;

/** The dataset cache, errors and loading marks live in `pageState`. */
export interface PageState {
  /** overview|follow|latest|trending|preview|performers|studios|settings|perfFilter|studioFilter */
  view: string;
  /** Dataset cache: latest, trending, studios, trendingPerf. */
  d: Record<string, unknown>;
  /** Per-dataset failures; a retry clears the entry. */
  err: Record<string, unknown>;
  loading: Record<string, unknown>;
  /** Latest fetch progress, for the loading line. */
  progress: { done: number; total: number } | null;
  /** Newest fetch, for the header's relative time. */
  fetchedAt: number;
  search: string;
  page: number;
  /** The drill view's sort key, from the toolbar. */
  sort: string;
  /** The configured stash-boxes, for the source select. */
  boxes: unknown[];
  refreshing: boolean;
  /** When the last manual refresh started, for the double-tap guard. */
  lastRefreshAt?: number;
  /** Which follow group is open (accordion: at most one). */
  followOpenKey: string | null;
  /** Performer-filter view: the actorsWithNew group it came from. */
  perfGroup: unknown;
  /** The view the performer filter came from, for its back button. */
  perfFrom: string | null;
  /** Studio-filter view: the studio group it came from. */
  studioGroup: unknown;
  /** The floating performer modal's payload; null when closed. */
  perfModal: unknown;
  /** Card size: 0 compact, 1 standard, 2 large (scene grids only). */
  csize: number;
  /** The React shell's root and the container the current view paints into. */
  refs: PageRefs;
}

/** The two elements the non-React seams still reach for. */
export interface PageRefs {
  page: HTMLElement | null;
  content: HTMLElement | null;
}

export const pageState: PageState = {
  view: "overview",
  d: {},
  err: {},
  loading: {},
  progress: null,
  fetchedAt: 0,
  search: "",
  page: 1,
  sort: "date-desc",
  boxes: [],
  refreshing: false,
  followOpenKey: null,
  perfGroup: null,
  perfFrom: null,
  studioGroup: null,
  perfModal: null,
  csize: 1,
  refs: {
    page: null,
    content: null,
  },
};

// ─── The page's change signal ─────────────────────────────────────────────
// The data layer writes this object directly, so React cannot own it as
// component state. A version counter plus a listener set is enough for
// `useSyncExternalStore`: every write the page must paint ends with
// `notifyPage()`, and the shell re-renders.
let version = 0;
const listeners = new Set<() => void>();

/** The current version; a change here is what React subscribes to. */
export function pageVersion(): number {
  return version;
}

export function subscribePage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tells the shell that a value it renders has changed. */
export function notifyPage(): void {
  version++;
  for (const listener of listeners) listener();
}

export type Prefs = Record<string, unknown>;

export function dpPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}prefs`);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === "object" ? (parsed as Prefs) : {};
  } catch {
    return {};
  }
}

export function toNum(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * The page's own lookback window, independent of the plugin setting the
 * performer tab uses. A negative value means "back to the default".
 */
export function dpRecentDays(): number {
  const days = toNum(dpPrefs().recentDays, DP_LOOKBACK_DEFAULT);
  return days < 0 ? DP_LOOKBACK_DEFAULT : days;
}

export function lookbackText(days: number): string {
  return days > 0
    ? t("dp.lookback.days", { n: days })
    : t("dp.lookback.unlimited");
}

/** "Count preview releases too": off by default, and independent of the alerts switch. */
export function notifyPreviewScenes(): boolean {
  return dpPrefs().notifyPreviewScenes === true;
}

export function isPreviewScene(
  scene:
    | {
        release_date?: string | null;
      }
    | null
    | undefined
): boolean {
  return !!(
    scene?.release_date && scene.release_date > localDateStr(new Date())
  );
}

interface SceneDated {
  scene?: { id?: string | number; release_date?: string | null } | null;
}

/**
 * The scene set every count uses: previews are excluded unless the switch is
 * on. Generic so a caller keeps its own item type.
 */
export function notifyItems<T extends SceneDated>(
  group: { items?: T[] } | null | undefined
): T[] {
  const items = group?.items ?? [];
  if (notifyPreviewScenes()) return items;
  return items.filter((item) => !isPreviewScene(item.scene));
}

/** The newest release date in the group, under `notifyItems`' rule. */
export function notifyNewest(
  group: { items?: SceneDated[] } | null | undefined
): string {
  let best = "";
  for (const item of notifyItems(group)) {
    const date = item.scene?.release_date || "";
    if (date > best) best = date;
  }
  return best;
}

export function capPerActor(): number {
  return Math.max(1, toNum(dpPrefs().capPerActor, 2));
}

export function capPerStudio(): number {
  return Math.max(1, toNum(dpPrefs().capPerStudio, 2));
}

/** Set by the page: mirrors a preferences write into the server store. */
let prefsMirror: ((raw: string) => void) | null = null;

export function setPrefsMirror(handler: ((raw: string) => void) | null): void {
  prefsMirror = handler;
}

export function dpSetPrefs(patch: Prefs): boolean {
  try {
    const prefs = dpPrefs();
    for (const key of Object.keys(patch || {})) prefs[key] = patch[key];
    const raw = JSON.stringify(prefs);
    localStorage.setItem(`${LS_PREFIX}prefs`, raw);
    prefsMirror?.(raw);
    return true;
  } catch (error) {
    // A full quota used to be swallowed, and the change looked applied until
    // the next reload.
    console.warn("[SDR] prefs write failed:", error);
    return false;
  }
}

/**
 * One-time migration: the old `skipPreviewNotify` ("do not notify about
 * previews", default on) became `notifyPreviewScenes` ("count previews too",
 * default off). The defaults are equivalent, so only a user who explicitly
 * asked to be notified about previews (old value false) needs the new key set.
 */
export function migratePreviewPref(): void {
  const prefs = dpPrefs();
  // `in` is enough: the object comes from JSON, so no inherited keys.
  if (!("skipPreviewNotify" in prefs)) {
    return;
  }
  if (prefs.skipPreviewNotify === false) prefs.notifyPreviewScenes = true;
  delete prefs.skipPreviewNotify;
  try {
    localStorage.setItem(`${LS_PREFIX}prefs`, JSON.stringify(prefs));
  } catch {
    /* the mirror below still carries it to the server */
  }
  prefsMirror?.(JSON.stringify(prefs));
}
