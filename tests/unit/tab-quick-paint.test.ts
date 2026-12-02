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
  loadTabPage: vi.fn(),
  entitySources: vi.fn(),
  pickEntitySource: vi.fn(),
  repaint: vi.fn(),
  selection: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/features/tab/data/runtime", () => ({
  requestTabRepaint: () => mocks.repaint(),
}));

vi.mock("@/features/tab/data/local", () => ({
  LOCAL_LOADERS: {
    performer: mocks.performer,
    studio: mocks.performer,
    tag: mocks.performer,
  },
  loadLocalPerformer: mocks.performer,
}));

vi.mock("@/config/boxes", () => ({
  getStashBoxes: () => mocks.getStashBoxes(),
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => mocks.readPluginSettings(),
  settingFlag: (value: unknown, fallback = false) =>
    typeof value === "boolean" ? value : fallback,
}));

vi.mock("@/features/tab/data/sources", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/tab/data/sources")>();
  return {
    ...actual,
    confirmTabHead: vi.fn(),
    loadTabAll: vi.fn(),
    loadTabPage: (...args: unknown[]) => mocks.loadTabPage(...args),
    sortCachedMissing: vi.fn(),
  };
});

vi.mock("@/features/tab/selection", () => ({
  useSelection: { setState: (...args: unknown[]) => mocks.selection(...args) },
}));

vi.mock("@/config/source-order", () => ({
  entitySources: (...args: unknown[]) => mocks.entitySources(...args),
  pickEntitySource: (...args: unknown[]) => mocks.pickEntitySource(...args),
}));

vi.mock("@/api/catalog", () => ({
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
  setCacheOnly,
  setReleasedOnly,
  setSearchQuery,
} from "@/features/tab/controller";
import { sessionState } from "@/features/tab/state/session";

const ITEM = { scene: { id: "s1" } };

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.performerId = null;
  sessionState.entityType = "performer";
  sessionState.viewState = "";
  sessionState.queryBoxes = [];
  sessionState.entityLinks = 0;
  sessionState.cachedMissing = [];
  sessionState.refreshing = false;
  sessionState.refreshFailed = false;
  sessionState.loadError = "";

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
  mocks.loadTabPage.mockImplementation((_page: number, opts?: unknown) => {
    if (opts) {
      // The quick read: the server answered with the stored rows.
      sessionState.cachedMissing = [ITEM] as never;
    }
    return Promise.resolve(true);
  });
  invalidateTabLoads();
});

async function open(): Promise<void> {
  sessionState.performerId = "1";
  await loadMissingScenes();
}

describe("the tab's first paint", () => {
  it("paints the stored rows before the fresh read finishes", async () => {
    await open();

    const calls = mocks.loadTabPage.mock.calls as Array<[number, unknown?]>;
    expect(calls[0]).toEqual([1, { quick: true }]);
    expect(calls[1]).toEqual([1]);
    // Both reads ran; the state ends clean with the rows on screen.
    expect(sessionState.cachedMissing).toEqual([ITEM]);
    expect(sessionState.viewState).toBe("content");
    expect(sessionState.refreshing).toBe(false);
    expect(sessionState.refreshFailed).toBe(false);
  });

  it("leaves the loading panel when the quick answer has no rows", async () => {
    mocks.loadTabPage.mockImplementation((_page: number, opts?: unknown) => {
      if (!opts) sessionState.cachedMissing = [ITEM] as never;
      return Promise.resolve(true);
    });
    await open();
    // The quick answer painted nothing; the fresh read supplied the rows.
    expect(sessionState.cachedMissing).toEqual([ITEM]);
    expect(sessionState.refreshing).toBe(false);
  });

  it("keeps the rows when the fresh read fails and says why", async () => {
    mocks.loadTabPage.mockImplementation((_page: number, opts?: unknown) => {
      if (opts) {
        sessionState.cachedMissing = [ITEM] as never;
        return Promise.resolve(true);
      }
      return Promise.reject(new Error("source down"));
    });
    await open();

    expect(sessionState.cachedMissing).toEqual([ITEM]);
    expect(sessionState.viewState).toBe("content");
    expect(sessionState.refreshFailed).toBe(true);
    // The error panel would take the rows away; the status line carries it.
    expect(sessionState.loadError).toBe("");
    expect(mocks.toast).toHaveBeenCalledTimes(1);
  });
});

describe("a page turn past the end", () => {
  it("moves the page number back to the last page with rows", async () => {
    // 28 pages of reach, but the read of the page past the end proves the
    // missing list stops at 575 rows (15 pages); the pager then drew
    // "page 16 of 15" because the page number was never moved back.
    Object.assign(sessionState, {
      performerId: "1",
      tabActive: false,
      perPage: 40,
      currentPage: 1,
      tabComplete: false,
      tabTotal: 1194,
      tabOwned: 96,
      tabOwnedKnown: true,
      tabCeiling: null,
      tabStored: 1150,
      filteredCount: 575,
    });
    mocks.loadTabPage.mockImplementation(() => {
      sessionState.tabCeiling = 575;
      return Promise.resolve(true);
    });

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
    mocks.loadTabPage.mockResolvedValue(true);
  });

  it("re-reads the page and clears the failure", async () => {
    sessionState.refreshFailed = true;
    await refreshTab();
    expect(mocks.loadTabPage).toHaveBeenCalledWith(1);
    expect(sessionState.refreshing).toBe(false);
    expect(sessionState.refreshFailed).toBe(false);
  });

  it("keeps the rows when the retry fails too", async () => {
    mocks.loadTabPage.mockRejectedValue(new Error("still down"));
    await refreshTab();
    expect(sessionState.cachedMissing).toEqual([ITEM]);
    expect(sessionState.refreshFailed).toBe(true);
    expect(sessionState.loadError).toBe("");
    expect(mocks.toast).toHaveBeenCalledTimes(1);
  });
});

describe("a list-changing action", () => {
  it("forgets where the old list ended", async () => {
    // A ceiling is a fact about the filters that proved it; a search, the
    // released toggle or the cache switch builds a different list.
    sessionState.performerId = "1";
    sessionState.tabActive = false;
    sessionState.tabComplete = false;
    sessionState.releasedOnly = true;
    sessionState.searchQuery = "";
    sessionState.cacheOnly = false;

    sessionState.tabCeiling = 575;
    await setReleasedOnly(false);
    expect(sessionState.tabCeiling).toBeNull();

    sessionState.tabCeiling = 575;
    await setSearchQuery("abc");
    expect(sessionState.tabCeiling).toBeNull();

    sessionState.tabCeiling = 575;
    await setCacheOnly(true);
    expect(sessionState.tabCeiling).toBeNull();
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
      tabComplete: false,
      tabTotal: 1194,
      tabOwned: 96,
      tabOwnedKnown: true,
      tabCeiling: null,
      tabStored: 1163,
      filteredCount: 575,
    });
    mocks.loadTabPage.mockImplementation(() => {
      sessionState.tabCeiling = 575;
      return Promise.resolve(true);
    });

    await refreshTab();

    expect(sessionState.currentPage).toBe(15);
  });
});
