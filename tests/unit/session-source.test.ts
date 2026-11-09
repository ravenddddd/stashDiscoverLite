// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  clearSessionSource,
  sessionSource,
  setSessionSource,
} from "@/config/session-source";

afterEach(() => {
  sessionStorage.clear();
});

describe("the session's source pick", () => {
  it("round-trips an endpoint", () => {
    expect(sessionSource()).toBe("");
    setSessionSource("https://stashdb.org/graphql");
    expect(sessionSource()).toBe("https://stashdb.org/graphql");
  });

  it("clears back to the settings' order", () => {
    setSessionSource("https://stashdb.org/graphql");
    clearSessionSource();
    expect(sessionSource()).toBe("");
    // An empty pick removes the key rather than storing "".
    expect(sessionStorage.getItem("SDR:sourcePick")).toBeNull();
  });
});
