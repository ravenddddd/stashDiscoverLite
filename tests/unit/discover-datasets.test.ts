// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
const catalogScenes = vi.fn();
const catalogStream = vi.fn();
const performerList = vi.fn();
vi.mock("@/api/performers", () => ({
  performerList: (...args: unknown[]) => performerList(...args),
}));
vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
  catalogStream: (...args: unknown[]) => catalogStream(...args),
}));

import {
  configureDatasets,
  getCachedData,
  getDiscoverData,
  getLatestData,
  getLocalStarsData,
  getPerformersData,
  getTrendingData,
  resolveBase,
  servableRows,
  streamExtent,
} from "@/features/discover/data/datasets";
import { pageState } from "@/features/discover/state";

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
    hidden_ignored: 0,
    total: rows.length,
    pages: 1,
    fetched_at: 1,
    complete: false,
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
  pageState.perfSource = "local";
  pageState.perfSort = "";
  pageState.perfSortDir = "asc";
  pageState.perfSeed = null;
  pageState.criteria = [];
  pageState.view = "overview";
  pageState.search = "";
  pageState.searchRun = 0;
  pageState.sortKey = "date";
  pageState.sortDir = "desc";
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
    expect(result.total).toBe(42);
    expect(result.stored).toBe(42);
    expect(result.exhaustive).toBe(true);
    // The pager reads the server's count, and offers its pages.
    const extent = streamExtent(result, "newest", 20);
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
    pageState.view = "newest";
    pageState.search = "alpha";
    pageState.criteria = [
      JSON.stringify({
        type: "released",
        value: ["released"],
        modifier: "INCLUDES",
      }),
    ];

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
    pageState.view = "newest";
    pageState.sortKey = "duration";
    pageState.sortDir = "desc";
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
    expect(result.exhaustive).toBe(true);
    pageState.sortKey = "date";
  });

  it("reads the include-unreleased switch", async () => {
    configure({
      readPluginSettings: () => Promise.resolve({ includeUpcoming: true }),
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
    pageState.sourceEndpoint = "https://b/graphql";
    expect((await resolveBase()).source.endpoint).toBe("https://b/graphql");
    pageState.sourceEndpoint = null;
  });

  it("falls back to the settings' order when the address names none", async () => {
    configure({ getStashBoxes: twoBoxes });
    pageState.sourceEndpoint = null;
    expect((await resolveBase()).source.endpoint).toBe("https://a/graphql");
  });
});

