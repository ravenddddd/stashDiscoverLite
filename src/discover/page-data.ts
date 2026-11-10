/**
 * The page's fetch orchestration: which datasets a view needs, the progressive
 * load (every dataset repaints as it arrives), the refresh sweep and the poll
 * that waits for a batch to settle.
 *
 * The page shell owns painting and the source select; both register here, so
 * this module never imports the shell that imports it.
 */
import { clearAllImgFail } from "@/stores/image-fail";
import { cacheInvalidate } from "./data/cache";
import {
  getDiscoverData,
  getLatestData,
  getTrendingData,
  getTrendingPerformers,
  resolveBase,
} from "./data/datasets";
import { invalidateLocalMemos } from "./data/source";
import {
  MAX_STREAM_PAGE_SIZE,
  pageSize,
  pageState as state,
  toNum,
} from "./state";

interface DatasetOptions {
  force?: boolean;
  onProgress?: ((done: number, total: number) => void) | null;
  /** The window a streamed list is read with. */
  offset?: number;
  limit?: number;
}

interface DatasetResult {
  fetchedAt?: number;
  boxes?: unknown[];
  [key: string]: unknown;
}

type Dataset = (options: DatasetOptions) => Promise<DatasetResult>;

const DATASETS: Record<string, Dataset> = {
  latest: (options) =>
    getDiscoverData(options) as unknown as Promise<DatasetResult>,
  newest: (options) =>
    getLatestData(options) as unknown as Promise<DatasetResult>,
  trending: (options) =>
    getTrendingData(options) as unknown as Promise<DatasetResult>,
  trendingPerf: (options) =>
    getTrendingPerformers(options) as unknown as Promise<DatasetResult>,
};

/** The datasets that answer one window of a source list, not the whole thing. */
const PAGED_DATASETS = new Set(["newest", "trending"]);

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
  if (key === "latest") state.progress = null;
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
      onProgress: key === "latest" ? updateFetchProgress : null,
      offset: window.offset,
      limit: window.limit,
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
      if (key === "latest") state.progress = null;
      state.fetchedAt = Math.max(state.fetchedAt, result.fetchedAt || 0);
      if (key === "latest") {
        state.boxes = result.boxes || [];
        syncSource();
      }
      repaint();
    })
    .catch((error: unknown) => {
      if (!current()) return;
      state.loading[key] = false;
      if (key === "latest") state.progress = null;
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
      return ["latest", "newest", "trending", "trendingPerf"];
    case "latest":
      return ["latest"];
    case "newest":
      return ["newest"];
    case "trending":
      return ["trending"];
    case "performers":
      return ["latest", "trendingPerf"];
    case "perfFilter":
      return ["latest"];
    case "studioFilter":
      return ["latest"];
    case "tagFilter":
      return ["latest"];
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
    // Only repaint while the current view shows `latest` and is still loading,
    // so typing on the settings view is not interrupted.
    if (
      state.loading.latest &&
      state.progress &&
      viewDataKeys(state.view).indexOf("latest") >= 0
    ) {
      repaint();
    }
  }, 400);
}

/** Calls `done` once none of `keys` is loading; a minute caps the wait. */
export function pollSettled(keys: string[], done: () => void): void {
  const timer = setInterval(() => {
    const busy = keys.some((key) => state.loading[key]);
    if (!busy) {
      clearInterval(timer);
      done();
    }
  }, 150);
  setTimeout(() => {
    clearInterval(timer);
    done();
  }, 60_000);
}

/**
 * The refresh entry point: drop the cache and the local memos, then refetch.
 * The image-failure cache is cleared too — a transient network error would
 * otherwise keep the new cards' covers empty after the refresh (2026-10-31).
 */
export function refreshAll(): Promise<unknown> {
  return resolveBase().then((base: { source: { host: string } }) => {
    cacheInvalidate(base.source.host);
    invalidateLocalMemos();
    clearAllImgFail();
    return base;
  });
}

export function doRefresh(): void {
  if (state.refreshing) return;
  // The narrow screen makes the whole title clickable; a second click within
  // two seconds is a double tap, not a second refresh (2026-10-27).
  const now = Date.now();
  if (now - (state.lastRefreshAt || 0) < 2000) return;
  state.lastRefreshAt = now;
  state.refreshing = true;
  repaint();
  refreshAll()
    .then(() => {
      const keys = viewDataKeys("overview");
      state.d = {};
      state.err = {};
      state.fetchedAt = 0;
      ensureData(keys, true);
      pollSettled(keys, () => {
        state.refreshing = false;
        repaint();
      });
    })
    .catch((error: unknown) => {
      state.refreshing = false;
      state.err.latest = error;
      repaint();
    });
}
