import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/api/catalog", () => ({
  catalogStream: vi.fn(),
  catalogScenes: vi.fn(),
}));
vi.mock("@/lib/image-cache", () => ({
  prefetchImages: vi.fn(),
  noteImage: vi.fn(),
}));
vi.mock("@/stores/decisions", () => ({ isIgnored: () => false }));

import { catalogScenes, catalogStream } from "@/api/catalog";
import {
  confirmTabHead,
  loadTabPage,
  sortCachedMissing,
  tabCacheOnly,
  tabCriteria,
} from "@/features/tab/data/sources";
import { sessionState } from "@/features/tab/state/session";
import type { CatalogListRow } from "@/data/catalog-rows";

const ENDPOINT = "https://stashdb.org/graphql";

const mockStream = vi.mocked(catalogStream);
const mockScenes = vi.mocked(catalogScenes);

function listRow(id: string): CatalogListRow {
  return {
    endpoint: ENDPOINT,
    id,
    key: `${ENDPOINT}:${id}`,
    code: id.toUpperCase(),
    title: `Title ${id}`,
    release_date: "2024-01-01",
    duration: 3600,
    studio: null,
    details: "",
    images: [],
    tags: [],
    performers: [],
  };
}

function streamPage(ids: string[], complete: boolean) {
  return {
    endpoint: ENDPOINT,
    stream: "entity:performer:p1",
    scenes: ids.map(listRow),
    count: ids.length,
    hidden_ignored: 0,
    total: 210,
    pages: complete ? 3 : 2,
    fetched_at: 1,
    complete,
    window: {
      matched: ids.length,
      reach: complete ? 210 : 170,
      whole: complete,
      ended: complete,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(sessionState, {
    performerId: "1",
    entityType: "performer",
    perPage: 40,
    currentPage: 5,
    showIgnored: false,
    releasedOnly: true,
    cachedMissing: [],
    tabWindow: null,
    tabStoredWhole: false,
    tabWindowKey: "",
    queryBoxes: [{ endpoint: ENDPOINT, name: "StashDB", apiKey: "" }],
    boxStashIds: { [ENDPOINT]: ["p1"] },
  });
});

describe("loadTabPage", () => {
  it("records the stream's reach on the page it answered", async () => {
    // Page 5 of a 210-scene filmography: the top-up walk stored the last
    // source page, so the stream is complete. The read answers this page;
    // there is no whole-list read any more.
    mockStream.mockResolvedValue(streamPage(["s161", "s162"], true) as never);

    await loadTabPage(5);

    expect(mockScenes).not.toHaveBeenCalled();
    expect(sessionState.tabStoredWhole).toBe(true);
    expect(sessionState.cachedMissing).toHaveLength(2);
  });

  it("keeps the page slice while the stream is still incomplete", async () => {
    mockStream.mockResolvedValue(streamPage(["s41", "s42"], false) as never);

    await loadTabPage(2);

    expect(mockScenes).not.toHaveBeenCalled();
    expect(sessionState.cachedMissing).toHaveLength(2);
    expect(sessionState.tabStoredWhole).toBe(false);
  });

  it("reads every page, even when the stream is stored whole", async () => {
    sessionState.tabStoredWhole = true;
    mockStream.mockResolvedValue(streamPage(["s41", "s42"], true) as never);

    await loadTabPage(2);

    // The store pages it; nothing is held whole in memory.
    expect(mockStream).toHaveBeenCalled();
    expect(sessionState.cachedMissing).toHaveLength(2);
  });

  it("a stored turn keeps the window and completeness it cannot question", async () => {
    // One fresh read stores the window and the whole fact; the next turn is a
    // quick read by construction, so it must not replace either.
    mockStream.mockResolvedValue(streamPage(["s41", "s42"], true) as never);
    await loadTabPage(1);
    const window = sessionState.tabWindow;
    expect(sessionState.tabStoredWhole).toBe(true);

    mockStream.mockClear();
    mockStream.mockResolvedValue(streamPage(["s41", "s42"], false) as never);
    await loadTabPage(2);

    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({ quick: true })
    );
    expect(sessionState.tabWindow).toEqual(window);
    expect(sessionState.tabStoredWhole).toBe(true);
  });

  it("does not carry a stored window across a filter change", async () => {
    mockStream.mockResolvedValue(streamPage(["s41", "s42"], true) as never);
    await loadTabPage(1);
    expect(sessionState.tabStoredWhole).toBe(true);

    // Another criterion is another list: its window is a fresh read's to
    // answer, not the previous list's to keep.
    sessionState.criteria = [
      JSON.stringify({
        type: "scene_state",
        value: ["wanted"],
        modifier: "INCLUDES",
      }),
    ];
    mockStream.mockClear();
    mockStream.mockResolvedValue(streamPage(["s1"], true) as never);
    await loadTabPage(1);

    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({ quick: false })
    );
  });
});

