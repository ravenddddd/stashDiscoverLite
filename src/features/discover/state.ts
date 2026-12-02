/**
 * The Discover page's own state and preferences.
 *
 * `pageState` is one mutable object the page's renderer reads and writes —
 * moving it here does not change that; it is the first thing every other page
 * module will import. Preferences live in `localStorage` under the page's own
 * prefix, and a write is mirrored to the server store through a handler the
 * page registers (the store bridge belongs to the main bundle).
 */
import type { SceneStateFilter } from "@/config/scene-state";
import type {
  PerformerSortDir,
  PerformerSortKey,
  PerformerSource,
} from "@/config/performer-route";
import type { PerformerGender } from "@/config/performer-filter";
import type { SortDir, SortKey } from "@/config/sort";
import { t } from "@/lib/i18n";

export const LS_PREFIX = "SDL:dp:";

/** The dataset cache, errors and loading marks live in `pageState`. */
export interface PageState {
  /** overview|latest|newest|trending|performers|settings|perfFilter */
  view: string;
  /** The films tab's last mode (latest|newest|trending). */
  filmsMode: string;
  /** The performers tab's list (local|co|hot), a page layer from `?mode=`. */
  perfSource: PerformerSource;
  /** The performers sort control's key; empty is the list's natural order. */
  perfSort: PerformerSortKey;
  perfSortDir: PerformerSortDir;
  /** The `random` sort's seed; null for the other sorts. */
  perfSeed: number | null;
  /** The performers view's page-layer filters (config/performer-filter). */
  perfGender: PerformerGender | null;
  perfTrans: boolean | null;
  perfLib: boolean | null;
  /** Dataset cache: subscribed, newest, trending, cached, performers. */
  d: Record<string, unknown>;
  /** Per-dataset failures; a retry clears the entry. */
  err: Record<string, unknown>;
  loading: Record<string, unknown>;
  /**
   * Per-dataset re-reads that keep their rows on screen: the quick first
   * paint while the fresh read lands, a background refresh after `Sync`, and
   * the reader's retry after a failed one. The status line says "refreshing"
   * instead of drawing the loading panel.
   */
  refreshing: Record<string, unknown>;
  /** Latest fetch progress, for the loading line. */
  progress: { done: number; total: number } | null;
  /** Newest fetch, for the header's relative time. */
  search: string;
  /**
   * Counts the search mode's reads: a submitted term, or one an address
   * named. The mode reads nothing on its own, so this is what the view
   * watches — the term alone cannot say "ask again" when it is unchanged.
   */
  searchRun: number;
  page: number;
  /**
   * Per streamed dataset, the first offset the store answered with nothing.
   *
   * The pager offers one page past the rows it knows (a read fills exactly
   * the window it was asked for, so the count alone would stop it on the page
   * it just drew). When that extra page comes back empty, this is where the
   * list really ends — the view caps the pager there instead of offering a
   * page that can only be empty again. Cleared when the dataset is.
   */
  ceilings: Record<string, number>;
  /** The list's sort key, from the address or the view's default. */
  sortKey: SortKey;
  /** Its direction (`asc` or `desc`). */
  sortDir: SortDir;
  /** The shuffle seed, when the sort is `random`; 0 otherwise. */
  sortSeed: number;
  /** The configured stash-boxes, for the source select. */
  boxes: unknown[];
  /** Performer-filter view: the actorsWithNew group it came from. */
  perfGroup: unknown;
  /** The performer id the URL names, for a deep link into the filter view. */
  perfId: string | null;
  /** The source that link came from, when it is not the selected one. */
  perfEndpoint: string | null;
  /** The performer page's tab, as the address names it (`scenes`, `recent`). */
  perfTab: string | null;
  /** The view the performer filter came from, for its back button. */
  perfFrom: string | null;
  /** Studio-filter view: the studio the address names, and its source. */
  studioId: string | null;
  studioEndpoint: string | null;
  /** The studio page's tab, as the address names it (`scenes`, `recent`). */
  studioTab: string | null;
  /** Tag-filter view: the tag the address names, and its source. */
  tagId: string | null;
  tagEndpoint: string | null;
  /** The tag page's tab, as the address names it (`scenes`, `recent`). */
  tagTab: string | null;
  /**
   * The page layer of the source choice for the list views: the address's
   * `endpoint` parameter, or null when the session pick (or the settings'
   * order) answers. Never saved.
   */
  sourceEndpoint: string | null;
  /**
   * The page layer of the released filter: what the address's `upcoming`
   * parameter says, or null when it names nothing (see
   * `config/released-preference`). Never saved.
   */
  includeUpcoming: boolean | null;
  /**
   * The page layer of the tri-state scene filter (config/scene-state): what
   * the address's `state` parameter says, or null when it names nothing (the
   * session pick and the setting answer then).
   */
  sceneState: SceneStateFilter | null;
  /** The filter dialog's criteria, as the address's `c=` entries. */
  criteria: string[];
  /** The page layer of cache-only (config/cache-preference). */
  cacheOnly: boolean | null;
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
  filmsMode: "subscribed",
  perfSource: "co",
  perfSort: "",
  perfSortDir: "asc",
  perfSeed: null,
  perfGender: null,
  perfTrans: null,
  perfLib: null,
  d: {},
  err: {},
  loading: {},
  refreshing: {},
  progress: null,
  search: "",
  searchRun: 0,
  page: 1,
  ceilings: {},
  sortKey: "date",
  sortDir: "desc",
  sortSeed: 0,
  boxes: [],
  perfGroup: null,
  perfId: null,
  perfEndpoint: null,
  perfTab: null,
  perfFrom: null,
  studioId: null,
  studioEndpoint: null,
  studioTab: null,
  tagId: null,
  tagEndpoint: null,
  tagTab: null,
  sourceEndpoint: null,
  includeUpcoming: null,
  sceneState: null,
  cacheOnly: null,
  criteria: [],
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

/** The list page size when the preference names none (Stash's own default). */
export const DEFAULT_PAGE_SIZE = 40;

/** The most rows one `catalog.stream` call answers; the server clamps here. */
export const MAX_STREAM_PAGE_SIZE = 500;

/**
 * The page size the lists are drawn at.
 *
 * One reader, so the paged reads (`page-data`) and the lists that show their
 * windows (`views/scene-feed`) cannot ask for different sizes.
 */
export function pageSize(): number {
  const size = toNum(dpPrefs().perPage, DEFAULT_PAGE_SIZE);
  return size > 0 ? size : DEFAULT_PAGE_SIZE;
}

export function lookbackText(days: number): string {
  // The range is always finite; zero takes the default, as everywhere else.
  return t("dp.lookback.days", { n: days > 0 ? days : 30 });
}

export function dpSetPrefs(patch: Prefs): boolean {
  try {
    const prefs = dpPrefs();
    for (const key of Object.keys(patch || {})) prefs[key] = patch[key];
    const raw = JSON.stringify(prefs);
    localStorage.setItem(`${LS_PREFIX}prefs`, raw);
    return true;
  } catch (error) {
    // A full quota used to be swallowed, and the change looked applied until
    // the next reload.
    console.warn("[SDL] prefs write failed:", error);
    return false;
  }
}
