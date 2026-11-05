// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoxScene } from "@/api/box-types";
import type { StashBox } from "@/config/boxes";
import type { MissingSceneItem } from "@/features/tab/data/types";
import { sessionState } from "@/features/tab/state/session";
import { dpIgnore } from "@/stores/ignore";

const callGQL = vi.fn();
vi.mock("../../src/api/stash", () => ({
  callGQL: (...args: unknown[]) => callGQL(...args),
}));

const callBoxSceneList = vi.fn();
const callBoxGQL = vi.fn();
vi.mock("../../src/api/boxes", () => ({
  callBoxSceneList: (...args: unknown[]) => callBoxSceneList(...args),
  callBoxGQL: (...args: unknown[]) => callBoxGQL(...args),
}));

const catalogQuery = vi.fn();
vi.mock("../../src/api/catalog", () => ({
  catalogQuery: (...args: unknown[]) => catalogQuery(...args),
}));

const getStashBoxes = vi.fn();
vi.mock("../../src/config/boxes", () => ({
  getStashBoxes: (...args: unknown[]) => getStashBoxes(...args),
  boxKey: () => "key",
}));

const getPluginSettings = vi.fn();
vi.mock("../../src/config/settings", () => ({
  getPluginSettings: (...args: unknown[]) => getPluginSettings(...args),
}));

vi.mock("../../src/stores/server-store", () => ({
  whenStoreReady: () => Promise.resolve(),
  storeBridge: {},
}));

import { loadLocalPerformer, loadLocalStudio } from "@/features/tab/data/local";
import {
  changePerPage,
  changeSort,
  goToPage,
  loadMissingScenes,
} from "@/features/tab/data/paging";
import { setTabDataRenderer } from "@/features/tab/data/runtime";
import {
  brandNameForEndpoint,
  fetchBoxSceneDetail,
  getFilteredMissing,
  hiddenIgnoredCount,
  isItemIgnored,
  isSceneOwned,
  loadTabFromCatalog,
  sortCachedMissing,
} from "@/features/tab/data/sources";

const BOX: StashBox = {
  name: "StashDB",
  endpoint: "https://stashdb.org/graphql",
};

function scene(overrides: Partial<BoxScene> = {}): BoxScene {
  return {
    id: "scene-1",
    title: "Scene 1",
    code: "ABC-001",
    details: "",
    release_date: "2026-10-01",
    duration: 1800,
    urls: [],
    studio: { id: "s1", name: "Studio One" },
    performers: [
      { as: "", performer: { id: "p1", name: "Actor One", images: [] } },
    ],
    tags: [{ id: "t1", name: "Tag One" }],
    images: [{ url: "https://img/1.jpg" }],
    ...overrides,
  };
}

function item(overrides: Partial<BoxScene> = {}): MissingSceneItem {
  const boxScene = scene(overrides);
  return {
    box: BOX,
    boxName: "StashDB",
    endpoint: BOX.endpoint,
    scene: boxScene,
    images: [{ url: "https://img/1.jpg", type: "image" }],
  };
}

const repaint = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  dpIgnore.reload();
  setTabDataRenderer(repaint);
  Object.assign(sessionState, {
    performerId: "1",
    performerName: "",
    entityType: "performer",
    localStashIds: {},
    localSceneKeys: {},
    loading: false,
    loadError: "",
    viewState: "",
    errorKind: "",
    loadInitiated: false,
    allBoxes: [],
    performerStashIds: [],
    boxFailed: {},
    boxStatus: {},
    boxFetched: {},
    droppedByWindow: 0,
    windowRelaxed: false,
    preferredFallback: false,
    preferredBoxLabel: "",
    cfgRecentDays: 180,
    cfgPreviewDays: 7,
    perPage: 40,
    currentPage: 1,
    sortDir: "DESC",
    searchQuery: "",
    showIgnored: false,
    recentDays: 180,
    previewDays: 7,
    queryBoxes: [],
    boxStashIds: {},
    boxCursors: {},
    boxExhausted: {},
    boxPageSize: 100,
    boxFetchedTotal: 0,
    boxTotalCount: 0,
    cachedMissing: [],
    allLoaded: false,
    loadingPage: false,
    localPerformerMaps: {},
  });
});

describe("brand names", () => {
  it("prefers the known host, then the configured name, then the host", () => {
    expect(brandNameForEndpoint("https://stashdb.org/graphql")).toBe("StashDB");
    expect(
      brandNameForEndpoint("https://example.test/graphql", "Example")
    ).toBe("Example");
    expect(brandNameForEndpoint("https://example.test/graphql")).toBe(
      "example.test"
    );
  });
});

