// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { setSourcePick, sourcePick } from "@/stores/source-pick";

afterEach(() => {
  localStorage.clear();
});

describe("the browser's source pick", () => {
  it("round-trips an endpoint", () => {
    expect(sourcePick()).toBe("");
    setSourcePick("https://stashdb.org/graphql");
    expect(sourcePick()).toBe("https://stashdb.org/graphql");
  });

  it("clears back to the settings' order", () => {
    setSourcePick("https://stashdb.org/graphql");
    setSourcePick("");
    expect(sourcePick()).toBe("");
    // An empty pick removes the key rather than storing "".
    expect(localStorage.getItem("SDL:sourcePick")).toBeNull();
  });
});
