// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cacheOnlyForced,
  defaultCacheOnly,
  effectiveCacheOnly,
  sessionCacheOnly,
  setSessionCacheOnly,
} from "@/config/cache-preference";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  sessionStorage.clear();
});

describe("cacheOnlyForced", () => {
  it("forces cache-only for the two decision views", () => {
    expect(cacheOnlyForced("normal")).toBe(false);
    expect(cacheOnlyForced("wanted")).toBe(true);
    expect(cacheOnlyForced("ignored")).toBe(true);
  });
});

describe("the layers", () => {
  it("lets the page answer, then the session, then the default", () => {
    expect(effectiveCacheOnly(true, { cachedOnly: false })).toBe(true);
    expect(effectiveCacheOnly(false, { cachedOnly: true })).toBe(false);

    setSessionCacheOnly(true);
    expect(effectiveCacheOnly(null, { cachedOnly: false })).toBe(true);
    expect(effectiveCacheOnly(null, { cachedOnly: true })).toBe(true);

    setSessionCacheOnly(false);
    expect(effectiveCacheOnly(null, { cachedOnly: true })).toBe(false);
  });

  it("drops a session pick that only repeats the default", () => {
    setSessionCacheOnly(true);
    expect(effectiveCacheOnly(null, { cachedOnly: true })).toBe(true);
    expect(sessionCacheOnly()).toBeNull();
  });

  it("reads the setting", () => {
    expect(defaultCacheOnly({ cachedOnly: "true" })).toBe(true);
  });
});
