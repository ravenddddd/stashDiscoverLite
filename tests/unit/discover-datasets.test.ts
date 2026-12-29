// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
const catalogScenes = vi.fn();
const catalogStream = vi.fn();
const catalogSearch = vi.fn();
const performerList = vi.fn();
vi.mock("@/api/performers", () => ({
  performerList: (...args: unknown[]) => performerList(...args),
}));
vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
  catalogStream: (...args: unknown[]) => catalogStream(...args),
  catalogSearch: (...args: unknown[]) => catalogSearch(...args),
}));

import { configureDatasets, resolveBase } from "@/features/core/data/base";
import {
  getCachedData,
  getDiscoverData,
  getLatestData,
  getSourceSearch,
  getTrendingData,
  streamExtent,
} from "@/features/scenes/data";
import {
  getHotStarsData,
  getLocalStarsData,
  getPerformersData,
} from "@/features/performers/data";
import { setPageNavigation, setPageQuery } from "./helpers/page-store";

const box = {
  name: "JavStash",
  endpoint: "https://javstash.org/graphql",
  api_key: "k",
};

const linked = [
  {
    localId: "1",
    stashId: "p1",
    name: "A",
    image: null,
    favorite: false,
    // The groups are drawn for followed performers only.
    state: "subscribed" as const,
  },
];

const sceneRow = {
  endpoint: "https://javstash.org/graphql",
  id: "s1",
  key: "https://javstash.org/graphql:s1",
  state: "none",
  code: "ABC-1",
  title: "S",
  release_date: "2026-01-01",
  duration: 0,
  studio: null,
  details: "",
  images: [],
  tags: [],
  performers: [{ id: "p1", name: "A", image: "" }],
  cover_local: "",
  shots_status: "",
};

function streamResult(rows: unknown[]) {
  return {
    endpoint: box.endpoint,
    stream: "trend",
    scenes: rows,
    count: rows.length,
    excluded_by_state: 0,
    total: rows.length,
    pages: 1,
    fetched_at: 1,
    complete: false,
    window: {
      matched: rows.length,
      reach: rows.length,
      whole: true,
      ended: true,
    },
  };
}

/** A `performers.list` answer with no rows; tests that need rows build their own. */
function emptyPerformerResult(mode: string, limit = 60) {
  return {
    endpoint: box.endpoint,
    mode,
    performers: [],
    total: 0,
    offset: 0,
    limit,
  };
}

function configure(overrides: Record<string, unknown> = {}) {
  configureDatasets({
    getStashBoxes: () => Promise.resolve([box]),
    readPluginSettings: () => Promise.resolve({}),
    recentCutoffDate: (days: number) => `since-${days}`,
    loadLinked: () => Promise.resolve(linked),
    ...overrides,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setPageQuery({ performerSource: "local" });
  setPageQuery({ performerSort: "" });
  setPageQuery({ performerSortDir: "asc" });
  setPageQuery({ performerSeed: null });
  setPageQuery({ criteria: [] });
  setPageNavigation({ view: "overview" });
  setPageQuery({ search: "" });
  setPageQuery({ searchRun: 0 });
  setPageQuery({ sortKey: "date" });
  setPageQuery({ sortDir: "desc" });
  configure();
});

describe("the cached mode", () => {
  it("reads one window of the whole local catalog, missing only", async () => {
    catalogScenes.mockResolvedValue({ count: 42, scenes: [sceneRow] });
    const result = await getCachedData({ offset: 40, limit: 20 });
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: box.endpoint,
        missingOnly: true,
        criteria: expect.objectContaining({
          released: { value: ["released"], modifier: "INCLUDES" },
          scene_state: { value: ["normal"], modifier: "INCLUDES" },
        }),
        sort: "date",
        direction: "desc",
        offset: 40,
        limit: 20,
      })
    );
    expect(result.items).toHaveLength(1);
    expect(result.count).toBe(42);
    // A store read answers the whole filtered list.
    expect(result.window).toMatchObject({
      matched: 42,
      reach: 42,
      whole: true,
    });
    // The pager reads the server's count, and offers its pages.
    const extent = streamExtent(result, 20);
    expect(extent.total).toBe(42);
    expect(extent.jumpPages).toBe(3);

    catalogScenes.mockClear();
    await getCachedData({
      sort: "marked",
      direction: "asc",
      offset: 0,
      limit: 20,
    });
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "marked", direction: "asc" })
    );
  });
});

