import { describe, expect, it } from "vitest";
import { countryCodeOf, regionName } from "../../src/lib/region";

describe("countryCodeOf", () => {
  it("keeps a two-letter code, uppercased", () => {
    expect(countryCodeOf("us")).toBe("US");
    expect(countryCodeOf(" Japan ")).toBe("");
  });

  it("reads a code out of a punctuated value", () => {
    expect(countryCodeOf("U.S.")).toBe("US");
  });

  it("rejects a country name and an over-long value", () => {
    expect(countryCodeOf("United States")).toBe("");
    expect(countryCodeOf("USA")).toBe("");
    expect(countryCodeOf(null)).toBe("");
    expect(countryCodeOf("")).toBe("");
  });
});

describe("regionName", () => {
  it("names the region in the given locale", () => {
    expect(regionName("US", "en")).toBe("United States");
    expect(regionName("US", "zh-CN")).toBe("美国");
  });

  it("falls back to the code for an invalid region", () => {
    expect(regionName("", "en")).toBe("");
  });
});
