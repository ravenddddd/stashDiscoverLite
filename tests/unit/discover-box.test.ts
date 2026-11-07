// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureBoxClient,
  fetchNewScenesForPerformers,
  fetchScenesBatch,
  fetchStudioScenes,
  fetchTrendingPerformers,
  fetchTrendingScenes,
  type Box,
  type BoxClient,
  type PerformerPage,
  type ScenePage,
  shapeBoxItem,
} from "@/discover/data/box";

const box: Box = {
  endpoint: "https://javstash.org/graphql",
  name: "JavStash",
  host: "javstash.org",
  apiKey: "k1",
};

function client(overrides: Partial<BoxClient> = {}): BoxClient {
  return {
    rateLimit: (task) => task(),
    listScenes: vi.fn(),
    listPerformers: vi.fn(),
    timeoutMs: 25000,
    ...overrides,
  };
}

beforeEach(() => {
  configureBoxClient(null);
});

describe("shapeBoxItem", () => {
  it("keeps the box, the marker and the images", () => {
    const item = shapeBoxItem(box, { id: "s1", images: [{ url: "a" }] });
    expect(item).toMatchObject({
      endpoint: "https://javstash.org/graphql",
      boxName: "JavStash",
      _dp: true,
      box: { api_key: "k1" },
      images: [{ url: "a" }],
    });
  });
});

describe("fetchScenesBatch", () => {
  it("pages until the count is met", async () => {
    const pages: ScenePage[] = [
      { scenes: [{ id: "a" }, { id: "b" }], count: 3, hasMore: true },
      { scenes: [{ id: "c" }], count: 3, hasMore: false },
    ];
    const listScenes = vi.fn(() => Promise.resolve(pages.shift() ?? null));
    configureBoxClient(client({ listScenes }));
    expect(await fetchScenesBatch(box, ["p1"], "2026-01-01")).toEqual([
      { id: "a" },
      { id: "b" },
      { id: "c" },
    ]);
    expect(listScenes).toHaveBeenCalledTimes(2);
  });

  it("treats no answer as a failure, not an empty page", async () => {
    configureBoxClient(
      client({ listScenes: vi.fn(() => Promise.resolve(null)) })
    );
    expect(await fetchScenesBatch(box, ["p1"], null)).toBeNull();
  });

  it("stops on hasMore false", async () => {
    const listScenes = vi.fn(() =>
      Promise.resolve({ scenes: [{ id: "a" }], hasMore: false } as ScenePage)
    );
    configureBoxClient(client({ listScenes }));
    expect(await fetchScenesBatch(box, ["p1"], null)).toEqual([{ id: "a" }]);
    expect(listScenes).toHaveBeenCalledTimes(1);
  });

  it("sends the date window only when there is one", async () => {
    const listScenes = vi.fn(
      (_box: Box, _input: Record<string, unknown>, _timeout: number) =>
        Promise.resolve({ scenes: [], hasMore: false } as ScenePage)
    );
    configureBoxClient(client({ listScenes }));
    await fetchScenesBatch(box, ["p1"], null);
    const input = listScenes.mock.calls[0]![1];
    expect(input.date).toBeUndefined();

    await fetchScenesBatch(box, ["p1"], "2026-01-01");
    const dated = listScenes.mock.calls[1]![1];
    expect(dated.date).toEqual({
      value: "2026-01-01",
      modifier: "GREATER_THAN",
    });
  });
});