describe("resolveBase", () => {
  it("picks the first box and builds both windows", async () => {
    const base = await resolveBase();
    expect(base.source.endpoint).toBe("https://javstash.org/graphql");
    expect(base.since).toBe("since-30");
  });

  it("treats a zero range as the default, not as unlimited", async () => {
    configure({
      readPluginSettings: () => Promise.resolve({ recentDays: "0" }),
    });
    const base = await resolveBase();
    expect(base.since).toBe("since-30");
  });

  it("reads the window from the plugin settings", async () => {
    configure({
      readPluginSettings: () => Promise.resolve({ recentDays: "90" }),
    });
    const base = await resolveBase();
    expect(base.since).toBe("since-90");
  });

  it("writes a search-implied cache scope into the criteria", async () => {
    setPageNavigation({ view: "newest" });
    setPageQuery({ search: "alpha" });
    setPageQuery({
      criteria: [
        JSON.stringify({
          type: "released",
          value: ["released"],
          modifier: "INCLUDES",
        }),
      ],
    });

    const base = await resolveBase();

    expect(base.cacheOnly).toBe(true);
    expect(base.criteria?.cache).toEqual({
      value: ["cached"],
      modifier: "INCLUDES",
    });
  });

  it("passes cache-only to the stream read and marks it exhaustive", async () => {
    sessionStorage.clear();
    // The newest feed is date-descending only: any other order reads the
    // store, and that scope must reach the request as the cache criterion.
    setPageNavigation({ view: "newest" });
    setPageQuery({ sortKey: "duration" });
    setPageQuery({ sortDir: "desc" });
    expect((await resolveBase()).cacheOnly).toBe(true);
    catalogStream.mockResolvedValue(streamResult([sceneRow]));
    const result = await getLatestData({});
    expect(catalogStream).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: expect.objectContaining({
          cache: { value: ["cached"], modifier: "INCLUDES" },
        }),
      })
    );
    expect(result.window?.whole).toBe(true);
    setPageQuery({ sortKey: "date" });
  });

  it("reads the include-unreleased switch", async () => {
    configure({
      readPluginSettings: () =>
        Promise.resolve({ sceneFilter: { released: [] } }),
    });
    expect((await resolveBase()).includeUpcoming).toBe(true);
    configure();
    expect((await resolveBase()).includeUpcoming).toBe(false);
  });

  it("reports a missing source as a typed failure", async () => {
    configure({ getStashBoxes: () => Promise.resolve([]) });
    await expect(resolveBase()).rejects.toMatchObject({ sdlKind: "no-box" });
  });
});

describe("resolveBase and the source", () => {
  const twoBoxes = () =>
    Promise.resolve([
      { name: "A", endpoint: "https://a/graphql", api_key: "k" },
      { name: "B", endpoint: "https://b/graphql", api_key: "k" },
    ]);

  it("lets the list's own pick answer above the settings' order", async () => {
    configure({ getStashBoxes: twoBoxes });
    setPageNavigation({ sourceEndpoint: "https://b/graphql" });
    expect((await resolveBase()).source.endpoint).toBe("https://b/graphql");
    setPageNavigation({ sourceEndpoint: null });
  });

  it("falls back to the settings' order when the address names none", async () => {
    configure({ getStashBoxes: twoBoxes });
    setPageNavigation({ sourceEndpoint: null });
    expect((await resolveBase()).source.endpoint).toBe("https://a/graphql");
  });
});

describe("getDiscoverData", () => {
  it("reads the window and the state from the criteria", async () => {
    catalogScenes.mockResolvedValue({ count: 0, scenes: [] });
    setPageQuery({
      criteria: [
        JSON.stringify({
          type: "released",
          modifier: "INCLUDES",
          value: ["released", "upcoming"],
        }),
        JSON.stringify({
          type: "scene_state",
          modifier: "INCLUDES",
          value: ["wanted"],
        }),
      ],
    });
    await getDiscoverData({});
    const criteria = catalogScenes.mock.calls[0]?.[0]?.criteria as Record<
      string,
      { value: string[] }
    >;
    expect(criteria.released?.value).toEqual(["released", "upcoming"]);
    expect(criteria.scene_state?.value).toEqual(["wanted"]);
  });

  it("reads the feed with the page's window", async () => {
    catalogScenes.mockResolvedValue({ count: 1, scenes: [sceneRow] });

    const result = await getDiscoverData({});

    expect(catalogScenes).toHaveBeenCalledWith({
      endpoint: "https://javstash.org/graphql",
      subscribedOnly: true,
      since: "since-30",
      missingOnly: true,
      includeOwned: false,
      criteria: {
        library: { value: ["missing"], modifier: "INCLUDES" },
        released: { value: ["released"], modifier: "INCLUDES" },
        scene_state: { value: ["normal"], modifier: "INCLUDES" },
      },
      // The store sorts and pages the subscription feed now: a page is a
      // slice of the whole filtered list, and the extent is its count.
      sort: "date",
      direction: "desc",
      offset: 0,
      limit: 30,
      quick: false,
    });
    expect(result.items).toHaveLength(1);
  });

  it("keeps the row's state for an owned scene", async () => {
    catalogScenes.mockResolvedValue({
      count: 1,
      scenes: [{ ...sceneRow, state: "owned" }],
    });

    const result = await getDiscoverData({});

    expect(result.items[0]).toMatchObject({ state: "owned" });
  });

  it("propagates a store failure", async () => {
    catalogScenes.mockRejectedValue(new Error("plugin not installed"));
    await expect(getDiscoverData({})).rejects.toThrow("plugin not installed");
  });
});

