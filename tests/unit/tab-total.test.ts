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
    fetchedAt: 1,
    ...patch,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(sessionState, {
    queryBoxes: [{ endpoint: "https://box.test/graphql", api_key: "k" }],
    boxStashIds: { "https://box.test/graphql": "abc" },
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

describe("loadTabPage past the end", () => {
  it("records the ceiling and goes back instead of drawing an empty page", async () => {
    loadCatalogTabPage.mockImplementation(
      async ({ offset }: { offset: number }) =>
        offset > 0
          ? pageOf([], { count: 0 })
          : pageOf([{ scene: { id: "s1" } }], { count: 1 })
    );

    await loadTabPage(2);

    expect(sessionState.tabCeiling).toBe(40);
    expect(loadCatalogTabPage.mock.calls.map(([arg]) => arg.offset)).toEqual([
      40, 0,
    ]);
    expect(sessionState.cachedMissing).toHaveLength(1);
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
