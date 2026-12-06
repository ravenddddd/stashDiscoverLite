// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const loadTabPage = vi.fn();
vi.mock("@/features/tab/data/sources", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/tab/data/sources")>();
  return {
    ...actual,
    loadTabPage: (...args: unknown[]) => loadTabPage(...args),
    sortCachedMissing: vi.fn(),
  };
});

import { applyPendingPage, goToPage } from "@/features/tab/controller";
import { sessionState } from "@/features/tab/state/session";

/** A read's window: `matched` rows the filters leave, reachable up to `reach`. */
function win(matched: number, reach = matched): Record<string, unknown> {
  return {
    matched,
    reach,
    whole: true,
    ended: false,
  };
}

/** A session with a 1000-scene filmography, none of it stored yet. */
function session(overrides: Record<string, unknown> = {}): void {
  Object.assign(sessionState, {
    perPage: 40,
    currentPage: 1,
    // The controller draws the pager from the read's window.
    tabWindow: win(1000),
    tabStoredWhole: false,
    filteredCount: 1000,
    pendingPage: null,
    tabActive: false,
    pageLoading: false,
    cachedMissing: [],
    ...overrides,
  });
}

function deferred(): { promise: Promise<boolean>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<boolean>((done) => {
    resolve = () => done(true);
  });
  return { promise, resolve };
}

beforeEach(() => {
  loadTabPage.mockReset();
  loadTabPage.mockResolvedValue(true);
});

describe("goToPage", () => {
  it("reads one page at a time and lands on the last page asked for", async () => {
    session();
    const first = deferred();
    loadTabPage.mockReturnValueOnce(first.promise);

    const started = goToPage(2);
    expect(loadTabPage).toHaveBeenCalledTimes(1);
    expect(loadTabPage).toHaveBeenCalledWith(2);
    expect(sessionState.pageLoading).toBe(true);

    // Two more clicks while the first read runs: recorded, not fired.
    await goToPage(3);
    await goToPage(4);
    expect(loadTabPage).toHaveBeenCalledTimes(1);
    // The index follows the reader at once, before the data arrives.
    expect(sessionState.currentPage).toBe(4);

    first.resolve();
    await started;

    expect(loadTabPage).toHaveBeenCalledTimes(2);
    expect(loadTabPage).toHaveBeenLastCalledWith(4);
    expect(sessionState.pageLoading).toBe(false);
  });

  it("survives a read that fails, and still lands where the reader went", async () => {
    session();
    const first = deferred();
    loadTabPage.mockReturnValueOnce(first.promise).mockResolvedValue(true);

    const started = goToPage(2);
    await goToPage(5);
    first.resolve();
    await started;

    expect(sessionState.loadError).toBe("");
    expect(loadTabPage).toHaveBeenLastCalledWith(5);
  });

  it("reads the page the reader queued while the first one ran", async () => {
    session({ filteredCount: 200, tabWindow: win(200) });
    const first = deferred();
    loadTabPage.mockReturnValueOnce(first.promise);

    const started = goToPage(2);
    await goToPage(5);
    first.resolve();
    await started;

    // One read at a time, in order: page 5 is read once page 2 lands.
    expect(loadTabPage).toHaveBeenNthCalledWith(1, 2);
    expect(loadTabPage).toHaveBeenNthCalledWith(2, 5);
    expect(sessionState.currentPage).toBe(5);
  });

  it("drops a queued page the first read proved past the end", async () => {
    session({ filteredCount: 1000, tabWindow: win(1000) });
    const first = deferred();
    loadTabPage.mockReturnValueOnce(first.promise);

    const started = goToPage(4);
    await goToPage(5);
    // The page-4 read proved the list ends at 80 rows (two pages).
    Object.assign(sessionState, {
      tabWindow: win(80),
      filteredCount: 80,
      tabStoredWhole: true,
    });
    first.resolve();
    await started;

    expect(loadTabPage.mock.calls).toEqual([[4]]);
    expect(sessionState.currentPage).toBe(2);
  });

  it("reads a page even when the stream is stored whole", async () => {
    session({
      tabStoredWhole: true,
      filteredCount: 200,
      tabWindow: win(200),
      cachedMissing: Array.from({ length: 200 }, () => ({})),
    });
    await goToPage(3);
    expect(loadTabPage).toHaveBeenCalledWith(3);
    expect(sessionState.currentPage).toBe(3);
  });
});

describe("applyPendingPage", () => {
  it("opens the page the address named when the store can answer it", async () => {
    session({ performerId: "1", tabWindow: win(200), filteredCount: 200 }); // 200 rows / 40 = 5 pages
    sessionState.pendingPage = 4;

    await applyPendingPage();

    expect(loadTabPage).toHaveBeenCalledWith(4);
    expect(sessionState.currentPage).toBe(4);
    expect(sessionState.pendingPage).toBeNull();
  });

  it("clamps a page past the rows the read answered", async () => {
    session({ performerId: "1", tabWindow: win(200), filteredCount: 200 });
    sessionState.pendingPage = 9;

    await applyPendingPage();

    // Page 9 would need the source; the address is answered with page 5.
    expect(loadTabPage).toHaveBeenCalledWith(5);
    expect(sessionState.currentPage).toBe(5);
  });

  it("stays on the first page when nothing is stored", async () => {
    session({ performerId: "1", tabWindow: win(0) });
    sessionState.pendingPage = 5;

    await applyPendingPage();

    expect(loadTabPage).not.toHaveBeenCalled();
    expect(sessionState.currentPage).toBe(1);
  });

  it("leaves the address alone while the tab is not the one on screen", async () => {
    const url = "/performers/3/scenes?sortby=date";
    window.history.replaceState({}, "", url);
    session({
      performerId: "3",
      tabWindow: win(200),
      filteredCount: 200,
      tabActive: false,
    });
    sessionState.pendingPage = 4;

    await applyPendingPage();

    // The count read runs before the tab is opened (the badge); it must not
    // move the reader off the native tab they are on.
    expect(window.location.pathname + window.location.search).toBe(url);
  });

  it("names the page in the address while the tab is on screen", async () => {
    window.history.replaceState({}, "", "/performers/3?tab=discover");
    session({
      performerId: "3",
      tabStored: 200,
      filteredCount: 200,
      tabActive: true,
    });
    sessionState.pendingPage = 4;

    await applyPendingPage();

    expect(window.location.search).toContain("tab=discover");
    expect(window.location.search).toContain("p=4");
  });
});