describe("getTrendingData", () => {
  it("maps the ranking rows in rank order", async () => {
    catalogStream.mockResolvedValue(
      streamResult([
        sceneRow,
        {
          ...sceneRow,
          id: "s2",
          performers: [{ id: "x", name: "X", image: "" }],
        },
      ])
    );

    const result = await getTrendingData({});

    expect(catalogStream).toHaveBeenCalledWith({
      endpoint: "https://javstash.org/graphql",
      stream: "trend",
      offset: 0,
      limit: 30,
      missingOnly: true,
      includeOwned: false,
      criteria: {
        library: { value: ["missing"], modifier: "INCLUDES" },
        released: { value: ["released"], modifier: "INCLUDES" },
        scene_state: { value: ["normal"], modifier: "INCLUDES" },
      },
      quick: false,
      reset: false,
      sort: undefined,
      direction: undefined,
      seed: undefined,
      q: undefined,
    });
    expect(result.items.map((item) => item.hasLocalPerformer)).toEqual([
      true,
      false,
    ]);
  });
});

describe("getTrendingData and the released window", () => {
  it("carries the window the reader chose, like the newest list", async () => {
    configure({
      readPluginSettings: () =>
        Promise.resolve({ sceneFilter: { released: [] } }),
    });
    catalogStream.mockResolvedValue(streamResult([]));

    await getTrendingData({});

    const criteria = catalogStream.mock.calls[0]?.[0]?.criteria as Record<
      string,
      { value: string[] }
    >;
    expect(criteria.released).toBeUndefined();
    expect(criteria.scene_state?.value).toEqual(["normal"]);
  });
});

describe("getLatestData", () => {
  it("reads the source's newest list, missing only", async () => {
    catalogStream.mockResolvedValue(streamResult([sceneRow]));

    const result = await getLatestData({});

    expect(catalogStream).toHaveBeenCalledWith({
      endpoint: "https://javstash.org/graphql",
      stream: "latest",
      offset: 0,
      limit: 30,
      missingOnly: true,
      includeOwned: false,
      criteria: {
        library: { value: ["missing"], modifier: "INCLUDES" },
        released: { value: ["released"], modifier: "INCLUDES" },
        scene_state: { value: ["normal"], modifier: "INCLUDES" },
      },
      quick: false,
      reset: false,
      sort: undefined,
      direction: undefined,
      seed: undefined,
      q: undefined,
    });
    expect(result.items).toHaveLength(1);
  });

  it("does not wait for the library read on a quick paint", async () => {
    const loadLinked = vi.fn(() => Promise.resolve(linked));
    configure({ loadLinked });
    catalogStream.mockResolvedValue(streamResult([sceneRow]));

    const result = await getLatestData({ quick: true });

    expect(loadLinked).not.toHaveBeenCalled();
    // The badge arrives with the fresh read, not the first paint.
    expect(result.items[0]?.hasLocalPerformer).toBe(false);
  });

  it("forwards the quick flag to both stored reads", async () => {
    catalogStream.mockResolvedValue(streamResult([sceneRow]));
    catalogScenes.mockResolvedValue({ count: 1, scenes: [sceneRow] });

    await getLatestData({ quick: true });
    await getCachedData({ quick: true });

    expect(catalogStream).toHaveBeenCalledWith(
      expect.objectContaining({ quick: true })
    );
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({ quick: true })
    );
  });

  it("asks for the window it is given, and keeps its numbers", async () => {
    catalogStream.mockResolvedValue({
      ...streamResult([sceneRow]),
      count: 97,
      window: {
        matched: 97,
        reach: 200,
        whole: false,
        ended: false,
      },
    });

    const result = await getLatestData({ offset: 80, limit: 40 });

    expect(catalogStream).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 80, limit: 40 })
    );
    expect(result).toMatchObject({ offset: 80, limit: 40, count: 97 });
    expect(result.window).toMatchObject({
      matched: 97,
      reach: 200,
      whole: false,
    });
  });

  it("never asks for more than one call answers", async () => {
    catalogStream.mockResolvedValue(streamResult([]));

    await getLatestData({ offset: 0, limit: 1000 });

    expect(catalogStream).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 500 })
    );
  });

  it("follows the include-unreleased setting", async () => {
    configure({
      readPluginSettings: () =>
        Promise.resolve({ sceneFilter: { released: [] } }),
    });
    catalogStream.mockResolvedValue(streamResult([]));
    await getLatestData({});
    const criteria = catalogStream.mock.calls[0]?.[0]?.criteria as Record<
      string,
      unknown
    >;
    expect(criteria.released).toBeUndefined();
  });

  it("marks a wanted view as the whole list, not a page to walk", async () => {
    // The server never walks the source for a decision view: the store holds
    // every scene the reader marked, so its count is the end of the list.
    setPageQuery({
      criteria: [
        JSON.stringify({
          type: "scene_state",
          modifier: "INCLUDES",
          value: ["wanted"],
        }),
      ],
    });
    catalogStream.mockResolvedValue({ ...streamResult([sceneRow]), count: 1 });

    const result = await getLatestData({});

    const criteria = catalogStream.mock.calls[0]?.[0]?.criteria as Record<
      string,
      { value: string[] }
    >;
    expect(criteria.scene_state?.value).toEqual(["wanted"]);
    expect(result.window?.whole).toBe(true);
  });

  it("leaves a normal read open to the source", async () => {
    catalogStream.mockResolvedValue({
      ...streamResult([sceneRow]),
      window: {
        matched: 1,
        reach: 200,
        whole: false,
        ended: false,
      },
    });
    expect((await getLatestData({})).window?.whole).toBe(false);
  });
});

