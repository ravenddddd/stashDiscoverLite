// @vitest-environment jsdom
/**
 * The Discover feeds page through the shared machine: each dataset is one
 * instance, a page turn is queued while a read runs, and the server's window
 * settles the number.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const getLatestData = vi.fn();
const getTrendingData = vi.fn();
const getDiscoverData = vi.fn();
vi.mock("@/features/scenes/data", () => ({
  getDiscoverData: (...args: unknown[]) => getDiscoverData(...args),
  getLatestData: (...args: unknown[]) => getLatestData(...args),
  getTrendingData: (...args: unknown[]) => getTrendingData(...args),
  resolveBase: () => Promise.resolve({ source: { endpoint: "e" } }),
}));
vi.mock("@/features/performers/data", () => ({
  getCoStarsData: vi.fn(),
  getHotStarsData: vi.fn(),
  getLocalStarsData: vi.fn(),
  getPerformersData: vi.fn(),
}));

import { loadDataset, turnDataset } from "@/features/discover/page-data";
import { setPageSize } from "@/features/core/state";
import {
  pageSnapshot,
  seedPageDatasets,
  seedPageErrors,
  seedPageLoading,
  seedPageRefreshing,
  setPageNavigation,
  setPageQuery,
} from "./helpers/page-store";

/** One dataset answer, with the window the pager draws. */
function pageOf(
  items: unknown[],
  patch: Record<string, unknown> = {}
): Record<string, unknown> {
  const count = (patch.count as number | undefined) ?? items.length;
  return {
    items,
    count,
    window: {
      matched: count,
      reach: count,
      whole: true,
      ended: false,
    },
    fetchedAt: 1,
    ...patch,
  };
}

function deferred<T = unknown>(): {
  promise: Promise<T>;
  resolve(value: T): void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  seedPageDatasets({});
  seedPageErrors({});
  seedPageLoading({});
  seedPageRefreshing({});
  setPageQuery({ page: 1 });
  setPageNavigation({ view: "newest" });
  getLatestData.mockResolvedValue(pageOf([]));
  getTrendingData.mockResolvedValue(pageOf([]));
  getDiscoverData.mockResolvedValue(pageOf([]));
});

describe("the window a paged dataset is read with", () => {
  it("asks for the page the list is on, at its page size", async () => {
    setPageSize(40);
    setPageNavigation({ view: "newest" });
    setPageQuery({ page: 3 });

    await loadDataset("newest", true);

    expect(getLatestData).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 80, limit: 40 })
    );
  });

  it("reads an overview module in its view's own order", async () => {
    setPageNavigation({ view: "overview" });
    // A list's toolbar left another order behind; the overview has no sort
    // control of its own, so each module opens in its view's order.
    setPageQuery({ sortKey: "title" });
    setPageQuery({ sortDir: "asc" });

    await loadDataset("trending", true);
    expect(getTrendingData).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "hot", direction: "desc" })
    );

    await loadDataset("newest", true);
    expect(getLatestData).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "date", direction: "desc" })
    );
  });

  it("keys an overview module by the order it actually reads", async () => {
    setPageNavigation({ view: "overview" });
    await loadDataset("trending", true);
    const reads = getTrendingData.mock.calls.length;

    // A list's sort does not describe an overview read, so it is not a new
    // question: nothing is read again.
    setPageQuery({ sortKey: "title" });
    setPageQuery({ sortDir: "asc" });
    await loadDataset("trending");

    expect(getTrendingData.mock.calls.length).toBe(reads);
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
    setPageNavigation({ view: "subscribed" });
    setPageQuery({ page: 2 });

    await loadDataset("subscribed", true);

    const options = getDiscoverData.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(options.offset).toBe(40);
    expect(options.limit).toBe(40);
  });
});

