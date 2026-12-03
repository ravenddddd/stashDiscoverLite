import { describe, expect, it } from "vitest";
import {
  defaultIncludeUpcoming,
  effectiveIncludeUpcoming,
} from "@/config/released-preference";

describe("the released filter's layers", () => {
  it("falls back to the setting", () => {
    expect(defaultIncludeUpcoming({ includeUpcoming: true })).toBe(true);
    expect(defaultIncludeUpcoming({})).toBe(false);
    expect(effectiveIncludeUpcoming(null, { includeUpcoming: "1" })).toBe(true);
  });

  it("lets the page layer outrank the setting", () => {
    expect(effectiveIncludeUpcoming(false, { includeUpcoming: true })).toBe(
      false
    );
    expect(effectiveIncludeUpcoming(true, {})).toBe(true);
  });
});