describe("streamExtent", () => {
  it("draws the read's window", () => {
    const win = {
      matched: 30,
      reach: 210,
      whole: false,
      ended: false,
    };
    const full = streamExtent({ window: win }, 40);
    expect(full.total).toBe(210);
    expect(full.jumpPages).toBe(1);
    expect(full.cached).toBe(30);
    // A boundary a read past the end taught the page still caps it.
    const capped = streamExtent({ window: win }, 40, 180);
    expect(capped.total).toBe(180);
  });

  it("shows nothing for a read that answered no window", () => {
    expect(streamExtent(undefined, 40)).toEqual({
      total: 0,
      jumpPages: 1,
      cached: 0,
    });
  });
});

describe("getPerformersData", () => {
  it("asks the store for the local window it is on", async () => {
    setPageQuery({ performerSort: "name" });
    setPageQuery({ performerSortDir: "desc" });
    performerList.mockResolvedValue({
      endpoint: box.endpoint,
      mode: "local",
      performers: [
        {
          id: "p1",
          local_id: "1",
          name: "A",
          image: "/performers/1/image",
          favorite: true,
          gender: "FEMALE",
          birth_date: "1990-01-01",
          country: "JP",
          scene_count: 3,
          image_count: 2,
          newest: "2026-01-02",
          state: "subscribed",
          in_library: true,
        },
      ],
      total: 7,
      offset: 40,
      limit: 40,
    });

    const result = await getPerformersData({ offset: 40, limit: 40, q: "a" });

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "local",
        offset: 40,
        limit: 40,
        sort: "name",
        direction: "desc",
        q: "a",
      })
    );
    expect(result.total).toBe(7);
    expect(result.performers[0]).toMatchObject({
      id: "p1",
      localId: "1",
      sceneCount: 3,
      newest: "2026-01-02",
      state: "subscribed",
      inLibrary: true,
    });
  });

  it("sends the criteria the page holds to the store", async () => {
    setPageQuery({
      criteria: [
        JSON.stringify({ type: "name", modifier: "INCLUDES", value: "ali" }),
      ],
    });
    performerList.mockResolvedValue(emptyPerformerResult("local", 40));

    await getPerformersData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: { name: { value: "ali", modifier: "INCLUDES" } },
      })
    );
  });

  it("sends the random sort's seed to the store", async () => {
    setPageQuery({ performerSort: "random" });
    setPageQuery({ performerSeed: 42 });
    performerList.mockResolvedValue(emptyPerformerResult("local", 40));

    await getPerformersData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "random", seed: 42 })
    );
  });

  it("drops the library criterion from a local read", async () => {
    setPageQuery({ performerSource: "local" });
    setPageQuery({
      criteria: [
        JSON.stringify({ type: "name", modifier: "INCLUDES", value: "ali" }),
        JSON.stringify({
          type: "library",
          modifier: "EQUALS",
          value: "missing",
        }),
      ],
    });
    performerList.mockResolvedValue(emptyPerformerResult("local", 40));

    await getPerformersData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: { name: { value: "ali", modifier: "INCLUDES" } },
      })
    );
  });

  it("asks the store for the co-star list with the library switch", async () => {
    setPageQuery({ performerSource: "co" });
    performerList.mockResolvedValue({
      endpoint: box.endpoint,
      mode: "co",
      performers: [
        {
          id: "p2",
          local_id: "",
          name: "B",
          image: "http://img/b.jpg",
          favorite: false,
          gender: "FEMALE",
          birth_date: null,
          country: null,
          scene_count: 2,
          image_count: 0,
          newest: "2026-01-02",
          state: null,
          in_library: false,
          co_with: [{ id: "p1", name: "A", count: 2 }],
        },
      ],
      total: 1,
      offset: 0,
      limit: 40,
    });

    const result = await getPerformersData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "co",
        criteria: {},
      })
    );
    expect(result.performers[0]).toMatchObject({
      id: "p2",
      sceneCount: 2,
      inLibrary: false,
      coWith: [{ id: "p1", name: "A", count: 2 }],
    });
  });

  it("asks the store for the ranking window with the library switch", async () => {
    setPageQuery({ performerSource: "hot" });
    performerList.mockResolvedValue(emptyPerformerResult("hot", 40));

    await getPerformersData({ limit: 40 });

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "hot",
        limit: 40,
        criteria: {},
      })
    );
  });
});

