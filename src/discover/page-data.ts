/**
 * The page's fetch orchestration: which datasets a view needs, the progressive
 * load (every dataset repaints as it arrives), the refresh sweep and the poll
 * that waits for a batch to settle.
 *
 * The page shell owns painting and the source select; both register here, so
 * this module never imports the shell that imports it.
 */
import { clearAllImgFail } from "./bridge";
import { cacheInvalidate } from "./data/cache";
import {
  getDiscoverData,
  getStudioData,
  getTrendingData,
  getTrendingPerformers,
  resolveBase,
} from "./data/datasets";
import { invalidateLocalMemos } from "./data/source";
import { emitUnread } from "./stores";
import { pageState as state } from "./state";

interface DatasetOptions {
  force?: boolean;
  onProgress?: ((done: number, total: number) => void) | null;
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
  trending: (options) =>
    getTrendingData(options) as unknown as Promise<DatasetResult>,
  studios: (options) =>
    getStudioData(options) as unknown as Promise<DatasetResult>,
  trendingPerf: (options) =>
    getTrendingPerformers(options) as unknown as Promise<DatasetResult>,
};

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
      return ["latest", "trending", "studios", "trendingPerf"];
    case "latest":
    case "preview":
    case "follow":
      return ["latest"];
    case "trending":
      return ["trending"];
    case "studios":
      return ["studios"];
    case "performers":
      return ["latest", "trendingPerf"];
    case "perfFilter":
      return ["latest"];
    case "studioFilter":
      return ["studios"];
    default:
      return [];
  }
}

export function ensureData(keys: string[], force?: boolean): void {
  for (const key of keys) {
    const load = DATASETS[key];
    if (!load) continue;
    if (state.d[key] && !force) continue;
    if (state.loading[key]) continue;
    // After a failure, wait for the reader's retry instead of looping.
    if (state.err[key] && !force) continue;
    state.loading[key] = true;
    state.err[key] = null;
    if (key === "latest") state.progress = null;
    load({
      force: !!force,
      onProgress: key === "latest" ? updateFetchProgress : null,
    })
      .then((result) => {
        state.d[key] = result;
        state.loading[key] = false;
        if (key === "latest") state.progress = null;
        state.fetchedAt = Math.max(state.fetchedAt, result.fetchedAt || 0);
        if (key === "latest") {
          state.boxes = result.boxes || [];
          syncSource();
        }
        emitUnread();
        repaint();
      })
      .catch((error: unknown) => {
        state.loading[key] = false;
        if (key === "latest") state.progress = null;
        state.err[key] = error;
        repaint();
      });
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
