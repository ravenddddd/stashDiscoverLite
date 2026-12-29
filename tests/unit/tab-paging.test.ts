// @vitest-environment jsdom
/**
 * The tab's page turns: one read at a time, the last click lands, and a page
 * the store cannot serve is clamped.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({ stream: vi.fn() }));

vi.mock("@/data/scene-window", () => ({
  streamSceneWindow: () => ({
    read: (...args: unknown[]) => reads.stream(...args),
  }),
}));
vi.mock("@/lib/image-cache", () => ({
  prefetchImages: vi.fn(),
  noteImage: vi.fn(),
}));

import { applyPendingPage, goToPage } from "@/features/discover-tab/controller";
import { tabPages } from "@/features/discover-tab/data/sources";
import { sessionState } from "@/features/discover-tab/state/session";

const ENDPOINT = "https://box.test/graphql";

/** One page, with a window whose reach says how many pages the list has. */
function page(
  reach: number,
  patch: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    items: [
      {
        endpoint: ENDPOINT,
        box: { endpoint: ENDPOINT, name: "Box" },
        scene: { id: "s1", release_date: "2026-01-01" },
        images: [],
      },
    ],
    count: 1,
    window: { matched: reach, reach, whole: false, ended: false },
    ended: false,
    refreshed: false,
    fetchedAt: 1,
    owned: null,
    ...patch,
  };
}

function deferred<T = unknown>(): {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function session(overrides: Record<string, unknown> = {}): void {
  Object.assign(sessionState, {
    entityType: "performer",
    perPage: 40,
    currentPage: 1,
    tabActive: false,
    pageLoading: false,
    cachedMissing: [],
    queryBoxes: [{ endpoint: ENDPOINT, name: "Box" }],
    boxStashIds: { [ENDPOINT]: ["p1"] },
    ...overrides,
  });
}

/** Read page 1 once, so the machine knows the list's window. */
async function seed(reach = 1000): Promise<void> {
  reads.stream.mockResolvedValue(page(reach));
  await tabPages.restart();
  reads.stream.mockClear();
}

beforeEach(async () => {
  vi.clearAllMocks();
  tabPages.reset();
  session();
  await seed();
});

describe("goToPage", () => {
  it("reads one page at a time and lands on the last page asked for", async () => {
    const first = deferred();
    reads.stream.mockReturnValueOnce(first.promise);

    const started = goToPage(2);
    expect(reads.stream).toHaveBeenCalledTimes(1);
    expect(reads.stream.mock.calls[0]?.[0]).toBe(2);
    expect(sessionState.pageLoading).toBe(true);

    // Two more clicks while the first read runs: recorded, not fired.
    const second = goToPage(3);
    const third = goToPage(4);
    expect(reads.stream).toHaveBeenCalledTimes(1);
    // The index follows the reader at once, before the data arrives.
    expect(sessionState.currentPage).toBe(4);

    first.resolve(page(1000));
    await Promise.all([started, second, third]);

    expect(reads.stream.mock.calls.map(([readPage]) => readPage)).toEqual([
      2, 4,
    ]);
    expect(sessionState.pageLoading).toBe(false);
  });

  it("survives a read that fails, and still lands where the reader went", async () => {
    const first = deferred();
    reads.stream.mockReturnValueOnce(first.promise);

    const started = goToPage(2);
    const second = goToPage(5);
    first.reject(new Error("source down"));
    await Promise.all([started, second]);

    expect(sessionState.loadError).toBe("");
    expect(reads.stream.mock.calls.map(([readPage]) => readPage)).toEqual([
      2, 5,
    ]);
  });

  it("reads the page the reader queued while the first one ran", async () => {
    const first = deferred();
    reads.stream.mockReturnValueOnce(first.promise);

    const started = goToPage(2);
    const second = goToPage(5);
    first.resolve(page(1000));
    await Promise.all([started, second]);

    // One read at a time, in order: page 5 is read once page 2 lands.
    expect(reads.stream.mock.calls.map(([readPage]) => readPage)).toEqual([
      2, 5,
    ]);
    expect(sessionState.currentPage).toBe(5);
  });

  it("drops a queued page the first read proved past the end", async () => {
    const first = deferred();
    reads.stream.mockReturnValueOnce(first.promise);

    const started = goToPage(4);
    const second = goToPage(5);
    // The page-4 read proved the list ends at 80 rows (two pages).
    first.resolve(page(80));
    await Promise.all([started, second]);

    expect(reads.stream.mock.calls.map(([readPage]) => readPage)).toEqual([4]);
    expect(sessionState.currentPage).toBe(2);
  });

  it("answers a turn from the store once the list is stored whole", async () => {
    reads.stream.mockResolvedValue(
      page(200, {
        window: {
          matched: 200,
          reach: 200,
          whole: true,
          ended: false,
        },
      })
    );
    await tabPages.restart();
    reads.stream.mockClear();

    await goToPage(3);

    expect(reads.stream).toHaveBeenCalledWith(
      3,
      expect.objectContaining({ quick: true })
    );
    expect(sessionState.currentPage).toBe(3);
  });
});

describe("applyPendingPage", () => {
  it("opens the page the address named when the store can answer it", async () => {
    session({ performerId: "1" });
    await seed(200); // 5 pages
    tabPages.requestPage(4);

    await applyPendingPage();

    expect(reads.stream.mock.calls.map(([readPage]) => readPage)).toEqual([4]);
    expect(sessionState.currentPage).toBe(4);
    expect(tabPages.requestedPage()).toBeNull();
  });

  it("clamps a page past the rows the read answered", async () => {
    session({ performerId: "1" });
    await seed(200);
    tabPages.requestPage(9);

    await applyPendingPage();

    // Page 9 would need the source; the address is answered with page 5.
    expect(reads.stream.mock.calls.map(([readPage]) => readPage)).toEqual([5]);
    expect(sessionState.currentPage).toBe(5);
  });

  it("stays on the first page when nothing is stored", async () => {
    session({ performerId: "1" });
    await seed(0);
    tabPages.requestPage(5);

    await applyPendingPage();

    expect(reads.stream).not.toHaveBeenCalled();
    expect(sessionState.currentPage).toBe(1);
  });

  it("leaves the address alone while the tab is not the one on screen", async () => {
    const url = "/performers/3/scenes?sortby=date";
    window.history.replaceState({}, "", url);
    session({ performerId: "3", tabActive: false });
    await seed(200);
    tabPages.requestPage(4);

    await applyPendingPage();

    // The count read runs before the tab is opened (the badge); it must not
    // move the reader off the native tab they are on.
    expect(window.location.pathname + window.location.search).toBe(url);
  });

  it("names the page in the address while the tab is on screen", async () => {
    window.history.replaceState({}, "", "/performers/3?tab=discover");
    session({ performerId: "3", tabActive: true });
    await seed(200);
    tabPages.requestPage(4);

    await applyPendingPage();

    expect(window.location.search).toContain("tab=discover");
    expect(window.location.search).toContain("p=4");
  });
});
