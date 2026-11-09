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
} from "@/discover/data/datasets";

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
      limit: 30,
      missingOnly: true,
      excludeWanted: true,
      includeUpcoming: false,
    });
    expect(result.items).toHaveLength(1);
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
