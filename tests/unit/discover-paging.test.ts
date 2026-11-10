// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const getLatestData = vi.fn();
const getTrendingData = vi.fn();
const getDiscoverData = vi.fn();
const getTrendingPerformers = vi.fn();
vi.mock("@/discover/data/datasets", () => ({
  getDiscoverData: (...args: unknown[]) => getDiscoverData(...args),
  getLatestData: (...args: unknown[]) => getLatestData(...args),
  getTrendingData: (...args: unknown[]) => getTrendingData(...args),
  getTrendingPerformers: (...args: unknown[]) => getTrendingPerformers(...args),
  resolveBase: () => Promise.resolve({ source: { endpoint: "e" } }),
}));

import { loadDataset } from "@/discover/page-data";
import { dpSetPrefs, pageState } from "@/discover/state";

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.loading = {};
  pageState.page = 1;
  getLatestData.mockResolvedValue({ fetchedAt: 1, items: [] });
  getTrendingData.mockResolvedValue({ fetchedAt: 1, items: [] });
  getDiscoverData.mockResolvedValue({ fetchedAt: 1, latest: [] });
});

describe("the window a paged dataset is read with", () => {
  it("asks for the page the list is on, at its page size", async () => {
    dpSetPrefs({ perPage: 40 });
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
    dpSetPrefs({ perPage: 1000 });

    await loadDataset("newest", true);

    expect(getLatestData).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 500 })
    );
  });

  it("leaves the other datasets windowless", async () => {
    dpSetPrefs({ perPage: 40 });
    pageState.page = 2;

    await loadDataset("latest", true);

    const options = getDiscoverData.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(options.offset).toBeUndefined();
    expect(options.limit).toBeUndefined();
  });
});

describe("the reads a page turn runs", () => {
  it("keeps the last window when two reads race", async () => {
    dpSetPrefs({ perPage: 40 });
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
    await loadDataset("newest");

    expect(getLatestData).toHaveBeenCalledTimes(1);
  });
});
