// @vitest-environment jsdom
/**
 * The tab's pager when the store holds almost nothing.
 *
 * Two rules, both learned from a cold-start report ("one row, index said
 * 800+, every page after it empty"):
 *
 * - a failed owned count must not read as "the library owns nothing" — without
 *   it the reach falls back to what the read answered;
 * - a page read that comes back empty past page 1 is the end of the list:
 *   remember it, go back, and stop offering the pages beyond.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const loadCatalogTabPage = vi.hoisted(() => vi.fn());
vi.mock("@/features/tab/data/catalog-tab", () => ({
  loadCatalogTabPage,
  catalogRowToScene: (row: unknown) => row,
}));

import { sessionState } from "@/features/tab/state/session";
import { loadTabPage, missingTotal } from "@/features/tab/data/sources";

function pageOf(items: unknown[], patch: Record<string, unknown> = {}) {
  return {
    items,
    total: 800,
    count: items.length,
    stored: 100,
    pages: 1,
    complete: false,
    ended: false,
    fetchedAt: 1,
    ...patch,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(sessionState, {
    queryBoxes: [{ endpoint: "https://box.test/graphql", api_key: "k" }],
    boxStashIds: { "https://box.test/graphql": ["abc"] },
    cachedMissing: [],
    tabComplete: false,
    sceneState: "normal",
    tabTotal: 800,
    tabOwned: 0,
    tabOwnedKnown: false,
    tabCeiling: null,
    filteredCount: 1,
    perPage: 40,
    pageLoading: false,
  } as never);
});

describe("missingTotal", () => {
  it("a failed owned count does not read as 'the library owns nothing'", () => {
    // The source has 800 scenes; the owned count never arrived. One row is
    // all this list can answer, and the index must not promise 800.
    expect(missingTotal()).toBe(1);
  });

  it("uses the source's count minus what the library owns once it arrived", () => {
    sessionState.tabOwnedKnown = true;
    sessionState.tabOwned = 799;
    expect(missingTotal()).toBe(1);
    sessionState.tabOwned = 0;
    expect(missingTotal()).toBe(800);
  });

  it("caps the reach at the offset a read proved empty", () => {
    sessionState.tabOwnedKnown = true;
    sessionState.tabCeiling = 40;
    expect(missingTotal()).toBe(40);
  });
});

describe("the owned count riding on a page read", () => {
  it("takes the count from the read, and drops it when the read cannot", async () => {
    // One pass: the read refreshed the mirror and counted the entity.
    loadCatalogTabPage.mockResolvedValue(
      pageOf([{ key: "a" }], {
        owned: { ok: true, detail: "", ownedCount: 780 },
      })
    );
    await loadTabPage(1);
    expect(sessionState.tabOwned).toBe(780);
    expect(sessionState.tabOwnedKnown).toBe(true);
    expect(sessionState.tabOwnedFailed).toBe(false);
    expect(missingTotal()).toBe(20);

    // A later pass cannot read Stash's database: the old number must not
    // stand in, and the page marks the total as a lower bound.
    loadCatalogTabPage.mockResolvedValue(
      pageOf([{ key: "a" }], {
        owned: { ok: false, detail: "no path", ownedCount: 0 },
      })
    );
    await loadTabPage(1);
    expect(sessionState.tabOwnedKnown).toBe(false);
    expect(sessionState.tabOwnedFailed).toBe(true);
    expect(missingTotal()).toBe(1);
  });
});

describe("loadTabPage past the end", () => {
  it("records the ceiling when the source says the list ends there", async () => {
    loadCatalogTabPage.mockImplementation(
      async ({ offset }: { offset: number }) =>
        offset > 0
          ? pageOf([], { count: 0, ended: true })
          : pageOf([{ scene: { id: "s1" } }], { count: 1 })
    );

    await loadTabPage(2);

    expect(sessionState.tabCeiling).toBe(40);
    expect(loadCatalogTabPage.mock.calls.map(([arg]) => arg.offset)).toEqual([
      40, 0,
    ]);
    expect(sessionState.cachedMissing).toHaveLength(1);
  });

  it("does not cap the list when an empty page was only filtered away", async () => {
    // The source still has rows; the local filters took this page's out. The
    // read must not become the list's ceiling (the "1-40 … then of 40" bug).
    loadCatalogTabPage.mockImplementation(
      async ({ offset }: { offset: number }) =>
        offset > 0
          ? pageOf([], { count: 24, ended: false })
          : pageOf([{ scene: { id: "s1" } }], { count: 24, ended: false })
    );

    await loadTabPage(2);

    expect(sessionState.tabCeiling).toBeNull();
    expect(loadCatalogTabPage.mock.calls.map(([arg]) => arg.offset)).toEqual([
      40,
    ]);
  });

  it("keeps a full page's rows when the page has them", async () => {
    loadCatalogTabPage.mockResolvedValue(
      pageOf([{ scene: { id: "s41" } }], { count: 1 })
    );
    await loadTabPage(2);
    expect(sessionState.tabCeiling).toBeNull();
    expect(sessionState.cachedMissing).toHaveLength(1);
  });
});
