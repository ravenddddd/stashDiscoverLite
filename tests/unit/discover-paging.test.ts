// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const getLatestData = vi.fn();
const getTrendingData = vi.fn();
const getDiscoverData = vi.fn();
vi.mock("@/features/discover/data/datasets", () => ({
  getDiscoverData: (...args: unknown[]) => getDiscoverData(...args),
  getLatestData: (...args: unknown[]) => getLatestData(...args),
  getTrendingData: (...args: unknown[]) => getTrendingData(...args),
  resolveBase: () => Promise.resolve({ source: { endpoint: "e" } }),
}));

import { loadDataset } from "@/features/discover/page-data";
import { pageState, setPageSize } from "@/features/discover/state";

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.loading = {};
  pageState.refreshing = {};
  pageState.ceilings = {};
  pageState.page = 1;
  pageState.view = "newest";
  getLatestData.mockResolvedValue({ fetchedAt: 1, items: [] });
  getTrendingData.mockResolvedValue({ fetchedAt: 1, items: [] });
  getDiscoverData.mockResolvedValue({ fetchedAt: 1, latest: [] });
});

describe("the window a paged dataset is read with", () => {
  it("asks for the page the list is on, at its page size", async () => {
    setPageSize(40);
    pageState.view = "newest";
    pageState.page = 3;

    await loadDataset("newest", true);

    expect(getLatestData).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 80, limit: 40 })
    );
  });

  it("reads page 1 with no offset when the size is unset", async () => {
    await loadDataset("trending", true);

    expect(getTrendingData).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 0, limit: 40 })
    );
  });

  it("clamps a page size past what one call answers", async () => {
    setPageSize(1000);

    await loadDataset("newest", true);

    expect(getLatestData).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 500 })
    );
  });

  it("pages the subscription feed from the store too", async () => {
    setPageSize(40);
    pageState.view = "subscribed";
    pageState.page = 2;

    await loadDataset("subscribed", true);

    const options = getDiscoverData.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    // It used to be one 200-row read sliced locally, so the number beside
    // the list was the loaded length, not the filtered count.
    expect(options.offset).toBe(40);
    expect(options.limit).toBe(40);
  });
});

describe("the reads a page turn runs", () => {
  it("keeps the last window when two reads race", async () => {
    setPageSize(40);
    let settleFirst: (value: unknown) => void = () => undefined;
    getLatestData
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            settleFirst = resolve;
          })
      )
      .mockResolvedValue({ fetchedAt: 1, items: ["page-3"] });

    pageState.page = 2;
    const first = loadDataset("newest", true);
    pageState.page = 3;
    const second = loadDataset("newest", true);

    // The page-2 answer lands after the page-3 one was asked for: it must not
    // paint the rows of a page the list is no longer on.
    settleFirst({ fetchedAt: 1, items: ["page-2"] });
    await Promise.all([first, second]);

    expect((pageState.d.newest as { items: unknown[] }).items).toEqual([
      "page-3",
    ]);
    expect(getLatestData).toHaveBeenCalledTimes(2);
  });

  it("does not re-read a window it already has", async () => {
    await loadDataset("newest");
    // The cold read is two calls (the quick first paint and the fresh read).
    const reads = getLatestData.mock.calls.length;
    await loadDataset("newest");

    expect(getLatestData.mock.calls.length).toBe(reads);
  });
});

describe("the page past the store's end", () => {
  it("falls back to the page that had rows, and remembers where it ended", async () => {
    setPageSize(40);
    pageState.view = "newest";
    pageState.d = { newest: { items: ["page-1"] } };
    getLatestData.mockImplementation((options: unknown) => {
      const { offset } = options as { offset?: number };
      return Promise.resolve({
        fetchedAt: 1,
        items: (offset ?? 0) >= 40 ? [] : ["page-1"],
        ended: (offset ?? 0) >= 40,
      });
    });

    pageState.page = 2;
    await loadDataset("newest", true);

    // The window was read, found empty, and page 1 was read again.
    expect(getLatestData).toHaveBeenCalledTimes(2);
    expect(pageState.page).toBe(1);
    expect(pageState.ceilings.newest).toBe(40);
    expect((pageState.d.newest as { items: unknown[] }).items).toEqual([
      "page-1",
    ]);
  });

  it("jumps straight to the last stored page for an unbounded ?p=", async () => {
    setPageSize(40);
    pageState.view = "newest";
    pageState.d = { newest: { items: ["page-1"] } };
    getLatestData.mockImplementation((options: unknown) => {
      const { offset } = options as { offset?: number };
      return Promise.resolve({
        fetchedAt: 1,
        items: (offset ?? 0) > 200 ? [] : ["page-5"],
        ended: (offset ?? 0) > 200,
        count: 200,
      });
    });

    pageState.page = 100000;
    await loadDataset("newest", true);

    // One read proved the end; the next read is page 5, not page 99999.
    expect(pageState.page).toBe(5);
    expect(pageState.ceilings.newest).toBe(200);
    expect(getLatestData).toHaveBeenCalledTimes(2);
  });

  it("leaves a page open when the read has not proved the end", async () => {
    setPageSize(40);
    pageState.view = "newest";
    pageState.d = { newest: { items: ["page-1"] } };
    getLatestData.mockResolvedValue({
      fetchedAt: 1,
      items: [],
      ended: false,
    });

    pageState.page = 2;
    await loadDataset("newest", true);

    // An empty page the filters emptied is not the list's end: keep the page
    // and let the next read or the backend's refill answer it.
    expect(pageState.page).toBe(2);
    expect(pageState.ceilings.newest).toBeUndefined();
  });

  it("keeps the ceiling across page turns and drops it with the dataset", async () => {
    setPageSize(40);
    pageState.ceilings = { newest: 40 };
    pageState.d = { newest: { items: ["page-1"] } };

    await loadDataset("newest", true);
    expect(pageState.ceilings.newest).toBe(40);

    // A background refresh re-measures the reach; the old ceiling is not
    // allowed to keep hiding rows it has since stored.
    await loadDataset("newest", true, true);
    expect(pageState.ceilings.newest).toBeUndefined();

    // A refresh drops the dataset, and with it the measurement.
    pageState.d = {};
    await loadDataset("newest", true);
    expect(pageState.ceilings.newest).toBeUndefined();
  });
});

describe("an expired list", () => {
  it("restarts at page 1 when the read answered the head", async () => {
    setPageSize(40);
    pageState.d = { newest: { items: ["old"] } };
    // A reach measured on the old state: it says nothing about the head the
    // refresh just re-read.
    pageState.ceilings = { newest: 40 };
    getLatestData.mockResolvedValue({
      fetchedAt: 1,
      items: ["head"],
      refreshed: true,
    });

    pageState.page = 10;
    await loadDataset("newest", true);

    // The server answered page 1 whatever page was asked for, so the list
    // restarts there instead of labelling the head with page 10.
    expect(pageState.page).toBe(1);
    expect(pageState.ceilings.newest).toBeUndefined();
    expect((pageState.d.newest as { items: unknown[] }).items).toEqual([
      "head",
    ]);
  });
});
