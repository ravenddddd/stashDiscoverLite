// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
const catalogScenes = vi.fn();
const catalogStream = vi.fn();
const catalogTrendPerformers = vi.fn();
vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
  catalogStream: (...args: unknown[]) => catalogStream(...args),
  catalogTrendPerformers: (...args: unknown[]) =>
    catalogTrendPerformers(...args),
}));

import {
  configureDatasets,
  getDiscoverData,
  getLatestData,
  getTrendingData,
  getTrendingPerformers,
  resolveBase,
  streamRowCount,
} from "@/discover/data/datasets";
import { setSessionSceneState } from "@/config/scene-state";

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
    released_total: null,
    pages: 1,
    fetched_at: 1,
    complete: false,
  };
}

function configure(overrides: Record<string, unknown> = {}) {
  configureDatasets({
    getStashBoxes: () => Promise.resolve([box]),
    getPluginSettings: () => Promise.resolve({}),
    recentCutoffDate: (days: number) => `since-${days}`,
    loadLinked: () => Promise.resolve(linked),
    ...overrides,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setSessionSceneState(null);
  configure();
});

describe("resolveBase", () => {
  it("picks the first box and builds both windows", async () => {
    const base = await resolveBase();
    expect(base.source.endpoint).toBe("https://javstash.org/graphql");
    expect(base.since).toBe("since-30");
  });

  it("has no date window when the plugin setting is 0", async () => {
    configure({
      getPluginSettings: () => Promise.resolve({ recentDays: "0" }),
    });
    const base = await resolveBase();
    expect(base.since).toBeNull();
  });

  it("reads the window from the plugin settings", async () => {
    configure({
      getPluginSettings: () => Promise.resolve({ recentDays: "90" }),
    });
    const base = await resolveBase();
    expect(base.since).toBe("since-90");
  });

  it("reads the include-unreleased switch", async () => {
    configure({
      getPluginSettings: () => Promise.resolve({ includeUpcoming: true }),
    });
    expect((await resolveBase()).includeUpcoming).toBe(true);
    configure();
    expect((await resolveBase()).includeUpcoming).toBe(false);
  });

  it("reports a missing source as a typed failure", async () => {
    configure({ getStashBoxes: () => Promise.resolve([]) });
    await expect(resolveBase()).rejects.toMatchObject({ sdrKind: "no-box" });
  });
});

describe("getDiscoverData", () => {
  it("reads the feed with the page's window", async () => {
    catalogScenes.mockResolvedValue({ count: 1, scenes: [sceneRow] });

    const result = await getDiscoverData({});

    expect(catalogScenes).toHaveBeenCalledWith({
      endpoint: "https://javstash.org/graphql",
      subscribedOnly: true,
      since: "since-30",
      releasedOnly: true,
      missingOnly: true,
      excludeWanted: true,
      limit: 200,
    });
    expect(result.fromCache).toBe("store");
    expect(result.linked).toHaveLength(1);
    expect(result.latest).toHaveLength(1);
    expect(result.actorsWithNew).toHaveLength(1);
  });

  it("drops a future release", async () => {
    catalogScenes.mockResolvedValue({
      count: 1,
      scenes: [{ ...sceneRow, release_date: "2999-01-01" }],
    });

    const result = await getDiscoverData({});

    expect(result.latest).toHaveLength(0);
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
      excludeWanted: true,
      includeUpcoming: false,
    });
    expect(result.fromCache).toBe("store");
    expect(result.items.map((item) => item.hasLocalPerformer)).toEqual([
      true,
      false,
    ]);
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
      excludeWanted: true,
      includeUpcoming: false,
    });
    expect(result.items).toHaveLength(1);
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
      getPluginSettings: () => Promise.resolve({ includeUpcoming: "true" }),
    });
    catalogStream.mockResolvedValue(streamResult([]));
    await getLatestData({});
    expect(catalogStream).toHaveBeenCalledWith(
      expect.objectContaining({ includeUpcoming: true })
    );
  });

  it("marks a wanted view as the whole list, not a page to walk", async () => {
    // The server never walks the source for a decision view: the store holds
    // every scene the reader marked, so its count is the end of the list.
    setSessionSceneState("wanted");
    catalogStream.mockResolvedValue({ ...streamResult([sceneRow]), count: 1 });

    const result = await getLatestData({});

    expect(catalogStream).toHaveBeenCalledWith(
      expect.objectContaining({ onlyWanted: true })
    );
    expect(result.exhaustive).toBe(true);
  });

  it("leaves a normal read open to the source", async () => {
    catalogStream.mockResolvedValue(streamResult([sceneRow]));
    expect((await getLatestData({})).exhaustive).toBe(false);
  });
});

