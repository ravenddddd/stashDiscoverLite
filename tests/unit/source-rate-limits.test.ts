import { describe, expect, it } from "vitest";
import {
  parseSourceRateLimits,
  positiveRateLimit,
  serializeSourceRateLimits,
} from "@/config/source-rate-limits";

describe("positiveRateLimit", () => {
  it("accepts only positive whole numbers", () => {
    expect(positiveRateLimit(30)).toBe(30);
    expect(positiveRateLimit(" 60 ")).toBe(60);
    expect(positiveRateLimit(0)).toBeNull();
    expect(positiveRateLimit("-5")).toBeNull();
    expect(positiveRateLimit("2.5")).toBeNull();
    expect(positiveRateLimit("junk")).toBeNull();
    expect(positiveRateLimit("")).toBeNull();
    expect(positiveRateLimit(1.5)).toBeNull();
  });
});

describe("parseSourceRateLimits", () => {
  it("reads a JSON string keyed by endpoint", () => {
    expect(
      parseSourceRateLimits(
        JSON.stringify({
          "https://stashdb.org/graphql": 30,
          "https://JavStash.org/graphql": "60",
        })
      )
    ).toEqual({
      "https://stashdb.org/graphql": 30,
      "https://javstash.org/graphql": 60,
    });
  });

  it("reads an object and drops unusable entries", () => {
    expect(
      parseSourceRateLimits({
        "https://stashdb.org/graphql": 30,
        "https://bad.test/graphql": 0,
        "https://worse.test/graphql": "junk",
        "": 10,
      })
    ).toEqual({ "https://stashdb.org/graphql": 30 });
  });

  it("reads missing or unreadable values as empty", () => {
    expect(parseSourceRateLimits(undefined)).toEqual({});
    expect(parseSourceRateLimits("")).toEqual({});
    expect(parseSourceRateLimits("not json")).toEqual({});
    expect(parseSourceRateLimits([])).toEqual({});
  });
});

describe("serializeSourceRateLimits", () => {
  it("writes a sorted, lowercased map of valid limits", () => {
    expect(
      serializeSourceRateLimits({
        "https://b.test/graphql": 60,
        "https://A.test/graphql": 30,
        "https://zero.test/graphql": 0,
      })
    ).toBe('{"https://a.test/graphql":30,"https://b.test/graphql":60}');
  });
});
