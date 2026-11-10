// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LS_PREFIX } from "@/features/discover/state";
import {
  CACHE_FMT,
  CACHE_TTL_MS,
  cacheInvalidate,
  cacheKey,
  cacheRead,
  cacheReadStale,
  cacheWrite,
  hydrateCacheEntry,
  saneCacheEntry,
  slimSceneForCache,
  sweepOrphanCaches,
} from "@/features/discover/data/cache";

const host = "javstash.org";

const scene = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  title: `T ${id}`,
  code: id.toUpperCase(),
  release_date: "2026-01-02",
  duration: 3600,
  director: "Dir",
  details: "d".repeat(1000),
  studio: { id: "st1", name: "Studio" },
  images: [{ url: "i1" }, { url: "i2" }, { url: "i3" }, { url: "i4" }],
  urls: [{ url: "u1", site: "S" }],
  performers: [
    {
      performer: {
        id: "p1",
        name: "A",
        gender: "FEMALE",
        birth_date: "1990-01-02",
        country: "JP",
        images: [{ url: "pa" }],
      },
    },
    { performer: { id: "p2", name: "B" } },
  ],
  tags: [{ name: "Drama" }, { name: "Romance" }],
  ...overrides,
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("saneCacheEntry", () => {
  it("drops malformed scenes and keeps the rest", () => {
    const entry = saneCacheEntry({
      scenes: [scene("a"), null, { id: "" }, { title: "no id" }, scene("b")],
    });
    expect(entry?.scenes?.map((s) => s?.id)).toEqual(["a", "b"]);
  });

  it("treats an entirely bad entry as a miss", () => {
    expect(saneCacheEntry({ scenes: [null, { id: "" }] })).toBeNull();
    expect(saneCacheEntry("nope")).toBeNull();
  });

  it("normalizes numeric ids to strings", () => {
    const entry = saneCacheEntry({ scenes: [{ id: 7 }] });
    expect(entry?.scenes?.[0]?.id).toBe("7");
  });
});

describe("the projection", () => {
  it("indexes performers and tags once", () => {
    const perfIndex: Record<string, { n?: string; i?: string }> = {};
    const tagDict: string[] = [];
    const tagIdx: Record<string, number> = Object.create(null);
    const first = slimSceneForCache(scene("a"), perfIndex, tagDict, tagIdx);
    const second = slimSceneForCache(scene("b"), perfIndex, tagDict, tagIdx);

    expect(first.performers).toEqual(["p1", "p2"]);
    expect(perfIndex.p1).toEqual({
      n: "A",
      i: "pa",
      g: "FEMALE",
      b: "1990-01-02",
      c: "JP",
    });
    expect(first.tags).toEqual([0, 1]);
    expect(second.tags).toEqual([0, 1]);
    expect(tagDict).toEqual(["Drama", "Romance"]);
    expect((first.images as unknown[]).length).toBe(3);
    expect((first.details as string).length).toBe(400);
  });
});

describe("hydrate", () => {
  it("restores the structures callers expect", () => {
    const hydrated = hydrateCacheEntry({
      fmt: CACHE_FMT,
      perfIndex: {
        p1: { n: "A", i: "pa", g: "FEMALE", b: "1990-01-02", c: "JP" },
      },
      tagDict: ["Drama"],
      scenes: [{ id: "a", performers: ["p1"], tags: [0] }],
    });
    expect(hydrated?.scenes?.[0]).toMatchObject({
      performers: [
        {
          performer: {
            id: "p1",
            name: "A",
            gender: "FEMALE",
            birth_date: "1990-01-02",
            country: "JP",
            images: [{ url: "pa" }],
          },
        },
      ],
      tags: [{ name: "Drama" }],
    });
    expect(hydrated?.tagDict).toBeUndefined();
  });
});

describe("read and write", () => {
  it("round-trips a page", () => {
    cacheWrite(host, "newScenes", "2026-01-01", [scene("a"), scene("b")]);
    const entry = cacheRead(host, "newScenes", "2026-01-01");
    expect(entry?.scenes).toHaveLength(2);
    expect((entry?.scenes?.[0]?.performers as unknown[])[0]).toMatchObject({
      performer: { id: "p1", name: "A" },
    });
    expect(entry?.totalSeen).toBe(2);
  });

  it("misses on a different window", () => {
    cacheWrite(host, "newScenes", "2026-01-01", [scene("a")]);
    expect(cacheRead(host, "newScenes", "2026-02-01")).toBeNull();
    expect(cacheReadStale(host, "newScenes")).not.toBeNull();
  });

  it("expires a fresh read but not the stale one", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T12:00:00Z"));
    cacheWrite(host, "newScenes", null, [scene("a")]);
    vi.setSystemTime(Date.now() + CACHE_TTL_MS + 1000);
    expect(cacheRead(host, "newScenes")).toBeNull();
    expect(cacheReadStale(host, "newScenes")).not.toBeNull();
  });

  it("treats corrupt JSON as a miss", () => {
    localStorage.setItem(cacheKey(host, "newScenes"), "{not json");
    expect(cacheRead(host, "newScenes")).toBeNull();
    expect(cacheReadStale(host, "newScenes")).toBeNull();
  });
});

describe("housekeeping", () => {
  it("clears a source's entries", () => {
    cacheWrite(host, "newScenes", null, [scene("a")]);
    cacheWrite(host, "trending", null, [scene("b")]);
    cacheInvalidate(host);
    expect(cacheReadStale(host, "newScenes")).toBeNull();
    expect(cacheReadStale(host, "trending")).toBeNull();
  });

  it("sweeps old versions but keeps user data", () => {
    cacheWrite(host, "newScenes", null, [scene("a")]);
    // A source that is never opened again keeps its previous versions.
    localStorage.setItem(
      `${LS_PREFIX}${host}:newScenes.v2`,
      JSON.stringify({ scenes: [] })
    );
    localStorage.setItem(
      `${LS_PREFIX}${host}:newScenes.v1`,
      JSON.stringify({ scenes: [] })
    );
    localStorage.setItem(`${LS_PREFIX}${host}:legacy.v1`, "{}");
    localStorage.setItem(`${LS_PREFIX}${host}:read.v1`, "{}");

    const result = sweepOrphanCaches();
    expect(result.removed).toBe(2);
    expect(localStorage.getItem(`${LS_PREFIX}${host}:newScenes.v2`)).toBeNull();
    expect(localStorage.getItem(cacheKey(host, "newScenes"))).not.toBeNull();
    expect(localStorage.getItem(`${LS_PREFIX}${host}:legacy.v1`)).toBe("{}");
    expect(localStorage.getItem(`${LS_PREFIX}${host}:read.v1`)).toBe("{}");
  });
});
