/**
 * The page's fetch orchestration: which datasets a view needs, the progressive
 * load (every dataset repaints as it arrives), the refresh sweep and the poll
 * that waits for a batch to settle.
 *
 * The page shell owns painting and the source select; both register here, so
 * this module never imports the shell that imports it.
 */
import { pluginErrorMessage } from "@/api/plugin-op";
import { t } from "@/lib/i18n";
import { toast } from "@/ui/toast";
import {
  getCachedData,
  getCachedPerformers,
  getCoStarsData,
  getDiscoverData,
  getLatestData,
  getPerformersData,
  getSourceSearch,
  getTrendingData,
  getTrendingPerformers,
} from "./data/datasets";
import {
  MAX_STREAM_PAGE_SIZE,
  pageSize,
  pageState as state,
  toNum,
} from "./state";
import { overviewDataKeys } from "@/config/overview-layout";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";

interface DatasetOptions {
  force?: boolean;
  /** Answer from the stored rows only; the fresh read follows. */
  quick?: boolean;
  onProgress?: ((done: number, total: number) => void) | null;
  /** The window a streamed list is read with. */
  offset?: number;
  limit?: number;
  /** The stored-rows order (config/sort); paged lists are server-ordered. */
  sort?: string;
  direction?: "asc" | "desc";
  /** The shuffle seed, for `sort=random`. */
  seed?: number;
  /** The page layer's search (config/search). */
  q?: string;
}

interface DatasetResult {
  fetchedAt?: number;
  boxes?: unknown[];
  [key: string]: unknown;
}

type Dataset = (options: DatasetOptions) => Promise<DatasetResult>;

const DATASETS: Record<string, Dataset> = {
  subscribed: (options) =>
    getDiscoverData(options) as unknown as Promise<DatasetResult>,
  newest: (options) =>
    getLatestData(options) as unknown as Promise<DatasetResult>,
  trending: (options) =>
    getTrendingData(options) as unknown as Promise<DatasetResult>,
  trendingPerf: (options) =>
    getTrendingPerformers(options) as unknown as Promise<DatasetResult>,
  cachedPerf: (options) =>
    getCachedPerformers(options) as unknown as Promise<DatasetResult>,
  cached: (options) =>
    getCachedData(options) as unknown as Promise<DatasetResult>,
  performers: (options) =>
    getPerformersData(options) as unknown as Promise<DatasetResult>,
  coStars: (options) =>
    getCoStarsData(options) as unknown as Promise<DatasetResult>,
  // Read only when the reader submits a term (`submitSearch`), never when the
  // view opens: `viewDataKeys("search")` names no dataset.
  search: (options) =>
    getSourceSearch(options) as unknown as Promise<DatasetResult>,
};

/** The datasets that answer one window of a source list, not the whole thing. */
const PAGED_DATASETS = new Set(["newest", "trending", "cached", "performers"]);

/**
 * The window a paged dataset is read with: the page the list is on, at the
 * page size the toolbar shows.
 *
 * The read and the pager must agree on both numbers, so they come from the
 * same place: `pageSize()` and the list's own page number. The server clamps
 * one call at `MAX_STREAM_PAGE_SIZE` rows, so a larger page size is read in
 * chunks of that.
 */
function windowFor(key: string): {
  page: number;
  offset?: number;
  limit?: number;
} {
  if (!PAGED_DATASETS.has(key)) return { page: 1 };
  const limit = Math.min(pageSize(), MAX_STREAM_PAGE_SIZE);
  const page = Math.max(1, toNum(state.page, 1));
  return { page, offset: (page - 1) * limit, limit };
}

/** A dataset's latest read; a key only ever keeps the last one to land. */
const generations: Record<string, number> = {};
const inflight: Record<string, Promise<void> | undefined> = {};

/**
 * Datasets whose stored rows can be the first paint.
 *
 * These are the reads that make the store fresh before answering — the
 * ownership mirror, the entity mirror and a source head walk. The quick form
 * skips all three and answers from the rows at hand. The performer datasets
 * are plain local reads already, and the source search answers one term.
 */
const QUICK_DATASETS = new Set(["subscribed", "newest", "trending", "cached"]);

/** The read's inputs, shared by the quick first paint and the fresh read. */
function readOptions(
  key: string,
  force: boolean,
  quick: boolean
): DatasetOptions {
  const window = windowFor(key);
  return {
    force: force,
    quick: quick,
    onProgress: key === "subscribed" ? updateFetchProgress : null,
    offset: window.offset,
    limit: window.limit,
    // Every paged list is ordered by the store, in the page's sort.
    sort: PAGED_DATASETS.has(key) ? state.sortKey : undefined,
    direction: PAGED_DATASETS.has(key) ? state.sortDir : undefined,
    seed: PAGED_DATASETS.has(key) ? state.sortSeed : undefined,
    q: state.search || undefined,
  };
}