describe("getDiscoverData", () => {
  it("reads the window and the state from the criteria", async () => {
    catalogScenes.mockResolvedValue({ count: 0, scenes: [] });
    pageState.criteria = [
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
    ];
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
      readPluginSettings: () => Promise.resolve({ includeUpcoming: "true" }),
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

  it("asks for the window it is given, and keeps the counters", async () => {
    catalogStream.mockResolvedValue({
      ...streamResult([sceneRow]),
      count: 97,
      total: 5000,
      stored: 200,
      complete: false,
    });

    const result = await getLatestData({ offset: 80, limit: 40 });

    expect(catalogStream).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 80, limit: 40 })
    );
    expect(result).toMatchObject({
      offset: 80,
      limit: 40,
      count: 97,
      total: 5000,
      stored: 200,
      complete: false,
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
      readPluginSettings: () => Promise.resolve({ includeUpcoming: "true" }),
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
    pageState.criteria = [
      JSON.stringify({
        type: "scene_state",
        modifier: "INCLUDES",
        value: ["wanted"],
      }),
    ];
    catalogStream.mockResolvedValue({ ...streamResult([sceneRow]), count: 1 });

    const result = await getLatestData({});

    const criteria = catalogStream.mock.calls[0]?.[0]?.criteria as Record<
      string,
      { value: string[] }
    >;
    expect(criteria.scene_state?.value).toEqual(["wanted"]);
    expect(result.exhaustive).toBe(true);
  });

  it("leaves a normal read open to the source", async () => {
    catalogStream.mockResolvedValue(streamResult([sceneRow]));
    expect((await getLatestData({})).exhaustive).toBe(false);
  });
});

describe("servableRows", () => {
  function row(patch: Record<string, unknown>) {
    return {
      count: 0,
      total: 0,
      stored: 0,
      complete: false,
      ...patch,
    } as never;
  }

  it("newest answers the matching rows the store holds, up to what it fetched", () => {
    // The catalog may hold 5,000 matching rows; this stream fetched two
    // source pages, and a row past them would have to be walked for.
    expect(
      servableRows(row({ count: 5000, stored: 200, total: 5000 }), "newest")
    ).toBe(200);
    // The filter can also cut below what was fetched.
    expect(
      servableRows(row({ count: 97, stored: 200, total: 5000 }), "newest")
    ).toBe(97);
  });

  it("newest answers zero for a list with nothing in it", () => {
    // Two hundred rows stored, none belonging to this list.
    expect(
      servableRows(row({ count: 0, stored: 200, total: 5000 }), "newest")
    ).toBe(0);
  });

  it("a decision view answers its whole count, fetched or not", () => {
    expect(
      servableRows(
        row({ count: 40, stored: 100, total: 5000, exhaustive: true }),
        "newest"
      )
    ).toBe(40);
  });

  it("trending answers the rows the stored source pages hold", () => {
    // Its `count` is only the page's own length.
    expect(
      servableRows(row({ count: 40, stored: 200, total: 5000 }), "trending")
    ).toBe(200);
    // …capped by the source's own count when that is smaller.
    expect(
      servableRows(row({ count: 40, stored: 100, total: 37 }), "trending")
    ).toBe(37);
    // …and it falls back to the page when nothing is stored yet.
    expect(servableRows(row({ count: 9 }), "trending")).toBe(9);
  });

  it("trending answers the size the filters leave, not a page's length", () => {
    // A wanted view over a 200-row ranking holding four rows: the index must
    // say four. `count` there is the page's own length.
    expect(
      servableRows(
        row({
          count: 4,
          stored: 200,
          total: 12200,
          matched: 4,
          exhaustive: true,
        }),
        "trending"
      )
    ).toBe(4);
    // The normal view's filtered size is what the fetched-rows note names.
    expect(
      servableRows(
        row({ count: 40, stored: 200, total: 12200, matched: 170 }),
        "trending"
      )
    ).toBe(170);
  });
});

describe("streamExtent", () => {
  function row(patch: Record<string, unknown>) {
    return {
      count: 0,
      total: 0,
      stored: 0,
      complete: false,
      ...patch,
    } as never;
  }

  it("shows the cap while the source has more than a stream keeps", () => {
    const extent = streamExtent(
      row({ count: 97, stored: 100, total: 393173 }),
      "newest",
      40
    );
    expect(extent.total).toBe(200);
    expect(extent.jumpPages).toBe(3);
  });

  it("ends a capped ranking at the rows its filters leave", () => {
    // Both source pages are stored; the ranking knows its filtered size, so
    // that is the reach. The cap would offer a page the filters emptied.
    const extent = streamExtent(
      row({ count: 4, stored: 200, total: 12196, matched: 124 }),
      "trending",
      40
    );
    expect(extent.total).toBe(124);
    expect(extent.jumpPages).toBe(4);
  });

  it("keeps a ranking's reach until its pages are stored", () => {
    // One page in: a deeper turn can still walk the second, so the page count
    // stays the cap rather than shrinking to what is stored so far.
    const extent = streamExtent(
      row({ count: 40, stored: 100, total: 12196, matched: 60 }),
      "trending",
      40
    );
    expect(extent.total).toBe(200);
  });

  it("shows a small box's real size", () => {
    const extent = streamExtent(
      row({ count: 140, stored: 160, total: 150 }),
      "newest",
      40
    );
    expect(extent.total).toBe(150);
    expect(extent.jumpPages).toBe(4);
  });

  it("shows what is known once the store holds the list whole", () => {
    const done = streamExtent(
      row({ count: 1, stored: 100, total: 1, complete: true }),
      "newest",
      40
    );
    expect(done.total).toBe(1);
    expect(done.jumpPages).toBe(1);
    const wanted = streamExtent(
      row({ count: 3, stored: 100, total: 5000, exhaustive: true }),
      "newest",
      40
    );
    expect(wanted.total).toBe(3);
    expect(wanted.jumpPages).toBe(1);
  });

  it("a trending decision view ends where the filters do", () => {
    // "Wanted" over the stored ranking: its total is the filtered size (the
    // ranking's source count says nothing about what the reader marked).
    const extent = streamExtent(
      row({
        count: 4,
        stored: 200,
        total: 12200,
        matched: 4,
        exhaustive: true,
      }),
      "trending",
      40
    );
    expect(extent.total).toBe(4);
    expect(extent.jumpPages).toBe(1);
    expect(extent.cached).toBe(4);
  });

  it("caps the reach at the offset a read proved empty", () => {
    const extent = streamExtent(
      row({ count: 97, stored: 100, total: 393173 }),
      "newest",
      40,
      40
    );
    expect(extent.total).toBe(40);
  });

  it("never shows less than the rows it can answer", () => {
    const extent = streamExtent(row({ count: 90, stored: 100 }), "newest", 40);
    expect(extent.total).toBeGreaterThanOrEqual(90);
    expect(streamExtent(undefined, "trending", 40)).toEqual({
      total: 200,
      jumpPages: 1,
      cached: 0,
    });
  });
});

describe("getPerformersData", () => {
  it("asks the store for the local window it is on", async () => {
    pageState.perfSort = "name";
    pageState.perfSortDir = "desc";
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
    pageState.criteria = [
      JSON.stringify({ type: "name", modifier: "INCLUDES", value: "ali" }),
    ];
    performerList.mockResolvedValue({
      endpoint: box.endpoint,
      mode: "local",
      performers: [],
      total: 0,
      offset: 0,
      limit: 40,
    });

    await getPerformersData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: { name: { value: "ali", modifier: "INCLUDES" } },
      })
    );
  });

  it("sends the random sort's seed to the store", async () => {
    pageState.perfSort = "random";
    pageState.perfSeed = 42;
    performerList.mockResolvedValue({
      endpoint: box.endpoint,
      mode: "local",
      performers: [],
      total: 0,
      offset: 0,
      limit: 40,
    });

    await getPerformersData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "random", seed: 42 })
    );
  });

  it("drops the library criterion from a local read", async () => {
    pageState.perfSource = "local";
    pageState.criteria = [
      JSON.stringify({ type: "name", modifier: "INCLUDES", value: "ali" }),
      JSON.stringify({
        type: "library",
        modifier: "EQUALS",
        value: "missing",
      }),
    ];
    performerList.mockResolvedValue({
      endpoint: box.endpoint,
      mode: "local",
      performers: [],
      total: 0,
      offset: 0,
      limit: 40,
    });

    await getPerformersData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: { name: { value: "ali", modifier: "INCLUDES" } },
      })
    );
  });

  it("asks the store for the co-star list with the library switch", async () => {
    pageState.perfSource = "co";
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
    pageState.perfSource = "hot";
    performerList.mockResolvedValue({
      endpoint: box.endpoint,
      mode: "hot",
      performers: [],
      total: 0,
      offset: 0,
      limit: 40,
    });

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
  it("asks for the subscription window and keeps the linked count", async () => {
    performerList.mockResolvedValue({
      endpoint: box.endpoint,
      mode: "local",
      performers: [],
      total: 0,
      offset: 0,
      limit: 60,
      linked: 0,
    });

    const result = await getLocalStarsData({});

    expect(performerList).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "local", offset: 0, limit: 60 })
    );
    // The local module's rows are all library records; the library criterion
    // is never sent there.
    const calls = performerList.mock.calls;
    const call = calls[calls.length - 1]?.[0] as {
      criteria?: Record<string, unknown>;
    };
    expect(call.criteria?.library).toBeUndefined();
    expect(result.linked).toBe(0);
  });
});
