// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dpSetPrefs } from "@/discover/state";

const catalogFilms = vi.fn();
const ranksFilms = vi.fn();
const ranksPerformers = vi.fn();
vi.mock("@/api/catalog", () => ({
  catalogFilms: (...args: unknown[]) => catalogFilms(...args),
  ranksFilms: (...args: unknown[]) => ranksFilms(...args),
  ranksPerformers: (...args: unknown[]) => ranksPerformers(...args),
}));

import {
  configureDatasets,
  getDiscoverData,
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
  id: "s1",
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

function film(scene = sceneRow, state = "none") {
  return {
    key: `https://javstash.org/graphql:${scene.id}`,
    state,
    sources: [{ endpoint: "https://javstash.org/graphql", id: scene.id }],
    scene,
  };
}

function configure(overrides: Record<string, unknown> = {}) {
  configureDatasets({
    getStashBoxes: () => Promise.resolve([box]),
    getPluginSettings: () => Promise.resolve({ previewDays: 3 }),
    recentCutoffDate: (days: number) => `since-${days}`,
    previewCutoffDate: (days: number) => `preview-${days}`,
    ignore: () => null,
    loadLinked: () => Promise.resolve(linked),
    loadOwned: () => Promise.resolve({}),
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
    expect(base.previewDays).toBe(3);
    expect(base.previewCutoff).toBe("preview-3");
  });

  it("has no date window when the lookback is unlimited", async () => {
    dpSetPrefs({ recentDays: 0 });
    const base = await resolveBase();
    expect(base.since).toBeNull();
  });

  it("reports a missing source as a typed failure", async () => {
    configure({ getStashBoxes: () => Promise.resolve([]) });
    await expect(resolveBase()).rejects.toMatchObject({ sdrKind: "no-box" });
  });
});

describe("getDiscoverData", () => {
  it("reads films from the store with the page's window", async () => {
    catalogFilms.mockResolvedValue({ count: 1, films: [film()] });

    const result = await getDiscoverData({});

    expect(catalogFilms).toHaveBeenCalledWith({
      endpoint: "https://javstash.org/graphql",
      since: "since-30",
      limit: 200,
    });
    expect(result.fromCache).toBe("store");
    expect(result.linked).toHaveLength(1);
    expect(result.linkedCount).toBe(1);
    expect(result.latest).toHaveLength(1);
    expect(result.actorsWithNew).toHaveLength(1);
  });

  it("splits a future release into the preview list", async () => {
    catalogFilms.mockResolvedValue({
      count: 1,
      films: [film({ ...sceneRow, release_date: "2999-01-01" })],
    });

    const result = await getDiscoverData({});

    expect(result.latest).toHaveLength(0);
    expect(result.preview).toHaveLength(1);
  });

  it("propagates a store failure", async () => {
    catalogFilms.mockRejectedValue(new Error("plugin not installed"));
    await expect(getDiscoverData({})).rejects.toThrow("plugin not installed");
  });
});

describe("getTrendingData", () => {
  it("maps the ranking snapshot's films in rank order", async () => {
    ranksFilms.mockResolvedValue({
      snapshot: {
        id: 1,
        endpoint: box.endpoint,
        list: "trending",
        captured_at: 1,
      },
      count: 2,
      films: [
        { rank: 1, scene: sceneRow },
        {
          rank: 2,
          scene: {
            ...sceneRow,
            id: "s2",
            performers: [{ id: "x", name: "X", image: "" }],
          },
        },
      ],
    });

    const result = await getTrendingData({});

    expect(ranksFilms).toHaveBeenCalledWith(
      "https://javstash.org/graphql",
      "trending",
      30
    );
    expect(result.fromCache).toBe("store");
    expect(result.items.map((item) => item.hasLocalPerformer)).toEqual([
      true,
      false,
    ]);
  });
});

describe("getTrendingPerformers", () => {
  it("passes the page's gender preference and maps the result", async () => {
    dpSetPrefs({ genderFilter: ["MALE"] });
    ranksPerformers.mockResolvedValue({
      snapshot: null,
      count: 1,
      performers: [
        {
          id: "p9",
          name: "Hot",
          image: "https://img.test/hot.jpg",
          gender: "MALE",
          birth_date: "1990-01-02",
          country: "JP",
          scene_count: 4,
        },
      ],
    });

    const result = await getTrendingPerformers({ perPage: 12 });

    expect(ranksPerformers).toHaveBeenCalledWith(
      "https://javstash.org/graphql",
      "trending",
      ["MALE"],
      12
    );
    expect(result.performers).toEqual([
      {
        stashId: "p9",
        name: "Hot",
        image: "https://img.test/hot.jpg",
        gender: "MALE",
        birthDate: "1990-01-02",
        sceneCount: 4,
      },
    ]);
    expect(result.degraded).toBe(false);
  });

  it("defaults to the two female categories", async () => {
    ranksPerformers.mockResolvedValue({
      snapshot: null,
      count: 0,
      performers: [],
    });
    await getTrendingPerformers({});
    expect(ranksPerformers).toHaveBeenCalledWith(
      "https://javstash.org/graphql",
      "trending",
      ["FEMALE", "TRANSGENDER_FEMALE"],
      24
    );
  });
});