describe("filtering and view state", () => {
  it("hides ignored scenes unless show-ignored is on", () => {
    const kept = item({ id: "kept", code: "KEEP-1" });
    const ignored = item({ id: "ignored", code: "IGN-1" });
    sessionState.cachedMissing = [kept, ignored];
    dpIgnore.ignoreScene(
      ignored as unknown as Parameters<typeof dpIgnore.ignoreScene>[0]
    );

    expect(getFilteredMissing()).toEqual([kept]);
    expect(hiddenIgnoredCount()).toBe(1);
    expect(isItemIgnored(kept)).toBe(false);

    sessionState.showIgnored = true;
    expect(getFilteredMissing()).toHaveLength(2);
  });

  it("searches title, code, studio, performers and tags", () => {
    sessionState.cachedMissing = [
      item({ id: "a", title: "Alpha", code: "A-1" }),
      item({ id: "b", title: "Beta", code: "B-2" }),
    ];
    sessionState.searchQuery = "alpha";
    expect(getFilteredMissing().map((entry) => entry.scene.id)).toEqual(["a"]);

    sessionState.searchQuery = "actor one";
    expect(getFilteredMissing()).toHaveLength(2);

    sessionState.searchQuery = "tag one";
    expect(getFilteredMissing()).toHaveLength(2);

    sessionState.searchQuery = "studio one";
    expect(getFilteredMissing()).toHaveLength(2);

    sessionState.searchQuery = "nothing";
    expect(getFilteredMissing()).toHaveLength(0);
  });

  it("sorts by release date, undated last", () => {
    sessionState.cachedMissing = [
      item({ id: "old", release_date: "2026-01-01" }),
      item({ id: "new", release_date: "2026-10-01" }),
      item({ id: "none", release_date: "" }),
    ];
    sortCachedMissing();
    expect(sessionState.cachedMissing.map((entry) => entry.scene.id)).toEqual([
      "new",
      "old",
      "none",
    ]);
    sessionState.sortDir = "ASC";
    sortCachedMissing();
    expect(sessionState.cachedMissing.map((entry) => entry.scene.id)).toEqual([
      "old",
      "new",
      "none",
    ]);
  });
});

describe("local reads", () => {
  it("loads the entity", async () => {
    callGQL.mockResolvedValue({
      findPerformer: { id: "1", name: "Name", stash_ids: [] },
    });
    await expect(loadLocalPerformer("1")).resolves.toMatchObject({ id: "1" });
    expect(callGQL.mock.calls[0]?.[0]).toContain("findPerformer");
  });
});