describe("the reads a page turn runs", () => {
  it("queues a click made while a read runs, and lands on it", async () => {
    setPageSize(40);
    const window = { matched: 120, reach: 120, whole: true, ended: false };
    getLatestData.mockResolvedValue(pageOf(["page-1"], { window }));
    await loadDataset("newest", true); // seed the list's window

    const second = deferred();
    getLatestData.mockImplementation((options: { offset?: number }) => {
      const offset = options.offset ?? 0;
      return offset === 40
        ? (second.promise as Promise<Record<string, unknown>>)
        : Promise.resolve(pageOf(["page-3"], { window }));
    });

    const read2 = turnDataset("newest", 2);
    const read3 = turnDataset("newest", 3);
    second.resolve(pageOf(["page-2"], { window }));
    await Promise.all([read2, read3]);

    // One read at a time, in order: page 3 is read once page 2 lands.
    const offsets = getLatestData.mock.calls.map(
      ([options]) => (options as { offset?: number }).offset
    );
    expect(offsets).toEqual([0, 40, 80]);
    expect(pageSnapshot().page).toBe(3);
    expect((pageSnapshot().d.newest as { items: unknown[] }).items).toEqual([
      "page-3",
    ]);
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
  it("falls back to the page that had rows", async () => {
    setPageSize(40);
    setPageNavigation({ view: "newest" });
    const window = { matched: 40, reach: 40, whole: true, ended: true };
    getLatestData.mockImplementation((options: { offset?: number }) =>
      Promise.resolve(
        (options.offset ?? 0) >= 40
          ? pageOf([], { ended: true, window })
          : pageOf(["page-1"], { window })
      )
    );
    seedPageDatasets({ newest: { items: ["page-1"] } });

    setPageQuery({ page: 2 });
    await loadDataset("newest", true);

    // The read of page 2 proved the end; page 1 is read again.
    expect(getLatestData).toHaveBeenCalledTimes(2);
    expect(pageSnapshot().page).toBe(1);
    expect((pageSnapshot().d.newest as { items: unknown[] }).items).toEqual([
      "page-1",
    ]);
  });

  it("re-reads the clamped page of a feed that reports no end", async () => {
    setPageSize(40);
    setPageNavigation({ view: "subscribed" });
    seedPageDatasets({ subscribed: { items: ["page-1"] } });
    getDiscoverData.mockImplementation((options: { offset?: number }) =>
      Promise.resolve(
        (options.offset ?? 0) >= 40
          ? pageOf([], { count: 40 })
          : pageOf(["page-1"], { count: 40 })
      )
    );

    setPageQuery({ page: 2 });
    await loadDataset("subscribed", true);

    // The read of page 2 proved only 40 rows; page 1 is read again.
    expect(getDiscoverData).toHaveBeenCalledTimes(2);
    expect(pageSnapshot().page).toBe(1);
    expect((pageSnapshot().d.subscribed as { items: unknown[] }).items).toEqual(
      ["page-1"]
    );
  });

  it("jumps straight to the last page for an unbounded ?p=", async () => {
    setPageSize(40);
    setPageNavigation({ view: "newest" });
    seedPageDatasets({ newest: { items: ["page-1"] } });
    getLatestData.mockImplementation((options: { offset?: number }) => {
      const offset = options.offset ?? 0;
      return Promise.resolve(
        offset > 200
          ? pageOf([], {
              ended: true,
              count: 200,
              window: {
                matched: 200,
                reach: 200,
                whole: true,
                ended: true,
              },
            })
          : pageOf(["page-5"], {
              count: 200,
              window: { matched: 200, reach: 200, whole: false, ended: false },
            })
      );
    });

    setPageQuery({ page: 100000 });
    await loadDataset("newest", true);

    // One read proved the end; the next read is page 5, not page 99999.
    expect(pageSnapshot().page).toBe(5);
    expect(getLatestData).toHaveBeenCalledTimes(2);
  });

  it("leaves a page open when the read has not proved the end", async () => {
    setPageSize(40);
    setPageNavigation({ view: "newest" });
    seedPageDatasets({ newest: { items: ["page-1"] } });
    getLatestData.mockResolvedValue(
      pageOf([], {
        count: 80,
        window: { matched: 80, reach: 80, whole: false, ended: false },
      })
    );

    setPageQuery({ page: 2 });
    await loadDataset("newest", true);

    // An empty page the filters emptied is not the list's end.
    expect(pageSnapshot().page).toBe(2);
  });
});

describe("an expired list", () => {
  it("restarts at page 1 when the read answered the head", async () => {
    setPageSize(40);
    seedPageDatasets({ newest: { items: ["old"] } });
    const window = { matched: 400, reach: 400, whole: true, ended: false };
    getLatestData.mockImplementation((options: { offset?: number }) =>
      (options.offset ?? 0) === 0
        ? Promise.resolve(pageOf(["head"], { window }))
        : Promise.resolve(pageOf(["head"], { window, refreshed: true }))
    );

    setPageQuery({ page: 10 });
    await loadDataset("newest", true);

    // The server answered the head whatever page was asked for; the list
    // restarts there instead of labelling the head with page 10.
    expect(pageSnapshot().page).toBe(1);
    expect((pageSnapshot().d.newest as { items: unknown[] }).items).toEqual([
      "head",
    ]);
  });
});
