// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cacheOnlyForced,
  cacheOnlyFromSearch,
  defaultCacheOnly,
  effectiveCacheOnly,
  resolveCacheOnly,
  sessionCacheOnly,
  setSessionCacheOnly,
  withCacheParam,
} from "@/config/cache-preference";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  sessionStorage.clear();
});

describe("cacheOnlyFromSearch", () => {
  it("reads the parameter in both spellings", () => {
    expect(cacheOnlyFromSearch("?cached=1")).toBe(true);
    expect(cacheOnlyFromSearch("?tab=discover&cached=true")).toBe(true);
    expect(cacheOnlyFromSearch("?cached=0")).toBe(false);
    expect(cacheOnlyFromSearch("?cached=false")).toBe(false);
  });

  it("names nothing when the address has no parameter", () => {
    expect(cacheOnlyFromSearch("")).toBeNull();
    expect(cacheOnlyFromSearch("?tab=discover&p=3")).toBeNull();
    expect(cacheOnlyFromSearch("?cached=maybe")).toBeNull();
  });
});

describe("withCacheParam", () => {
  it("sets the parameter, keeping the rest of the query", () => {
    expect(withCacheParam("/f?mode=recent&p=5", true)).toBe(
      "/f?mode=recent&p=5&cached=1"
    );
    expect(withCacheParam("/f?mode=recent&p=5", false)).toBe(
      "/f?mode=recent&p=5&cached=0"
    );
    expect(withCacheParam("/f?mode=recent&cached=1", null)).toBe(
      "/f?mode=recent"
    );
  });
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

  it("reads the setting and the address", () => {
    expect(defaultCacheOnly({ cachedOnly: "true" })).toBe(true);
    expect(resolveCacheOnly({ cachedOnly: true }, "?cached=0")).toBe(false);
  });
});