describe("getLocalStarsData", () => {
  it("asks for the subscription window without the library criterion", async () => {
    performerList.mockResolvedValue(emptyPerformerResult("local"));

    await getLocalStarsData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "local", offset: 0, limit: 60 })
    );
    // The local module's rows are all library records; the library criterion
    // is never sent there.
    expect(performerList.mock.lastCall?.[0].criteria).not.toHaveProperty(
      "library"
    );
  });
});

describe("the overview's performer modules", () => {
  it("sends the saved gender bucket as a criterion", async () => {
    configure({
      readPluginSettings: () =>
        Promise.resolve({ performerFilter: { gender: ["Female"] } }),
    });
    performerList.mockResolvedValue(emptyPerformerResult("hot"));

    await getHotStarsData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "hot",
        criteria: expect.objectContaining({
          gender: { value: ["Female"], modifier: "INCLUDES" },
        }),
      })
    );
  });

  it("sends no gender criterion when the setting keeps every gender", async () => {
    performerList.mockResolvedValue(emptyPerformerResult("hot"));

    await getHotStarsData({});

    expect(performerList.mock.lastCall?.[0].criteria).not.toHaveProperty(
      "gender"
    );
  });
});

describe("getSourceSearch", () => {
  it("reads one page of the stored window and keeps its three numbers", async () => {
    setPageQuery({
      criteria: [
        JSON.stringify({
          type: "library",
          value: ["missing"],
          modifier: "INCLUDES",
        }),
      ],
    });
    setPageQuery({ sortKey: "date" });
    setPageQuery({ sortDir: "desc" });
    catalogSearch.mockResolvedValue({
      endpoint: box.endpoint,
      count: 3,
      total: 250,
      fetched: 100,
      offset: 2,
      limit: 2,
      window_at: 42,
      scenes: [sceneRow],
    });

    const result = await getSourceSearch({
      q: "x",
      offset: 2,
      limit: 2,
      sort: "date",
      direction: "desc",
      force: true,
    });

    expect(catalogSearch).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: box.endpoint,
        q: "x",
        by: "code",
        refresh: true,
        offset: 2,
        limit: 2,
        sort: "date",
        direction: "desc",
        missingOnly: true,
        includeOwned: false,
        criteria: expect.objectContaining({
          library: { value: ["missing"], modifier: "INCLUDES" },
        }),
      })
    );
    expect(result.count).toBe(3);
    // The source's count and the window's size are not the filtered count.
    expect(result.sourceTotal).toBe(250);
    expect(result.fetched).toBe(100);
    expect(result.query).toBe("x");
    expect(result.by).toBe("code");
    expect(result.windowAt).toBe(42);
    expect(result.window).toMatchObject({ matched: 3, reach: 3, whole: true });
    expect(result.items).toHaveLength(1);
  });
});
