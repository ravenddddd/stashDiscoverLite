import { describe, expect, it } from "vitest";
import { dedupeUrls, formatDuration } from "@/lib/format";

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
