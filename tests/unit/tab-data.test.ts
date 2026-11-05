// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoxScene } from "../../src/api/box-types";
import type { StashBox } from "../../src/config/boxes";
import type { MissingSceneItem } from "../../src/features/tab/data/types";
import { sessionState } from "../../src/features/tab/state/session";
import { dpIgnore } from "../../src/stores/ignore";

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

import {
  executePerformerPlan,
  loadLocalSceneKeys,
  loadLocalPerformer,
  loadStudioIndex,
  planPerformers,
} from "../../src/features/tab/data/local";
import {
  changePerPage,
  changeSort,
  goToPage,
  loadMissingScenes,
} from "../../src/features/tab/data/paging";
import { setTabDataRenderer } from "../../src/features/tab/data/runtime";
import {
  brandNameForEndpoint,
  computeResultViewState,
  ensureMissingLoaded,
  fetchBoxSceneDetail,
  getFilteredMissing,
  hiddenIgnoredCount,
  isItemIgnored,
  loadTabFromCatalog,
  sortCachedMissing,
} from "../../src/features/tab/data/sources";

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

  it("reports content, net-fail and empty", () => {
    sessionState.queryBoxes = [BOX];
    sessionState.boxStatus = { [BOX.endpoint]: { ok: false, kind: "network" } };
    expect(computeResultViewState()).toBe("net-fail");

    sessionState.cachedMissing = [item()];
    expect(computeResultViewState()).toBe("content");

    sessionState.cachedMissing = [];
    sessionState.boxStatus = { [BOX.endpoint]: { ok: true, kind: "" } };
    expect(computeResultViewState()).toBe("empty");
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

  it("collects scene keys across pages", async () => {
    callGQL
      .mockResolvedValueOnce({
        findScenes: {
          count: 250,
          scenes: [
            {
              code: "ABC-1",
              stash_ids: [
                { endpoint: "https://StashDB.org/graphql", stash_id: "S1" },
              ],
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        findScenes: {
          count: 250,
          scenes: [{ code: null, stash_ids: [] }],
        },
      });

    const keys = await loadLocalSceneKeys({ performers: { value: ["1"] } });
    expect(keys).toHaveProperty("https://stashdb.org/graphql:s1");
    expect(keys).toHaveProperty("code:abc-1");
    expect(callGQL).toHaveBeenCalledTimes(2);
    expect(callGQL.mock.calls[1]?.[1]).toMatchObject({ f: { page: 2 } });
  });
});

describe("box pages", () => {
  it("fetches, filters owned scenes and remembers exhaustion", async () => {
    sessionState.queryBoxes = [BOX];
    sessionState.boxStashIds = { [BOX.endpoint]: "box-1" };
    sessionState.localSceneKeys = { "code:abc-001": true };
    callBoxSceneList.mockResolvedValue({
      count: 1,
      scenes: [scene({ id: "missing", code: "ABC-002" })],
      hasMore: false,
    });

    const result = await ensureMissingLoaded(40);

    expect(result.map((entry) => entry.scene.id)).toEqual(["missing"]);
    expect(sessionState.boxExhausted[BOX.endpoint]).toBe(true);
    expect(sessionState.boxCursors[BOX.endpoint]).toBe(2);
    expect(sessionState.allLoaded).toBe(true);
    expect(sessionState.boxTotalCount).toBe(1);
  });

  it("marks a failing source instead of throwing", async () => {
    sessionState.queryBoxes = [BOX];
    sessionState.boxStashIds = { [BOX.endpoint]: "box-1" };
    callBoxSceneList.mockRejectedValue(
      Object.assign(new Error("down"), { sdrKind: "network" })
    );

    const result = await ensureMissingLoaded(40);
    expect(result).toEqual([]);
    expect(sessionState.boxFailed[BOX.endpoint]).toBe(true);
    expect(sessionState.boxStatus[BOX.endpoint]).toEqual({
      ok: false,
      kind: "network",
    });
    expect(sessionState.allLoaded).toBe(true);
  });
});

describe("performer plans", () => {
  const index = {
    byStashId: {},
    byName: {},
    byAlias: {},
    at: 0,
  };

  it("links, creates and skips according to mode", async () => {
    callGQL.mockResolvedValue({
      performerUpdate: { id: "local-1" },
      performerCreate: { id: "new-1" },
    });

    const plan = [
      {
        boxId: "id-1",
        name: "By Id",
        how: "id" as const,
        rec: { id: "local-id", stash_ids: [] },
      },
      {
        boxId: "name-1",
        name: "By Name",
        how: "name" as const,
        rec: { id: "local-1", stash_ids: [] },
      },
      {
        boxId: "new-1-box",
        name: "Brand New",
        how: "new" as const,
        rec: null,
      },
    ];

    const memo: Record<string, string> = {};
    const result = await executePerformerPlan(
      BOX.endpoint,
      index,
      plan,
      memo,
      "all"
    );

    expect(result.ids).toEqual(["local-id", "local-1", "new-1"]);
    expect(result.linked).toBe(1);
    expect(result.created).toBe(1);
    expect(memo[`${BOX.endpoint}:name-1`]).toBe("local-1");
  });

  it("never creates in existing-only mode", async () => {
    const plan = [
      { boxId: "x", name: "X", how: "new" as const, rec: null },
      { boxId: "y", name: "Y", how: "name" as const, rec: null },
    ];
    callGQL.mockRejectedValue(new Error("no link"));

    const result = await executePerformerPlan(
      BOX.endpoint,
      index,
      plan,
      null,
      "existing"
    );
    expect(result.created).toBe(0);
    expect(result.skipped).toBe(2);
    expect(result.failed).toBe(0);
  });

  it("builds the plan against the local index", async () => {
    callGQL.mockResolvedValue({
      findPerformers: {
        performers: [{ id: "local-1", name: "Name", stash_ids: [] }],
      },
    });
    const { plan } = await planPerformers(BOX.endpoint, [
      { id: "box-1", name: "Name" },
    ]);
    expect(plan[0]).toMatchObject({ boxId: "box-1", how: "name" });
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

  it("falls back to the sources when the catalog is empty", async () => {
    callGQL.mockImplementation(routeGQL);
    getStashBoxes.mockResolvedValue([BOX]);
    getPluginSettings.mockResolvedValue({});
    catalogQuery.mockResolvedValue({ scenes: [] });
    callBoxSceneList.mockResolvedValue({
      count: 1,
      scenes: [scene({ id: "live-1" })],
      hasMore: false,
    });

    await loadMissingScenes();

    expect(callBoxSceneList).toHaveBeenCalled();
    expect(sessionState.cachedMissing[0]?.scene.id).toBe("live-1");
  });

  it("reports a performer without a stash-box id", async () => {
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

    expect(sessionState.viewState).toBe("no-ids");
    expect(sessionState.loadError).toContain("stash-box IDs");
  });

  it("reports a missing stash-box configuration", async () => {
    callGQL.mockImplementation(routeGQL);
    getStashBoxes.mockResolvedValue([]);
    getPluginSettings.mockResolvedValue({});

    await loadMissingScenes();

    expect(sessionState.viewState).toBe("no-box");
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

  it("falls back to the sources when the catalog read throws", async () => {
    catalogQuery.mockRejectedValue(new Error("plugin not installed"));
    sessionState.queryBoxes = [BOX];
    sessionState.boxStashIds = { [BOX.endpoint]: "box-1" };

    await expect(loadTabFromCatalog()).resolves.toBe(false);
  });

  it("returns the cache directly once enough is loaded", async () => {
    sessionState.allLoaded = true;
    sessionState.cachedMissing = [item()];
    await expect(ensureMissingLoaded(10)).resolves.toHaveLength(1);
    expect(callBoxSceneList).not.toHaveBeenCalled();
  });

  it("stops paging when the page boundary left the window", async () => {
    sessionState.queryBoxes = [BOX];
    sessionState.boxStashIds = { [BOX.endpoint]: "box-1" };
    sessionState.recentDays = 180;
    callBoxSceneList.mockResolvedValue({
      count: 100,
      scenes: [scene({ id: "old", code: "OLD-1", release_date: "2000-01-01" })],
      hasMore: true,
    });

    await ensureMissingLoaded(40);
    expect(sessionState.boxExhausted[BOX.endpoint]).toBe(true);
    expect(sessionState.droppedByWindow).toBe(1);
  });

  it("handles an empty box response", async () => {
    sessionState.queryBoxes = [BOX];
    sessionState.boxStashIds = { [BOX.endpoint]: "box-1" };
    callBoxSceneList.mockResolvedValue(null);

    await ensureMissingLoaded(40);
    expect(sessionState.boxExhausted[BOX.endpoint]).toBe(true);
  });
});

describe("studio index", () => {
  it("builds once and falls back to an empty index", async () => {
    callGQL.mockResolvedValueOnce({
      findStudios: {
        studios: [
          {
            id: "studio-1",
            name: "Studio One",
            stash_ids: [
              { endpoint: "https://StashDB.org/graphql", stash_id: "S1" },
            ],
          },
        ],
      },
    });
    const first = await loadStudioIndex();
    expect(first.byStashId["https://stashdb.org/graphql:s1"]).toBe("studio-1");
    expect(first.byName["studio one"]).toBe("studio-1");

    await loadStudioIndex();
    expect(callGQL).toHaveBeenCalledTimes(1);
  });
});

describe("plan fallbacks", () => {
  const index = { byStashId: {}, byName: {}, byAlias: {}, at: 0 };

  it("creates when linking fails, and reports create failures", async () => {
    callGQL
      .mockRejectedValueOnce(new Error("link failed"))
      .mockRejectedValueOnce(new Error("create failed"));

    const result = await executePerformerPlan(
      BOX.endpoint,
      index,
      [
        {
          boxId: "z",
          name: "Z",
          how: "name",
          rec: { id: "rec", stash_ids: [] },
        },
      ],
      null,
      "all"
    );
    expect(result.created).toBe(0);
    expect(result.failed).toBe(1);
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

  it("shows the spinner when the page start is beyond the cache", async () => {
    sessionState.allLoaded = false;
    sessionState.queryBoxes = [];
    sessionState.perPage = 10;
    sessionState.cachedMissing = [];

    changePerPage(10);
    await Promise.resolve();
    await Promise.resolve();

    expect(sessionState.loading).toBe(false);
    expect(sessionState.viewState).toBe("empty");
  });
});
