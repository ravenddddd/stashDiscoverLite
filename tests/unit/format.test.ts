import { describe, expect, it } from "vitest";
import { dedupeUrls, formatDuration, secondsAsTimeString } from "@/lib/format";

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

describe("dedupeUrls", () => {
  it("keeps order and exact duplicates only", () => {
    expect(dedupeUrls(["a", "b", "a", "", "A"])).toEqual(["a", "b", "A"]);
  });
});

describe("secondsAsTimeString", () => {
  it("names the largest units first, two by default", () => {
    expect(secondsAsTimeString(5400)).toBe("1h 30m");
    expect(secondsAsTimeString(300)).toBe("5m");
    expect(secondsAsTimeString(3725)).toBe("1h 2m");
    expect(secondsAsTimeString(59)).toBe("59s");
  });

  it("keeps only the requested number of units", () => {
    expect(secondsAsTimeString(3725, 1)).toBe("1h");
    expect(secondsAsTimeString(3725, 3)).toBe("1h 2m 5s");
  });

  it("answers an empty string for zero and 0s for junk", () => {
    expect(secondsAsTimeString(0)).toBe("");
    expect(secondsAsTimeString(Number.NaN)).toBe("0s");
  });
});