describe("fetchNewScenesForPerformers", () => {
  it("batches, dedupes by id and reports progress", async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `p${i}`);
    const listScenes = vi.fn((_box: Box, input: Record<string, unknown>) => {
      const batch = (input.performers as { value: string[] }).value;
      // Two scenes are shared across batches, as co-starred scenes are.
      const scenes = batch.map((id) => ({ id: `s-${id.slice(1)}` }));
      if (batch.includes(ids[0]!)) scenes.push({ id: "shared" });
      if (batch.includes(ids[100]!)) scenes.push({ id: "shared" });
      return Promise.resolve({ scenes, hasMore: false } as ScenePage);
    });
    configureBoxClient(client({ listScenes }));
    const progress = vi.fn();
    const result = await fetchNewScenesForPerformers(box, ids, null, progress);
    expect(listScenes).toHaveBeenCalledTimes(3);
    expect(progress).toHaveBeenLastCalledWith(3, 3);
    // 250 distinct scenes plus the co-starred one, counted once.
    expect(result).toHaveLength(251);
  });

  it("returns null when one batch fails", async () => {
    // Three batches: 250 ids are grouped in hundreds.
    const ids = Array.from({ length: 250 }, (_, i) => `p${i}`);
    const listScenes = vi.fn((_box: Box, input: Record<string, unknown>) => {
      const batch = (input.performers as { value: string[] }).value;
      return Promise.resolve(
        batch.includes(ids[150]!)
          ? null
          : ({ scenes: [{ id: "a" }], hasMore: false } as ScenePage)
      );
    });
    configureBoxClient(client({ listScenes }));
    expect(await fetchNewScenesForPerformers(box, ids, null)).toBeNull();
  });

  it("joins an identical request already in flight", async () => {
    const listScenes = vi.fn(() =>
      Promise.resolve({ scenes: [{ id: "a" }], hasMore: false } as ScenePage)
    );
    configureBoxClient(client({ listScenes }));
    const first = fetchNewScenesForPerformers(box, ["p1"], null);
    const second = fetchNewScenesForPerformers(box, ["p1"], null);
    expect(first).toBe(second);
    await first;
    expect(listScenes).toHaveBeenCalledTimes(1);
  });

  it("answers an empty performer list without a request", async () => {
    const listScenes = vi.fn();
    configureBoxClient(client({ listScenes }));
    expect(await fetchNewScenesForPerformers(box, [], null)).toEqual([]);
    expect(listScenes).not.toHaveBeenCalled();
  });
});

describe("trending and studios", () => {
  it("returns null when the trending query fails", async () => {
    configureBoxClient(
      client({ listScenes: vi.fn(() => Promise.resolve(null)) })
    );
    expect(await fetchTrendingScenes(box)).toBeNull();
  });

  it("pages studio releases by count", async () => {
    const listScenes = vi
      .fn()
      .mockResolvedValueOnce({ scenes: [{ id: "a" }], count: 2 })
      .mockResolvedValueOnce({ scenes: [{ id: "b" }], count: 2 });
    configureBoxClient(client({ listScenes }));
    expect(await fetchStudioScenes(box, ["st1"], "2026-01-01")).toEqual([
      { id: "a" },
      { id: "b" },
    ]);
  });

  it("interleaves genders on the wide path", async () => {
    const performers: PerformerPage["performers"] = [
      { id: "f1", gender: "FEMALE" },
      { id: "f2", gender: "FEMALE" },
      { id: "m1", gender: "MALE" },
      { id: "m2", gender: "MALE" },
      { id: "f3", gender: "FEMALE" },
      { id: "m3", gender: "MALE" },
    ];
    const listPerformers = vi.fn(() => Promise.resolve({ performers }));
    configureBoxClient(client({ listPerformers }));
    const result = await fetchTrendingPerformers(box, 4, ["FEMALE", "MALE"]);
    expect(result.degraded).toBe(false);
    expect(result.performers).toHaveLength(4);
    expect(result.performers.map((p) => p.stashId)).toEqual([
      "f1",
      "m1",
      "f2",
      "m2",
    ]);
  });

  it("falls back to one query per gender when the wide page is short", async () => {
    const listPerformers = vi.fn((_box: Box, input: Record<string, unknown>) =>
      Promise.resolve(
        input.gender
          ? {
              performers: [
                {
                  id: `${String(input.gender)}-1`,
                  gender: String(input.gender),
                },
              ],
            }
          : { performers: [{ id: "one", gender: "FEMALE" }] }
      )
    );
    configureBoxClient(client({ listPerformers }));
    const result = await fetchTrendingPerformers(box, 4, ["FEMALE", "MALE"]);
    expect(result.degraded).toBe(true);
    expect(listPerformers).toHaveBeenCalledTimes(3);
    expect(result.performers.map((p) => p.stashId)).toEqual([
      "FEMALE-1",
      "MALE-1",
    ]);
  });
});
