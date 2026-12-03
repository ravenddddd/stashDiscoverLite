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

const loadEntityWorksPage = vi.hoisted(() => vi.fn());
vi.mock("@/data/entity-works", () => ({
  loadEntityWorksPage,
  entityStream: () => "entity:test",
}));

// The page read's shape (see `loadEntityWorksPage`).
const catalogScenes = vi.hoisted(() => vi.fn());
vi.mock("@/api/catalog", () => ({ catalogScenes }));

import { sessionState } from "@/features/tab/state/session";
import {
  knownPageCount,
  loadTabPage,
  missingPageCount,
  missingTotal,
} from "@/features/tab/data/sources";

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
    tabStoredWhole: false,
    sceneState: "normal",
    tabTotal: 800,
    tabOwned: 0,
    tabOwnedKnown: false,
    tabCeiling: null,
    tabStored: 0,
    tabReach: null,
    tabReleasedTotal: null,
    releasedOnly: true,
    tabStoreOnly: false,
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

  it("caps the reach at the rows a read proved the end", () => {
    sessionState.tabOwnedKnown = true;
    sessionState.tabCeiling = 575;
    expect(missingTotal()).toBe(575);
  });

  it("a store-only read's reach is the rows it matched", () => {
    // A search, criteria or the cache switch never asks the source; the
    // source's count minus owned says nothing about that list.
    sessionState.tabOwnedKnown = true;
    sessionState.tabTotal = 1194;
    sessionState.tabOwned = 96;
    sessionState.tabStoreOnly = true;
    sessionState.filteredCount = 10;
    expect(missingTotal()).toBe(10);
  });

  it("bounds a released-only list by the released count", () => {
    // 300 of the source's 2000 works are upcoming; the list can never show
    // them, so 305 missing rows is not a reach this list has.
    sessionState.tabOwnedKnown = true;
    sessionState.releasedOnly = true;
    sessionState.tabTotal = 2000;
    sessionState.tabOwned = 1695;
    sessionState.tabStored = 100;
    sessionState.filteredCount = 5;
    sessionState.tabReleasedTotal = 1700;
    expect(missingTotal()).toBe(5);
  });

  it("caps the reach at what the on-demand walk can store", () => {
    // The source lists 3000, but the entity stream may store twenty source
    // pages: offering the rest sends the reader to empty pages.
    sessionState.tabOwnedKnown = true;
    sessionState.tabTotal = 3000;
    sessionState.tabOwned = 0;
    sessionState.filteredCount = 100;
    sessionState.tabStored = 100;
    sessionState.tabReach = 2000;
    expect(missingTotal()).toBe(2000);
  });

  it("does not promise rows the store can never answer", () => {
    // The source lists 1194 and the library owns 96, so 1098 are missing —
    // but the store already holds all but 31 of the source's rows, and only
    // 575 of the stored ones matched (ignored entities and undated rows took
    // the rest). The honest upper bound is 575 + the 31 not stored yet.
    sessionState.tabOwnedKnown = true;
    sessionState.tabTotal = 1194;
    sessionState.tabOwned = 96;
    sessionState.filteredCount = 575;
    sessionState.tabStored = 1163;
    expect(missingTotal()).toBe(606);
  });
});

describe("the pages a jump may open", () => {
  it("stops at the missing rows, not every row stored for the entity", () => {
    // The source lists 1194, the library owns 96, and the store holds 1150
    // rows: the reach is bounded at 575 + the 44 not stored (619, 16 pages).
    // The read could only answer 575 missing rows; the jump stops there.
    sessionState.tabOwnedKnown = true;
    sessionState.tabTotal = 1194;
    sessionState.tabOwned = 96;
    sessionState.filteredCount = 575;
    sessionState.tabStored = 1150;
    expect(missingPageCount()).toBe(16);
    expect(knownPageCount()).toBe(15);
  });
});

describe("the owned count riding on a page read", () => {
  it("takes the count from the read, and drops it when the read cannot", async () => {
    // One pass: the read refreshed the mirror and counted the entity.
    loadEntityWorksPage.mockResolvedValue(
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
    loadEntityWorksPage.mockResolvedValue(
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
    // The empty page past the end still knows how many rows the list has:
    // the cap is that number, not the page boundary it asked for.
    loadEntityWorksPage.mockImplementation(
      async ({ offset }: { offset: number }) =>
        offset > 0
          ? pageOf([], { count: 24, ended: true })
          : pageOf([{ scene: { id: "s1" } }], { count: 24 })
    );

    await loadTabPage(2);

    expect(sessionState.tabCeiling).toBe(24);
    expect(loadEntityWorksPage.mock.calls.map(([arg]) => arg.offset)).toEqual([
      40, 0,
    ]);
    expect(sessionState.cachedMissing).toHaveLength(1);
  });

  it("does not cap the list when an empty page was only filtered away", async () => {
    // The source still has rows; the local filters took this page's out. The
    // read must not become the list's ceiling (the "1-40 … then of 40" bug).
    loadEntityWorksPage.mockImplementation(
      async ({ offset }: { offset: number }) =>
        offset > 0
          ? pageOf([], { count: 24, ended: false })
          : pageOf([{ scene: { id: "s1" } }], { count: 24, ended: false })
    );

    await loadTabPage(2);

    expect(sessionState.tabCeiling).toBeNull();
    expect(loadEntityWorksPage.mock.calls.map(([arg]) => arg.offset)).toEqual([
      40,
    ]);
  });

  it("keeps the entity's stored rows, not a cached read's matching count", async () => {
    // A cached-mode read reports the matching count in `stored`; the reach's
    // bound needs the rows the store holds for the entity.
    loadEntityWorksPage.mockResolvedValue(
      pageOf([{ key: "a" }], { rows: 1163, stored: 575 })
    );
    await loadTabPage(1);
    expect(sessionState.tabStored).toBe(1163);
  });

  it("jumps straight to the last page with rows", async () => {
    // The empty page already says how many rows the list has: one more read,
    // not one per page walked back.
    loadEntityWorksPage.mockImplementation(
      async ({ offset }: { offset: number }) =>
        offset > 575
          ? pageOf([], { count: 575, ended: true })
          : pageOf([{ scene: { id: "s1" } }], { count: 575 })
    );

    await loadTabPage(28);

    expect(sessionState.tabCeiling).toBe(575);
    expect(loadEntityWorksPage.mock.calls.map(([arg]) => arg.offset)).toEqual([
      1080, 560,
    ]);
    expect(sessionState.cachedMissing).toHaveLength(1);
  });

  it("takes the stream's reach from the read that answered", async () => {
    loadEntityWorksPage.mockResolvedValue(
      pageOf([{ scene: { id: "s1" } }], { count: 1, complete: true })
    );

    await loadTabPage(1);

    // The pages are always read; the read itself says the stored pages cover
    // the source's list.
    expect(catalogScenes).not.toHaveBeenCalled();
    expect(sessionState.tabStoredWhole).toBe(true);
  });

  it("keeps a full page's rows when the page has them", async () => {
    loadEntityWorksPage.mockResolvedValue(
      pageOf([{ scene: { id: "s41" } }], { count: 1 })
    );
    await loadTabPage(2);
    expect(sessionState.tabCeiling).toBeNull();
    expect(sessionState.cachedMissing).toHaveLength(1);
  });
});