describe("paging", () => {
  function routeGQL(query: string): Promise<unknown> {
    if (query.includes("findPerformer(")) {
      return Promise.resolve({
        findPerformer: {
          id: "1",
          name: "Test Performer",
          stash_ids: [
            { endpoint: "https://stashdb.org/graphql", stash_id: "box-1" },
          ],
        },
      });
    }
    if (query.includes("findScenes")) {
      return Promise.resolve({ findScenes: { count: 1, scenes: [] } });
    }
    if (query.includes("findPerformers")) {
      return Promise.resolve({ findPerformers: { performers: [] } });
    }
    return Promise.resolve({});
  }

  const row = {
    id: "row-1",
    title: "Catalog Scene",
    code: "CAT-1",
    details: "",
    release_date: "2026-10-01",
    duration: 1200,
    urls: [],
    studio: { id: "s1", name: "Studio" },
    performers: [],
    tags: [],
    images: [],
  };

  it("loads from the catalog when it has rows", async () => {
    callGQL.mockImplementation(routeGQL);
    getStashBoxes.mockResolvedValue([BOX]);
    getPluginSettings.mockResolvedValue({
      recentDays: "180",
      previewDays: "7",
    });
    catalogQuery.mockResolvedValue({ scenes: [row], count: 1 });

    await loadMissingScenes();

    expect(sessionState.performerName).toBe("Test Performer");
    expect(sessionState.queryBoxes).toEqual([BOX]);
    expect(sessionState.cachedMissing).toHaveLength(1);
    expect(sessionState.cachedMissing[0]?.scene.title).toBe("Catalog Scene");
    expect(sessionState.loading).toBe(false);
    expect(sessionState.viewState).toBe("content");
    expect(repaint).toHaveBeenCalled();
    expect(callBoxSceneList).not.toHaveBeenCalled();
  });

  it("shows an empty catalog as content, never a live query", async () => {
    callGQL.mockImplementation(routeGQL);
    getStashBoxes.mockResolvedValue([BOX]);
    getPluginSettings.mockResolvedValue({});
    catalogQuery.mockResolvedValue({ scenes: [] });

    await loadMissingScenes();

    expect(callBoxSceneList).not.toHaveBeenCalled();
    expect(sessionState.cachedMissing).toEqual([]);
    expect(sessionState.viewState).toBe("content");
  });

  it("shows an empty catalog for a performer without a stash-box id", async () => {
    callGQL.mockImplementation((query: string) =>
      query.includes("findPerformer(")
        ? Promise.resolve({
            findPerformer: { id: "1", name: "No Ids", stash_ids: [] },
          })
        : routeGQL(query)
    );
    getStashBoxes.mockResolvedValue([BOX]);
    getPluginSettings.mockResolvedValue({});

    await loadMissingScenes();

    expect(sessionState.cachedMissing).toEqual([]);
    expect(sessionState.viewState).toBe("content");
    expect(sessionState.loadError).toBe("");
  });

  it("shows an empty catalog when no stash-box is configured", async () => {
    callGQL.mockImplementation(routeGQL);
    getStashBoxes.mockResolvedValue([]);
    getPluginSettings.mockResolvedValue({});

    await loadMissingScenes();

    expect(sessionState.cachedMissing).toEqual([]);
    expect(sessionState.viewState).toBe("content");
  });

  it("clamps a page request to the last known page", () => {
    sessionState.allLoaded = true;
    sessionState.perPage = 10;
    sessionState.cachedMissing = Array.from({ length: 25 }, (_, index) =>
      item({ id: `scene-${index}`, code: `C-${index}` })
    );

    goToPage(99);
    expect(sessionState.currentPage).toBe(3);
    goToPage(0);
    expect(sessionState.currentPage).toBe(1);
  });

  it("re-sorts a small fully-loaded set without a query", () => {
    sessionState.allLoaded = true;
    sessionState.perPage = 40;
    sessionState.cachedMissing = [item()];

    changeSort("ASC");
    expect(sessionState.sortDir).toBe("ASC");
    expect(repaint).toHaveBeenCalled();
    expect(callBoxSceneList).not.toHaveBeenCalled();
  });

  it("keeps the cache when the page size changes", () => {
    sessionState.allLoaded = true;
    sessionState.cachedMissing = [item()];

    changePerPage(100);
    expect(sessionState.perPage).toBe(100);
    expect(sessionState.currentPage).toBe(1);
    expect(sessionState.cachedMissing).toHaveLength(1);
  });
});

describe("detail cache and catalog failures", () => {
  it("caches a scene detail and returns null for a missing scene", async () => {
    callBoxGQL.mockResolvedValueOnce({ findScene: scene({ id: "detail-1" }) });
    const first = await fetchBoxSceneDetail(BOX, "detail-1");
    expect(first?.scene.id).toBe("detail-1");

    const second = await fetchBoxSceneDetail(BOX, "detail-1");
    expect(second).toBe(first);
    expect(callBoxGQL).toHaveBeenCalledTimes(1);

    callBoxGQL.mockResolvedValueOnce({ findScene: null });
    await expect(fetchBoxSceneDetail(BOX, "missing-1")).resolves.toBeNull();
  });

  it("returns false when the catalog read throws", async () => {
    catalogQuery.mockRejectedValue(new Error("plugin not installed"));
    sessionState.queryBoxes = [BOX];
    sessionState.boxStashIds = { [BOX.endpoint]: "box-1" };

    await expect(loadTabFromCatalog()).resolves.toBe(false);
  });
});

describe("paging edges", () => {
  it("does nothing without an entity", async () => {
    sessionState.performerId = null;
    await loadMissingScenes();
    expect(sessionState.loading).toBe(false);
    expect(callGQL).not.toHaveBeenCalled();
  });

  it("paginates over search results in memory", () => {
    sessionState.searchQuery = "abc";
    sessionState.perPage = 1;
    sessionState.cachedMissing = [
      item({ id: "a", code: "ABC-1" }),
      item({ id: "b", code: "ABC-2" }),
      item({ id: "c", code: "ABC-3" }),
    ];
    goToPage(2);
    expect(sessionState.currentPage).toBe(2);
    goToPage(99);
    expect(sessionState.currentPage).toBe(3);
  });

  it("keeps an empty page at page 1 when the page size changes", () => {
    sessionState.perPage = 10;
    sessionState.currentPage = 2;
    sessionState.cachedMissing = [];

    changePerPage(20);

    expect(sessionState.perPage).toBe(20);
    expect(sessionState.currentPage).toBe(1);
    expect(repaint).toHaveBeenCalled();
  });
});

