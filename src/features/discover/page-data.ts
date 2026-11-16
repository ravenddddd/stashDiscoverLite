/**
 * The page's fetch orchestration: which datasets a view needs, the progressive
 * load (every dataset repaints as it arrives), the refresh sweep and the poll
 * that waits for a batch to settle.
 *
 * The page shell owns painting and the source select; both register here, so
 * this module never imports the shell that imports it.
 */
import {
  getCachedData,
  getCachedPerformers,
  getDiscoverData,
  getLatestData,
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
  // Read only when the reader submits a term (`submitSearch`), never when the
  // view opens: `viewDataKeys("search")` names no dataset.
  search: (options) =>
    getSourceSearch(options) as unknown as Promise<DatasetResult>,
};

/** The datasets that answer one window of a source list, not the whole thing. */
const PAGED_DATASETS = new Set(["newest", "trending", "cached"]);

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
 * One dataset read, as a promise.
 *
 * `ensureData` is the fire-and-forget loop the page uses; this is the same
 * read with its promise, for the callers that must hold still until the rows
 * are there (the scene dialog's page edges). A read started while another is
 * in flight wins: the older answer is dropped rather than painted over the
 * newer one, which is what a fast page turn would do otherwise.
 */
export function loadDataset(key: string, force?: boolean): Promise<void> {
  const load = DATASETS[key];
  if (!load) return Promise.resolve();
  if (!force) {
    if (state.d[key]) return Promise.resolve();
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
  if (!state.d[key]) delete state.ceilings[key];
  state.loading[key] = true;
  state.err[key] = null;
  if (key === "subscribed") state.progress = null;
  // A list that already has rows dims them while the next window lands; one
  // without rows draws the loading panel from the same fact.
  if (state.d[key]) repaint();

  const window = windowFor(key);
  // A dataset that throws on the way in (no source resolved, a module not
  // configured) must land in `state.err` like a failed read, not escape to
  // whoever asked for the data.
  let pending: Promise<DatasetResult>;
  try {
    pending = load({
      force: !!force,
      onProgress: key === "subscribed" ? updateFetchProgress : null,
      offset: window.offset,
      limit: window.limit,
      // Every paged list is ordered by the store, in the page's sort.
      sort: PAGED_DATASETS.has(key) ? state.sortKey : undefined,
      direction: PAGED_DATASETS.has(key) ? state.sortDir : undefined,
      seed: PAGED_DATASETS.has(key) ? state.sortSeed : undefined,
      q: state.search || undefined,
    });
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
      if (key === "subscribed") state.progress = null;
      state.err[key] = error;
      repaint();
    });

  inflight[key] = read;
  void read.then(() => {
    if (inflight[key] === read) inflight[key] = undefined;
  });
  return read;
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
    case "performers":
      return ["subscribed", "trendingPerf", "cachedPerf"];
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
