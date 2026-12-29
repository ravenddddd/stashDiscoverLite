import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/api/catalog", () => ({
  catalogStream: vi.fn(),
  catalogScenes: vi.fn(),
}));
vi.mock("@/lib/image-cache", () => ({
  prefetchImages: vi.fn(),
  noteImage: vi.fn(),
}));
vi.mock("@/stores/decisions", () => ({
  decisionKindOf: () => null,
  decisionsLoaded: () => false,
  markedAt: () => 0,
}));

import { catalogScenes, catalogStream } from "@/api/catalog";
import {
  sortCachedMissing,
  tabCacheOnly,
  tabCriteria,
  tabPages,
} from "@/features/discover-tab/data/sources";
import { changePerPage } from "@/features/discover-tab/controller";
import { sessionState } from "@/features/discover-tab/state/session";
import { pageSize, setPageSize } from "@/features/core/state";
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
    excluded_by_state: 0,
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
  tabPages.reset();
  setPageSize(40);
  Object.assign(sessionState, {
    performerId: "1",
    entityType: "performer",
    currentPage: 5,
    cachedMissing: [],
    queryBoxes: [{ endpoint: ENDPOINT, name: "StashDB", apiKey: "" }],
    boxStashIds: { [ENDPOINT]: ["p1"] },
  });
});

/** The read the machine will answer next. */
function deferred(): {
  promise: Promise<unknown>;
  resolve(value: unknown): void;
} {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe("the page machine", () => {
  it("records the stream's reach on the page it answered", async () => {
    // Page 5 of a 210-scene filmography: the top-up walk stored the last
    // source page, so the stream is complete.
    mockStream.mockResolvedValue(streamPage(["s1"], false) as never);
    await tabPages.restart();
    mockStream.mockClear();
    mockStream.mockResolvedValue(streamPage(["s161", "s162"], true) as never);

    await tabPages.turnTo(5);

    expect(mockScenes).not.toHaveBeenCalled();
    expect(tabPages.storedWhole).toBe(true);
    expect(sessionState.cachedMissing).toHaveLength(2);
  });

  it("keeps the page slice while the stream is still incomplete", async () => {
    mockStream.mockResolvedValue(streamPage(["s1"], false) as never);
    await tabPages.restart();
    mockStream.mockResolvedValue(streamPage(["s41", "s42"], false) as never);

    await tabPages.turnTo(2);

    expect(sessionState.cachedMissing).toHaveLength(2);
    expect(tabPages.storedWhole).toBe(false);
  });

  it("answers a turn from the store once the list is stored whole", async () => {
    mockStream.mockResolvedValue(streamPage(["s1"], true) as never);
    await tabPages.restart();
    const window = tabPages.currentWindow;
    expect(tabPages.storedWhole).toBe(true);

    mockStream.mockClear();
    mockStream.mockResolvedValue(streamPage(["s41", "s42"], false) as never);
    await tabPages.turnTo(2);

    // The turn is a quick read by construction, so it cannot question the
    // window or the completeness the fresh read established.
    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({ quick: true })
    );
    expect(tabPages.currentWindow).toEqual(window);
    expect(tabPages.storedWhole).toBe(true);
    expect(sessionState.cachedMissing).toHaveLength(2);
  });

  it("does not carry a stored window across a filter change", async () => {
    mockStream.mockResolvedValue(streamPage(["s41", "s42"], true) as never);
    await tabPages.restart();
    expect(tabPages.storedWhole).toBe(true);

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
    await tabPages.restart();

    expect(mockStream).toHaveBeenCalledWith(
      expect.objectContaining({ quick: false })
    );
  });

  it("drops a page read whose entity changed in flight", async () => {
    const read = deferred();
    mockStream.mockReturnValue(read.promise as never);

    const pending = tabPages.refresh();
    // The watcher moved to another entity (or source) while the page ran.
    sessionState.cachedMissing = ["new-entity"] as never;
    tabPages.invalidate();
    read.resolve(streamPage(["old-entity"], false));
    await pending;

    expect(sessionState.cachedMissing).toEqual(["new-entity"]);
  });

  it("drops a head check whose entity changed in flight", async () => {
    const read = deferred();
    mockStream.mockReturnValue(read.promise as never);

    const check = tabPages.confirmHead();
    // The watcher moved to another entity while the head was being checked.
    tabPages.invalidate();
    read.resolve({ ...streamPage(["old-entity"], true), refreshed: true });

    expect(await check).toBe(false);
    // The old entity's window is not written into the new entity's state.
    expect(tabPages.currentWindow).toBeNull();
  });

  it("reads at the shared page size, clamped to the stream limit", async () => {
    mockStream.mockResolvedValue(streamPage(["s1"], true) as never);
    await changePerPage(120);

    expect(pageSize()).toBe(120);
    expect(mockStream).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 120 })
    );

    mockStream.mockClear();
    await changePerPage(1000);

    expect(pageSize()).toBe(1000);
    expect(mockStream).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 500 })
    );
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
          value: ["wanted", "hidden"],
          modifier: "INCLUDES",
        }),
        JSON.stringify({
          type: "cache",
          value: ["cached"],
          modifier: "INCLUDES",
        }),
      ],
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
      value: ["wanted", "hidden"],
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