/** The rows a dataset's result paints; an empty answer is not worth showing. */
function paintedRows(key: string, result: DatasetResult): unknown[] {
  const rows = key === "subscribed" ? result.latest : result.items;
  return Array.isArray(rows) ? rows : [];
}

/** A failed refresh says why once per key per ten seconds, not once a poll. */
const failureToasts: Record<string, number> = {};
const FAILURE_TOAST_GAP_MS = 10_000;

function toastRefreshFailure(key: string, error: unknown): void {
  const now = Date.now();
  if (now - (failureToasts[key] ?? 0) < FAILURE_TOAST_GAP_MS) return;
  failureToasts[key] = now;
  toast(
    t("dp.pager.refreshFailedToast", { message: pluginErrorMessage(error) }),
    { variant: "danger" }
  );
}

/**
 * The page's first paint for a cold dataset.
 *
 * The same read with `quick`: the server answers from what the store already
 * holds without refreshing the mirrors or walking the source. It only paints;
 * the fresh read started beside it replaces the rows when it lands, and if
 * that lands first this answer is dropped. A window with no rows is not
 * painted — an empty list flashing before the real one is worse than the
 * spinner.
 */
function paintQuick(key: string, current: () => boolean): void {
  const load = DATASETS[key];
  if (!load) return;
  let pending: Promise<DatasetResult>;
  try {
    pending = load(readOptions(key, false, true));
  } catch {
    return;
  }
  pending
    .then((result) => {
      if (!current() || state.d[key]) return;
      if (paintedRows(key, result).length === 0) return;
      state.d[key] = result;
      // The fresh read is still running: the list is refreshing, not loading.
      state.loading[key] = false;
      state.refreshing[key] = true;
      repaint();
    })
    .catch(() => undefined);
}

/**
 * One dataset read, as a promise.
 *
 * `ensureData` is the fire-and-forget loop the page uses; this is the same
 * read with its promise, for the callers that must hold still until the rows
 * are there (the scene dialog's page edges). A read started while another is
 * in flight wins: the older answer is dropped rather than painted over the
 * newer one, which is what a fast page turn would do otherwise.
 *
 * `background` is the refresh that keeps the rows: the reader sees the last
 * answer while the status line says it is being re-read, instead of the
 * loading panel.
 */
export function loadDataset(
  key: string,
  force?: boolean,
  background?: boolean
): Promise<void> {
  const load = DATASETS[key];
  if (!load) return Promise.resolve();
  const cold = !state.d[key];
  if (!force) {
    if (!cold) return Promise.resolve();
    const running = inflight[key];
    if (running) return running;
    // After a failure, wait for the reader's retry instead of looping.
    if (state.err[key]) return Promise.resolve();
  }

  generations[key] = (generations[key] ?? 0) + 1;
  const generation = generations[key];
  const current = (): boolean => generations[key] === generation;
  // A dataset that is not loaded yet is a new list, and a ceiling belongs to
  // the list it was measured on. A page turn keeps it: the rows did not move.
  if (cold) delete state.ceilings[key];
  // A background refresh keeps the rows on screen and says so in the status
  // line; a cold read has nothing to keep and draws the loading panel. A page
  // turn is a new window, so it keeps the shell's spinner too.
  const refreshing = background === true && !cold;
  state.loading[key] = !refreshing;
  state.refreshing[key] = refreshing;
  state.err[key] = null;
  if (key === "subscribed") state.progress = null;
  // A list that already has rows dims them while the next window lands; one
  // without rows draws the loading panel from the same fact.
  if (state.d[key]) repaint();

  const window = windowFor(key);
  // The cold first paint: the store answers with the rows it already holds
  // while the fresh read starts below.
  if (cold && !force && QUICK_DATASETS.has(key)) paintQuick(key, current);

  // A dataset that throws on the way in (no source resolved, a module not
  // configured) must land in `state.err` like a failed read, not escape to
  // whoever asked for the data.
  let pending: Promise<DatasetResult>;
  try {
    pending = load(readOptions(key, !!force, false));
  } catch (error) {
    pending = Promise.reject(error);
  }
  const read = pending
    .then((result) => {
      if (!current()) return;
      const rows = (result as { items?: unknown[] }).items;
      if (
        PAGED_DATASETS.has(key) &&
        (result as { refreshed?: boolean }).refreshed
      ) {
        // The list had expired, so the server answered the head whatever page
        // was asked for — and the reach it measured belongs to the old state.
        // Restart at page 1 with the rows it just re-confirmed.
        state.page = 1;
        delete state.ceilings[key];
      } else if (
        PAGED_DATASETS.has(key) &&
        window.page > 1 &&
        Array.isArray(rows) &&
        rows.length === 0
      ) {
        // The pager offered one page past the rows it knew of, and the store
        // has nothing there. Remember where the list really ends — so the
        // pager stops offering this page — and go back to the page that had
        // rows instead of drawing an empty one.
        if (typeof window.offset === "number") {
          state.ceilings[key] = window.offset;
        }
        state.page = window.page - 1;
        return loadDataset(key, true);
      }
      state.d[key] = result;
      state.loading[key] = false;
      state.refreshing[key] = false;
      if (key === "subscribed") state.progress = null;
      if (key === "subscribed") {
        state.boxes = result.boxes || [];
        syncSource();
      }
      repaint();
    })
    .catch((error: unknown) => {
      if (!current()) return;
      state.loading[key] = false;
      state.refreshing[key] = false;
      if (key === "subscribed") state.progress = null;
      state.err[key] = error;
      // The rows on screen survive a failed refresh: say why beside them
      // instead of replacing them with the error panel.
      if (state.d[key]) toastRefreshFailure(key, error);
      repaint();
    });

  inflight[key] = read;
  void read.then(() => {
    if (inflight[key] === read) inflight[key] = undefined;
  });
  return read;
}

