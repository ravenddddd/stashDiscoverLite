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
  loadTabAll,
  loadTabPage,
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
    released_total: 210,
    pages: complete ? 3 : 2,
    fetched_at: 1,
    complete,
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
    tabComplete: false,
    tabTotal: 0,
    queryBoxes: [{ endpoint: ENDPOINT, name: "StashDB", apiKey: "" }],
    boxStashIds: { [ENDPOINT]: ["p1"] },
  });
});

describe("loadTabPage", () => {
  it("reads the whole list when this page completes the stream", async () => {
    // Page 5 of a 210-scene filmography: the top-up walk stored the last
    // source page, so the stream is complete and the tab switches to local
    // mode — but this request only carries one page (40 rows), not the list.
    mockStream.mockResolvedValue(streamPage(["s161", "s162"], true) as never);
    mockScenes.mockResolvedValue({
      count: 210,
      scenes: Array.from({ length: 210 }, (_, index) =>
        listRow(`s${index + 1}`)
      ),
    } as never);

    await loadTabPage(5);

    expect(mockScenes).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 0, missingOnly: true })
    );
    expect(sessionState.tabComplete).toBe(true);
    expect(sessionState.cachedMissing).toHaveLength(210);
  });

  it("keeps the page slice while the stream is still incomplete", async () => {
    mockStream.mockResolvedValue(streamPage(["s41", "s42"], false) as never);

    await loadTabPage(2);

    expect(mockScenes).not.toHaveBeenCalled();
    expect(sessionState.cachedMissing).toHaveLength(2);
    expect(sessionState.tabComplete).toBe(false);
  });

  it("does not read a page once the whole list is local", async () => {
    sessionState.tabComplete = true;
    sessionState.cachedMissing = [listRow("s1")] as never;

    await loadTabPage(2);

    // A stream read here would replace the whole list with one page of it.
    expect(mockStream).not.toHaveBeenCalled();
    expect(sessionState.cachedMissing).toHaveLength(1);
  });
});

describe("loadTabAll", () => {
  it("records the count the filter answered for", async () => {
    // The toolbar's "fetched" number comes from this read: a released or
    // decision filter that just changed must move it, or the status keeps
    // reporting the previous filter's count.
    sessionState.tabComplete = true;
    sessionState.filteredCount = 500;
    // The seeded window and state live in the criteria; the toolbar's
    // controls write them there.
    sessionState.criteria = [
      JSON.stringify({
        type: "released",
        value: ["released"],
        modifier: "INCLUDES",
      }),
      JSON.stringify({
        type: "scene_state",
        value: ["normal"],
        modifier: "INCLUDES",
      }),
    ];
    mockScenes.mockResolvedValue({ count: 487, scenes: [] } as never);

    await loadTabAll();

    expect(mockScenes).toHaveBeenCalledWith(
      expect.objectContaining({
        limit: 0,
        criteria: expect.objectContaining({
          released: { value: ["released"], modifier: "INCLUDES" },
          scene_state: { value: ["normal"], modifier: "INCLUDES" },
        }),
      })
    );
    expect(sessionState.filteredCount).toBe(487);
  });

  it("asks again with the filter as it now stands", async () => {
    sessionState.tabComplete = true;
    sessionState.criteria = [
      JSON.stringify({
        type: "scene_state",
        value: ["normal"],
        modifier: "INCLUDES",
      }),
    ];
    mockScenes.mockResolvedValue({ count: 500, scenes: [] } as never);

    await loadTabAll();

    // Both ends of the window is the absence of the criterion.
    const criteria = mockScenes.mock.calls[0]?.[0]?.criteria as Record<
      string,
      unknown
    >;
    expect(criteria.released).toBeUndefined();
    expect(criteria.scene_state).toEqual({
      value: ["normal"],
      modifier: "INCLUDES",
    });
    expect(sessionState.filteredCount).toBe(500);
  });

  it("keeps the dialog's criteria in the whole-list read", async () => {
    // A filtered page read that completes the stream switches to local mode;
    // reading the whole list without the criteria would replace the few
    // matching rows with the unfiltered filmography.
    sessionState.tabComplete = true;
    sessionState.criteria = [
      JSON.stringify({
        type: "tags",
        modifier: "INCLUDES_ALL",
        value: { items: [{ id: "tag-1", label: "Tag" }], excluded: [] },
      }),
      JSON.stringify({
        type: "released",
        value: ["released"],
        modifier: "INCLUDES",
      }),
      JSON.stringify({
        type: "scene_state",
        value: ["normal"],
        modifier: "INCLUDES",
      }),
    ];
    mockScenes.mockResolvedValue({ count: 4, scenes: [] } as never);

    await loadTabAll();

    expect(mockScenes).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: {
          tags: {
            value: ["tag-1"],
            excludes: [],
            modifier: "INCLUDES_ALL",
          },
          released: { value: ["released"], modifier: "INCLUDES" },
          scene_state: { value: ["normal"], modifier: "INCLUDES" },
        },
      })
    );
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
      cacheOnly: false,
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

  it("drops the cache scope when the criteria no longer name it", () => {
    Object.assign(sessionState, {
      criteria: [
        JSON.stringify({
          type: "released",
          value: ["released"],
          modifier: "INCLUDES",
        }),
      ],
      cacheOnly: true,
      searchQuery: "",
      sortKey: "date",
      sortDir: "DESC",
    });

    expect(tabCriteria()).not.toHaveProperty("cache");
    expect(tabCacheOnly()).toBe(false);
  });
});