describe("streamRowCount", () => {
  function counted(patch: Record<string, unknown>) {
    return {
      count: 0,
      total: 0,
      stored: 0,
      items: [],
      complete: false,
      ...patch,
    } as never;
  }

  it("newest counts the matching rows the store holds, plus the page it offers", () => {
    // The source may have 5000 scenes; only the stored ones can be paged to,
    // and only the ones passing the read's filters are rows. A read fills its
    // window exactly, so one more page is offered while the stream is open.
    expect(
      streamRowCount(
        counted({ count: 97, stored: 200, total: 5000, items: [1] }),
        "newest",
        40
      )
    ).toBe(137);
  });

  it("trending counts the rows the stored source pages hold", () => {
    // Its `count` is only the page's own length, so the ranking's reach is
    // what the stored pages put on offer.
    expect(
      streamRowCount(
        counted({ count: 40, stored: 200, total: 5000, items: new Array(40) }),
        "trending",
        40
      )
    ).toBe(240);
  });

  it("caps trending at the source's own count", () => {
    expect(
      streamRowCount(counted({ stored: 100, total: 37 }), "trending", 40)
    ).toBe(77);
  });

  it("stops offering pages once the source has been walked to its end", () => {
    expect(
      streamRowCount(
        counted({
          count: 1,
          stored: 100,
          total: 1,
          complete: true,
          items: [1],
        }),
        "newest",
        40
      )
    ).toBe(1);
  });

  it("stops at the rows the server keeps per stream", () => {
    // A very selective filter can walk to the 20-page ceiling with more to
    // come; past it no page turn can find anything, so none is offered.
    expect(
      streamRowCount(
        counted({ count: 10, stored: 2000, total: 5000, items: [1] }),
        "newest",
        40
      )
    ).toBe(10);
  });

  it("never claims fewer rows than it drew", () => {
    expect(streamRowCount(counted({ items: [1, 2] }), "newest", 0)).toBe(2);
    expect(streamRowCount(undefined, "trending", 40)).toBe(0);
  });

  it("offers no page past a list the store already holds whole", () => {
    // Three wanted scenes and nothing else: no page turn can add a fourth,
    // so the pager must stop at 3 — not at "3 plus the page it hopes for".
    expect(
      streamRowCount(
        counted({
          count: 3,
          stored: 100,
          total: 5000,
          items: [1],
          exhaustive: true,
        }),
        "newest",
        40
      )
    ).toBe(3);
  });

  it("reads an empty list as empty, not as the rows it happens to store", () => {
    // The "hidden" view with nothing hidden yet: two hundred rows are stored,
    // and none of them belongs to this list.
    expect(
      streamRowCount(
        counted({ count: 0, stored: 200, total: 5000, exhaustive: true }),
        "newest",
        40
      )
    ).toBe(0);
  });
});

describe("getTrendingPerformers", () => {
  it("maps the ranking's performers", async () => {
    catalogTrendPerformers.mockResolvedValue([
      {
        id: "p9",
        name: "Hot",
        image: "https://img.test/hot.jpg",
        gender: "MALE",
        birth_date: "1990-01-02",
        country: "JP",
        scene_count: 4,
        image_local: "cache/p9.jpg",
      },
    ]);

    const result = await getTrendingPerformers({ perPage: 12 });

    expect(catalogTrendPerformers).toHaveBeenCalledWith(
      "https://javstash.org/graphql",
      ["FEMALE", "TRANSGENDER_FEMALE"],
      12
    );
    expect(result.performers).toEqual([
      {
        stashId: "p9",
        name: "Hot",
        image: "https://img.test/hot.jpg",
        gender: "MALE",
        birthDate: "1990-01-02",
        country: "JP",
        sceneCount: 4,
        imageLocal: "cache/p9.jpg",
      },
    ]);
    expect(result.degraded).toBe(false);
  });
});
