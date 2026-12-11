// @vitest-environment jsdom
/**
 * The page's read orchestration: the quick first paint, the fresh read that
 * replaces it, the background refresh that keeps its rows, and the failure
 * that says why beside them.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const datasets = vi.hoisted(() => ({
  getDiscoverData: vi.fn(),
  getLatestData: vi.fn(),
  getTrendingData: vi.fn(),
  getCachedData: vi.fn(),
  getSourceSearch: vi.fn(),
}));
vi.mock("@/features/scenes/data", () => datasets);

const toastApi = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => toastApi.toast(...args),
}));

import {
  enterDatasets,
  loadDataset,
  refreshDataset,
  rewindowDataset,
} from "@/features/discover/page-data";
import { pageState } from "@/features/core/state";

function deferred<T = unknown>(): {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Let the microtask queue run the `.then` handlers. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
}

function window(count: number): Record<string, unknown> {
  return {
    items: Array.from({ length: count }, (_, index) => ({ index })),
    offset: 0,
    limit: 40,
    count,
    total: count,
    stored: count,
  };
}

beforeEach(() => {
  pageState.d = {};
  pageState.err = {};
  pageState.loading = {};
  pageState.refreshing = {};
  pageState.page = 1;
  pageState.sortKey = "date";
  pageState.sortDir = "desc";
  pageState.sortSeed = 0;
  pageState.search = "";
  pageState.criteria = [];
  pageState.sourceEndpoint = null;
  localStorage.clear();
  toastApi.toast.mockClear();
  for (const fn of Object.values(datasets)) fn.mockReset();
});

describe("the quick first paint", () => {
  it("paints the stored rows while the fresh read is still running", async () => {
    const quick = deferred();
    const fresh = deferred();
    datasets.getLatestData
      .mockImplementationOnce(() => quick.promise)
      .mockImplementationOnce(() => fresh.promise);

    const read = loadDataset("newest");
    // The quick read runs first; the fresh one waits for it (serial).
    expect(datasets.getLatestData).toHaveBeenCalledTimes(1);
    expect(datasets.getLatestData.mock.calls[0]?.[0]).toMatchObject({
      quick: true,
    });

    quick.resolve(window(40));
    await flush();
    expect(pageState.d.newest).toMatchObject({ count: 40 });
    expect(pageState.refreshing.newest).toBe(true);
    expect(pageState.loading.newest).toBe(false);
    // Only now does the fresh read ask the server.
    expect(datasets.getLatestData).toHaveBeenCalledTimes(2);
    expect(datasets.getLatestData.mock.calls[1]?.[0]).toMatchObject({
      quick: false,
    });

    fresh.resolve(window(90));
    await read;
    expect(pageState.d.newest).toMatchObject({ count: 90 });
    expect(pageState.refreshing.newest).toBe(false);
  });

  it("does not paint an empty quick window", async () => {
    const fresh = deferred();
    datasets.getLatestData
      .mockImplementationOnce(() => Promise.resolve(window(0)))
      .mockImplementationOnce(() => fresh.promise);

    const read = loadDataset("newest");
    await flush();
    // An empty list flashing before the real one is worse than the spinner.
    expect(pageState.d.newest).toBeUndefined();
    expect(pageState.loading.newest).toBe(true);

    fresh.resolve(window(40));
    await read;
    expect(pageState.d.newest).toMatchObject({ count: 40 });
  });
});

describe("entering a view", () => {
  it("refreshes behind the rows when the question is unchanged", async () => {
    pageState.view = "newest";
    pageState.page = 1;
    datasets.getLatestData.mockResolvedValue(window(40));
    await loadDataset("newest", true);
    datasets.getLatestData.mockClear();

    enterDatasets(["newest"]);

    // The same window and inputs: the rows stay and the list refreshes.
    expect(datasets.getLatestData).toHaveBeenCalledTimes(1);
    expect(pageState.loading.newest).toBe(false);
    expect(pageState.refreshing.newest).toBe(true);
  });

  it("reads in front when the window changed", async () => {
    pageState.view = "newest";
    pageState.page = 1;
    datasets.getLatestData.mockResolvedValue(window(40));
    await loadDataset("newest", true);
    datasets.getLatestData.mockClear();
    pageState.page = 2;

    enterDatasets(["newest"]);

    // Another window is another list: the old rows are not this page's.
    expect(datasets.getLatestData).toHaveBeenCalledTimes(1);
    expect(pageState.d.newest).toBeUndefined();
    expect(pageState.loading.newest).toBe(true);
    expect(pageState.refreshing.newest).toBe(false);
  });

  it("reads in front when the Overview asks for its own window", async () => {
    pageState.view = "newest";
    pageState.page = 1;
    datasets.getLatestData.mockResolvedValue(window(40));
    await loadDataset("newest", true);
    datasets.getLatestData.mockClear();

    // The Overview's modules read 25 rows, the feed's page is 40: the same
    // key is a different window, and the module gets its own read.
    pageState.view = "overview";
    enterDatasets(["newest"]);

    expect(datasets.getLatestData).toHaveBeenCalledTimes(1);
    expect(pageState.loading.newest).toBe(true);
  });

  it("loads a key with no rows in front", () => {
    datasets.getLatestData.mockResolvedValue(window(40));

    enterDatasets(["newest"]);

    // A cold key starts with the store's own answer (the quick paint), then
    // reads fresh; the shell shows its loading panel until one paints.
    expect(datasets.getLatestData).toHaveBeenCalledWith(
      expect.objectContaining({ force: false, quick: true })
    );
    expect(pageState.loading.newest).toBe(true);
  });
});

describe("the background refresh", () => {
  it("keeps the rows and reports that it is refreshing", async () => {
    pageState.d.newest = window(40);
    const fresh = deferred();
    datasets.getLatestData.mockImplementationOnce(() => fresh.promise);

    const read = loadDataset("newest", true, true);
    expect(pageState.loading.newest).toBe(false);
    expect(pageState.refreshing.newest).toBe(true);
    expect(pageState.d.newest).toMatchObject({ count: 40 });

    fresh.resolve(window(90));
    await read;
    expect(pageState.d.newest).toMatchObject({ count: 90 });
    expect(pageState.refreshing.newest).toBe(false);
  });

  it("keeps the rows after a failure and says why once", async () => {
    pageState.d.newest = window(40);
    datasets.getLatestData.mockImplementation(() =>
      Promise.reject(new Error("source down"))
    );

    await loadDataset("newest", true, true);
    expect(pageState.d.newest).toMatchObject({ count: 40 });
    expect(pageState.refreshing.newest).toBe(false);
    expect(pageState.err.newest).toBeInstanceOf(Error);
    expect(toastApi.toast).toHaveBeenCalledTimes(1);

    // A second failure within ten seconds does not toast again.
    await loadDataset("newest", true, true);
    expect(toastApi.toast).toHaveBeenCalledTimes(1);
  });

  it("re-reads a paged list when its question changes", async () => {
    pageState.view = "search";
    pageState.search = "SSIS";
    pageState.d = { search: window(100) };
    datasets.getSourceSearch.mockImplementation(() =>
      Promise.resolve(window(100))
    );

    await loadDataset("search");
    expect(datasets.getSourceSearch).toHaveBeenCalledTimes(1);

    // The same rows answer the same question: nothing to read again.
    await loadDataset("search");
    expect(datasets.getSourceSearch).toHaveBeenCalledTimes(1);

    // The filter is part of the question, so the rows read without it are
    // a different list — a filter must not keep the unfiltered answer.
    pageState.criteria = [
      '{"type":"studios","modifier":"INCLUDES","value":["st1"]}',
    ];
    await loadDataset("search");
    expect(datasets.getSourceSearch).toHaveBeenCalledTimes(2);

    // So is the order.
    pageState.sortKey = "title";
    await loadDataset("search");
    expect(datasets.getSourceSearch).toHaveBeenCalledTimes(3);

    // And the source: another box is another answer to the same term.
    pageState.sourceEndpoint = "https://other/graphql";
    await loadDataset("search");
    expect(datasets.getSourceSearch).toHaveBeenCalledTimes(4);
  });

  it("re-windows the search after a filter change without asking the source", async () => {
    pageState.view = "search";
    pageState.search = "SSIS";
    pageState.d = { search: window(100) };
    datasets.getSourceSearch.mockImplementation(() =>
      Promise.resolve(window(100))
    );

    // A submitted term asks the source.
    await loadDataset("search", true);
    expect(datasets.getSourceSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ force: true })
    );

    // A filter narrows the stored window; the source is not asked again.
    pageState.criteria = [
      '{"type":"studios","modifier":"INCLUDES","value":["st1"]}',
    ];
    await rewindowDataset("search");
    expect(datasets.getSourceSearch).toHaveBeenCalledTimes(2);
    expect(datasets.getSourceSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ force: false })
    );
  });

  it("re-reads one key from the retry", () => {
    pageState.d.newest = window(40);
    datasets.getLatestData.mockImplementation(
      () => new Promise(() => undefined)
    );

    refreshDataset("newest");
    expect(pageState.refreshing.newest).toBe(true);
    expect(pageState.loading.newest).toBe(false);
  });
});
