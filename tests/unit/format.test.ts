import { describe, expect, it } from "vitest";
import {
  asArr,
  dedupeStrings,
  dedupeUrls,
  emptyVal,
  enumToDisplay,
  formatDuration,
  normalizedName,
  urlHost,
} from "../../src/lib/format";

describe("formatDuration", () => {
  it("is empty for nothing to show", () => {
    expect(formatDuration(0)).toBe("");
    expect(formatDuration(-5)).toBe("");
    expect(formatDuration(Number.NaN)).toBe("");
  });

  it("uses M:SS under an hour", () => {
    expect(formatDuration(59)).toBe("0:59");
    expect(formatDuration(90)).toBe("1:30");
  });

  it("uses H:MM:SS from an hour up", () => {
    expect(formatDuration(3600)).toBe("1:00:00");
    expect(formatDuration(3661)).toBe("1:01:01");
  });
});

describe("urlHost", () => {
  it("drops a leading www", () => {
    expect(urlHost("https://www.example.com/a")).toBe("example.com");
  });

  it("falls back to the input for a non-URL", () => {
    expect(urlHost("not a url")).toBe("not a url");
  });
});

describe("dedupeStrings", () => {
  it("trims, drops empties and dedupes case-insensitively", () => {
    expect(dedupeStrings([" One ", "one", "", null, "Two"])).toEqual([
      "One",
      "Two",
    ]);
  });

  it("keeps the first spelling", () => {
    expect(dedupeStrings(["ABC", "abc"])).toEqual(["ABC"]);
  });

  it("treats null as an empty list", () => {
    expect(dedupeStrings(null)).toEqual([]);
  });
});

describe("dedupeUrls", () => {
  it("keeps order and exact duplicates only", () => {
    expect(dedupeUrls(["a", "b", "a", "", "A"])).toEqual(["a", "b", "A"]);
  });
});

describe("emptyVal", () => {
  it("recognises the three empty values", () => {
    expect(emptyVal(undefined)).toBe(true);
    expect(emptyVal(null)).toBe(true);
    expect(emptyVal("")).toBe(true);
    expect(emptyVal(0)).toBe(false);
    expect(emptyVal(false)).toBe(false);
    expect(emptyVal("x")).toBe(false);
  });
});

describe("enumToDisplay", () => {
  it("turns enum names into title case", () => {
    expect(enumToDisplay("MIDDLE_EASTERN")).toBe("Middle Eastern");
    expect(enumToDisplay("FEMALE")).toBe("Female");
  });
});

describe("normalizedName", () => {
  it("lowercases and removes whitespace", () => {
    expect(normalizedName(" Hello  World ")).toBe("helloworld");
  });

  it("normalises NFC", () => {
    expect(normalizedName("é")).toBe("é");
  });
});

describe("asArr", () => {
  it("returns arrays and replaces everything else", () => {
    expect(asArr(["a"])).toEqual(["a"]);
    expect(asArr(null)).toEqual([]);
    expect(asArr("a")).toEqual([]);
  });
});
