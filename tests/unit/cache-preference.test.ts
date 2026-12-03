import { describe, expect, it } from "vitest";
import {
  cacheOnlyForced,
  defaultCacheOnly,
  effectiveCacheOnly,
} from "@/config/cache-preference";

describe("cacheOnlyForced", () => {
  it("forces cache-only for the two decision views", () => {
    expect(cacheOnlyForced("normal")).toBe(false);
    expect(cacheOnlyForced("wanted")).toBe(true);
    expect(cacheOnlyForced("ignored")).toBe(true);
  });
});

describe("the cache scope's layers", () => {
  it("lets the page answer, then the setting", () => {
    expect(effectiveCacheOnly(true, { cachedOnly: false })).toBe(true);
    expect(effectiveCacheOnly(false, { cachedOnly: true })).toBe(false);
    expect(effectiveCacheOnly(null, { cachedOnly: true })).toBe(true);
    expect(effectiveCacheOnly(null, {})).toBe(false);
  });

  it("reads the setting", () => {
    expect(defaultCacheOnly({ cachedOnly: "true" })).toBe(true);
  });
});
