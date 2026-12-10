// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  defaultSortDir,
  isSortKey,
  randomSeed,
  sameSort,
  sortFromSearch,
  sortNeedsCache,
  withSortParams,
} from "@/config/sort";

describe("sortFromSearch", () => {
  it("reads the key, the direction and the shuffle seed", () => {
    expect(sortFromSearch("?sort=random&dir=desc&seed=812")).toEqual({
      key: "random",
      dir: "desc",
      seed: 812,
    });
    expect(sortFromSearch("?sort=title")).toEqual({
      key: "title",
      dir: "asc",
      seed: undefined,
    });
    expect(sortFromSearch("?sort=tag_count&dir=desc")).toEqual({
      key: "tag_count",
      dir: "desc",
      seed: undefined,
    });
  });

  it("ignores an unknown key or a junk seed", () => {
    expect(sortFromSearch("?sort=nope")).toBeNull();
    expect(sortFromSearch("")).toBeNull();
    expect(sortFromSearch("?sort=random&seed=0")?.seed).toBeUndefined();
    expect(sortFromSearch("?sort=random&seed=abc")?.seed).toBeUndefined();
  });
});

describe("withSortParams", () => {
  const DATE = { key: "date", dir: "desc" } as const;

  it("writes the key, the direction and a random seed", () => {
    expect(
      withSortParams(
        "/f?mode=newest",
        { key: "random", dir: "desc", seed: 7 },
        DATE
      )
    ).toBe("/f?mode=newest&sort=random&dir=desc&seed=7");
    expect(
      withSortParams("/f?mode=newest", { key: "tag_count", dir: "desc" }, DATE)
    ).toBe("/f?mode=newest&sort=tag_count&dir=desc");
  });

  it("removes every parameter for the view's default", () => {
    expect(
      withSortParams("/f?mode=newest&sort=title&dir=asc&seed=3", DATE, DATE)
    ).toBe("/f?mode=newest");
  });
});

describe("the sort model", () => {
  it("knows its keys and starting directions", () => {
    expect(isSortKey("random")).toBe(true);
    expect(isSortKey("hot")).toBe(true);
    expect(isSortKey("performer")).toBe(false);
    expect(defaultSortDir("title")).toBe("asc");
    expect(defaultSortDir("tag_count")).toBe("desc");
    expect(defaultSortDir("random")).toBe("desc");
  });

  it("treats a new seed as a different sort", () => {
    expect(
      sameSort(
        { key: "random", dir: "desc", seed: 1 },
        { key: "random", dir: "desc", seed: 2 }
      )
    ).toBe(false);
    expect(
      sameSort({ key: "title", dir: "asc" }, { key: "title", dir: "asc" })
    ).toBe(true);
  });

  it("makes every stored-rows key read the cache", () => {
    for (const key of [
      "title",
      "tag_count",
      "performer_count",
      "random",
    ] as const) {
      expect(sortNeedsCache("newest", { key, dir: "desc" })).toBe(true);
      expect(sortNeedsCache("trending", { key, dir: "desc" })).toBe(true);
    }
    expect(sortNeedsCache("newest", { key: "date", dir: "desc" })).toBe(false);
  });

  it("draws a non-zero seed", () => {
    for (let index = 0; index < 20; index += 1) {
      const seed = randomSeed();
      expect(seed).toBeGreaterThan(0);
      expect(Number.isSafeInteger(seed)).toBe(true);
    }
  });
});