describe("preferred source", () => {
  const OTHER = { name: "Other", endpoint: "https://other.test/graphql" };

  function routeWithTwoSources(query: string): Promise<unknown> {
    if (query.includes("findPerformer(")) {
      return Promise.resolve({
        findPerformer: {
          id: "1",
          name: "Test Performer",
          stash_ids: [
            { endpoint: BOX.endpoint, stash_id: "box-1" },
            { endpoint: OTHER.endpoint, stash_id: "box-2" },
          ],
        },
      });
    }
    if (query.includes("findPerformers")) {
      return Promise.resolve({ findPerformers: { performers: [] } });
    }
    return Promise.resolve({});
  }

  it("reads only the preferred box when the performer is linked there", async () => {
    callGQL.mockImplementation(routeWithTwoSources);
    getStashBoxes.mockResolvedValue([BOX, OTHER]);
    getPluginSettings.mockResolvedValue({ preferredBox: "stashdb" });
    catalogQuery.mockResolvedValue({ scenes: [] });

    await loadMissingScenes();

    expect(sessionState.queryBoxes.map((box) => box.endpoint)).toEqual([
      BOX.endpoint,
    ]);
    expect(catalogQuery).toHaveBeenCalledTimes(1);
  });

  it("falls back to every linked box when the preferred one has no id", async () => {
    callGQL.mockImplementation(routeWithTwoSources);
    getStashBoxes.mockResolvedValue([BOX, OTHER]);
    getPluginSettings.mockResolvedValue({ preferredBox: "pmvstash" });
    catalogQuery.mockResolvedValue({ scenes: [] });

    await loadMissingScenes();

    expect(sessionState.queryBoxes).toHaveLength(2);
    expect(catalogQuery).toHaveBeenCalledTimes(2);
  });

  it("reports a fatal read when the performer is gone", async () => {
    callGQL.mockResolvedValue({ findPerformer: null });
    getStashBoxes.mockResolvedValue([BOX]);
    getPluginSettings.mockResolvedValue({});

    await loadMissingScenes();

    expect(sessionState.viewState).toBe("fatal");
    expect(sessionState.loadError).toContain("Performer not found");
  });
});

describe("local paging", () => {
  it("clamps an empty result to page 1", () => {
    sessionState.cachedMissing = [];
    sessionState.currentPage = 5;
    goToPage(3);
    expect(sessionState.currentPage).toBe(1);
  });

  it("ignores a sort request for the current direction", () => {
    sessionState.sortDir = "DESC";
    changeSort("DESC");
    expect(repaint).not.toHaveBeenCalled();
  });
});

describe("studio entity", () => {
  it("loads a studio through the same shape as a performer", async () => {
    callGQL.mockResolvedValue({
      findStudio: { id: "3", name: "Studio", stash_ids: [] },
    });
    const studio = await loadLocalStudio("3");
    expect(studio).toMatchObject({ id: "3", name: "Studio" });
    expect(callGQL.mock.calls[0]?.[0]).toContain("findStudio");
  });
});

describe("detail cache limits", () => {
  it("evicts the oldest entries past the cap", async () => {
    vi.useFakeTimers();
    callBoxGQL.mockResolvedValue({ findScene: scene() });
    const calls = [];
    for (let index = 0; index < 61; index++) {
      calls.push(fetchBoxSceneDetail(BOX, `scene-${index}`));
      await vi.advanceTimersByTimeAsync(300);
    }
    await Promise.all(calls);
    expect(callBoxGQL).toHaveBeenCalledTimes(61);
    vi.useRealTimers();
  });

  it("defaults a source with no rows to zero", async () => {
    const OTHER = { name: "Other", endpoint: "https://other.test/graphql" };
    sessionState.queryBoxes = [BOX, OTHER];
    sessionState.boxStashIds = { [BOX.endpoint]: "box-1" };
    catalogQuery.mockResolvedValue({
      count: 1,
      scenes: [
        {
          id: "row-1",
          title: "T",
          code: "C-1",
          release_date: "2026-10-01",
          duration: 0,
          studio: null,
          details: "",
          images: [],
          urls: [],
          tags: [],
          performers: [],
        },
      ],
    });

    await expect(loadTabFromCatalog()).resolves.toBe(true);
    expect(sessionState.boxFetched[OTHER.endpoint]).toBe(0);
  });
});

describe("ownership", () => {
  it("checks the provided keys, falling back to the session snapshot", () => {
    const entry = item({ id: "owned-1", code: "OWN-1" });
    sessionState.localSceneKeys = {};
    expect(isSceneOwned(entry)).toBe(false);
    expect(isSceneOwned(entry, { "code:own-1": true })).toBe(true);
    sessionState.localSceneKeys = { "code:own-1": true };
    expect(isSceneOwned(entry)).toBe(true);
  });
});
