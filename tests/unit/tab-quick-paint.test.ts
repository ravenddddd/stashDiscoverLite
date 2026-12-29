// @vitest-environment jsdom
/**
 * The tab's first paint: the store's rows go up at once, the fresh read that
 * follows keeps them on screen, and a failed one says so without taking them
 * away.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ENDPOINT = "https://box.test/graphql";

const mocks = vi.hoisted(() => ({
  performer: vi.fn(),
  getStashBoxes: vi.fn(),
  readPluginSettings: vi.fn(),
  read: vi.fn(),
  entitySources: vi.fn(),
  pickEntitySource: vi.fn(),
  repaint: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/data/scene-window", () => ({
  streamSceneWindow: () => ({
    read: (...args: unknown[]) => mocks.read(...args),
  }),
}));

vi.mock("@/lib/image-cache", () => ({
  prefetchImages: vi.fn(),
  noteImage: vi.fn(),
}));

vi.mock("@/features/discover-tab/data/runtime", () => ({
  requestTabRepaint: () => mocks.repaint(),
}));

vi.mock("@/features/discover-tab/data/local", () => ({
  LOCAL_LOADERS: {
    performer: mocks.performer,
    studio: mocks.performer,
    tag: mocks.performer,
  },
  loadLocalPerformer: mocks.performer,
}));

vi.mock("@/data/source-rows", () => ({
  getStashBoxes: () => mocks.getStashBoxes(),
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => mocks.readPluginSettings(),
  settingFlag: (value: unknown, fallback = false) =>
    typeof value === "boolean" ? value : fallback,
}));

vi.mock("@/config/source-order", () => ({
  entitySources: (...args: unknown[]) => mocks.entitySources(...args),
  pickEntitySource: (...args: unknown[]) => mocks.pickEntitySource(...args),
}));

vi.mock("@/api/tasks", () => ({
  runPluginTask: vi.fn(),
  scanScope: vi.fn(),
}));

vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => mocks.toast(...args),
}));

import {
  goToPage,
  invalidateTabLoads,
  loadMissingScenes,
  refreshTab,
} from "@/features/discover-tab/controller";
import { tabPages } from "@/features/discover-tab/data/sources";
import { sessionState } from "@/features/discover-tab/state/session";

const ITEM = {
  endpoint: ENDPOINT,
  box: { endpoint: ENDPOINT, name: "Box" },
  scene: { id: "s1", release_date: "2026-01-01" },
  images: [],
};

/** One page, with a window whose reach this test controls. */
function page(
  items: unknown[],
  meta: { reach?: number; whole?: boolean; ended?: boolean } = {}
): Record<string, unknown> {
  const reach = meta.reach ?? items.length;
  return {
    items,
    count: items.length,
    window: {
      matched: reach,
      reach,
      whole: meta.whole ?? true,
      ended: meta.ended ?? false,
    },
    ended: meta.ended ?? false,
    refreshed: false,
    fetchedAt: 1,
    owned: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  tabPages.reset();
  sessionState.performerId = null;
  sessionState.entityType = "performer";
  sessionState.viewState = "";
  sessionState.queryBoxes = [];
  sessionState.boxStashIds = {};
  sessionState.entityLinks = 0;
  sessionState.cachedMissing = [];
  sessionState.refreshing = false;
  sessionState.refreshFailed = false;
  sessionState.loadError = "";
  sessionState.currentPage = 1;

  mocks.performer.mockResolvedValue({
    stash_ids: [{ endpoint: ENDPOINT, stash_id: "st1" }],
  });
  mocks.getStashBoxes.mockResolvedValue([{ endpoint: ENDPOINT, api_key: "k" }]);
  mocks.readPluginSettings.mockResolvedValue({});
  mocks.entitySources.mockImplementation((links: unknown[]) =>
    links.length ? [{ endpoint: ENDPOINT, boxIds: ["st1"] }] : []
  );
  mocks.pickEntitySource.mockImplementation(
    (candidates: unknown[]) => candidates[0] ?? null
  );
  mocks.read.mockImplementation((_page: number, options: { quick?: boolean }) =>
    Promise.resolve(options.quick ? page([ITEM]) : page([ITEM]))
  );
  invalidateTabLoads();
});

async function open(): Promise<void> {
  sessionState.performerId = "1";
  await loadMissingScenes();
}