/**
 * Re-read the datasets a view has while keeping their rows on screen.
 *
 * `Sync` just ran, or the reader pressed the retry beside a failed refresh:
 * the rows are stale but still worth reading. A key without rows is a cold
 * load and draws the panel as usual.
 */
export function refreshDatasets(keys: string[]): void {
  for (const key of keys) {
    if (state.d[key]) void loadDataset(key, true, true);
    else void loadDataset(key, true);
  }
}

/** The retry beside a failed background refresh: one key, rows kept. */
export function refreshDataset(key: string): void {
  refreshDatasets([key]);
}

let repaint: () => void = () => undefined;
let syncSource: () => void = () => undefined;

/** Registered by the shell once it has built the chrome. */
export function setDataHandlers(handlers: {
  repaint?: () => void;
  syncSource?: () => void;
}): void {
  if (handlers.repaint) repaint = handlers.repaint;
  if (handlers.syncSource) syncSource = handlers.syncSource;
}

/** The datasets a view draws from. */
export function viewDataKeys(view: string): string[] {
  switch (view) {
    case "overview":
      // Only the modules the reader kept: a section that is not on the page
      // must not cost a source request, nor fail loudly in the console.
      return overviewDataKeys(pluginSettingsSnapshot()?.overviewLayout);
    case "subscribed":
      return ["subscribed"];
    case "newest":
      return ["newest"];
    case "trending":
      return ["trending"];
    case "cached":
      return ["cached"];
    // The search reads only after the reader submits a term, so opening the
    // mode (or switching back to it) must not ask the source anything.
    case "search":
      return [];
    // The local list is aggregated and paged by the store; the other modes
    // still derive from the subscribed scenes in the browser.
    case "performers":
      // The local and co-star lists are aggregated and paged by the store;
      // the trending and cached lists still derive their cards here.
      return state.perfSource === "local" || state.perfSource === "co"
        ? ["performers"]
        : ["subscribed", "trendingPerf", "cachedPerf"];
    case "perfFilter":
      return ["subscribed"];
    case "studioFilter":
      return ["subscribed"];
    case "tagFilter":
      return ["subscribed"];
    default:
      return [];
  }
}

export function ensureData(keys: string[], force?: boolean): void {
  for (const key of keys) {
    void loadDataset(key, force);
  }
}

// Batch progress only repaints the loading text; throttled so a large fetch
// does not rebuild the page on every page of results (2026-10-26).
let progressTimer: ReturnType<typeof setTimeout> | null = null;

function updateFetchProgress(done: number, total: number): void {
  state.progress = { done, total };
  if (progressTimer) return;
  progressTimer = setTimeout(() => {
    progressTimer = null;
    // Only repaint while the current view shows the subscription dataset and is still loading,
    // so typing on the settings view is not interrupted.
    if (
      state.loading.subscribed &&
      state.progress &&
      viewDataKeys(state.view).indexOf("subscribed") >= 0
    ) {
      repaint();
    }
  }, 400);
}
