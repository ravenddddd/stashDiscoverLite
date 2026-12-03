// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  defaultIncludeUpcoming,
  effectiveIncludeUpcoming,
  sessionIncludeUpcoming,
  setSessionIncludeUpcoming,
} from "@/config/released-preference";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  sessionStorage.clear();
});

describe("layer resolution", () => {
  it("falls back to the setting", () => {
    expect(defaultIncludeUpcoming({ includeUpcoming: true })).toBe(true);
    expect(defaultIncludeUpcoming({})).toBe(false);
    expect(effectiveIncludeUpcoming(null, { includeUpcoming: "1" })).toBe(true);
  });

  it("lets the session pick outrank the setting", () => {
    setSessionIncludeUpcoming(true);
    expect(effectiveIncludeUpcoming(null, {})).toBe(true);
    expect(sessionIncludeUpcoming()).toBe(true);
  });

  it("drops a session pick that agrees with the default", () => {
    setSessionIncludeUpcoming(true);
    expect(effectiveIncludeUpcoming(null, { includeUpcoming: true })).toBe(
      true
    );
    expect(sessionIncludeUpcoming()).toBeNull();
  });

  it("lets the page layer outrank both", () => {
    setSessionIncludeUpcoming(true);
    expect(effectiveIncludeUpcoming(false, { includeUpcoming: true })).toBe(
      false
    );
    // The page layer does not consume the session pick.
    expect(sessionIncludeUpcoming()).toBe(true);
  });
});