describe("the tab's first paint", () => {
  it("paints the stored rows before the fresh read finishes", async () => {
    await open();

    const calls = mocks.read.mock.calls as Array<[number, { quick?: boolean }]>;
    expect(calls[0]).toEqual([1, expect.objectContaining({ quick: true })]);
    expect(calls[1]).toEqual([1, expect.objectContaining({ quick: false })]);
    // Both reads ran; the state ends clean with the rows on screen.
    expect(sessionState.cachedMissing).toEqual([ITEM]);
    expect(sessionState.viewState).toBe("content");
    expect(sessionState.refreshing).toBe(false);
    expect(sessionState.refreshFailed).toBe(false);
  });

  it("leaves the loading panel when the quick answer has no rows", async () => {
    mocks.read.mockImplementation(
      (_page: number, options: { quick?: boolean }) =>
        Promise.resolve(options.quick ? page([]) : page([ITEM]))
    );
    await open();
    // The quick answer painted nothing; the fresh read supplied the rows.
    expect(sessionState.cachedMissing).toEqual([ITEM]);
    expect(sessionState.refreshing).toBe(false);
  });

  it("keeps the rows when the fresh read fails and says why", async () => {
    mocks.read.mockImplementation(
      (_page: number, options: { quick?: boolean }) =>
        options.quick
          ? Promise.resolve(page([ITEM]))
          : Promise.reject(new Error("source down"))
    );
    await open();

    expect(sessionState.cachedMissing).toEqual([ITEM]);
    expect(sessionState.viewState).toBe("content");
    expect(sessionState.refreshFailed).toBe(true);
    // The error panel would take the rows away; the status line carries it.
    expect(sessionState.loadError).toBe("");
    expect(mocks.toast).toHaveBeenCalledTimes(1);
  });

  it("reports a failed quick paint as a fatal tab", async () => {
    mocks.read.mockImplementation(
      (_page: number, options: { quick?: boolean }) =>
        options.quick
          ? Promise.reject(new Error("store down"))
          : Promise.resolve(page([ITEM]))
    );
    await open();

    expect(sessionState.viewState).toBe("fatal");
    expect(sessionState.loadError).toBe("store down");
    expect(sessionState.pageLoading).toBe(false);
    expect(mocks.read).toHaveBeenCalledTimes(1);
  });
});

describe("a page turn past the end", () => {
  it("moves the page number back to the last page with rows", async () => {
    // 28 pages of reach; the read past the end proves the missing list stops at
    // 575 rows (15 pages), and the page number moves back with it.
    mocks.read.mockImplementation((readPage: number) => {
      if (readPage === 1) return Promise.resolve(page([ITEM], { reach: 1120 }));
      const offset = (readPage - 1) * 40;
      return Promise.resolve(
        offset > 575
          ? page([], { reach: 575, ended: true })
          : page([ITEM], { reach: 575 })
      );
    });
    Object.assign(sessionState, {
      performerId: "1",
      tabActive: false,
      currentPage: 1,
      queryBoxes: [{ endpoint: ENDPOINT, name: "Box" }],
      boxStashIds: { [ENDPOINT]: ["st1"] },
    });
    await tabPages.restart();

    await goToPage(28);

    expect(sessionState.currentPage).toBe(15);
  });
});

describe("the retry beside a failed refresh", () => {
  beforeEach(() => {
    sessionState.performerId = "1";
    sessionState.viewState = "content";
    sessionState.cachedMissing = [ITEM] as never;
    sessionState.currentPage = 1;
    sessionState.queryBoxes = [{ endpoint: ENDPOINT, name: "Box" }];
    sessionState.boxStashIds = { [ENDPOINT]: ["st1"] };
    mocks.read.mockResolvedValue(page([ITEM]));
  });

  it("re-reads the page and clears the failure", async () => {
    sessionState.refreshFailed = true;
    await refreshTab();
    expect(mocks.read.mock.calls.map(([readPage]) => readPage)).toEqual([1]);
    expect(sessionState.refreshing).toBe(false);
    expect(sessionState.refreshFailed).toBe(false);
  });

  it("keeps the rows when the retry fails too", async () => {
    mocks.read.mockRejectedValue(new Error("still down"));
    await refreshTab();
    expect(sessionState.cachedMissing).toEqual([ITEM]);
    expect(sessionState.refreshFailed).toBe(true);
    expect(sessionState.loadError).toBe("");
    expect(mocks.toast).toHaveBeenCalledTimes(1);
  });
});

describe("a retry that shrinks the reach", () => {
  it("moves the page back to the last one with rows", async () => {
    Object.assign(sessionState, {
      performerId: "1",
      viewState: "content",
      cachedMissing: [ITEM],
      currentPage: 16,
      tabActive: false,
      queryBoxes: [{ endpoint: ENDPOINT, name: "Box" }],
      boxStashIds: { [ENDPOINT]: ["st1"] },
    });
    mocks.read.mockResolvedValue(page([ITEM], { reach: 575 }));

    await refreshTab();

    expect(sessionState.currentPage).toBe(15);
  });
});
