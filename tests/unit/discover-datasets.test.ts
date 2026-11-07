// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dpSetPrefs } from "@/discover/state";

const cacheRead = vi.fn();
const cacheReadStale = vi.fn();
const cacheWrite = vi.fn();
const fetchNewScenesForPerformers = vi.fn();
const fetchStudioScenes = vi.fn();
const fetchTrendingScenes = vi.fn();

vi.mock("@/discover/data/cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/discover/data/cache")>();
  return {
    ...actual,
    cacheRead: (...args: unknown[]) => cacheRead(...args),
    cacheReadStale: (...args: unknown[]) => cacheReadStale(...args),
    cacheWrite: (...args: unknown[]) => cacheWrite(...args),
  };
});

vi.mock("@/discover/data/box", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/discover/data/box")>();
  return {
    ...actual,
    fetchNewScenesForPerformers: (...args: unknown[]) =>
      fetchNewScenesForPerformers(...args),
    fetchStudioScenes: (...args: unknown[]) => fetchStudioScenes(...args),
    fetchTrendingScenes: (...args: unknown[]) => fetchTrendingScenes(...args),
  };
});

import {
  configureDatasets,
  getDiscoverData,
  getStudioData,
  getTrendingData,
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

function configure(overrides: Record<string, unknown> = {}) {
  configureDatasets({
    getStashBoxes: () => Promise.resolve([box]),
    getPluginSettings: () => Promise.resolve({ previewDays: 3 }),
    recentCutoffDate: (days: number) => `since-${days}`,
    previewCutoffDate: (days: number) => `preview-${days}`,
    ignore: () => null,
    loadLinked: () => Promise.resolve(linked),
    loadOwned: () => Promise.resolve({}),
    loadStudios: () => Promise.resolve([]),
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
  const scene = {
    id: "s1",
    code: "ABC-1",
    release_date: "2026-01-01",
    performers: [{ performer: { id: "p1", name: "A" } }],
  };

  it("uses a fresh cache entry without touching the source", async () => {
    cacheRead.mockReturnValue({
      scenes: [scene],
      totalSeen: 1,
      fetchedAt: 123,
    });
    const result = await getDiscoverData({});
    expect(result.fromCache).toBe("fresh");
    expect(result.fetchedAt).toBe(123);
    expect(result.latest).toHaveLength(1);
    expect(result.linked).toHaveLength(1);
    expect(fetchNewScenesForPerformers).not.toHaveBeenCalled();
  });

  it("shows a stale entry and refreshes in the background", async () => {
    cacheRead.mockReturnValue(null);
    cacheReadStale.mockReturnValue({
      scenes: [scene],
      totalSeen: 1,
      fetchedAt: 99,
    });
    fetchNewScenesForPerformers.mockResolvedValue([scene]);
    const result = await getDiscoverData({});
    expect(result.fromCache).toBe("stale");
    expect(cacheWrite).toHaveBeenCalled();
  });

  it("goes to the source when there is no cache", async () => {
    cacheRead.mockReturnValue(null);
    cacheReadStale.mockReturnValue(null);
    fetchNewScenesForPerformers.mockResolvedValue([scene]);
    const result = await getDiscoverData({});
    expect(result.fromCache).toBe("network");
    expect(fetchNewScenesForPerformers).toHaveBeenCalled();
  });

  it("reports a partial fetch as a typed failure", async () => {
    cacheRead.mockReturnValue(null);
    cacheReadStale.mockReturnValue(null);
    fetchNewScenesForPerformers.mockResolvedValue(null);
    await expect(getDiscoverData({})).rejects.toMatchObject({ sdrKind: "box" });
  });
});

describe("getTrendingData", () => {
  it("marks scenes with a library performer", async () => {
    cacheRead.mockReturnValue(null);
    fetchTrendingScenes.mockResolvedValue([
      {
        id: "t1",
        release_date: "2026-01-01",
        performers: [{ performer: { id: "p1" } }],
      },
      {
        id: "t2",
        release_date: "2026-01-01",
        performers: [{ performer: { id: "x" } }],
      },
    ]);
    const result = await getTrendingData({});
    expect(
      result.items.map(
        (item: { hasLocalPerformer?: boolean }) => item.hasLocalPerformer
      )
    ).toEqual([true, false]);
  });
});

describe("getStudioData", () => {
  const studio = { stashId: "st1", name: "S", localId: "9", image: null };
  const scene = (id: string) => ({
    id,
    release_date: "2026-01-01",
    studio: { id: "st1", name: "S" },
    performers: [],
  });

  function withStudios(): void {
    cacheRead.mockReturnValue(null);
    cacheReadStale.mockReturnValue(null);
    configure({
      loadStudios: () => Promise.resolve([studio]),
      loadOwned: () => Promise.resolve({}),
    });
  }

  it("caps the scenes per studio from the preference", async () => {
    withStudios();
    dpSetPrefs({ capPerStudio: 2 });
    fetchStudioScenes.mockResolvedValue([scene("a"), scene("b"), scene("c")]);
    const result = await getStudioData({});
    expect(result.items).toHaveLength(2);
    expect(result.groups).toHaveLength(1);
    // The group keeps its full count; the cap only trims the flat list.
    expect(result.groups[0]?.items).toHaveLength(3);
  });
});