describe("loadTabPage and a changed entity", () => {
  it("drops a page read whose entity changed in flight", async () => {
    let resolveRead: (value: unknown) => void = () => {};
    mockStream.mockReturnValue(
      new Promise((resolve) => {
        resolveRead = resolve;
      }) as never
    );

    const read = loadTabPage(2);
    // The watcher moved to another entity (or source) while the page ran.
    sessionState.cachedMissing = ["new-entity"] as never;
    sessionState.loadGeneration += 1;
    resolveRead(streamPage(["old-entity"], false));
    await read;

    expect(sessionState.cachedMissing).toEqual(["new-entity"]);
  });
});

describe("confirmTabHead and a changed entity", () => {
  it("drops a head check whose entity changed in flight", async () => {
    let resolveRead: (value: unknown) => void = () => {};
    mockStream.mockReturnValue(
      new Promise((resolve) => {
        resolveRead = resolve;
      }) as never
    );
    sessionState.tabWindow = null;

    const check = confirmTabHead();
    // The watcher moved to another entity while the head was being checked.
    sessionState.loadGeneration += 1;
    resolveRead({ ...streamPage(["old-entity"], true), refreshed: true });

    expect(await check).toBe(false);
    // The old entity's window is not written into the new entity's state.
    expect(sessionState.tabWindow).toBeNull();
  });
});

describe("sortCachedMissing", () => {
  it("orders by the shared sort keys", () => {
    sessionState.sortKey = "duration";
    sessionState.sortDir = "DESC";
    sessionState.cachedMissing = [
      { endpoint: ENDPOINT, scene: { id: "a", duration: 60 } },
      { endpoint: ENDPOINT, scene: { id: "b", duration: 3600 } },
      { endpoint: ENDPOINT, scene: { id: "c", duration: 600 } },
    ] as never;

    sortCachedMissing();

    expect(sessionState.cachedMissing.map((row) => row.scene.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });
});

describe("tabCriteria", () => {
  it("sends the criteria as they are, not the toolbar's scalars", () => {
    Object.assign(sessionState, {
      criteria: [
        JSON.stringify({
          type: "released",
          value: ["upcoming"],
          modifier: "INCLUDES",
        }),
        JSON.stringify({
          type: "scene_state",
          value: ["wanted", "ignored"],
          modifier: "INCLUDES",
        }),
        JSON.stringify({
          type: "cache",
          value: ["cached"],
          modifier: "INCLUDES",
        }),
      ],
      // These display values disagree with the criteria on purpose: the
      // criteria are the list's whole filter and must win.
      releasedOnly: true,
      sceneState: "normal",
      searchQuery: "",
      sortKey: "date",
      sortDir: "DESC",
    });

    const criteria = tabCriteria();

    expect(criteria.released).toEqual({
      value: ["upcoming"],
      modifier: "INCLUDES",
    });
    expect(criteria.scene_state).toEqual({
      value: ["wanted", "ignored"],
      modifier: "INCLUDES",
    });
    expect(criteria.cache).toEqual({
      value: ["cached"],
      modifier: "INCLUDES",
    });
    expect(tabCacheOnly()).toBe(true);
  });

  it("sends the cache scope a search or stored sort implies", () => {
    Object.assign(sessionState, {
      criteria: [
        JSON.stringify({
          type: "released",
          value: ["released"],
          modifier: "INCLUDES",
        }),
      ],
      searchQuery: "alpha",
      sortKey: "date",
      sortDir: "DESC",
    });

    expect(tabCriteria().cache).toEqual({
      value: ["cached"],
      modifier: "INCLUDES",
    });

    Object.assign(sessionState, {
      searchQuery: "",
      sortKey: "title",
      sortDir: "ASC",
    });
    expect(tabCriteria().cache).toEqual({
      value: ["cached"],
      modifier: "INCLUDES",
    });
  });

  it("drops the cache scope when the criteria no longer name it", () => {
    Object.assign(sessionState, {
      criteria: [
        JSON.stringify({
          type: "released",
          value: ["released"],
          modifier: "INCLUDES",
        }),
      ],
      searchQuery: "",
      sortKey: "date",
      sortDir: "DESC",
    });

    expect(tabCriteria()).not.toHaveProperty("cache");
    expect(tabCacheOnly()).toBe(false);
  });
});
