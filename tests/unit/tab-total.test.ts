// @vitest-environment jsdom
/**
 * The tab's pager is the read's window.
 *
 * A read answers the reach, the rows its filters leave and whether the reach
 * is the true end; the tab keeps that window and draws it. A page read that
 * comes back empty past page 1 — with the source saying the list ends there —
 * jumps straight to the last page that had rows.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const loadStreamWorksPage = vi.hoisted(() => vi.fn());
vi.mock("@/data/entity-works", () => ({
  loadStreamWorksPage,
  entityStream: () => "entity:test",
}));

// A stored read of the same rows (the past-the-end jump must not use it).
const catalogScenes = vi.hoisted(() => vi.fn());
vi.mock("@/api/catalog", () => ({ catalogScenes }));

import type { CatalogWindow } from "@/api/catalog";
import { sessionState } from "@/features/discover-tab/state/session";
import {
  knownPageCount,
  missingPageCount,
  missingTotal,
  tabPages,
} from "@/features/discover-tab/data/sources";

function windowOf(patch: Partial<CatalogWindow> = {}): CatalogWindow {
  return {
    matched: 1,
    reach: 800,
    whole: false,
    ended: false,
    ...patch,
  };
}

function pageOf(
  items: unknown[],
  patch: Record<string, unknown> = {},
  win: Partial<CatalogWindow> = {}
) {
  return {
    items,
    count: items.length,
    refreshed: false,
    ended: false,
    fetchedAt: 1,
    ...patch,
    window: windowOf(win),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  tabPages.reset();
  Object.assign(sessionState, {
    queryBoxes: [{ endpoint: "https://box.test/graphql", api_key: "k" }],
    boxStashIds: { "https://box.test/graphql": ["abc"] },
    cachedMissing: [],
    tabOwnedFailed: false,
    sceneState: "normal",
    releasedOnly: true,
    filteredCount: 0,
    perPage: 40,
    pageLoading: false,
    loadGeneration: 0,
  } as never);
});

describe("missingTotal", () => {
  it("draws the read's window", async () => {
    loadStreamWorksPage.mockResolvedValue(
      pageOf([{ scene: { id: "s1" } }], {}, { matched: 30, reach: 210 })
    );
    await tabPages.restart();

    expect(missingTotal()).toBe(210);
    expect(missingPageCount()).toBe(6);
    // A jump may open only the pages the rows in the store already cover.
    expect(knownPageCount()).toBe(1);
  });

  it("has nothing to draw before a read answers", () => {
    expect(missingTotal()).toBe(0);
    expect(missingPageCount()).toBe(1);
  });
});

describe("the page machine's window", () => {
  it("stores the window a page read answered", async () => {
    loadStreamWorksPage.mockResolvedValue(
      pageOf(
        [{ scene: { id: "s1" } }],
        {},
        { matched: 3, reach: 42, whole: true }
      )
    );
    await tabPages.restart();
    expect(tabPages.currentWindow?.reach).toBe(42);
    expect(tabPages.storedWhole).toBe(true);
  });

  it("does not let a quick paint replace a window", async () => {
    loadStreamWorksPage.mockResolvedValue(
      pageOf([{ scene: { id: "s1" } }], {}, { reach: 800 })
    );
    await tabPages.restart();
    loadStreamWorksPage.mockResolvedValue(
      pageOf([{ scene: { id: "s1" } }], {}, { reach: 10, whole: false })
    );

    await tabPages.firstPaint();

    expect(tabPages.currentWindow?.reach).toBe(800);
  });

  it("seeds the window from a quick paint when there is none yet", async () => {
    loadStreamWorksPage.mockResolvedValue(
      pageOf([{ scene: { id: "s1" } }], {}, { reach: 10, whole: false })
    );

    await tabPages.firstPaint();

    expect(tabPages.currentWindow?.reach).toBe(10);
  });

  it("keeps a failed owned count for the index, not the reach", async () => {
    loadStreamWorksPage.mockResolvedValue(
      pageOf([{ scene: { id: "s1" } }], {
        owned: { ok: false, detail: "no path", ownedCount: 0 },
      })
    );
    await tabPages.restart();
    expect(sessionState.tabOwnedFailed).toBe(true);
    expect(missingTotal()).toBe(800);
  });
});

describe("a page read past the end", () => {
  it("jumps straight to the last page with rows", async () => {
    loadStreamWorksPage.mockImplementation(
      async ({ offset }: { offset: number }) => {
        if (offset === 0) {
          return pageOf([{ scene: { id: "s0" } }], {}, { reach: 1200 });
        }
        return offset > 575
          ? pageOf(
              [],
              { count: 0, ended: true },
              { matched: 0, reach: 575, ended: true }
            )
          : pageOf([{ scene: { id: "s1" } }], {}, { reach: 575 });
      }
    );
    await tabPages.restart();
    loadStreamWorksPage.mockClear();

    await tabPages.turnTo(28);

    expect(loadStreamWorksPage.mock.calls.map(([arg]) => arg.offset)).toEqual([
      1080, 560,
    ]);
    expect(sessionState.cachedMissing).toHaveLength(1);
  });

  it("does not jump when an empty page was only filtered away", async () => {
    loadStreamWorksPage.mockImplementation(
      async ({ offset }: { offset: number }) =>
        offset > 0
          ? pageOf([], { count: 24, ended: false }, { reach: 24 })
          : pageOf([{ scene: { id: "s0" } }], {}, { reach: 80 })
    );
    await tabPages.restart();
    loadStreamWorksPage.mockClear();

    await tabPages.turnTo(2);

    expect(loadStreamWorksPage.mock.calls.map(([arg]) => arg.offset)).toEqual([
      40,
    ]);
  });

  it("keeps a full page's rows when the page has them", async () => {
    loadStreamWorksPage.mockResolvedValue(
      pageOf([{ scene: { id: "s41" } }], {}, { reach: 800 })
    );
    await tabPages.restart();
    loadStreamWorksPage.mockClear();

    await tabPages.turnTo(2);

    expect(sessionState.cachedMissing).toHaveLength(1);
  });
});
