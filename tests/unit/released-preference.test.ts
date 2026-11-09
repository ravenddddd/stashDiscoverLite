// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  defaultIncludeUpcoming,
  effectiveIncludeUpcoming,
  includeUpcomingFromSearch,
  resolveIncludeUpcoming,
  sessionIncludeUpcoming,
  setSessionIncludeUpcoming,
  withUpcomingParam,
} from "@/config/released-preference";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  sessionStorage.clear();
});

describe("includeUpcomingFromSearch", () => {
  it("reads the parameter in both spellings", () => {
    expect(includeUpcomingFromSearch("?upcoming=1")).toBe(true);
    expect(includeUpcomingFromSearch("?tab=discover&upcoming=true")).toBe(true);
    expect(includeUpcomingFromSearch("?upcoming=0")).toBe(false);
    expect(includeUpcomingFromSearch("?upcoming=false")).toBe(false);
  });

  it("names nothing when the address has no parameter", () => {
    expect(includeUpcomingFromSearch("")).toBeNull();
    expect(includeUpcomingFromSearch("?tab=discover&p=3")).toBeNull();
    expect(includeUpcomingFromSearch("?upcoming=maybe")).toBeNull();
  });
});

describe("withUpcomingParam", () => {
  it("sets the parameter, keeping the rest of the query", () => {
    expect(withUpcomingParam("/performers/1?tab=discover&p=5", true)).toBe(
      "/performers/1?tab=discover&p=5&upcoming=1"
    );
    expect(withUpcomingParam("/x?upcoming=1", false)).toBe("/x?upcoming=0");
  });

  it("removes the parameter when the value is null", () => {
    expect(withUpcomingParam("/x?upcoming=1&p=2", null)).toBe("/x?p=2");
    expect(withUpcomingParam("/x?upcoming=1", null)).toBe("/x");
  });

  it("keeps a hash after the query", () => {
    // The plugin's own addresses carry no hash; this only pins that the
    // helper does not swallow one if a caller passes it.
    expect(withUpcomingParam("/plugins/x/latest#top", true)).toBe(
      "/plugins/x/latest?upcoming=1#top"
    );
  });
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

  it("reads the page layer off the address", () => {
    expect(resolveIncludeUpcoming({}, "?upcoming=1")).toBe(true);
    expect(resolveIncludeUpcoming({ includeUpcoming: true }, "")).toBe(true);
  });
});
